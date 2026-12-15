from datetime import datetime, timezone
from typing import Any

import httpx
from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy.orm import Session

from app.core.config import settings
from app.core.crypto import decrypt_integration_token, encrypt_integration_token
from app.core.database import get_db
from app.core.security import require_merchant
from app.models.models import AuditEvent, IntegrationConnection, Store, User
from app.schemas.integrations import (
    AiAgentIntegrationStatus,
    AiConnectRequest,
    AiDisconnectResponse,
    AiModelOption,
    AiModelsFetchRequest,
    AiModelsFetchResponse,
    AiProviderSpecResponse,
    AiTestResponse,
    DoitQrisIntegrationStatus,
    DoitQrisTestResponse,
    DoitQrisToggleRequest,
    IntegrationsOverviewResponse,
    PersonalQrisPayloadRequest,
    PersonalQrisPreviewResponse,
    PersonalQrisSummary,
    QrisModeSelectRequest,
    TelegramConnectRequest,
    TelegramDetectChannelRequest,
    TelegramDetectChannelResponse,
    TelegramDetectedChannel,
    TelegramDisconnectResponse,
    TelegramIntegrationStatus,
    TelegramTestResponse,
)
from app.services.ai_provider import (
    AI_PROVIDER_SPECS,
    fetch_provider_models,
    get_platform_ai_quota_status,
    get_platform_gemini_model,
    get_platform_gemini_thinking_level,
    is_valid_platform_gemini_key,
    mask_api_key,
    test_provider_connection,
)
from app.services.doit_payment import (
    get_platform_doit_credentials,
    test_platform_doit_connection,
)
from app.services.qris_emv import (
    QrisParseError,
    convert_static_qris_to_dynamic,
    parse_and_validate_qris,
)
from app.services.telegram import is_valid_telegram_env_config

router = APIRouter(prefix="/api/v1/integrations", tags=["Integrations"])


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


def _build_personal_qris_summary(store: Store) -> PersonalQrisSummary:
    if not store.personal_qris_payload:
        return PersonalQrisSummary(configured=False)
    meta = store.personal_qris_meta if isinstance(store.personal_qris_meta, dict) else {}
    return PersonalQrisSummary(
        configured=True,
        merchant_name=meta.get("merchant_name"),
        merchant_city=meta.get("merchant_city"),
        nmid=meta.get("nmid"),
        acquirer=meta.get("acquirer"),
        original_type=meta.get("original_type"),
    )


def _build_qris_status(store: Store) -> DoitQrisIntegrationStatus:
    creds = get_platform_doit_credentials()
    enabled_for_store = any("qris" in str(p).lower() for p in (store.ai_payment_methods or []))
    personal_summary = _build_personal_qris_summary(store)
    mode = "personal" if (store.qris_mode == "personal" and personal_summary.configured) else "platform"

    if mode == "personal":
        merchant_label = personal_summary.merchant_name or store.name
        detail = (
            f"QRIS pribadi ({merchant_label}) diubah otomatis menjadi QRIS dinamis dengan nominal terkunci. "
            "Verifikasi pembayaran dilakukan manual di daftar transaksi."
        )
    elif creds is None:
        detail = "Layanan pembayaran QRIS otomatis platform belum aktif. Anda tetap dapat memakai QRIS Pribadi UMKM."
    else:
        detail = "Pembayaran QRIS otomatis terpusat siap dipakai dan dipisahkan otomatis per nomor pesanan toko Anda."

    return DoitQrisIntegrationStatus(
        connected=creds is not None,
        enabled_for_store=enabled_for_store,
        mode=mode,
        environment=creds.environment if creds is not None else None,
        detail=detail,
        personal_qris=personal_summary,
    )


def _build_ai_provider_catalog() -> list[AiProviderSpecResponse]:
    return [
        AiProviderSpecResponse(
            id=spec.id,  # type: ignore[arg-type]
            label=spec.label,
            key_url=spec.key_url,
            default_model=spec.default_model,
            models=[AiModelOption(id=mid, label=mlabel) for mid, mlabel in spec.models],
        )
        for spec in AI_PROVIDER_SPECS.values()
    ]


