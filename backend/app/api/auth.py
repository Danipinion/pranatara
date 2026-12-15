import logging
import math
import secrets
from datetime import datetime, timedelta, timezone

from fastapi import APIRouter, Depends, File, HTTPException, Request, UploadFile, status
from google.auth.transport import requests as google_requests
from google.oauth2 import id_token as google_id_token
from sqlalchemy import or_
from sqlalchemy.orm import Session

from app.core.config import settings
from app.core.database import get_db
from app.core.security import (
    create_access_token,
    generate_refresh_token,
    get_current_session,
    get_current_user,
    hash_password,
    hash_token,
    resolve_inactivity_timeout_minutes,
    verify_password,
)
from app.models.models import AuditEvent, EmailOTP, User, UserSession
from app.services.web_push import trigger_push_notification_async
from app.schemas.auth import (
    ChangePasswordRequest,
    ChangePasswordResponse,
    GoogleAuthRequest,
    LoginRequest,
    OTPChallengeResponse,
    OTPChallengeStatusResponse,
    RefreshRequest,
    RegisterRequest,
    ResendOTPRequest,
    SecurityPreferencesUpdateRequest,
    SessionResponse,
    TokenResponse,
    UserResponse,
    UserUpdateRequest,
    VerifyOTPRequest,
)
from app.services.email import send_otp_email
from app.services.storage import (
    delete_minio_object_by_url,
    upload_user_avatar,
    validate_image_upload,
)

logger = logging.getLogger(__name__)
router = APIRouter(prefix="/api/v1/auth", tags=["Auth"])


def _format_device_name(raw_user_agent: str | None) -> str:
    ua = (raw_user_agent or "").strip()
    if not ua or ua == "Unknown Device":
        return "Perangkat Browser"

    lower = ua.lower()
    # Preserve already formatted friendly device labels (e.g. "Chrome di Linux")
    if "mozilla/" not in lower and "applewebkit/" not in lower and "gecko/" not in lower and " di " in lower:
        return ua[:120]

    browser = None
    if "edg/" in lower or "edge/" in lower:
        browser = "Edge"
    elif "opr/" in lower or "opera" in lower:
        browser = "Opera"
    elif "samsungbrowser" in lower:
        browser = "Samsung Internet"
    elif "brave" in lower:
        browser = "Brave"
    elif "vivaldi" in lower:
        browser = "Vivaldi"
    elif "firefox/" in lower or "fxios/" in lower:
        browser = "Firefox"
    elif "chrome/" in lower or "crios/" in lower:
        browser = "Chrome"
    elif "safari/" in lower:
        browser = "Safari"
    elif any(client in lower for client in ("curl/", "python", "postman", "insomnia", "httpie", "okhttp")):
        browser = "Aplikasi Eksternal"

    os_name = None
    if "iphone" in lower:
        os_name = "iPhone"
    elif "ipad" in lower:
        os_name = "iPad"
    elif "android" in lower:
        os_name = "Android"
    elif "windows" in lower:
        os_name = "Windows"
    elif "macintosh" in lower or "mac os x" in lower:
        os_name = "macOS"
    elif "cros" in lower:
        os_name = "Chromebook"
    elif "linux" in lower:
        os_name = "Linux"

    if browser and os_name:
        return f"{browser} di {os_name}"
    if browser:
        return browser
    if os_name:
        return f"Browser di {os_name}"
    return "Perangkat Browser"


def _extract_client_meta(request: Request) -> tuple[str, str]:
    raw_ua = request.headers.get("user-agent", "Unknown Device")
    device_info = _format_device_name(raw_ua)[:255]
    forwarded = request.headers.get("x-forwarded-for")
    ip_address = (
        forwarded.split(",")[0].strip()
        if forwarded
        else (request.client.host if request.client else "unknown")
    )
    return device_info, ip_address[:64]


