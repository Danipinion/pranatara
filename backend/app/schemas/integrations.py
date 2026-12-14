from datetime import datetime

from pydantic import BaseModel, Field, field_validator


class TelegramIntegrationStatus(BaseModel):
    connected: bool
    channel_label: str | None = None
    channel_id: str | None = None
    last_verified_at: datetime | None = None
    source: str | None = None  # store, env, or None


class DoitQrisIntegrationStatus(BaseModel):
    connected: bool
    enabled_for_store: bool = False
    environment: str | None = None  # sandbox, live, or None
    detail: str = ""


class IntegrationsOverviewResponse(BaseModel):
    telegram: TelegramIntegrationStatus
    qris: DoitQrisIntegrationStatus


class TelegramConnectRequest(BaseModel):
    bot_token: str = Field(..., min_length=10, max_length=255)
    channel_id: str = Field(..., min_length=2, max_length=120)
    channel_label: str | None = Field(default=None, max_length=150)

    @field_validator("bot_token", "channel_id")
    @classmethod
    def strip_required(cls, value: str) -> str:
        cleaned = value.strip()
        if not cleaned:
            raise ValueError("Kolom wajib diisi.")
        return cleaned

    @field_validator("channel_label")
    @classmethod
    def clean_label(cls, value: str | None) -> str | None:
        if value is None:
            return None
        cleaned = value.strip()
        return cleaned or None


class TelegramDetectChannelRequest(BaseModel):
    bot_token: str = Field(..., min_length=10, max_length=255)

    @field_validator("bot_token")
    @classmethod
    def strip_token(cls, value: str) -> str:
        cleaned = value.strip()
        if not cleaned:
            raise ValueError("Token bot wajib diisi.")
        return cleaned


class TelegramDetectedChannel(BaseModel):
    id: str
    title: str
    username: str | None = None
    type: str


class TelegramDetectChannelResponse(BaseModel):
    bot_username: str | None = None
    bot_name: str | None = None
    channels: list[TelegramDetectedChannel] = Field(default_factory=list)


class TelegramTestResponse(BaseModel):
    sent: bool
    message_id: int | None = None
    channel_id: str | None = None
    verified_at: datetime | None = None
    detail: str


class TelegramDisconnectResponse(BaseModel):
    disconnected: bool
    message: str


class DoitQrisToggleRequest(BaseModel):
    enabled: bool


class DoitQrisTestResponse(BaseModel):
    ok: bool
    qris_enabled: bool
    environment: str
    detail: str
    verified_at: datetime
