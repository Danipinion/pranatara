from datetime import datetime
from typing import Literal

from pydantic import BaseModel, Field, field_validator


class TelegramIntegrationStatus(BaseModel):
    connected: bool
    channel_label: str | None = None
    channel_id: str | None = None
    last_verified_at: datetime | None = None
    source: str | None = None  # store, env, or None


class PersonalQrisSummary(BaseModel):
    configured: bool = False
    merchant_name: str | None = None
    merchant_city: str | None = None
    nmid: str | None = None
    acquirer: str | None = None
    original_type: str | None = None  # static | dynamic | unknown


class DoitQrisIntegrationStatus(BaseModel):
    connected: bool
    enabled_for_store: bool = False
    mode: Literal["platform", "personal"] = "platform"
    environment: str | None = None  # sandbox, live, or None
    detail: str = ""
    personal_qris: PersonalQrisSummary = Field(default_factory=PersonalQrisSummary)


class AiModelOption(BaseModel):
    id: str
    label: str


class AiProviderSpecResponse(BaseModel):
    id: Literal["gemini", "claude", "openai"]
    label: str
    key_url: str
    default_model: str
    models: list[AiModelOption] = Field(default_factory=list)


class AiAgentIntegrationStatus(BaseModel):
    mode: Literal["platform", "custom"] = "platform"
    platform_available: bool = False
    platform_model: str = ""
    platform_quota_limit: int = 10
    platform_quota_used: int = 0
    platform_quota_remaining: int = 10
    platform_quota_reset_at: datetime | None = None
    provider: Literal["gemini", "claude", "openai"] | None = None
    provider_label: str | None = None
    model: str | None = None
    masked_key: str | None = None
    last_verified_at: datetime | None = None
    available_providers: list[AiProviderSpecResponse] = Field(default_factory=list)


class IntegrationsOverviewResponse(BaseModel):
    telegram: TelegramIntegrationStatus
    qris: DoitQrisIntegrationStatus
    ai: AiAgentIntegrationStatus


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


class QrisModeSelectRequest(BaseModel):
    mode: Literal["platform", "personal"]


class PersonalQrisPayloadRequest(BaseModel):
    qr_payload: str = Field(..., min_length=12, max_length=2000)

    @field_validator("qr_payload")
    @classmethod
    def clean_payload(cls, value: str) -> str:
        cleaned = value.strip()
        if not cleaned:
            raise ValueError("Kode QRIS wajib diisi.")
        return cleaned


class PersonalQrisPreviewResponse(BaseModel):
    valid: bool = True
    merchant_name: str
    merchant_city: str | None = None
    nmid: str | None = None
    acquirer: str | None = None
    original_type: str
    sample_dynamic_qr: str | None = None


class DoitQrisTestResponse(BaseModel):
    ok: bool
    qris_enabled: bool
    environment: str
    detail: str
    verified_at: datetime


class AiModelsFetchRequest(BaseModel):
    provider: Literal["gemini", "claude", "openai"]
    api_key: str | None = Field(default=None, max_length=400)
    use_saved_key: bool = False


class AiModelsFetchResponse(BaseModel):
    provider: Literal["gemini", "claude", "openai"]
    models: list[AiModelOption] = Field(default_factory=list)


class AiConnectRequest(BaseModel):
    provider: Literal["gemini", "claude", "openai"]
    api_key: str | None = Field(default=None, max_length=400)
    model: str = Field(..., min_length=2, max_length=120)
    use_saved_key: bool = False

    @field_validator("model")
    @classmethod
    def clean_model(cls, value: str) -> str:
        cleaned = value.strip()
        if not cleaned:
            raise ValueError("Model AI wajib dipilih.")
        return cleaned


class AiTestResponse(BaseModel):
    ok: bool
    mode: Literal["platform", "custom"]
    provider: str | None = None
    model: str | None = None
    verified_at: datetime
    detail: str


class AiDisconnectResponse(BaseModel):
    disconnected: bool
    message: str
    ai: AiAgentIntegrationStatus