def _record_user_audit(
    db: Session,
    user: User | None,
    *,
    event_type: str,
    entity_type: str,
    entity_id: str | None,
    summary: str,
    metadata: dict | None = None,
) -> None:
    if not user or not user.stores:
        return
    db.add(
        AuditEvent(
            store_id=user.stores[0].id,
            actor_user_id=user.id,
            event_type=event_type,
            entity_type=entity_type,
            entity_id=entity_id,
            summary=summary,
            metadata_json=metadata or {},
        )
    )


def _create_session_tokens(db: Session, user: User, request: Request) -> TokenResponse:
    device_info, ip_address = _extract_client_meta(request)
    raw_refresh = generate_refresh_token()
    now = datetime.now(timezone.utc)

    active_sessions = (
        db.query(UserSession)
        .filter(UserSession.user_id == user.id, UserSession.is_revoked.is_(False))
        .order_by(UserSession.last_active_at.desc())
        .all()
    )
    matching_sessions = [
        s
        for s in active_sessions
        if _format_device_name(s.device_info) == device_info and s.ip_address == ip_address
    ]

    if matching_sessions:
        session = matching_sessions[0]
        session.refresh_token_hash = hash_token(raw_refresh)
        session.device_info = device_info
        session.login_at = now
        session.last_active_at = now
        for extra in matching_sessions[1:]:
            extra.is_revoked = True
    else:
        session = UserSession(
            user_id=user.id,
            refresh_token_hash=hash_token(raw_refresh),
            device_info=device_info,
            ip_address=ip_address,
            login_at=now,
            last_active_at=now,
        )
        db.add(session)

    db.flush()
    _record_user_audit(
        db,
        user,
        event_type="auth_login",
        entity_type="session",
        entity_id=str(session.id),
        summary=f"Masuk ke akun dari {device_info} (IP {ip_address}).",
        metadata={"device_info": device_info, "ip_address": ip_address},
    )
    db.commit()
    db.refresh(session)

    if not matching_sessions and len(active_sessions) > 0:
        trigger_push_notification_async(
            user_id=user.id,
            pref_key="security_alert",
            title="Login dari Perangkat Baru",
            body=f"Akun Anda masuk dari {device_info} (IP {ip_address}).",
            url="/dashboard/pengaturan?tab=profil&section=keamanan",
            tag=f"login-device-{session.id}",
        )

    access_token = create_access_token(user_id=user.id, session_id=session.id)
    return TokenResponse(
        access_token=access_token,
        refresh_token=raw_refresh,
        expires_in_minutes=settings.ACCESS_TOKEN_EXPIRE_MINUTES,
        session_id=session.id,
    )


def _mask_email(email: str) -> str:
    local, _, domain = email.partition("@")
    if len(local) <= 2:
        masked_local = local[0] + "*" * max(len(local) - 1, 1)
    else:
        masked_local = local[:2] + "*" * max(len(local) - 2, 2)
    return f"{masked_local}@{domain}" if domain else masked_local


def _issue_email_otp(db: Session, user: User, purpose: str) -> OTPChallengeResponse:
    # Invalidate previous unused OTPs for this user and purpose
    (
        db.query(EmailOTP)
        .filter(
            EmailOTP.user_id == user.id,
            EmailOTP.purpose == purpose,
            EmailOTP.is_used.is_(False),
        )
        .update({"is_used": True})
    )

    challenge_id = secrets.token_urlsafe(32)
    code = f"{secrets.randbelow(1_000_000):06d}"
    expires_at = datetime.now(timezone.utc) + timedelta(minutes=settings.OTP_EXPIRE_MINUTES)
    otp_record = EmailOTP(
        challenge_id=challenge_id,
        user_id=user.id,
        otp_hash=hash_token(code),
        purpose=purpose,
        expires_at=expires_at,
    )
    db.add(otp_record)
    db.commit()

    try:
        send_otp_email(to_email=user.email, code=code, purpose=purpose)
    except Exception as exc:
        logger.exception("Failed sending OTP email to %s", user.email)
        raise HTTPException(
            status_code=status.HTTP_502_BAD_GATEWAY,
            detail="Gagal mengirim kode verifikasi ke email. Silakan coba lagi sebentar.",
        ) from exc

    masked = _mask_email(user.email)
    return OTPChallengeResponse(
        requires_otp=True,
        challenge_id=challenge_id,
        masked_email=masked,
        purpose="register" if purpose == "register" else "login",
        expires_in_minutes=settings.OTP_EXPIRE_MINUTES,
        message=f"Kode OTP 6 digit telah dikirim ke {masked}.",
    )


