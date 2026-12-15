from datetime import datetime, timedelta, timezone
import uuid
from typing import Any

from fastapi import APIRouter, Depends, HTTPException, Query, status
from langgraph.types import Command
from sqlalchemy.orm import Session

from app.agent.graph import execute_approved_action, pranatara_agent
from app.agent.tools import (
    compute_proposal_hash,
    sync_promo_schedule_for_approval,
    write_audit_event,
)
from app.core.database import get_db
from app.core.security import require_merchant
from app.models.models import AgentApproval, PromoSchedule, Store, User, utc_now
from app.schemas.agent import (
    AgentEvalSuiteResponse,
    AgentObservabilityResponse,
    AgentRunRequest,
    AgentRunResponse,
    AgentRunStatusResponse,
    ApprovalDecisionRequest,
    ApprovalDetailResponse,
    ApprovalResponse,
)
from app.services.agent_guardrails import validate_user_input
from app.services.agent_memory import record_decision_memory
from app.services.agent_telemetry import (
    get_agent_observability_summary,
    record_agent_trace,
    run_agent_eval_suite,
)
from app.services.ai_provider import consume_platform_ai_quota_if_needed
from app.services.web_push import trigger_push_notification_async

router = APIRouter(prefix="/api/v1/agent", tags=["Agentic AI"])

PROPOSAL_TTL_HOURS = 24
MAX_REVISIONS_PER_CHAIN = 3


def _get_merchant_store(user: User, db: Session) -> Store:
    store = db.query(Store).filter(Store.user_id == user.id).first()
    if not store:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Toko belum dibuat. Silakan selesaikan onboarding terlebih dahulu.",
        )
    return store


def _is_expired(expires_at: datetime | None) -> bool:
    if expires_at is None:
        return False
    now = utc_now()
    if expires_at.tzinfo is None:
        expires_at = expires_at.replace(tzinfo=timezone.utc)
    return now > expires_at


def _extract_payload_field(approval_payload: dict[str, Any] | None, key: str) -> Any:
    if not isinstance(approval_payload, dict):
        return None
    nested = approval_payload.get("payload")
    if isinstance(nested, dict) and key in nested and nested[key] is not None:
        return nested[key]
    return approval_payload.get(key)


def _find_linked_promo_schedule(
    db: Session,
    store_id: int,
    approval: AgentApproval,
) -> PromoSchedule | None:
    raw_schedule_id = _extract_payload_field(approval.payload, "promo_schedule_id")
    if raw_schedule_id is not None:
        try:
            schedule_id = int(raw_schedule_id)
            promo = (
                db.query(PromoSchedule)
                .filter(PromoSchedule.id == schedule_id, PromoSchedule.store_id == store_id)
                .first()
            )
            if promo:
                return promo
        except (TypeError, ValueError):
            pass

    return (
        db.query(PromoSchedule)
        .filter(PromoSchedule.approval_id == approval.id, PromoSchedule.store_id == store_id)
        .first()
    )


def _expire_stale_pending_approvals(db: Session, store_id: int) -> None:
    now = utc_now()
    stale = (
        db.query(AgentApproval)
        .filter(
            AgentApproval.store_id == store_id,
            AgentApproval.status == "pending",
            AgentApproval.expires_at.isnot(None),
            AgentApproval.expires_at < now,
        )
        .all()
    )
    if stale:
        for item in stale:
            item.status = "expired"
            linked_promo = _find_linked_promo_schedule(db, store_id, item)
            if linked_promo and linked_promo.status == "pending_approval":
                linked_promo.status = "draft"
                linked_promo.updated_at = now
        db.commit()


def _derive_process_status(approval: AgentApproval) -> str:
    if approval.status == "pending":
        return "waiting_approval"
    if approval.status == "rejected" or approval.status == "expired":
        return "cancelled"
    if approval.status == "approved":
        if approval.execution_status == "executing":
            return "executing"
        if approval.execution_status == "executed":
            return "succeeded"
        if approval.execution_status == "failed":
            return "failed"
    return "waiting_approval"


