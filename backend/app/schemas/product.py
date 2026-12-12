from datetime import datetime

from pydantic import BaseModel, Field


class ProductCreate(BaseModel):
    name: str = Field(..., min_length=1, max_length=200)
    description: str | None = Field(default=None, max_length=2000)
    price: int = Field(..., ge=0)
    promo_price: int | None = Field(default=None, ge=0)
    stock: int = Field(default=0, ge=0)
    min_stock: int = Field(default=5, ge=0)
    image_url: str | None = Field(default=None, max_length=500)


class ProductUpdate(BaseModel):
    name: str | None = Field(default=None, min_length=1, max_length=200)
    description: str | None = Field(default=None, max_length=2000)
    price: int | None = Field(default=None, ge=0)
    promo_price: int | None = Field(default=None, ge=0)
    stock: int | None = Field(default=None, ge=0)
    min_stock: int | None = Field(default=None, ge=0)
    image_url: str | None = Field(default=None, max_length=500)


class ProductResponse(BaseModel):
    id: int
    store_id: int
    name: str
    description: str | None
    price: int
    promo_price: int | None
    stock: int
    min_stock: int
    sales_count: int
    image_url: str | None
    created_at: datetime

    model_config = {"from_attributes": True}
