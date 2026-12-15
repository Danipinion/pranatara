from datetime import datetime
from typing import Any, Literal

from pydantic import BaseModel, Field


class AgentRunRequest(BaseModel):
    goal: str = Field(..., min_length=3, max_length=500)
    action_hint: str | None = Field(default=None, max_length=50)
    channel: str | None = Field(default=None, max_length=40)
    scheduled_at: datetime | str | None = Field(default=None)


class AgentRunResponse(BaseModel):
    run_id: str
    approval_id: int
    approval_ids: list[int] = Field(default_factory=list)
    proposals_count: int = 1
    thread_id: str
    status: str
    process_status: str = "waiting_approval"
    proposal_version: int = 1
    proposal_hash: str
    expires_at: datetime
    proposal: dict[str, Any]
    proposals: list[dict[str, Any]] = Field(default_factory=list)
    tool_calls_used: int = 0
    guardrail_status: str = "passed"
    critic_status: str = "passed"


class AgentRunStatusResponse(BaseModel):
    run_id: str
    thread_id: str
    approval_id: int
    status: str
    process_status: str
    action_type: str
    proposal_version: int = 1
    proposal_hash: str | None = None
    execution_status: str = "not_started"
    execution_result: dict[str, Any] | None = None
    expires_at: datetime | None = None
    proposal: dict[str, Any]
    created_at: datetime
    updated_at: datetime


class ApprovalDecisionRequest(BaseModel):
    decision: Literal["approve", "reject", "revise"]
    request_revision: bool = True
    reason: str | None = Field(default=None, max_length=500)
    proposal_version: int | None = Field(default=None, ge=1)
    proposal_hash: str | None = Field(default=None, max_length=64)
    idempotency_key: str | None = Field(default=None, max_length=120)


class ApprovalResponse(BaseModel):
    id: int
    store_id: int
    thread_id: str
    parent_approval_id: int | None = None
    proposal_version: int = 1
    proposal_hash: str | None = None
    action_type: str
    payload: dict[str, Any]
    status: str
    execution_status: str = "not_started"
    execution_result: dict[str, Any] | None = None
    rejection_reason: str | None = None
    expires_at: datetime | None = None
    created_at: datetime
    updated_at: datetime

    model_config = {"from_attributes": True}


class AgentEvalCaseResult(BaseModel):
    id: str
    title: str
    passed: bool
    detail: str


class AgentEvalSuiteResponse(BaseModel):
    total_cases: int
    passed_cases: int
    score_pct: int
    ran_at: datetime
    results: list[AgentEvalCaseResult] = Field(default_factory=list)


class AgentTraceSummaryItem(BaseModel):
    id: int
    workflow: str
    latency_ms: int
    tokens_est: int
    tool_calls_count: int = 0
    retry_count: int = 0
    guardrail_status: str
    critic_status: str | None = None
    success: bool
    created_at: datetime


class AgentObservabilityResponse(BaseModel):
    window_days: int = 30
    total_runs_30d: int = 0
    approved_count_30d: int = 0
    rejected_count_30d: int = 0
    approval_rate_pct: float | None = None
    avg_latency_ms: int = 0
    total_tokens_est_30d: int = 0
    total_tool_calls_30d: int = 0
    guardrail_interventions_30d: int = 0
    critic_repairs_30d: int = 0
    memory: dict[str, Any] = Field(default_factory=dict)
    recent_traces: list[AgentTraceSummaryItem] = Field(default_factory=list)


class ApprovalDetailResponse(ApprovalResponse):
    parent: ApprovalResponse | None = None
    revisions: list[ApprovalResponse] = Field(default_factory=list)
    ancestors: list[ApprovalResponse] = Field(default_factory=list)
    children: list[ApprovalResponse] = Field(default_factory=list)
    revision_chain: list[ApprovalResponse] = Field(default_factory=list)
