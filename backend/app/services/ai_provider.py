from dataclasses import dataclass
from datetime import datetime, time as dt_time, timedelta, timezone
import logging
import time
from typing import Any

import httpx
from fastapi import HTTPException, status
from langchain_core.messages import AIMessage
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.core.config import settings
from app.core.crypto import decrypt_integration_token
from app.core.database import SessionLocal
from app.models.models import IntegrationConnection, PlatformAiDailyUsage, Store, utc_now
from app.services.web_push import trigger_push_notification_async

logger = logging.getLogger(__name__)

_QUOTA_PUSH_SENT_DAYS: set[tuple[int, str]] = set()

VALID_AI_PROVIDERS = ("gemini", "claude", "openai")
DEFAULT_PLATFORM_GEMINI_MODEL = "gemini-4-hydrogen"
DEFAULT_PLATFORM_GEMINI_THINKING_LEVEL = "low"
WIB_TZ = timezone(timedelta(hours=7))


def get_platform_gemini_model() -> str:
    return (settings.PLATFORM_AI_MODEL or "").strip() or DEFAULT_PLATFORM_GEMINI_MODEL


def get_platform_gemini_thinking_level() -> str | None:
    raw = (settings.PLATFORM_AI_THINKING_LEVEL or "").strip().lower()
    if raw in ("minimal", "low", "medium", "high"):
        return raw
    return DEFAULT_PLATFORM_GEMINI_THINKING_LEVEL


def get_platform_daily_quota_limit() -> int:
    try:
        return max(1, int(settings.PLATFORM_AI_DAILY_QUOTA))
    except (TypeError, ValueError):
        return 10


def get_wib_today_str() -> str:
    return utc_now().astimezone(WIB_TZ).strftime("%Y-%m-%d")


