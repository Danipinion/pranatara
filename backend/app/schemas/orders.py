from datetime import datetime
from typing import Literal

from pydantic import BaseModel, Field, field_validator


def _clean_optional_str(value: str | None) -> str | None:
    if value is None:
        return None
    cleaned = value.strip()
    return cleaned or None


class OrderItemCreate(BaseModel):
    product_id: int = Field(..., ge=1)
    variant_id: int | None = Field(default=None, ge=1)
    quantity: int = Field(..., ge=1, le=100000)


class OrderCreate(BaseModel):
    channel: Literal["offline", "online"] = "offline"
    status: Literal["pending", "paid", "completed"] = "paid"
    customer_name: str | None = Field(default=None, max_length=150)
    customer_phone: str | None = Field(default=None, max_length=30)
    note: str | None = Field(default=None, max_length=1000)
    items: list[OrderItemCreate] = Field(..., min_length=1, max_length=100)

    @field_validator("customer_name", "customer_phone", "note")
    @classmethod
    def clean_optional(cls, value: str | None) -> str | None:
        return _clean_optional_str(value)


class OrderStatusUpdate(BaseModel):
    status: Literal["pending", "paid", "completed", "cancelled"]


class OrderItemResponse(BaseModel):
    id: int
    order_id: int
    product_id: int | None
    variant_id: int | None
    product_name_snapshot: str
    variant_name_snapshot: str | None
    unit_price_snapshot: int
    quantity: int
    subtotal: int

    model_config = {"from_attributes": True}


class OrderResponse(BaseModel):
    id: int
    store_id: int
    order_number: str
    channel: str
    status: str
    customer_name: str | None
    customer_phone: str | None = None
    note: str | None
    gross_total: int
    payment_method: str | None = None
    payment_provider: str | None = None
    external_payment_id: str | None = None
    paid_at: datetime | None = None
    created_by_user_id: int | None
    created_at: datetime
    updated_at: datetime
    items: list[OrderItemResponse] = Field(default_factory=list)

    model_config = {"from_attributes": True}


class ChannelBreakdown(BaseModel):
    online_revenue: int = 0
    online_orders: int = 0
    offline_revenue: int = 0
    offline_orders: int = 0


class SalesTrendPoint(BaseModel):
    date: str
    label: str
    gross_revenue: int
    orders_count: int


class TopProductStat(BaseModel):
    product_id: int | None
    name: str
    quantity_sold: int
    gross_revenue: int


class SalesAnalyticsResponse(BaseModel):
    has_transactions: bool
    period_days: int
    gross_revenue: int
    orders_count: int
    avg_order_value: int
    previous_gross_revenue: int
    revenue_change_pct: float | None
    channel_breakdown: ChannelBreakdown
    trend: list[SalesTrendPoint]
    top_products: list[TopProductStat]
    updated_at: datetime