def _build_revision_chain(
    db: Session,
    store_id: int,
    approval: AgentApproval,
) -> tuple[AgentApproval | None, list[AgentApproval], list[AgentApproval], list[AgentApproval]]:
    """Collect parent, ancestors, descendants (children), and full ordered chain within store_id."""
    ancestors: list[AgentApproval] = []
    visited: set[int] = {approval.id}
    direct_parent: AgentApproval | None = None

    curr_parent_id = approval.parent_approval_id
    while curr_parent_id is not None and curr_parent_id not in visited:
        parent = (
            db.query(AgentApproval)
            .filter(AgentApproval.id == curr_parent_id, AgentApproval.store_id == store_id)
            .first()
        )
        if not parent:
            break
        if direct_parent is None:
            direct_parent = parent
        visited.add(parent.id)
        ancestors.append(parent)
        curr_parent_id = parent.parent_approval_id

    ancestors.reverse()

    # Collect descendants breadth-first
    children: list[AgentApproval] = []
    queue = [approval.id]
    while queue:
        batch_ids = queue
        queue = []
        found = (
            db.query(AgentApproval)
            .filter(
                AgentApproval.store_id == store_id,
                AgentApproval.parent_approval_id.in_(batch_ids),
            )
            .order_by(AgentApproval.proposal_version.asc(), AgentApproval.id.asc())
            .all()
        )
        for child in found:
            if child.id not in visited:
                visited.add(child.id)
                children.append(child)
                queue.append(child.id)

    full_chain = [*ancestors, approval, *children]
    return direct_parent, ancestors, children, full_chain


