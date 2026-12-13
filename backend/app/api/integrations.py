import base64
import hashlib
import hmac
import secrets
from datetime import datetime, timezone
from typing import Any

import httpx
from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy.orm import Session

from app.core.config import settings
from app.core.database import get_db
from app.core.security import require_merchant
from app.models.models import AuditEvent, IntegrationConnection, Store, User
from app.schemas.integrations import (
    IntegrationsOverviewResponse,
    TelegramConnectRequest,
    TelegramDetectChannelRequest,
    TelegramDetectChannelResponse,
    TelegramDetectedChannel,
    TelegramDisconnectResponse,
    TelegramIntegrationStatus,
    TelegramTestResponse,
)
from app.services.telegram import is_valid_telegram_env_config

router = APIRouter(prefix="/api/v1/integrations", tags=["Integrations"])

_TOKEN_PREFIX = "v1:"


def _derive_key_material(secret: str) -> tuple[bytes, bytes]:
    enc_key = hashlib.sha256(f"pranatara-enc:{secret}".encode("utf-8")).digest()
    mac_key = hashlib.sha256(f"pranatara-mac:{secret}".encode("utf-8")).digest()
    return enc_key, mac_key


def _keystream(enc_key: bytes, nonce: bytes, length: int) -> bytes:
    out = bytearray()
    counter = 0
    while len(out) < length:
        block = hashlib.sha256(enc_key + nonce + counter.to_bytes(4, "big")).digest()
        out.extend(block)
        counter += 1
    return bytes(out[:length])


def encrypt_integration_token(plain_token: str) -> str:
    """Encrypt an integration secret using an authenticated SHA-256 keystream."""
    enc_key, mac_key = _derive_key_material(settings.JWT_SECRET)
    nonce = secrets.token_bytes(16)
    plaintext = plain_token.encode("utf-8")
    stream = _keystream(enc_key, nonce, len(plaintext))
    ciphertext = bytes(a ^ b for a, b in zip(plaintext, stream))
    tag = hmac.new(mac_key, nonce + ciphertext, hashlib.sha256).digest()
    blob = base64.urlsafe_b64encode(nonce + tag + ciphertext).decode("ascii")
    return f"{_TOKEN_PREFIX}{blob}"


def decrypt_integration_token(encrypted_token: str) -> str:
    """Decrypt a stored integration token. Never log the return value."""
    if not encrypted_token:
        return ""
    if not encrypted_token.startswith(_TOKEN_PREFIX):
        # Fallback if a legacy base64-encoded value exists
        try:
            return base64.urlsafe_b64decode(encrypted_token.encode("ascii")).decode("utf-8")
        except Exception as exc:
            raise ValueError("Format token terenkripsi tidak valid.") from exc

    raw = base64.urlsafe_b64decode(encrypted_token[len(_TOKEN_PREFIX) :].encode("ascii"))
    if len(raw) < 48:
        raise ValueError("Data token terenkripsi rusak.")
    nonce = raw[:16]
    tag = raw[16:48]
    ciphertext = raw[48:]

    enc_key, mac_key = _derive_key_material(settings.JWT_SECRET)
    expected_tag = hmac.new(mac_key, nonce + ciphertext, hashlib.sha256).digest()
    if not hmac.compare_digest(tag, expected_tag):
        raise ValueError("Verifikasi integritas token gagal.")

    stream = _keystream(enc_key, nonce, len(ciphertext))
    plaintext = bytes(a ^ b for a, b in zip(ciphertext, stream))
    return plaintext.decode("utf-8")


def _get_merchant_store(user: User, db: Session) -> Store:
    store = db.query(Store).filter(Store.user_id == user.id).first()
    if not store:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Toko belum dibuat. Silakan selesaikan onboarding terlebih dahulu.",
        )
    return store


def _record_audit(
    db: Session,
    *,
    store_id: int,
    actor_user_id: int | None,
    event_type: str,
    summary: str,
    metadata: dict[str, Any] | None = None,
) -> None:
    db.add(
        AuditEvent(
            store_id=store_id,
            actor_user_id=actor_user_id,
            event_type=event_type,
            entity_type="integration",
            entity_id="telegram",
            summary=summary[:300],
            metadata_json=metadata or {},
        )
    )


