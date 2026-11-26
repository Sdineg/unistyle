from functools import lru_cache
from pathlib import Path
from typing import List, Literal

from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    """Application settings loaded from environment variables."""

    APP_NAME: str = "СниуДок API (СТО СГАУ 02068410-004-2018)"
    APP_VERSION: str = "2.0.0"
    API_V1_PREFIX: str = "/api/v1"

    # "development" allows warning-only defaults; "production" refuses insecure defaults.
    ENVIRONMENT: Literal["development", "test", "production"] = "development"
    ALLOW_INSECURE_DEFAULTS: bool = False
    SEED_DEMO: bool = True

    DATABASE_URL: str = "postgresql+asyncpg://unistyle:unistyle_secret@db:5432/unistyle"
    DATABASE_SYNC_URL: str = "postgresql+psycopg2://unistyle:unistyle_secret@db:5432/unistyle"

    SECRET_KEY: str = "change-me-super-secret-jwt-key-for-ssau-unistyle-2026"
    ALGORITHM: str = "HS256"
    ACCESS_TOKEN_EXPIRE_MINUTES: int = 60
    REFRESH_TOKEN_EXPIRE_DAYS: int = 14

    STORAGE_DIR: str = "/app/storage"
    LIBREOFFICE_BIN: str = "soffice"
    MAX_ASSET_SIZE_BYTES: int = 15 * 1024 * 1024  # 15 MB
    MAX_IMPORT_TOTAL_BYTES: int = 50 * 1024 * 1024  # 50 MB for a guest draft
    MAX_TITLE_CONFIG_BYTES: int = 200_000
    MAX_TITLE_DOCX_PAGES: int = 1

    CORS_ORIGINS: str = "http://localhost:3000,http://127.0.0.1:3000,http://localhost:5173"

    # Public OpenAPI/Swagger UI. Recommended false in production.
    ENABLE_DOCS: bool = True

    # In-memory per-process rate limiting. With multiple uvicorn workers each
    # worker keeps its own counters, so the effective limit is N * limit.
    RATE_LIMIT_ENABLED: bool = True
    RATE_LIMIT_AUTH_ATTEMPTS: int = 10
    RATE_LIMIT_AUTH_WINDOW_SECONDS: int = 60
    RATE_LIMIT_DOCUMENTS_ATTEMPTS: int = 120
    RATE_LIMIT_DOCUMENTS_WINDOW_SECONDS: int = 60

    # Trust X-Real-IP only when the app is behind a controlled reverse proxy.
    TRUST_PROXY_HEADERS: bool = False

    model_config = SettingsConfigDict(env_file=".env", env_file_encoding="utf-8", extra="ignore")

    @property
    def cors_origins_list(self) -> List[str]:
        return [item.strip() for item in self.CORS_ORIGINS.split(",") if item.strip()]

    @property
    def storage_path(self) -> Path:
        return Path(self.STORAGE_DIR).resolve()

    @property
    def is_production(self) -> bool:
        return self.ENVIRONMENT == "production"


@lru_cache
def get_settings() -> Settings:
    return Settings()
