from datetime import datetime
from typing import Any, Literal

from pydantic import BaseModel, Field

from app.schemas.orders import SalesTrendPoint


class IntegrationsStatusSummary(BaseModel):
    telegram_connected: bool
    storage_ready: bool
    agent_ready: bool


class AttentionItem(BaseModel):
    type: str
    severity: Literal["critical", "warning", "info"]
    title: str
    reason: str
    cta_href: str


class AuditActivityItem(BaseModel):
    id: int
    store_id: int
    actor_user_id: int | None
    actor_name: str | None = None
    event_type: str
    entity_type: str
    entity_id: str | None
    summary: str
    metadata_json: dict[str, Any] = Field(default_factory=dict)
    created_at: datetime

    model_config = {"from_attributes": True}


class DashboardSummaryResponse(BaseModel):
    total_active_products: int
    products_without_image: int
    critical_stock_count: int
    low_stock_count: int
    safe_stock_count: int
    pending_approvals_count: int
    store_status: str
    store_slug: str
    last_published_at: datetime | None
    has_transactions: bool = False
    orders_count_7d: int = 0
    gross_revenue_7d: int = 0
    avg_order_value_7d: int = 0
    sales_trend_7d: list[SalesTrendPoint] = Field(default_factory=list)
    integrations_status: IntegrationsStatusSummary
    attention_items: list[AttentionItem]
    recent_activities: list[AuditActivityItem]
    updated_at: datetime
