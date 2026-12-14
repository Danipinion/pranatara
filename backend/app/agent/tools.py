from datetime import datetime, timedelta, timezone
import hashlib
import json
import re
from typing import Any
from urllib.parse import quote

from sqlalchemy import func
from sqlalchemy.orm import Session, joinedload

from app.models.models import (
    AgentApproval,
    AuditEvent,
    IntegrationConnection,
    Order,
    Product,
    ProductVariant,
    PromoSchedule,
    Store,
    StorefrontVersion,
    utc_now,
)
from app.services.telegram import send_telegram_promo

SUPPORTED_PROMO_CHANNELS = {"telegram", "whatsapp_draft", "instagram_draft"}

PROMO_CHANNEL_LABELS: dict[str, str] = {
    "telegram": "Telegram",
    "whatsapp_draft": "Draf WhatsApp",
    "instagram_draft": "Draf Instagram",
}

_THEME_FIELD_LABELS: dict[str, str] = {
    "hero_title": "Judul Utama Toko",
    "hero_subtitle": "Subjudul Toko",
    "template": "Template Sektor",
    "template_type": "Template Sektor",
    "primary_color": "Warna Utama",
    "accent_color": "Warna Aksen",
    "banner_url": "Gambar Banner",
    "logo_url": "Logo Toko",
    "show_stock": "Tampilkan Jumlah Stok",
    "show_price": "Tampilkan Harga",
    "tagline": "Slogan Toko",
}


def compute_proposal_hash(plan: dict[str, Any]) -> str:
    """Compute a deterministic SHA-256 hash from a canonical JSON representation."""
    canonical = json.dumps(plan, sort_keys=True, separators=(",", ":"), ensure_ascii=False)
    return hashlib.sha256(canonical.encode("utf-8")).hexdigest()


def write_audit_event(
    db: Session,
    *,
    store_id: int,
    actor_user_id: int | None,
    event_type: str,
    entity_type: str,
    entity_id: int | str | None,
    summary: str,
    metadata: dict[str, Any] | None = None,
) -> AuditEvent:
    """Append an AuditEvent row to the current DB session."""
    event = AuditEvent(
        store_id=store_id,
        actor_user_id=actor_user_id,
        event_type=event_type,
        entity_type=entity_type,
        entity_id=str(entity_id) if entity_id is not None else None,
        summary=summary[:300],
        metadata_json=metadata or {},
    )
    db.add(event)
    return event


def compute_storefront_diff_and_missing(
    store: Store,
    active_products: list[Product],
    proposed_theme: dict[str, Any] | None = None,
) -> tuple[list[dict[str, Any]], list[str], dict[str, Any]]:
    """Compare live theme_config vs draft/proposed theme_config and collect missing fields."""
    live_theme = dict(store.theme_config or {})
    base_draft = dict(store.draft_theme_config or {})
    if proposed_theme is not None:
        merged_theme = {**live_theme, **base_draft, **proposed_theme}
    else:
        merged_theme = {**live_theme, **base_draft}

    all_keys = sorted(set(live_theme.keys()) | set(merged_theme.keys()))
    changes: list[dict[str, Any]] = []
    for key in all_keys:
        before_val = live_theme.get(key)
        after_val = merged_theme.get(key)
        if before_val != after_val:
            changes.append(
                {
                    "field": key,
                    "label": _THEME_FIELD_LABELS.get(key, key.replace("_", " ").title()),
                    "before": before_val,
                    "after": after_val,
                }
            )

    missing_fields: list[str] = []
    if not (store.description and store.description.strip()):
        missing_fields.append("Deskripsi usaha belum diisi")
    if not (store.whatsapp_number and store.whatsapp_number.strip()):
        missing_fields.append("Nomor WhatsApp belum diisi")
    if not (store.address and store.address.strip()):
        missing_fields.append("Alamat toko belum diisi")
    if not (store.operating_hours and store.operating_hours.strip()):
        missing_fields.append("Jam operasional belum diisi")
    if len(active_products) == 0:
        missing_fields.append("Belum ada produk aktif di katalog")
    else:
        without_image = sum(1 for p in active_products if not p.image_url)
        if without_image > 0:
            missing_fields.append(f"{without_image} produk aktif belum memiliki foto")

    return changes, missing_fields, merged_theme


def _normalize_promo_channel(channel: str | None) -> str:
    if not channel:
        return "telegram"
    norm = str(channel).strip().lower()
    if norm in {"whatsapp", "wa", "whatsapp_draft"}:
        return "whatsapp_draft"
    if norm in {"instagram", "ig", "instagram_draft"}:
        return "instagram_draft"
    if norm in {"telegram", "tg"}:
        return "telegram"
    return "telegram"


