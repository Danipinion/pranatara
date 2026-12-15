from datetime import datetime, timezone

from fastapi import APIRouter, Depends, HTTPException, Query, status
from sqlalchemy import func, not_, or_
from sqlalchemy.orm import Session, joinedload

from app.api.orders import compute_sales_analytics
from app.core.config import settings
from app.core.database import get_db
from app.core.security import require_merchant
from app.models.models import AgentApproval, AuditEvent, IntegrationConnection, Product, Store, User
from app.services.ai_provider import is_store_ai_configured
from app.schemas.dashboard import (
    AttentionItem,
    AuditActivityItem,
    DashboardSummaryResponse,
    IntegrationsStatusSummary,
)

router = APIRouter(prefix="/api/v1", tags=["Dashboard & Activity"])


def _get_merchant_store(user: User, db: Session) -> Store:
    store = db.query(Store).filter(Store.user_id == user.id).first()
    if not store:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Toko belum dibuat. Silakan selesaikan onboarding terlebih dahulu.",
        )
    return store


def _serialize_activity(event: AuditEvent) -> AuditActivityItem:
    return AuditActivityItem(
        id=event.id,
        store_id=event.store_id,
        actor_user_id=event.actor_user_id,
        actor_name=event.actor.username if event.actor else None,
        event_type=event.event_type,
        entity_type=event.entity_type,
        entity_id=event.entity_id,
        summary=event.summary,
        metadata_json=event.metadata_json or {},
        created_at=event.created_at,
    )


@router.get("/dashboard/summary", response_model=DashboardSummaryResponse)
def get_dashboard_summary(
    from_date: str | None = Query(default=None, alias="from"),
    to_date: str | None = Query(default=None, alias="to"),
    user: User = Depends(require_merchant),
    db: Session = Depends(get_db),
):
    _ = (from_date, to_date)
    store = _get_merchant_store(user, db)
    now = datetime.now(timezone.utc)

    active_filter = (Product.store_id == store.id, Product.is_active.is_(True))

    total_active_products = (
        db.query(func.count(Product.id))
        .filter(*active_filter)
        .scalar()
        or 0
    )
    products_without_image = (
        db.query(func.count(Product.id))
        .filter(
            *active_filter,
            or_(Product.image_url.is_(None), Product.image_url == ""),
        )
        .scalar()
        or 0
    )
    critical_stock_count = (
        db.query(func.count(Product.id))
        .filter(*active_filter, Product.stock <= 0)
        .scalar()
        or 0
    )
    low_stock_count = (
        db.query(func.count(Product.id))
        .filter(*active_filter, Product.stock > 0, Product.stock <= Product.min_stock)
        .scalar()
        or 0
    )
    safe_stock_count = (
        db.query(func.count(Product.id))
        .filter(*active_filter, Product.stock > Product.min_stock)
        .scalar()
        or 0
    )

    pending_approvals_count = (
        db.query(func.count(AgentApproval.id))
        .filter(
            AgentApproval.store_id == store.id,
            AgentApproval.status == "pending",
            or_(AgentApproval.expires_at.is_(None), AgentApproval.expires_at > now),
        )
        .scalar()
        or 0
    )

    telegram_conn = (
        db.query(IntegrationConnection)
        .filter(
            IntegrationConnection.store_id == store.id,
            IntegrationConnection.provider == "telegram",
            IntegrationConnection.is_connected.is_(True),
        )
        .first()
    )
    telegram_env_ready = bool(settings.TELEGRAM_BOT_TOKEN and settings.TELEGRAM_CHANNEL_ID)
    telegram_connected = bool(telegram_conn or telegram_env_ready)
    storage_ready = bool(settings.MINIO_ENDPOINT and settings.MINIO_BUCKET)
    agent_ready = is_store_ai_configured(store.id, db)

    store_status = "published" if store.is_published else (store.storefront_status or "draft")

    attention_items: list[AttentionItem] = []
    if critical_stock_count > 0:
        attention_items.append(
            AttentionItem(
                type="critical_stock",
                severity="critical",
                title=f"{critical_stock_count} produk stok habis",
                reason="Produk dengan stok 0 perlu segera diisi ulang agar penjualan tidak terhenti.",
                cta_href="/dashboard/produk?stock_status=critical",
            )
        )
    if low_stock_count > 0:
        attention_items.append(
            AttentionItem(
                type="low_stock",
                severity="warning",
                title=f"{low_stock_count} produk stok menipis",
                reason="Jumlah stok berada pada atau di bawah batas minimum yang ditentukan.",
                cta_href="/dashboard/produk?stock_status=low",
            )
        )
    if pending_approvals_count > 0:
        attention_items.append(
            AttentionItem(
                type="pending_approval",
                severity="warning",
                title=f"{pending_approvals_count} usulan agen menunggu persetujuan",
                reason="Periksa detail perubahan sebelum menyetujui atau meminta revisi ke Agen AI.",
                cta_href="/dashboard/agen",
            )
        )
    if total_active_products == 0:
        attention_items.append(
            AttentionItem(
                type="empty_catalog",
                severity="info",
                title="Katalog produk masih kosong",
                reason="Tambahkan produk pertama Anda agar toko web dan analisis agen dapat berjalan.",
                cta_href="/dashboard/produk",
            )
        )
    elif products_without_image > 0:
        attention_items.append(
            AttentionItem(
                type="missing_image",
                severity="info",
                title=f"{products_without_image} produk belum memiliki foto",
                reason="Foto produk yang jelas membantu pembeli mengenal barang Anda di toko web.",
                cta_href="/dashboard/produk",
            )
        )
    if not store.is_published:
        attention_items.append(
            AttentionItem(
                type="store_draft",
                severity="info",
                title="Toko web masih berstatus draf",
                reason="Atur tampilan toko dan ajukan publikasi agar tautan toko dapat dibagikan ke pembeli.",
                cta_href="/dashboard/toko",
            )
        )
    if not telegram_connected:
        attention_items.append(
            AttentionItem(
                type="telegram_disconnected",
                severity="info",
                title="Kanal Telegram belum tersambung",
                reason="Sambungkan bot Telegram di Pengaturan agar promosi yang disetujui bisa dipublikasikan.",
                cta_href="/dashboard/pengaturan",
            )
        )

    recent_events = (
        db.query(AuditEvent)
        .options(joinedload(AuditEvent.actor))
        .filter(AuditEvent.store_id == store.id)
        .order_by(AuditEvent.created_at.desc(), AuditEvent.id.desc())
        .limit(10)
        .all()
    )

    sales_7d = compute_sales_analytics(db, store.id, 7)

    return DashboardSummaryResponse(
        total_active_products=int(total_active_products),
        products_without_image=int(products_without_image),
        critical_stock_count=int(critical_stock_count),
        low_stock_count=int(low_stock_count),
        safe_stock_count=int(safe_stock_count),
        pending_approvals_count=int(pending_approvals_count),
        store_status=store_status,
        store_slug=store.slug,
        last_published_at=store.last_published_at,
        has_transactions=sales_7d.has_transactions,
        orders_count_7d=sales_7d.orders_count,
        gross_revenue_7d=sales_7d.gross_revenue,
        avg_order_value_7d=sales_7d.avg_order_value,
        sales_trend_7d=sales_7d.trend,
        integrations_status=IntegrationsStatusSummary(
            telegram_connected=telegram_connected,
            storage_ready=storage_ready,
            agent_ready=agent_ready,
        ),
        attention_items=attention_items,
        recent_activities=[_serialize_activity(e) for e in recent_events],
        updated_at=now,
    )


