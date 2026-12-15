import csv
import io
import uuid
from datetime import date, datetime, time, timedelta, timezone
from typing import Any

from fastapi import APIRouter, Depends, HTTPException, Query, status
from fastapi.responses import Response
from sqlalchemy import func
from sqlalchemy.orm import Session, joinedload

from app.core.database import get_db
from app.core.security import require_merchant
from app.models.models import (
    AuditEvent,
    Order,
    OrderItem,
    Product,
    ProductVariant,
    StockMovement,
    Store,
    User,
    utc_now,
)
from app.schemas.orders import (
    ChannelBreakdown,
    OrderCreate,
    OrderResponse,
    OrderStatusUpdate,
    SalesAnalyticsResponse,
    SalesTrendPoint,
    TopProductStat,
)
from app.services.agent_scheduler import trigger_stock_alert_check_async
from app.services.web_push import trigger_push_notification_async
from app.services.whatsapp import send_customer_order_receipt_async

WIB = timezone(timedelta(hours=7))

ID_MONTH_SHORT = {
    1: "Jan",
    2: "Feb",
    3: "Mar",
    4: "Apr",
    5: "Mei",
    6: "Jun",
    7: "Jul",
    8: "Agu",
    9: "Sep",
    10: "Okt",
    11: "Nov",
    12: "Des",
}

CHANNEL_LABELS = {
    "offline": "Offline / Kasir",
    "online": "Online",
}

STATUS_LABELS = {
    "pending": "Menunggu",
    "paid": "Lunas",
    "completed": "Selesai",
    "cancelled": "Dibatalkan",
}

router = APIRouter(prefix="/api/v1/orders", tags=["Orders"])
analytics_router = APIRouter(prefix="/api/v1/analytics", tags=["Analytics"])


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


def _as_utc(dt: datetime) -> datetime:
    if dt.tzinfo is None:
        return dt.replace(tzinfo=timezone.utc)
    return dt.astimezone(timezone.utc)


def _parse_date_bound(raw: str | None, *, end_of_day: bool = False) -> datetime | None:
    if not raw or not raw.strip():
        return None
    text = raw.strip()
    try:
        if len(text) == 10:
            parsed_date = date.fromisoformat(text)
            bound_time = time(23, 59, 59, 999999) if end_of_day else time(0, 0, 0)
            return datetime.combine(parsed_date, bound_time, tzinfo=WIB).astimezone(timezone.utc)
        parsed_dt = datetime.fromisoformat(text.replace("Z", "+00:00"))
        if parsed_dt.tzinfo is None:
            parsed_dt = parsed_dt.replace(tzinfo=WIB)
        return parsed_dt.astimezone(timezone.utc)
    except ValueError as exc:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"Format tanggal tidak valid: '{raw}'. Gunakan format YYYY-MM-DD.",
        ) from exc


def _apply_order_filters(
    query,
    *,
    store_id: int,
    channel: str | None,
    order_status: str | None,
    from_date: str | None,
    to_date: str | None,
):
    q = query.filter(Order.store_id == store_id)
    if channel and channel.strip() and channel.strip().lower() != "all":
        ch = channel.strip().lower()
        if ch not in ("offline", "online"):
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Parameter channel harus 'offline' atau 'online'.",
            )
        q = q.filter(Order.channel == ch)

    if order_status and order_status.strip() and order_status.strip().lower() != "all":
        st = order_status.strip().lower()
        if st not in ("pending", "paid", "completed", "cancelled"):
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Parameter status harus pending, paid, completed, atau cancelled.",
            )
        q = q.filter(Order.status == st)

    start_utc = _parse_date_bound(from_date, end_of_day=False)
    if start_utc is not None:
        q = q.filter(Order.created_at >= start_utc)

    end_utc = _parse_date_bound(to_date, end_of_day=True)
    if end_utc is not None:
        q = q.filter(Order.created_at <= end_utc)

    return q


def _generate_order_number(store_id: int) -> str:
    now_wib = utc_now().astimezone(WIB)
    return f"ORD-{now_wib.strftime('%Y%m%d')}-{store_id}-{uuid.uuid4().hex[:6].upper()}"