def _format_whatsapp_phone(phone: str | None) -> str:
    if not phone:
        return ""
    digits = re.sub(r"\D", "", str(phone))
    if not digits:
        return ""
    if digits.startswith("0"):
        digits = "62" + digits[1:]
    return digits


def _build_whatsapp_draft_artifacts(
    store: Store,
    caption: str,
    updated_product: dict[str, Any] | None,
    payload: dict[str, Any],
) -> dict[str, Any]:
    lines: list[str] = []
    clean_caption = (caption or "").replace("\u2014", ", ").strip()
    if clean_caption:
        lines.append(clean_caption)
    else:
        title = str(payload.get("title") or f"Promo Spesial {store.name}").strip()
        lines.append(f"*{title}*")
        if updated_product:
            lines.append(
                f"{updated_product['name']}: Rp{updated_product['promo_price']:,} "
                f"(harga normal Rp{updated_product['original_price']:,})"
            )

    if store.is_published and store.slug:
        lines.append(f"Lihat katalog toko: /toko/{store.slug}")

    share_text = "\n\n".join(lines).strip()
    phone_digits = _format_whatsapp_phone(store.whatsapp_number)
    encoded = quote(share_text, safe="")
    wa_me_url = f"https://wa.me/{phone_digits}?text={encoded}" if phone_digits else f"https://wa.me/?text={encoded}"
    return {
        "share_text": share_text,
        "whatsapp_copy": share_text,
        "wa_me_url": wa_me_url,
    }


def _build_instagram_draft_artifacts(
    store: Store,
    caption: str,
    updated_product: dict[str, Any] | None,
    payload: dict[str, Any],
) -> dict[str, Any]:
    clean_caption = (caption or "").replace("\u2014", ", ").strip()
    if not clean_caption:
        title = str(payload.get("title") or f"Promo Spesial {store.name}").strip()
        clean_caption = f"{title} di {store.name}! Yuk cek penawaran terbaru kami hari ini."

    raw_hashtags = payload.get("hashtags")
    if isinstance(raw_hashtags, list) and raw_hashtags:
        hashtags = [
            f"#{re.sub(r'[^a-zA-Z0-9_]', '', str(tag).lstrip('#'))}"
            for tag in raw_hashtags
            if str(tag).strip()
        ]
        hashtags = [t for t in hashtags if len(t) > 1][:8]
    else:
        sector_tag = re.sub(r"[^a-zA-Z0-9]", "", (store.sector or "UMKM").title()) or "UMKM"
        store_tag = re.sub(r"[^a-zA-Z0-9]", "", (store.name or "TokoLokal").title())[:24] or "TokoLokal"
        city_tag = re.sub(r"[^a-zA-Z0-9]", "", (store.city or "").title())[:20]
        hashtags = [
            f"#{store_tag}",
            f"#{sector_tag}Lokal",
            "#UMKMIndonesia",
            "#PromoUMKM",
            "#BelanjaLokal",
        ]
        if city_tag:
            hashtags.append(f"#UMKM{city_tag}")

    product_name = (
        updated_product.get("name")
        if updated_product
        else (payload.get("product_name") or payload.get("title") or f"Produk {store.name}")
    )
    discount_pct = payload.get("discount_pct")
    promo_price = (
        updated_product.get("promo_price")
        if updated_product
        else payload.get("promo_price")
    )

    visual_brief = payload.get("visual_brief")
    if not isinstance(visual_brief, str) or not visual_brief.strip():
        badge_hint = (
            f"Tambahkan label diskon {discount_pct}% dan harga Rp{int(promo_price):,} di pojok atas."
            if discount_pct and promo_price is not None
            else "Tambahkan judul promo singkat dan info cara pesan di bagian bawah."
        )
        visual_brief = (
            f"Foto close-up '{product_name}' dengan pencahayaan terang dan latar bersih (rasio 4:5 untuk Feed atau 9:16 untuk Story). "
            f"{badge_hint}"
        )

    hashtag_line = " ".join(hashtags)
    share_text = f"{clean_caption}\n\n{hashtag_line}".strip()
    return {
        "share_text": share_text,
        "instagram_caption": clean_caption,
        "hashtags": hashtags,
        "visual_brief": visual_brief.replace("\u2014", ", ").strip(),
    }