@router.post("/register", response_model=OTPChallengeResponse, status_code=status.HTTP_201_CREATED)
def register(payload: RegisterRequest, db: Session = Depends(get_db)):
    existing = (
        db.query(User)
        .filter(or_(User.email == payload.email, User.username == payload.username))
        .first()
    )
    if existing:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Email atau username sudah terdaftar.",
        )

    user = User(
        email=payload.email,
        username=payload.username,
        role=payload.role,
        phone_number=payload.phone_number,
        hashed_password=hash_password(payload.password),
        is_verified=False,
    )
    db.add(user)
    db.commit()
    db.refresh(user)
    return _issue_email_otp(db, user, purpose="register")


@router.post("/login", response_model=OTPChallengeResponse | TokenResponse)
def login(payload: LoginRequest, request: Request, db: Session = Depends(get_db)):
    user = (
        db.query(User)
        .filter(or_(User.username == payload.identifier, User.email == payload.identifier))
        .first()
    )
    now = datetime.now(timezone.utc)

    if user and user.locked_until:
        locked_until = user.locked_until
        if locked_until.tzinfo is None:
            locked_until = locked_until.replace(tzinfo=timezone.utc)
        if now < locked_until:
            wait_mins = max(1, math.ceil((locked_until - now).total_seconds() / 60))
            raise HTTPException(
                status_code=status.HTTP_429_TOO_MANY_REQUESTS,
                detail=f"Terlalu banyak percobaan masuk yang gagal. Silakan coba lagi dalam {wait_mins} menit.",
            )
        user.locked_until = None
        user.failed_login_attempts = 0

    if not user or not user.hashed_password or not verify_password(payload.password, user.hashed_password):
        if user:
            user.failed_login_attempts = (user.failed_login_attempts or 0) + 1
            if user.failed_login_attempts >= settings.MAX_FAILED_LOGIN_ATTEMPTS:
                user.locked_until = now + timedelta(minutes=settings.LOGIN_LOCKOUT_MINUTES)
                _record_user_audit(
                    db,
                    user,
                    event_type="auth_login_locked",
                    entity_type="user",
                    entity_id=str(user.id),
                    summary=f"Akses masuk dikunci sementara selama {settings.LOGIN_LOCKOUT_MINUTES} menit setelah {settings.MAX_FAILED_LOGIN_ATTEMPTS} kali kata sandi salah.",
                )
                db.commit()
                trigger_push_notification_async(
                    user_id=user.id,
                    pref_key="security_alert",
                    title="Keamanan: Akses Masuk Dijeda",
                    body=f"Terjadi {settings.MAX_FAILED_LOGIN_ATTEMPTS} percobaan kata sandi salah pada akun Anda.",
                    url="/dashboard/pengaturan?tab=profil&section=keamanan",
                    tag=f"lockout-{user.id}",
                )
                raise HTTPException(
                    status_code=status.HTTP_429_TOO_MANY_REQUESTS,
                    detail=f"Terlalu banyak percobaan masuk yang gagal. Akun dijeda sementara selama {settings.LOGIN_LOCKOUT_MINUTES} menit.",
                )
            db.commit()
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Username, email, atau kata sandi salah.",
        )

    user.failed_login_attempts = 0
    user.locked_until = None
    db.commit()

    if not user.require_login_otp and user.is_verified:
        return _create_session_tokens(db, user, request)
    return _issue_email_otp(db, user, purpose="login")