def _create_agent_run(
    payload: AgentRunRequest,
    user: User,
    db: Session,
) -> AgentRunResponse:
    store = _get_merchant_store(user, db)
    clean_goal = validate_user_input(payload.goal, context="agent_goal", max_length=500)
    consume_platform_ai_quota_if_needed(
        store_id=store.id,
        user_id=store.user_id,
        db=db,
        consume=True,
    )
    thread_id = f"store-{store.id}-{uuid.uuid4().hex[:10]}"
    config = {"configurable": {"thread_id": thread_id}}

    scheduled_at_str = (
        payload.scheduled_at.isoformat()
        if isinstance(payload.scheduled_at, datetime)
        else (str(payload.scheduled_at).strip() if payload.scheduled_at else None)
    )

    try:
        result = pranatara_agent.invoke(
            {
                "store_id": store.id,
                "goal": clean_goal,
                "action_hint": payload.action_hint,
                "channel": payload.channel,
                "scheduled_at": scheduled_at_str,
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
        record_agent_trace(
            db,
            store_id=store.id,
            run_id=thread_id,
            workflow="agent_planner",
            guardrail_status="fallback",
            success=False,
            error_summary=str(exc),
        )
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail=f"Agen gagal menyiapkan usulan. Tidak ada tindakan yang dieksekusi. ({type(exc).__name__})",
        ) from exc

    raw_plans = result.get("plans") or ([result.get("plan")] if isinstance(result.get("plan"), dict) and result["plan"].get("action_type") else [])
    plans = [p for p in raw_plans if isinstance(p, dict) and p.get("action_type")][:3]
    if not plans:
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail="Agen tidak menghasilkan proposal yang valid. Tidak ada tindakan yang dieksekusi.",
        )

    expires_at = utc_now() + timedelta(hours=PROPOSAL_TTL_HOURS)
    created_approvals: list[AgentApproval] = []
    for idx, p in enumerate(plans):
        p_hash = compute_proposal_hash(p)
        p_thread_id = thread_id if idx == 0 else f"{thread_id}-{idx + 1}"
        appr = AgentApproval(
            store_id=store.id,
            thread_id=p_thread_id,
            parent_approval_id=None,
            proposal_version=1,
            proposal_hash=p_hash,
            action_type=p.get("action_type", "unknown"),
            payload=p,
            status="pending",
            execution_status="not_started",
            execution_result=None,
            expires_at=expires_at,
        )
        db.add(appr)
        db.flush()
        if appr.action_type == "promo_post":
            sync_promo_schedule_for_approval(db, store_id=store.id, approval=appr)
        created_approvals.append(appr)

    primary = created_approvals[0]
    for idx, appr in enumerate(created_approvals):
        p = plans[idx]
        write_audit_event(
            db,
            store_id=store.id,
            actor_user_id=user.id,
            event_type="agent_run_created",
            entity_type="agent_approval",
            entity_id=str(appr.id),
            summary=f"Agen membuat usulan {appr.action_type} v{appr.proposal_version}: {p.get('summary', '')[:160]}",
            metadata={
                "run_id": thread_id,
                "approval_id": appr.id,
                "action_type": appr.action_type,
                "proposal_version": appr.proposal_version,
                "proposal_hash": appr.proposal_hash,
                "proposals_count": len(created_approvals),
            },
        )

    record_agent_trace(
        db,
        store_id=store.id,
        run_id=thread_id,
        workflow="agent_planner",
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
    db.commit()
    for appr in created_approvals:
        db.refresh(appr)

    trigger_push_notification_async(
        store_id=store.id,
        user_id=user.id,
        pref_key="new_approval",
        title="Usulan Agen AI Siap Ditinjau",
        body=str(plans[0].get("summary") or "Ada usulan baru dari Agen AI menunggu keputusan Anda.")[:160],
        url="/dashboard/agen",
        tag=f"approval-{primary.id}",
    )

    return AgentRunResponse(
        run_id=thread_id,
        approval_id=primary.id,
        approval_ids=[a.id for a in created_approvals],
        proposals_count=len(created_approvals),
        thread_id=thread_id,
        status="pending_approval",
        process_status="waiting_approval",
        proposal_version=primary.proposal_version,
        proposal_hash=primary.proposal_hash or compute_proposal_hash(plans[0]),
        expires_at=expires_at,
        proposal=plans[0],
        proposals=plans,
        tool_calls_used=int(result.get("tool_calls_used") or 0),
        guardrail_status=str(result.get("guardrail_status") or "passed"),
        critic_status=str(result.get("critic_status") or "passed"),
    )


@router.post("/run", response_model=AgentRunResponse)
def run_agent(
    payload: AgentRunRequest,
    user: User = Depends(require_merchant),
    db: Session = Depends(get_db),
):
    return _create_agent_run(payload, user, db)


@router.post("/runs", response_model=AgentRunResponse)
def create_agent_run(
    payload: AgentRunRequest,
    user: User = Depends(require_merchant),
    db: Session = Depends(get_db),
):
    return _create_agent_run(payload, user, db)


@router.get("/runs/{run_id}", response_model=AgentRunStatusResponse)
def get_agent_run(
    run_id: str,
    user: User = Depends(require_merchant),
    db: Session = Depends(get_db),
):
    store = _get_merchant_store(user, db)
    approval = (
        db.query(AgentApproval)
        .filter(AgentApproval.store_id == store.id, AgentApproval.thread_id == run_id)
        .order_by(AgentApproval.proposal_version.desc(), AgentApproval.id.desc())
        .first()
    )
    if not approval:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Riwayat proses agen tidak ditemukan.",
        )
    if approval.status == "pending" and _is_expired(approval.expires_at):
        approval.status = "expired"
        db.commit()
        db.refresh(approval)

    return AgentRunStatusResponse(
        run_id=run_id,
        thread_id=approval.thread_id,
        approval_id=approval.id,
        status=approval.status,
        process_status=_derive_process_status(approval),
        action_type=approval.action_type,
        proposal_version=approval.proposal_version,
        proposal_hash=approval.proposal_hash,
        execution_status=approval.execution_status,
        execution_result=approval.execution_result,
        expires_at=approval.expires_at,
        proposal=approval.payload or {},
        created_at=approval.created_at,
        updated_at=approval.updated_at,
    )


@router.get("/approvals", response_model=list[ApprovalResponse])
def list_approvals(
    status_filter: str | None = Query(default=None, alias="status"),
    action_type: str | None = Query(default=None),
    user: User = Depends(require_merchant),
    db: Session = Depends(get_db),
):
    store = _get_merchant_store(user, db)
    _expire_stale_pending_approvals(db, store.id)

    query = db.query(AgentApproval).filter(AgentApproval.store_id == store.id)

    if status_filter and status_filter != "all":
        query = query.filter(AgentApproval.status == status_filter)

    if action_type and action_type != "all":
        if action_type in {"stock_restock", "restock_po"}:
            query = query.filter(AgentApproval.action_type.in_(["restock_po", "stock_restock"]))
        else:
            query = query.filter(AgentApproval.action_type == action_type)

    return query.order_by(AgentApproval.created_at.desc(), AgentApproval.id.desc()).all()