def _compute_sales_history_30d(
    db: Session,
    store_id: int,
    active_products: list[Product],
) -> dict[str, Any]:
    """Compute 30-day non-cancelled order history strictly scoped to store_id.

    Always reports Omzet Kotor (gross revenue), never profit.
    """
    now = utc_now()
    cutoff_30d = now - timedelta(days=30)

    orders = (
        db.query(Order)
        .options(joinedload(Order.items))
        .filter(
            Order.store_id == store_id,
            Order.status != "cancelled",
            Order.created_at >= cutoff_30d,
        )
        .order_by(Order.created_at.desc())
        .all()
    )

    orders_count = len(orders)
    gross_revenue = sum(int(o.gross_total or 0) for o in orders)
    avg_order_value = int(round(gross_revenue / orders_count)) if orders_count > 0 else 0

    online_orders = sum(1 for o in orders if o.channel == "online")
    online_revenue = sum(int(o.gross_total or 0) for o in orders if o.channel == "online")
    offline_orders = sum(1 for o in orders if o.channel == "offline")
    offline_revenue = sum(int(o.gross_total or 0) for o in orders if o.channel == "offline")

    product_sales_agg: dict[tuple[int | None, str], dict[str, Any]] = {}
    sold_by_product_id: dict[int, int] = {}

    for order in orders:
        for item in order.items:
            qty = int(item.quantity or 0)
            sub = int(item.subtotal or 0)
            pid = item.product_id
            key = (pid, item.product_name_snapshot) if pid is None else (pid, "")
            if key not in product_sales_agg:
                product_sales_agg[key] = {
                    "product_id": pid,
                    "name": item.product_name_snapshot,
                    "quantity_sold": 0,
                    "gross_revenue": 0,
                }
            product_sales_agg[key]["quantity_sold"] += qty
            product_sales_agg[key]["gross_revenue"] += sub
            if pid is not None:
                sold_by_product_id[pid] = sold_by_product_id.get(pid, 0) + qty

    top_products = sorted(
        product_sales_agg.values(),
        key=lambda row: (-row["quantity_sold"], -row["gross_revenue"], row["name"]),
    )[:3]

    slow_candidates = sorted(
        active_products,
        key=lambda p: (sold_by_product_id.get(p.id, 0), -int(p.stock or 0), p.id),
    )
    zero_sale_products = [p for p in slow_candidates if sold_by_product_id.get(p.id, 0) == 0]
    slow_source = zero_sale_products if zero_sale_products else slow_candidates
    slow_moving_products = [
        {
            "product_id": p.id,
            "name": p.name,
            "quantity_sold_30d": sold_by_product_id.get(p.id, 0),
            "stock": p.stock,
            "min_stock": p.min_stock,
            "price": p.price,
        }
        for p in slow_source[:5]
    ]

    return {
        "period_days": 30,
        "has_transactions": orders_count > 0,
        "orders_count": orders_count,
        "gross_revenue": gross_revenue,
        "revenue_label": "Omzet Kotor (bukan laba bersih)",
        "avg_order_value": avg_order_value,
        "online_orders": online_orders,
        "online_revenue": online_revenue,
        "offline_orders": offline_orders,
        "offline_revenue": offline_revenue,
        "top_products": top_products,
        "slow_moving_products": slow_moving_products,
        "zero_sale_products_count": len(zero_sale_products),
    }


