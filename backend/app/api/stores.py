import hashlib
import json
import logging
import re
import uuid
from datetime import datetime, timedelta, timezone
from typing import Any

from fastapi import APIRouter, Depends, File, HTTPException, Query, UploadFile, status
from sqlalchemy.orm import Session

from app.core.database import get_db
from app.core.security import require_merchant
from app.models.models import (
    AgentApproval,
    AuditEvent,
    Product,
    Store,
    StorefrontVersion,
    User,
    default_notification_prefs,
)
from app.schemas.store import (
    OnboardingRequest,
    PublishProposalResponse,
    SlugCheckResponse,
    StorefrontDraftUpdateRequest,
    StorefrontStateResponse,
    StorefrontVersionResponse,
    StoreResponse,
    StoreUpdateRequest,
)
from app.services.storage import (
    delete_minio_object_by_url,
    upload_store_logo,
    validate_image_upload,
)

logger = logging.getLogger(__name__)
router = APIRouter(prefix="/api/v1/stores", tags=["Stores & Onboarding"])

SECTOR_DEFAULT_THEME = {
    "kuliner": {"template_type": "kuliner", "primary_color": "#b54012", "tagline": "Sajian Segar Setiap Hari"},
    "ritel": {"template_type": "ritel", "primary_color": "#1b6e68", "tagline": "Belanja Mudah & Terpercaya"},
    "jasa": {"template_type": "jasa", "primary_color": "#596b00", "tagline": "Layanan Profesional untuk Anda"},
}

RESERVED_SLUGS = {
    "admin",
    "api",
    "auth",
    "dashboard",
    "login",
    "register",
    "onboarding",
    "toko",
    "settings",
    "pengaturan",
    "health",
}


def _slugify(text: str) -> str:
    slug = re.sub(r"[^a-z0-9]+", "-", text.lower()).strip("-")
    return slug or "toko"


def _utc_now() -> datetime:
    return datetime.now(timezone.utc)


def _compute_proposal_hash(payload: dict[str, Any]) -> str:
    canonical = json.dumps(payload, sort_keys=True, separators=(",", ":"), ensure_ascii=False)
    return hashlib.sha256(canonical.encode("utf-8")).hexdigest()


def _get_merchant_store(user: User, db: Session) -> Store:
    store = db.query(Store).filter(Store.user_id == user.id).first()
    if not store:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Toko belum dibuat (silakan onboarding).",
        )
    return store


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


def _effective_store_status(store: Store) -> str:
    if store.is_published:
        return "published"
    if store.storefront_status in ("draft", "ready_for_review", "published"):
        return store.storefront_status
    return "draft"


def _effective_draft_config(store: Store) -> dict[str, Any]:
    if store.draft_theme_config:
        return dict(store.draft_theme_config)
    if store.theme_config:
        return dict(store.theme_config)
    return dict(SECTOR_DEFAULT_THEME.get(store.sector, SECTOR_DEFAULT_THEME["ritel"]))


def _compute_missing_fields(store: Store, db: Session) -> list[str]:
    missing: list[str] = []
    if not store.description or not store.description.strip():
        missing.append("Deskripsi usaha belum diisi")
    if not store.whatsapp_number or not store.whatsapp_number.strip():
        missing.append("Nomor WhatsApp kontak belum diisi")
    if not store.address or not store.city:
        missing.append("Alamat atau kota usaha belum lengkap")
    if not store.operating_hours or not store.operating_hours.strip():
        missing.append("Jam operasional toko belum diisi")

    active_products = (
        db.query(Product)
        .filter(Product.store_id == store.id, Product.is_active.is_(True))
        .all()
    )
    if not active_products:
        missing.append("Belum ada produk aktif di katalog")
    elif not any(p.image_url for p in active_products):
        missing.append("Belum ada produk yang memiliki foto")

    return missing


