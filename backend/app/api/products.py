import csv
import io
import math
from typing import Any

from fastapi import APIRouter, Depends, File, HTTPException, Query, Request, UploadFile, status
from sqlalchemy import func, or_
from sqlalchemy.orm import Session, joinedload, selectinload

from app.core.database import get_db
from app.core.security import require_merchant
from app.models.models import AuditEvent, Product, ProductVariant, StockMovement, Store, User
from app.schemas.product import (
    CategorySummaryResponse,
    ImportCommitResponse,
    ImportErrorRow,
    ImportPreviewResponse,
    ImportValidRow,
    ProductCreate,
    ProductPaginatedResponse,
    ProductResponse,
    ProductUpdate,
    ProductVariantCreate,
    ProductVariantResponse,
    ProductVariantUpdate,
    StockAdjustmentRequest,
    StockAdjustmentResponse,
    StockMovementResponse,
)
from app.services.agent_scheduler import trigger_stock_alert_check_async
from app.services.storage import upload_product_image

ALLOWED_IMAGE_TYPES = {
    "image/jpeg": "jpg",
    "image/png": "png",
    "image/webp": "webp",
}
MAX_IMAGE_BYTES = 5 * 1024 * 1024  # 5 MB
MAX_IMPORT_BYTES = 2 * 1024 * 1024  # 2 MB
MAX_IMPORT_ROWS = 500

REASON_LABELS = {
    "restock": "Restok",
    "offline_sale": "Penjualan offline",
    "online_sale": "Penjualan online",
    "damaged": "Barang rusak",
    "correction": "Koreksi stok",
}

router = APIRouter(prefix="/api/v1/products", tags=["Products"])


def _get_merchant_store(user: User, db: Session) -> Store:
    store = db.query(Store).filter(Store.user_id == user.id).first()
    if not store:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Toko belum dibuat. Silakan selesaikan onboarding terlebih dahulu.",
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


def _check_unique_sku(
    db: Session,
    *,
    store_id: int,
    sku: str | None,
    exclude_product_id: int | None = None,
) -> None:
    if not sku:
        return
    q = db.query(Product).filter(
        Product.store_id == store_id,
        func.lower(Product.sku) == sku.lower(),
    )
    if exclude_product_id is not None:
        q = q.filter(Product.id != exclude_product_id)
    if q.first():
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail=f"SKU '{sku}' sudah digunakan oleh produk lain di toko Anda.",
        )


def _parse_int_field(raw: Any, field_label: str, *, required: bool = False, default: int | None = None) -> tuple[int | None, str | None]:
    if raw is None or (isinstance(raw, str) and not raw.strip()):
        if required:
            return None, f"{field_label} wajib diisi."
        return default, None
    if isinstance(raw, bool):
        return None, f"{field_label} harus berupa angka bulat."
    if isinstance(raw, int):
        if raw < 0:
            return None, f"{field_label} tidak boleh negatif."
        return raw, None
    text = str(raw).strip()
    if text.lower().startswith("rp"):
        text = text[2:].strip()
    text = text.replace(" ", "")
    try:
        value = int(text)
    except ValueError:
        return None, f"{field_label} harus berupa angka bulat nonnegatif."
    if value < 0:
        return None, f"{field_label} tidak boleh negatif."
    return value, None


def _normalize_row_keys(raw_row: dict[Any, Any]) -> dict[str, Any]:
    normalized: dict[str, Any] = {}
    for k, v in raw_row.items():
        if k is None:
            continue
        key = str(k).strip().lower().replace(" ", "_").replace("-", "_")
        normalized[key] = v
    return normalized


def _pick_first(row: dict[str, Any], *keys: str) -> Any:
    for key in keys:
        if key in row and row[key] is not None and str(row[key]).strip() != "":
            return row[key]
    return None


def _parse_csv_text(csv_text: str) -> list[dict[str, Any]]:
    cleaned = csv_text.lstrip("\ufeff").strip()
    if not cleaned:
        return []
    first_line = cleaned.splitlines()[0]
    delimiter = ";" if first_line.count(";") > first_line.count(",") else ","
    reader = csv.DictReader(io.StringIO(cleaned), delimiter=delimiter)
    if not reader.fieldnames:
        return []
    rows: list[dict[str, Any]] = []
    for row in reader:
        if any(v is not None and str(v).strip() != "" for v in row.values()):
            rows.append(dict(row))
    return rows