def fetch_store_context(db: Session, store_id: int) -> dict[str, Any]:
    """Tool: Read store profile, active products, 30d sales history, promo schedules, variants, and integration metadata."""
    store = db.query(Store).filter(Store.id == store_id).first()
    if not store:
        return {"error": "Store not found"}

    products = (
        db.query(Product)
        .filter(Product.store_id == store_id, Product.is_active.is_(True))
        .order_by(Product.id.asc())
        .all()
    )

    variant_rows = (
        db.query(ProductVariant.product_id, func.count(ProductVariant.id))
        .filter(ProductVariant.store_id == store_id, ProductVariant.is_active.is_(True))
        .group_by(ProductVariant.product_id)
        .all()
    )
    variant_counts: dict[int, int] = {int(pid): int(cnt) for pid, cnt in variant_rows}
    total_variants_count = sum(variant_counts.values())

    tg_conn = (
        db.query(IntegrationConnection)
        .filter(
            IntegrationConnection.store_id == store_id,
            IntegrationConnection.provider == "telegram",
        )
        .first()
    )

    sales_history_30d = _compute_sales_history_30d(db, store_id, products)

    now = utc_now()
    upcoming_promos = (
        db.query(PromoSchedule)
        .filter(
            PromoSchedule.store_id == store_id,
            PromoSchedule.status.in_(["draft", "pending_approval", "approved"]),
            PromoSchedule.scheduled_at >= now - timedelta(days=1),
        )
        .order_by(PromoSchedule.scheduled_at.asc(), PromoSchedule.id.asc())
        .limit(10)
        .all()
    )

    changes, missing_fields, merged_draft = compute_storefront_diff_and_missing(store, products)

    critical_count = sum(1 for p in products if p.stock <= 0)
    low_count = sum(1 for p in products if 0 < p.stock <= p.min_stock)
    safe_count = sum(1 for p in products if p.stock > p.min_stock)

    return {
        "data_timestamp": now.isoformat(),
        "store": {
            "id": store.id,
            "name": store.name,
            "slug": store.slug,
            "sector": store.sector,
            "description": store.description,
            "address": store.address,
            "city": store.city,
            "province": store.province,
            "scale": store.scale,
            "target_audience": store.target_audience,
            "promo_tone": store.promo_tone,
            "whatsapp_number": store.whatsapp_number,
            "operating_hours": store.operating_hours,
            "max_discount_pct": store.max_discount_pct if store.max_discount_pct is not None else 30,
            "default_min_stock": store.default_min_stock if store.default_min_stock is not None else 5,
            "ai_payment_methods": list(store.ai_payment_methods or []),
            "ai_delivery_options": list(store.ai_delivery_options or []),
            "ai_oos_behavior": store.ai_oos_behavior or "suggest_alternative",
            "ai_return_policy": store.ai_return_policy,
            "ai_extra_notes": store.ai_extra_notes,
            "is_published": store.is_published,
            "storefront_status": store.storefront_status or ("published" if store.is_published else "draft"),
            "theme_config": store.theme_config or {},
            "draft_theme_config": store.draft_theme_config or {},
            "merged_draft_theme_config": merged_draft,
            "last_published_at": store.last_published_at.isoformat() if store.last_published_at else None,
        },
        "storefront_diff": {
            "changes": changes,
            "missing_fields": missing_fields,
        },
        "stock_summary": {
            "total_active": len(products),
            "total_variants_count": total_variants_count,
            "critical_count": critical_count,
            "low_count": low_count,
            "safe_count": safe_count,
        },
        "sales_history_30d": sales_history_30d,
        "promo_schedules": [
            {
                "id": ps.id,
                "title": ps.title,
                "product_id": ps.product_id,
                "channel": ps.channel,
                "discount_pct": ps.discount_pct,
                "scheduled_at": ps.scheduled_at.isoformat() if ps.scheduled_at else None,
                "status": ps.status,
            }
            for ps in upcoming_promos
        ],
        "integrations": {
            "telegram_connected": bool(tg_conn and tg_conn.is_connected),
            "telegram_channel_label": tg_conn.channel_label if (tg_conn and tg_conn.is_connected) else None,
            "telegram_channel_id": tg_conn.channel_id if (tg_conn and tg_conn.is_connected) else None,
        },
        "products": [
            {
                "id": p.id,
                "name": p.name,
                "category": p.category,
                "sku": p.sku,
                "price": p.price,
                "promo_price": p.promo_price,
                "stock": p.stock,
                "min_stock": p.min_stock,
                "sales_count": p.sales_count,
                "variants_count": variant_counts.get(p.id, 0),
                "image_url": p.image_url,
                "stock_status": (
                    "critical" if p.stock <= 0 else ("low" if p.stock <= p.min_stock else "safe")
                ),
            }
            for p in products
        ],
    }


def execute_publish_store(
    db: Session,
    store_id: int,
    theme_config: dict[str, Any],
    actor_user_id: int | None = None,
) -> dict[str, Any]:
    """Tool: Snapshot StorefrontVersion and publish the storefront live."""
    store = db.query(Store).filter(Store.id == store_id).first()
    if not store:
        return {"ok": False, "error": "Toko tidak ditemukan."}

    new_theme = {
        **(store.theme_config or {}),
        **(store.draft_theme_config or {}),
        **(theme_config or {}),
    }

    latest_version = (
        db.query(StorefrontVersion)
        .filter(StorefrontVersion.store_id == store.id)
        .order_by(StorefrontVersion.version_number.desc())
        .first()
    )

    next_version = (latest_version.version_number + 1) if latest_version else 1

    # Preserve previous live version in history if store was published before versioning
    if latest_version is None and store.is_published and store.theme_config:
        prior_snapshot = StorefrontVersion(
            store_id=store.id,
            version_number=1,
            theme_config=dict(store.theme_config),
            published_by_user_id=actor_user_id,
        )
        db.add(prior_snapshot)
        next_version = 2

    # Create snapshot BEFORE switching live config
    new_snapshot = StorefrontVersion(
        store_id=store.id,
        version_number=next_version,
        theme_config=new_theme,
        published_by_user_id=actor_user_id,
    )
    db.add(new_snapshot)
    db.flush()

    now = utc_now()
    store.theme_config = new_theme
    store.draft_theme_config = new_theme
    store.is_published = True
    store.storefront_status = "published"
    store.last_published_at = now
    db.commit()

    return {
        "ok": True,
        "published": True,
        "slug": store.slug,
        "public_url": f"/toko/{store.slug}",
        "version_id": new_snapshot.id,
        "version_number": new_snapshot.version_number,
        "published_at": now.isoformat(),
        "theme_config": store.theme_config,
    }


