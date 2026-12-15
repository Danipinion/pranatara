from dataclasses import dataclass
import logging
from typing import Any

import httpx
from fastapi import HTTPException, status
from langchain_core.messages import AIMessage
from langchain_google_genai import ChatGoogleGenerativeAI
from sqlalchemy.orm import Session

from app.core.config import settings
from app.core.crypto import decrypt_integration_token
from app.core.database import SessionLocal
from app.models.models import IntegrationConnection

logger = logging.getLogger(__name__)

VALID_AI_PROVIDERS = ("gemini", "claude", "openai")
DEFAULT_PLATFORM_GEMINI_MODEL = "gemini-2.0-flash"


@dataclass(frozen=True)
class ProviderSpec:
    id: str
    label: str
    key_url: str
    default_model: str
    models: tuple[tuple[str, str], ...]


AI_PROVIDER_SPECS: dict[str, ProviderSpec] = {
    "gemini": ProviderSpec(
        id="gemini",
        label="Google Gemini",
        key_url="https://aistudio.google.com/apikey",
        default_model="gemini-2.5-flash",
        models=(
            ("gemini-2.5-flash", "Gemini 2.5 Flash (Cepat & Hemat)"),
            ("gemini-2.5-pro", "Gemini 2.5 Pro (Analisis Mendalam)"),
            ("gemini-2.0-flash", "Gemini 2.0 Flash"),
            ("gemini-2.0-flash-lite", "Gemini 2.0 Flash Lite"),
        ),
    ),
    "claude": ProviderSpec(
        id="claude",
        label="Anthropic Claude",
        key_url="https://console.anthropic.com/settings/keys",
        default_model="claude-sonnet-4-5-20250929",
        models=(
            ("claude-sonnet-4-5-20250929", "Claude Sonnet 4.5 (Seimbang & Cerdas)"),
            ("claude-haiku-4-5-20251001", "Claude Haiku 4.5 (Cepat & Ekonomis)"),
            ("claude-3-5-sonnet-latest", "Claude 3.5 Sonnet"),
            ("claude-3-5-haiku-latest", "Claude 3.5 Haiku"),
        ),
    ),
    "openai": ProviderSpec(
        id="openai",
        label="OpenAI ChatGPT",
        key_url="https://platform.openai.com/api-keys",
        default_model="gpt-4.1-mini",
        models=(
            ("gpt-4.1-mini", "GPT-4.1 Mini (Cepat & Hemat)"),
            ("gpt-4.1", "GPT-4.1 (Kualitas Utama)"),
            ("gpt-4o-mini", "GPT-4o Mini"),
            ("gpt-4o", "GPT-4o"),
            ("o4-mini", "o4 Mini (Penalaran)"),
        ),
    ),
}


def is_valid_platform_gemini_key() -> bool:
    key = (settings.GEMINI_API_KEY or "").strip()
    if not key or len(key) < 12:
        return False
    lowered = key.lower()
    return not ("your_" in lowered or "placeholder" in lowered or "changeme" in lowered)


def mask_api_key(api_key: str | None) -> str | None:
    clean = (api_key or "").strip()
    if not clean:
        return None
    if len(clean) <= 10:
        return clean[:2] + "••••" + clean[-2:]
    return clean[:5] + "••••" + clean[-4:]


def _sanitize_error(text: str, api_key: str) -> str:
    clean = (text or "").replace(api_key, "[REDACTED]")
    return clean[:220]


def _content_to_text(content: Any) -> str:
    if isinstance(content, str):
        return content
    if isinstance(content, list):
        parts: list[str] = []
        for item in content:
            if isinstance(item, dict):
                parts.append(str(item.get("text") or ""))
            else:
                parts.append(str(item))
        return "\n".join(p for p in parts if p)
    return str(content or "")


