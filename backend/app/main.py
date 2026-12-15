from contextlib import asynccontextmanager

from fastapi import FastAPI, Request
from fastapi.middleware.cors import CORSMiddleware
from sqlalchemy import text

from app.api.agent import router as agent_router
from app.api.auth import router as auth_router
from app.api.dashboard import router as dashboard_router
from app.api.integrations import router as integrations_router
from app.api.notifications import router as notifications_router
from app.api.orders import analytics_router, router as orders_router
from app.api.payments import router as payments_router
from app.api.products import router as products_router
from app.api.promos import router as promos_router
from app.api.stores import router as stores_router
from app.api.whatsapp_webhook import router as whatsapp_webhook_router
from app.core.config import settings
from app.core.database import Base, engine
from app.models import models as _models  # noqa: F401
from app.services.agent_scheduler import start_agent_scheduler, stop_agent_scheduler

POSTGRES_SAFE_MIGRATIONS = [
    # Users
    "ALTER TABLE users ADD COLUMN IF NOT EXISTS avatar_url VARCHAR(500)",
    "ALTER TABLE users ADD COLUMN IF NOT EXISTS require_login_otp BOOLEAN NOT NULL DEFAULT TRUE",
    "ALTER TABLE users ADD COLUMN IF NOT EXISTS session_timeout_minutes INTEGER NOT NULL DEFAULT 60",
    "ALTER TABLE users ADD COLUMN IF NOT EXISTS failed_login_attempts INTEGER NOT NULL DEFAULT 0",
    "ALTER TABLE users ADD COLUMN IF NOT EXISTS locked_until TIMESTAMPTZ",
    "ALTER TABLE users ADD COLUMN IF NOT EXISTS password_changed_at TIMESTAMPTZ",
    # Products
    "ALTER TABLE products ADD COLUMN IF NOT EXISTS category VARCHAR(80)",
    "ALTER TABLE products ADD COLUMN IF NOT EXISTS sku VARCHAR(64)",
    "ALTER TABLE products ADD COLUMN IF NOT EXISTS is_active BOOLEAN NOT NULL DEFAULT TRUE",
    # Stores
    "ALTER TABLE stores ADD COLUMN IF NOT EXISTS logo_url VARCHAR(500)",
    "ALTER TABLE stores ADD COLUMN IF NOT EXISTS operating_hours VARCHAR(120)",
    "ALTER TABLE stores ALTER COLUMN operating_hours TYPE TEXT",
    "ALTER TABLE stores ADD COLUMN IF NOT EXISTS operating_schedule JSON NOT NULL DEFAULT '{}'::json",
    "ALTER TABLE stores ADD COLUMN IF NOT EXISTS max_discount_pct INTEGER NOT NULL DEFAULT 30",
    "ALTER TABLE stores ADD COLUMN IF NOT EXISTS default_min_stock INTEGER NOT NULL DEFAULT 5",
    "ALTER TABLE stores ADD COLUMN IF NOT EXISTS ai_payment_methods JSON NOT NULL DEFAULT '[]'::json",
    "ALTER TABLE stores ADD COLUMN IF NOT EXISTS ai_delivery_options JSON NOT NULL DEFAULT '[]'::json",
    "ALTER TABLE stores ADD COLUMN IF NOT EXISTS ai_oos_behavior VARCHAR(40) NOT NULL DEFAULT 'suggest_alternative'",
    "ALTER TABLE stores ADD COLUMN IF NOT EXISTS ai_return_policy VARCHAR(200)",
    "ALTER TABLE stores ADD COLUMN IF NOT EXISTS ai_extra_notes TEXT",
    "ALTER TABLE stores ADD COLUMN IF NOT EXISTS notification_prefs JSON NOT NULL DEFAULT '{\"new_approval\": true, \"critical_stock\": true, \"publish_failed\": true, \"new_order\": true}'::json",
    "ALTER TABLE stores ADD COLUMN IF NOT EXISTS storefront_status VARCHAR(30) NOT NULL DEFAULT 'draft'",
    "ALTER TABLE stores ADD COLUMN IF NOT EXISTS draft_theme_config JSON NOT NULL DEFAULT '{}'::json",
    "ALTER TABLE stores ADD COLUMN IF NOT EXISTS last_published_at TIMESTAMPTZ",
    "ALTER TABLE stores ADD COLUMN IF NOT EXISTS qris_mode VARCHAR(30) NOT NULL DEFAULT 'platform'",
    "ALTER TABLE stores ADD COLUMN IF NOT EXISTS personal_qris_payload TEXT",
    "ALTER TABLE stores ADD COLUMN IF NOT EXISTS personal_qris_meta JSON NOT NULL DEFAULT '{}'::json",
    "UPDATE stores SET storefront_status = 'published' WHERE is_published = TRUE AND storefront_status = 'draft'",
    # Agent approvals
    "ALTER TABLE agent_approvals ADD COLUMN IF NOT EXISTS parent_approval_id INTEGER REFERENCES agent_approvals(id) ON DELETE SET NULL",
    "ALTER TABLE agent_approvals ADD COLUMN IF NOT EXISTS proposal_version INTEGER NOT NULL DEFAULT 1",
    "ALTER TABLE agent_approvals ADD COLUMN IF NOT EXISTS proposal_hash VARCHAR(64)",
    "ALTER TABLE agent_approvals ADD COLUMN IF NOT EXISTS execution_status VARCHAR(30) NOT NULL DEFAULT 'not_started'",
    "ALTER TABLE agent_approvals ADD COLUMN IF NOT EXISTS execution_result JSON",
    "ALTER TABLE agent_approvals ADD COLUMN IF NOT EXISTS idempotency_key VARCHAR(120)",
    "ALTER TABLE agent_approvals ADD COLUMN IF NOT EXISTS expires_at TIMESTAMPTZ",
    # Orders QRIS payment metadata
    "ALTER TABLE orders ADD COLUMN IF NOT EXISTS customer_phone VARCHAR(30)",
    "ALTER TABLE orders ADD COLUMN IF NOT EXISTS payment_method VARCHAR(80)",
    "ALTER TABLE orders ADD COLUMN IF NOT EXISTS payment_provider VARCHAR(40)",
    "ALTER TABLE orders ADD COLUMN IF NOT EXISTS external_payment_id VARCHAR(120)",
    "ALTER TABLE orders ADD COLUMN IF NOT EXISTS payment_qr_content TEXT",
    "ALTER TABLE orders ADD COLUMN IF NOT EXISTS payment_hosted_url VARCHAR(500)",
    "ALTER TABLE orders ADD COLUMN IF NOT EXISTS payment_expires_at TIMESTAMPTZ",
    "ALTER TABLE orders ADD COLUMN IF NOT EXISTS paid_at TIMESTAMPTZ",
    # Platform AI daily trial quota
    "CREATE UNIQUE INDEX IF NOT EXISTS uq_platform_ai_daily_usage_user_date ON platform_ai_daily_usage (user_id, usage_date_wib)",
    # Long-term agent memory unique constraint
    "CREATE UNIQUE INDEX IF NOT EXISTS uq_store_agent_memories_store_key ON store_agent_memories (store_id, memory_key)",
]