@router.get("/approvals/{approval_id}", response_model=ApprovalDetailResponse)
def get_approval_detail(
    approval_id: int,
    user: User = Depends(require_merchant),
    db: Session = Depends(get_db),
):
    store = _get_merchant_store(user, db)
    approval = (
        db.query(AgentApproval)
        .filter(AgentApproval.id == approval_id, AgentApproval.store_id == store.id)
        .first()
    )
    if not approval:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Usulan persetujuan tidak ditemukan.",
        )

    if approval.status == "pending" and _is_expired(approval.expires_at):
        approval.status = "expired"
        db.commit()
        db.refresh(approval)

    parent, ancestors, children, full_chain = _build_revision_chain(db, store.id, approval)
    base_data = ApprovalResponse.model_validate(approval).model_dump()
    return ApprovalDetailResponse(
        **base_data,
        parent=ApprovalResponse.model_validate(parent) if parent else None,
        revisions=[ApprovalResponse.model_validate(item) for item in full_chain],
        ancestors=[ApprovalResponse.model_validate(item) for item in ancestors],
        children=[ApprovalResponse.model_validate(item) for item in children],
        revision_chain=[ApprovalResponse.model_validate(item) for item in full_chain],
    )


def _run_execution_and_record(
    db: Session,
    *,
    approval: AgentApproval,
    store: Store,
    user: User,
    previous_result: dict[str, Any] | None = None,
) -> dict[str, Any]:
    """Execute the approved proposal and separate decision status from execution status."""
    approval.execution_status = "executing"
    db.commit()

    try:
        exec_result = execute_approved_action(
            db,
            store_id=store.id,
            action_type=approval.action_type,
            plan=approval.payload or {},
            actor_user_id=user.id,
            approval_id=approval.id,
            previous_result=previous_result,
        )
    except Exception as exc:
        exec_result = {
            "ok": False,
            "error": f"Eksekusi gagal karena kesalahan sistem ({type(exc).__name__}).",
        }

    ok = bool(exec_result.get("ok"))
    approval.execution_status = "executed" if ok else "failed"
    approval.execution_result = exec_result

    if ok:
        if approval.action_type == "promo_post":
            sync_promo_schedule_for_approval(db, store_id=store.id, approval=approval)
        proof_parts = []
        if exec_result.get("public_url"):
            proof_parts.append(f"URL {exec_result['public_url']}")
        if exec_result.get("message_id"):
            proof_parts.append(f"Telegram message_id={exec_result['message_id']}")
        if exec_result.get("channel") in {"whatsapp_draft", "instagram_draft"}:
            proof_parts.append(f"kanal {exec_result.get('channel_label') or exec_result['channel']}")
        if exec_result.get("promo_schedule_id"):
            proof_parts.append(
                f"jadwal promo #{exec_result['promo_schedule_id']} ({exec_result.get('promo_schedule_status') or 'updated'})"
            )
        if exec_result.get("po_number"):
            proof_parts.append(f"PO {exec_result['po_number']}")
        if exec_result.get("insight_ref"):
            proof_parts.append(f"Insight {exec_result['insight_ref']}")
        proof_suffix = f" ({', '.join(proof_parts)})" if proof_parts else ""
        write_audit_event(
            db,
            store_id=store.id,
            actor_user_id=user.id,
            event_type="agent_execute_succeeded",
            entity_type="agent_approval",
            entity_id=str(approval.id),
            summary=f"Eksekusi {approval.action_type} v{approval.proposal_version} berhasil{proof_suffix}",
            metadata={
                "approval_id": approval.id,
                "action_type": approval.action_type,
                "proposal_version": approval.proposal_version,
                "proposal_hash": approval.proposal_hash,
                "idempotency_key": approval.idempotency_key,
            },
        )
    else:
        err_msg = str(exec_result.get("error") or "Provider gagal memproses permintaan.")[:180]
        write_audit_event(
            db,
            store_id=store.id,
            actor_user_id=user.id,
            event_type="agent_execute_failed",
            entity_type="agent_approval",
            entity_id=str(approval.id),
            summary=f"Eksekusi {approval.action_type} v{approval.proposal_version} gagal: {err_msg}",
            metadata={
                "approval_id": approval.id,
                "action_type": approval.action_type,
                "proposal_version": approval.proposal_version,
                "error": err_msg,
            },
        )

    db.commit()
    db.refresh(approval)
    if ok:
        if approval.action_type == "promo_post" and exec_result.get("channel") == "telegram":
            trigger_push_notification_async(
                store_id=store.id,
                user_id=user.id,
                pref_key="promo_sent",
                title="Promo Telegram Terkirim",
                body=str(exec_result.get("summary") or "Promosi toko berhasil dikirim ke channel Telegram.")[:160],
                url="/dashboard/promosi",
                tag=f"promo-sent-{approval.id}",
            )
    else:
        trigger_push_notification_async(
            store_id=store.id,
            user_id=user.id,
            pref_key="publish_failed",
            title="Eksekusi Agen Gagal",
            body=str(exec_result.get("error") or "Tindakan agen gagal dijalankan. Anda dapat mencoba ulang di halaman Agen AI.")[:160],
            url="/dashboard/agen",
            tag=f"exec-failed-{approval.id}",
        )
    return exec_result


