import hashlib
import secrets
from datetime import datetime, timedelta, timezone

import jwt
from fastapi import Depends, HTTPException, status
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from passlib.context import CryptContext
from sqlalchemy.orm import Session

from app.core.config import settings
from app.core.database import get_db
from app.models.models import AuditEvent, User, UserSession

pwd_context = CryptContext(schemes=["bcrypt"], deprecated="auto")
bearer_scheme = HTTPBearer(auto_error=False)


def hash_password(password: str) -> str:
    return pwd_context.hash(password)


def verify_password(plain_password: str, hashed_password: str) -> bool:
    return pwd_context.verify(plain_password, hashed_password)


def hash_token(token: str) -> str:
    return hashlib.sha256(token.encode("utf-8")).hexdigest()


def generate_refresh_token() -> str:
    return secrets.token_urlsafe(48)


def create_access_token(user_id: int, session_id: int) -> str:
    now = datetime.now(timezone.utc)
    expire = now + timedelta(minutes=settings.ACCESS_TOKEN_EXPIRE_MINUTES)
    payload = {
        "sub": str(user_id),
        "sid": session_id,
        "iat": now,
        "exp": expire,
    }
    return jwt.encode(payload, settings.JWT_SECRET, algorithm=settings.JWT_ALGORITHM)


def resolve_inactivity_timeout_minutes(user: User | None) -> int:
    if user and isinstance(user.session_timeout_minutes, int) and user.session_timeout_minutes > 0:
        return user.session_timeout_minutes
    return settings.INACTIVITY_TIMEOUT_MINUTES


def get_current_session(
    credentials: HTTPAuthorizationCredentials | None = Depends(bearer_scheme),
    db: Session = Depends(get_db),
) -> UserSession:
    """Validate JWT, check session revocation & user inactivity timeout, and update last_active_at."""
    if credentials is None or not credentials.credentials:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Sesi Anda telah berakhir. Silakan masuk kembali.",
        )
    token = credentials.credentials
    try:
        payload = jwt.decode(token, settings.JWT_SECRET, algorithms=[settings.JWT_ALGORITHM])
        user_id = int(payload["sub"])
        session_id = int(payload["sid"])
    except (jwt.PyJWTError, KeyError, ValueError):
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Sesi tidak valid atau sudah berakhir. Silakan masuk kembali.",
        )

    session = (
        db.query(UserSession)
        .filter(UserSession.id == session_id, UserSession.user_id == user_id)
        .first()
    )
    if not session or session.is_revoked:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Sesi sudah berakhir atau telah keluar.",
        )

    user = db.query(User).filter(User.id == session.user_id).first()
    timeout_minutes = resolve_inactivity_timeout_minutes(user)

    now = datetime.now(timezone.utc)
    last_active = session.last_active_at
    if last_active.tzinfo is None:
        last_active = last_active.replace(tzinfo=timezone.utc)

    if now - last_active > timedelta(minutes=timeout_minutes):
        session.is_revoked = True
        if user and user.stores:
            db.add(
                AuditEvent(
                    store_id=user.stores[0].id,
                    actor_user_id=user.id,
                    event_type="auth_auto_logout",
                    entity_type="session",
                    entity_id=str(session.id),
                    summary=f"Sesi berakhir otomatis setelah {timeout_minutes} menit tanpa aktivitas.",
                    metadata_json={"ip_address": session.ip_address},
                )
            )
        db.commit()
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Sesi Anda berakhir otomatis karena tidak ada aktivitas. Silakan masuk kembali.",
        )

    session.last_active_at = now
    db.commit()
    return session


def get_current_user(
    session: UserSession = Depends(get_current_session),
    db: Session = Depends(get_db),
) -> User:
    user = db.query(User).filter(User.id == session.user_id).first()
    if not user:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="User tidak ditemukan.")
    return user


def require_merchant(user: User = Depends(get_current_user)) -> User:
    """Ensure the authenticated user has the merchant role."""
    if user.role != "merchant":
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Akses ditolak: fitur ini khusus untuk pemilik UMKM (merchant).",
        )
    return user
