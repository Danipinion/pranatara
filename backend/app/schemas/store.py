from datetime import datetime
from typing import Any, Literal

from pydantic import BaseModel, Field, field_validator


DEFAULT_NOTIFICATION_PREFS: dict[str, bool] = {
    "new_approval": True,
    "critical_stock": True,
    "publish_failed": True,
    "new_order": True,
}


class NotificationPrefsUpdate(BaseModel):
    new_approval: bool | None = None
    critical_stock: bool | None = None
    publish_failed: bool | None = None
    new_order: bool | None = None


class OnboardingRequest(BaseModel):
    name: str = Field(..., min_length=2, max_length=150)
    sector: Literal["kuliner", "ritel", "jasa"]
    description: str | None = Field(default=None, max_length=500)
    address: str = Field(..., min_length=5, max_length=500)
    city: str = Field(..., min_length=2, max_length=100)
    province: str = Field(..., min_length=2, max_length=100)
    scale: Literal["mikro", "kecil", "menengah"] = "mikro"
    target_audience: str | None = Field(default=None, max_length=255)
    promo_tone: Literal["santai", "profesional", "promo_hemat"] = "santai"
    whatsapp_number: str | None = Field(default=None, max_length=30)
    operating_hours: str | None = Field(default=None, max_length=500)


class StoreUpdateRequest(BaseModel):
    name: str | None = Field(default=None, min_length=2, max_length=150)
    slug: str | None = Field(default=None, min_length=3, max_length=150)
    sector: Literal["kuliner", "ritel", "jasa"] | None = None
    description: str | None = Field(default=None, max_length=500)
    address: str | None = Field(default=None, min_length=5, max_length=500)
    city: str | None = Field(default=None, min_length=2, max_length=100)
    province: str | None = Field(default=None, min_length=2, max_length=100)
    scale: Literal["mikro", "kecil", "menengah"] | None = None
    target_audience: str | None = Field(default=None, max_length=255)
    promo_tone: Literal["santai", "profesional", "promo_hemat"] | None = None
    whatsapp_number: str | None = Field(default=None, max_length=30)
    operating_hours: str | None = Field(default=None, max_length=500)
    operating_schedule: dict[str, Any] | None = None
    max_discount_pct: int | None = Field(default=None, ge=0, le=90)
    default_min_stock: int | None = Field(default=None, ge=0, le=10000)
    ai_payment_methods: list[str] | None = Field(default=None, max_length=10)
    ai_delivery_options: list[str] | None = Field(default=None, max_length=10)
    ai_oos_behavior: Literal["suggest_alternative", "allow_preorder", "notify_only"] | None = None
    ai_return_policy: str | None = Field(default=None, max_length=200)
    ai_extra_notes: str | None = Field(default=None, max_length=500)
    notification_prefs: NotificationPrefsUpdate | None = None


class StoreResponse(BaseModel):
    id: int
    user_id: int
    name: str
    slug: str
    sector: str
    description: str | None
    address: str | None
    city: str | None
    province: str | None
    scale: str
    target_audience: str | None
    promo_tone: str
    whatsapp_number: str | None
    logo_url: str | None = None
    operating_hours: str | None = None
    operating_schedule: dict[str, Any] = Field(default_factory=dict)
    max_discount_pct: int = 30
    default_min_stock: int = 5
    ai_payment_methods: list[str] = Field(default_factory=list)
    ai_delivery_options: list[str] = Field(default_factory=list)
    ai_oos_behavior: str = "suggest_alternative"
    ai_return_policy: str | None = None
    ai_extra_notes: str | None = None
    notification_prefs: dict[str, bool] = Field(default_factory=lambda: dict(DEFAULT_NOTIFICATION_PREFS))
    theme_config: dict
    draft_theme_config: dict = Field(default_factory=dict)
    is_published: bool
    storefront_status: str = "draft"
    last_published_at: datetime | None = None
    created_at: datetime

    @field_validator("ai_payment_methods", "ai_delivery_options", mode="before")
    @classmethod
    def normalize_string_list(cls, value: Any) -> list[str]:
        if not isinstance(value, list):
            return []
        return [str(v).strip() for v in value if isinstance(v, str) and v.strip()]

    @field_validator("ai_oos_behavior", mode="before")
    @classmethod
    def normalize_oos_behavior(cls, value: Any) -> str:
        if value in ("suggest_alternative", "allow_preorder", "notify_only"):
            return value
        return "suggest_alternative"

    @field_validator("notification_prefs", mode="before")
    @classmethod
    def normalize_notification_prefs(cls, value: Any) -> dict[str, bool]:
        merged = dict(DEFAULT_NOTIFICATION_PREFS)
        if isinstance(value, dict):
            for key in DEFAULT_NOTIFICATION_PREFS:
                if key in value and isinstance(value[key], bool):
                    merged[key] = value[key]
        return merged

    model_config = {"from_attributes": True}


class SlugCheckResponse(BaseModel):
    available: bool
    slug: str


class StorefrontVersionResponse(BaseModel):
    id: int
    store_id: int
    version_number: int
    theme_config: dict[str, Any]
    published_by_user_id: int | None
    created_at: datetime

    model_config = {"from_attributes": True}


class StorefrontStateResponse(BaseModel):
    store_status: str
    is_published: bool
    slug: str
    name: str
    sector: str
    description: str | None
    operating_hours: str | None
    whatsapp_number: str | None
    live_theme_config: dict[str, Any]
    draft_theme_config: dict[str, Any]
    last_published_at: datetime | None
    missing_fields: list[str]
    versions: list[StorefrontVersionResponse]


class StorefrontDraftUpdateRequest(BaseModel):
    draft_theme_config: dict[str, Any] | None = None
    slug: str | None = Field(default=None, min_length=3, max_length=150)
    operating_hours: str | None = Field(default=None, max_length=120)
    name: str | None = Field(default=None, min_length=2, max_length=150)
    description: str | None = Field(default=None, max_length=500)
    whatsapp_number: str | None = Field(default=None, max_length=30)


class PublishProposalResponse(BaseModel):
    approval_id: int
    thread_id: str
    action_type: str
    status: str
    proposal_version: int
    proposal_hash: str
    expires_at: datetime
    payload: dict[str, Any]