def _build_ai_status(store: Store, db: Session) -> AiAgentIntegrationStatus:
    platform_available = is_valid_platform_gemini_key()
    quota_limit, quota_used, quota_remaining, quota_reset_at = get_platform_ai_quota_status(
        user_id=store.user_id,
        store_id=store.id,
        db=db,
    )
    conn = (
        db.query(IntegrationConnection)
        .filter(
            IntegrationConnection.store_id == store.id,
            IntegrationConnection.provider == "ai_agent",
            IntegrationConnection.is_connected.is_(True),
        )
        .first()
    )
    catalog = _build_ai_provider_catalog()

    if conn and conn.encrypted_token and conn.channel_label in AI_PROVIDER_SPECS:
        raw_key = decrypt_integration_token(conn.encrypted_token)
        if raw_key:
            spec = AI_PROVIDER_SPECS[conn.channel_label]
            return AiAgentIntegrationStatus(
                mode="custom",
                platform_available=platform_available,
                platform_model="",
                platform_quota_limit=quota_limit,
                platform_quota_used=quota_used,
                platform_quota_remaining=quota_remaining,
                platform_quota_reset_at=quota_reset_at,
                provider=spec.id,  # type: ignore[arg-type]
                provider_label=spec.label,
                model=(conn.channel_id or "").strip() or spec.default_model,
                masked_key=mask_api_key(raw_key),
                last_verified_at=conn.last_verified_at,
                available_providers=catalog,
            )

    return AiAgentIntegrationStatus(
        mode="platform",
        platform_available=platform_available,
        platform_model="",
        platform_quota_limit=quota_limit,
        platform_quota_used=quota_used,
        platform_quota_remaining=quota_remaining,
        platform_quota_reset_at=quota_reset_at,
        provider=None,
        provider_label=None,
        model=None,
        masked_key=None,
        last_verified_at=None,
        available_providers=catalog,
    )


@router.get("", response_model=IntegrationsOverviewResponse)
def get_integrations_overview(
    user: User = Depends(require_merchant),
    db: Session = Depends(get_db),
):
    store = _get_merchant_store(user, db)
    return IntegrationsOverviewResponse(
        telegram=_build_telegram_status(store, db),
        qris=_build_qris_status(store),
        ai=_build_ai_status(store, db),
    )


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

    current_payments = list(store.ai_payment_methods or [])
    if not any("qris" in str(p).lower() for p in current_payments):
        current_payments.append("QRIS")
        store.ai_payment_methods = current_payments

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


@router.post("/qris/toggle", response_model=DoitQrisIntegrationStatus)
def toggle_store_qris(
    payload: DoitQrisToggleRequest,
    user: User = Depends(require_merchant),
    db: Session = Depends(get_db),
):
    store = _get_merchant_store(user, db)
    creds = get_platform_doit_credentials()
    has_personal = bool(store.personal_qris_payload)
    mode = "personal" if (store.qris_mode == "personal" and has_personal) else "platform"

    if payload.enabled:
        if mode == "platform" and creds is None:
            if has_personal:
                store.qris_mode = "personal"
                mode = "personal"
            else:
                raise HTTPException(
                    status_code=status.HTTP_400_BAD_REQUEST,
                    detail="Aktifkan QRIS Pribadi UMKM atau tunggu layanan QRIS otomatis tersedia.",
                )
        elif mode == "personal" and not has_personal:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Masukkan kode atau gambar QRIS pribadi toko terlebih dahulu.",
            )

    current_methods = [str(p).strip() for p in (store.ai_payment_methods or []) if str(p).strip()]
    has_qris = any("qris" in m.lower() for m in current_methods)

    if payload.enabled and not has_qris:
        current_methods.append("QRIS")
        store.ai_payment_methods = current_methods
    elif not payload.enabled and has_qris:
        store.ai_payment_methods = [m for m in current_methods if "qris" not in m.lower()]

    _record_audit(
        db,
        store_id=store.id,
        actor_user_id=user.id,
        event_type="store_updated",
        summary=(
            f"Mengaktifkan pembayaran QRIS ({'pribadi manual' if mode == 'personal' else 'otomatis'}) di toko {store.name}"
            if payload.enabled
            else f"Menonaktifkan pembayaran QRIS di toko {store.name}"
        ),
        metadata={"provider": "personal_qris" if mode == "personal" else "doit_qris", "enabled_for_store": payload.enabled},
    )
    db.commit()
    db.refresh(store)
    return _build_qris_status(store)