def execute_multichannel_promo(
    db: Session,
    store_id: int,
    payload: dict[str, Any],
    previous_result: dict[str, Any] | None = None,
    approval_id: int | None = None,
) -> dict[str, Any]:
    """Tool: Validate and apply promo price (strict store_id), execute multi-channel delivery/draft, and update PromoSchedule."""
    store = db.query(Store).filter(Store.id == store_id).first()
    if not store:
        return {"ok": False, "error": "Toko tidak ditemukan."}

    channel = _normalize_promo_channel(payload.get("channel"))
    channel_label = PROMO_CHANNEL_LABELS.get(channel, channel)

    # Prevent duplicate Telegram posts on retry if Telegram already succeeded
    if channel == "telegram" and previous_result and isinstance(previous_result.get("telegram"), dict):
        if previous_result["telegram"].get("sent") is True:
            return {
                **previous_result,
                "ok": True,
                "replayed_telegram": True,
            }

    # Resolve linked PromoSchedule strictly within store_id
    promo_schedule: PromoSchedule | None = None
    raw_schedule_id = payload.get("promo_schedule_id")
    if raw_schedule_id is not None:
        try:
            schedule_id = int(raw_schedule_id)
        except (TypeError, ValueError):
            return {
                "ok": False,
                "channel": channel,
                "channel_label": channel_label,
                "error": "ID jadwal promosi tidak valid.",
            }
        promo_schedule = (
            db.query(PromoSchedule)
            .filter(PromoSchedule.id == schedule_id, PromoSchedule.store_id == store_id)
            .first()
        )
        if not promo_schedule:
            return {
                "ok": False,
                "channel": channel,
                "channel_label": channel_label,
                "error": "Jadwal promosi yang dirujuk tidak ditemukan di toko Anda.",
            }
    elif approval_id is not None:
        promo_schedule = (
            db.query(PromoSchedule)
            .filter(PromoSchedule.approval_id == approval_id, PromoSchedule.store_id == store_id)
            .first()
        )

    product_id = payload.get("product_id")
    promo_price = payload.get("promo_price")
    caption = str(payload.get("caption") or "").strip()
    image_url = payload.get("image_url")

    updated_product = previous_result.get("updated_product") if previous_result else None
    product: Product | None = None
    if product_id is not None:
        product = (
            db.query(Product)
            .filter(Product.id == int(product_id), Product.store_id == store_id)
            .first()
        )
        if not product:
            return {
                "ok": False,
                "channel": channel,
                "channel_label": channel_label,
                "error": "Produk yang diusulkan tidak ditemukan di toko Anda.",
                "updated_product": None,
                "telegram": {"sent": False, "detail": "Eksekusi dibatalkan karena produk tidak valid."},
            }

        if not image_url and product.image_url:
            image_url = product.image_url

        if promo_price is not None:
            promo_int = int(promo_price)
            if promo_int < 0 or promo_int > product.price:
                return {
                    "ok": False,
                    "channel": channel,
                    "channel_label": channel_label,
                    "error": f"Harga promo (Rp{promo_int:,}) harus antara Rp0 dan harga normal (Rp{product.price:,}).",
                    "updated_product": None,
                    "telegram": {"sent": False, "detail": "Harga promo di luar batas yang diizinkan."},
                }

            max_discount_pct = store.max_discount_pct if store.max_discount_pct is not None else 30
            if product.price > 0:
                discount_pct = ((product.price - promo_int) / product.price) * 100
                if discount_pct > max_discount_pct + 0.01:
                    return {
                        "ok": False,
                        "channel": channel,
                        "channel_label": channel_label,
                        "error": (
                            f"Diskon {discount_pct:.0f}% melebihi batas maksimal diskon toko ({max_discount_pct}%)."
                        ),
                        "updated_product": None,
                        "telegram": {"sent": False, "detail": "Diskon melebihi batas preferensi toko."},
                    }

            product.promo_price = promo_int
            db.commit()
            updated_product = {
                "id": product.id,
                "name": product.name,
                "original_price": product.price,
                "promo_price": product.promo_price,
            }

    if channel == "telegram":
        tg_result = send_telegram_promo(
            caption=caption or str(payload.get("summary") or f"Promo {store.name}"),
            image_url=image_url,
            db=db,
            store_id=store_id,
        )
        sent = bool(tg_result.get("sent"))
        if sent and promo_schedule is not None:
            promo_schedule.status = "published"
            promo_schedule.updated_at = utc_now()
            db.commit()
        return {
            "ok": sent,
            "channel": "telegram",
            "channel_label": channel_label,
            "delivery_mode": "external_sent",
            "external_sent": sent,
            "updated_product": updated_product,
            "telegram": tg_result,
            "message_id": tg_result.get("message_id"),
            "message_url": tg_result.get("message_url"),
            "channel_id": tg_result.get("channel_id"),
            "promo_schedule_id": promo_schedule.id if promo_schedule else None,
            "promo_schedule_status": promo_schedule.status if promo_schedule else None,
            "error": None if sent else (tg_result.get("detail") or "Gagal mengirim promosi ke Telegram."),
        }

    if channel == "whatsapp_draft":
        wa_artifacts = _build_whatsapp_draft_artifacts(store, caption, updated_product, payload)
        if promo_schedule is not None:
            promo_schedule.status = "approved"
            promo_schedule.updated_at = utc_now()
            db.commit()
        return {
            "ok": True,
            "channel": "whatsapp_draft",
            "channel_label": channel_label,
            "delivery_mode": "manual_share_draft",
            "external_sent": False,
            "updated_product": updated_product,
            "share_text": wa_artifacts["share_text"],
            "whatsapp_copy": wa_artifacts["whatsapp_copy"],
            "wa_me_url": wa_artifacts["wa_me_url"],
            "promo_schedule_id": promo_schedule.id if promo_schedule else None,
            "promo_schedule_status": promo_schedule.status if promo_schedule else None,
            "note": (
                "Draf promosi WhatsApp siap disalin atau dibuka melalui tautan wa.me. "
                "Sistem tidak mengirim pesan otomatis ke kontak pelanggan."
            ),
        }

    # instagram_draft
    ig_artifacts = _build_instagram_draft_artifacts(store, caption, updated_product, payload)
    if promo_schedule is not None:
        promo_schedule.status = "approved"
        promo_schedule.updated_at = utc_now()
        db.commit()
    return {
        "ok": True,
        "channel": "instagram_draft",
        "channel_label": channel_label,
        "delivery_mode": "manual_share_draft",
        "external_sent": False,
        "updated_product": updated_product,
        "share_text": ig_artifacts["share_text"],
        "instagram_caption": ig_artifacts["instagram_caption"],
        "hashtags": ig_artifacts["hashtags"],
        "visual_brief": ig_artifacts["visual_brief"],
        "promo_schedule_id": promo_schedule.id if promo_schedule else None,
        "promo_schedule_status": promo_schedule.status if promo_schedule else None,
        "note": (
            "Draf caption, tagar, dan arahan visual Instagram siap disalin untuk unggahan manual. "
            "Sistem tidak memposting otomatis ke Instagram."
        ),
    }