@router.get("/otp-challenge/{challenge_id}", response_model=OTPChallengeStatusResponse)
def get_otp_challenge(challenge_id: str, db: Session = Depends(get_db)):
    otp = db.query(EmailOTP).filter(EmailOTP.challenge_id == challenge_id).first()
    if not otp or otp.is_used:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Sesi verifikasi OTP tidak valid atau sudah digunakan.",
        )

    now = datetime.now(timezone.utc)
    expires_at = otp.expires_at
    if expires_at.tzinfo is None:
        expires_at = expires_at.replace(tzinfo=timezone.utc)

    if now > expires_at:
        otp.is_used = True
        db.commit()
        raise HTTPException(
            status_code=status.HTTP_410_GONE,
            detail="Sesi verifikasi OTP sudah kedaluwarsa. Silakan ulangi proses masuk atau daftar.",
        )

    user = db.query(User).filter(User.id == otp.user_id).first()
    if not user:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Akun tidak ditemukan.")

    return OTPChallengeStatusResponse(
        valid=True,
        challenge_id=otp.challenge_id,
        masked_email=_mask_email(user.email),
        purpose="register" if otp.purpose == "register" else "login",
        expires_at=expires_at,
    )


@router.post("/verify-otp", response_model=TokenResponse)
def verify_otp(payload: VerifyOTPRequest, request: Request, db: Session = Depends(get_db)):
    otp = (
        db.query(EmailOTP)
        .filter(EmailOTP.challenge_id == payload.challenge_id, EmailOTP.is_used.is_(False))
        .first()
    )
    if not otp:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Sesi verifikasi OTP tidak valid atau sudah digunakan.",
        )

    now = datetime.now(timezone.utc)
    expires_at = otp.expires_at
    if expires_at.tzinfo is None:
        expires_at = expires_at.replace(tzinfo=timezone.utc)

    if now > expires_at:
        otp.is_used = True
        db.commit()
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Kode OTP sudah kedaluwarsa. Silakan kirim ulang kode.",
        )

    if otp.otp_hash != hash_token(payload.code):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Kode OTP salah. Pastikan menggunakan kode terbaru dari sesi ini.",
        )

    user = db.query(User).filter(User.id == otp.user_id).first()
    if not user:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Akun tidak ditemukan.")

    otp.is_used = True
    user.is_verified = True
    db.commit()
    return _create_session_tokens(db, user, request)


@router.post("/resend-otp", response_model=OTPChallengeResponse)
def resend_otp(payload: ResendOTPRequest, db: Session = Depends(get_db)):
    otp = db.query(EmailOTP).filter(EmailOTP.challenge_id == payload.challenge_id).first()
    if not otp:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Sesi verifikasi OTP tidak ditemukan.",
        )
    user = db.query(User).filter(User.id == otp.user_id).first()
    if not user:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Akun tidak ditemukan.")
    return _issue_email_otp(db, user, purpose=otp.purpose)


@router.post("/google", response_model=TokenResponse)
def google_auth(payload: GoogleAuthRequest, request: Request, db: Session = Depends(get_db)):
    if not settings.GOOGLE_CLIENT_ID:
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail="GOOGLE_CLIENT_ID belum dikonfigurasi di server.",
        )
    try:
        id_info = google_id_token.verify_oauth2_token(
            payload.credential,
            google_requests.Request(),
            settings.GOOGLE_CLIENT_ID,
        )
    except ValueError:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Token Google tidak valid.",
        )

    google_id = id_info["sub"]
    email = id_info["email"]
    user = db.query(User).filter(or_(User.google_id == google_id, User.email == email)).first()

    if not user:
        base_username = email.split("@")[0][:80]
        username = base_username
        suffix = 1
        while db.query(User).filter(User.username == username).first():
            username = f"{base_username}_{suffix}"
            suffix += 1

        user = User(email=email, username=username, google_id=google_id, is_verified=True)
        db.add(user)
        db.commit()
        db.refresh(user)
    elif not user.google_id:
        user.google_id = google_id
        user.is_verified = True
        db.commit()

    return _create_session_tokens(db, user, request)


