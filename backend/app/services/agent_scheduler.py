import asyncio
from datetime import datetime, timedelta, timezone
import json
import logging
import threading
from typing import Any
import uuid

from sqlalchemy.orm import Session

from app.agent.graph import _build_llm, pranatara_agent
from app.agent.tools import (
    compute_proposal_hash,
    sync_promo_schedule_for_approval,
    write_audit_event,
)
from app.core.database import SessionLocal
from app.models.models import (
    AgentApproval,
    Order,
    Product,
    PromoSchedule,
    Store,
    StoreAgentMemory,
    utc_now,
)
from app.services.agent_memory import _upsert_memory
from app.services.agent_telemetry import record_agent_trace
from app.services.ai_provider import is_store_ai_configured
from app.services.web_push import trigger_push_notification_async

logger = logging.getLogger(__name__)

WIB_TZ = timezone(timedelta(hours=7))
MORNING_PROMO_HOUR_WIB = 8
SWEEP_INTERVAL_SECONDS = 600  # 10 minutes 24/7 background sweep
STOCK_ALERT_COOLDOWN_HOURS = 6
PROPOSAL_TTL_HOURS = 24

_scheduler_task: asyncio.Task[None] | None = None
_stop_event: asyncio.Event | None = None
_locks_guard = threading.Lock()
_store_locks: dict[int, threading.Lock] = {}


def _get_store_lock(store_id: int) -> threading.Lock:
    with _locks_guard:
        lock = _store_locks.get(store_id)
        if lock is None:
            lock = threading.Lock()
            _store_locks[store_id] = lock
        return lock


def _wib_day_bounds_utc(now_utc: datetime) -> tuple[str, datetime, datetime]:
    now_wib = now_utc.astimezone(WIB_TZ)
    start_wib = now_wib.replace(hour=0, minute=0, second=0, microsecond=0)
    end_wib = start_wib + timedelta(days=1)
    return (
        now_wib.strftime("%Y-%m-%d"),
        start_wib.astimezone(timezone.utc),
        end_wib.astimezone(timezone.utc),
    )


def _get_memory_content(db: Session, store_id: int, memory_key: str) -> dict[str, Any] | None:
    row = (
        db.query(StoreAgentMemory)
        .filter(StoreAgentMemory.store_id == store_id, StoreAgentMemory.memory_key == memory_key)
        .first()
    )
    if row and isinstance(row.content, dict):
        return row.content
    return None