def _build_storefront_state(store: Store, db: Session) -> StorefrontStateResponse:
    versions = (
        db.query(StorefrontVersion)
        .filter(StorefrontVersion.store_id == store.id)
        .order_by(StorefrontVersion.version_number.desc(), StorefrontVersion.created_at.desc())
        .limit(20)
        .all()
    )
    return StorefrontStateResponse(
        store_status=_effective_store_status(store),
        is_published=store.is_published,
        slug=store.slug,
        name=store.name,
        sector=store.sector,
        description=store.description,
        operating_hours=store.operating_hours,
        whatsapp_number=store.whatsapp_number,
        live_theme_config=dict(store.theme_config or {}),
        draft_theme_config=_effective_draft_config(store),
        last_published_at=store.last_published_at,
        missing_fields=_compute_missing_fields(store, db),
        versions=[StorefrontVersionResponse.model_validate(v) for v in versions],
    )


def _diff_theme_configs(live_cfg: dict[str, Any], draft_cfg: dict[str, Any]) -> list[dict[str, Any]]:
    keys = sorted(set(live_cfg.keys()) | set(draft_cfg.keys()))
    changes: list[dict[str, Any]] = []
    for key in keys:
        before = live_cfg.get(key)
        after = draft_cfg.get(key)
        if before != after:
            changes.append({"field": key, "before": before, "after": after})
    return changes


@router.post("/onboarding", response_model=StoreResponse, status_code=status.HTTP_201_CREATED)
def complete_onboarding(
    payload: OnboardingRequest,
    user: User = Depends(require_merchant),
    db: Session = Depends(get_db),
):
    if db.query(Store).filter(Store.user_id == user.id).first():
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="User sudah memiliki toko dan menyelesaikan onboarding.",
        )

    base_slug = _slugify(payload.name)
    if base_slug in RESERVED_SLUGS:
        base_slug = f"toko-{base_slug}"
    slug = base_slug
    suffix = 1
    while db.query(Store).filter(Store.slug == slug).first():
        slug = f"{base_slug}-{suffix}"
        suffix += 1

    default_theme = dict(SECTOR_DEFAULT_THEME[payload.sector])
    store = Store(
        user_id=user.id,
        name=payload.name,
        slug=slug,
        sector=payload.sector,
        description=payload.description,
        address=payload.address,
        city=payload.city,
        province=payload.province,
        scale=payload.scale,
        target_audience=payload.target_audience,
        promo_tone=payload.promo_tone,
        whatsapp_number=payload.whatsapp_number or user.phone_number,
        operating_hours=payload.operating_hours,
        theme_config=default_theme,
        draft_theme_config=dict(default_theme),
        is_published=False,
        storefront_status="draft",
    )
    db.add(store)
    db.flush()

    _record_audit(
        db,
        store_id=store.id,
        actor_user_id=user.id,
        event_type="store_created",
        entity_type="store",
        entity_id=str(store.id),
        summary=f"Toko '{store.name}' berhasil dibuat melalui onboarding",
        metadata={"slug": store.slug, "sector": store.sector},
    )
    db.commit()
    db.refresh(store)
    return store


@router.post("/me/logo", response_model=StoreResponse)
async def upload_my_store_logo(
    file: UploadFile = File(...),
    user: User = Depends(require_merchant),
    db: Session = Depends(get_db),
):
    store = _get_merchant_store(user, db)
    data, content_type, ext = await validate_image_upload(file, label="logo usaha")
    try:
        new_logo_url = upload_store_logo(store.id, data, content_type, ext)
    except Exception as exc:
        logger.exception("Failed uploading store logo")
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="Logo usaha belum bisa disimpan saat ini. Silakan coba lagi sebentar.",
        ) from exc

    old_logo_url = store.logo_url
    store.logo_url = new_logo_url
    _record_audit(
        db,
        store_id=store.id,
        actor_user_id=user.id,
        event_type="store_logo_updated",
        entity_type="store",
        entity_id=str(store.id),
        summary="Memperbarui logo profil usaha.",
        metadata={"logo_url": new_logo_url},
    )
    db.commit()
    db.refresh(store)

    if old_logo_url and old_logo_url != new_logo_url:
        delete_minio_object_by_url(old_logo_url)

    return store