def _normalize_messages(messages: Any) -> tuple[str | None, list[dict[str, str]]]:
    """Normalize tuple or LangChain BaseMessage lists into (system_prompt, chat_messages)."""
    system_parts: list[str] = []
    chat_messages: list[dict[str, str]] = []

    if isinstance(messages, str):
        return None, [{"role": "user", "content": messages}]

    for msg in messages:
        role_raw = ""
        content_raw: Any = ""
        if isinstance(msg, tuple) and len(msg) >= 2:
            role_raw = str(msg[0] or "").lower().strip()
            content_raw = msg[1]
        elif isinstance(msg, dict):
            role_raw = str(msg.get("role") or "").lower().strip()
            content_raw = msg.get("content")
        else:
            role_raw = str(getattr(msg, "type", "") or "").lower().strip()
            content_raw = getattr(msg, "content", "")

        text = _content_to_text(content_raw).strip()
        if not text:
            continue

        if role_raw == "system":
            system_parts.append(text)
        elif role_raw in ("ai", "assistant"):
            chat_messages.append({"role": "assistant", "content": text})
        else:
            chat_messages.append({"role": "user", "content": text})

    system_prompt = "\n\n".join(system_parts) if system_parts else None
    if not chat_messages:
        chat_messages = [{"role": "user", "content": "Halo"}]
    return system_prompt, chat_messages


class AnthropicChatClient:
    """Minimal LangChain-compatible chat wrapper for Anthropic Messages API."""

    def __init__(self, *, model: str, api_key: str, temperature: float = 0.25, timeout: int = 20):
        self.model = model
        self.api_key = api_key
        self.temperature = temperature
        self.timeout = timeout

    def invoke(self, messages: Any) -> AIMessage:
        system_prompt, chat_messages = _normalize_messages(messages)
        body: dict[str, Any] = {
            "model": self.model,
            "max_tokens": 2048,
            "temperature": self.temperature,
            "messages": chat_messages,
        }
        if system_prompt:
            body["system"] = system_prompt

        with httpx.Client(timeout=float(self.timeout)) as client:
            resp = client.post(
                "https://api.anthropic.com/v1/messages",
                headers={
                    "x-api-key": self.api_key,
                    "anthropic-version": "2023-06-01",
                    "content-type": "application/json",
                },
                json=body,
            )

        if resp.status_code >= 400:
            raise RuntimeError(
                f"Claude API error ({resp.status_code}): {_sanitize_error(resp.text, self.api_key)}"
            )

        data = resp.json()
        blocks = data.get("content") or []
        text = "".join(
            str(b.get("text") or "")
            for b in blocks
            if isinstance(b, dict) and b.get("type") == "text"
        ).strip()
        return AIMessage(content=text)


class OpenAIChatClient:
    """Minimal LangChain-compatible chat wrapper for OpenAI Chat Completions API."""

    def __init__(self, *, model: str, api_key: str, temperature: float = 0.25, timeout: int = 20):
        self.model = model
        self.api_key = api_key
        self.temperature = temperature
        self.timeout = timeout

    def invoke(self, messages: Any) -> AIMessage:
        system_prompt, chat_messages = _normalize_messages(messages)
        payload_messages: list[dict[str, str]] = []
        if system_prompt:
            payload_messages.append({"role": "system", "content": system_prompt})
        payload_messages.extend(chat_messages)

        body: dict[str, Any] = {
            "model": self.model,
            "messages": payload_messages,
        }
        # Reasoning models (o1, o3, o4, gpt-5) may reject explicit custom temperature
        lower_model = self.model.lower()
        if not lower_model.startswith(("o1", "o3", "o4", "gpt-5")):
            body["temperature"] = self.temperature

        with httpx.Client(timeout=float(self.timeout)) as client:
            resp = client.post(
                "https://api.openai.com/v1/chat/completions",
                headers={
                    "Authorization": f"Bearer {self.api_key}",
                    "Content-Type": "application/json",
                },
                json=body,
            )

        if resp.status_code >= 400:
            raise RuntimeError(
                f"OpenAI API error ({resp.status_code}): {_sanitize_error(resp.text, self.api_key)}"
            )

        data = resp.json()
        choices = data.get("choices") or []
        content = ""
        if choices and isinstance(choices[0], dict):
            msg = choices[0].get("message") or {}
            content = _content_to_text(msg.get("content")).strip()
        return AIMessage(content=content)


def instantiate_provider_llm(
    *,
    provider: str,
    api_key: str,
    model: str,
    temperature: float = 0.25,
    timeout: int = 20,
) -> Any:
    if provider == "gemini":
        return ChatGoogleGenerativeAI(
            model=model,
            google_api_key=api_key,
            temperature=temperature,
            timeout=timeout,
            max_retries=1,
        )
    if provider == "claude":
        return AnthropicChatClient(
            model=model,
            api_key=api_key,
            temperature=temperature,
            timeout=timeout,
        )
    if provider == "openai":
        return OpenAIChatClient(
            model=model,
            api_key=api_key,
            temperature=temperature,
            timeout=timeout,
        )
    raise ValueError(f"Penyedia AI tidak dikenal: {provider}")