def _format_wib_label(day: date) -> str:
    return f"{day.day} {ID_MONTH_SHORT.get(day.month, str(day.month))}"


def compute_sales_analytics(db: Session, store_id: int, days: int) -> SalesAnalyticsResponse:
    now_utc = utc_now()
    today_wib = now_utc.astimezone(WIB).date()

    current_start_date = today_wib - timedelta(days=days - 1)
    previous_start_date = current_start_date - timedelta(days=days)

    current_start_utc = datetime.combine(current_start_date, time.min, tzinfo=WIB).astimezone(timezone.utc)
    previous_start_utc = datetime.combine(previous_start_date, time.min, tzinfo=WIB).astimezone(timezone.utc)

    any_non_cancelled = (
        db.query(func.count(Order.id))
        .filter(Order.store_id == store_id, Order.status != "cancelled")
        .scalar()
        or 0
    )

    recent_orders = (
        db.query(Order)
        .options(joinedload(Order.items))
        .filter(
            Order.store_id == store_id,
            Order.status != "cancelled",
            Order.created_at >= previous_start_utc,
        )
        .all()
    )

    # Initialize daily trend buckets for the current period
    trend_map: dict[date, dict[str, int]] = {}
    for offset in range(days):
        d = current_start_date + timedelta(days=offset)
        trend_map[d] = {"gross_revenue": 0, "orders_count": 0}

    gross_revenue = 0
    orders_count = 0
    previous_gross_revenue = 0
    online_revenue = 0
    online_orders = 0
    offline_revenue = 0
    offline_orders = 0
    product_stats: dict[tuple[int | None, str], dict[str, Any]] = {}

    for order in recent_orders:
        order_dt_utc = _as_utc(order.created_at)
        order_date_wib = order_dt_utc.astimezone(WIB).date()

        if order_dt_utc >= current_start_utc:
            gross_revenue += int(order.gross_total or 0)
            orders_count += 1
            if order.channel == "online":
                online_revenue += int(order.gross_total or 0)
                online_orders += 1
            else:
                offline_revenue += int(order.gross_total or 0)
                offline_orders += 1

            if order_date_wib in trend_map:
                trend_map[order_date_wib]["gross_revenue"] += int(order.gross_total or 0)
                trend_map[order_date_wib]["orders_count"] += 1

            for item in order.items:
                key = (item.product_id, item.product_name_snapshot)
                if key not in product_stats:
                    product_stats[key] = {
                        "product_id": item.product_id,
                        "name": item.product_name_snapshot,
                        "quantity_sold": 0,
                        "gross_revenue": 0,
                    }
                product_stats[key]["quantity_sold"] += int(item.quantity or 0)
                product_stats[key]["gross_revenue"] += int(item.subtotal or 0)
        else:
            previous_gross_revenue += int(order.gross_total or 0)

    avg_order_value = round(gross_revenue / orders_count) if orders_count > 0 else 0
    if previous_gross_revenue > 0:
        revenue_change_pct: float | None = round(
            ((gross_revenue - previous_gross_revenue) / previous_gross_revenue) * 100.0,
            1,
        )
    else:
        revenue_change_pct = None

    trend = [
        SalesTrendPoint(
            date=d.isoformat(),
            label=_format_wib_label(d),
            gross_revenue=trend_map[d]["gross_revenue"],
            orders_count=trend_map[d]["orders_count"],
        )
        for d in sorted(trend_map.keys())
    ]

    sorted_products = sorted(
        product_stats.values(),
        key=lambda p: (p["gross_revenue"], p["quantity_sold"]),
        reverse=True,
    )[:5]
    top_products = [TopProductStat(**entry) for entry in sorted_products]

    return SalesAnalyticsResponse(
        has_transactions=any_non_cancelled > 0,
        period_days=days,
        gross_revenue=gross_revenue,
        orders_count=orders_count,
        avg_order_value=avg_order_value,
        previous_gross_revenue=previous_gross_revenue,
        revenue_change_pct=revenue_change_pct,
        channel_breakdown=ChannelBreakdown(
            online_revenue=online_revenue,
            online_orders=online_orders,
            offline_revenue=offline_revenue,
            offline_orders=offline_orders,
        ),
        trend=trend,
        top_products=top_products,
        updated_at=now_utc,
    )