def get_next_wib_midnight_utc() -> datetime:
    now_wib = utc_now().astimezone(WIB_TZ)
    next_date = now_wib.date() + timedelta(days=1)
    return datetime.combine(next_date, dt_time(0, 0, 0), tzinfo=WIB_TZ).astimezone(timezone.utc)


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
        default_model="gemini-4-hydrogen",
        models=(
            ("gemini-4-hydrogen", "Gemini 4 Hydrogen (Cepat & Hemat)"),
            ("gemini-flash-latest", "Gemini Flash Latest"),
            ("gemini-2.5-flash", "Gemini 2.5 Flash"),
            ("gemini-2.5-pro", "Gemini 2.5 Pro (Analisis Mendalam)"),
            ("gemini-2.0-flash", "Gemini 2.0 Flash"),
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

        with httpx.Client(timeout=httpx.Timeout(float(self.timeout), connect=10.0)) as client:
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

        with httpx.Client(timeout=httpx.Timeout(float(self.timeout), connect=10.0)) as client:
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


class GeminiRestChatClient:
    """LangChain-compatible REST client for Google Gemini using X-goog-api-key and optional thinkingLevel."""

    def __init__(
        self,
        *,
        model: str,
        api_key: str,
        temperature: float = 0.25,
        timeout: int = 25,
        thinking_level: str | None = None,
        fallback_models: tuple[str, ...] = (),
    ):
        self.model = model
        self.api_key = api_key
        self.temperature = temperature
        self.timeout = timeout
        self.thinking_level = thinking_level
        self.fallback_models = fallback_models

    def invoke(self, messages: Any) -> AIMessage:
        system_prompt, chat_messages = _normalize_messages(messages)
        contents = [
            {
                "role": "model" if m["role"] == "assistant" else "user",
                "parts": [{"text": m["content"]}],
            }
            for m in chat_messages
        ]

        def _build_body(include_thinking: bool) -> dict[str, Any]:
            gen_cfg: dict[str, Any] = {"temperature": self.temperature}
            if include_thinking and self.thinking_level:
                gen_cfg["thinkingConfig"] = {"thinkingLevel": self.thinking_level}
            payload: dict[str, Any] = {
                "contents": contents,
                "generationConfig": gen_cfg,
            }
            if system_prompt:
                payload["systemInstruction"] = {"parts": [{"text": system_prompt}]}
            return payload

        headers = {
            "Content-Type": "application/json",
            "X-goog-api-key": self.api_key,
        }

        candidate_models = [self.model, *[m for m in self.fallback_models if m != self.model]]
        last_error: Exception | None = None
        last_resp: httpx.Response | None = None

        with httpx.Client(timeout=httpx.Timeout(float(self.timeout), connect=10.0)) as client:
            for model_idx, model_name in enumerate(candidate_models):
                url = f"https://generativelanguage.googleapis.com/v1beta/models/{model_name}:generateContent"
                max_attempts = 2 if model_idx == 0 else 1
                for attempt in range(max_attempts):
                    try:
                        resp = client.post(
                            url,
                            headers=headers,
                            json=_build_body(bool(self.thinking_level)),
                        )
                        if resp.status_code == 400 and self.thinking_level and "thinking" in resp.text.lower():
                            resp = client.post(url, headers=headers, json=_build_body(False))

                        if resp.status_code < 400:
                            data = resp.json()
                            candidates = data.get("candidates") or []
                            parts: list[str] = []
                            if candidates and isinstance(candidates[0], dict):
                                content_obj = candidates[0].get("content") or {}
                                for part in content_obj.get("parts") or []:
                                    if not isinstance(part, dict):
                                        continue
                                    if part.get("thought") is True:
                                        continue
                                    txt = part.get("text")
                                    if isinstance(txt, str) and txt:
                                        parts.append(txt)
                            return AIMessage(content="".join(parts).strip())

                        last_resp = resp
                        if resp.status_code in (429, 500, 502, 503, 504):
                            if attempt + 1 < max_attempts:
                                time.sleep(0.7)
                                continue
                            break  # Try next fallback model if available
                        raise RuntimeError(
                            f"Gemini API error ({resp.status_code}): {_sanitize_error(resp.text, self.api_key)}"
                        )
                    except (httpx.TimeoutException, httpx.RequestError) as exc:
                        last_error = exc
                        if attempt + 1 < max_attempts:
                            time.sleep(0.5)
                            continue
                        break  # Try next fallback model if available

        if last_resp is not None:
            raise RuntimeError(
                f"Gemini API error ({last_resp.status_code}): {_sanitize_error(last_resp.text, self.api_key)}"
            )
        if last_error is not None:
            raise last_error
        raise RuntimeError("Gemini API tidak merespons.")


def instantiate_provider_llm(
    *,
    provider: str,
    api_key: str,
    model: str,
    temperature: float = 0.25,
    timeout: int = 25,
    thinking_level: str | None = None,
    fallback_models: tuple[str, ...] = (),
) -> Any:
    if provider == "gemini":
        effective_thinking = thinking_level
        if effective_thinking is None and model.strip().lower().startswith(("gemini-4", "gemini-3")):
            effective_thinking = DEFAULT_PLATFORM_GEMINI_THINKING_LEVEL
        return GeminiRestChatClient(
            model=model,
            api_key=api_key,
            temperature=temperature,
            timeout=timeout,
            thinking_level=effective_thinking,
            fallback_models=fallback_models,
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
                    headers={"X-goog-api-key": clean_key},
                    params={"pageSize": 60},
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


def test_provider_connection(
    *,
    provider: str,
    api_key: str,
    model: str,
    thinking_level: str | None = None,
    fallback_models: tuple[str, ...] = (),
    public_platform_mode: bool = False,
) -> str:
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
        timeout=25,
        thinking_level=thinking_level,
        fallback_models=fallback_models,
    )
    try:
        resp = llm.invoke(
            [
                ("system", "Balas singkat dalam 1 kata."),
                ("human", "OK"),
            ]
        )
        content = _content_to_text(getattr(resp, "content", "")).strip()
        if public_platform_mode:
            return "AI bawaan platform terhubung dan siap digunakan."
        if not content:
            return f"{spec.label} ({clean_model}) merespons dengan baik."
        return f"{spec.label} ({clean_model}) terhubung dan siap digunakan."
    except Exception as exc:
        msg = _sanitize_error(str(exc), clean_key)
        logger.warning("AI provider verification failed for %s/%s: %s", provider, clean_model, msg)
        lowered = msg.lower()
        target_label = "AI bawaan platform" if public_platform_mode else spec.label

        if "timeout" in lowered or "timed out" in lowered:
            raise HTTPException(
                status_code=status.HTTP_504_GATEWAY_TIMEOUT,
                detail=f"Koneksi ke {target_label} kehabisan waktu. Silakan coba lagi.",
            ) from exc
        if "503" in lowered or "unavailable" in lowered or "high demand" in lowered or "overloaded" in lowered:
            raise HTTPException(
                status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
                detail=f"Layanan {target_label} sedang sibuk sementara. Silakan coba lagi sesaat lagi.",
            ) from exc
        if "401" in lowered or "403" in lowered or "api_key" in lowered or "unauthorized" in lowered or "invalid" in lowered:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail=(
                    "Layanan AI bawaan platform belum tersedia saat ini."
                    if public_platform_mode
                    else f"Kunci akses {spec.label} tidak valid atau ditolak."
                ),
            ) from exc
        if "429" in lowered or "quota" in lowered or "rate" in lowered or "credit" in lowered:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail=(
                    "Layanan AI bawaan platform sedang penuh sementara. Silakan coba lagi sesaat lagi."
                    if public_platform_mode
                    else f"Kuota atau saldo akun {spec.label} habis atau dibatasi."
                ),
            ) from exc
        if "404" in lowered or "not_found" in lowered or ("model" in lowered and not public_platform_mode):
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail=f"Model '{clean_model}' tidak tersedia pada akun {spec.label} Anda.",
            ) from exc
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=(
                "Layanan AI bawaan platform belum dapat merespons saat ini. Silakan coba lagi."
                if public_platform_mode
                else f"Belum dapat terhubung ke {spec.label} dengan model {clean_model}. Periksa kunci akses dan kuota akun Anda."
            ),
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
        return GeminiRestChatClient(
            model=get_platform_gemini_model(),
            api_key=settings.GEMINI_API_KEY.strip(),
            temperature=temperature,
            timeout=max(timeout, 25),
            thinking_level=get_platform_gemini_thinking_level(),
            fallback_models=("gemini-flash-latest", "gemini-2.5-flash"),
        )
    return None