def _extract_remote_error_detail(resp: httpx.Response, provider_label: str) -> str:
    try:
        data = resp.json()
        if isinstance(data, dict):
            err = data.get("error")
            if isinstance(err, dict) and err.get("message"):
                return str(err["message"])[:180]
            if isinstance(data.get("message"), str):
                return data["message"][:180]
    except Exception:
        pass
    return f"Permintaan ke {provider_label} gagal (kode {resp.status_code})."


def fetch_provider_models(provider: str, api_key: str) -> list[dict[str, str]]:
    """Verify API key against provider endpoint and return selectable chat models."""
    spec = AI_PROVIDER_SPECS.get(provider)
    if spec is None:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Penyedia AI hanya mendukung Gemini, Claude, atau ChatGPT.",
        )

    clean_key = (api_key or "").strip()
    if len(clean_key) < 10:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"Kunci akses {spec.label} terlalu pendek atau belum lengkap.",
        )

    curated = [{"id": mid, "label": label} for mid, label in spec.models]
    curated_ids = {m["id"] for m in curated}

    try:
        with httpx.Client(timeout=12.0) as client:
            if provider == "gemini":
                resp = client.get(
                    "https://generativelanguage.googleapis.com/v1beta/models",
                    params={"key": clean_key, "pageSize": 50},
                )
            elif provider == "claude":
                resp = client.get(
                    "https://api.anthropic.com/v1/models",
                    headers={
                        "x-api-key": clean_key,
                        "anthropic-version": "2023-06-01",
                    },
                )
            else:
                resp = client.get(
                    "https://api.openai.com/v1/models",
                    headers={"Authorization": f"Bearer {clean_key}"},
                )
    except httpx.TimeoutException as exc:
        raise HTTPException(
            status_code=status.HTTP_504_GATEWAY_TIMEOUT,
            detail=f"Koneksi ke {spec.label} kehabisan waktu. Silakan coba lagi.",
        ) from exc
    except httpx.RequestError as exc:
        raise HTTPException(
            status_code=status.HTTP_502_BAD_GATEWAY,
            detail=f"Tidak dapat terhubung ke {spec.label} saat ini.",
        ) from exc

    if resp.status_code in (400, 401, 403):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"Kunci akses {spec.label} tidak valid atau tidak memiliki izin.",
        )
    if resp.status_code >= 400:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=_extract_remote_error_detail(resp, spec.label),
        )

    payload = resp.json()
    live_models: list[dict[str, str]] = []

    if provider == "gemini":
        for item in payload.get("models") or []:
            if not isinstance(item, dict):
                continue
            methods = item.get("supportedGenerationMethods") or []
            if "generateContent" not in methods:
                continue
            raw_name = str(item.get("name") or "")
            mid = raw_name.removeprefix("models/").strip()
            if not mid or "embedding" in mid or "aqa" in mid or "imagen" in mid:
                continue
            if mid not in curated_ids:
                label = str(item.get("displayName") or mid).strip()
                live_models.append({"id": mid, "label": label})
    elif provider == "claude":
        for item in payload.get("data") or []:
            if not isinstance(item, dict):
                continue
            mid = str(item.get("id") or "").strip()
            if not mid or mid in curated_ids:
                continue
            label = str(item.get("display_name") or mid).strip()
            live_models.append({"id": mid, "label": label})
    else:
        allowed_prefixes = ("gpt-4", "gpt-5", "o1", "o3", "o4", "chatgpt-4o")
        blocked_terms = (
            "audio",
            "realtime",
            "transcribe",
            "tts",
            "image",
            "embedding",
            "moderation",
            "instruct",
            "search",
        )
        for item in payload.get("data") or []:
            if not isinstance(item, dict):
                continue
            mid = str(item.get("id") or "").strip()
            low = mid.lower()
            if not mid or mid in curated_ids:
                continue
            if not low.startswith(allowed_prefixes):
                continue
            if any(term in low for term in blocked_terms):
                continue
            live_models.append({"id": mid, "label": mid})
        live_models.sort(key=lambda m: m["id"], reverse=True)

    return curated + live_models[:20]


