import re
from typing import Any

from sqlalchemy.orm import Session

from app.models.models import AgentApproval, Product, StoreAgentMemory, utc_now


def _tokenize(text: str) -> set[str]:
    return {t for t in re.findall(r"[a-z0-9]{2,}", (text or "").lower())}


def retrieve_relevant_products(
    products: list[Product] | list[dict[str, Any]],
    query: str,
    *,
    limit: int = 15,
) -> list[Any]:
    """Keyword + category + stock/sales weighted RAG retrieval over active store catalog."""
    if len(products) <= limit and not (query or "").strip():
        return list(products)

    q_tokens = _tokenize(query)
    scored: list[tuple[float, int, Any]] = []

    for idx, p in enumerate(products):
        if isinstance(p, dict):
            name = str(p.get("name") or "")
            category = str(p.get("category") or "")
            desc = str(p.get("description") or "")
            sku = str(p.get("sku") or "")
            stock = int(p.get("stock") or 0)
            sales_count = int(p.get("sales_count") or 0)
            promo_price = p.get("promo_price")
            price = int(p.get("price") or 0)
        else:
            name = str(p.name or "")
            category = str(p.category or "")
            desc = str(p.description or "")
            sku = str(p.sku or "")
            stock = int(p.stock or 0)
            sales_count = int(p.sales_count or 0)
            promo_price = p.promo_price
            price = int(p.price or 0)

        score = 0.0
        name_tokens = _tokenize(name)
        cat_tokens = _tokenize(category)
        desc_tokens = _tokenize(desc)
        sku_tokens = _tokenize(sku)

        for tok in q_tokens:
            if tok in name.lower():
                score += 4.5
            if tok in name_tokens:
                score += 3.0
            if tok in cat_tokens:
                score += 2.5
            if tok in sku_tokens:
                score += 2.0
            if tok in desc_tokens:
                score += 1.0

        if any(k in (query or "").lower() for k in ("promo", "diskon", "hemat")) and promo_price and promo_price < price:
            score += 3.0
        if any(k in (query or "").lower() for k in ("stok", "habis", "tipis", "restok")) and stock <= 5:
            score += 2.5

        if stock > 0:
            score += 0.4
        score += min(sales_count, 50) * 0.01

        scored.append((score, -idx, p))

    scored.sort(key=lambda item: (item[0], item[1]), reverse=True)
    return [item[2] for item in scored[:limit]]


def _upsert_memory(
    db: Session,
    *,
    store_id: int,
    memory_key: str,
    memory_type: str,
    content: dict[str, Any],
    confidence: int = 75,
) -> None:
    row = (
        db.query(StoreAgentMemory)
        .filter(StoreAgentMemory.store_id == store_id, StoreAgentMemory.memory_key == memory_key)
        .first()
    )
    now = utc_now()
    if row is None:
        db.add(
            StoreAgentMemory(
                store_id=store_id,
                memory_key=memory_key,
                memory_type=memory_type,
                content=content,
                confidence=confidence,
                usage_count=1,
                created_at=now,
                updated_at=now,
            )
        )
    else:
        row.content = content
        row.confidence = max(10, min(100, confidence))
        row.usage_count = int(row.usage_count or 0) + 1
        row.updated_at = now