@router.post("/refresh", response_model=TokenResponse)
def refresh_access_token(payload: RefreshRequest, db: Session = Depends(get_db)):
    token_hash = hash_token(payload.refresh_token)
    session = db.query(UserSession).filter(UserSession.refresh_token_hash == token_hash).first()

    if not session or session.is_revoked:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Refresh token tidak valid.")

    user = db.query(User).filter(User.id == session.user_id).first()
    timeout_minutes = resolve_inactivity_timeout_minutes(user)

    now = datetime.now(timezone.utc)
    last_active = session.last_active_at
    if last_active.tzinfo is None:
        last_active = last_active.replace(tzinfo=timezone.utc)

    if now - last_active > timedelta(minutes=timeout_minutes):
        session.is_revoked = True
        _record_user_audit(
            db,
            user,
            event_type="auth_auto_logout",
            entity_type="session",
            entity_id=str(session.id),
            summary=f"Sesi pada {_format_device_name(session.device_info)} berakhir otomatis setelah {timeout_minutes} menit tanpa aktivitas.",
            metadata={"ip_address": session.ip_address},
        )
        db.commit()
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Sesi Anda berakhir otomatis karena tidak ada aktivitas. Silakan masuk kembali.",
        )

    new_refresh = generate_refresh_token()
    session.refresh_token_hash = hash_token(new_refresh)
    session.last_active_at = now
    db.commit()

    access_token = create_access_token(user_id=session.user_id, session_id=session.id)
    return TokenResponse(
        access_token=access_token,
        refresh_token=new_refresh,
        expires_in_minutes=settings.ACCESS_TOKEN_EXPIRE_MINUTES,
        session_id=session.id,
    )


def _serialize_user(user: User) -> UserResponse:
    return UserResponse(
        id=user.id,
        email=user.email,
        username=user.username,
        role=user.role,
        phone_number=user.phone_number,
        avatar_url=user.avatar_url,
        has_store=len(user.stores) > 0,
        is_verified=bool(user.is_verified),
        has_password=bool(user.hashed_password),
        has_google=bool(user.google_id),
        require_login_otp=bool(user.require_login_otp),
        session_timeout_minutes=resolve_inactivity_timeout_minutes(user),
        password_changed_at=user.password_changed_at,
        created_at=user.created_at,
    )


@router.get("/me", response_model=UserResponse)
def get_me(user: User = Depends(get_current_user)):
    return _serialize_user(user)


@router.patch("/me", response_model=UserResponse)
def update_me(
    payload: UserUpdateRequest,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    changed_fields: list[str] = []

    if payload.username is not None:
        cleaned_username = payload.username.strip()
        if len(cleaned_username) < 3:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Nama pengguna minimal 3 karakter.",
            )
        if cleaned_username != user.username:
            duplicate = (
                db.query(User)
                .filter(User.username == cleaned_username, User.id != user.id)
                .first()
            )
            if duplicate:
                raise HTTPException(
                    status_code=status.HTTP_400_BAD_REQUEST,
                    detail="Nama pengguna sudah dipakai akun lain.",
                )
            user.username = cleaned_username
            changed_fields.append("username")

    if payload.phone_number is not None:
        cleaned_phone = payload.phone_number.strip() or None
        if cleaned_phone != user.phone_number:
            user.phone_number = cleaned_phone
            changed_fields.append("phone_number")

    if changed_fields:
        _record_user_audit(
            db,
            user,
            event_type="user.profile.updated",
            entity_type="user",
            entity_id=str(user.id),
            summary="Pemilik memperbarui profil akun pengguna.",
            metadata={"changed_fields": changed_fields},
        )
        db.commit()
        db.refresh(user)

    return _serialize_user(user)