@router.delete("/me/logo", response_model=StoreResponse)
def delete_my_store_logo(
    user: User = Depends(require_merchant),
    db: Session = Depends(get_db),
):
    store = _get_merchant_store(user, db)
    old_logo_url = store.logo_url
    if old_logo_url:
        store.logo_url = None
        _record_audit(
            db,
            store_id=store.id,
            actor_user_id=user.id,
            event_type="store_logo_deleted",
            entity_type="store",
            entity_id=str(store.id),
            summary="Menghapus logo profil usaha.",
        )
        db.commit()
        db.refresh(store)
        delete_minio_object_by_url(old_logo_url)

    return store


@router.get("/check-slug", response_model=SlugCheckResponse)
def check_slug_availability(
    slug: str = Query(..., min_length=1, max_length=150),
    user: User = Depends(require_merchant),
    db: Session = Depends(get_db),
):
    normalized = _slugify(slug)
    if len(normalized) < 3 or normalized in RESERVED_SLUGS:
        return SlugCheckResponse(available=False, slug=normalized)

    existing = (
        db.query(Store)
        .filter(Store.slug == normalized, Store.user_id != user.id)
        .first()
    )
    return SlugCheckResponse(available=existing is None, slug=normalized)


@router.get("/me", response_model=StoreResponse)
def get_my_store(
    user: User = Depends(require_merchant),
    db: Session = Depends(get_db),
):
    return _get_merchant_store(user, db)


@router.patch("/me", response_model=StoreResponse)
def update_my_store(
    payload: StoreUpdateRequest,
    user: User = Depends(require_merchant),
    db: Session = Depends(get_db),
):
    store = _get_merchant_store(user, db)
    updates = payload.model_dump(exclude_unset=True)
    if not updates:
        return store

    if "slug" in updates and updates["slug"] is not None:
        normalized_slug = _slugify(updates["slug"])
        if len(normalized_slug) < 3 or normalized_slug in RESERVED_SLUGS:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Slug toko minimal 3 karakter dan tidak boleh memakai kata yang dicadangkan.",
            )
        conflict = (
            db.query(Store)
            .filter(Store.slug == normalized_slug, Store.id != store.id)
            .first()
        )
        if conflict:
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail=f"Slug '{normalized_slug}' sudah dipakai toko lain.",
            )
        updates["slug"] = normalized_slug

    if "notification_prefs" in updates and updates["notification_prefs"] is not None:
        merged_prefs = default_notification_prefs()
        if isinstance(store.notification_prefs, dict):
            for k in merged_prefs:
                if k in store.notification_prefs and isinstance(store.notification_prefs[k], bool):
                    merged_prefs[k] = store.notification_prefs[k]
        for k, v in updates["notification_prefs"].items():
            if k in merged_prefs and isinstance(v, bool):
                merged_prefs[k] = v
        updates["notification_prefs"] = merged_prefs

    changed_fields = list(updates.keys())
    for field, value in updates.items():
        setattr(store, field, value)

    _record_audit(
        db,
        store_id=store.id,
        actor_user_id=user.id,
        event_type="store_updated",
        entity_type="store",
        entity_id=str(store.id),
        summary="Memperbarui profil dan pengaturan usaha",
        metadata={"changed_fields": changed_fields},
    )
    db.commit()
    db.refresh(store)
    return store


@router.post("/me/logo", response_model=StoreResponse)
async def upload_my_store_logo(
    file: UploadFile = File(...),
    user: User = Depends(require_merchant),
    db: Session = Depends(get_db),
):
    store = _get_merchant_store(user, db)
    data, content_type, ext = await validate_image_upload(file, label="logo usaha")
    try:
        new_logo_url = upload_store_logo(store.id, data, content_type, ext)
    except Exception as exc:
        logger.exception("Failed uploading store logo")
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="Logo usaha belum bisa disimpan saat ini. Silakan coba lagi sebentar.",
        ) from exc

    old_logo_url = store.logo_url
    store.logo_url = new_logo_url
    _record_audit(
        db,
        store_id=store.id,
        actor_user_id=user.id,
        event_type="store_logo_updated",
        entity_type="store",
        entity_id=str(store.id),
        summary="Memperbarui logo profil usaha.",
        metadata={"logo_url": new_logo_url},
    )
    db.commit()
    db.refresh(store)

    if old_logo_url and old_logo_url != new_logo_url:
        delete_minio_object_by_url(old_logo_url)

    return store


