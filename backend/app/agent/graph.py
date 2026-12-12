import json
from typing import Literal, TypedDict

from langchain_google_genai import ChatGoogleGenerativeAI
from langgraph.checkpoint.memory import MemorySaver
from langgraph.graph import END, START, StateGraph
from langgraph.types import Command, interrupt

from app.agent.tools import (
    execute_promo_and_post,
    execute_publish_store,
    fetch_store_context,
)
from app.core.config import settings
from app.core.database import SessionLocal


class AgentState(TypedDict):
    store_id: int
    goal: str
    context: dict
    plan: dict
    decision: str | None
    rejection_reason: str | None
    execution_result: dict | None


def _build_llm() -> ChatGoogleGenerativeAI | None:
    if not settings.GEMINI_API_KEY:
        return None
    return ChatGoogleGenerativeAI(
        model="gemini-2.0-flash",
        google_api_key=settings.GEMINI_API_KEY,
        temperature=0.3,
    )


def planner_node(state: AgentState) -> dict:
    """Analyze store & product data, decompose goal, and propose a concrete action."""
    db = SessionLocal()
    try:
        context = fetch_store_context(db, state["store_id"])
    finally:
        db.close()

    llm = _build_llm()
    rejection_note = ""
    if state.get("rejection_reason"):
        rejection_note = (
            f"\n\nPERHATIAN: Usulan sebelumnya DITOLAK oleh pemilik UMKM dengan alasan: "
            f"'{state['rejection_reason']}'. Revisi usulanmu agar sesuai dengan masukan tersebut."
        )

    if llm:
        prompt = (
            "Kamu adalah Agen AI Operasional UMKM bernama Pranatara. "
            "Analisis konteks toko dan daftar produk berikut, lalu buat rencana aksi JSON.\n"
            f"Tujuan user: {state['goal']}{rejection_note}\n\n"
            f"Konteks Toko & Produk:\n{json.dumps(context, ensure_ascii=False)}\n\n"
            "Pilih SATU `action_type` yang paling sesuai: "
            "`publish_store` (untuk generate/terbitkan toko web), "
            "`promo_post` (untuk buat promo & auto-post ke Telegram), atau "
            "`restock_po` (untuk usulan restock produk stok menipis).\n"
            "Balas HANYA dengan JSON valid dengan struktur:\n"
            '{"action_type": "...", "summary": "ringkasan singkat untuk pemilik UMKM", '
            '"reasoning": "alasan analisis data", '
            '"payload": {"theme_config": {...}, "product_id": 1, "promo_price": 15000, "caption": "...", "image_url": null}}'
        )
        try:
            resp = llm.invoke(prompt)
            raw = resp.content if isinstance(resp.content, str) else str(resp.content)
            raw = raw.strip().removeprefix("```json").removeprefix("```").removesuffix("```").strip()
            plan = json.loads(raw)
            return {"context": context, "plan": plan, "rejection_reason": None}
        except Exception:
            pass

    # Deterministic fallback if GEMINI_API_KEY is not set or parsing fails
    store = context.get("store", {})
    products = context.get("products", [])
    goal_lower = state["goal"].lower()

    if "toko" in goal_lower or "web" in goal_lower or not store.get("is_published"):
        plan = {
            "action_type": "publish_store",
            "summary": f"Siap menerbitkan toko web '{store.get('name', 'UMKM')}' dengan template sektor {store.get('sector', 'ritel')}.",
            "reasoning": "Toko belum dipublikasikan; konfigurasi tema disesuaikan dengan sektor usaha.",
            "payload": {
                "theme_config": {
                    **store.get("theme_config", {}),
                    "hero_title": f"Selamat Datang di {store.get('name', 'Toko Kami')}",
                    "hero_subtitle": f"Produk pilihan terbaik untuk {store.get('target_audience') or 'Anda'}",
                }
            },
        }
    else:
        target = min(products, key=lambda p: p.get("sales_count", 0)) if products else None
        promo_price = int(target["price"] * 0.85) if target else None
        plan = {
            "action_type": "promo_post",
            "summary": (
                f"Usulan promo diskon 15% untuk '{target['name']}' dan auto-post ke Telegram."
                if target
                else "Usulan posting promosi toko ke Telegram."
            ),
            "reasoning": "Produk dipilih berdasarkan penjualan terendah untuk mendorong perputaran stok.",
            "payload": {
                "product_id": target["id"] if target else None,
                "promo_price": promo_price,
                "caption": (
                    f"Promo Spesial {store.get('name', '')}! {target['name']} kini hanya Rp{promo_price:,}!"
                    if target
                    else f"Kunjungi {store.get('name', 'toko kami')} sekarang!"
                ),
                "image_url": target.get("image_url") if target else None,
            },
        }
    return {"context": context, "plan": plan, "rejection_reason": None}


def approval_gate_node(state: AgentState) -> Command[Literal["executor", "planner"]]:
    """Human-in-the-Loop checkpoint: pause until merchant approves or rejects with reason."""
    human_input = interrupt(
        {
            "action_type": state["plan"].get("action_type"),
            "summary": state["plan"].get("summary"),
            "reasoning": state["plan"].get("reasoning"),
            "payload": state["plan"].get("payload", {}),
        }
    )
    decision = human_input.get("decision", "reject")
    if decision == "approve":
        return Command(goto="executor", update={"decision": "approve"})

    reason = human_input.get("reason") or "Perlu penyesuaian ulang."
    return Command(
        goto="planner",
        update={"decision": "reject", "rejection_reason": reason},
    )


def executor_node(state: AgentState) -> dict:
    """Execute the approved action against PostgreSQL and external APIs."""
    plan = state["plan"]
    action_type = plan.get("action_type")
    payload = plan.get("payload", {})

    db = SessionLocal()
    try:
        if action_type == "publish_store":
            result = execute_publish_store(
                db,
                store_id=state["store_id"],
                theme_config=payload.get("theme_config", {}),
            )
        elif action_type == "promo_post":
            result = execute_promo_and_post(
                db,
                product_id=payload.get("product_id"),
                promo_price=payload.get("promo_price"),
                caption=payload.get("caption", ""),
                image_url=payload.get("image_url"),
            )
        else:
            result = {"executed": True, "action_type": action_type, "payload": payload}
    finally:
        db.close()

    return {"execution_result": result}


_checkpointer = MemorySaver()

_builder = StateGraph(AgentState)
_builder.add_node("planner", planner_node)
_builder.add_node("approval_gate", approval_gate_node)
_builder.add_node("executor", executor_node)

_builder.add_edge(START, "planner")
_builder.add_edge("planner", "approval_gate")
_builder.add_edge("executor", END)

pranatara_agent = _builder.compile(checkpointer=_checkpointer)
