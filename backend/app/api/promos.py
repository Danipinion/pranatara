import hashlib
import json
import uuid
from datetime import datetime, timedelta, timezone
from typing import Any

from fastapi import APIRouter, Depends, HTTPException, Query, status
from sqlalchemy.orm import Session, joinedload

from app.agent.tools import execute_multichannel_promo, sync_missing_agent_promos_for_store
from app.core.database import get_db
from app.core.security import require_merchant
from app.services.ai_provider import require_store_ai_configured
from app.models.models import AgentApproval, AuditEvent, Product, PromoSchedule, Store, User, utc_now
from app.schemas.promos import (
    PromoApprovalRequestResponse,
    PromoDirectPublishResponse,
    PromoScheduleCreate,
    PromoScheduleResponse,
    PromoScheduleUpdate,
)

WIB = timezone(timedelta(hours=7))

CHANNEL_LABELS = {
    "telegram": "Telegram",
    "whatsapp_draft": "Draf WhatsApp",
    "instagram_draft": "Draf Instagram",
}

router = APIRouter(prefix="/api/v1/promos", tags=["Promo Calendar"])


def _get_merchant_store(user: User, db: Session) -> Store:
    store = db.query(Store).filter(Store.user_id == user.id).first()
    if not store:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Toko belum dibuat. Silakan selesaikan onboarding terlebih dahulu.",
        )
    return store


def _compute_proposal_hash(payload: dict[str, Any]) -> str:
    canonical = json.dumps(payload, sort_keys=True, separators=(",", ":"), ensure_ascii=False)
    return hashlib.sha256(canonical.encode("utf-8")).hexdigest()


def _record_audit(
    db: Session,
    *,
    store_id: int,
    actor_user_id: int | None,
    event_type: str,
    entity_type: str,
    entity_id: str | None,
    summary: str,
    metadata: dict[str, Any] | None = None,
) -> None:
    db.add(
        AuditEvent(
            store_id=store_id,
            actor_user_id=actor_user_id,
            event_type=event_type,
            entity_type=entity_type,
            entity_id=entity_id,
            summary=summary[:300],
            metadata_json=metadata or {},
        )
    )


def _normalize_utc(dt: datetime) -> datetime:
    if dt.tzinfo is None:
        return dt.replace(tzinfo=WIB).astimezone(timezone.utc)
    return dt.astimezone(timezone.utc)


def _validate_discount(store: Store, discount_pct: int) -> None:
    max_pct = store.max_discount_pct if store.max_discount_pct is not None else 30
    if discount_pct < 0:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail="Persentase diskon tidak boleh negatif.",
        )
    if discount_pct > max_pct:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail=f"Diskon {discount_pct}% melebihi batas maksimum toko Anda ({max_pct}%). Ubah batas diskon di Pengaturan jika diperlukan.",
        )


def _compute_promo_price(product: Product | None, discount_pct: int) -> int | None:
    if product is None:
        return None
    if discount_pct > 0:
        return max(0, round(product.price * (100 - discount_pct) / 100))
    return product.promo_price


def _serialize_promo(promo: PromoSchedule) -> PromoScheduleResponse:
    product = promo.product
    return PromoScheduleResponse(
        id=promo.id,
        store_id=promo.store_id,
        product_id=promo.product_id,
        product_name=product.name if product else None,
        product_price=product.price if product else None,
        computed_promo_price=_compute_promo_price(product, promo.discount_pct),
        approval_id=promo.approval_id,
        title=promo.title,
        channel=promo.channel,
        discount_pct=promo.discount_pct,
        caption=promo.caption,
        scheduled_at=promo.scheduled_at,
        status=promo.status,
        created_at=promo.created_at,
        updated_at=promo.updated_at,
    )


@router.get("", response_model=list[PromoScheduleResponse])
def list_promos(
    status_filter: str | None = Query(default=None, alias="status"),
    channel: str | None = Query(default=None),
    user: User = Depends(require_merchant),
    db: Session = Depends(get_db),
):
    store = _get_merchant_store(user, db)
    sync_missing_agent_promos_for_store(db, store.id)
    q = (
        db.query(PromoSchedule)
        .options(joinedload(PromoSchedule.product))
        .filter(PromoSchedule.store_id == store.id)
    )

    if status_filter and status_filter.strip() and status_filter.strip().lower() != "all":
        st = status_filter.strip().lower()
        if st not in ("draft", "pending_approval", "approved", "published", "cancelled"):
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Parameter status promo tidak valid.",
            )
        q = q.filter(PromoSchedule.status == st)

    if channel and channel.strip() and channel.strip().lower() != "all":
        ch = channel.strip().lower()
        if ch not in ("telegram", "whatsapp_draft", "instagram_draft"):
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Parameter channel harus telegram, whatsapp_draft, atau instagram_draft.",
            )
        q = q.filter(PromoSchedule.channel == ch)

    promos = q.order_by(PromoSchedule.scheduled_at.asc(), PromoSchedule.id.asc()).all()
    return [_serialize_promo(p) for p in promos]