def _persist_automated_proposal(
    db: Session,
    *,
    store: Store,
    goal: str,
    action_hint: str,
    channel: str | None = None,
    workflow_name: str,
    trigger_source: str,
) -> AgentApproval | None:
    thread_id = f"auto-{store.id}-{uuid.uuid4().hex[:10]}"
    config = {"configurable": {"thread_id": thread_id}}

    try:
        result = pranatara_agent.invoke(
            {
                "store_id": store.id,
                "goal": goal,
                "action_hint": action_hint,
                "channel": channel,
                "scheduled_at": None,
                "context": {},
                "plan": {},
                "plans": [],
                "previous_plan": None,
                "decision": None,
                "rejection_reason": None,
                "execution_result": None,
            },
            config=config,
        )
    except Exception as exc:
        logger.warning("Automated agent run failed for store %s (%s): %s", store.id, workflow_name, exc)
        record_agent_trace(
            db,
            store_id=store.id,
            run_id=thread_id,
            workflow=workflow_name,
            guardrail_status="fallback",
            success=False,
            error_summary=str(exc),
            auto_commit=False,
        )
        return None

    raw_plans = result.get("plans") or (
        [result.get("plan")]
        if isinstance(result.get("plan"), dict) and result["plan"].get("action_type")
        else []
    )
    plans = [p for p in raw_plans if isinstance(p, dict) and p.get("action_type")]
    if not plans:
        return None

    plan = plans[0]
    if plan.get("action_type") == "promo_post":
        nested = plan.get("payload") if isinstance(plan.get("payload"), dict) else {}
        if not nested.get("product_id"):
            return None

    expires_at = utc_now() + timedelta(hours=PROPOSAL_TTL_HOURS)
    p_hash = compute_proposal_hash(plan)
    appr = AgentApproval(
        store_id=store.id,
        thread_id=thread_id,
        parent_approval_id=None,
        proposal_version=1,
        proposal_hash=p_hash,
        action_type=plan.get("action_type", action_hint),
        payload=plan,
        status="pending",
        execution_status="not_started",
        execution_result=None,
        expires_at=expires_at,
    )
    db.add(appr)
    db.flush()

    if appr.action_type == "promo_post":
        sync_promo_schedule_for_approval(db, store_id=store.id, approval=appr)

    write_audit_event(
        db,
        store_id=store.id,
        actor_user_id=store.user_id,
        event_type="agent_run_created",
        entity_type="agent_approval",
        entity_id=str(appr.id),
        summary=f"Agen otomatis membuat usulan {appr.action_type}: {str(plan.get('summary') or '')[:140]}",
        metadata={
            "run_id": thread_id,
            "approval_id": appr.id,
            "action_type": appr.action_type,
            "trigger": trigger_source,
            "automated": True,
        },
    )

    record_agent_trace(
        db,
        store_id=store.id,
        run_id=thread_id,
        workflow=workflow_name,
        provider=result.get("provider"),
        model=result.get("model"),
        latency_ms=int(result.get("latency_ms") or 0),
        input_tokens_est=int(result.get("input_tokens_est") or 0),
        output_tokens_est=int(result.get("output_tokens_est") or 0),
        tool_calls_count=int(result.get("tool_calls_used") or 0),
        retry_count=int(result.get("retry_count") or 0),
        guardrail_status=str(result.get("guardrail_status") or "passed"),
        guardrail_notes=list(result.get("guardrail_notes") or []),
        critic_status=str(result.get("critic_status") or "passed"),
        success=True,
        auto_commit=False,
    )
    return appr


def _llm_triage_needs_promo(
    store: Store,
    *,
    safe_products_count: int,
    slow_safe_names: list[str],
    orders_48h: int,
    orders_7d: int,
) -> tuple[bool, str]:
    """Optional fast LLM triage to confirm whether today genuinely needs a promo."""
    llm = _build_llm(store.id)
    if not llm:
        return True, "Ada produk berstok aman yang perlu dorongan penjualan."

    prompt = (
        "Tentukan secara ketat apakah toko UMKM ini PERLU membuat promosi diskon hari ini atau TIDAK PERLU.\n"
        "Jawab HANYA JSON valid: {\"needs_promo\": true|false, \"reason\": \"alasan singkat Bahasa Indonesia\"}.\n"
        f"Nama toko: {store.name} ({store.sector}).\n"
        f"Jumlah produk stok aman: {safe_products_count}.\n"
        f"Produk stok aman berpenjualan lambat/belum terjual: {', '.join(slow_safe_names[:5]) or 'tidak ada'}.\n"
        f"Pesanan 48 jam terakhir: {orders_48h}, 7 hari terakhir: {orders_7d}.\n"
        "Jika penjualan sudah ramai dan tidak ada produk lambat laku, jawab needs_promo=false."
    )
    try:
        resp = llm.invoke([("human", prompt)])
        raw = resp.content if isinstance(resp.content, str) else str(resp.content)
        start = raw.find("{")
        end = raw.rfind("}")
        if start != -1 and end > start:
            parsed = json.loads(raw[start : end + 1])
            if isinstance(parsed, dict) and isinstance(parsed.get("needs_promo"), bool):
                return bool(parsed["needs_promo"]), str(parsed.get("reason") or "")[:200]
    except Exception:
        pass
    return True, "Evaluasi produk lambat laku dengan stok aman."


