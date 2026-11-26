"""Project asset upload and protected delivery endpoints (images & 1-page .docx title pages)."""

import asyncio
import io
import logging
import uuid
from pathlib import Path

import mammoth
from fastapi import APIRouter, Depends, File, Form, HTTPException, UploadFile, status
from fastapi.responses import FileResponse
from pypdf import PdfReader
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.config import get_settings
from app.database import get_db
from app.models import ProjectAsset, User
from app.routers.projects import get_owned_project
from app.schemas import MessageResponse, ProjectAssetOut
from app.security import get_current_user
from app.services.docx_builder import convert_docx_bytes_to_pdf_bytes
from app.services.docx_inspect import (
    estimate_docx_pages as _estimate_docx_pages,
    validate_docx_archive,
)
from app.services.html_sanitizer import sanitize_html
from app.services.image_format import (
    UnsupportedImageFormat,
    detect_raster_mime,
    normalize_image_filename,
)
from app.services.storage import (
    build_asset_rel_path,
    delete_file_safe,
    resolve_safe_storage_path,
    sanitize_filename,
    save_bytes,
)
from app.services.svg_sanitizer import SvgValidationError, sanitize_svg_bytes

router = APIRouter(tags=["Assets"])
settings = get_settings()
logger = logging.getLogger("sniudoc")

ALLOWED_IMAGE_MIMES = {
    "image/png": "png",
    "image/jpeg": "jpg",
    "image/jpg": "jpg",
    "image/webp": "webp",
    "image/svg+xml": "svg",
}


@router.post(
    "/projects/{project_id}/assets/image",
    response_model=ProjectAssetOut,
    status_code=status.HTTP_201_CREATED,
    summary="Загрузить иллюстрацию в проект",
)
async def upload_project_image(
    project_id: uuid.UUID,
    file: UploadFile = File(...),
    caption: str | None = Form(default=None),
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    project = await get_owned_project(project_id, current_user, db)

    mime = (file.content_type or "").lower()
    if mime not in ALLOWED_IMAGE_MIMES:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Допускаются только изображения PNG, JPG, WebP или SVG.",
        )

    content = await file.read()
    if not content:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Файл изображения пуст.")
    if len(content) > settings.MAX_ASSET_SIZE_BYTES:
        raise HTTPException(
            status_code=status.HTTP_413_REQUEST_ENTITY_TOO_LARGE,
            detail="Размер файла превышает допустимый лимит 15 МБ.",
        )

    ext = ALLOWED_IMAGE_MIMES[mime]
    is_svg = mime == "image/svg+xml"
    if is_svg:
        try:
            # Store only the canonical allowlisted document, never the raw upload.
            content = await asyncio.to_thread(
                sanitize_svg_bytes,
                content,
                max_bytes=settings.MAX_ASSET_SIZE_BYTES,
            )
        except SvgValidationError as exc:
            logger.info("SVG upload rejected: %s", exc)
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="SVG содержит небезопасные или некорректные элементы.",
            )
    else:
        # The declared Content-Type is only a hint: the actual bytes are the
        # source of truth for the stored extension and MIME type.
        try:
            ext, detected_mime = await asyncio.to_thread(detect_raster_mime, content)
        except UnsupportedImageFormat:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Файл не является корректным изображением PNG, JPG или WebP.",
            )
        except Exception:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Файл изображения повреждён или имеет недопустимый формат.",
            )
        if detected_mime != mime:
            logger.info(
                "Image Content-Type %s does not match detected format %s; using detected",
                mime,
                detected_mime,
            )
        mime = detected_mime

    asset_id = uuid.uuid4()
    rel_path = build_asset_rel_path(current_user.id, project.id, asset_id, ext)
    try:
        await asyncio.to_thread(save_bytes, rel_path, content)
    except Exception:
        delete_file_safe(rel_path)
        raise

    clean_caption = (caption or "").strip().rstrip(".")
    if not clean_caption:
        stem = Path(file.filename or "Иллюстрация").stem.replace("_", " ").replace("-", " ").strip()
        clean_caption = stem.capitalize() if stem else "Иллюстрационный материал"
    clean_caption = clean_caption.strip()[:255]

    original_name = file.filename or f"image.{ext}"
    if not is_svg:
        original_name = normalize_image_filename(original_name, ext)

    asset = ProjectAsset(
        id=asset_id,
        project_id=project.id,
        owner_id=current_user.id,
        asset_type="image",
        original_filename=sanitize_filename(original_name),
        mime_type=mime,
        size_bytes=len(content),
        storage_path=rel_path,
        caption=clean_caption,
    )
    try:
        db.add(asset)
        await db.commit()
    except Exception:
        await db.rollback()
        delete_file_safe(rel_path)
        raise
    await db.refresh(asset)
    return ProjectAssetOut.model_validate(asset)