def _sanitize_telegram_error(text: str, token: str) -> str:
    safe = (text or "").replace(token, "[REDACTED]")
    return safe[:200]


def _verify_telegram_credentials(bot_token: str, channel_id: str) -> tuple[str | None, str | None]:
    """Verify bot token via getMe and channel access via getChat. Returns (bot_username, chat_title)."""
    base_url = f"https://api.telegram.org/bot{bot_token}"
    try:
        with httpx.Client(timeout=10.0) as client:
            me_resp = client.get(f"{base_url}/getMe")
            if me_resp.status_code == 401 or me_resp.status_code == 404:
                raise HTTPException(
                    status_code=status.HTTP_400_BAD_REQUEST,
                    detail="Token bot Telegram tidak valid. Periksa kembali token dari BotFather.",
                )
            if me_resp.status_code >= 400:
                raise HTTPException(
                    status_code=status.HTTP_400_BAD_REQUEST,
                    detail="Gagal memverifikasi bot Telegram. Pastikan token benar.",
                )
            me_data = me_resp.json()
            if not me_data.get("ok"):
                raise HTTPException(
                    status_code=status.HTTP_400_BAD_REQUEST,
                    detail="Token bot Telegram ditolak oleh server Telegram.",
                )
            bot_username = me_data.get("result", {}).get("username")

            chat_resp = client.get(f"{base_url}/getChat", params={"chat_id": channel_id})
            if chat_resp.status_code >= 400:
                raise HTTPException(
                    status_code=status.HTTP_400_BAD_REQUEST,
                    detail="Channel atau chat ID tidak ditemukan, atau bot belum ditambahkan ke channel tersebut.",
                )
            chat_data = chat_resp.json()
            if not chat_data.get("ok"):
                raise HTTPException(
                    status_code=status.HTTP_400_BAD_REQUEST,
                    detail="Channel Telegram tidak dapat diakses oleh bot.",
                )
            chat_result = chat_data.get("result", {})
            chat_title = chat_result.get("title") or chat_result.get("username")
            return bot_username, chat_title
    except HTTPException:
        raise
    except httpx.TimeoutException as exc:
        raise HTTPException(
            status_code=status.HTTP_504_GATEWAY_TIMEOUT,
            detail="Koneksi ke server Telegram kehabisan waktu. Silakan coba lagi.",
        ) from exc
    except httpx.RequestError as exc:
        raise HTTPException(
            status_code=status.HTTP_502_BAD_GATEWAY,
            detail="Tidak dapat menghubungi server Telegram saat ini. Periksa koneksi jaringan.",
        ) from exc


def _build_telegram_status(store: Store, db: Session) -> TelegramIntegrationStatus:
    conn = (
        db.query(IntegrationConnection)
        .filter(
            IntegrationConnection.store_id == store.id,
            IntegrationConnection.provider == "telegram",
        )
        .first()
    )
    if conn and conn.is_connected:
        return TelegramIntegrationStatus(
            connected=True,
            channel_label=conn.channel_label,
            channel_id=conn.channel_id,
            last_verified_at=conn.last_verified_at,
            source="store",
        )

    if is_valid_telegram_env_config():
        return TelegramIntegrationStatus(
            connected=True,
            channel_label="Kanal Bawaan Sistem",
            channel_id=settings.TELEGRAM_CHANNEL_ID.strip(),
            last_verified_at=None,
            source="env",
        )

    return TelegramIntegrationStatus(
        connected=False,
        channel_label=None,
        channel_id=None,
        last_verified_at=None,
        source=None,
    )


@router.get("", response_model=IntegrationsOverviewResponse)
def get_integrations_overview(
    user: User = Depends(require_merchant),
    db: Session = Depends(get_db),
):
    store = _get_merchant_store(user, db)
    return IntegrationsOverviewResponse(telegram=_build_telegram_status(store, db))


