import json
from datetime import datetime, timezone
from typing import Any

from fastapi import APIRouter, Depends, HTTPException, Request, status
from sqlalchemy.orm import Session

from app.core.database import get_db
from app.models.models import Order, PaymentWebhookEvent
from app.services.doit_payment import (
    _matches_order_attribution,
    mark_order_qris_paid,
    verify_doit_webhook_signature,
)

router = APIRouter(prefix="/api/v1/payments", tags=["Payments"])


def _parse_dt(raw: Any) -> datetime | None:
    if isinstance(raw, str) and raw.strip():
        try:
            dt = datetime.fromisoformat(raw.strip().replace("Z", "+00:00"))
            return dt if dt.tzinfo else dt.replace(tzinfo=timezone.utc)
        except ValueError:
            return None
    return None


def _resolve_order_from_webhook(db: Session, payment_data: dict[str, Any]) -> Order | None:
    ext_id = payment_data.get("id")
    reference = payment_data.get("reference")
    metadata = payment_data.get("metadata") if isinstance(payment_data.get("metadata"), dict) else {}
    raw_store_id = metadata.get("store_id")

    order: Order | None = None
    if isinstance(ext_id, str) and ext_id.strip():
        order = db.query(Order).filter(Order.external_payment_id == ext_id.strip()).first()

    if order is None and isinstance(reference, str) and reference.strip():
        q = db.query(Order).filter(Order.order_number == reference.strip())
        if raw_store_id is not None:
            try:
                q = q.filter(Order.store_id == int(raw_store_id))
            except (TypeError, ValueError):
                return None
        order = q.first()

    if order is not None and not _matches_order_attribution(order, payment_data):
        return None

    return order


@router.post("/doit/webhook")
async def receive_doit_webhook(
    request: Request,
    db: Session = Depends(get_db),
):
    raw_body = await request.body()
    signature_header = request.headers.get("PayBridge-Signature")
    if not verify_doit_webhook_signature(raw_body, signature_header):
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Tanda tangan webhook tidak valid.",
        )

    try:
        payload = json.loads(raw_body.decode("utf-8"))
    except Exception as exc:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Payload webhook tidak valid.",
        ) from exc

    if not isinstance(payload, dict):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Format payload webhook tidak valid.",
        )

    event_id = str(payload.get("id") or "").strip()
    event_type = str(payload.get("type") or "").strip()
    payment_data = payload.get("data") if isinstance(payload.get("data"), dict) else {}
    target_order = _resolve_order_from_webhook(db, payment_data) if payment_data else None

    if event_id:
        existing_evt = (
            db.query(PaymentWebhookEvent)
            .filter(PaymentWebhookEvent.event_id == event_id)
            .first()
        )
        if existing_evt:
            return {"ok": True, "duplicate": True, "event_id": event_id}

        db.add(
            PaymentWebhookEvent(
                event_id=event_id,
                provider="doit",
                event_type=event_type or "unknown",
                external_payment_id=(
                    str(payment_data.get("id")) if payment_data.get("id") else None
                ),
                store_id=target_order.store_id if target_order else None,
            )
        )

    if event_type == "webhook.test":
        db.commit()
        return {"ok": True, "event_type": "webhook.test"}

    if target_order is not None and payment_data:
        remote_status = str(payment_data.get("status") or "").lower()
        if event_type == "payment.paid" or remote_status == "paid":
            mark_order_qris_paid(
                db,
                order=target_order,
                paid_at=_parse_dt(payment_data.get("paid_at")),
                source="doit_webhook",
                external_payment_id=(
                    str(payment_data.get("id")) if payment_data.get("id") else None
                ),
            )
        elif event_type == "payment.expired" and target_order.status == "pending":
            target_order.payment_qr_content = None

    db.commit()
    return {
        "ok": True,
        "event_type": event_type,
        "store_id": target_order.store_id if target_order else None,
        "order_number": target_order.order_number if target_order else None,
    }