@router.post("", response_model=PromoScheduleResponse, status_code=status.HTTP_201_CREATED)
def create_promo(
    payload: PromoScheduleCreate,
    user: User = Depends(require_merchant),
    db: Session = Depends(get_db),
):
    store = _get_merchant_store(user, db)
    _validate_discount(store, payload.discount_pct)

    product: Product | None = None
    if payload.product_id is not None:
        product = (
            db.query(Product)
            .filter(Product.id == payload.product_id, Product.store_id == store.id)
            .first()
        )
        if not product:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail="Produk yang dipilih tidak ditemukan di toko Anda.",
            )

    promo = PromoSchedule(
        store_id=store.id,
        product_id=product.id if product else None,
        approval_id=None,
        title=payload.title,
        channel=payload.channel,
        discount_pct=payload.discount_pct,
        caption=payload.caption,
        scheduled_at=_normalize_utc(payload.scheduled_at),
        status="draft",
    )
    db.add(promo)
    db.flush()

    _record_audit(
        db,
        store_id=store.id,
        actor_user_id=user.id,
        event_type="promo_created",
        entity_type="promo_schedule",
        entity_id=str(promo.id),
        summary=f"Membuat draf jadwal promo '{promo.title}' ({CHANNEL_LABELS.get(promo.channel, promo.channel)})",
        metadata={
            "promo_id": promo.id,
            "product_id": promo.product_id,
            "channel": promo.channel,
            "discount_pct": promo.discount_pct,
        },
    )
    db.commit()

    saved = (
        db.query(PromoSchedule)
        .options(joinedload(PromoSchedule.product))
        .filter(PromoSchedule.id == promo.id, PromoSchedule.store_id == store.id)
        .first()
    )
    return _serialize_promo(saved)


@router.patch("/{promo_id}", response_model=PromoScheduleResponse)
def update_promo(
    promo_id: int,
    payload: PromoScheduleUpdate,
    user: User = Depends(require_merchant),
    db: Session = Depends(get_db),
):
    store = _get_merchant_store(user, db)
    require_store_ai_configured(store.id, db)
    promo = (
        db.query(PromoSchedule)
        .options(joinedload(PromoSchedule.product))
        .filter(PromoSchedule.id == promo_id, PromoSchedule.store_id == store.id)
        .first()
    )
    if not promo:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Jadwal promo tidak ditemukan.",
        )

    updates = payload.model_dump(exclude_unset=True)
    if not updates:
        return _serialize_promo(promo)

    if promo.status == "published" and any(k != "status" for k in updates.keys()):
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Jadwal promo yang sudah dipublikasikan tidak dapat diubah isinya.",
        )

    if "discount_pct" in updates and updates["discount_pct"] is not None:
        _validate_discount(store, updates["discount_pct"])

    if "product_id" in updates and updates["product_id"] is not None:
        product = (
            db.query(Product)
            .filter(Product.id == updates["product_id"], Product.store_id == store.id)
            .first()
        )
        if not product:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail="Produk yang dipilih tidak ditemukan di toko Anda.",
            )

    if "scheduled_at" in updates and updates["scheduled_at"] is not None:
        updates["scheduled_at"] = _normalize_utc(updates["scheduled_at"])

    changed_fields = list(updates.keys())
    for field, value in updates.items():
        setattr(promo, field, value)
    promo.updated_at = utc_now()

    _record_audit(
        db,
        store_id=store.id,
        actor_user_id=user.id,
        event_type="promo_updated",
        entity_type="promo_schedule",
        entity_id=str(promo.id),
        summary=f"Memperbarui jadwal promo '{promo.title}'",
        metadata={"promo_id": promo.id, "changed_fields": changed_fields},
    )
    db.commit()

    refreshed = (
        db.query(PromoSchedule)
        .options(joinedload(PromoSchedule.product))
        .filter(PromoSchedule.id == promo.id, PromoSchedule.store_id == store.id)
        .first()
    )
    return _serialize_promo(refreshed)