@router.get("/export")
def export_orders_csv(
    channel: str | None = Query(default=None),
    status_filter: str | None = Query(default=None, alias="status"),
    from_date: str | None = Query(default=None),
    to_date: str | None = Query(default=None),
    user: User = Depends(require_merchant),
    db: Session = Depends(get_db),
):
    store = _get_merchant_store(user, db)
    q = _apply_order_filters(
        db.query(Order).options(joinedload(Order.items)),
        store_id=store.id,
        channel=channel,
        order_status=status_filter,
        from_date=from_date,
        to_date=to_date,
    )
    orders = q.order_by(Order.created_at.desc(), Order.id.desc()).limit(2000).all()

    buf = io.StringIO()
    writer = csv.writer(buf)
    writer.writerow(
        [
            "Nomor Pesanan",
            "Tanggal (WIB)",
            "Kanal",
            "Status",
            "Pelanggan",
            "Jumlah Item",
            "Rincian Produk",
            "Omzet Kotor (Rp)",
            "Catatan",
        ]
    )
    for order in orders:
        created_wib = _as_utc(order.created_at).astimezone(WIB).strftime("%Y-%m-%d %H:%M")
        total_qty = sum(item.quantity for item in order.items)
        item_parts = []
        for item in order.items:
            variant_txt = f" ({item.variant_name_snapshot})" if item.variant_name_snapshot else ""
            item_parts.append(f"{item.product_name_snapshot}{variant_txt} x{item.quantity} @Rp{item.unit_price_snapshot}")
        writer.writerow(
            [
                order.order_number,
                created_wib,
                CHANNEL_LABELS.get(order.channel, order.channel),
                STATUS_LABELS.get(order.status, order.status),
                order.customer_name or "-",
                total_qty,
                "; ".join(item_parts),
                order.gross_total,
                order.note or "",
            ]
        )

    csv_bytes = buf.getvalue().encode("utf-8")
    return Response(
        content=csv_bytes,
        media_type="text/csv; charset=utf-8",
        headers={
            "Content-Disposition": 'attachment; filename="transaksi-pranatara.csv"',
        },
    )


@router.get("", response_model=list[OrderResponse])
def list_orders(
    channel: str | None = Query(default=None),
    status_filter: str | None = Query(default=None, alias="status"),
    from_date: str | None = Query(default=None),
    to_date: str | None = Query(default=None),
    limit: int = Query(default=50, ge=1, le=200),
    user: User = Depends(require_merchant),
    db: Session = Depends(get_db),
):
    store = _get_merchant_store(user, db)
    q = _apply_order_filters(
        db.query(Order).options(joinedload(Order.items)),
        store_id=store.id,
        channel=channel,
        order_status=status_filter,
        from_date=from_date,
        to_date=to_date,
    )
    return q.order_by(Order.created_at.desc(), Order.id.desc()).limit(limit).all()