def check_and_run_morning_promo_for_store(
    db: Session,
    store: Store,
    *,
    now_utc: datetime | None = None,
    use_llm_triage: bool = True,
) -> dict[str, Any]:
    """Run at most once per WIB day (>= 08:00 WIB) per store; skip if no promo is needed today."""
    now = now_utc or utc_now()
    if now.tzinfo is None:
        now = now.replace(tzinfo=timezone.utc)
    now_wib = now.astimezone(WIB_TZ)
    today_wib, day_start_utc, day_end_utc = _wib_day_bounds_utc(now)

    if now_wib.hour < MORNING_PROMO_HOUR_WIB:
        return {"status": "skipped", "reason": "before_morning_window"}

    if not is_store_ai_configured(store.id, db):
        return {"status": "skipped", "reason": "ai_not_configured"}

    prefs = store.notification_prefs if isinstance(store.notification_prefs, dict) else {}
    if prefs.get("new_approval") is False:
        return {"status": "skipped", "reason": "notifications_disabled"}

    prev_triage = _get_memory_content(db, store.id, "auto_daily_promo_triage")
    if prev_triage and prev_triage.get("date_wib") == today_wib:
        return {"status": "skipped", "reason": "already_checked_today"}

    def _mark_triage(decision: str, reason: str, approval_id: int | None = None) -> dict[str, Any]:
        _upsert_memory(
            db,
            store_id=store.id,
            memory_key="auto_daily_promo_triage",
            memory_type="scheduler_triage",
            content={
                "date_wib": today_wib,
                "decision": decision,
                "reason": reason,
                "approval_id": approval_id,
                "checked_at": now.isoformat(),
            },
            confidence=90,
        )
        db.commit()
        return {"status": decision, "reason": reason, "approval_id": approval_id}

    # 1. Existing promo already scheduled for today
    today_promo = (
        db.query(PromoSchedule)
        .filter(
            PromoSchedule.store_id == store.id,
            PromoSchedule.scheduled_at >= day_start_utc,
            PromoSchedule.scheduled_at < day_end_utc,
            PromoSchedule.status.in_(["draft", "pending_approval", "approved", "sent"]),
        )
        .first()
    )
    if today_promo:
        return _mark_triage("skipped", "promo_already_scheduled_today")

    # 2. Pending promo approval waiting review
    pending_promo = (
        db.query(AgentApproval)
        .filter(
            AgentApproval.store_id == store.id,
            AgentApproval.action_type == "promo_post",
            AgentApproval.status == "pending",
        )
        .first()
    )
    if pending_promo:
        return _mark_triage("skipped", "pending_promo_approval_exists")

    # 3. Recent promo ran within 48 hours -> avoid unnecessary promo fatigue
    recent_promo = (
        db.query(PromoSchedule)
        .filter(
            PromoSchedule.store_id == store.id,
            PromoSchedule.scheduled_at >= now - timedelta(hours=48),
            PromoSchedule.status.in_(["approved", "sent"]),
        )
        .first()
    )
    if recent_promo:
        return _mark_triage("skipped", "recent_promo_within_48h")

    # 4. Safe stock check
    active_products = (
        db.query(Product)
        .filter(Product.store_id == store.id, Product.is_active.is_(True))
        .all()
    )
    safe_products = [p for p in active_products if int(p.stock or 0) > int(p.min_stock or 0)]
    if not safe_products:
        return _mark_triage("skipped", "no_safe_stock_for_promo")

    # 5. Demand & slow-moving evaluation: skip if store has steady orders and no slow-moving safe items
    orders_48h = (
        db.query(Order)
        .filter(Order.store_id == store.id, Order.created_at >= now - timedelta(hours=48), Order.status != "cancelled")
        .count()
    )
    orders_7d = (
        db.query(Order)
        .filter(Order.store_id == store.id, Order.created_at >= now - timedelta(days=7), Order.status != "cancelled")
        .count()
    )
    slow_safe = [p for p in safe_products if int(p.sales_count or 0) <= 3]
    if not slow_safe and orders_48h >= 4:
        return _mark_triage("skipped", "sales_healthy_no_promo_needed")

    slow_names = [p.name for p in sorted(slow_safe, key=lambda x: int(x.sales_count or 0))]
    if use_llm_triage:
        needs_promo, llm_reason = _llm_triage_needs_promo(
            store,
            safe_products_count=len(safe_products),
            slow_safe_names=slow_names,
            orders_48h=orders_48h,
            orders_7d=orders_7d,
        )
        if not needs_promo:
            record_agent_trace(
                db,
                store_id=store.id,
                run_id=f"auto-triage-{store.id}-{today_wib}",
                workflow="auto_morning_promo",
                guardrail_status="skipped_no_need",
                guardrail_notes=[llm_reason or "Hari ini belum memerlukan promo baru."],
                success=True,
                auto_commit=False,
            )
            return _mark_triage("skipped", "ai_decided_no_promo_needed")

    goal = (
        "Pengecekan otomatis pagi hari: pilih satu produk berstok aman yang penjualannya masih lambat "
        "dan siapkan draf promo Telegram siap tinjau."
    )
    appr = _persist_automated_proposal(
        db,
        store=store,
        goal=goal,
        action_hint="promo_post",
        channel="telegram",
        workflow_name="auto_morning_promo",
        trigger_source="scheduler_morning_promo",
    )
    if not appr:
        return _mark_triage("skipped", "no_valid_promo_generated")

    trigger_push_notification_async(
        store_id=store.id,
        user_id=store.user_id,
        pref_key="new_approval",
        title="Usulan Promo Pagi Siap Ditinjau",
        body="Agen AI menyiapkan draf promo harian untuk produk berstok aman. Silakan tinjau sebelum tayang.",
        url="/dashboard/agen",
        tag=f"morning-promo-{appr.id}",
    )
    return _mark_triage("created", "morning_promo_proposed", approval_id=appr.id)