@router.post("/approvals/{approval_id}/decide")
def decide_approval(
    approval_id: int,
    payload: ApprovalDecisionRequest,
    user: User = Depends(require_merchant),
    db: Session = Depends(get_db),
):
    store = _get_merchant_store(user, db)
    approval = (
        db.query(AgentApproval)
        .filter(AgentApproval.id == approval_id, AgentApproval.store_id == store.id)
        .first()
    )
    if not approval:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Usulan persetujuan tidak ditemukan.",
        )

    # 1. Idempotency check: if already processed with the same key, return recorded result without re-executing
    if payload.idempotency_key:
        existing_by_key = (
            db.query(AgentApproval)
            .filter(
                AgentApproval.store_id == store.id,
                AgentApproval.idempotency_key == payload.idempotency_key,
                AgentApproval.status != "pending",
            )
            .first()
        )
        if existing_by_key:
            if existing_by_key.status == "approved":
                return {
                    "approval_id": existing_by_key.id,
                    "status": existing_by_key.status,
                    "execution_status": existing_by_key.execution_status,
                    "execution_result": existing_by_key.execution_result,
                    "proposal_version": existing_by_key.proposal_version,
                    "proposal_hash": existing_by_key.proposal_hash,
                    "idempotency_key": existing_by_key.idempotency_key,
                    "replayed": True,
                }
            if existing_by_key.status == "rejected":
                child = (
                    db.query(AgentApproval)
                    .filter(
                        AgentApproval.store_id == store.id,
                        AgentApproval.parent_approval_id == existing_by_key.id,
                    )
                    .order_by(AgentApproval.id.desc())
                    .first()
                )
                return {
                    "previous_approval_id": existing_by_key.id,
                    "approval_id": child.id if child else existing_by_key.id,
                    "parent_approval_id": existing_by_key.id if child else existing_by_key.parent_approval_id,
                    "run_id": child.thread_id if child else existing_by_key.thread_id,
                    "thread_id": child.thread_id if child else existing_by_key.thread_id,
                    "status": "revised_pending_approval" if child else "rejected",
                    "proposal_version": child.proposal_version if child else existing_by_key.proposal_version,
                    "proposal_hash": child.proposal_hash if child else existing_by_key.proposal_hash,
                    "expires_at": child.expires_at if child else existing_by_key.expires_at,
                    "proposal": child.payload if child else existing_by_key.payload,
                    "replayed": True,
                }

    # 2. Expiry check
    if approval.status == "pending" and _is_expired(approval.expires_at):
        approval.status = "expired"
        linked_promo = _find_linked_promo_schedule(db, store.id, approval)
        if linked_promo and linked_promo.status == "pending_approval":
            linked_promo.status = "draft"
            linked_promo.updated_at = utc_now()
        write_audit_event(
            db,
            store_id=store.id,
            actor_user_id=user.id,
            event_type="agent_approval_expired",
            entity_type="agent_approval",
            entity_id=str(approval.id),
            summary=f"Usulan {approval.action_type} v{approval.proposal_version} kedaluwarsa sebelum diputuskan.",
            metadata={"approval_id": approval.id},
        )
        db.commit()
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Usulan ini sudah kedaluwarsa (melebihi 24 jam). Silakan jalankan analisis baru.",
        )

    # 3. Pending status check
    if approval.status == "expired":
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Usulan ini sudah kedaluwarsa. Silakan jalankan analisis baru.",
        )
    if approval.status != "pending":
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail=f"Usulan ini sudah diproses dengan status '{approval.status}'.",
        )

    # 4. Version and payload hash binding check
    stored_hash = approval.proposal_hash or compute_proposal_hash(approval.payload or {})
    if payload.proposal_version is not None and payload.proposal_version != approval.proposal_version:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail=(
                f"Konflik versi proposal: Anda mengirim v{payload.proposal_version}, "
                f"sedangkan versi aktif adalah v{approval.proposal_version}."
            ),
        )
    if payload.proposal_hash is not None and payload.proposal_hash != stored_hash:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Konflik isi proposal (hash tidak cocok). Muat ulang halaman sebelum menyetujui.",
        )

    # 5. Reject / Revise decision: do NOT execute; only loop LangGraph planner when revision is requested
    if payload.decision in ("reject", "revise"):
        wants_revision = payload.decision == "revise" or (
            payload.decision == "reject" and payload.request_revision
        )
        clean_reason = (payload.reason or "").strip()
        if wants_revision and not clean_reason:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Alasan revisi wajib diisi agar agen mengetahui penyesuaian yang diinginkan.",
            )
        if wants_revision and (approval.proposal_version or 1) >= MAX_REVISIONS_PER_CHAIN + 1:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Batas maksimal 3 kali revisi untuk usulan ini telah tercapai. Silakan tolak tanpa revisi dan buat perintah baru.",
            )
        if wants_revision:
            clean_reason = validate_user_input(clean_reason, context="agent_revision", max_length=500)
            consume_platform_ai_quota_if_needed(
                store_id=store.id,
                user_id=store.user_id,
                db=db,
                consume=True,
            )

        stored_reason = clean_reason or "Ditolak oleh pemilik usaha tanpa revisi."
        approval.status = "rejected"
        approval.rejection_reason = stored_reason
        approval.execution_status = "not_started"
        approval.proposal_hash = stored_hash
        if payload.idempotency_key:
            approval.idempotency_key = payload.idempotency_key

        linked_promo = _find_linked_promo_schedule(db, store.id, approval)
        if linked_promo is not None:
            source = _extract_payload_field(approval.payload, "source")
            if not wants_revision and source != "promo_calendar":
                linked_promo.status = "cancelled"
            else:
                linked_promo.status = "draft"
            linked_promo.updated_at = utc_now()

        if (
            not wants_revision
            and approval.action_type == "publish_store"
            and store.storefront_status == "ready_for_review"
        ):
            store.storefront_status = "published" if store.is_published else "draft"

        write_audit_event(
            db,
            store_id=store.id,
            actor_user_id=user.id,
            event_type="agent_approval_rejected",
            entity_type="agent_approval",
            entity_id=str(approval.id),
            summary=(
                f"Usulan {approval.action_type} v{approval.proposal_version} diminta revisi: {stored_reason[:160]}"
                if wants_revision
                else f"Usulan {approval.action_type} v{approval.proposal_version} ditolak tanpa revisi: {stored_reason[:160]}"
            ),
            metadata={
                "approval_id": approval.id,
                "proposal_version": approval.proposal_version,
                "reason": stored_reason,
                "request_revision": wants_revision,
                **({"promo_schedule_id": linked_promo.id} if linked_promo else {}),
            },
        )
        record_decision_memory(
            db,
            store_id=store.id,
            approval=approval,
            decision="revise" if wants_revision else "reject",
            reason=stored_reason,
        )
        db.commit()

        if not wants_revision:
            db.refresh(approval)
            return {
                "approval_id": approval.id,
                "run_id": approval.thread_id,
                "thread_id": approval.thread_id,
                "status": "rejected",
                "execution_status": "not_started",
                "rejection_reason": approval.rejection_reason,
                "proposal_version": approval.proposal_version,
                "proposal_hash": approval.proposal_hash,
                "replayed": False,
            }

        # Loop LangGraph planner to produce a linked revision
        next_version = (approval.proposal_version or 1) + 1
        config = {"configurable": {"thread_id": approval.thread_id}}
        revision_thread_id = approval.thread_id
        resumed: dict[str, Any] = {}

        try:
            state_snapshot = pranatara_agent.get_state(config)
            has_checkpoint = bool(state_snapshot and getattr(state_snapshot, "next", None))
        except Exception:
            has_checkpoint = False

        if has_checkpoint:
            resumed = pranatara_agent.invoke(
                Command(resume={"decision": "reject", "reason": clean_reason}),
                config=config,
            )
        else:
            # Resilient recovery if server restarted or approval came from storefront-* / promo-* direct submission
            revision_thread_id = f"{approval.thread_id}-v{next_version}"
            original_summary = (approval.payload or {}).get("summary") or f"Usulan {approval.action_type}"
            prev_channel = _extract_payload_field(approval.payload, "channel")
            prev_scheduled_at = _extract_payload_field(approval.payload, "scheduled_at")
            resumed = pranatara_agent.invoke(
                {
                    "store_id": store.id,
                    "goal": f"Revisi usulan {approval.action_type}: {original_summary}",
                    "action_hint": approval.action_type,
                    "channel": str(prev_channel) if prev_channel else None,
                    "scheduled_at": str(prev_scheduled_at) if prev_scheduled_at else None,
                    "context": {},
                    "plan": {},
                    "previous_plan": approval.payload or {},
                    "decision": "reject",
                    "rejection_reason": clean_reason,
                    "execution_result": None,
                },
                config={"configurable": {"thread_id": revision_thread_id}},
            )

        revised_plan = resumed.get("plan") or {}
        revised_hash = compute_proposal_hash(revised_plan)
        revised_expires_at = utc_now() + timedelta(hours=PROPOSAL_TTL_HOURS)

        new_approval = AgentApproval(
            store_id=store.id,
            thread_id=revision_thread_id,
            parent_approval_id=approval.id,
            proposal_version=next_version,
            proposal_hash=revised_hash,
            action_type=revised_plan.get("action_type", approval.action_type),
            payload=revised_plan,
            status="pending",
            execution_status="not_started",
            execution_result=None,
            expires_at=revised_expires_at,
        )
        db.add(new_approval)
        db.flush()

        if new_approval.action_type == "promo_post":
            sync_promo_schedule_for_approval(db, store_id=store.id, approval=new_approval)

        write_audit_event(
            db,
            store_id=store.id,
            actor_user_id=user.id,
            event_type="agent_revision_created",
            entity_type="agent_approval",
            entity_id=str(new_approval.id),
            summary=f"Agen membuat revisi v{new_approval.proposal_version} dari usulan #{approval.id}",
            metadata={
                "parent_approval_id": approval.id,
                "approval_id": new_approval.id,
                "proposal_version": new_approval.proposal_version,
                "proposal_hash": revised_hash,
            },
        )
        record_agent_trace(
            db,
            store_id=store.id,
            run_id=revision_thread_id,
            workflow="agent_planner",
            provider=resumed.get("provider"),
            model=resumed.get("model"),
            latency_ms=int(resumed.get("latency_ms") or 0),
            input_tokens_est=int(resumed.get("input_tokens_est") or 0),
            output_tokens_est=int(resumed.get("output_tokens_est") or 0),
            tool_calls_count=int(resumed.get("tool_calls_used") or 0),
            retry_count=int(resumed.get("retry_count") or 0),
            guardrail_status=str(resumed.get("guardrail_status") or "passed"),
            guardrail_notes=list(resumed.get("guardrail_notes") or []),
            critic_status=str(resumed.get("critic_status") or "passed"),
            success=True,
            auto_commit=False,
        )
        db.commit()
        db.refresh(new_approval)

        return {
            "previous_approval_id": approval.id,
            "approval_id": new_approval.id,
            "parent_approval_id": new_approval.parent_approval_id,
            "run_id": new_approval.thread_id,
            "thread_id": new_approval.thread_id,
            "status": "revised_pending_approval",
            "proposal_version": new_approval.proposal_version,
            "proposal_hash": new_approval.proposal_hash,
            "expires_at": new_approval.expires_at,
            "proposal": revised_plan,
            "replayed": False,
        }

    # 6. Approve decision: persist decision separately from execution, then execute locked payload
    approval.status = "approved"
    approval.proposal_hash = stored_hash
    if payload.idempotency_key:
        approval.idempotency_key = payload.idempotency_key

    write_audit_event(
        db,
        store_id=store.id,
        actor_user_id=user.id,
        event_type="agent_approval_approved",
        entity_type="agent_approval",
        entity_id=str(approval.id),
        summary=f"Pemilik usaha menyetujui usulan {approval.action_type} v{approval.proposal_version}",
        metadata={
            "approval_id": approval.id,
            "action_type": approval.action_type,
            "proposal_version": approval.proposal_version,
            "proposal_hash": stored_hash,
            "idempotency_key": approval.idempotency_key,
        },
    )
    record_decision_memory(
        db,
        store_id=store.id,
        approval=approval,
        decision="approve",
        reason=None,
    )
    db.commit()

    exec_result = _run_execution_and_record(
        db,
        approval=approval,
        store=store,
        user=user,
    )

    return {
        "approval_id": approval.id,
        "status": approval.status,
        "execution_status": approval.execution_status,
        "execution_result": exec_result,
        "proposal_version": approval.proposal_version,
        "proposal_hash": approval.proposal_hash,
        "idempotency_key": approval.idempotency_key,
        "replayed": False,
    }


