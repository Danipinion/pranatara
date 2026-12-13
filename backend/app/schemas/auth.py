from datetime import datetime
from typing import Literal

from pydantic import BaseModel, Field, model_validator


class RegisterRequest(BaseModel):
    email: str = Field(..., max_length=255)
    username: str = Field(..., min_length=3, max_length=100)
    role: Literal["merchant", "customer"] = "merchant"
    phone_number: str | None = Field(default=None, max_length=30)
    password: str = Field(..., min_length=8, max_length=128)
    confirm_password: str = Field(..., min_length=8, max_length=128)

    @model_validator(mode="after")
    def passwords_match(self) -> "RegisterRequest":
        if self.password != self.confirm_password:
            raise ValueError("Konfirmasi password tidak cocok.")
        return self


class LoginRequest(BaseModel):
    identifier: str = Field(..., min_length=3, max_length=255)
    password: str = Field(..., min_length=1)


class GoogleAuthRequest(BaseModel):
    credential: str = Field(..., min_length=10)


class RefreshRequest(BaseModel):
    refresh_token: str = Field(..., min_length=10)


class VerifyOTPRequest(BaseModel):
    challenge_id: str = Field(..., min_length=16, max_length=64)
    code: str = Field(..., min_length=6, max_length=6, pattern=r"^\d{6}$")


class ResendOTPRequest(BaseModel):
    challenge_id: str = Field(..., min_length=16, max_length=64)


class OTPChallengeResponse(BaseModel):
    requires_otp: bool = True
    challenge_id: str
    masked_email: str
    purpose: Literal["register", "login"]
    expires_in_minutes: int
    message: str


class OTPChallengeStatusResponse(BaseModel):
    valid: bool
    challenge_id: str
    masked_email: str
    purpose: Literal["register", "login"]
    expires_at: datetime


class TokenResponse(BaseModel):
    access_token: str
    refresh_token: str
    token_type: str = "bearer"
    expires_in_minutes: int
    session_id: int


class UserUpdateRequest(BaseModel):
    username: str | None = Field(default=None, min_length=3, max_length=100)
    phone_number: str | None = Field(default=None, max_length=30)


class UserResponse(BaseModel):
    id: int
    email: str
    username: str
    role: str
    phone_number: str | None
    avatar_url: str | None = None
    has_store: bool
    is_verified: bool = True
    created_at: datetime


class SessionResponse(BaseModel):
    id: int
    device_info: str
    ip_address: str
    login_at: datetime
    last_active_at: datetime
    is_current: bool