@router.post("/telegram/detect-channel", response_model=TelegramDetectChannelResponse)
def detect_telegram_channels(
    payload: TelegramDetectChannelRequest,
    user: User = Depends(require_merchant),
    db: Session = Depends(get_db),
):
    _get_merchant_store(user, db)
    base_url = f"https://api.telegram.org/bot{payload.bot_token}"
    try:
        with httpx.Client(timeout=10.0) as client:
            me_resp = client.get(f"{base_url}/getMe")
            if me_resp.status_code >= 400 or not me_resp.json().get("ok"):
                raise HTTPException(
                    status_code=status.HTTP_400_BAD_REQUEST,
                    detail="Token bot Telegram tidak valid. Periksa kembali token dari BotFather.",
                )
            me_result = me_resp.json().get("result", {})
            bot_username = me_result.get("username")
            bot_name = me_result.get("first_name")

            updates_resp = client.get(f"{base_url}/getUpdates", params={"limit": 50})
            if updates_resp.status_code >= 400 or not updates_resp.json().get("ok"):
                return TelegramDetectChannelResponse(
                    bot_username=bot_username,
                    bot_name=bot_name,
                    channels=[],
                )
            updates = updates_resp.json().get("result", [])
    except HTTPException:
        raise
    except httpx.TimeoutException as exc:
        raise HTTPException(
            status_code=status.HTTP_504_GATEWAY_TIMEOUT,
            detail="Koneksi ke server Telegram kehabisan waktu. Silakan coba lagi.",
        ) from exc
    except httpx.RequestError as exc:
        raise HTTPException(
            status_code=status.HTTP_502_BAD_GATEWAY,
            detail="Tidak dapat menghubungi server Telegram saat ini. Periksa koneksi jaringan.",
        ) from exc

    seen_ids: set[str] = set()
    channels: list[TelegramDetectedChannel] = []
    for upd in reversed(updates):
        if not isinstance(upd, dict):
            continue
        for key in ("my_chat_member", "channel_post", "edited_channel_post", "message", "edited_message"):
            entry = upd.get(key)
            if not isinstance(entry, dict):
                continue
            chat = entry.get("chat")
            if not isinstance(chat, dict):
                continue
            chat_type = str(chat.get("type") or "")
            if chat_type not in {"channel", "supergroup", "group"}:
                continue
            chat_id = str(chat.get("id") or "").strip()
            if not chat_id or chat_id in seen_ids:
                continue
            seen_ids.add(chat_id)
            username = chat.get("username")
            title = str(chat.get("title") or (f"@{username}" if username else chat_id))
            channels.append(
                TelegramDetectedChannel(
                    id=chat_id,
                    title=title,
                    username=username,
                    type=chat_type,
                )
            )

    return TelegramDetectChannelResponse(
        bot_username=bot_username,
        bot_name=bot_name,
        channels=channels,
    )


@router.post("/telegram/connect", response_model=TelegramIntegrationStatus)
def connect_telegram(
    payload: TelegramConnectRequest,
    user: User = Depends(require_merchant),
    db: Session = Depends(get_db),
):
    store = _get_merchant_store(user, db)
    bot_username, chat_title = _verify_telegram_credentials(payload.bot_token, payload.channel_id)

    now = datetime.now(timezone.utc)
    resolved_label = payload.channel_label or chat_title or (f"@{bot_username}" if bot_username else payload.channel_id)
    encrypted = encrypt_integration_token(payload.bot_token)

    conn = (
        db.query(IntegrationConnection)
        .filter(
            IntegrationConnection.store_id == store.id,
            IntegrationConnection.provider == "telegram",
        )
        .first()
    )
    if not conn:
        conn = IntegrationConnection(
            store_id=store.id,
            provider="telegram",
        )
        db.add(conn)

    conn.is_connected = True
    conn.channel_label = resolved_label
    conn.channel_id = payload.channel_id
    conn.encrypted_token = encrypted
    conn.last_verified_at = now
    conn.updated_at = now

    _record_audit(
        db,
        store_id=store.id,
        actor_user_id=user.id,
        event_type="integration_connected",
        summary=f"Menghubungkan kanal Telegram '{resolved_label}'",
        metadata={
            "provider": "telegram",
            "channel_id": payload.channel_id,
            "channel_label": resolved_label,
        },
    )
    db.commit()
    db.refresh(conn)

    return TelegramIntegrationStatus(
        connected=True,
        channel_label=conn.channel_label,
        channel_id=conn.channel_id,
        last_verified_at=conn.last_verified_at,
        source="store",
    )