@router.delete("/{promo_id}")
def delete_promo(
    promo_id: int,
    user: User = Depends(require_merchant),
    db: Session = Depends(get_db),
):
    store = _get_merchant_store(user, db)
    require_store_ai_configured(store.id, db)
    promo = (
        db.query(PromoSchedule)
        .filter(PromoSchedule.id == promo_id, PromoSchedule.store_id == store.id)
        .first()
    )
    if not promo:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Jadwal promo tidak ditemukan.",
        )

    title = promo.title
    db.delete(promo)
    _record_audit(
        db,
        store_id=store.id,
        actor_user_id=user.id,
        event_type="promo_deleted",
        entity_type="promo_schedule",
        entity_id=str(promo_id),
        summary=f"Menghapus jadwal promo '{title}'",
        metadata={"promo_id": promo_id, "title": title},
    )
    db.commit()
    return {"message": f"Jadwal promo '{title}' berhasil dihapus.", "promo_id": promo_id, "deleted": True}


@router.post("/{promo_id}/request-approval", response_model=PromoApprovalRequestResponse, status_code=status.HTTP_201_CREATED)
def request_promo_approval(
    promo_id: int,
    user: User = Depends(require_merchant),
    db: Session = Depends(get_db),
):
    store = _get_merchant_store(user, db)
    require_store_ai_configured(store.id, db)
    promo = (
        db.query(PromoSchedule)
        .options(joinedload(PromoSchedule.product))
        .filter(PromoSchedule.id == promo_id, PromoSchedule.store_id == store.id)
        .first()
    )
    if not promo:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Jadwal promo tidak ditemukan.",
        )

    if promo.status in ("published", "cancelled"):
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail=f"Jadwal promo berstatus '{promo.status}' tidak dapat diajukan persetujuan lagi.",
        )

    now = utc_now()
    if promo.status == "pending_approval" and promo.approval_id is not None:
        existing_approval = (
            db.query(AgentApproval)
            .filter(AgentApproval.id == promo.approval_id, AgentApproval.store_id == store.id)
            .first()
        )
        if existing_approval and existing_approval.status == "pending":
            exp = existing_approval.expires_at
            if exp is None or (exp.replace(tzinfo=timezone.utc) if exp.tzinfo is None else exp) > now:
                raise HTTPException(
                    status_code=status.HTTP_409_CONFLICT,
                    detail="Jadwal promo ini sudah memiliki usulan persetujuan yang sedang menunggu di halaman Agen AI.",
                )

    _validate_discount(store, promo.discount_pct)

    product = promo.product
    promo_price = _compute_promo_price(product, promo.discount_pct)
    channel_label = CHANNEL_LABELS.get(promo.channel, promo.channel)
    scheduled_utc = _normalize_utc(promo.scheduled_at)
    scheduled_wib_str = scheduled_utc.astimezone(WIB).strftime("%d/%m/%Y %H:%M WIB")

    caption = promo.caption
    if not caption:
        if product and promo_price is not None and promo.discount_pct > 0:
            caption = (
                f"Promo Spesial {store.name}! {promo.title} untuk {product.name}, "
                f"hemat {promo.discount_pct}% menjadi Rp{promo_price:,} (dari Rp{product.price:,}). "
                f"Segera pesan sebelum stok habis!"
            )
        else:
            caption = f"Promo Spesial {store.name}: {promo.title}! Yuk cek katalog kami sekarang."

    if promo.channel == "telegram":
        impact_summary = (
            "Setelah disetujui, harga promo produk (jika dipilih) akan diterapkan dan pesan promosi "
            "akan dikirim ke kanal Telegram toko Anda."
        )
    else:
        impact_summary = (
            f"Setelah disetujui, harga promo produk (jika dipilih) akan diterapkan dan teks siap salin "
            f"untuk {channel_label} akan disiapkan tanpa mengirim pesan otomatis."
        )

    summary = f"Diskusi tinjauan promo '{promo.title}' via {channel_label} (jadwal {scheduled_wib_str})"
    reasoning = (
        f"Jadwal promo disiapkan oleh pemilik toko dengan diskon {promo.discount_pct}% "
        f"(dalam batas maksimum toko {store.max_discount_pct}%). "
        f"Dikirim ke ruang Agen AI untuk ditinjau, dipoles, atau direvisi sebelum Anda setujui."
    )

    proposal_payload: dict[str, Any] = {
        "action_type": "promo_post",
        "promo_schedule_id": promo.id,
        "title": promo.title,
        "product_id": promo.product_id,
        "product_name": product.name if product else None,
        "original_price": product.price if product else None,
        "promo_price": promo_price,
        "discount_pct": promo.discount_pct,
        "channel": promo.channel,
        "caption": caption,
        "scheduled_at": scheduled_utc.isoformat(),
        "summary": summary,
        "reasoning": reasoning,
        "impact_summary": impact_summary,
        "source": "promo_calendar",
    }
    proposal_hash = _compute_proposal_hash(proposal_payload)
    expires_at = now + timedelta(hours=24)
    thread_id = f"promo-{store.id}-{promo.id}-{uuid.uuid4().hex[:8]}"

    approval = AgentApproval(
        store_id=store.id,
        thread_id=thread_id,
        parent_approval_id=None,
        proposal_version=1,
        proposal_hash=proposal_hash,
        action_type="promo_post",
        payload=proposal_payload,
        status="pending",
        execution_status="not_started",
        expires_at=expires_at,
    )
    db.add(approval)
    db.flush()

    promo.approval_id = approval.id
    promo.status = "pending_approval"
    promo.updated_at = now

    _record_audit(
        db,
        store_id=store.id,
        actor_user_id=user.id,
        event_type="promo_approval_requested",
        entity_type="promo_schedule",
        entity_id=str(promo.id),
        summary=f"Mengirim jadwal promo '{promo.title}' ({channel_label}) untuk diskusi dengan Agen AI",
        metadata={
            "promo_id": promo.id,
            "approval_id": approval.id,
            "channel": promo.channel,
            "discount_pct": promo.discount_pct,
            "promo_price": promo_price,
        },
    )
    db.commit()
    db.refresh(approval)
    db.refresh(promo)

    return PromoApprovalRequestResponse(
        promo=_serialize_promo(promo),
        approval_id=approval.id,
        thread_id=approval.thread_id,
        action_type=approval.action_type,
        status=approval.status,
        proposal_version=approval.proposal_version,
        proposal_hash=approval.proposal_hash or proposal_hash,
        expires_at=approval.expires_at or expires_at,
        payload=approval.payload,
    )


