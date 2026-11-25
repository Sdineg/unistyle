"""FastAPI application entrypoint with OpenAPI / Swagger UI / ReDoc and CORS."""

import logging
from contextlib import asynccontextmanager

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

from app.config import get_settings
from app.routers import admin, assets, auth, bibliography, documents, files, projects
from app.services.storage import ensure_storage_root

settings = get_settings()
logger = logging.getLogger("sniudoc")


@asynccontextmanager
async def lifespan(_: FastAPI):
    ensure_storage_root()
    if settings.SECRET_KEY.startswith("change-me") or settings.SECRET_KEY.startswith("ssau-sniudoc-super-secret"):
        logger.warning("Insecure default SECRET_KEY detected! Set SECRET_KEY in .env before production deployment.")
    yield


app = FastAPI(
    title=settings.APP_NAME,
    version=settings.APP_VERSION,
    description=(
        "REST API сервиса **СниуДок** для автоматического форматирования Markdown-документов "
        "по стандарту Самарского университета **СТО 02068410-004-2018** с экспортом в DOCX/PDF/ZIP "
        "и хранением файлов в изолированном личном кабинете студента."
    ),
    docs_url="/docs",
    redoc_url="/redoc",
    openapi_url="/openapi.json",
    lifespan=lifespan,
)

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