@router.post("/telegram/test", response_model=TelegramTestResponse)
def test_telegram_connection(
    user: User = Depends(require_merchant),
    db: Session = Depends(get_db),
):
    store = _get_merchant_store(user, db)
    conn = (
        db.query(IntegrationConnection)
        .filter(
            IntegrationConnection.store_id == store.id,
            IntegrationConnection.provider == "telegram",
            IntegrationConnection.is_connected.is_(True),
        )
        .first()
    )

    bot_token: str | None = None
    channel_id: str | None = None
    if conn and conn.encrypted_token and conn.channel_id:
        try:
            bot_token = decrypt_integration_token(conn.encrypted_token)
            channel_id = conn.channel_id
        except ValueError as exc:
            raise HTTPException(
                status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
                detail="Kredensial Telegram tersimpan tidak dapat dibaca. Silakan hubungkan ulang.",
            ) from exc
    elif is_valid_telegram_env_config():
        bot_token = settings.TELEGRAM_BOT_TOKEN.strip()
        channel_id = settings.TELEGRAM_CHANNEL_ID.strip()

    if not bot_token or not channel_id:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Kanal Telegram belum terhubung. Silakan simpan koneksi terlebih dahulu.",
        )

    base_url = f"https://api.telegram.org/bot{bot_token}"
    test_text = (
        f"Tes koneksi Pranatara berhasil untuk toko {store.name}.\n"
        "Kanal ini siap menerima promosi setelah Anda menyetujuinya."
    )

    try:
        with httpx.Client(timeout=15.0) as client:
            resp = client.post(
                f"{base_url}/sendMessage",
                json={"chat_id": channel_id, "text": test_text},
            )
    except httpx.TimeoutException as exc:
        raise HTTPException(
            status_code=status.HTTP_504_GATEWAY_TIMEOUT,
            detail="Pengiriman pesan uji ke Telegram kehabisan waktu.",
        ) from exc
    except httpx.RequestError as exc:
        raise HTTPException(
            status_code=status.HTTP_502_BAD_GATEWAY,
            detail="Tidak dapat menghubungi server Telegram saat mengirim pesan uji.",
        ) from exc

    if resp.status_code >= 400:
        safe_err = _sanitize_telegram_error(resp.text, bot_token)
        _record_audit(
            db,
            store_id=store.id,
            actor_user_id=user.id,
            event_type="integration_test_failed",
            summary="Uji koneksi Telegram gagal",
            metadata={"provider": "telegram", "channel_id": channel_id, "status_code": resp.status_code},
        )
        db.commit()
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"Telegram menolak pesan uji. Pastikan bot adalah admin channel. ({safe_err})",
        )

    body = resp.json()
    message_id = body.get("result", {}).get("message_id")
    now = datetime.now(timezone.utc)
    if conn:
        conn.last_verified_at = now
        conn.updated_at = now

    _record_audit(
        db,
        store_id=store.id,
        actor_user_id=user.id,
        event_type="integration_tested",
        summary="Uji koneksi kanal Telegram berhasil",
        metadata={"provider": "telegram", "channel_id": channel_id, "message_id": message_id},
    )
    db.commit()

    return TelegramTestResponse(
        sent=True,
        message_id=message_id,
        channel_id=channel_id,
        verified_at=now,
        detail="Pesan uji berhasil dikirim ke kanal Telegram.",
    )


@router.delete("/telegram", response_model=TelegramDisconnectResponse)
def disconnect_telegram(
    user: User = Depends(require_merchant),
    db: Session = Depends(get_db),
):
    store = _get_merchant_store(user, db)
    conn = (
        db.query(IntegrationConnection)
        .filter(
            IntegrationConnection.store_id == store.id,
            IntegrationConnection.provider == "telegram",
        )
        .first()
    )
    if conn:
        conn.is_connected = False
        conn.encrypted_token = None
        conn.channel_id = None
        conn.channel_label = None
        conn.last_verified_at = None
        conn.updated_at = datetime.now(timezone.utc)

    _record_audit(
        db,
        store_id=store.id,
        actor_user_id=user.id,
        event_type="integration_disconnected",
        summary="Memutuskan koneksi kanal Telegram",
        metadata={"provider": "telegram"},
    )
    db.commit()

    return TelegramDisconnectResponse(
        disconnected=True,
        message="Koneksi Telegram berhasil diputuskan.",
    )