def execute_promo_and_post(
    db: Session,
    store_id: int,
    product_id: int | None,
    promo_price: int | None,
    caption: str,
    image_url: str | None = None,
    previous_result: dict[str, Any] | None = None,
) -> dict[str, Any]:
    """Tool: Backward-compatible wrapper for Telegram promo execution."""
    return execute_multichannel_promo(
        db,
        store_id=store_id,
        payload={
            "channel": "telegram",
            "product_id": product_id,
            "promo_price": promo_price,
            "caption": caption,
            "image_url": image_url,
        },
        previous_result=previous_result,
    )


def execute_sales_insight(
    db: Session,
    store_id: int,
    payload: dict[str, Any],
    approval_id: int | None = None,
) -> dict[str, Any]:
    """Tool: Persist merchant acknowledgment of a historical sales insight and action plan without mutating stock/prices."""
    store = db.query(Store).filter(Store.id == store_id).first()
    if not store:
        return {"ok": False, "error": "Toko tidak ditemukan."}

    has_transactions = bool(payload.get("has_transactions"))
    recommended_action = str(payload.get("recommended_action") or "").strip()
    recommended_actions = payload.get("recommended_actions") or []
    return {
        "ok": True,
        "action_type": "sales_insight",
        "insight_ref": f"INSIGHT-{store.id}-{approval_id or 'PLAN'}",
        "status": "acknowledged",
        "has_transactions": has_transactions,
        "orders_count": int(payload.get("orders_count") or 0),
        "gross_revenue": int(payload.get("gross_revenue") or 0),
        "recommended_action": recommended_action,
        "recommended_actions": recommended_actions,
        "note": (
            "Insight penjualan dan rencana tindak lanjut telah dicatat di riwayat evaluasi toko. "
            "Tidak ada perubahan harga, stok, atau pengiriman eksternal otomatis."
        ),
    }