@router.post("/me/avatar", response_model=UserResponse)
async def upload_me_avatar(
    file: UploadFile = File(...),
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    data, content_type, ext = await validate_image_upload(file, label="foto profil")
    try:
        new_avatar_url = upload_user_avatar(user.id, data, content_type, ext)
    except Exception as exc:
        logger.exception("Failed uploading user avatar")
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="Foto belum bisa disimpan saat ini. Silakan coba lagi sebentar.",
        ) from exc

    old_avatar_url = user.avatar_url
    user.avatar_url = new_avatar_url
    _record_user_audit(
        db,
        user,
        event_type="user.avatar.updated",
        entity_type="user",
        entity_id=str(user.id),
        summary="Pemilik memperbarui foto profil akun.",
        metadata={"avatar_url": new_avatar_url},
    )
    db.commit()
    db.refresh(user)

    if old_avatar_url and old_avatar_url != new_avatar_url:
        delete_minio_object_by_url(old_avatar_url)

    return _serialize_user(user)


@router.delete("/me/avatar", response_model=UserResponse)
def delete_me_avatar(
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    old_avatar_url = user.avatar_url
    if old_avatar_url:
        user.avatar_url = None
        _record_user_audit(
            db,
            user,
            event_type="user.avatar.deleted",
            entity_type="user",
            entity_id=str(user.id),
            summary="Pemilik menghapus foto profil akun.",
        )
        db.commit()
        db.refresh(user)
        delete_minio_object_by_url(old_avatar_url)

    return _serialize_user(user)


@router.post("/me/change-password", response_model=ChangePasswordResponse)
def change_password(
    payload: ChangePasswordRequest,
    current_session: UserSession = Depends(get_current_session),
    db: Session = Depends(get_db),
):
    user = db.query(User).filter(User.id == current_session.user_id).first()
    if not user:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Akun tidak ditemukan.")

    if user.hashed_password:
        if not payload.current_password:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Kata sandi saat ini wajib diisi.",
            )
        if not verify_password(payload.current_password, user.hashed_password):
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Kata sandi saat ini tidak sesuai.",
            )
        if verify_password(payload.new_password, user.hashed_password):
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Kata sandi baru tidak boleh sama dengan kata sandi saat ini.",
            )

    had_password = bool(user.hashed_password)
    user.hashed_password = hash_password(payload.new_password)
    user.password_changed_at = datetime.now(timezone.utc)
    user.failed_login_attempts = 0
    user.locked_until = None

    revoked_count = 0
    if payload.logout_other_sessions:
        revoked_count = (
            db.query(UserSession)
            .filter(
                UserSession.user_id == user.id,
                UserSession.id != current_session.id,
                UserSession.is_revoked.is_(False),
            )
            .update({"is_revoked": True})
        )

    _record_user_audit(
        db,
        user,
        event_type="auth_password_changed",
        entity_type="user",
        entity_id=str(user.id),
        summary=(
            "Kata sandi akun berhasil diperbarui."
            if had_password
            else "Kata sandi akun berhasil dibuat."
        ),
        metadata={"logout_other_sessions": payload.logout_other_sessions, "revoked_other_sessions": revoked_count},
    )
    db.commit()
    db.refresh(user)

    return ChangePasswordResponse(
        message="Kata sandi berhasil diperbarui." if had_password else "Kata sandi berhasil dibuat.",
        revoked_other_sessions=revoked_count,
        user=_serialize_user(user),
    )


