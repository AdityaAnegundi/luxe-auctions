"""Application configuration loaded from environment variables."""

from functools import lru_cache
from pathlib import Path
from typing import List, Optional

from pydantic import field_validator
from pydantic_settings import BaseSettings, SettingsConfigDict

BACKEND_DIR = Path(__file__).resolve().parent
PROJECT_ROOT = BACKEND_DIR.parent
DEFAULT_SQLITE_PATH = BACKEND_DIR / "luxe_auctions.db"
STATIC_DIR = BACKEND_DIR / "static"
IMAGES_DIR = STATIC_DIR / "images"
UPLOADS_DIR = IMAGES_DIR / "uploads"
MODELS_DIR = STATIC_DIR / "models"

_DEV_JWT_PLACEHOLDER = "dev-only-change-me-in-production-luxe-auctions-32bytes-min"


class Settings(BaseSettings):
    model_config = SettingsConfigDict(
        env_file=str(PROJECT_ROOT / ".env"),
        env_file_encoding="utf-8",
        extra="ignore",
        case_sensitive=False,
    )

    # Application
    environment: str = "development"
    enable_demo_login: bool = True
    cors_origins: str = "http://localhost:5173,http://127.0.0.1:5173"
    api_prefix: str = "/api/v1"

    # Database & optional Redis seam
    database_url: str = "sqlite+aiosqlite:///" + DEFAULT_SQLITE_PATH.as_posix()
    redis_url: Optional[str] = None

    # Security / JWT
    jwt_secret_key: str = _DEV_JWT_PLACEHOLDER
    jwt_algorithm: str = "HS256"
    access_token_expire_minutes: int = 15
    refresh_token_expire_days: int = 7
    cookie_secure: bool = False
    cookie_samesite: str = "lax"
    refresh_cookie_name: str = "luxe_refresh_token"

    # Auction engine
    soft_close_window_seconds: int = 30
    soft_close_extension_seconds: int = 120
    buyers_premium_bps: int = 2000  # 20.00%
    default_shipping_insurance_cents: int = 25000  # $250 flat mock estimate
    lifecycle_tick_seconds: float = 1.0
    enable_lifecycle_worker: bool = True

    # Rate limits (sliding 60s window)
    auth_rate_limit_per_minute: int = 15
    bid_rate_limit_per_minute: int = 30

    # Upload limits
    max_upload_bytes: int = 5 * 1024 * 1024  # 5 MB
    max_glb_upload_bytes: int = 20 * 1024 * 1024  # 20 MB

    @field_validator("database_url")
    @classmethod
    def normalize_database_url(cls, value: str) -> str:
        if value.startswith("postgres://"):
            return "postgresql+asyncpg://" + value[len("postgres://") :]
        if value.startswith("postgresql://"):
            return "postgresql+asyncpg://" + value[len("postgresql://") :]
        return value

    @field_validator("jwt_secret_key")
    @classmethod
    def validate_jwt_secret(cls, value: str) -> str:
        if len(value) < 16:
            raise ValueError("JWT_SECRET_KEY must be at least 16 characters.")
        return value

    @property
    def cors_origin_list(self) -> List[str]:
        return [item.strip() for item in self.cors_origins.split(",") if item.strip()]

    @property
    def is_sqlite(self) -> bool:
        return self.database_url.startswith("sqlite")

    @property
    def is_production(self) -> bool:
        return self.environment.lower() == "production"


@lru_cache()
def get_settings() -> Settings:
    settings = Settings()
    if settings.is_production and settings.jwt_secret_key == _DEV_JWT_PLACEHOLDER:
        raise RuntimeError("JWT_SECRET_KEY must be explicitly set in production.")
    if settings.is_production and settings.enable_demo_login:
        # Never expose demo logins silently in production unless deliberately overridden elsewhere.
        raise RuntimeError("ENABLE_DEMO_LOGIN must be false in production.")
    return settings
