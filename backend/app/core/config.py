from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    """Application settings loaded from environment variables."""

    PROJECT_NAME: str = "Pranatara API"
    DATABASE_URL: str = "postgresql+psycopg://postgres:postgres@localhost:5432/pranatara"
    CORS_ORIGINS: str = "http://localhost:3000,http://127.0.0.1:3000"

    # Auth
    JWT_SECRET: str = "change-me-in-production"
    JWT_ALGORITHM: str = "HS256"
    ACCESS_TOKEN_EXPIRE_MINUTES: int = 60
    REFRESH_TOKEN_EXPIRE_DAYS: int = 7
    INACTIVITY_TIMEOUT_MINUTES: int = 60
    MAX_FAILED_LOGIN_ATTEMPTS: int = 5
    LOGIN_LOCKOUT_MINUTES: int = 15
    GOOGLE_CLIENT_ID: str = ""

    # AI Agent
    GEMINI_API_KEY: str = ""
    PLATFORM_AI_MODEL: str = "gemini-4-hydrogen"
    PLATFORM_AI_THINKING_LEVEL: str = "low"
    PLATFORM_AI_DAILY_QUOTA: int = 10

    # Auto-Post & Notifications
    TELEGRAM_BOT_TOKEN: str = ""
    TELEGRAM_CHANNEL_ID: str = ""
    SMTP_HOST: str = "localhost"
    SMTP_PORT: int = 1025
    SMTP_USE_TLS: bool = False
    SMTP_USER: str = ""
    SMTP_PASS: str = ""
    SMTP_FROM_EMAIL: str = "no-reply@pranatara.id"
    OTP_EXPIRE_MINUTES: int = 5
    VAPID_PUBLIC_KEY: str = ""
    VAPID_PRIVATE_KEY: str = ""
    VAPID_CLAIM_EMAIL: str = "mailto:admin@pranatara.id"

    # MinIO Storage
    MINIO_ENDPOINT: str = "http://localhost:9000"
    MINIO_ACCESS_KEY: str = "minioadmin"
    MINIO_SECRET_KEY: str = "minioadmin"
    MINIO_BUCKET: str = "pranatara-assets"
    MINIO_PUBLIC_URL: str = "http://localhost:9000"

    # QRIS Payment Gateway (doit.id)
    DOIT_API_KEY: str = ""
    DOIT_WEBHOOK_SECRET: str = ""
    DOIT_BASE_URL: str = "https://pay.doit.id"

    # WhatsApp Cloud API / Wapit Simulator
    WHATSAPP_ENABLED: bool = True
    WHATSAPP_API_URL: str = "http://localhost:8027"
    WHATSAPP_PHONE_NUMBER_ID: str = "100000000000001"
    WHATSAPP_ACCESS_TOKEN: str = "wapit-local-token"
    WHATSAPP_VERIFY_TOKEN: str = "wapit-verify-token"
    WHATSAPP_APP_SECRET: str = "wapit-local-secret"

    model_config = SettingsConfigDict(env_file=(".env", "../.env"), extra="ignore")


settings = Settings()