def record_decision_memory(
    db: Session,
    *,
    store_id: int,
    approval: AgentApproval,
    decision: str,
    reason: str | None = None,
) -> None:
    """Update long-term store memory whenever merchant approves, revises, or rejects an approval."""
    payload = approval.payload if isinstance(approval.payload, dict) else {}
    nested = payload.get("payload") if isinstance(payload.get("payload"), dict) else {}
    action_type = approval.action_type

    # 1. Preferred promo channel memory
    if action_type == "promo_post":
        channel = str(nested.get("channel") or payload.get("channel") or "").strip().lower()
        if channel in {"telegram", "whatsapp_draft", "instagram_draft"}:
            existing = (
                db.query(StoreAgentMemory)
                .filter(StoreAgentMemory.store_id == store_id, StoreAgentMemory.memory_key == "channel_feedback")
                .first()
            )
            stats: dict[str, dict[str, int]] = dict(existing.content) if (existing and isinstance(existing.content, dict)) else {}
            ch_stat = dict(stats.get(channel) or {"approved": 0, "rejected": 0})
            if decision == "approve":
                ch_stat["approved"] = int(ch_stat.get("approved") or 0) + 1
            else:
                ch_stat["rejected"] = int(ch_stat.get("rejected") or 0) + 1
            stats[channel] = ch_stat
            _upsert_memory(
                db,
                store_id=store_id,
                memory_key="channel_feedback",
                memory_type="channel_preference",
                content=stats,
                confidence=85,
            )

        product_id = nested.get("product_id")
        product_name = nested.get("product_name")
        if product_id is not None and product_name:
            mem_key = "approved_promo_products" if decision == "approve" else "avoided_promo_products"
            existing_prod = (
                db.query(StoreAgentMemory)
                .filter(StoreAgentMemory.store_id == store_id, StoreAgentMemory.memory_key == mem_key)
                .first()
            )
            items: list[dict[str, Any]] = (
                list(existing_prod.content.get("items") or [])
                if (existing_prod and isinstance(existing_prod.content, dict))
                else []
            )
            items = [it for it in items if it.get("product_id") != product_id]
            items.insert(
                0,
                {
                    "product_id": product_id,
                    "product_name": str(product_name)[:120],
                    "discount_pct": nested.get("discount_pct"),
                },
            )
            _upsert_memory(
                db,
                store_id=store_id,
                memory_key=mem_key,
                memory_type="product_feedback",
                content={"items": items[:6]},
                confidence=80,
            )

    # 2. Recent rejection / revision instructions as explicit merchant rules
    if decision in {"reject", "revise"} and reason and reason.strip():
        existing_notes = (
            db.query(StoreAgentMemory)
            .filter(StoreAgentMemory.store_id == store_id, StoreAgentMemory.memory_key == "merchant_feedback_rules")
            .first()
        )
        rules: list[str] = (
            list(existing_notes.content.get("rules") or [])
            if (existing_notes and isinstance(existing_notes.content, dict))
            else []
        )
        clean_rule = f"[{action_type}] {reason.strip()[:180]}"
        rules = [r for r in rules if r != clean_rule]
        rules.insert(0, clean_rule)
        _upsert_memory(
            db,
            store_id=store_id,
            memory_key="merchant_feedback_rules",
            memory_type="feedback_rule",
            content={"rules": rules[:6]},
            confidence=90,
        )


def load_store_memory_summary(db: Session, store_id: int) -> dict[str, Any]:
    """Return structured long-term store memory summary for agent planner & UI."""
    rows = (
        db.query(StoreAgentMemory)
        .filter(StoreAgentMemory.store_id == store_id)
        .order_by(StoreAgentMemory.updated_at.desc())
        .all()
    )
    summary: dict[str, Any] = {
        "preferred_channel": None,
        "approved_promo_products": [],
        "avoided_promo_products": [],
        "feedback_rules": [],
        "total_memories": len(rows),
    }

    for row in rows:
        content = row.content if isinstance(row.content, dict) else {}
        if row.memory_key == "channel_feedback":
            best_ch = None
            best_score = -999
            for ch, st in content.items():
                if isinstance(st, dict):
                    score = int(st.get("approved") or 0) * 2 - int(st.get("rejected") or 0)
                    if score > best_score and int(st.get("approved") or 0) > 0:
                        best_score = score
                        best_ch = ch
            summary["preferred_channel"] = best_ch
        elif row.memory_key == "approved_promo_products":
            summary["approved_promo_products"] = list(content.get("items") or [])[:5]
        elif row.memory_key == "avoided_promo_products":
            summary["avoided_promo_products"] = list(content.get("items") or [])[:5]
        elif row.memory_key == "merchant_feedback_rules":
            summary["feedback_rules"] = list(content.get("rules") or [])[:5]

    return summary