@router.post("/{promo_id}/publish", response_model=PromoDirectPublishResponse)
def publish_promo_direct(
    promo_id: int,
    user: User = Depends(require_merchant),
    db: Session = Depends(get_db),
):
    store = _get_merchant_store(user, db)
    require_store_ai_configured(store.id, db)
    promo = (
        db.query(PromoSchedule)
        .options(joinedload(PromoSchedule.product))
        .filter(PromoSchedule.id == promo_id, PromoSchedule.store_id == store.id)
        .first()
    )
    if not promo:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Jadwal promo tidak ditemukan.",
        )

    if promo.status in ("published", "cancelled"):
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail=f"Jadwal promo berstatus '{promo.status}' tidak dapat diterbitkan lagi.",
        )

    _validate_discount(store, promo.discount_pct)

    product = promo.product
    promo_price = _compute_promo_price(product, promo.discount_pct)
    channel_label = CHANNEL_LABELS.get(promo.channel, promo.channel)

    caption = (promo.caption or "").strip()
    if not caption:
        if product and promo_price is not None and promo.discount_pct > 0:
            caption = (
                f"Promo Spesial {store.name}! {promo.title} untuk {product.name}, "
                f"hemat {promo.discount_pct}% menjadi Rp{promo_price:,} (dari Rp{product.price:,}). "
                f"Segera pesan sebelum stok habis!"
            ).replace(",", ".")
        else:
            caption = f"Promo Spesial {store.name}: {promo.title}! Yuk cek katalog kami sekarang."

    result = execute_multichannel_promo(
        db=db,
        store_id=store.id,
        payload={
            "promo_schedule_id": promo.id,
            "product_id": promo.product_id,
            "promo_price": promo_price,
            "discount_pct": promo.discount_pct,
            "channel": promo.channel,
            "title": promo.title,
            "caption": caption,
        },
    )

    if not result.get("ok"):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=str(result.get("error") or "Promosi belum dapat diterbitkan saat ini."),
        )

    now = utc_now()
    promo.caption = str(result.get("share_text") or caption)
    promo.status = "published"
    promo.updated_at = now

    _record_audit(
        db,
        store_id=store.id,
        actor_user_id=user.id,
        event_type="promo_published_direct",
        entity_type="promo_schedule",
        entity_id=str(promo.id),
        summary=f"Menerbitkan promo '{promo.title}' secara langsung via {channel_label}",
        metadata={
            "promo_id": promo.id,
            "channel": promo.channel,
            "discount_pct": promo.discount_pct,
            "promo_price": promo_price,
            "external_sent": bool(result.get("external_sent")),
        },
    )
    db.commit()
    db.refresh(promo)

    msg = (
        f"Promo '{promo.title}' berhasil dikirim langsung ke Telegram."
        if promo.channel == "telegram"
        else f"Promo '{promo.title}' aktif dan teks {channel_label} siap dibagikan."
    )
    return PromoDirectPublishResponse(
        promo=_serialize_promo(promo),
        delivery_mode=str(result.get("delivery_mode") or "manual_share_draft"),
        external_sent=bool(result.get("external_sent")),
        share_text=result.get("share_text"),
        wa_me_url=result.get("wa_me_url"),
        message=msg,
    )
