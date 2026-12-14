import hashlib
import json
import logging
import re
import uuid
from datetime import datetime, timedelta, timezone
from typing import Any

from urllib.parse import quote

from fastapi import APIRouter, Depends, File, HTTPException, Query, UploadFile, status
from sqlalchemy.orm import Session, selectinload

from app.agent.tools import execute_publish_store
from app.core.database import get_db
from app.core.security import require_merchant
from app.models.models import (
    AgentApproval,
    AuditEvent,
    Order,
    OrderItem,
    Product,
    ProductVariant,
    StockMovement,
    Store,
    StorefrontVersion,
    User,
    default_notification_prefs,
)
from app.schemas.store import (
    OnboardingRequest,
    PublicOrderCreateRequest,
    PublicOrderCreateResponse,
    PublicOrderItemSummary,
    PublicProductResponse,
    PublicProductVariantResponse,
    PublicStoreChatRequest,
    PublicStoreChatResponse,
    PublicStorefrontResponse,
    PublicStoreProfileResponse,
    PublishProposalResponse,
    SlugCheckResponse,
    StorefrontAIAssistRequest,
    StorefrontAIAssistResponse,
    StorefrontBannerUploadResponse,
    StorefrontDraftUpdateRequest,
    StorefrontStateResponse,
    StorefrontVersionResponse,
    StoreResponse,
    StoreUpdateRequest,
)
from app.services.storage import (
    delete_minio_object_by_url,
    upload_store_banner,
    upload_store_logo,
    validate_image_upload,
)
from app.services.storefront_assistant import answer_buyer_question
from app.services.storefront_cms_ai import generate_storefront_cms_update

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
        # Sector template stays tied to store.sector
        merged_draft["template_type"] = store.sector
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


@router.post("/me/storefront/banner", response_model=StorefrontBannerUploadResponse)
async def upload_storefront_hero_banner(
    file: UploadFile = File(...),
    user: User = Depends(require_merchant),
    db: Session = Depends(get_db),
):
    store = _get_merchant_store(user, db)
    data, content_type, ext = await validate_image_upload(file, label="gambar sampul toko")
    try:
        new_banner_url = upload_store_banner(store.id, data, content_type, ext)
    except Exception as exc:
        logger.exception("Failed uploading storefront banner")
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="Gambar sampul belum bisa disimpan saat ini. Silakan coba lagi sebentar.",
        ) from exc

    draft = _effective_draft_config(store)
    old_banner_url = draft.get("hero_image_url") if isinstance(draft.get("hero_image_url"), str) else None
    draft["hero_image_url"] = new_banner_url
    draft["template_type"] = store.sector
    store.draft_theme_config = draft

    _record_audit(
        db,
        store_id=store.id,
        actor_user_id=user.id,
        event_type="storefront_draft_saved",
        entity_type="store",
        entity_id=str(store.id),
        summary="Mengunggah gambar sampul tampilan toko web.",
        metadata={"hero_image_url": new_banner_url},
    )
    db.commit()
    db.refresh(store)

    live_banner = (store.theme_config or {}).get("hero_image_url") if isinstance(store.theme_config, dict) else None
    if old_banner_url and old_banner_url != new_banner_url and old_banner_url != live_banner:
        delete_minio_object_by_url(old_banner_url)

    return StorefrontBannerUploadResponse(
        hero_image_url=new_banner_url,
        draft_theme_config=dict(store.draft_theme_config or {}),
    )


@router.delete("/me/storefront/banner", response_model=StorefrontBannerUploadResponse)
def delete_storefront_hero_banner(
    user: User = Depends(require_merchant),
    db: Session = Depends(get_db),
):
    store = _get_merchant_store(user, db)
    draft = _effective_draft_config(store)
    old_banner_url = draft.get("hero_image_url") if isinstance(draft.get("hero_image_url"), str) else None
    draft["hero_image_url"] = None
    draft["template_type"] = store.sector
    store.draft_theme_config = draft
    db.commit()
    db.refresh(store)

    live_banner = (store.theme_config or {}).get("hero_image_url") if isinstance(store.theme_config, dict) else None
    if old_banner_url and old_banner_url != live_banner:
        delete_minio_object_by_url(old_banner_url)

    return StorefrontBannerUploadResponse(
        hero_image_url=None,
        draft_theme_config=dict(store.draft_theme_config or {}),
    )