def execute_restock_po_draft(
    db: Session,
    store_id: int,
    action_type: str,
    payload: dict[str, Any],
    approval_id: int | None = None,
) -> dict[str, Any]:
    """Tool: Finalize a structured supplier PO draft internally without auto-sending to supplier."""
    store = db.query(Store).filter(Store.id == store_id).first()
    if not store:
        return {"ok": False, "error": "Toko tidak ditemukan."}

    raw_items = payload.get("items") or payload.get("po_items") or []
    validated_items: list[dict[str, Any]] = []
    total_units = 0

    for item in raw_items:
        if not isinstance(item, dict):
            continue
        pid = item.get("product_id")
        qty = max(1, int(item.get("recommended_qty") or item.get("quantity") or 1))
        product = None
        if pid is not None:
            product = (
                db.query(Product)
                .filter(Product.id == pid, Product.store_id == store_id)
                .first()
            )
        if pid is not None and not product:
            continue
        validated_items.append(
            {
                "product_id": product.id if product else None,
                "product_name": product.name if product else str(item.get("product_name") or "Produk"),
                "current_stock": product.stock if product else item.get("current_stock", 0),
                "min_stock": product.min_stock if product else item.get("min_stock", 5),
                "recommended_qty": qty,
            }
        )
        total_units += qty

    po_number = f"PO-{store.id}-{approval_id or 'DRAFT'}"
    return {
        "ok": True,
        "action_type": action_type,
        "po_number": po_number,
        "status": "draft_saved",
        "sent_to_supplier": False,
        "items": validated_items,
        "total_items": len(validated_items),
        "total_units": total_units,
        "supplier_message_draft": payload.get("supplier_message_draft") or "",
        "note": "Draf PO disetujui untuk arsip internal dan tidak dikirim otomatis ke supplier.",
    }


def _extract_nested(payload: dict[str, Any] | None, key: str) -> Any:
    if not isinstance(payload, dict):
        return None
    if payload.get(key) is not None:
        return payload.get(key)
    nested = payload.get("payload")
    if isinstance(nested, dict) and nested.get(key) is not None:
        return nested.get(key)
    return None


def _parse_iso_datetime_safe(raw: Any, fallback: datetime) -> datetime:
    if isinstance(raw, datetime):
        return raw if raw.tzinfo else raw.replace(tzinfo=timezone.utc)
    if isinstance(raw, str) and raw.strip():
        try:
            dt = datetime.fromisoformat(raw.strip().replace("Z", "+00:00"))
            return dt if dt.tzinfo else dt.replace(tzinfo=timezone.utc)
        except ValueError:
            return fallback
    return fallback