def test_provider_connection(*, provider: str, api_key: str, model: str) -> str:
    """Verify selected provider + API key + model with a tiny live generation check."""
    spec = AI_PROVIDER_SPECS.get(provider)
    if spec is None:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Penyedia AI hanya mendukung Gemini, Claude, atau ChatGPT.",
        )

    clean_key = (api_key or "").strip()
    clean_model = (model or "").strip() or spec.default_model
    llm = instantiate_provider_llm(
        provider=provider,
        api_key=clean_key,
        model=clean_model,
        temperature=0.0,
        timeout=15,
    )
    try:
        resp = llm.invoke(
            [
                ("system", "Balas singkat dalam 1 kata."),
                ("human", "OK"),
            ]
        )
        content = _content_to_text(getattr(resp, "content", "")).strip()
        if not content:
            return f"{spec.label} ({clean_model}) merespons dengan baik."
        return f"{spec.label} ({clean_model}) terhubung dan siap digunakan."
    except Exception as exc:
        msg = _sanitize_error(str(exc), clean_key)
        logger.warning("AI provider verification failed for %s/%s: %s", provider, clean_model, msg)
        lowered = msg.lower()
        if "401" in lowered or "403" in lowered or "api_key" in lowered or "unauthorized" in lowered or "invalid" in lowered:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail=f"Kunci akses {spec.label} tidak valid atau ditolak.",
            ) from exc
        if "429" in lowered or "quota" in lowered or "rate" in lowered or "credit" in lowered:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail=f"Kuota atau saldo akun {spec.label} habis atau dibatasi.",
            ) from exc
        if "404" in lowered or "not_found" in lowered or "model" in lowered:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail=f"Model '{clean_model}' tidak tersedia pada akun {spec.label} Anda.",
            ) from exc
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"Belum dapat terhubung ke {spec.label} dengan model {clean_model}. Periksa kunci akses dan kuota akun Anda.",
        ) from exc


def get_store_ai_connection_row(
    store_id: int | None,
    db: Session | None = None,
) -> IntegrationConnection | None:
    if not store_id:
        return None
    if db is not None:
        return (
            db.query(IntegrationConnection)
            .filter(
                IntegrationConnection.store_id == store_id,
                IntegrationConnection.provider == "ai_agent",
                IntegrationConnection.is_connected.is_(True),
            )
            .first()
        )
    local_db = SessionLocal()
    try:
        return (
            local_db.query(IntegrationConnection)
            .filter(
                IntegrationConnection.store_id == store_id,
                IntegrationConnection.provider == "ai_agent",
                IntegrationConnection.is_connected.is_(True),
            )
            .first()
        )
    finally:
        local_db.close()


def build_store_llm(
    store_id: int | None = None,
    db: Session | None = None,
    *,
    temperature: float = 0.25,
    timeout: int = 20,
) -> Any | None:
    """Return store's single active custom AI LLM if connected, else platform Gemini if available."""
    conn = get_store_ai_connection_row(store_id, db)
    if conn and conn.encrypted_token and conn.channel_label in AI_PROVIDER_SPECS:
        raw_key = decrypt_integration_token(conn.encrypted_token)
        if raw_key:
            spec = AI_PROVIDER_SPECS[conn.channel_label]
            chosen_model = (conn.channel_id or "").strip() or spec.default_model
            return instantiate_provider_llm(
                provider=spec.id,
                api_key=raw_key,
                model=chosen_model,
                temperature=temperature,
                timeout=timeout,
            )

    if is_valid_platform_gemini_key():
        return ChatGoogleGenerativeAI(
            model=DEFAULT_PLATFORM_GEMINI_MODEL,
            google_api_key=settings.GEMINI_API_KEY,
            temperature=temperature,
            timeout=timeout,
            max_retries=1,
        )
    return None


def is_store_ai_configured(store_id: int | None = None, db: Session | None = None) -> bool:
    conn = get_store_ai_connection_row(store_id, db)
    if conn and conn.encrypted_token and conn.channel_label in AI_PROVIDER_SPECS:
        if decrypt_integration_token(conn.encrypted_token):
            return True
    return is_valid_platform_gemini_key()


def require_store_ai_configured(store_id: int | None = None, db: Session | None = None) -> None:
    if not is_store_ai_configured(store_id, db):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Kecerdasan AI belum diatur. Pilih penyedia AI di Pengaturan Usaha terlebih dahulu.",
        )