def _build_activity_category_clause(category: str):
    profile_cond = or_(
        AuditEvent.event_type.ilike("user.%"),
        AuditEvent.event_type.ilike("%avatar%"),
        AuditEvent.event_type.ilike("%user_profile%"),
    )
    approval_cond = or_(
        AuditEvent.event_type.ilike("%approval%"),
        AuditEvent.event_type.ilike("%agent%"),
        AuditEvent.event_type.ilike("%execute%"),
        AuditEvent.event_type.ilike("%promo%"),
    )
    settings_cond = or_(
        AuditEvent.event_type.ilike("%telegram%"),
        AuditEvent.event_type.ilike("%integration%"),
        AuditEvent.event_type.ilike("%channel%"),
        AuditEvent.event_type == "store_updated",
        AuditEvent.event_type.ilike("%setting%"),
    )
    auth_cond = or_(
        AuditEvent.event_type.ilike("%login%"),
        AuditEvent.event_type.ilike("%logout%"),
        AuditEvent.event_type.ilike("%session%"),
        AuditEvent.event_type.ilike("%auth%"),
    )

    if category == "profile":
        return profile_cond
    if category == "approval":
        return approval_cond
    if category == "settings":
        return settings_cond
    if category == "auth":
        return auth_cond
    if category == "store":
        return not_(or_(profile_cond, approval_cond, settings_cond, auth_cond))
    return None


@router.get("/activity", response_model=list[AuditActivityItem])
def list_store_activity(
    limit: int = Query(default=20, ge=1, le=100),
    offset: int = Query(default=0, ge=0),
    category: str | None = Query(default=None),
    event_type: str | None = Query(default=None),
    entity_type: str | None = Query(default=None),
    user: User = Depends(require_merchant),
    db: Session = Depends(get_db),
):
    store = _get_merchant_store(user, db)
    q = (
        db.query(AuditEvent)
        .options(joinedload(AuditEvent.actor))
        .filter(AuditEvent.store_id == store.id)
    )
    if category and category.strip() and category.strip().lower() != "all":
        clause = _build_activity_category_clause(category.strip().lower())
        if clause is not None:
            q = q.filter(clause)
    if event_type and event_type.strip():
        q = q.filter(AuditEvent.event_type == event_type.strip())
    if entity_type and entity_type.strip():
        q = q.filter(AuditEvent.entity_type == entity_type.strip())

    events = (
        q.order_by(AuditEvent.created_at.desc(), AuditEvent.id.desc())
        .offset(offset)
        .limit(limit)
        .all()
    )
    return [_serialize_activity(e) for e in events]
