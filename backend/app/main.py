"""FastAPI application entrypoint with OpenAPI / Swagger UI / ReDoc and CORS."""

import logging
from contextlib import asynccontextmanager

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

from app.config import get_settings
from app.rate_limit import RateLimitMiddleware, build_default_rules
from app.routers import admin, assets, auth, bibliography, documents, files, projects
from app.services.storage import ensure_storage_root

settings = get_settings()
logger = logging.getLogger("sniudoc")

_INSECURE_SECRET_PREFIXES = ("change-me", "ssau-sniudoc-super-secret")


def _has_insecure_secret_key() -> bool:
    key = (settings.SECRET_KEY or "").strip().lower()
    return not key or key.startswith(_INSECURE_SECRET_PREFIXES)


@asynccontextmanager
async def lifespan(_: FastAPI):
    ensure_storage_root()

    if _has_insecure_secret_key():
        message = (
            "Обнаружен небезопасный SECRET_KEY по умолчанию. "
            "Задайте уникальное значение SECRET_KEY в .env перед развертыванием."
        )
        if settings.is_production and not settings.ALLOW_INSECURE_DEFAULTS:
            raise RuntimeError(
                f"{message} Для локальной проверки установите ALLOW_INSECURE_DEFAULTS=true."
            )
        logger.warning(message)

    if settings.is_production and settings.SEED_DEMO:
        logger.warning(
            "SEED_DEMO=true в production: будут созданы демонстрационные учетные записи. "
            "Установите SEED_DEMO=false для реального развертывания."
        )

    if settings.is_production and settings.ENABLE_DOCS:
        logger.warning(
            "ENABLE_DOCS=true в production: Swagger UI и OpenAPI доступны публично. "
            "Установите ENABLE_DOCS=false, если документация не нужна."
        )

    yield


app = FastAPI(
    title=settings.APP_NAME,
    version=settings.APP_VERSION,
    description=(
        "REST API сервиса **СниуДок** для автоматического форматирования Markdown-документов "
        "по стандарту Самарского университета **СТО 02068410-004-2018** с экспортом в DOCX/PDF/ZIP "
        "и хранением файлов в изолированном личном кабинете студента."
    ),
    docs_url="/docs" if settings.ENABLE_DOCS else None,
    redoc_url="/redoc" if settings.ENABLE_DOCS else None,
    openapi_url="/openapi.json" if settings.ENABLE_DOCS else None,
    lifespan=lifespan,
)

if settings.RATE_LIMIT_ENABLED:
    from app.rate_limit import build_default_pattern_rules

    app.add_middleware(
        RateLimitMiddleware,
        rules=build_default_rules(
            settings.API_V1_PREFIX,
            auth_attempts=settings.RATE_LIMIT_AUTH_ATTEMPTS,
            auth_window=settings.RATE_LIMIT_AUTH_WINDOW_SECONDS,
            documents_attempts=settings.RATE_LIMIT_DOCUMENTS_ATTEMPTS,
            documents_window=settings.RATE_LIMIT_DOCUMENTS_WINDOW_SECONDS,
        ),
        pattern_rules=build_default_pattern_rules(settings.API_V1_PREFIX),
        trust_proxy_headers=settings.TRUST_PROXY_HEADERS,
    )

# Added after the limiter so CORS stays the outermost middleware and 429
# responses still receive CORS headers.
app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.cors_origins_list,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


@app.get(f"{settings.API_V1_PREFIX}/health", tags=["Health"], summary="Проверка состояния API")
async def healthcheck():
    return {
        "status": "ok",
        "service": settings.APP_NAME,
        "version": settings.APP_VERSION,
        "standard": "СТО 02068410-004-2018",
    }


app.include_router(auth.router, prefix=settings.API_V1_PREFIX)
app.include_router(projects.router, prefix=settings.API_V1_PREFIX)
app.include_router(assets.router, prefix=settings.API_V1_PREFIX)
app.include_router(documents.router, prefix=settings.API_V1_PREFIX)
app.include_router(files.router, prefix=settings.API_V1_PREFIX)
app.include_router(bibliography.router, prefix=settings.API_V1_PREFIX)
app.include_router(admin.router, prefix=settings.API_V1_PREFIX)
