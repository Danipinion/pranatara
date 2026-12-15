from datetime import datetime, timedelta, timezone
import logging
import re
import threading
from typing import Any

import httpx
from sqlalchemy.orm import Session, joinedload

from app.core.config import settings
from app.core.database import SessionLocal
from app.models.models import Order, Store

logger = logging.getLogger(__name__)

WIB_TZ = timezone(timedelta(hours=7))

STATUS_LABELS = {
    "pending": "Menunggu Konfirmasi / Pembayaran",
    "paid": "Lunas",
    "completed": "Selesai",
    "cancelled": "Dibatalkan",
}

_WINDOW_LOCK = threading.Lock()
_INBOUND_WINDOW: dict[str, datetime] = {}


def is_whatsapp_configured() -> bool:
    return bool(
        settings.WHATSAPP_ENABLED
        and settings.WHATSAPP_API_URL.strip()
        and settings.WHATSAPP_PHONE_NUMBER_ID.strip()
        and settings.WHATSAPP_ACCESS_TOKEN.strip()
    )


def normalize_wa_phone(raw_phone: str | None) -> str | None:
    if not raw_phone:
        return None
    digits = re.sub(r"\D", "", raw_phone.strip())
    if not digits:
        return None
    if digits.startswith("0"):
        digits = "62" + digits[1:]
    elif digits.startswith("8") and 9 <= len(digits) <= 13:
        digits = "62" + digits
    if len(digits) < 9 or len(digits) > 16:
        return None
    return digits


def mark_inbound_window(raw_phone: str | None) -> None:
    norm = normalize_wa_phone(raw_phone)
    if not norm:
        return
    with _WINDOW_LOCK:
        _INBOUND_WINDOW[norm] = datetime.now(timezone.utc)


def has_active_24h_window(raw_phone: str | None) -> bool:
    norm = normalize_wa_phone(raw_phone)
    if not norm:
        return False
    now = datetime.now(timezone.utc)
    with _WINDOW_LOCK:
        ts = _INBOUND_WINDOW.get(norm)
        if not ts:
            return False
        if now - ts < timedelta(hours=24):
            return True
        del _INBOUND_WINDOW[norm]
        return False


def _format_rupiah(amount: int | float | None) -> str:
    val = int(round(float(amount or 0)))
    return f"Rp{val:,}".replace(",", ".")


def _clean_template_param(value: Any, max_len: int = 300) -> str:
    """Meta Cloud API & Wapit disallow newlines/tabs or >4 spaces inside template params."""
    text = str(value or "-").strip()
    text = re.sub(r"[\r\n\t]+", " | ", text)
    text = re.sub(r" {2,}", " ", text).strip()
    if not text:
        return "-"
    return text[:max_len]


def _post_whatsapp_payload(to_phone: str | None, payload_extra: dict[str, Any]) -> dict[str, Any]:
    if not is_whatsapp_configured():
        return {"ok": False, "skipped": True, "reason": "whatsapp_not_configured"}

    normalized = normalize_wa_phone(to_phone)
    if not normalized:
        return {"ok": False, "skipped": True, "reason": "invalid_phone"}

    base_url = settings.WHATSAPP_API_URL.strip().rstrip("/")
    phone_id = settings.WHATSAPP_PHONE_NUMBER_ID.strip()
    token = settings.WHATSAPP_ACCESS_TOKEN.strip()
    url = f"{base_url}/v21.0/{phone_id}/messages"

    payload = {
        "messaging_product": "whatsapp",
        "to": normalized,
        **payload_extra,
    }

    try:
        with httpx.Client(timeout=8.0) as client:
            resp = client.post(
                url,
                json=payload,
                headers={
                    "Authorization": f"Bearer {token}",
                    "Content-Type": "application/json",
                },
            )
        if resp.status_code >= 400:
            logger.warning(
                "WhatsApp API error (%s) sending to %s: %s",
                resp.status_code,
                normalized,
                resp.text[:250],
            )
            return {
                "ok": False,
                "status_code": resp.status_code,
                "error": resp.text[:250],
            }
        data = resp.json() if resp.content else {}
        return {"ok": True, "to": normalized, "response": data}
    except Exception as exc:
        logger.warning("WhatsApp API request failed for %s: %s", normalized, exc)
        return {"ok": False, "error": str(exc)}


def send_whatsapp_text(to_phone: str | None, text_body: str) -> dict[str, Any]:
    """Send free-form text inside an active 24h customer-initiated session window."""
    return _post_whatsapp_payload(
        to_phone,
        {
            "type": "text",
            "text": {"body": text_body[:4000]},
        },
    )


def send_whatsapp_template(
    to_phone: str | None,
    *,
    template_name: str,
    language_code: str = "id",
    header_params: list[str] | None = None,
    body_params: list[str] | None = None,
) -> dict[str, Any]:
    """Send an APPROVED WhatsApp template message (valid both inside & outside 24h window)."""
    components: list[dict[str, Any]] = []
    if header_params:
        components.append(
            {
                "type": "header",
                "parameters": [
                    {"type": "text", "text": _clean_template_param(v, 60)}
                    for v in header_params
                ],
            }
        )
    if body_params:
        components.append(
            {
                "type": "body",
                "parameters": [
                    {"type": "text", "text": _clean_template_param(v, 350)}
                    for v in body_params
                ],
            }
        )

    return _post_whatsapp_payload(
        to_phone,
        {
            "type": "template",
            "template": {
                "name": template_name,
                "language": {"code": language_code},
                "components": components,
            },
        },
    )


