from sqlalchemy.orm import Session

from app.models.models import Product, Store
from app.services.telegram import send_telegram_promo


def fetch_store_context(db: Session, store_id: int) -> dict:
    """Tool: Read store profile and product inventory/sales from PostgreSQL."""
    store = db.query(Store).filter(Store.id == store_id).first()
    if not store:
        return {"error": "Store not found"}

    products = db.query(Product).filter(Product.store_id == store_id).all()
    return {
        "store": {
            "id": store.id,
            "name": store.name,
            "slug": store.slug,
            "sector": store.sector,
            "scale": store.scale,
            "target_audience": store.target_audience,
            "promo_tone": store.promo_tone,
            "is_published": store.is_published,
            "theme_config": store.theme_config,
        },
        "products": [
            {
                "id": p.id,
                "name": p.name,
                "price": p.price,
                "promo_price": p.promo_price,
                "stock": p.stock,
                "min_stock": p.min_stock,
                "sales_count": p.sales_count,
                "image_url": p.image_url,
            }
            for p in products
        ],
    }


def execute_publish_store(db: Session, store_id: int, theme_config: dict) -> dict:
    """Tool: Update store theme configuration and publish the storefront."""
    store = db.query(Store).filter(Store.id == store_id).first()
    if not store:
        return {"error": "Store not found"}
    store.theme_config = theme_config
    store.is_published = True
    db.commit()
    return {"published": True, "slug": store.slug, "theme_config": store.theme_config}


def execute_promo_and_post(
    db: Session,
    product_id: int | None,
    promo_price: int | None,
    caption: str,
    image_url: str | None = None,
) -> dict:
    """Tool: Apply promo price in DB (if applicable) and auto-post to Telegram."""
    updated_product = None
    if product_id and promo_price is not None:
        product = db.query(Product).filter(Product.id == product_id).first()
        if product:
            product.promo_price = promo_price
            db.commit()
            updated_product = {"id": product.id, "name": product.name, "promo_price": product.promo_price}

    tg_result = send_telegram_promo(caption=caption, image_url=image_url)
    return {"updated_product": updated_product, "telegram": tg_result}
