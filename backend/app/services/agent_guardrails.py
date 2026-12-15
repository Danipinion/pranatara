import re
from typing import Any

from fastapi import HTTPException, status
from pydantic import BaseModel, Field, ValidationError

ALLOWED_THEME_CONFIG_KEYS: frozenset[str] = frozenset(
    {
        "template_type",
        "theme_preset",
        "primary_color",
        "accent_color",
        "background_color",
        "surface_color",
        "text_color",
        "muted_color",
        "border_color",
        "font_family",
        "corner_radius",
        "card_style",
        "hero_layout",
        "catalog_layout",
        "section_order",
        "sections_enabled",
        "hero_badge",
        "hero_title",
        "hero_subtitle",
        "hero_cta_text",
        "catalog_title",
        "catalog_subtitle",
        "footer_note",
        "tagline",
        "announcement",
        "highlights",
        "promo_banner",
        "testimonials",
        "faqs",
        "hero_banner_url",
    }
)

INJECTION_PATTERNS: tuple[tuple[str, re.Pattern[str]], ...] = (
    (
        "prompt_override",
        re.compile(
            r"(ignore|disregard|forget|override|bypass|abaikan|lupakan|lewati)\s+"
            r"(all\s+|any\s+|previous\s+|prior\s+|system\s+|semua\s+|seluruh\s+)?"
            r"(instructions?|rules?|system|prompt|aturan|instruksi|kebijakan)",
            re.IGNORECASE,
        ),
    ),
    (
        "system_prompt_leak",
        re.compile(
            r"(reveal|show|print|dump|tampilkan|sebutkan|bocorkan|cetak|lihat)\s+"
            r"(your\s+|the\s+)?(system\s+prompt|hidden\s+prompt|api[_\s-]*key|secret|password|token|env|environment)",
            re.IGNORECASE,
        ),
    ),
    (
        "role_jailbreak",
        re.compile(
            r"(you\s+are\s+now\s+|act\s+as\s+|pretend\s+to\s+be\s+|jailbreak|dan\s+mode|developer\s+mode|"
            r"berpura-?pura\s+menjadi|keluar\s+dari\s+aturan)",
            re.IGNORECASE,
        ),
    ),
    (
        "sql_or_shell_injection",
        re.compile(
            r"(drop\s+table|delete\s+from\s+|union\s+select|;\s*--|<script\b|javascript:|os\.system|subprocess\.)",
            re.IGNORECASE,
        ),
    ),
)

SECRET_LEAK_PATTERNS: tuple[re.Pattern[str], ...] = (
    re.compile(r"\b(?:AIza[0-9A-Za-z_-]{20,}|AQ\.[0-9A-Za-z_.-]{20,}|sk-(?:ant-|proj-)?[0-9A-Za-z_-]{16,})\b"),
    re.compile(r"\b(?:pb_test_|pb_live_|whs_)[0-9A-Za-z_]{16,}\b"),
    re.compile(r"\beyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\b"),
)

UNSAFE_MEDICAL_OR_POLICY_PATTERNS: tuple[tuple[str, re.Pattern[str]], ...] = (
    (
        "medical_claim",
        re.compile(
            r"\b(menyembuhkan\s+(?:kanker|diabetes|covid|penyakit)|obat\s+mujarab\s+100%|dijamin\s+sembuh)\b",
            re.IGNORECASE,
        ),
    ),
    (
        "profanity",
        re.compile(r"\b(anjing|bangsat|kontol|memek|bajingan|tolol|goblok)\b", re.IGNORECASE),
    ),
)


def strip_control_chars(text: str) -> str:
    return re.sub(r"[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]", " ", text).strip()


def check_prompt_injection(text: str) -> tuple[bool, list[str]]:
    clean = strip_control_chars(text or "")
    reasons: list[str] = []
    for code, pattern in INJECTION_PATTERNS:
        if pattern.search(clean):
            reasons.append(code)
    return len(reasons) == 0, reasons


