from functools import lru_cache
from pathlib import Path
from typing import List

from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    """Application settings loaded from environment variables."""

    APP_NAME: str = "СниуДок API (СТО СГАУ 02068410-004-2018)"
    APP_VERSION: str = "2.0.0"
    API_V1_PREFIX: str = "/api/v1"

    DATABASE_URL: str = "postgresql+asyncpg://unistyle:unistyle_secret@db:5432/unistyle"
    DATABASE_SYNC_URL: str = "postgresql+psycopg2://unistyle:unistyle_secret@db:5432/unistyle"

    SECRET_KEY: str = "change-me-super-secret-jwt-key-for-ssau-unistyle-2026"
    ALGORITHM: str = "HS256"
    ACCESS_TOKEN_EXPIRE_MINUTES: int = 60
    REFRESH_TOKEN_EXPIRE_DAYS: int = 14

    STORAGE_DIR: str = "/app/storage"
    LIBREOFFICE_BIN: str = "soffice"
    MAX_ASSET_SIZE_BYTES: int = 15 * 1024 * 1024  # 15 MB

    CORS_ORIGINS: str = "http://localhost:3000,http://127.0.0.1:3000,http://localhost:5173"

    model_config = SettingsConfigDict(env_file=".env", env_file_encoding="utf-8", extra="ignore")

    @property
    def cors_origins_list(self) -> List[str]:
        return [item.strip() for item in self.CORS_ORIGINS.split(",") if item.strip()]

    @property
    def storage_path(self) -> Path:
        return Path(self.STORAGE_DIR).resolve()


@lru_cache
def get_settings() -> Settings:
    return Settings()
