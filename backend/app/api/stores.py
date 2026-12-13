import re

from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy.orm import Session

from app.core.database import get_db
from app.core.security import require_merchant
from app.models.models import Store, User
from app.schemas.store import OnboardingRequest, StoreResponse, StoreUpdateRequest

router = APIRouter(prefix="/api/v1/stores", tags=["Stores & Onboarding"])

SECTOR_DEFAULT_THEME = {
    "kuliner": {"template_type": "kuliner", "primary_color": "#ea580c", "tagline": "Sajian Segar Setiap Hari"},
    "ritel": {"template_type": "ritel", "primary_color": "#2563eb", "tagline": "Belanja Mudah & Terpercaya"},
    "jasa": {"template_type": "jasa", "primary_color": "#059669", "tagline": "Layanan Profesional untuk Anda"},
}


def _slugify(text: str) -> str:
    slug = re.sub(r"[^a-z0-9]+", "-", text.lower()).strip("-")
    return slug or "toko"


@router.post("/onboarding", response_model=StoreResponse, status_code=status.HTTP_201_CREATED)
def complete_onboarding(
    payload: OnboardingRequest,
    user: User = Depends(require_merchant),
    db: Session = Depends(get_db),
):
    if db.query(Store).filter(Store.user_id == user.id).first():
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="User sudah memiliki toko dan menyelesaikan onboarding.",
        )

    base_slug = _slugify(payload.name)
    slug = base_slug
    suffix = 1
    while db.query(Store).filter(Store.slug == slug).first():
        slug = f"{base_slug}-{suffix}"
        suffix += 1

    store = Store(
        user_id=user.id,
        name=payload.name,
        slug=slug,
        sector=payload.sector,
        description=payload.description,
        address=payload.address,
        city=payload.city,
        province=payload.province,
        scale=payload.scale,
        target_audience=payload.target_audience,
        promo_tone=payload.promo_tone,
        whatsapp_number=payload.whatsapp_number or user.phone_number,
        theme_config=SECTOR_DEFAULT_THEME[payload.sector],
        is_published=False,
    )
    db.add(store)
    db.commit()
    db.refresh(store)
    return store


@router.get("/me", response_model=StoreResponse)
def get_my_store(
    user: User = Depends(require_merchant),
    db: Session = Depends(get_db),
):
    store = db.query(Store).filter(Store.user_id == user.id).first()
    if not store:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Toko belum dibuat (silakan onboarding).")
    return store


@router.patch("/me", response_model=StoreResponse)
def update_my_store(
    payload: StoreUpdateRequest,
    user: User = Depends(require_merchant),
    db: Session = Depends(get_db),
):
    store = db.query(Store).filter(Store.user_id == user.id).first()
    if not store:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Toko belum dibuat.")

    for field, value in payload.model_dump(exclude_unset=True).items():
        setattr(store, field, value)

    db.commit()
    db.refresh(store)
    return store


@router.get("/public/{slug}", response_model=StoreResponse)
def get_public_store(slug: str, db: Session = Depends(get_db)):
    store = db.query(Store).filter(Store.slug == slug, Store.is_published.is_(True)).first()
    if not store:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Toko tidak ditemukan atau belum dipublikasikan.")
    return store