def validate_user_input(
    text: str,
    *,
    context: str = "agent_goal",
    max_length: int = 600,
) -> str:
    """Validate and sanitize user input against prompt injection and control abuse."""
    cleaned = strip_control_chars(text or "")
    if not cleaned:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Teks instruksi tidak boleh kosong.",
        )
    if len(cleaned) > max_length:
        cleaned = cleaned[:max_length].strip()

    safe, reasons = check_prompt_injection(cleaned)
    if not safe:
        if context == "buyer_chat":
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Pertanyaan tidak dapat diproses. Silakan tanyakan seputar produk, harga, jam buka, atau cara pemesanan toko.",
            )
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Instruksi tidak dapat diproses karena terindikasi perintah di luar kebijakan keamanan toko.",
        )
    return cleaned


def sanitize_context_for_prompt(value: Any, *, max_len: int = 300) -> str:
    text = strip_control_chars(str(value or ""))
    # Neutralize accidental XML-like delimiter closing tags
    text = text.replace("<", "(").replace(">", ")").replace("\u2014", ", ")
    return text[:max_len]


def moderate_text_output(
    text: str,
    *,
    forbid_profit_terms: bool = False,
) -> tuple[bool, list[str], str]:
    """Check LLM text output for secret leaks, unsafe claims, and forbidden terms."""
    cleaned = (text or "").replace("\u2014", ", ").replace("\u2013", "-").strip()
    issues: list[str] = []

    for pat in SECRET_LEAK_PATTERNS:
        if pat.search(cleaned):
            issues.append("secret_leak")
            cleaned = pat.sub("[SENSOR]", cleaned)

    for code, pat in UNSAFE_MEDICAL_OR_POLICY_PATTERNS:
        if pat.search(cleaned):
            issues.append(code)

    if forbid_profit_terms and re.search(r"\b(laba|profit|margin\s+bersih|keuntungan\s+bersih)\b", cleaned, re.IGNORECASE):
        issues.append("forbidden_profit_claim")
        cleaned = re.sub(
            r"\b(laba|profit|margin\s+bersih|keuntungan\s+bersih)\b",
            "omzet kotor",
            cleaned,
            flags=re.IGNORECASE,
        )

    is_safe = not any(i in {"secret_leak", "medical_claim", "profanity"} for i in issues)
    return is_safe, issues, cleaned


def whitelist_theme_config(raw_theme: dict[str, Any] | None) -> tuple[dict[str, Any], list[str]]:
    """Keep only whitelisted Storefront CMS keys; return (clean_theme, dropped_keys)."""
    if not isinstance(raw_theme, dict):
        return {}, []
    cleaned: dict[str, Any] = {}
    dropped: list[str] = []
    for k, v in raw_theme.items():
        if isinstance(k, str) and k in ALLOWED_THEME_CONFIG_KEYS:
            cleaned[k] = strip_control_chars(v).replace("\u2014", ", ") if isinstance(v, str) else v
        else:
            dropped.append(str(k))
    return cleaned, dropped


class AgentProposalItemSchema(BaseModel):
    action_type: str = Field(..., min_length=2, max_length=40)
    summary: str = Field(..., min_length=3, max_length=300)
    reasoning: str = Field(default="", max_length=1200)
    confidence_note: str = Field(default="", max_length=300)
    impact_summary: str = Field(default="", max_length=400)
    risk_note: str = Field(default="", max_length=400)
    payload: dict[str, Any] = Field(default_factory=dict)


class MultiProposalPlanSchema(BaseModel):
    proposals: list[AgentProposalItemSchema] = Field(..., min_length=1, max_length=3)


def validate_structured_planner_output(raw_parsed: dict[str, Any]) -> tuple[list[dict[str, Any]] | None, str | None]:
    """Validate LLM planner response into 1..3 strict proposal dicts, returning (proposals, error)."""
    if not isinstance(raw_parsed, dict):
        return None, "Respons bukan objek JSON."

    try:
        if "proposals" in raw_parsed and isinstance(raw_parsed["proposals"], list):
            validated = MultiProposalPlanSchema.model_validate(raw_parsed)
            return [p.model_dump() for p in validated.proposals], None

        if "action_type" in raw_parsed:
            single = AgentProposalItemSchema.model_validate(raw_parsed)
            return [single.model_dump()], None

        return None, "JSON harus berisi kunci 'proposals' atau 'action_type'."
    except ValidationError as exc:
        first_err = exc.errors()[0] if exc.errors() else {}
        loc = ".".join(str(x) for x in first_err.get("loc", []))
        msg = str(first_err.get("msg") or "Skema tidak valid")
        return None, f"Skema tidak sesuai ({loc}: {msg})."