def _extract_covered_stock_product_ids(approval: AgentApproval) -> set[int]:
    payload = approval.payload if isinstance(approval.payload, dict) else {}
    nested = payload.get("payload") if isinstance(payload.get("payload"), dict) else {}
    items = nested.get("items") or payload.get("items") or []
    covered: set[int] = set()
    if isinstance(items, list):
        for it in items:
            if isinstance(it, dict) and it.get("product_id") is not None:
                try:
                    covered.add(int(it["product_id"]))
                except (TypeError, ValueError):
                    pass
    return covered


def check_and_run_stock_monitor_for_store(
    db: Session,
    store: Store,
    *,
    now_utc: datetime | None = None,
    trigger_source: str = "scheduler_24_7",
) -> dict[str, Any]:
    """Check 24/7 for products at/below min_stock and create 1 deduplicated restock proposal."""
    now = now_utc or utc_now()
    if now.tzinfo is None:
        now = now.replace(tzinfo=timezone.utc)

    if not is_store_ai_configured(store.id, db):
        return {"status": "skipped", "reason": "ai_not_configured"}

    prefs = store.notification_prefs if isinstance(store.notification_prefs, dict) else {}
    if prefs.get("critical_stock") is False:
        return {"status": "skipped", "reason": "stock_alerts_disabled"}

    low_products = (
        db.query(Product)
        .filter(
            Product.store_id == store.id,
            Product.is_active.is_(True),
            Product.stock <= Product.min_stock,
        )
        .order_by(Product.stock.asc(), Product.id.asc())
        .all()
    )

    if not low_products:
        prev_state = _get_memory_content(db, store.id, "auto_stock_alert_state")
        if prev_state and prev_state.get("product_levels"):
            _upsert_memory(
                db,
                store_id=store.id,
                memory_key="auto_stock_alert_state",
                memory_type="stock_monitor",
                content={"product_levels": {}, "updated_at": now.isoformat()},
                confidence=90,
            )
            db.commit()
        return {"status": "ok", "reason": "all_stock_safe"}

    current_levels = {
        str(p.id): ("critical" if int(p.stock or 0) <= 0 else "low")
        for p in low_products
    }
    current_ids = {p.id for p in low_products}

    # Skip if an existing pending restock approval already covers these products
    pending_restocks = (
        db.query(AgentApproval)
        .filter(
            AgentApproval.store_id == store.id,
            AgentApproval.action_type.in_(["restock_po", "po_draft"]),
            AgentApproval.status == "pending",
        )
        .all()
    )
    covered_ids: set[int] = set()
    for pr in pending_restocks:
        covered_ids.update(_extract_covered_stock_product_ids(pr))

    prev_state = _get_memory_content(db, store.id, "auto_stock_alert_state") or {}
    prev_levels = prev_state.get("product_levels") if isinstance(prev_state.get("product_levels"), dict) else {}
    worsened_to_critical = any(
        lvl == "critical" and prev_levels.get(pid_str) != "critical"
        for pid_str, lvl in current_levels.items()
    )

    if pending_restocks and current_ids.issubset(covered_ids) and not worsened_to_critical:
        return {"status": "skipped", "reason": "pending_restock_exists"}

    # Cooldown: avoid regenerating identical stock alerts within 6 hours unless worsened or new product fell low
    last_alert_raw = prev_state.get("last_alert_at")
    in_cooldown = False
    if isinstance(last_alert_raw, str):
        try:
            last_alert_dt = datetime.fromisoformat(last_alert_raw.replace("Z", "+00:00"))
            if last_alert_dt.tzinfo is None:
                last_alert_dt = last_alert_dt.replace(tzinfo=timezone.utc)
            in_cooldown = (now - last_alert_dt) < timedelta(hours=STOCK_ALERT_COOLDOWN_HOURS)
        except ValueError:
            in_cooldown = False

    new_or_worse = any(
        pid_str not in prev_levels or (lvl == "critical" and prev_levels.get(pid_str) != "critical")
        for pid_str, lvl in current_levels.items()
    )
    if in_cooldown and not new_or_worse:
        return {"status": "skipped", "reason": "cooldown_active"}

    low_names = ", ".join(p.name for p in low_products[:4])
    goal = (
        f"Pemantauan stok otomatis 24/7: ditemukan {len(low_products)} produk stok kritis/menipis "
        f"({low_names}). Analisis kebutuhan restok dan susun draf PO tanpa mengirim otomatis."
    )
    appr = _persist_automated_proposal(
        db,
        store=store,
        goal=goal,
        action_hint="restock_po",
        workflow_name="auto_stock_monitor",
        trigger_source=trigger_source,
    )
    if not appr:
        return {"status": "skipped", "reason": "agent_produced_no_plan"}

    _upsert_memory(
        db,
        store_id=store.id,
        memory_key="auto_stock_alert_state",
        memory_type="stock_monitor",
        content={
            "product_levels": current_levels,
            "last_alert_at": now.isoformat(),
            "last_approval_id": appr.id,
        },
        confidence=90,
    )
    db.commit()
    trigger_push_notification_async(
        store_id=store.id,
        user_id=store.user_id,
        pref_key="critical_stock",
        title=f"Peringatan Stok Kritis ({len(low_products)} Produk)",
        body=f"{low_names} perlu segera ditinjau untuk rencana restok.",
        url="/dashboard/agen",
        tag=f"stock-alert-{appr.id}",
    )
    return {"status": "created", "reason": "stock_alert_proposed", "approval_id": appr.id}