@router.post("/qris/mode", response_model=DoitQrisIntegrationStatus)
def select_store_qris_mode(
    payload: QrisModeSelectRequest,
    user: User = Depends(require_merchant),
    db: Session = Depends(get_db),
):
    store = _get_merchant_store(user, db)
    creds = get_platform_doit_credentials()

    if payload.mode == "platform" and creds is None:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Pembayaran QRIS otomatis platform belum aktif di server.",
        )
    if payload.mode == "personal" and not store.personal_qris_payload:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Simpan data QRIS pribadi toko terlebih dahulu sebelum memilih mode ini.",
        )

    store.qris_mode = payload.mode
    _record_audit(
        db,
        store_id=store.id,
        actor_user_id=user.id,
        event_type="store_updated",
        summary=(
            f"Mengubah mode QRIS toko {store.name} ke QRIS Pribadi (Cek Manual)"
            if payload.mode == "personal"
            else f"Mengubah mode QRIS toko {store.name} ke QRIS Otomatis"
        ),
        metadata={"qris_mode": payload.mode},
    )
    db.commit()
    db.refresh(store)
    return _build_qris_status(store)


@router.post("/qris/personal/preview", response_model=PersonalQrisPreviewResponse)
def preview_personal_qris(
    payload: PersonalQrisPayloadRequest,
    user: User = Depends(require_merchant),
    db: Session = Depends(get_db),
):
    _get_merchant_store(user, db)
    try:
        parsed = parse_and_validate_qris(payload.qr_payload)
        sample_dynamic = convert_static_qris_to_dynamic(parsed.normalized_payload, 10000)
    except QrisParseError as exc:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(exc)) from exc

    return PersonalQrisPreviewResponse(
        valid=True,
        merchant_name=parsed.merchant_name,
        merchant_city=parsed.merchant_city,
        nmid=parsed.nmid,
        acquirer=parsed.acquirer,
        original_type=parsed.original_type,
        sample_dynamic_qr=sample_dynamic,
    )


@router.post("/qris/personal", response_model=DoitQrisIntegrationStatus)
def save_personal_qris(
    payload: PersonalQrisPayloadRequest,
    user: User = Depends(require_merchant),
    db: Session = Depends(get_db),
):
    store = _get_merchant_store(user, db)
    try:
        parsed = parse_and_validate_qris(payload.qr_payload)
        # Verify conversion works before storing
        convert_static_qris_to_dynamic(parsed.normalized_payload, 1000)
    except QrisParseError as exc:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(exc)) from exc

    store.personal_qris_payload = parsed.normalized_payload
    store.personal_qris_meta = {
        "merchant_name": parsed.merchant_name,
        "merchant_city": parsed.merchant_city,
        "nmid": parsed.nmid,
        "acquirer": parsed.acquirer,
        "original_type": parsed.original_type,
    }
    store.qris_mode = "personal"

    current_methods = [str(p).strip() for p in (store.ai_payment_methods or []) if str(p).strip()]
    if not any("qris" in m.lower() for m in current_methods):
        current_methods.append("QRIS")
        store.ai_payment_methods = current_methods

    _record_audit(
        db,
        store_id=store.id,
        actor_user_id=user.id,
        event_type="store_updated",
        summary=f"Menyimpan QRIS pribadi ({parsed.merchant_name}) untuk mode dinamis cek manual",
        metadata={
            "provider": "personal_qris",
            "merchant_name": parsed.merchant_name,
            "nmid": parsed.nmid,
            "original_type": parsed.original_type,
        },
    )
    db.commit()
    db.refresh(store)
    return _build_qris_status(store)


