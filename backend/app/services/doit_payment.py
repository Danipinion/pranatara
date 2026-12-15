import hashlib
import hmac
import logging
from dataclasses import dataclass
from datetime import datetime, timezone
from typing import Any

import httpx
from fastapi import HTTPException, status
from sqlalchemy.orm import Session

from app.core.config import settings
from app.models.models import AuditEvent, Order, Store, utc_now
from app.services.web_push import trigger_push_notification_async
from app.services.whatsapp import send_customer_order_receipt_async

logger = logging.getLogger(__name__)


@dataclass
class DoitPlatformCredentials:
    api_key: str
    webhook_secret: str | None
    environment: str  # "sandbox" | "live"


def is_valid_doit_api_key(key: str | None) -> bool:
    clean = (key or "").strip()
    if len(clean) < 10:
        return False
    lowered = clean.lower()
    if "your_" in lowered or "placeholder" in lowered or "changeme" in lowered:
        return False
    return clean.startswith("pb_test_") or clean.startswith("pb_live_")


def is_valid_doit_secret(secret: str | None) -> bool:
    clean = (secret or "").strip()
    if len(clean) < 8:
        return False
    lowered = clean.lower()
    return not ("your_" in lowered or "placeholder" in lowered or "changeme" in lowered)


def detect_doit_environment(api_key: str) -> str:
    return "live" if api_key.strip().startswith("pb_live_") else "sandbox"


def _parse_iso_dt(raw: Any) -> datetime | None:
    if isinstance(raw, datetime):
        return raw if raw.tzinfo else raw.replace(tzinfo=timezone.utc)
    if isinstance(raw, str) and raw.strip():
        try:
            dt = datetime.fromisoformat(raw.strip().replace("Z", "+00:00"))
            return dt if dt.tzinfo else dt.replace(tzinfo=timezone.utc)
        except ValueError:
            return None
    return None


def get_platform_doit_credentials() -> DoitPlatformCredentials | None:
    if not is_valid_doit_api_key(settings.DOIT_API_KEY):
        return None
    api_key = settings.DOIT_API_KEY.strip()
    secret = (
        settings.DOIT_WEBHOOK_SECRET.strip()
        if is_valid_doit_secret(settings.DOIT_WEBHOOK_SECRET)
        else None
    )
    return DoitPlatformCredentials(
        api_key=api_key,
        webhook_secret=secret,
        environment=detect_doit_environment(api_key),
    )


def _build_doit_headers(
    creds: DoitPlatformCredentials,
    idempotency_key: str | None = None,
) -> dict[str, str]:
    headers = {
        "Authorization": f"Bearer {creds.api_key}",
        "Content-Type": "application/json",
    }
    if idempotency_key:
        headers["Idempotency-Key"] = idempotency_key
    return headers


def test_platform_doit_connection() -> tuple[bool, bool, str, str]:
    """Read-only check against GET /v1/methods?amount=10000 using platform DOIT_API_KEY."""
    creds = get_platform_doit_credentials()
    if creds is None:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Layanan pembayaran QRIS platform belum diaktifkan di konfigurasi server.",
        )

    base_url = settings.DOIT_BASE_URL.rstrip("/")
    try:
        with httpx.Client(timeout=12.0) as client:
            resp = client.get(
                f"{base_url}/v1/methods",
                params={"amount": 10000},
                headers=_build_doit_headers(creds),
            )
    except httpx.TimeoutException as exc:
        raise HTTPException(
            status_code=status.HTTP_504_GATEWAY_TIMEOUT,
            detail="Koneksi ke layanan pembayaran kehabisan waktu. Silakan coba lagi.",
        ) from exc
    except httpx.RequestError as exc:
        raise HTTPException(
            status_code=status.HTTP_502_BAD_GATEWAY,
            detail="Tidak dapat terhubung ke layanan pembayaran QRIS saat ini.",
        ) from exc

    if resp.status_code in (401, 403):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Kunci pembayaran QRIS platform belum valid atau tidak memiliki izin.",
        )
    if resp.status_code >= 400:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Gagal memverifikasi layanan pembayaran QRIS platform.",
        )

    data = resp.json()
    env_name = "live" if data.get("environment") == "live" else creds.environment
    methods = data.get("data") or []
    qris_enabled = any(
        isinstance(m, dict) and (m.get("rail") == "qris" or m.get("code") == "qris")
        for m in methods
    )
    if qris_enabled:
        detail = (
            "Pembayaran QRIS siap digunakan (mode uji coba)."
            if env_name == "sandbox"
            else "Pembayaran QRIS aktif dan siap menerima pembayaran langsung."
        )
    else:
        detail = "Layanan terhubung, namun metode QRIS belum aktif pada akun platform."
    return True, qris_enabled, env_name, detail