def _has_valid_custom_ai(store_id: int | None, db: Session | None = None) -> bool:
    conn = get_store_ai_connection_row(store_id, db)
    if conn and conn.encrypted_token and conn.channel_label in AI_PROVIDER_SPECS:
        return bool(decrypt_integration_token(conn.encrypted_token))
    return False


def is_store_ai_configured(store_id: int | None = None, db: Session | None = None) -> bool:
    if _has_valid_custom_ai(store_id, db):
        return True
    return is_valid_platform_gemini_key()


def require_store_ai_configured(store_id: int | None = None, db: Session | None = None) -> None:
    if not is_store_ai_configured(store_id, db):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Kecerdasan AI belum diatur. Pilih penyedia AI di Pengaturan Usaha terlebih dahulu.",
        )


def _resolve_store_user_id(db: Session, store_id: int | None) -> int | None:
    if not store_id:
        return None
    store = db.query(Store).filter(Store.id == store_id).first()
    return int(store.user_id) if store and getattr(store, "user_id", None) is not None else None


def get_platform_ai_quota_status(
    *,
    user_id: int | None = None,
    store_id: int | None = None,
    db: Session | None = None,
) -> tuple[int, int, int, datetime]:
    """Return (daily_limit, used_count, remaining_count, next_reset_utc) for an account."""
    limit = get_platform_daily_quota_limit()
    reset_at = get_next_wib_midnight_utc()
    today_wib = get_wib_today_str()

    owns_db = db is None
    session = db if db is not None else SessionLocal()
    try:
        resolved_uid = user_id if user_id is not None else _resolve_store_user_id(session, store_id)
        if resolved_uid is None:
            return limit, 0, limit, reset_at

        row = (
            session.query(PlatformAiDailyUsage)
            .filter(
                PlatformAiDailyUsage.user_id == resolved_uid,
                PlatformAiDailyUsage.usage_date_wib == today_wib,
            )
            .first()
        )
        used = max(0, int(row.used_count or 0)) if row else 0
        remaining = max(0, limit - used)
        return limit, used, remaining, reset_at
    finally:
        if owns_db:
            session.close()