@router.post("/me/storefront/ai-assist", response_model=StorefrontAIAssistResponse)
def ai_assist_storefront_design(
    payload: StorefrontAIAssistRequest,
    user: User = Depends(require_merchant),
    db: Session = Depends(get_db),
):
    store = _get_merchant_store(user, db)
    products = _load_public_products(store.id, db)
    base_config = dict(payload.current_config or _effective_draft_config(store))
    updated_config, summary, changed_sections, source = generate_storefront_cms_update(
        store=store,
        products=products,
        current_config=base_config,
        instruction=payload.instruction,
    )
    return StorefrontAIAssistResponse(
        updated_config=updated_config,
        summary=summary,
        changed_sections=changed_sections,
        source="ai" if source == "ai" else "smart_preset",
    )


@router.post("/me/storefront/publish", response_model=StorefrontStateResponse)
def publish_my_storefront_direct(
    user: User = Depends(require_merchant),
    db: Session = Depends(get_db),
):
    store = _get_merchant_store(user, db)
    draft_config = _effective_draft_config(store)
    draft_config["template_type"] = store.sector

    result = execute_publish_store(
        db=db,
        store_id=store.id,
        theme_config=draft_config,
        actor_user_id=user.id,
    )
    if not result.get("ok"):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=str(result.get("error") or "Toko belum dapat diterbitkan saat ini."),
        )

    _record_audit(
        db,
        store_id=store.id,
        actor_user_id=user.id,
        event_type="storefront_published_direct",
        entity_type="store",
        entity_id=str(store.id),
        summary=f"Menerbitkan tampilan toko '{store.name}' secara langsung (Versi #{result.get('version_number')})",
        metadata={
            "slug": store.slug,
            "version_number": result.get("version_number"),
            "direct_publish": True,
        },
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


def _normalize_whatsapp_digits(raw: str | None) -> str | None:
    if not raw:
        return None
    digits = re.sub(r"\D+", "", raw)
    if not digits:
        return None
    if digits.startswith("0"):
        digits = "62" + digits[1:]
    elif not digits.startswith("62") and len(digits) >= 9:
        digits = "62" + digits
    return digits


def _get_published_store_or_404(slug: str, db: Session) -> Store:
    normalized = slug.strip().lower()
    store = db.query(Store).filter(Store.slug == normalized, Store.is_published.is_(True)).first()
    if not store:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Toko tidak ditemukan atau belum dipublikasikan.",
        )
    return store


def _load_public_products(store_id: int, db: Session) -> list[Product]:
    return (
        db.query(Product)
        .options(selectinload(Product.variants))
        .filter(Product.store_id == store_id, Product.is_active.is_(True))
        .order_by(Product.sales_count.desc(), Product.created_at.desc(), Product.id.desc())
        .all()
    )


def _serialize_public_product(product: Product) -> PublicProductResponse:
    active_variants = [
        PublicProductVariantResponse.model_validate(v)
        for v in (product.variants or [])
        if v.is_active
    ]
    return PublicProductResponse(
        id=product.id,
        name=product.name,
        category=product.category,
        sku=product.sku,
        description=product.description,
        price=product.price,
        promo_price=product.promo_price,
        stock=product.stock,
        sales_count=product.sales_count,
        image_url=product.image_url,
        variants=active_variants,
        created_at=product.created_at,
    )


@router.get("/public/{slug}", response_model=PublicStorefrontResponse)
def get_public_store(slug: str, db: Session = Depends(get_db)):
    store = _get_published_store_or_404(slug, db)
    products = _load_public_products(store.id, db)
    serialized_products = [_serialize_public_product(p) for p in products]
    categories = sorted(
        {
            p.category.strip()
            for p in products
            if p.category and p.category.strip()
        }
    )
    return PublicStorefrontResponse(
        store=PublicStoreProfileResponse.model_validate(store),
        products=serialized_products,
        categories=categories,
    )