@router.delete("/me/logo", response_model=StoreResponse)
def delete_my_store_logo(
    user: User = Depends(require_merchant),
    db: Session = Depends(get_db),
):
    store = _get_merchant_store(user, db)
    old_logo_url = store.logo_url
    if old_logo_url:
        store.logo_url = None
        _record_audit(
            db,
            store_id=store.id,
            actor_user_id=user.id,
            event_type="store_logo_deleted",
            entity_type="store",
            entity_id=str(store.id),
            summary="Menghapus logo profil usaha.",
        )
        db.commit()
        db.refresh(store)
        delete_minio_object_by_url(old_logo_url)

    return store


@router.get("/me/storefront", response_model=StorefrontStateResponse)
def get_my_storefront(
    user: User = Depends(require_merchant),
    db: Session = Depends(get_db),
):
    store = _get_merchant_store(user, db)
    return _build_storefront_state(store, db)


@router.patch("/me/storefront", response_model=StorefrontStateResponse)
def update_my_storefront_draft(
    payload: StorefrontDraftUpdateRequest,
    user: User = Depends(require_merchant),
    db: Session = Depends(get_db),
):
    store = _get_merchant_store(user, db)
    updates = payload.model_dump(exclude_unset=True)
    changed_fields: list[str] = []

    if "slug" in updates and updates["slug"] is not None:
        normalized_slug = _slugify(updates["slug"])
        if len(normalized_slug) < 3 or normalized_slug in RESERVED_SLUGS:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Slug toko minimal 3 karakter dan tidak boleh memakai kata yang dicadangkan.",
            )
        conflict = (
            db.query(Store)
            .filter(Store.slug == normalized_slug, Store.id != store.id)
            .first()
        )
        if conflict:
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail=f"Slug '{normalized_slug}' sudah digunakan toko lain.",
            )
        store.slug = normalized_slug
        changed_fields.append("slug")

    if "draft_theme_config" in updates and updates["draft_theme_config"] is not None:
        merged_draft = _effective_draft_config(store)
        merged_draft.update(updates["draft_theme_config"])
        store.draft_theme_config = merged_draft
        changed_fields.append("draft_theme_config")

    for field in ("operating_hours", "name", "description", "whatsapp_number"):
        if field in updates:
            setattr(store, field, updates[field])
            changed_fields.append(field)

    if not store.is_published:
        missing = _compute_missing_fields(store, db)
        store.storefront_status = "ready_for_review" if not missing else "draft"

    _record_audit(
        db,
        store_id=store.id,
        actor_user_id=user.id,
        event_type="storefront_draft_saved",
        entity_type="store",
        entity_id=str(store.id),
        summary="Menyimpan draf tampilan toko web",
        metadata={"changed_fields": changed_fields, "slug": store.slug},
    )
    db.commit()
    db.refresh(store)
    return _build_storefront_state(store, db)


