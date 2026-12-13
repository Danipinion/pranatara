from datetime import datetime
from typing import Literal

from pydantic import BaseModel, Field


class OnboardingRequest(BaseModel):
    name: str = Field(..., min_length=2, max_length=150)
    sector: Literal["kuliner", "ritel", "jasa"]
    description: str | None = Field(default=None, max_length=1000)
    address: str = Field(..., min_length=5, max_length=500)
    city: str = Field(..., min_length=2, max_length=100)
    province: str = Field(..., min_length=2, max_length=100)
    scale: Literal["mikro", "kecil", "menengah"] = "mikro"
    target_audience: str | None = Field(default=None, max_length=255)
    promo_tone: Literal["santai", "profesional", "promo_hemat"] = "santai"
    whatsapp_number: str | None = Field(default=None, max_length=30)


class StoreUpdateRequest(BaseModel):
    name: str | None = Field(default=None, min_length=2, max_length=150)
    sector: Literal["kuliner", "ritel", "jasa"] | None = None
    description: str | None = Field(default=None, max_length=1000)
    address: str | None = Field(default=None, min_length=5, max_length=500)
    city: str | None = Field(default=None, min_length=2, max_length=100)
    province: str | None = Field(default=None, min_length=2, max_length=100)
    scale: Literal["mikro", "kecil", "menengah"] | None = None
    target_audience: str | None = Field(default=None, max_length=255)
    promo_tone: Literal["santai", "profesional", "promo_hemat"] | None = None
    whatsapp_number: str | None = Field(default=None, max_length=30)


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
    theme_config: dict
    is_published: bool
    created_at: datetime

    model_config = {"from_attributes": True}