@router.post("", response_model=OrderResponse, status_code=status.HTTP_201_CREATED)
def create_order(
    payload: OrderCreate,
    user: User = Depends(require_merchant),
    db: Session = Depends(get_db),
):
    store = _get_merchant_store(user, db)
    order_number = _generate_order_number(store.id)
    reason_type = "offline_sale" if payload.channel == "offline" else "online_sale"

    # Cache loaded products/variants so multiple line items for the same SKU deduct accurately
    products_cache: dict[int, Product] = {}
    variants_cache: dict[int, ProductVariant] = {}

    prepared_items: list[dict[str, Any]] = []
    gross_total = 0

    for req_item in payload.items:
        product = products_cache.get(req_item.product_id)
        if product is None:
            product = (
                db.query(Product)
                .filter(Product.id == req_item.product_id, Product.store_id == store.id)
                .with_for_update()
                .first()
            )
            if not product:
                raise HTTPException(
                    status_code=status.HTTP_404_NOT_FOUND,
                    detail=f"Produk dengan ID {req_item.product_id} tidak ditemukan di toko Anda.",
                )
            products_cache[product.id] = product

        variant: ProductVariant | None = None
        if req_item.variant_id is not None:
            variant = variants_cache.get(req_item.variant_id)
            if variant is None:
                variant = (
                    db.query(ProductVariant)
                    .filter(
                        ProductVariant.id == req_item.variant_id,
                        ProductVariant.product_id == product.id,
                        ProductVariant.store_id == store.id,
                    )
                    .with_for_update()
                    .first()
                )
                if not variant:
                    raise HTTPException(
                        status_code=status.HTTP_404_NOT_FOUND,
                        detail=f"Varian dengan ID {req_item.variant_id} tidak ditemukan untuk produk '{product.name}'.",
                    )
                variants_cache[variant.id] = variant

            if variant.stock < req_item.quantity:
                raise HTTPException(
                    status_code=status.HTTP_400_BAD_REQUEST,
                    detail=(
                        f"Stok varian '{variant.name}' pada produk '{product.name}' tidak mencukupi. "
                        f"Tersedia {variant.stock}, diminta {req_item.quantity}."
                    ),
                )
        else:
            if product.stock < req_item.quantity:
                raise HTTPException(
                    status_code=status.HTTP_400_BAD_REQUEST,
                    detail=(
                        f"Stok produk '{product.name}' tidak mencukupi. "
                        f"Tersedia {product.stock}, diminta {req_item.quantity}."
                    ),
                )

        base_price = product.promo_price if product.promo_price is not None else product.price
        unit_price = max(0, base_price + (variant.price_delta if variant else 0))
        subtotal = unit_price * req_item.quantity
        gross_total += subtotal

        # Apply stock deduction immediately in transaction (rolled back if any later item fails)
        if variant is not None:
            before = variant.stock
            variant.stock = before - req_item.quantity
            after = variant.stock
            movement_note = f"Pesanan {order_number} (Varian: {variant.name})"
        else:
            before = product.stock
            product.stock = before - req_item.quantity
            after = product.stock
            movement_note = f"Pesanan {order_number}"

        product.sales_count = int(product.sales_count or 0) + req_item.quantity

        prepared_items.append(
            {
                "product": product,
                "variant": variant,
                "unit_price": unit_price,
                "quantity": req_item.quantity,
                "subtotal": subtotal,
                "stock_before": before,
                "stock_after": after,
                "movement_note": movement_note,
            }
        )

    order = Order(
        store_id=store.id,
        order_number=order_number,
        channel=payload.channel,
        status=payload.status,
        customer_name=payload.customer_name,
        customer_phone=payload.customer_phone,
        note=payload.note,
        gross_total=gross_total,
        created_by_user_id=user.id,
    )
    db.add(order)
    db.flush()

    for entry in prepared_items:
        product = entry["product"]
        variant = entry["variant"]
        db.add(
            OrderItem(
                order_id=order.id,
                product_id=product.id,
                variant_id=variant.id if variant else None,
                product_name_snapshot=product.name,
                variant_name_snapshot=variant.name if variant else None,
                unit_price_snapshot=entry["unit_price"],
                quantity=entry["quantity"],
                subtotal=entry["subtotal"],
            )
        )
        db.add(
            StockMovement(
                store_id=store.id,
                product_id=product.id,
                actor_user_id=user.id,
                delta=-entry["quantity"],
                stock_before=entry["stock_before"],
                stock_after=entry["stock_after"],
                reason_type=reason_type,
                note=entry["movement_note"],
            )
        )

    channel_label = CHANNEL_LABELS.get(payload.channel, payload.channel)
    _record_audit(
        db,
        store_id=store.id,
        actor_user_id=user.id,
        event_type="order_created",
        entity_type="order",
        entity_id=str(order.id),
        summary=f"Mencatat pesanan {order.order_number} ({channel_label}) senilai Rp{gross_total:,}",
        metadata={
            "order_id": order.id,
            "order_number": order.order_number,
            "channel": order.channel,
            "status": order.status,
            "gross_total": gross_total,
            "items_count": len(prepared_items),
        },
    )

    db.commit()
    trigger_push_notification_async(
        store_id=store.id,
        user_id=user.id,
        pref_key="new_order",
        title=f"Pesanan Baru {order.order_number}",
        body=f"Transaksi {channel_label} senilai Rp{gross_total:,} tercatat.".replace(",", "."),
        url="/dashboard/pesanan",
        tag=f"new-order-{order.id}",
    )
    if order.customer_phone:
        send_customer_order_receipt_async(order.id, event_label="Nota Pembelian")
    if any(entry["stock_after"] <= int(entry["product"].min_stock or 0) for entry in prepared_items):
        trigger_stock_alert_check_async(store.id)
    created = (
        db.query(Order)
        .options(joinedload(Order.items))
        .filter(Order.id == order.id, Order.store_id == store.id)
        .first()
    )
    return created