def run_scheduler_for_single_store(store_id: int, *, trigger_source: str = "stock_change") -> dict[str, Any]:
    """Thread-safe immediate stock alert check for a specific store after a sale or stock edit."""
    lock = _get_store_lock(store_id)
    if not lock.acquire(blocking=False):
        return {"status": "skipped", "reason": "store_check_in_progress"}
    db = SessionLocal()
    try:
        store = db.query(Store).filter(Store.id == store_id).first()
        if not store:
            return {"status": "skipped", "reason": "store_not_found"}
        return check_and_run_stock_monitor_for_store(db, store, trigger_source=trigger_source)
    except Exception as exc:
        logger.warning("Single-store stock monitor failed for store %s: %s", store_id, exc)
        return {"status": "error", "reason": str(exc)}
    finally:
        db.close()
        lock.release()


def trigger_stock_alert_check_async(store_id: int) -> None:
    """Dispatch non-blocking background stock alert check on daemon thread right after DB commit."""
    t = threading.Thread(
        target=run_scheduler_for_single_store,
        args=(store_id,),
        kwargs={"trigger_source": "realtime_stock_event"},
        daemon=True,
    )
    t.start()


def run_scheduler_sweep_once(*, now_utc: datetime | None = None) -> dict[str, int]:
    """Sweep all stores once: 24/7 stock monitoring + >=08:00 WIB daily promo triage."""
    summary = {"stores_checked": 0, "stock_created": 0, "promo_created": 0, "promo_skipped": 0}
    db = SessionLocal()
    try:
        stores = db.query(Store).all()
        store_ids = [s.id for s in stores]
    finally:
        db.close()

    for sid in store_ids:
        lock = _get_store_lock(sid)
        if not lock.acquire(blocking=False):
            continue
        sdb = SessionLocal()
        try:
            store = sdb.query(Store).filter(Store.id == sid).first()
            if not store:
                continue
            summary["stores_checked"] += 1

            stock_res = check_and_run_stock_monitor_for_store(sdb, store, now_utc=now_utc)
            if stock_res.get("status") == "created":
                summary["stock_created"] += 1

            promo_res = check_and_run_morning_promo_for_store(sdb, store, now_utc=now_utc)
            if promo_res.get("status") == "created":
                summary["promo_created"] += 1
            elif promo_res.get("status") == "skipped":
                summary["promo_skipped"] += 1
        except Exception as exc:
            logger.warning("Scheduler sweep error for store %s: %s", sid, exc)
        finally:
            sdb.close()
            lock.release()

    return summary