def create_doit_qris_payment(
    db: Session,
    *,
    store: Store,
    order: Order,
    customer_name: str,
    customer_phone: str | None = None,
) -> dict[str, Any]:
    creds = get_platform_doit_credentials()
    if creds is None:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="Pembayaran QRIS belum tersedia saat ini. Silakan pilih metode pembayaran lain atau hubungi WhatsApp toko.",
        )

    if int(order.gross_total or 0) < 1000:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Minimal total pesanan untuk pembayaran QRIS adalah Rp1.000.",
        )

    base_url = settings.DOIT_BASE_URL.rstrip("/")
    customer_obj: dict[str, str] = {"name": customer_name.strip()[:80]}
    if customer_phone and customer_phone.strip():
        customer_obj["phone"] = customer_phone.strip()[:30]

    # Every store & order sends a unique reference (with store_id) and explicit store metadata
    # so identical amounts across different stores never collide or misroute.
    payload: dict[str, Any] = {
        "amount": int(order.gross_total),
        "rail": "qris",
        "reference": order.order_number,
        "expires_in": 3600,
        "customer": customer_obj,
        "metadata": {
            "store_id": store.id,
            "store_slug": store.slug,
            "store_name": store.name,
            "order_number": order.order_number,
        },
    }

    try:
        with httpx.Client(timeout=15.0) as client:
            resp = client.post(
                f"{base_url}/v1/payments",
                headers=_build_doit_headers(creds, idempotency_key=order.order_number),
                json=payload,
            )
    except httpx.TimeoutException as exc:
        raise HTTPException(
            status_code=status.HTTP_504_GATEWAY_TIMEOUT,
            detail="Pembuatan kode QRIS kehabisan waktu. Silakan coba lagi.",
        ) from exc
    except httpx.RequestError as exc:
        raise HTTPException(
            status_code=status.HTTP_502_BAD_GATEWAY,
            detail="Layanan pembayaran QRIS sedang tidak terjangkau. Silakan coba sesaat lagi.",
        ) from exc

    if resp.status_code >= 400:
        err_code = ""
        try:
            err_code = str(resp.json().get("error", {}).get("code") or "")
        except Exception:
            pass
        logger.warning("doit.id create QRIS failed (%s): code=%s", resp.status_code, err_code)
        if err_code == "amount_out_of_range":
            detail = "Nominal pesanan melebihi batas transaksi QRIS."
        elif err_code in {"method_disabled", "method_unavailable", "rail_not_live"}:
            detail = "Metode QRIS sedang belum aktif. Silakan pilih metode pembayaran lain."
        else:
            detail = "Kode QRIS belum berhasil dibuat. Silakan coba lagi atau pilih metode pembayaran lain."
        raise HTTPException(
            status_code=status.HTTP_502_BAD_GATEWAY,
            detail=detail,
        )

    data = resp.json()
    order.payment_method = "QRIS"
    order.payment_provider = "doit_qris"
    order.external_payment_id = str(data.get("id") or "")
    order.payment_qr_content = data.get("qr_content")
    order.payment_hosted_url = data.get("hosted_url")
    order.payment_expires_at = _parse_iso_dt(data.get("expires_at"))

    return {
        "payment_id": order.external_payment_id,
        "status": str(data.get("status") or "pending"),
        "qr_content": order.payment_qr_content,
        "hosted_url": order.payment_hosted_url,
        "expires_at": order.payment_expires_at,
        "fee_amount": int(data.get("fee_amount") or 0),
        "total_amount": int(data.get("total_amount") or order.gross_total),
        "environment": creds.environment,
        "store_routing": "platform",
    }