@router.delete("/qris/personal", response_model=DoitQrisIntegrationStatus)
def delete_personal_qris(
    user: User = Depends(require_merchant),
    db: Session = Depends(get_db),
):
    store = _get_merchant_store(user, db)
    creds = get_platform_doit_credentials()

    store.personal_qris_payload = None
    store.personal_qris_meta = {}
    if store.qris_mode == "personal":
        store.qris_mode = "platform"
        if creds is None:
            current_methods = [str(p).strip() for p in (store.ai_payment_methods or []) if str(p).strip()]
            store.ai_payment_methods = [m for m in current_methods if "qris" not in m.lower()]

    _record_audit(
        db,
        store_id=store.id,
        actor_user_id=user.id,
        event_type="integration_disconnected",
        summary=f"Menghapus data QRIS pribadi toko {store.name}",
        metadata={"provider": "personal_qris"},
    )
    db.commit()
    db.refresh(store)
    return _build_qris_status(store)


@router.post("/qris/test", response_model=DoitQrisTestResponse)
def test_qris_connection(
    user: User = Depends(require_merchant),
    db: Session = Depends(get_db),
):
    store = _get_merchant_store(user, db)
    ok, qris_enabled, env_name, detail = test_platform_doit_connection()
    now = datetime.now(timezone.utc)

    _record_audit(
        db,
        store_id=store.id,
        actor_user_id=user.id,
        event_type="integration_tested",
        summary="Uji koneksi pembayaran QRIS platform berhasil",
        metadata={"provider": "doit_qris", "environment": env_name, "qris_enabled": qris_enabled},
    )
    db.commit()

    return DoitQrisTestResponse(
        ok=ok,
        qris_enabled=qris_enabled,
        environment=env_name,
        detail=detail,
        verified_at=now,
    )


@router.post("/ai/models", response_model=AiModelsFetchResponse)
def list_ai_provider_models(
    payload: AiModelsFetchRequest,
    user: User = Depends(require_merchant),
    db: Session = Depends(get_db),
):
    store = _get_merchant_store(user, db)
    raw_key = (payload.api_key or "").strip()

    if not raw_key and payload.use_saved_key:
        conn = (
            db.query(IntegrationConnection)
            .filter(
                IntegrationConnection.store_id == store.id,
                IntegrationConnection.provider == "ai_agent",
                IntegrationConnection.is_connected.is_(True),
            )
            .first()
        )
        if conn and conn.channel_label == payload.provider and conn.encrypted_token:
            raw_key = decrypt_integration_token(conn.encrypted_token) or ""

    if not raw_key:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Masukkan kunci akses (API Key) terlebih dahulu.",
        )

    models = fetch_provider_models(payload.provider, raw_key)
    return AiModelsFetchResponse(
        provider=payload.provider,
        models=[AiModelOption(id=m["id"], label=m["label"]) for m in models],
    )


@router.post("/ai", response_model=AiAgentIntegrationStatus)
def connect_ai_provider(
    payload: AiConnectRequest,
    user: User = Depends(require_merchant),
    db: Session = Depends(get_db),
):
    store = _get_merchant_store(user, db)
    spec = AI_PROVIDER_SPECS[payload.provider]

    conn = (
        db.query(IntegrationConnection)
        .filter(
            IntegrationConnection.store_id == store.id,
            IntegrationConnection.provider == "ai_agent",
        )
        .first()
    )

    raw_key = (payload.api_key or "").strip()
    if not raw_key and payload.use_saved_key:
        if conn and conn.is_connected and conn.channel_label == payload.provider and conn.encrypted_token:
            raw_key = decrypt_integration_token(conn.encrypted_token) or ""

    if len(raw_key) < 10:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"Masukkan kunci akses {spec.label} yang valid.",
        )

    detail = test_provider_connection(
        provider=payload.provider,
        api_key=raw_key,
        model=payload.model,
    )
    now = datetime.now(timezone.utc)
    encrypted = encrypt_integration_token(raw_key)

    if conn is None:
        conn = IntegrationConnection(
            store_id=store.id,
            provider="ai_agent",
            is_connected=True,
            channel_label=payload.provider,
            channel_id=payload.model,
            encrypted_token=encrypted,
            last_verified_at=now,
        )
        db.add(conn)
    else:
        conn.is_connected = True
        conn.channel_label = payload.provider
        conn.channel_id = payload.model
        conn.encrypted_token = encrypted
        conn.last_verified_at = now
        conn.updated_at = now

    _record_audit(
        db,
        store_id=store.id,
        actor_user_id=user.id,
        event_type="integration_connected",
        summary=f"Menghubungkan Agen AI dengan {spec.label} ({payload.model})",
        metadata={"provider": payload.provider, "model": payload.model, "detail": detail},
    )
    db.commit()
    return _build_ai_status(store, db)


