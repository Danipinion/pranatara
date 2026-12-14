from datetime import datetime
from typing import Any, Literal

from pydantic import BaseModel, Field, field_validator


def _clean_optional_str(value: str | None) -> str | None:
    if value is None:
        return None
    cleaned = value.strip()
    return cleaned or None


PromoChannel = Literal["telegram", "whatsapp_draft", "instagram_draft"]
PromoStatus = Literal["draft", "pending_approval", "approved", "published", "cancelled"]


class PromoScheduleCreate(BaseModel):
    title: str = Field(..., min_length=2, max_length=180)
    product_id: int | None = Field(default=None, ge=1)
    channel: PromoChannel = "telegram"
    discount_pct: int = Field(default=0, ge=0, le=90)
    caption: str | None = Field(default=None, max_length=4000)
    scheduled_at: datetime

    @field_validator("title")
    @classmethod
    def strip_title(cls, value: str) -> str:
        cleaned = value.strip()
        if len(cleaned) < 2:
            raise ValueError("Judul promo minimal 2 karakter.")
        return cleaned

    @field_validator("caption")
    @classmethod
    def clean_caption(cls, value: str | None) -> str | None:
        return _clean_optional_str(value)


class PromoScheduleUpdate(BaseModel):
    title: str | None = Field(default=None, min_length=2, max_length=180)
    product_id: int | None = Field(default=None, ge=1)
    channel: PromoChannel | None = None
    discount_pct: int | None = Field(default=None, ge=0, le=90)
    caption: str | None = Field(default=None, max_length=4000)
    scheduled_at: datetime | None = None
    status: Literal["draft", "cancelled"] | None = None

    @field_validator("title")
    @classmethod
    def strip_title(cls, value: str | None) -> str | None:
        if value is None:
            return None
        cleaned = value.strip()
        if len(cleaned) < 2:
            raise ValueError("Judul promo minimal 2 karakter.")
        return cleaned

    @field_validator("caption")
    @classmethod
    def clean_caption(cls, value: str | None) -> str | None:
        return _clean_optional_str(value)


class PromoScheduleResponse(BaseModel):
    id: int
    store_id: int
    product_id: int | None
    product_name: str | None = None
    product_price: int | None = None
    computed_promo_price: int | None = None
    approval_id: int | None
    title: str
    channel: str
    discount_pct: int
    caption: str | None
    scheduled_at: datetime
    status: str
    created_at: datetime
    updated_at: datetime

    model_config = {"from_attributes": True}


class PromoApprovalRequestResponse(BaseModel):
    promo: PromoScheduleResponse
    approval_id: int
    thread_id: str
    action_type: str
    status: str
    proposal_version: int
    proposal_hash: str
    expires_at: datetime
    payload: dict[str, Any]


class PromoDirectPublishResponse(BaseModel):
    promo: PromoScheduleResponse
    delivery_mode: str
    external_sent: bool = False
    share_text: str | None = None
    wa_me_url: str | None = None
    message: str