@router.post("/approvals/{approval_id}/retry")
def retry_approval_execution(
    approval_id: int,
    user: User = Depends(require_merchant),
    db: Session = Depends(get_db),
):
    """Safely retry a failed execution without duplicating already-succeeded external actions."""
    store = _get_merchant_store(user, db)
    approval = (
        db.query(AgentApproval)
        .filter(AgentApproval.id == approval_id, AgentApproval.store_id == store.id)
        .first()
    )
    if not approval:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Usulan persetujuan tidak ditemukan.",
        )

    if approval.status != "approved":
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Hanya usulan yang sudah disetujui yang dapat dicoba ulang eksekusinya.",
        )
    if approval.execution_status == "executed":
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Usulan ini sudah berhasil dieksekusi dan tidak dapat digandakan.",
        )
    if approval.execution_status == "executing":
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Eksekusi usulan ini sedang berjalan.",
        )
    if approval.execution_status != "failed":
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail=f"Retry hanya tersedia untuk status gagal (status saat ini: '{approval.execution_status}').",
        )

    previous_result = approval.execution_result if isinstance(approval.execution_result, dict) else None
    exec_result = _run_execution_and_record(
        db,
        approval=approval,
        store=store,
        user=user,
        previous_result=previous_result,
    )

    return {
        "approval_id": approval.id,
        "status": approval.status,
        "execution_status": approval.execution_status,
        "execution_result": exec_result,
        "proposal_version": approval.proposal_version,
        "proposal_hash": approval.proposal_hash,
    }


@router.get("/observability", response_model=AgentObservabilityResponse)
def get_agent_observability(
    user: User = Depends(require_merchant),
    db: Session = Depends(get_db),
):
    """Return 30d agent performance metrics, guardrail interventions, and learned store memory."""
    store = _get_merchant_store(user, db)
    return get_agent_observability_summary(db, store.id)


@router.post("/evals/run", response_model=AgentEvalSuiteResponse)
def run_store_agent_evals(
    user: User = Depends(require_merchant),
    db: Session = Depends(get_db),
):
    """Execute golden agentic evaluation checks (guardrails, critic, RAG, schema) without mutating store."""
    store = _get_merchant_store(user, db)
    return run_agent_eval_suite(db, store.id)