async def _extract_import_rows(request: Request) -> list[dict[str, Any]]:
    content_type = (request.headers.get("content-type") or "").lower()

    if "multipart/form-data" in content_type:
        form = await request.form()
        upload = form.get("file")
        csv_text = form.get("csv_text")
        if upload is not None and hasattr(upload, "read"):
            raw_bytes = await upload.read()
            if len(raw_bytes) > MAX_IMPORT_BYTES:
                raise HTTPException(
                    status_code=status.HTTP_400_BAD_REQUEST,
                    detail="Ukuran file impor maksimal 2 MB.",
                )
            try:
                decoded = raw_bytes.decode("utf-8-sig")
            except UnicodeDecodeError:
                try:
                    decoded = raw_bytes.decode("latin-1")
                except UnicodeDecodeError as exc:
                    raise HTTPException(
                        status_code=status.HTTP_400_BAD_REQUEST,
                        detail="File CSV tidak dapat dibaca. Pastikan format teks UTF-8.",
                    ) from exc
            return _parse_csv_text(decoded)
        if isinstance(csv_text, str) and csv_text.strip():
            return _parse_csv_text(csv_text)
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Silakan unggah file CSV atau kirim teks CSV untuk diimpor.",
        )

    try:
        body = await request.json()
    except Exception as exc:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Format data impor tidak valid. Kirim file CSV atau JSON berisi daftar produk.",
        ) from exc

    if isinstance(body, list):
        return [r for r in body if isinstance(r, dict)]
    if isinstance(body, dict):
        if isinstance(body.get("rows"), list):
            return [r for r in body["rows"] if isinstance(r, dict)]
        if isinstance(body.get("valid_rows"), list):
            return [r for r in body["valid_rows"] if isinstance(r, dict)]
        if isinstance(body.get("csv_text"), str):
            return _parse_csv_text(body["csv_text"])

    raise HTTPException(
        status_code=status.HTTP_400_BAD_REQUEST,
        detail="Payload impor harus menyertakan 'rows' atau 'csv_text'.",
    )


