import re
from urllib.parse import urlparse

import httpx
from sqlalchemy.orm import Session

from app.core.config import settings
from app.models.models import IntegrationConnection

_BOT_TOKEN_PATTERN = re.compile(r"bot\d+:[A-Za-z0-9_-]+")
_RAW_BOT_TOKEN_PATTERN = re.compile(r"^\d+:[A-Za-z0-9_-]{20,}$")
_PLACEHOLDER_VALUES = {
    "your_telegram_bot_token",
    "your_channel_id",
    "changeme",
    "none",
    "null",
}


def is_valid_telegram_env_config() -> bool:
    """Return True only when env fallback contains a real Telegram bot token and channel ID."""
    token = (settings.TELEGRAM_BOT_TOKEN or "").strip()
    channel = (settings.TELEGRAM_CHANNEL_ID or "").strip()
    if not token or not channel:
        return False
    if token.lower() in _PLACEHOLDER_VALUES or channel.lower() in _PLACEHOLDER_VALUES:
        return False
    return bool(_RAW_BOT_TOKEN_PATTERN.match(token))


def _sanitize_error(message: str, bot_token: str | None = None) -> str:
    """Remove any accidental bot token leakage from HTTP or API error messages."""
    sanitized = message or "Gagal menghubungi layanan Telegram."
    if bot_token:
        sanitized = sanitized.replace(bot_token, "[REDACTED]")
    sanitized = _BOT_TOKEN_PATTERN.sub("bot[REDACTED]", sanitized)
    return sanitized[:400]


def _decrypt_stored_token(encrypted_token: str | None) -> str | None:
    if not encrypted_token:
        return None
    try:
        from app.api.integrations import decrypt_integration_token

        token = decrypt_integration_token(encrypted_token)
        return token.strip() if token else None
    except Exception:
        return None


def _is_public_image_url(image_url: str | None) -> bool:
    if not image_url:
        return False
    parsed = urlparse(image_url)
    if parsed.scheme not in {"http", "https"} or not parsed.hostname:
        return False
    host = parsed.hostname.lower()
    if host in {"localhost", "127.0.0.1", "0.0.0.0", "minio"} or host.endswith(".local"):
        return False
    return True


def resolve_telegram_credentials(
    db: Session | None = None,
    store_id: int | None = None,
) -> tuple[str | None, str | None, str, str | None]:
    """Resolve Telegram bot token and channel_id.

    Checks per-store IntegrationConnection first, then falls back to environment variables.
    Never logs or exposes the raw bot token.
    """
    if db is not None and store_id is not None:
        conn = (
            db.query(IntegrationConnection)
            .filter(
                IntegrationConnection.store_id == store_id,
                IntegrationConnection.provider == "telegram",
                IntegrationConnection.is_connected.is_(True),
            )
            .first()
        )
        if conn and conn.encrypted_token and conn.channel_id:
            decrypted = _decrypt_stored_token(conn.encrypted_token)
            if decrypted:
                return decrypted, conn.channel_id, "store_integration", conn.channel_label

    if is_valid_telegram_env_config():
        return (
            settings.TELEGRAM_BOT_TOKEN.strip(),
            settings.TELEGRAM_CHANNEL_ID.strip(),
            "env_fallback",
            None,
        )

    return None, None, "none", None


def send_telegram_promo(
    caption: str,
    image_url: str | None = None,
    *,
    db: Session | None = None,
    store_id: int | None = None,
    bot_token: str | None = None,
    channel_id: str | None = None,
) -> dict:
    """Send a promotional post to the configured Telegram channel via Bot API.

    Uses per-store IntegrationConnection credentials first, falling back to env vars.
    Never logs or returns bot tokens.
    """
    channel_label: str | None = None
    if bot_token and channel_id:
        target_token = bot_token
        target_channel_id = channel_id
        source = "explicit"
    else:
        target_token, target_channel_id, source, channel_label = resolve_telegram_credentials(
            db=db,
            store_id=store_id,
        )

    if not target_token or not target_channel_id:
        return {
            "sent": False,
            "detail": "Koneksi Telegram belum dikonfigurasi. Hubungkan kanal Telegram di Pengaturan Usaha terlebih dahulu.",
            "source": source,
        }

    base_url = f"https://api.telegram.org/bot{target_token}"
    use_photo = _is_public_image_url(image_url)

    try:
        with httpx.Client(timeout=15.0) as client:
            if use_photo:
                resp = client.post(
                    f"{base_url}/sendPhoto",
                    json={
                        "chat_id": target_channel_id,
                        "photo": image_url,
                        "caption": caption,
                    },
                )
            else:
                resp = client.post(
                    f"{base_url}/sendMessage",
                    json={
                        "chat_id": target_channel_id,
                        "text": caption,
                    },
                )
    except httpx.TimeoutException:
        return {
            "sent": False,
            "detail": "Waktu koneksi ke Telegram habis. Silakan coba ulang nanti.",
            "source": source,
        }
    except httpx.HTTPError as exc:
        return {
            "sent": False,
            "detail": _sanitize_error(f"Gagal mengirim ke Telegram: {exc}", target_token),
            "source": source,
        }

    if resp.status_code >= 400:
        detail = resp.text
        try:
            body = resp.json()
            if isinstance(body, dict) and body.get("description"):
                detail = str(body["description"])
        except Exception:
            pass
        return {
            "sent": False,
            "detail": _sanitize_error(detail, target_token),
            "status_code": resp.status_code,
            "source": source,
        }

    try:
        result = resp.json().get("result", {})
    except Exception:
        result = {}

    message_id = result.get("message_id")
    chat_info = result.get("chat") or {}
    chat_username = chat_info.get("username")
    message_url = f"https://t.me/{chat_username}/{message_id}" if (chat_username and message_id) else None

    return {
        "sent": True,
        "message_id": message_id,
        "telegram_response": message_id,
        "channel_id": target_channel_id,
        "channel_label": channel_label or chat_info.get("title"),
        "message_url": message_url,
        "source": source,
    }