@router.post(
    "/public/{slug}/orders",
    response_model=PublicOrderCreateResponse,
    status_code=status.HTTP_201_CREATED,
)
def create_public_store_order(
    slug: str,
    payload: PublicOrderCreateRequest,
    db: Session = Depends(get_db),
):
    store = _get_published_store_or_404(slug, db)
    allow_preorder = (store.ai_oos_behavior or "suggest_alternative") == "allow_preorder"

    products_cache: dict[int, Product] = {}
    variants_cache: dict[int, ProductVariant] = {}
    requested_product_qty: dict[int, int] = {}
    requested_variant_qty: dict[int, int] = {}
    prepared_items: list[dict[str, Any]] = []
    gross_total = 0

    for item_in in payload.items:
        product = products_cache.get(item_in.product_id)
        if product is None:
            product = (
                db.query(Product)
                .filter(
                    Product.id == item_in.product_id,
                    Product.store_id == store.id,
                    Product.is_active.is_(True),
                )
                .first()
            )
            if not product:
                raise HTTPException(
                    status_code=status.HTTP_404_NOT_FOUND,
                    detail="Salah satu produk yang dipilih sudah tidak tersedia di toko ini.",
                )
            products_cache[product.id] = product

        base_price = (
            product.promo_price
            if product.promo_price is not None and product.promo_price < product.price
            else product.price
        )
        variant: ProductVariant | None = None
        if item_in.variant_id is not None:
            variant = variants_cache.get(item_in.variant_id)
            if variant is None:
                variant = (
                    db.query(ProductVariant)
                    .filter(
                        ProductVariant.id == item_in.variant_id,
                        ProductVariant.product_id == product.id,
                        ProductVariant.store_id == store.id,
                        ProductVariant.is_active.is_(True),
                    )
                    .first()
                )
                if not variant:
                    raise HTTPException(
                        status_code=status.HTTP_404_NOT_FOUND,
                        detail=f"Varian untuk produk '{product.name}' tidak ditemukan.",
                    )
                variants_cache[variant.id] = variant

            next_v_qty = requested_variant_qty.get(variant.id, 0) + item_in.quantity
            if variant.stock < next_v_qty and not allow_preorder:
                raise HTTPException(
                    status_code=status.HTTP_400_BAD_REQUEST,
                    detail=f"Stok varian '{variant.name}' pada '{product.name}' tidak mencukupi (tersisa {variant.stock}).",
                )
            requested_variant_qty[variant.id] = next_v_qty
            unit_price = max(0, base_price + (variant.price_delta or 0))
        else:
            next_p_qty = requested_product_qty.get(product.id, 0) + item_in.quantity
            if product.stock < next_p_qty and not allow_preorder:
                raise HTTPException(
                    status_code=status.HTTP_400_BAD_REQUEST,
                    detail=f"Stok '{product.name}' tidak mencukupi (tersisa {product.stock}).",
                )
            requested_product_qty[product.id] = next_p_qty
            unit_price = max(0, base_price)

        subtotal = unit_price * item_in.quantity
        gross_total += subtotal
        prepared_items.append(
            {
                "product": product,
                "variant": variant,
                "unit_price": unit_price,
                "quantity": item_in.quantity,
                "subtotal": subtotal,
            }
        )

    now_wib = _utc_now().astimezone(timezone(timedelta(hours=7)))
    order_number = f"ORD-{now_wib.strftime('%Y%m%d')}-{store.id}-{uuid.uuid4().hex[:6].upper()}"

    note_parts: list[str] = []
    if payload.customer_phone and payload.customer_phone.strip():
        note_parts.append(f"WA Pembeli: {payload.customer_phone.strip()}")
    if payload.payment_method and payload.payment_method.strip():
        note_parts.append(f"Pembayaran: {payload.payment_method.strip()}")
    if payload.delivery_option and payload.delivery_option.strip():
        note_parts.append(f"Layanan: {payload.delivery_option.strip()}")
    if payload.delivery_address and payload.delivery_address.strip():
        note_parts.append(f"Alamat: {payload.delivery_address.strip()}")
    if payload.note and payload.note.strip():
        note_parts.append(f"Catatan: {payload.note.strip()}")
    combined_note = " | ".join(note_parts) if note_parts else None

    order = Order(
        store_id=store.id,
        order_number=order_number,
        channel="online",
        status="pending",
        customer_name=payload.customer_name.strip(),
        note=combined_note,
        gross_total=gross_total,
        created_by_user_id=None,
    )
    db.add(order)
    db.flush()

    summary_items: list[PublicOrderItemSummary] = []
    for entry in prepared_items:
        product = entry["product"]
        variant = entry["variant"]
        qty = entry["quantity"]
        unit_price = entry["unit_price"]
        subtotal = entry["subtotal"]

        db.add(
            OrderItem(
                order_id=order.id,
                product_id=product.id,
                variant_id=variant.id if variant else None,
                product_name_snapshot=product.name,
                variant_name_snapshot=variant.name if variant else None,
                unit_price_snapshot=unit_price,
                quantity=qty,
                subtotal=subtotal,
            )
        )

        # Deduct stock when available (preorder allows 0-stock items to stay at 0)
        stock_before = int(product.stock or 0)
        deduct_product = min(stock_before, qty)
        if deduct_product > 0:
            product.stock = stock_before - deduct_product
            db.add(
                StockMovement(
                    store_id=store.id,
                    product_id=product.id,
                    actor_user_id=None,
                    delta=-deduct_product,
                    stock_before=stock_before,
                    stock_after=product.stock,
                    reason_type="online_sale",
                    note=f"Pesanan toko web {order_number}",
                )
            )
        if variant is not None:
            v_before = int(variant.stock or 0)
            variant.stock = max(0, v_before - qty)
        product.sales_count = int(product.sales_count or 0) + qty

        summary_items.append(
            PublicOrderItemSummary(
                product_id=product.id,
                variant_id=variant.id if variant else None,
                product_name=product.name,
                variant_name=variant.name if variant else None,
                unit_price=unit_price,
                quantity=qty,
                subtotal=subtotal,
            )
        )

    _record_audit(
        db,
        store_id=store.id,
        actor_user_id=None,
        event_type="online_order_created",
        entity_type="order",
        entity_id=str(order.id),
        summary=f"Pesanan toko web {order_number} dari {order.customer_name} (Rp{gross_total:,})",
        metadata={
            "order_id": order.id,
            "order_number": order_number,
            "channel": "online",
            "gross_total": gross_total,
            "items_count": len(summary_items),
        },
    )
    db.commit()
    db.refresh(order)

    wa_digits = _normalize_whatsapp_digits(store.whatsapp_number)
    whatsapp_url: str | None = None
    if wa_digits:
        item_lines = "\n".join(
            f"- {it.product_name}"
            + (f" ({it.variant_name})" if it.variant_name else "")
            + f" x{it.quantity} = Rp{it.subtotal:,}".replace(",", ".")
            for it in summary_items
        )
        total_formatted = f"Rp{gross_total:,}".replace(",", ".")
        wa_lines = [
            f"Halo {store.name}, saya baru membuat pesanan di toko web:",
            f"Nomor Pesanan: {order_number}",
            f"Nama: {order.customer_name}",
            "",
            "Rincian Pesanan:",
            item_lines,
            f"Total: {total_formatted}",
        ]
        if payload.payment_method:
            wa_lines.append(f"Pembayaran: {payload.payment_method}")
        if payload.delivery_option:
            wa_lines.append(f"Layanan: {payload.delivery_option}")
        if payload.delivery_address:
            wa_lines.append(f"Alamat: {payload.delivery_address}")
        if payload.note:
            wa_lines.append(f"Catatan: {payload.note}")
        whatsapp_url = f"https://wa.me/{wa_digits}?text={quote('\n'.join(wa_lines))}"

    return PublicOrderCreateResponse(
        order_id=order.id,
        order_number=order.order_number,
        status=order.status,
        gross_total=order.gross_total,
        items=summary_items,
        whatsapp_url=whatsapp_url,
        created_at=order.created_at,
    )


@router.post("/public/{slug}/chat", response_model=PublicStoreChatResponse)
def chat_with_public_store_assistant(
    slug: str,
    payload: PublicStoreChatRequest,
    db: Session = Depends(get_db),
):
    store = _get_published_store_or_404(slug, db)
    products = _load_public_products(store.id, db)
    reply, suggested_ids, source = answer_buyer_question(
        store=store,
        products=products,
        message=payload.message,
        history=[{"role": m.role, "content": m.content} for m in payload.history],
    )
    return PublicStoreChatResponse(
        reply=reply,
        suggested_product_ids=suggested_ids,
        source="ai" if source == "ai" else "store_data",
    )