def _validate_import_rows(
    raw_rows: list[dict[str, Any]],
    store: Store,
    db: Session,
) -> ImportPreviewResponse:
    if len(raw_rows) > MAX_IMPORT_ROWS:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"Maksimal {MAX_IMPORT_ROWS} baris produk dalam satu kali impor.",
        )

    existing_skus = {
        sku.lower()
        for (sku,) in db.query(Product.sku)
        .filter(Product.store_id == store.id, Product.sku.isnot(None))
        .all()
        if sku
    }
    seen_skus_in_batch: set[str] = set()
    default_min = store.default_min_stock if store.default_min_stock is not None else 5

    valid_rows: list[ImportValidRow] = []
    errors: list[ImportErrorRow] = []

    for idx, raw in enumerate(raw_rows, start=1):
        row = _normalize_row_keys(raw)
        row_errors: list[str] = []

        raw_name = _pick_first(row, "name", "nama", "nama_produk", "product_name")
        name = str(raw_name).strip() if raw_name is not None else ""
        if not name:
            row_errors.append("Nama produk wajib diisi.")
        elif len(name) > 200:
            row_errors.append("Nama produk maksimal 200 karakter.")

        raw_category = _pick_first(row, "category", "kategori")
        category = str(raw_category).strip() if raw_category is not None else None
        if category and len(category) > 80:
            row_errors.append("Kategori maksimal 80 karakter.")

        raw_sku = _pick_first(row, "sku", "kode", "kode_sku")
        sku = str(raw_sku).strip() if raw_sku is not None else None
        if sku:
            if len(sku) > 64:
                row_errors.append("SKU maksimal 64 karakter.")
            elif sku.lower() in existing_skus:
                row_errors.append(f"SKU '{sku}' sudah ada di katalog (tidak ditimpa otomatis).")
            elif sku.lower() in seen_skus_in_batch:
                row_errors.append(f"SKU '{sku}' duplikat di dalam file impor.")

        raw_desc = _pick_first(row, "description", "deskripsi")
        description = str(raw_desc).strip() if raw_desc is not None else None
        if description and len(description) > 2000:
            row_errors.append("Deskripsi maksimal 2000 karakter.")

        price, price_err = _parse_int_field(
            _pick_first(row, "price", "harga", "harga_normal"),
            "Harga",
            required=True,
        )
        if price_err:
            row_errors.append(price_err)

        promo_price, promo_err = _parse_int_field(
            _pick_first(row, "promo_price", "harga_promo"),
            "Harga promo",
            required=False,
            default=None,
        )
        if promo_err:
            row_errors.append(promo_err)
        elif promo_price is not None and price is not None and promo_price > price:
            row_errors.append("Harga promo tidak boleh melebihi harga normal.")

        stock, stock_err = _parse_int_field(
            _pick_first(row, "stock", "stok"),
            "Stok",
            required=False,
            default=0,
        )
        if stock_err:
            row_errors.append(stock_err)

        min_stock, min_stock_err = _parse_int_field(
            _pick_first(row, "min_stock", "stok_min", "stok_minimum", "batas_minimum"),
            "Batas minimum stok",
            required=False,
            default=default_min,
        )
        if min_stock_err:
            row_errors.append(min_stock_err)

        row_num_raw = row.get("row_number")
        row_number = idx
        if isinstance(row_num_raw, int) and row_num_raw > 0:
            row_number = row_num_raw

        if row_errors:
            errors.append(
                ImportErrorRow(
                    row_number=row_number,
                    name=name or None,
                    sku=sku,
                    errors=row_errors,
                )
            )
            continue

        if sku:
            seen_skus_in_batch.add(sku.lower())

        valid_rows.append(
            ImportValidRow(
                row_number=row_number,
                name=name,
                category=category or None,
                sku=sku or None,
                price=price if price is not None else 0,
                promo_price=promo_price,
                stock=stock if stock is not None else 0,
                min_stock=min_stock if min_stock is not None else default_min,
                description=description or None,
            )
        )

    return ImportPreviewResponse(
        total_rows=len(raw_rows),
        valid_count=len(valid_rows),
        error_count=len(errors),
        valid_rows=valid_rows,
        errors=errors,
    )


@router.post("/upload-image")
async def upload_image(
    file: UploadFile = File(...),
    user: User = Depends(require_merchant),
):
    if file.content_type not in ALLOWED_IMAGE_TYPES:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Format gambar harus JPG, PNG, atau WebP.",
        )

    data = await file.read()
    if len(data) > MAX_IMAGE_BYTES:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Ukuran gambar maksimal 5 MB.",
        )

    ext = ALLOWED_IMAGE_TYPES[file.content_type]
    image_url = upload_product_image(data, file.content_type, ext)
    return {"image_url": image_url}


@router.post("/import/preview", response_model=ImportPreviewResponse)
async def preview_import_products(
    request: Request,
    user: User = Depends(require_merchant),
    db: Session = Depends(get_db),
):
    store = _get_merchant_store(user, db)
    raw_rows = await _extract_import_rows(request)
    if not raw_rows:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Tidak ada baris produk yang ditemukan pada data impor.",
        )
    return _validate_import_rows(raw_rows, store, db)