def _run_safe_schema_migrations() -> None:
    Base.metadata.create_all(bind=engine)
    if engine.dialect.name == "postgresql":
        with engine.begin() as conn:
            for stmt in POSTGRES_SAFE_MIGRATIONS:
                conn.execute(text(stmt))


@asynccontextmanager
async def lifespan(_app: FastAPI):
    _run_safe_schema_migrations()
    start_agent_scheduler()
    try:
        yield
    finally:
        await stop_agent_scheduler()


app = FastAPI(
    title=settings.PROJECT_NAME,
    description="Backend & Agentic AI Orchestration for Pranatara",
    version="0.3.0",
    lifespan=lifespan,
)

cors_origins = [
    origin.strip()
    for origin in settings.CORS_ORIGINS.split(",")
    if origin.strip()
]

app.add_middleware(
    CORSMiddleware,
    allow_origins=cors_origins,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


@app.middleware("http")
async def add_security_headers(request: Request, call_next):
    response = await call_next(request)
    response.headers.setdefault("X-Content-Type-Options", "nosniff")
    response.headers.setdefault("X-Frame-Options", "DENY")
    response.headers.setdefault("Referrer-Policy", "strict-origin-when-cross-origin")
    response.headers.setdefault("Permissions-Policy", "camera=(), microphone=(), geolocation=()")
    return response

app.include_router(auth_router)
app.include_router(stores_router)
app.include_router(products_router)
app.include_router(orders_router)
app.include_router(analytics_router)
app.include_router(promos_router)
app.include_router(dashboard_router)
app.include_router(integrations_router)
app.include_router(payments_router)
app.include_router(agent_router)
app.include_router(notifications_router)
app.include_router(whatsapp_webhook_router)


@app.get("/health")
def health_check():
    return {"status": "ok", "service": "pranatara-backend"}
