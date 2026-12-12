from fastapi import APIRouter, Depends, File, HTTPException, UploadFile, status
from sqlalchemy.orm import Session

from app.core.database import get_db
from app.core.security import require_merchant
from app.models.models import Product, Store, User
from app.schemas.product import ProductCreate, ProductResponse, ProductUpdate
from app.services.storage import upload_product_image

ALLOWED_IMAGE_TYPES = {
    "image/jpeg": "jpg",
    "image/png": "png",
    "image/webp": "webp",
}
MAX_IMAGE_BYTES = 5 * 1024 * 1024  # 5 MB

router = APIRouter(prefix="/api/v1/products", tags=["Products"])


def _get_merchant_store(user: User, db: Session) -> Store:
    store = db.query(Store).filter(Store.user_id == user.id).first()
    if not store:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Toko belum dibuat. Silakan selesaikan onboarding terlebih dahulu.",
        )
    return store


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


@router.post("", response_model=ProductResponse, status_code=status.HTTP_201_CREATED)
def create_product(
    payload: ProductCreate,
    user: User = Depends(require_merchant),
    db: Session = Depends(get_db),
):
    store = _get_merchant_store(user, db)
    product = Product(store_id=store.id, **payload.model_dump())
    db.add(product)
    db.commit()
    db.refresh(product)
    return product


@router.get("", response_model=list[ProductResponse])
def list_my_products(
    user: User = Depends(require_merchant),
    db: Session = Depends(get_db),
):
    store = _get_merchant_store(user, db)
    return (
        db.query(Product)
        .filter(Product.store_id == store.id)
        .order_by(Product.created_at.desc())
        .all()
    )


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
        .filter(Product.store_id == store.id)
        .order_by(Product.created_at.desc())
        .all()
    )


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

    for field, value in payload.model_dump(exclude_unset=True).items():
        setattr(product, field, value)

    db.commit()
    db.refresh(product)
    return product


@router.delete("/{product_id}")
def delete_product(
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

    db.delete(product)
    db.commit()
    return {"message": f"Produk {product_id} berhasil dihapus."}
