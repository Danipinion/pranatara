import json
import logging
import threading
from typing import Any

from pywebpush import WebPushException, webpush
from sqlalchemy.orm import Session

from app.core.config import settings
from app.core.database import SessionLocal
from app.models.models import PushSubscription, Store, utc_now

logger = logging.getLogger(__name__)


def is_vapid_configured() -> bool:
    return bool(settings.VAPID_PUBLIC_KEY.strip() and settings.VAPID_PRIVATE_KEY.strip())


def _is_pref_enabled(store: Store | None, pref_key: str | None) -> bool:
    if not pref_key or store is None:
        return True
    prefs = store.notification_prefs if isinstance(store.notification_prefs, dict) else {}
    val = prefs.get(pref_key)
    if isinstance(val, bool):
        return val
    return True


def _deliver_to_subscriptions(
    db: Session,
    subs: list[PushSubscription],
    *,
    title: str,
    body: str,
    url: str,
    tag: str,
) -> dict[str, int]:
    if not is_vapid_configured() or not subs:
        return {"sent": 0, "failed": 0, "removed": 0}

    payload_json = json.dumps(
        {
            "title": title,
            "body": body,
            "url": url,
            "tag": tag,
        },
        ensure_ascii=False,
    )
    vapid_claims = {"sub": settings.VAPID_CLAIM_EMAIL or "mailto:admin@pranatara.id"}

    sent = 0
    failed = 0
    removed = 0
    now = utc_now()

    for sub in subs:
        if not sub.is_active:
            continue
        subscription_info = {
            "endpoint": sub.endpoint,
            "keys": {"p256dh": sub.p256dh, "auth": sub.auth},
        }
        try:
            webpush(
                subscription_info=subscription_info,
                data=payload_json,
                vapid_private_key=settings.VAPID_PRIVATE_KEY.strip(),
                vapid_claims=vapid_claims,
                ttl=3600,
            )
            sub.last_sent_at = now
            sent += 1
        except WebPushException as exc:
            status_code = getattr(getattr(exc, "response", None), "status_code", None)
            if status_code in (404, 410):
                sub.is_active = False
                removed += 1
            else:
                failed += 1
                logger.warning("WebPush failed (status=%s) for sub %s: %s", status_code, sub.id, exc)
        except Exception as exc:
            failed += 1
            logger.warning("WebPush unexpected error for sub %s: %s", sub.id, exc)

    db.flush()
    return {"sent": sent, "failed": failed, "removed": removed}


def send_push_to_store_owner(
    db: Session,
    *,
    store_id: int | None = None,
    user_id: int | None = None,
    pref_key: str | None = None,
    title: str,
    body: str,
    url: str = "/dashboard/ringkasan",
    tag: str = "pranatara-alert",
) -> dict[str, int]:
    """Send encrypted VAPID Web Push synchronously within caller session if enabled."""
    if not is_vapid_configured():
        return {"sent": 0, "failed": 0, "removed": 0}

    store: Store | None = None
    if store_id is not None:
        store = db.query(Store).filter(Store.id == store_id).first()
    elif user_id is not None:
        store = db.query(Store).filter(Store.user_id == user_id).first()

    if not _is_pref_enabled(store, pref_key):
        return {"sent": 0, "failed": 0, "removed": 0}

    target_user_id = user_id or (store.user_id if store else None)
    if target_user_id is None:
        return {"sent": 0, "failed": 0, "removed": 0}

    subs = (
        db.query(PushSubscription)
        .filter(
            PushSubscription.user_id == target_user_id,
            PushSubscription.is_active.is_(True),
        )
        .all()
    )
    if not subs:
        return {"sent": 0, "failed": 0, "removed": 0}

    return _deliver_to_subscriptions(db, subs, title=title, body=body, url=url, tag=tag)


def _async_push_worker(kwargs: dict[str, Any]) -> None:
    db = SessionLocal()
    try:
        send_push_to_store_owner(db, **kwargs)
        db.commit()
    except Exception as exc:
        logger.warning("Async WebPush worker failed: %s", exc)
    finally:
        db.close()


def trigger_push_notification_async(
    *,
    store_id: int | None = None,
    user_id: int | None = None,
    pref_key: str | None = None,
    title: str,
    body: str,
    url: str = "/dashboard/ringkasan",
    tag: str = "pranatara-alert",
) -> None:
    """Fire-and-forget Web Push on a daemon thread so request latency stays unaffected."""
    if not is_vapid_configured():
        return
    kwargs = {
        "store_id": store_id,
        "user_id": user_id,
        "pref_key": pref_key,
        "title": title,
        "body": body,
        "url": url,
        "tag": tag,
    }
    threading.Thread(target=_async_push_worker, args=(kwargs,), daemon=True).start()