@router.post("/me/storefront/publish-proposal", response_model=PublishProposalResponse, status_code=status.HTTP_201_CREATED)
def create_storefront_publish_proposal(
    user: User = Depends(require_merchant),
    db: Session = Depends(get_db),
):
    store = _get_merchant_store(user, db)
    live_config = dict(store.theme_config or {})
    draft_config = _effective_draft_config(store)
    changes = _diff_theme_configs(live_config, draft_config)
    missing_fields = _compute_missing_fields(store, db)

    if store.is_published:
        title = f"Perbarui Toko Publik: {store.name}"
        impact_summary = (
            f"Tampilan publik di /toko/{store.slug} akan diperbarui sesuai draf terbaru. "
            "Versi sebelumnya disimpan otomatis agar bisa dikembalikan kapan saja."
        )
    else:
        title = f"Terbitkan Toko Web: {store.name}"
        impact_summary = (
            f"Toko web akan mulai dapat diakses publik di tautan /toko/{store.slug} "
            "beserta daftar produk aktif Anda."
        )

    reason = (
        f"Draf konfigurasi toko memiliki {len(changes)} perubahan tampilan dibanding versi aktif."
        if changes
        else "Draf konfigurasi toko siap diterbitkan ke halaman publik."
    )

    proposal_payload: dict[str, Any] = {
        "action_type": "publish_store",
        "title": title,
        "summary": reason,
        "reason": reason,
        "slug": store.slug,
        "public_url": f"/toko/{store.slug}",
        "theme_config": draft_config,
        "live_theme_config": live_config,
        "changes": changes,
        "missing_fields": missing_fields,
        "impact_summary": impact_summary,
        "source": "storefront_editor",
    }
    proposal_hash = _compute_proposal_hash(proposal_payload)
    expires_at = _utc_now() + timedelta(hours=24)
    thread_id = f"storefront-{store.id}-{uuid.uuid4().hex[:10]}"

    approval = AgentApproval(
        store_id=store.id,
        thread_id=thread_id,
        parent_approval_id=None,
        proposal_version=1,
        proposal_hash=proposal_hash,
        action_type="publish_store",
        payload=proposal_payload,
        status="pending",
        execution_status="not_started",
        expires_at=expires_at,
    )
    db.add(approval)
    db.flush()

    if not store.is_published:
        store.storefront_status = "ready_for_review"

    _record_audit(
        db,
        store_id=store.id,
        actor_user_id=user.id,
        event_type="storefront_publish_proposed",
        entity_type="agent_approval",
        entity_id=str(approval.id),
        summary=f"Mengajukan proposal publikasi toko '{store.name}' untuk persetujuan",
        metadata={
            "approval_id": approval.id,
            "changes_count": len(changes),
            "missing_fields": missing_fields,
        },
    )
    db.commit()
    db.refresh(approval)

    return PublishProposalResponse(
        approval_id=approval.id,
        thread_id=approval.thread_id,
        action_type=approval.action_type,
        status=approval.status,
        proposal_version=approval.proposal_version,
        proposal_hash=approval.proposal_hash or proposal_hash,
        expires_at=approval.expires_at or expires_at,
        payload=approval.payload,
    )


@router.post("/me/storefront/rollback/{version_id}", response_model=StorefrontStateResponse)
def rollback_storefront_version(
    version_id: int,
    user: User = Depends(require_merchant),
    db: Session = Depends(get_db),
):
    store = _get_merchant_store(user, db)
    version = (
        db.query(StorefrontVersion)
        .filter(StorefrontVersion.id == version_id, StorefrontVersion.store_id == store.id)
        .first()
    )
    if not version:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Versi toko tidak ditemukan.",
        )

    restored_config = dict(version.theme_config or {})
    store.theme_config = restored_config
    store.draft_theme_config = dict(restored_config)
    store.is_published = True
    store.storefront_status = "published"
    store.last_published_at = _utc_now()

    _record_audit(
        db,
        store_id=store.id,
        actor_user_id=user.id,
        event_type="storefront_rolled_back",
        entity_type="storefront_version",
        entity_id=str(version.id),
        summary=f"Mengembalikan tampilan toko publik ke versi v{version.version_number}",
        metadata={
            "version_id": version.id,
            "version_number": version.version_number,
        },
    )
    db.commit()
    db.refresh(store)
    return _build_storefront_state(store, db)


@router.get("/public/{slug}", response_model=StoreResponse)
def get_public_store(slug: str, db: Session = Depends(get_db)):
    store = db.query(Store).filter(Store.slug == slug, Store.is_published.is_(True)).first()
    if not store:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Toko tidak ditemukan atau belum dipublikasikan.",
        )
    return store
