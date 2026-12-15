from typing import Any

from fastapi import APIRouter, Depends, HTTPException, Request, status
from pydantic import BaseModel, Field
from sqlalchemy.orm import Session

from app.core.config import settings
from app.core.database import get_db
from app.core.security import get_current_user
from app.models.models import PushSubscription, Store, User, utc_now
from app.services.web_push import is_vapid_configured, send_push_to_store_owner

router = APIRouter(prefix="/api/v1/notifications", tags=["Notifications"])


class PushKeysSchema(BaseModel):
    p256dh: str = Field(..., min_length=10, max_length=255)
    auth: str = Field(..., min_length=6, max_length=255)


class PushSubscribeRequest(BaseModel):
    endpoint: str = Field(..., min_length=10, max_length=1500)
    keys: PushKeysSchema


class PushUnsubscribeRequest(BaseModel):
    endpoint: str | None = Field(default=None, max_length=1500)


@router.get("/vapid-public-key")
def get_vapid_public_key(
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    enabled = is_vapid_configured()
    sub_count = (
        db.query(PushSubscription)
        .filter(PushSubscription.user_id == user.id, PushSubscription.is_active.is_(True))
        .count()
    )
    return {
        "enabled": enabled,
        "public_key": settings.VAPID_PUBLIC_KEY.strip() if enabled else None,
        "subscribed_count": sub_count,
    }


@router.post("/subscribe")
def subscribe_web_push(
    payload: PushSubscribeRequest,
    request: Request,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    if not is_vapid_configured():
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="Layanan notifikasi browser belum dikonfigurasi oleh admin platform.",
        )

    store = db.query(Store).filter(Store.user_id == user.id).first()
    ua = (request.headers.get("user-agent") or "")[:240] or None

    existing = (
        db.query(PushSubscription)
        .filter(PushSubscription.endpoint == payload.endpoint)
        .first()
    )
    now = utc_now()
    if existing:
        existing.user_id = user.id
        existing.store_id = store.id if store else None
        existing.p256dh = payload.keys.p256dh
        existing.auth = payload.keys.auth
        existing.user_agent = ua
        existing.is_active = True
        existing.updated_at = now
        sub = existing
    else:
        sub = PushSubscription(
            user_id=user.id,
            store_id=store.id if store else None,
            endpoint=payload.endpoint,
            p256dh=payload.keys.p256dh,
            auth=payload.keys.auth,
            user_agent=ua,
            is_active=True,
            created_at=now,
            updated_at=now,
        )
        db.add(sub)

    db.commit()
    db.refresh(sub)
    return {
        "ok": True,
        "subscription_id": sub.id,
        "message": "Notifikasi browser berhasil diaktifkan.",
    }


@router.delete("/subscribe")
def unsubscribe_web_push(
    payload: PushUnsubscribeRequest | None = None,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    q = db.query(PushSubscription).filter(PushSubscription.user_id == user.id)
    if payload and payload.endpoint:
        q = q.filter(PushSubscription.endpoint == payload.endpoint)
    updated = q.update({"is_active": False, "updated_at": utc_now()}, synchronize_session=False)
    db.commit()
    return {"ok": True, "deactivated": int(updated)}


@router.post("/test")
def send_test_web_push(
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    if not is_vapid_configured():
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="Layanan notifikasi browser belum dikonfigurasi.",
        )

    store = db.query(Store).filter(Store.user_id == user.id).first()
    active_count = (
        db.query(PushSubscription)
        .filter(PushSubscription.user_id == user.id, PushSubscription.is_active.is_(True))
        .count()
    )
    if active_count == 0:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Perangkat ini belum mengaktifkan izin notifikasi browser.",
        )

    result = send_push_to_store_owner(
        db,
        store_id=store.id if store else None,
        user_id=user.id,
        pref_key=None,
        title="Notifikasi Toko Aktif",
        body=f"Notifikasi langsung untuk {store.name if store else 'toko Anda'} siap menerima info pesanan, stok, kuota AI, dan agen.",
        url="/dashboard/pengaturan?tab=usaha&section=notifikasi",
        tag="pranatara-test-push",
    )
    db.commit()

    if result["sent"] == 0 and result.get("whatsapp_sent", 0) == 0:
        raise HTTPException(
            status_code=status.HTTP_502_BAD_GATEWAY,
            detail="Browser gagal menerima notifikasi uji coba. Silakan aktifkan ulang izin notifikasi browser.",
        )

    return {
        "ok": True,
        "sent": result["sent"],
        "whatsapp_sent": result.get("whatsapp_sent", 0),
        "failed": result["failed"],
        "removed": result["removed"],
        "message": (
            "Notifikasi uji coba berhasil dikirim ke browser dan WhatsApp toko."
            if result.get("whatsapp_sent", 0) > 0
            else "Notifikasi uji coba berhasil dikirim ke perangkat Anda."
        ),
    }
