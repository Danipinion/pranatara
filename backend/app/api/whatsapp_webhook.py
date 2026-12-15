import hashlib
import hmac
import json
import logging
from typing import Any

from fastapi import APIRouter, Depends, HTTPException, Query, Request, status
from fastapi.responses import PlainTextResponse
from sqlalchemy.orm import Session

from app.core.config import settings
from app.core.database import get_db
from app.models.models import Order
from app.services.whatsapp import (
    format_order_receipt_message,
    mark_inbound_window,
    normalize_wa_phone,
    send_whatsapp_text,
)

logger = logging.getLogger(__name__)

router = APIRouter(tags=["WhatsApp Webhook"])


def _verify_hub_signature(raw_body: bytes, signature_header: str | None) -> bool:
    secret = (settings.WHATSAPP_APP_SECRET or "").strip()
    if not secret:
        return True
    if not signature_header or not signature_header.startswith("sha256="):
        return False
    expected = "sha256=" + hmac.new(
        secret.encode("utf-8"),
        raw_body,
        hashlib.sha256,
    ).hexdigest()
    return hmac.compare_digest(expected, signature_header.strip())


def _find_latest_order_by_phone(db: Session, sender_phone: str) -> Order | None:
    norm = normalize_wa_phone(sender_phone)
    if not norm:
        return None
    tail = norm[-9:]
    return (
        db.query(Order)
        .filter(Order.customer_phone.isnot(None), Order.customer_phone.ilike(f"%{tail}"))
        .order_by(Order.created_at.desc(), Order.id.desc())
        .first()
    )


@router.get("/webhook")
def verify_whatsapp_webhook(
    hub_mode: str | None = Query(default=None, alias="hub.mode"),
    hub_verify_token: str | None = Query(default=None, alias="hub.verify_token"),
    hub_challenge: str | None = Query(default=None, alias="hub.challenge"),
):
    """Meta WhatsApp Cloud API / Wapit webhook challenge verification endpoint."""
    expected_token = (settings.WHATSAPP_VERIFY_TOKEN or "").strip()
    if hub_mode == "subscribe" and hub_verify_token == expected_token and hub_challenge is not None:
        return PlainTextResponse(content=hub_challenge, status_code=200)
    raise HTTPException(
        status_code=status.HTTP_403_FORBIDDEN,
        detail="Verifikasi token webhook WhatsApp tidak cocok.",
    )


@router.post("/webhook")
async def receive_whatsapp_webhook(
    request: Request,
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    """Receive incoming WhatsApp messages/status events from Wapit or Meta Cloud API."""
    raw_body = await request.body()
    sig = request.headers.get("x-hub-signature-256")
    if not _verify_hub_signature(raw_body, sig):
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Signature webhook WhatsApp tidak valid.",
        )

    try:
        payload = json.loads(raw_body.decode("utf-8")) if raw_body else {}
    except Exception:
        return {"ok": True, "ignored": "invalid_json"}

    entries = payload.get("entry") if isinstance(payload, dict) else None
    if not isinstance(entries, list):
        return {"ok": True, "processed": 0}

    processed = 0
    for entry in entries:
        changes = entry.get("changes") if isinstance(entry, dict) else None
        if not isinstance(changes, list):
            continue
        for change in changes:
            value = change.get("value") if isinstance(change, dict) else None
            if not isinstance(value, dict):
                continue
            messages = value.get("messages")
            if not isinstance(messages, list):
                continue

            for msg in messages:
                if not isinstance(msg, dict):
                    continue
                sender = str(msg.get("from") or "").strip()
                msg_type = str(msg.get("type") or "text")
                text_body = ""
                if msg_type == "text" and isinstance(msg.get("text"), dict):
                    text_body = str(msg["text"].get("body") or "").strip()
                elif isinstance(msg.get("button"), dict):
                    text_body = str(msg["button"].get("text") or "").strip()

                processed += 1
                if not sender:
                    continue

                mark_inbound_window(sender)
                latest_order = _find_latest_order_by_phone(db, sender)
                lowered = text_body.lower()
                if latest_order and latest_order.store:
                    if any(k in lowered for k in ("nota", "struk", "bukti", "pesanan", "cek")):
                        receipt_text = format_order_receipt_message(
                            latest_order.store,
                            latest_order,
                            event_label="Nota Transaksi",
                        )
                        send_whatsapp_text(sender, receipt_text)
                    else:
                        send_whatsapp_text(
                            sender,
                            (
                                f"Halo! Pesan Anda sudah diterima sistem {latest_order.store.name}.\n"
                                f"Ketik *NOTA* untuk melihat ulang rincian pesanan terakhir Anda ({latest_order.order_number})."
                            ),
                        )
                else:
                    send_whatsapp_text(
                        sender,
                        (
                            "Terima kasih telah menghubungi Pranatara.\n"
                            "Setelah Anda berbelanja dan memasukkan nomor WhatsApp, nota transaksi akan otomatis dikirim ke chat ini."
                        ),
                    )

    return {"ok": True, "processed": processed}
