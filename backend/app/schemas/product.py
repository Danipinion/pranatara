from datetime import datetime
from typing import Literal

from pydantic import BaseModel, Field, field_validator, model_validator


def _clean_optional_str(value: str | None) -> str | None:
    if value is None:
        return None
    cleaned = value.strip()
    return cleaned or None


class ProductCreate(BaseModel):
    name: str = Field(..., min_length=1, max_length=200)
    description: str | None = Field(default=None, max_length=2000)
    category: str | None = Field(default=None, max_length=80)
    sku: str | None = Field(default=None, max_length=64)
    price: int = Field(..., ge=0)
    promo_price: int | None = Field(default=None, ge=0)
    stock: int = Field(default=0, ge=0)
    min_stock: int = Field(default=5, ge=0)
    image_url: str | None = Field(default=None, max_length=500)
    is_active: bool = True

    @field_validator("name")
    @classmethod
    def strip_name(cls, value: str) -> str:
        cleaned = value.strip()
        if not cleaned:
            raise ValueError("Nama produk wajib diisi.")
        return cleaned

    @field_validator("description", "category", "sku", "image_url")
    @classmethod
    def clean_optional(cls, value: str | None) -> str | None:
        return _clean_optional_str(value)

    @model_validator(mode="after")
    def validate_promo_price(self) -> "ProductCreate":
        if self.promo_price is not None and self.promo_price > self.price:
            raise ValueError("Harga promo tidak boleh melebihi harga normal.")
        return self


class ProductUpdate(BaseModel):
    name: str | None = Field(default=None, min_length=1, max_length=200)
    description: str | None = Field(default=None, max_length=2000)
    category: str | None = Field(default=None, max_length=80)
    sku: str | None = Field(default=None, max_length=64)
    price: int | None = Field(default=None, ge=0)
    promo_price: int | None = Field(default=None, ge=0)
    stock: int | None = Field(default=None, ge=0)
    min_stock: int | None = Field(default=None, ge=0)
    image_url: str | None = Field(default=None, max_length=500)
    is_active: bool | None = None

    @field_validator("name")
    @classmethod
    def strip_name(cls, value: str | None) -> str | None:
        if value is None:
            return None
        cleaned = value.strip()
        if not cleaned:
            raise ValueError("Nama produk tidak boleh kosong.")
        return cleaned

    @field_validator("description", "category", "sku", "image_url")
    @classmethod
    def clean_optional(cls, value: str | None) -> str | None:
        return _clean_optional_str(value)


class ProductVariantCreate(BaseModel):
    name: str = Field(..., min_length=1, max_length=120)
    sku: str | None = Field(default=None, max_length=64)
    price_delta: int = Field(default=0)
    stock: int = Field(default=0, ge=0)
    is_active: bool = True

    @field_validator("name")
    @classmethod
    def strip_name(cls, value: str) -> str:
        cleaned = value.strip()
        if not cleaned:
            raise ValueError("Nama varian wajib diisi.")
        return cleaned

    @field_validator("sku")
    @classmethod
    def clean_sku(cls, value: str | None) -> str | None:
        return _clean_optional_str(value)


class ProductVariantUpdate(BaseModel):
    name: str | None = Field(default=None, min_length=1, max_length=120)
    sku: str | None = Field(default=None, max_length=64)
    price_delta: int | None = None
    stock: int | None = Field(default=None, ge=0)
    is_active: bool | None = None

    @field_validator("name")
    @classmethod
    def strip_name(cls, value: str | None) -> str | None:
        if value is None:
            return None
        cleaned = value.strip()
        if not cleaned:
            raise ValueError("Nama varian tidak boleh kosong.")
        return cleaned

    @field_validator("sku")
    @classmethod
    def clean_sku(cls, value: str | None) -> str | None:
        return _clean_optional_str(value)


class ProductVariantResponse(BaseModel):
    id: int
    store_id: int
    product_id: int
    name: str
    sku: str | None
    price_delta: int
    stock: int
    is_active: bool
    created_at: datetime

    model_config = {"from_attributes": True}


class CategorySummaryResponse(BaseModel):
    name: str
    product_count: int
    low_stock_count: int


class ProductResponse(BaseModel):
    id: int
    store_id: int
    name: str
    description: str | None
    category: str | None
    sku: str | None
    price: int
    promo_price: int | None
    stock: int
    min_stock: int
    sales_count: int
    image_url: str | None
    is_active: bool
    variants: list[ProductVariantResponse] = Field(default_factory=list)
    created_at: datetime

    model_config = {"from_attributes": True}


class ProductPaginatedResponse(BaseModel):
    items: list[ProductResponse]
    total: int
    page: int
    page_size: int
    total_pages: int


class StockAdjustmentRequest(BaseModel):
    delta: int
    reason_type: Literal["restock", "offline_sale", "online_sale", "damaged", "correction"]
    note: str | None = Field(default=None, max_length=500)

    @field_validator("delta")
    @classmethod
    def validate_delta(cls, value: int) -> int:
        if value == 0:
            raise ValueError("Perubahan stok tidak boleh bernilai 0.")
        return value

    @field_validator("note")
    @classmethod
    def clean_note(cls, value: str | None) -> str | None:
        return _clean_optional_str(value)


class StockMovementResponse(BaseModel):
    id: int
    store_id: int
    product_id: int
    actor_user_id: int | None
    actor_name: str | None = None
    delta: int
    stock_before: int
    stock_after: int
    reason_type: str
    note: str | None
    created_at: datetime

    model_config = {"from_attributes": True}


class StockAdjustmentResponse(BaseModel):
    product: ProductResponse
    movement: StockMovementResponse


class ImportValidRow(BaseModel):
    row_number: int
    name: str
    category: str | None = None
    sku: str | None = None
    price: int
    promo_price: int | None = None
    stock: int = 0
    min_stock: int = 5
    description: str | None = None


class ImportErrorRow(BaseModel):
    row_number: int
    name: str | None = None
    sku: str | None = None
    errors: list[str]


class ImportPreviewResponse(BaseModel):
    total_rows: int
    valid_count: int
    error_count: int
    valid_rows: list[ImportValidRow]
    errors: list[ImportErrorRow]


class ImportCommitResponse(BaseModel):
    imported_count: int
    skipped_count: int
    created_ids: list[int]
    errors: list[ImportErrorRow]