@router.post("/ai/test", response_model=AiTestResponse)
def test_active_ai_provider(
    user: User = Depends(require_merchant),
    db: Session = Depends(get_db),
):
    store = _get_merchant_store(user, db)
    conn = (
        db.query(IntegrationConnection)
        .filter(
            IntegrationConnection.store_id == store.id,
            IntegrationConnection.provider == "ai_agent",
            IntegrationConnection.is_connected.is_(True),
        )
        .first()
    )
    now = datetime.now(timezone.utc)

    if conn and conn.encrypted_token and conn.channel_label in AI_PROVIDER_SPECS:
        raw_key = decrypt_integration_token(conn.encrypted_token)
        if not raw_key:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Kunci akses AI tersimpan tidak terbaca. Silakan simpan ulang kunci Anda.",
            )
        spec = AI_PROVIDER_SPECS[conn.channel_label]
        chosen_model = (conn.channel_id or "").strip() or spec.default_model
        detail = test_provider_connection(
            provider=spec.id,
            api_key=raw_key,
            model=chosen_model,
        )
        conn.last_verified_at = now
        conn.updated_at = now
        mode: str = "custom"
        provider_name: str | None = spec.id
        model_name: str | None = chosen_model
    elif is_valid_platform_gemini_key():
        platform_model = get_platform_gemini_model()
        detail = test_provider_connection(
            provider="gemini",
            api_key=settings.GEMINI_API_KEY.strip(),
            model=platform_model,
            thinking_level=get_platform_gemini_thinking_level(),
            fallback_models=("gemini-flash-latest", "gemini-2.5-flash"),
            public_platform_mode=True,
        )
        mode = "platform"
        provider_name = None
        model_name = None
    else:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Belum ada penyedia AI yang aktif. Pilih salah satu dari Gemini, Claude, atau ChatGPT.",
        )

    _record_audit(
        db,
        store_id=store.id,
        actor_user_id=user.id,
        event_type="integration_tested",
        summary=(
            f"Uji koneksi Agen AI berhasil ({model_name})"
            if mode == "custom" and model_name
            else "Uji koneksi AI bawaan platform berhasil"
        ),
        metadata={"provider": provider_name, "model": model_name, "mode": mode},
    )
    db.commit()

    return AiTestResponse(
        ok=True,
        mode=mode,  # type: ignore[arg-type]
        provider=provider_name,
        model=model_name,
        verified_at=now,
        detail=detail,
    )


@router.delete("/ai", response_model=AiDisconnectResponse)
def disconnect_ai_provider(
    user: User = Depends(require_merchant),
    db: Session = Depends(get_db),
):
    store = _get_merchant_store(user, db)
    conn = (
        db.query(IntegrationConnection)
        .filter(
            IntegrationConnection.store_id == store.id,
            IntegrationConnection.provider == "ai_agent",
        )
        .first()
    )
    if conn:
        conn.is_connected = False
        conn.encrypted_token = None
        conn.channel_label = None
        conn.channel_id = None
        conn.last_verified_at = None
        conn.updated_at = datetime.now(timezone.utc)

    _record_audit(
        db,
        store_id=store.id,
        actor_user_id=user.id,
        event_type="integration_disconnected",
        summary="Melepas penyedia AI pribadi dan kembali ke pengaturan default",
        metadata={"provider": "ai_agent"},
    )
    db.commit()

    ai_status = _build_ai_status(store, db)
    return AiDisconnectResponse(
        disconnected=True,
        message=(
            "Penyedia AI pribadi dilepas. Agen kembali memakai AI bawaan platform."
            if ai_status.platform_available
            else "Penyedia AI pribadi berhasil dilepas."
        ),
        ai=ai_status,
    )