@router.post("/import/commit", response_model=ImportCommitResponse, status_code=status.HTTP_201_CREATED)
async def commit_import_products(
    request: Request,
    user: User = Depends(require_merchant),
    db: Session = Depends(get_db),
):
    store = _get_merchant_store(user, db)
    raw_rows = await _extract_import_rows(request)
    if not raw_rows:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Tidak ada baris produk yang dapat diimpor.",
        )

    preview = _validate_import_rows(raw_rows, store, db)
    if preview.valid_count == 0:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail="Semua baris impor memiliki kesalahan validasi. Perbaiki data terlebih dahulu.",
        )

    created_products: list[Product] = []
    for row in preview.valid_rows:
        product = Product(
            store_id=store.id,
            name=row.name,
            category=row.category,
            sku=row.sku,
            price=row.price,
            promo_price=row.promo_price,
            stock=row.stock,
            min_stock=row.min_stock,
            description=row.description,
            is_active=True,
        )
        db.add(product)
        created_products.append(product)

    db.flush()
    created_ids = [p.id for p in created_products]

    _record_audit(
        db,
        store_id=store.id,
        actor_user_id=user.id,
        event_type="product_imported",
        entity_type="product",
        entity_id=None,
        summary=f"Impor katalog menambahkan {len(created_ids)} produk baru",
        metadata={
            "imported_count": len(created_ids),
            "skipped_count": preview.error_count,
            "created_ids": created_ids[:50],
        },
    )
    db.commit()

    return ImportCommitResponse(
        imported_count=len(created_ids),
        skipped_count=preview.error_count,
        created_ids=created_ids,
        errors=preview.errors,
    )


@router.post("", response_model=ProductResponse, status_code=status.HTTP_201_CREATED)
def create_product(
    payload: ProductCreate,
    user: User = Depends(require_merchant),
    db: Session = Depends(get_db),
):
    store = _get_merchant_store(user, db)
    _check_unique_sku(db, store_id=store.id, sku=payload.sku)

    product = Product(store_id=store.id, **payload.model_dump())
    db.add(product)
    db.flush()

    if product.stock > 0:
        db.add(
            StockMovement(
                store_id=store.id,
                product_id=product.id,
                actor_user_id=user.id,
                delta=product.stock,
                stock_before=0,
                stock_after=product.stock,
                reason_type="restock",
                note="Stok awal saat produk ditambahkan",
            )
        )

    _record_audit(
        db,
        store_id=store.id,
        actor_user_id=user.id,
        event_type="product_created",
        entity_type="product",
        entity_id=str(product.id),
        summary=f"Menambahkan produk '{product.name}'",
        metadata={
            "name": product.name,
            "category": product.category,
            "sku": product.sku,
            "price": product.price,
            "stock": product.stock,
        },
    )
    db.commit()
    db.refresh(product)
    if "stock" in updates and product.stock != previous_stock and product.stock <= product.min_stock:
        trigger_stock_alert_check_async(store.id)
    return product


def _build_products_query(
    db: Session,
    *,
    store_id: int,
    query: str | None = None,
    stock_status: str = "all",
    category: str | None = None,
    include_archived: bool = False,
    sort: str = "newest",
):
    q = (
        db.query(Product)
        .options(selectinload(Product.variants))
        .filter(Product.store_id == store_id)
    )

    if not include_archived:
        q = q.filter(Product.is_active.is_(True))

    if query and query.strip():
        pattern = f"%{query.strip()}%"
        q = q.filter(
            or_(
                Product.name.ilike(pattern),
                Product.sku.ilike(pattern),
                Product.category.ilike(pattern),
            )
        )

    if category and category.strip():
        q = q.filter(func.lower(Product.category) == category.strip().lower())

    status_filter = stock_status.strip().lower()
    if status_filter == "critical":
        q = q.filter(Product.stock <= 0)
    elif status_filter == "low":
        q = q.filter(Product.stock > 0, Product.stock <= Product.min_stock)
    elif status_filter == "safe":
        q = q.filter(Product.stock > Product.min_stock)
    elif status_filter not in ("", "all"):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Nilai stock_status harus all, critical, low, atau safe.",
        )

    sort_key = sort.strip().lower()
    if sort_key in ("name", "name_asc"):
        q = q.order_by(Product.name.asc(), Product.id.desc())
    elif sort_key == "name_desc":
        q = q.order_by(Product.name.desc(), Product.id.desc())
    elif sort_key in ("price", "price_asc"):
        q = q.order_by(Product.price.asc(), Product.id.desc())
    elif sort_key == "price_desc":
        q = q.order_by(Product.price.desc(), Product.id.desc())
    elif sort_key in ("stock", "stock_asc"):
        q = q.order_by(Product.stock.asc(), Product.id.desc())
    elif sort_key == "stock_desc":
        q = q.order_by(Product.stock.desc(), Product.id.desc())
    else:
        q = q.order_by(Product.created_at.desc(), Product.id.desc())

    return q