@router.patch("/{order_id}/status", response_model=OrderResponse)
def update_order_status(
    order_id: int,
    payload: OrderStatusUpdate,
    user: User = Depends(require_merchant),
    db: Session = Depends(get_db),
):
    store = _get_merchant_store(user, db)
    order = (
        db.query(Order)
        .options(joinedload(Order.items))
        .filter(Order.id == order_id, Order.store_id == store.id)
        .first()
    )
    if not order:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Pesanan tidak ditemukan.",
        )

    old_status = order.status
    new_status = payload.status
    if old_status == new_status:
        return order

    if old_status == "cancelled" and new_status != "cancelled":
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Pesanan yang sudah dibatalkan tidak dapat diaktifkan kembali. Buat pesanan baru jika diperlukan.",
        )

    restored_items = 0
    if new_status == "cancelled" and old_status != "cancelled":
        for item in order.items:
            product: Product | None = None
            if item.product_id is not None:
                product = (
                    db.query(Product)
                    .filter(Product.id == item.product_id, Product.store_id == store.id)
                    .with_for_update()
                    .first()
                )
            if item.variant_id is not None:
                variant = (
                    db.query(ProductVariant)
                    .filter(ProductVariant.id == item.variant_id, ProductVariant.store_id == store.id)
                    .with_for_update()
                    .first()
                )
                if variant:
                    before = variant.stock
                    variant.stock = before + item.quantity
                    after = variant.stock
                    restored_items += 1
                    if product:
                        db.add(
                            StockMovement(
                                store_id=store.id,
                                product_id=product.id,
                                actor_user_id=user.id,
                                delta=item.quantity,
                                stock_before=before,
                                stock_after=after,
                                reason_type="correction",
                                note=f"Pembatalan pesanan {order.order_number} (Varian: {variant.name})",
                            )
                        )
            elif product is not None:
                before = product.stock
                product.stock = before + item.quantity
                after = product.stock
                restored_items += 1
                db.add(
                    StockMovement(
                        store_id=store.id,
                        product_id=product.id,
                        actor_user_id=user.id,
                        delta=item.quantity,
                        stock_before=before,
                        stock_after=after,
                        reason_type="correction",
                        note=f"Pembatalan pesanan {order.order_number}",
                    )
                )

            if product is not None:
                product.sales_count = max(0, int(product.sales_count or 0) - item.quantity)

    order.status = new_status
    if new_status in ("paid", "completed") and order.paid_at is None:
        order.paid_at = utc_now()
    order.updated_at = utc_now()

    old_label = STATUS_LABELS.get(old_status, old_status)
    new_label = STATUS_LABELS.get(new_status, new_status)
    _record_audit(
        db,
        store_id=store.id,
        actor_user_id=user.id,
        event_type="order_status_updated",
        entity_type="order",
        entity_id=str(order.id),
        summary=f"Status pesanan {order.order_number} diubah: {old_label} -> {new_label}",
        metadata={
            "order_id": order.id,
            "order_number": order.order_number,
            "old_status": old_status,
            "new_status": new_status,
            "restored_items": restored_items,
        },
    )
    db.commit()
    db.refresh(order)
    return order


@analytics_router.get("/sales", response_model=SalesAnalyticsResponse)
def get_sales_analytics(
    days: int = Query(default=7),
    user: User = Depends(require_merchant),
    db: Session = Depends(get_db),
):
    if days not in (7, 14, 30):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Parameter days hanya mendukung nilai 7, 14, atau 30.",
        )
    store = _get_merchant_store(user, db)
    return compute_sales_analytics(db, store.id, days)