def mark_order_qris_paid(
    db: Session,
    *,
    order: Order,
    paid_at: datetime | None = None,
    source: str = "webhook",
    external_payment_id: str | None = None,
) -> bool:
    """Idempotently transition an order to paid status. Returns True if status changed."""
    if external_payment_id and not order.external_payment_id:
        order.external_payment_id = external_payment_id

    if order.status in ("paid", "completed"):
        if order.paid_at is None:
            order.paid_at = paid_at or utc_now()
        return False

    if order.status == "cancelled":
        return False

    resolved_paid_at = paid_at or utc_now()
    prev_status = order.status
    order.status = "paid"
    order.paid_at = resolved_paid_at
    order.updated_at = utc_now()

    db.add(
        AuditEvent(
            store_id=order.store_id,
            actor_user_id=None,
            event_type="qris_payment_paid",
            entity_type="order",
            entity_id=str(order.id),
            summary=(
                f"Pembayaran QRIS pesanan {order.order_number} lunas (Rp{int(order.gross_total or 0):,})"
            ).replace(",", "."),
            metadata_json={
                "order_id": order.id,
                "order_number": order.order_number,
                "external_payment_id": order.external_payment_id,
                "previous_status": prev_status,
                "new_status": "paid",
                "source": source,
            },
        )
    )
    trigger_push_notification_async(
        store_id=order.store_id,
        pref_key="qris_payment_paid",
        title=f"Pembayaran QRIS Lunas ({order.order_number})",
        body=(
            f"Pembayaran sebesar Rp{int(order.gross_total or 0):,} berhasil diverifikasi."
        ).replace(",", "."),
        url="/dashboard/pesanan",
        tag=f"qris-paid-{order.id}",
    )
    if order.customer_phone:
        send_customer_order_receipt_async(
            order.id,
            event_label="Nota Pembayaran Lunas",
            status_override="paid",
            paid_at_override=resolved_paid_at,
        )
    return True


def _matches_order_attribution(order: Order, data: dict[str, Any]) -> bool:
    """Ensure remote payment belongs strictly to this exact store and order."""
    ext_id = data.get("id")
    if order.external_payment_id and isinstance(ext_id, str) and ext_id.strip():
        if order.external_payment_id.strip() != ext_id.strip():
            return False

    reference = data.get("reference")
    if isinstance(reference, str) and reference.strip():
        if reference.strip() != order.order_number:
            return False

    metadata = data.get("metadata")
    if isinstance(metadata, dict) and metadata.get("store_id") is not None:
        try:
            if int(metadata["store_id"]) != order.store_id:
                return False
        except (TypeError, ValueError):
            return False

    return True


def sync_doit_payment_status(
    db: Session,
    *,
    store: Store,
    order: Order,
) -> dict[str, Any]:
    """Fetch latest payment state from doit.id GET /v1/payments/{id} and sync Order if paid."""
    if order.payment_provider != "doit_qris" or not order.external_payment_id:
        return {}
    if order.status in ("paid", "completed", "cancelled"):
        return {"status": order.status}

    creds = get_platform_doit_credentials()
    if creds is None:
        return {}

    base_url = settings.DOIT_BASE_URL.rstrip("/")
    try:
        with httpx.Client(timeout=8.0) as client:
            resp = client.get(
                f"{base_url}/v1/payments/{order.external_payment_id}",
                headers=_build_doit_headers(creds),
            )
    except httpx.RequestError:
        return {}

    if resp.status_code >= 400:
        return {}

    data = resp.json()
    if not _matches_order_attribution(order, data):
        logger.warning(
            "Store attribution mismatch for order %s (store %s) vs payment %s",
            order.order_number,
            store.id,
            order.external_payment_id,
        )
        return {}

    remote_status = str(data.get("status") or "").lower()
    if data.get("qr_content"):
        order.payment_qr_content = data.get("qr_content")
    if data.get("hosted_url"):
        order.payment_hosted_url = data.get("hosted_url")
    if data.get("expires_at"):
        order.payment_expires_at = _parse_iso_dt(data.get("expires_at"))

    if remote_status == "paid":
        mark_order_qris_paid(
            db,
            order=order,
            paid_at=_parse_iso_dt(data.get("paid_at")),
            source="doit_status_sync",
            external_payment_id=str(data.get("id") or order.external_payment_id),
        )

    db.commit()
    db.refresh(order)
    return data


def verify_doit_webhook_signature(
    raw_body: bytes,
    signature_header: str | None,
) -> bool:
    """Verify PayBridge-Signature: t=<timestamp>,v1=<hex_hmac_sha256> against platform DOIT_WEBHOOK_SECRET."""
    if not signature_header or not is_valid_doit_secret(settings.DOIT_WEBHOOK_SECRET):
        return False

    secret = settings.DOIT_WEBHOOK_SECRET.strip()
    parts: dict[str, str] = {}
    for segment in signature_header.split(","):
        if "=" not in segment:
            continue
        k, v = segment.split("=", 1)
        parts[k.strip()] = v.strip()

    ts = parts.get("t")
    sig = parts.get("v1")
    if not ts or not sig:
        return False

    signed_payload = f"{ts}.".encode("utf-8") + raw_body
    expected = hmac.new(
        secret.encode("utf-8"),
        signed_payload,
        hashlib.sha256,
    ).hexdigest()
    return hmac.compare_digest(sig.lower(), expected.lower())