@router.get("", response_model=list[ProductResponse])
def list_my_products(
    query: str | None = Query(default=None),
    stock_status: str = Query(default="all"),
    category: str | None = Query(default=None),
    include_archived: bool = Query(default=False),
    sort: str = Query(default="newest"),
    user: User = Depends(require_merchant),
    db: Session = Depends(get_db),
):
    store = _get_merchant_store(user, db)
    q = _build_products_query(
        db,
        store_id=store.id,
        query=query,
        stock_status=stock_status,
        category=category,
        include_archived=include_archived,
        sort=sort,
    )
    return q.all()


@router.get("/paginated", response_model=ProductPaginatedResponse)
def list_my_products_paginated(
    page: int = Query(default=1, ge=1),
    page_size: int = Query(default=10, ge=5, le=100),
    query: str | None = Query(default=None),
    stock_status: str = Query(default="all"),
    category: str | None = Query(default=None),
    include_archived: bool = Query(default=False),
    sort: str = Query(default="newest"),
    user: User = Depends(require_merchant),
    db: Session = Depends(get_db),
):
    store = _get_merchant_store(user, db)
    q = _build_products_query(
        db,
        store_id=store.id,
        query=query,
        stock_status=stock_status,
        category=category,
        include_archived=include_archived,
        sort=sort,
    )
    total = q.count()
    total_pages = max(1, math.ceil(total / page_size))
    safe_page = min(page, total_pages)
    items = q.offset((safe_page - 1) * page_size).limit(page_size).all()
    return ProductPaginatedResponse(
        items=items,
        total=total,
        page=safe_page,
        page_size=page_size,
        total_pages=total_pages,
    )


@router.get("/categories", response_model=list[CategorySummaryResponse])
def list_product_categories(
    user: User = Depends(require_merchant),
    db: Session = Depends(get_db),
):
    store = _get_merchant_store(user, db)
    products = (
        db.query(Product)
        .filter(Product.store_id == store.id, Product.is_active.is_(True))
        .all()
    )
    summary: dict[str, dict[str, int]] = {}
    for product in products:
        cat = (product.category or "").strip()
        if not cat:
            continue
        if cat not in summary:
            summary[cat] = {"product_count": 0, "low_stock_count": 0}
        summary[cat]["product_count"] += 1
        if product.stock <= product.min_stock:
            summary[cat]["low_stock_count"] += 1

    ordered = sorted(
        summary.items(),
        key=lambda item: (-item[1]["product_count"], item[0].lower()),
    )
    return [
        CategorySummaryResponse(
            name=name,
            product_count=counts["product_count"],
            low_stock_count=counts["low_stock_count"],
        )
        for name, counts in ordered
    ]


@router.get("/public/{slug}", response_model=list[ProductResponse])
def list_public_products(slug: str, db: Session = Depends(get_db)):
    store = db.query(Store).filter(Store.slug == slug, Store.is_published.is_(True)).first()
    if not store:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Toko tidak ditemukan atau belum dipublikasikan.",
        )
    return (
        db.query(Product)
        .options(selectinload(Product.variants))
        .filter(Product.store_id == store.id, Product.is_active.is_(True))
        .order_by(Product.created_at.desc())
        .all()
    )


@router.get("/{product_id}", response_model=ProductResponse)
def get_product_detail(
    product_id: int,
    user: User = Depends(require_merchant),
    db: Session = Depends(get_db),
):
    store = _get_merchant_store(user, db)
    product = (
        db.query(Product)
        .options(selectinload(Product.variants))
        .filter(Product.id == product_id, Product.store_id == store.id)
        .first()
    )
    if not product:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Produk tidak ditemukan.")
    return product