@router.post(
    "/projects/{project_id}/assets/title-docx",
    response_model=ProjectAssetOut,
    status_code=status.HTTP_201_CREATED,
    summary="Загрузить одностраничный титульный лист .docx",
)
async def upload_title_docx(
    project_id: uuid.UUID,
    file: UploadFile = File(...),
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    project = await get_owned_project(project_id, current_user, db)
    filename = file.filename or "title.docx"
    if not filename.lower().endswith(".docx"):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Титульный лист должен быть в формате Microsoft Word (.docx).",
        )

    content = await file.read()
    if not content:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Загруженный файл пуст.")
    if len(content) > settings.MAX_ASSET_SIZE_BYTES:
        raise HTTPException(
            status_code=status.HTTP_413_REQUEST_ENTITY_TOO_LARGE,
            detail="Размер файла превышает 15 МБ.",
        )

    try:
        await asyncio.to_thread(validate_docx_archive, content)
    except ValueError as exc:
        logger.info("Uploaded title .docx rejected by archive validator: %s", exc)
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Не удалось прочитать .docx файл. Проверьте формат.",
        )

    def _count_pdf_pages(pdf_bytes: bytes) -> int:
        return len(PdfReader(io.BytesIO(pdf_bytes)).pages)

    page_count_approximate = False
    try:
        title_pdf = await convert_docx_bytes_to_pdf_bytes(content)
        page_count = await asyncio.to_thread(_count_pdf_pages, title_pdf)
    except Exception:
        # LibreOffice is unavailable or failed: fall back to a structural
        # estimate so local development works without it. The estimate may
        # overcount pages, which only makes the one-page check stricter.
        logger.warning(
            "LibreOffice page check failed for uploaded title .docx; "
            "falling back to structural page estimate",
            exc_info=True,
        )
        try:
            page_count = await asyncio.to_thread(_estimate_docx_pages, content)
            page_count_approximate = True
            logger.info("Title .docx page count estimated structurally: %s", page_count)
        except Exception:
            logger.exception("Structural page estimation failed for uploaded title .docx")
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Не удалось прочитать .docx файл. Проверьте формат.",
            )

    if page_count < 1 or page_count > settings.MAX_TITLE_DOCX_PAGES:
        approximate_suffix = " (приблизительно)" if page_count_approximate else ""
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=(
                f"Титульный лист должен содержать не более {settings.MAX_TITLE_DOCX_PAGES} страниц "
                f"(обнаружено {page_count}{approximate_suffix})."
            ),
        )

    def _extract_title_preview(docx_bytes: bytes) -> str:
        html_res = mammoth.convert_to_html(io.BytesIO(docx_bytes))
        return sanitize_html(html_res.value)

    try:
        html_preview = await asyncio.to_thread(_extract_title_preview, content)
    except Exception:
        logger.exception("Failed to read uploaded title .docx with mammoth")
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Не удалось прочитать .docx файл. Проверьте формат.",
        )

    old_res = await db.execute(
        select(ProjectAsset).where(
            ProjectAsset.project_id == project.id,
            ProjectAsset.asset_type == "title_docx",
        )
    )
    old_assets = list(old_res.scalars().all())
    old_paths = [old_asset.storage_path for old_asset in old_assets]

    # Save the new file first so a failed save/commit never destroys the previous title.
    asset_id = uuid.uuid4()
    rel_path = build_asset_rel_path(current_user.id, project.id, asset_id, "docx")
    try:
        await asyncio.to_thread(save_bytes, rel_path, content)
    except Exception:
        delete_file_safe(rel_path)
        raise

    asset = ProjectAsset(
        id=asset_id,
        project_id=project.id,
        owner_id=current_user.id,
        asset_type="title_docx",
        original_filename=sanitize_filename(filename, "title.docx"),
        mime_type="application/vnd.openxmlformats-officedocument.wordprocessingml.document",
        size_bytes=len(content),
        storage_path=rel_path,
        caption="Загруженный титульный лист",
        html_preview=html_preview,
    )
    try:
        db.add(asset)
        for old_asset in old_assets:
            await db.delete(old_asset)

        cfg = dict(project.title_page_config or {})
        cfg["useUploadedDocx"] = True
        cfg["uploadedFileName"] = asset.original_filename
        cfg["uploadedHtmlPreview"] = html_preview
        cfg["uploadedAssetId"] = str(asset_id)
        project.title_page_config = cfg
        project.use_uploaded_title = True

        await db.commit()
    except Exception:
        await db.rollback()
        delete_file_safe(rel_path)
        raise

    for old_path in old_paths:
        delete_file_safe(old_path)

    await db.refresh(asset)
    return ProjectAssetOut.model_validate(asset)