def consume_platform_ai_quota_if_needed(
    *,
    store_id: int | None,
    user_id: int | None = None,
    db: Session,
    consume: bool = True,
) -> bool:
    """Enforce and consume 1 daily trial credit when using platform Gemini AI.

    Returns True if platform AI quota was checked/consumed, False if using store's own AI key.
    """
    if _has_valid_custom_ai(store_id, db):
        return False

    if not is_valid_platform_gemini_key():
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Kecerdasan AI belum diatur. Pilih penyedia AI di Pengaturan Usaha terlebih dahulu.",
        )

    limit = get_platform_daily_quota_limit()
    resolved_uid = user_id if user_id is not None else _resolve_store_user_id(db, store_id)
    if resolved_uid is None:
        return True

    today_wib = get_wib_today_str()
    query = db.query(PlatformAiDailyUsage).filter(
        PlatformAiDailyUsage.user_id == resolved_uid,
        PlatformAiDailyUsage.usage_date_wib == today_wib,
    )
    if hasattr(query, "with_for_update"):
        query = query.with_for_update()
    row = query.first()

    if row is None and consume:
        try:
            row = PlatformAiDailyUsage(
                user_id=resolved_uid,
                store_id=store_id,
                usage_date_wib=today_wib,
                used_count=0,
            )
            db.add(row)
            db.flush()
        except IntegrityError:
            db.rollback()
            row = (
                db.query(PlatformAiDailyUsage)
                .filter(
                    PlatformAiDailyUsage.user_id == resolved_uid,
                    PlatformAiDailyUsage.usage_date_wib == today_wib,
                )
                .with_for_update()
                .first()
            )

    current_used = max(0, int(row.used_count or 0)) if row else 0
    if current_used >= limit:
        quota_key = (resolved_uid, today_wib)
        if quota_key not in _QUOTA_PUSH_SENT_DAYS:
            _QUOTA_PUSH_SENT_DAYS.add(quota_key)
            trigger_push_notification_async(
                store_id=store_id,
                user_id=resolved_uid,
                pref_key="ai_quota_exhausted",
                title="Kuota Uji Coba AI Platform Habis",
                body=(
                    f"Kuota harian {limit}/{limit} telah terpakai. "
                    "Pasang kunci AI pribadi di Pengaturan atau tunggu reset pukul 00.00 WIB."
                ),
                url="/dashboard/pengaturan?tab=usaha&section=integrasi",
                tag=f"ai-quota-{today_wib}",
            )
        raise HTTPException(
            status_code=status.HTTP_429_TOO_MANY_REQUESTS,
            detail=(
                f"Kuota uji coba AI platform hari ini sudah habis ({limit}/{limit}). "
                "Kuota direset otomatis pukul 00:00 WIB, atau masukkan kunci akses AI pribadi di Pengaturan Usaha."
            ),
        )

    if consume and row is not None:
        new_used = current_used + 1
        row.used_count = new_used
        row.updated_at = utc_now()
        db.commit()
        if new_used >= limit:
            quota_key = (resolved_uid, today_wib)
            if quota_key not in _QUOTA_PUSH_SENT_DAYS:
                _QUOTA_PUSH_SENT_DAYS.add(quota_key)
                trigger_push_notification_async(
                    store_id=store_id,
                    user_id=resolved_uid,
                    pref_key="ai_quota_exhausted",
                    title="Kuota Uji Coba AI Platform Habis",
                    body=(
                        f"Kuota harian {limit}/{limit} baru saja habis. "
                        "Pasang kunci AI pribadi atau tunggu reset pukul 00.00 WIB."
                    ),
                    url="/dashboard/pengaturan?tab=usaha&section=integrasi",
                    tag=f"ai-quota-{today_wib}",
                )

    return True