@router.patch("/{product_id}", response_model=ProductResponse)
def update_product(
    product_id: int,
    payload: ProductUpdate,
    user: User = Depends(require_merchant),
    db: Session = Depends(get_db),
):
    store = _get_merchant_store(user, db)
    product = (
        db.query(Product)
        .filter(Product.id == product_id, Product.store_id == store.id)
        .first()
    )
    if not product:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Produk tidak ditemukan.")

    updates = payload.model_dump(exclude_unset=True)
    if not updates:
        return product

    if "sku" in updates:
        _check_unique_sku(db, store_id=store.id, sku=updates["sku"], exclude_product_id=product.id)

    effective_price = updates.get("price", product.price)
    effective_promo = updates.get("promo_price", product.promo_price)
    if effective_promo is not None and effective_promo > effective_price:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail="Harga promo tidak boleh melebihi harga normal.",
        )

    previous_stock = product.stock
    changed_fields = list(updates.keys())
    for field, value in updates.items():
        setattr(product, field, value)

    if "stock" in updates and product.stock != previous_stock:
        delta = product.stock - previous_stock
        db.add(
            StockMovement(
                store_id=store.id,
                product_id=product.id,
                actor_user_id=user.id,
                delta=delta,
                stock_before=previous_stock,
                stock_after=product.stock,
                reason_type="correction",
                note="Perubahan stok melalui edit produk",
            )
        )

    _record_audit(
        db,
        store_id=store.id,
        actor_user_id=user.id,
        event_type="product_updated",
        entity_type="product",
        entity_id=str(product.id),
        summary=f"Memperbarui produk '{product.name}'",
        metadata={"changed_fields": changed_fields},
    )

    db.commit()
    db.refresh(product)
    if "stock" in updates and product.stock != previous_stock and product.stock <= product.min_stock:
        trigger_stock_alert_check_async(store.id)
    return product


@router.delete("/{product_id}")
def delete_product(
    product_id: int,
    hard: bool = Query(default=False),
    user: User = Depends(require_merchant),
    db: Session = Depends(get_db),
):
    store = _get_merchant_store(user, db)
    product = (
        db.query(Product)
        .filter(Product.id == product_id, Product.store_id == store.id)
        .first()
    )
    if not product:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Produk tidak ditemukan.")

    product_name = product.name
    if hard:
        db.delete(product)
        _record_audit(
            db,
            store_id=store.id,
            actor_user_id=user.id,
            event_type="product_deleted",
            entity_type="product",
            entity_id=str(product_id),
            summary=f"Menghapus permanen produk '{product_name}'",
            metadata={"hard_delete": True, "name": product_name},
        )
        db.commit()
        return {
            "message": f"Produk '{product_name}' berhasil dihapus permanen.",
            "product_id": product_id,
            "archived": False,
            "deleted": True,
        }

    product.is_active = False
    _record_audit(
        db,
        store_id=store.id,
        actor_user_id=user.id,
        event_type="product_archived",
        entity_type="product",
        entity_id=str(product_id),
        summary=f"Mengarsipkan produk '{product_name}'",
        metadata={"hard_delete": False, "name": product_name},
    )
    db.commit()
    return {
        "message": f"Produk '{product_name}' berhasil diarsipkan.",
        "product_id": product_id,
        "archived": True,
        "deleted": False,
    }