@router.get(
    "/projects/{project_id}/assets",
    response_model=list[ProjectAssetOut],
    summary="Список ассетов проекта",
)
async def list_project_assets(
    project_id: uuid.UUID,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    project = await get_owned_project(project_id, current_user, db, with_assets=True)
    return [ProjectAssetOut.model_validate(a) for a in sorted(project.assets, key=lambda x: x.created_at, reverse=True)]


@router.get("/assets/{asset_id}", summary="Скачать/получить файл ассета (с проверкой владельца)")
async def get_asset_file(
    asset_id: uuid.UUID,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    res = await db.execute(
        select(ProjectAsset).where(
            ProjectAsset.id == asset_id,
            ProjectAsset.owner_id == current_user.id,
        )
    )
    asset = res.scalar_one_or_none()
    if not asset:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Файл ассета не найден.")

    disk_path = resolve_safe_storage_path(asset.storage_path)
    if not disk_path.exists():
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Файл отсутствует в хранилище.")

    return FileResponse(
        path=str(disk_path),
        media_type=asset.mime_type,
        filename=asset.original_filename,
        headers={
            "X-Content-Type-Options": "nosniff",
            "Content-Security-Policy": "sandbox",
        },
    )


@router.delete("/assets/{asset_id}", response_model=MessageResponse, summary="Удалить ассет проекта")
async def delete_asset(
    asset_id: uuid.UUID,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    res = await db.execute(
        select(ProjectAsset).where(
            ProjectAsset.id == asset_id,
            ProjectAsset.owner_id == current_user.id,
        )
    )
    asset = res.scalar_one_or_none()
    if not asset:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Файл ассета не найден.")

    if asset.asset_type == "title_docx":
        project = await get_owned_project(asset.project_id, current_user, db)
        cfg = dict(project.title_page_config or {})
        cfg["useUploadedDocx"] = False
        cfg["uploadedFileName"] = None
        cfg["uploadedHtmlPreview"] = None
        cfg["uploadedAssetId"] = None
        project.title_page_config = cfg
        project.use_uploaded_title = False

    storage_path = asset.storage_path
    await db.delete(asset)
    await db.commit()
    delete_file_safe(storage_path)
    return MessageResponse(message="Ассет успешно удален.")