@router.patch("/me/security", response_model=UserResponse)
def update_security_preferences(
    payload: SecurityPreferencesUpdateRequest,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    changed: list[str] = []

    if payload.require_login_otp is not None and payload.require_login_otp != bool(user.require_login_otp):
        if payload.require_login_otp is False and user.hashed_password:
            if not payload.current_password or not verify_password(payload.current_password, user.hashed_password):
                raise HTTPException(
                    status_code=status.HTTP_400_BAD_REQUEST,
                    detail="Masukkan kata sandi saat ini untuk menonaktifkan verifikasi 2 langkah.",
                )
        user.require_login_otp = payload.require_login_otp
        changed.append("require_login_otp")

    if payload.session_timeout_minutes is not None and payload.session_timeout_minutes != user.session_timeout_minutes:
        user.session_timeout_minutes = payload.session_timeout_minutes
        changed.append("session_timeout_minutes")

    if changed:
        _record_user_audit(
            db,
            user,
            event_type="auth_security_updated",
            entity_type="user",
            entity_id=str(user.id),
            summary="Pemilik memperbarui preferensi keamanan masuk dan batas waktu sesi.",
            metadata={"changed_fields": changed},
        )
        db.commit()
        db.refresh(user)

    return _serialize_user(user)


@router.get("/sessions", response_model=list[SessionResponse])
def list_sessions(
    current_session: UserSession = Depends(get_current_session),
    db: Session = Depends(get_db),
):
    sessions = (
        db.query(UserSession)
        .filter(UserSession.user_id == current_session.user_id, UserSession.is_revoked.is_(False))
        .order_by(UserSession.last_active_at.desc())
        .all()
    )
    return [
        SessionResponse(
            id=s.id,
            device_info=_format_device_name(s.device_info),
            ip_address=s.ip_address,
            login_at=s.login_at,
            last_active_at=s.last_active_at,
            is_current=(s.id == current_session.id),
        )
        for s in sessions
    ]


@router.post("/logout")
def logout_current(
    current_session: UserSession = Depends(get_current_session),
    db: Session = Depends(get_db),
):
    current_session.is_revoked = True
    user = db.query(User).filter(User.id == current_session.user_id).first()
    _record_user_audit(
        db,
        user,
        event_type="auth_logout",
        entity_type="session",
        entity_id=str(current_session.id),
        summary=f"Keluar dari sesi pada {_format_device_name(current_session.device_info)}.",
        metadata={"ip_address": current_session.ip_address},
    )
    db.commit()
    return {"message": "Logout berhasil."}


@router.delete("/sessions/{session_id}")
def logout_single_session(
    session_id: int,
    current_session: UserSession = Depends(get_current_session),
    db: Session = Depends(get_db),
):
    target = (
        db.query(UserSession)
        .filter(UserSession.id == session_id, UserSession.user_id == current_session.user_id)
        .first()
    )
    if not target:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Sesi tidak ditemukan.")
    target.is_revoked = True
    user = db.query(User).filter(User.id == current_session.user_id).first()
    _record_user_audit(
        db,
        user,
        event_type="auth_session_revoked",
        entity_type="session",
        entity_id=str(target.id),
        summary=f"Mengakhiri sesi pada {_format_device_name(target.device_info)} (IP {target.ip_address}).",
        metadata={"ip_address": target.ip_address},
    )
    db.commit()
    return {"message": f"Sesi {session_id} berhasil di-logout."}


@router.post("/logout-all")
def logout_all_sessions(
    current_session: UserSession = Depends(get_current_session),
    db: Session = Depends(get_db),
):
    (
        db.query(UserSession)
        .filter(UserSession.user_id == current_session.user_id, UserSession.is_revoked.is_(False))
        .update({"is_revoked": True})
    )
    user = db.query(User).filter(User.id == current_session.user_id).first()
    _record_user_audit(
        db,
        user,
        event_type="auth_logout_all",
        entity_type="session",
        entity_id=None,
        summary="Keluar dari seluruh sesi perangkat aktif.",
    )
    db.commit()
    return {"message": "Semua sesi berhasil di-logout."}