def send_whatsapp_merchant_alert(
    to_phone: str | None,
    *,
    store_name: str,
    title: str,
    body: str,
) -> dict[str, Any]:
    """Send store alert to merchant: uses free-form text if 24h session open, else approved template."""
    if has_active_24h_window(to_phone):
        return send_whatsapp_text(to_phone, f"*[{store_name}] {title}*\n{body}")
    return send_whatsapp_template(
        to_phone,
        template_name="pranatara_alert",
        language_code="id",
        header_params=[store_name or "Toko"],
        body_params=[title, body],
    )


def format_order_receipt_message(
    store: Store,
    order: Order,
    *,
    event_label: str = "Nota Transaksi",
    status_override: str | None = None,
    paid_at_override: datetime | None = None,
) -> str:
    created_dt = paid_at_override or order.paid_at or order.created_at
    if created_dt.tzinfo is None:
        created_dt = created_dt.replace(tzinfo=timezone.utc)
    wib_str = created_dt.astimezone(WIB_TZ).strftime("%d/%m/%Y %H:%M WIB")
    effective_status = status_override or order.status
    status_label = STATUS_LABELS.get(effective_status, effective_status)
    payment_label = order.payment_method or (
        "Kasir / Tunai" if order.channel == "offline" else "Sesuai pesanan"
    )

    item_lines: list[str] = []
    for item in order.items or []:
        variant = f" ({item.variant_name_snapshot})" if item.variant_name_snapshot else ""
        item_lines.append(
            f"- {item.product_name_snapshot}{variant}: "
            f"{item.quantity} x {_format_rupiah(item.unit_price_snapshot)} = {_format_rupiah(item.subtotal)}"
        )

    lines = [
        f"*{event_label} - {store.name}*",
        f"No. Pesanan: {order.order_number}",
        f"Tanggal: {wib_str}",
        f"Pembeli: {order.customer_name or 'Pelanggan'}",
        f"Status: {status_label}",
        f"Pembayaran: {payment_label}",
        "",
        "*Rincian Belanja:*",
        *(item_lines or ["- (Detail item tercatat di toko)"]),
        "",
        f"*Total: {_format_rupiah(order.gross_total)}*",
        "",
        f"Terima kasih telah berbelanja di {store.name}. Simpan pesan ini sebagai bukti nota resmi Anda.",
    ]
    return "\n".join(lines)


def send_customer_order_receipt_sync(
    db: Session,
    *,
    order_id: int,
    event_label: str = "Nota Transaksi",
    status_override: str | None = None,
    paid_at_override: datetime | None = None,
) -> dict[str, Any]:
    order = (
        db.query(Order)
        .options(joinedload(Order.items), joinedload(Order.store))
        .filter(Order.id == order_id)
        .first()
    )
    if not order or not order.customer_phone or not order.store:
        return {"ok": False, "skipped": True, "reason": "missing_order_or_phone"}

    if has_active_24h_window(order.customer_phone):
        msg = format_order_receipt_message(
            order.store,
            order,
            event_label=event_label,
            status_override=status_override,
            paid_at_override=paid_at_override,
        )
        return send_whatsapp_text(order.customer_phone, msg)

    created_dt = paid_at_override or order.paid_at or order.created_at
    if created_dt.tzinfo is None:
        created_dt = created_dt.replace(tzinfo=timezone.utc)
    wib_str = created_dt.astimezone(WIB_TZ).strftime("%d/%m/%Y %H:%M WIB")
    effective_status = status_override or order.status
    status_label = STATUS_LABELS.get(effective_status, effective_status)
    payment_label = order.payment_method or (
        "Kasir / Tunai" if order.channel == "offline" else "Sesuai pesanan"
    )
    item_summary_parts = [
        (
            f"{it.product_name_snapshot}"
            + (f" ({it.variant_name_snapshot})" if it.variant_name_snapshot else "")
            + f" {it.quantity}x ({_format_rupiah(it.subtotal)})"
        )
        for it in (order.items or [])
    ]
    items_summary = ", ".join(item_summary_parts) if item_summary_parts else "Detail tercatat di toko"

    return send_whatsapp_template(
        order.customer_phone,
        template_name="pranatara_nota",
        language_code="id",
        header_params=[event_label, order.store.name],
        body_params=[
            order.customer_name or "Pelanggan",
            order.order_number,
            status_label,
            wib_str,
            payment_label,
            items_summary,
            _format_rupiah(order.gross_total),
        ],
    )


def _async_receipt_worker(
    order_id: int,
    event_label: str,
    status_override: str | None = None,
    paid_at_override: datetime | None = None,
) -> None:
    db = SessionLocal()
    try:
        send_customer_order_receipt_sync(
            db,
            order_id=order_id,
            event_label=event_label,
            status_override=status_override,
            paid_at_override=paid_at_override,
        )
    except Exception as exc:
        logger.warning("Async WA receipt failed for order %s: %s", order_id, exc)
    finally:
        db.close()


def send_customer_order_receipt_async(
    order_id: int,
    *,
    event_label: str = "Nota Transaksi",
    status_override: str | None = None,
    paid_at_override: datetime | None = None,
) -> None:
    if not is_whatsapp_configured():
        return
    threading.Thread(
        target=_async_receipt_worker,
        args=(order_id, event_label, status_override, paid_at_override),
        daemon=True,
    ).start()
