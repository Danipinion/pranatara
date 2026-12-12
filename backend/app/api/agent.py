import uuid

from fastapi import APIRouter, Depends, HTTPException, status
from langgraph.types import Command
from sqlalchemy.orm import Session

from app.agent.graph import pranatara_agent
from app.core.database import get_db
from app.core.security import require_merchant
from app.models.models import AgentApproval, Store, User
from app.schemas.agent import AgentRunRequest, ApprovalDecisionRequest, ApprovalResponse

router = APIRouter(prefix="/api/v1/agent", tags=["Agentic AI"])


def _get_merchant_store(user: User, db: Session) -> Store:
    store = db.query(Store).filter(Store.user_id == user.id).first()
    if not store:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Toko belum dibuat. Silakan selesaikan onboarding terlebih dahulu.",
        )
    return store


@router.post("/run")
def run_agent(
    payload: AgentRunRequest,
    user: User = Depends(require_merchant),
    db: Session = Depends(get_db),
):
    store = _get_merchant_store(user, db)
    thread_id = f"store-{store.id}-{uuid.uuid4().hex[:10]}"
    config = {"configurable": {"thread_id": thread_id}}

    result = pranatara_agent.invoke(
        {
            "store_id": store.id,
            "goal": payload.goal,
            "context": {},
            "plan": {},
            "decision": None,
            "rejection_reason": None,
            "execution_result": None,
        },
        config=config,
    )

    plan = result.get("plan", {})
    approval = AgentApproval(
        store_id=store.id,
        thread_id=thread_id,
        action_type=plan.get("action_type", "unknown"),
        payload=plan,
        status="pending",
    )
    db.add(approval)
    db.commit()
    db.refresh(approval)

    return {
        "approval_id": approval.id,
        "thread_id": thread_id,
        "status": "pending_approval",
        "proposal": plan,
    }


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
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Approval tidak ditemukan.")
    if approval.status != "pending":
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Approval ini sudah diproses.")
    if payload.decision == "reject" and not payload.reason:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Alasan penolakan wajib diisi agar agen dapat merevisi usulannya.",
        )

    config = {"configurable": {"thread_id": approval.thread_id}}
    resumed = pranatara_agent.invoke(
        Command(resume={"decision": payload.decision, "reason": payload.reason}),
        config=config,
    )

    if payload.decision == "approve":
        approval.status = "approved"
        db.commit()
        return {
            "approval_id": approval.id,
            "status": "approved",
            "execution_result": resumed.get("execution_result"),
        }

    # Rejected: LangGraph looped back to planner and paused again at approval_gate
    approval.status = "rejected"
    approval.rejection_reason = payload.reason
    revised_plan = resumed.get("plan", {})

    new_approval = AgentApproval(
        store_id=store.id,
        thread_id=approval.thread_id,
        action_type=revised_plan.get("action_type", "unknown"),
        payload=revised_plan,
        status="pending",
    )
    db.add(new_approval)
    db.commit()
    db.refresh(new_approval)

    return {
        "previous_approval_id": approval.id,
        "approval_id": new_approval.id,
        "status": "revised_pending_approval",
        "proposal": revised_plan,
    }


@router.get("/approvals", response_model=list[ApprovalResponse])
def list_approvals(
    user: User = Depends(require_merchant),
    db: Session = Depends(get_db),
):
    store = _get_merchant_store(user, db)
    return (
        db.query(AgentApproval)
        .filter(AgentApproval.store_id == store.id)
        .order_by(AgentApproval.created_at.desc())
        .all()
    )