@router.post("/{product_id}/stock-adjustments", response_model=StockAdjustmentResponse)
def adjust_product_stock(
    product_id: int,
    payload: StockAdjustmentRequest,
    user: User = Depends(require_merchant),
    db: Session = Depends(get_db),
):
    store = _get_merchant_store(user, db)
    product = (
        db.query(Product)
        .filter(Product.id == product_id, Product.store_id == store.id)
        .with_for_update()
        .first()
    )
    if not product:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Produk tidak ditemukan.")

    stock_before = product.stock
    stock_after = stock_before + payload.delta
    if stock_after < 0:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"Stok tidak mencukupi. Stok saat ini {stock_before}, perubahan {payload.delta} akan membuat stok negatif.",
        )

    product.stock = stock_after
    movement = StockMovement(
        store_id=store.id,
        product_id=product.id,
        actor_user_id=user.id,
        delta=payload.delta,
        stock_before=stock_before,
        stock_after=stock_after,
        reason_type=payload.reason_type,
        note=payload.note,
    )
    db.add(movement)
    db.flush()

    sign = f"+{payload.delta}" if payload.delta > 0 else str(payload.delta)
    reason_label = REASON_LABELS.get(payload.reason_type, payload.reason_type)
    _record_audit(
        db,
        store_id=store.id,
        actor_user_id=user.id,
        event_type="stock_adjusted",
        entity_type="product",
        entity_id=str(product.id),
        summary=f"Stok '{product.name}' diubah {sign} ({reason_label}): {stock_before} -> {stock_after}",
        metadata={
            "product_id": product.id,
            "product_name": product.name,
            "delta": payload.delta,
            "stock_before": stock_before,
            "stock_after": stock_after,
            "reason_type": payload.reason_type,
            "note": payload.note,
        },
    )

    db.commit()
    db.refresh(product)
    db.refresh(movement)
    if payload.delta < 0 and product.stock <= product.min_stock:
        trigger_stock_alert_check_async(store.id)

    movement_resp = StockMovementResponse(
        id=movement.id,
        store_id=movement.store_id,
        product_id=movement.product_id,
        actor_user_id=movement.actor_user_id,
        actor_name=user.username,
        delta=movement.delta,
        stock_before=movement.stock_before,
        stock_after=movement.stock_after,
        reason_type=movement.reason_type,
        note=movement.note,
        created_at=movement.created_at,
    )
    return StockAdjustmentResponse(
        product=ProductResponse.model_validate(product),
        movement=movement_resp,
    )


@router.get("/{product_id}/stock-movements", response_model=list[StockMovementResponse])
def list_stock_movements(
    product_id: int,
    limit: int = Query(default=50, ge=1, le=200),
    user: User = Depends(require_merchant),
    db: Session = Depends(get_db),
):
    store = _get_merchant_store(user, db)
    product = (
        db.query(Product)
        .filter(Product.id == product_id, Product.store_id == store.id)
        .first()
    )
    if not product:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Produk tidak ditemukan.")

    movements = (
        db.query(StockMovement)
        .options(joinedload(StockMovement.actor))
        .filter(StockMovement.store_id == store.id, StockMovement.product_id == product.id)
        .order_by(StockMovement.created_at.desc(), StockMovement.id.desc())
        .limit(limit)
        .all()
    )
    return [
        StockMovementResponse(
            id=m.id,
            store_id=m.store_id,
            product_id=m.product_id,
            actor_user_id=m.actor_user_id,
            actor_name=m.actor.username if m.actor else None,
            delta=m.delta,
            stock_before=m.stock_before,
            stock_after=m.stock_after,
            reason_type=m.reason_type,
            note=m.note,
            created_at=m.created_at,
        )
        for m in movements
    ]


def _check_unique_variant_sku(
    db: Session,
    *,
    store_id: int,
    sku: str | None,
    exclude_variant_id: int | None = None,
) -> None:
    if not sku:
        return
    q = db.query(ProductVariant).filter(
        ProductVariant.store_id == store_id,
        func.lower(ProductVariant.sku) == sku.lower(),
    )
    if exclude_variant_id is not None:
        q = q.filter(ProductVariant.id != exclude_variant_id)
    if q.first():
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail=f"SKU varian '{sku}' sudah digunakan oleh varian lain di toko Anda.",
        )


@router.get("/{product_id}/variants", response_model=list[ProductVariantResponse])
def list_product_variants(
    product_id: int,
    user: User = Depends(require_merchant),
    db: Session = Depends(get_db),
):
    store = _get_merchant_store(user, db)
    product = (
        db.query(Product)
        .filter(Product.id == product_id, Product.store_id == store.id)
        .first()
    )
    if not product:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Produk tidak ditemukan.")

    return (
        db.query(ProductVariant)
        .filter(ProductVariant.store_id == store.id, ProductVariant.product_id == product.id)
        .order_by(ProductVariant.id.asc())
        .all()
    )