async def _scheduler_loop(stop_event: asyncio.Event) -> None:
    try:
        # Allow server startup/migrations to settle first
        await asyncio.wait_for(stop_event.wait(), timeout=15)
        return
    except asyncio.TimeoutError:
        pass

    while not stop_event.is_set():
        try:
            res = await asyncio.to_thread(run_scheduler_sweep_once)
            if res.get("stock_created") or res.get("promo_created"):
                logger.info("Pranatara agent scheduler sweep: %s", res)
        except Exception as exc:
            logger.warning("Background scheduler sweep exception: %s", exc)

        try:
            await asyncio.wait_for(stop_event.wait(), timeout=SWEEP_INTERVAL_SECONDS)
        except asyncio.TimeoutError:
            continue


def start_agent_scheduler() -> None:
    global _scheduler_task, _stop_event
    if _scheduler_task is not None and not _scheduler_task.done():
        return
    _stop_event = asyncio.Event()
    _scheduler_task = asyncio.create_task(_scheduler_loop(_stop_event))
    logger.info("Agent background scheduler started (24/7 stock monitor + morning promo triage)")


async def stop_agent_scheduler() -> None:
    global _scheduler_task, _stop_event
    if _stop_event is not None:
        _stop_event.set()
    if _scheduler_task is not None:
        try:
            await asyncio.wait_for(_scheduler_task, timeout=5)
        except Exception:
            _scheduler_task.cancel()
        _scheduler_task = None
    _stop_event = None