def sync_promo_schedule_for_approval(
    db: Session,
    *,
    store_id: int,
    approval: AgentApproval,
) -> PromoSchedule | None:
    """Ensure an agent promo_post approval is reflected in PromoSchedule for /dashboard/promosi."""
    if approval.action_type != "promo_post":
        return None

    payload = approval.payload if isinstance(approval.payload, dict) else {}
    channel = _normalize_promo_channel(_extract_nested(payload, "channel"))

    # Locate existing PromoSchedule by payload ID, approval ID, or parent approval ID
    schedule: PromoSchedule | None = None
    raw_sid = _extract_nested(payload, "promo_schedule_id")
    if raw_sid is not None:
        try:
            schedule = (
                db.query(PromoSchedule)
                .filter(PromoSchedule.id == int(raw_sid), PromoSchedule.store_id == store_id)
                .first()
            )
        except (TypeError, ValueError):
            schedule = None

    if schedule is None:
        schedule = (
            db.query(PromoSchedule)
            .filter(PromoSchedule.store_id == store_id, PromoSchedule.approval_id == approval.id)
            .first()
        )

    if schedule is None and approval.parent_approval_id is not None:
        schedule = (
            db.query(PromoSchedule)
            .filter(
                PromoSchedule.store_id == store_id,
                PromoSchedule.approval_id == approval.parent_approval_id,
            )
            .first()
        )

    # Determine target PromoSchedule status from approval state
    if approval.status == "pending":
        target_status = "pending_approval"
    elif approval.status == "approved":
        exec_res = approval.execution_result if isinstance(approval.execution_result, dict) else {}
        if approval.execution_status == "executed" and (
            channel == "telegram" or exec_res.get("external_sent") is True
        ):
            target_status = "published"
        else:
            target_status = "approved"
    else:
        # Don't create brand-new schedule rows for old rejected/expired proposals
        if schedule is None:
            return None
        source = _extract_nested(payload, "source")
        target_status = "draft" if source == "promo_calendar" else "cancelled"

    raw_pid = _extract_nested(payload, "product_id")
    product: Product | None = None
    if raw_pid is not None:
        try:
            product = (
                db.query(Product)
                .filter(Product.id == int(raw_pid), Product.store_id == store_id)
                .first()
            )
        except (TypeError, ValueError):
            product = None

    raw_discount = _extract_nested(payload, "discount_pct")
    discount_pct = 0
    if raw_discount is not None:
        try:
            discount_pct = max(0, min(90, int(round(float(raw_discount)))))
        except (TypeError, ValueError):
            discount_pct = 0
    else:
        orig_price = _extract_nested(payload, "original_price") or (product.price if product else None)
        promo_price = _extract_nested(payload, "promo_price")
        if orig_price and promo_price is not None:
            try:
                op = int(orig_price)
                pp = int(promo_price)
                if op > 0 and 0 <= pp < op:
                    discount_pct = max(0, min(90, int(round(((op - pp) / op) * 100))))
            except (TypeError, ValueError):
                discount_pct = 0

    raw_title = (
        _extract_nested(payload, "title")
        or (f"Promo {product.name}" if product else None)
        or _extract_nested(payload, "summary")
        or "Promo Usulan Agen"
    )
    title = str(raw_title).strip()[:180] or "Promo Usulan Agen"

    raw_caption = _extract_nested(payload, "caption")
    caption = str(raw_caption).strip()[:4000] if raw_caption else None

    fallback_dt = approval.created_at or utc_now()
    scheduled_at = _parse_iso_datetime_safe(_extract_nested(payload, "scheduled_at"), fallback_dt)

    now = utc_now()
    if schedule is None:
        schedule = PromoSchedule(
            store_id=store_id,
            product_id=product.id if product else None,
            approval_id=approval.id,
            title=title,
            channel=channel,
            discount_pct=discount_pct,
            caption=caption,
            scheduled_at=scheduled_at,
            status=target_status,
            created_at=fallback_dt,
            updated_at=now,
        )
        db.add(schedule)
        db.flush()
    else:
        schedule.approval_id = approval.id
        schedule.product_id = product.id if product else schedule.product_id
        schedule.title = title
        schedule.channel = channel
        schedule.discount_pct = discount_pct
        if caption:
            schedule.caption = caption
        schedule.scheduled_at = scheduled_at
        schedule.status = target_status
        schedule.updated_at = now

    return schedule


def sync_missing_agent_promos_for_store(db: Session, store_id: int) -> int:
    """Backfill PromoSchedule rows for any agent promo_post approvals not yet listed on /dashboard/promosi."""
    approvals = (
        db.query(AgentApproval)
        .filter(
            AgentApproval.store_id == store_id,
            AgentApproval.action_type == "promo_post",
            AgentApproval.status.in_(["pending", "approved"]),
        )
        .order_by(AgentApproval.created_at.asc(), AgentApproval.id.asc())
        .all()
    )
    if not approvals:
        return 0

    existing_by_approval = {
        row.approval_id
        for row in db.query(PromoSchedule.approval_id)
        .filter(PromoSchedule.store_id == store_id, PromoSchedule.approval_id.isnot(None))
        .all()
    }

    created_or_updated = 0
    for appr in approvals:
        if appr.id in existing_by_approval:
            continue
        sched = sync_promo_schedule_for_approval(db, store_id=store_id, approval=appr)
        if sched is not None:
            created_or_updated += 1

    if created_or_updated > 0:
        db.commit()
    return created_or_updated