@router.post("/{product_id}/variants", response_model=ProductVariantResponse, status_code=status.HTTP_201_CREATED)
def create_product_variant(
    product_id: int,
    payload: ProductVariantCreate,
    user: User = Depends(require_merchant),
    db: Session = Depends(get_db),
):
    store = _get_merchant_store(user, db)
    product = (
        db.query(Product)
        .filter(Product.id == product_id, Product.store_id == store.id)
        .first()
    )
    if not product:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Produk tidak ditemukan.")

    _check_unique_variant_sku(db, store_id=store.id, sku=payload.sku)

    variant = ProductVariant(
        store_id=store.id,
        product_id=product.id,
        name=payload.name,
        sku=payload.sku,
        price_delta=payload.price_delta,
        stock=payload.stock,
        is_active=payload.is_active,
    )
    db.add(variant)
    db.flush()

    _record_audit(
        db,
        store_id=store.id,
        actor_user_id=user.id,
        event_type="variant_created",
        entity_type="product_variant",
        entity_id=str(variant.id),
        summary=f"Menambahkan varian '{variant.name}' pada produk '{product.name}'",
        metadata={
            "product_id": product.id,
            "variant_id": variant.id,
            "name": variant.name,
            "price_delta": variant.price_delta,
            "stock": variant.stock,
        },
    )
    db.commit()
    db.refresh(variant)
    return variant


@router.patch("/{product_id}/variants/{variant_id}", response_model=ProductVariantResponse)
def update_product_variant(
    product_id: int,
    variant_id: int,
    payload: ProductVariantUpdate,
    user: User = Depends(require_merchant),
    db: Session = Depends(get_db),
):
    store = _get_merchant_store(user, db)
    product = (
        db.query(Product)
        .filter(Product.id == product_id, Product.store_id == store.id)
        .first()
    )
    if not product:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Produk tidak ditemukan.")

    variant = (
        db.query(ProductVariant)
        .filter(
            ProductVariant.id == variant_id,
            ProductVariant.product_id == product.id,
            ProductVariant.store_id == store.id,
        )
        .first()
    )
    if not variant:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Varian produk tidak ditemukan.")

    updates = payload.model_dump(exclude_unset=True)
    if not updates:
        return variant

    if "sku" in updates:
        _check_unique_variant_sku(
            db,
            store_id=store.id,
            sku=updates["sku"],
            exclude_variant_id=variant.id,
        )

    changed_fields = list(updates.keys())
    for field, value in updates.items():
        setattr(variant, field, value)

    _record_audit(
        db,
        store_id=store.id,
        actor_user_id=user.id,
        event_type="variant_updated",
        entity_type="product_variant",
        entity_id=str(variant.id),
        summary=f"Memperbarui varian '{variant.name}' pada produk '{product.name}'",
        metadata={
            "product_id": product.id,
            "variant_id": variant.id,
            "changed_fields": changed_fields,
        },
    )
    db.commit()
    db.refresh(variant)
    return variant


@router.delete("/{product_id}/variants/{variant_id}")
def delete_product_variant(
    product_id: int,
    variant_id: int,
    user: User = Depends(require_merchant),
    db: Session = Depends(get_db),
):
    store = _get_merchant_store(user, db)
    product = (
        db.query(Product)
        .filter(Product.id == product_id, Product.store_id == store.id)
        .first()
    )
    if not product:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Produk tidak ditemukan.")

    variant = (
        db.query(ProductVariant)
        .filter(
            ProductVariant.id == variant_id,
            ProductVariant.product_id == product.id,
            ProductVariant.store_id == store.id,
        )
        .first()
    )
    if not variant:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Varian produk tidak ditemukan.")

    variant_name = variant.name
    db.delete(variant)
    _record_audit(
        db,
        store_id=store.id,
        actor_user_id=user.id,
        event_type="variant_deleted",
        entity_type="product_variant",
        entity_id=str(variant_id),
        summary=f"Menghapus varian '{variant_name}' dari produk '{product.name}'",
        metadata={"product_id": product.id, "variant_id": variant_id, "name": variant_name},
    )
    db.commit()
    return {
        "message": f"Varian '{variant_name}' berhasil dihapus.",
        "variant_id": variant_id,
        "deleted": True,
    }
