"""Project asset upload and protected delivery endpoints (images & 1-page .docx title pages)."""

import io
import re
import uuid
from pathlib import Path

import mammoth
from fastapi import APIRouter, Depends, File, Form, HTTPException, UploadFile, status
from fastapi.responses import FileResponse
from PIL import Image, UnidentifiedImageError
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.config import get_settings
from app.database import get_db
from app.models import ProjectAsset, User
from app.routers.projects import get_owned_project
from app.schemas import MessageResponse, ProjectAssetOut
from app.security import get_current_user
from app.services.html_sanitizer import sanitize_html
from app.services.storage import (
    build_asset_rel_path,
    delete_file_safe,
    resolve_safe_storage_path,
    sanitize_filename,
    save_bytes,
)

router = APIRouter(tags=["Assets"])
settings = get_settings()

_UNSAFE_SVG_RE = re.compile(
    r"<\s*(script|foreignObject|iframe|object|embed)\b|javascript\s*:|\bon[a-z]+\s*=",
    re.IGNORECASE,
)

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
    if mime == "image/svg+xml":
        try:
            svg_text = content.decode("utf-8")
        except UnicodeDecodeError:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Некорректная кодировка SVG-файла.",
            )
        if "<svg" not in svg_text.lower() or _UNSAFE_SVG_RE.search(svg_text):
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="SVG содержит небезопасные или некорректные элементы.",
            )
    else:
        try:
            with Image.open(io.BytesIO(content)) as img:
                img.verify()
                detected_fmt = (img.format or "").upper()
            if detected_fmt not in ("PNG", "JPEG", "WEBP"):
                raise HTTPException(
                    status_code=status.HTTP_400_BAD_REQUEST,
                    detail="Файл не является корректным изображением PNG, JPG или WebP.",
                )
        except HTTPException:
            raise
        except (UnidentifiedImageError, Exception):
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Файл изображения повреждён или имеет недопустимый формат.",
            )

    asset_id = uuid.uuid4()
    rel_path = build_asset_rel_path(current_user.id, project.id, asset_id, ext)
    save_bytes(rel_path, content)

    clean_caption = (caption or "").strip().rstrip(".")
    if not clean_caption:
        stem = Path(file.filename or "Иллюстрация").stem.replace("_", " ").replace("-", " ").strip()
        clean_caption = stem.capitalize() if stem else "Иллюстрационный материал"

    asset = ProjectAsset(
        id=asset_id,
        project_id=project.id,
        owner_id=current_user.id,
        asset_type="image",
        original_filename=sanitize_filename(file.filename or f"image.{ext}"),
        mime_type=mime,
        size_bytes=len(content),
        storage_path=rel_path,
        caption=clean_caption,
    )
    db.add(asset)
    await db.commit()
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
        html_res = mammoth.convert_to_html(io.BytesIO(content))
        html_preview = sanitize_html(html_res.value)
    except Exception as exc:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"Не удалось прочитать .docx файл: {exc}",
        )

    # Remove previous title_docx assets for this project
    old_res = await db.execute(
        select(ProjectAsset).where(
            ProjectAsset.project_id == project.id,
            ProjectAsset.asset_type == "title_docx",
        )
    )
    for old_asset in old_res.scalars().all():
        delete_file_safe(old_asset.storage_path)
        await db.delete(old_asset)

    asset_id = uuid.uuid4()
    rel_path = build_asset_rel_path(current_user.id, project.id, asset_id, "docx")
    save_bytes(rel_path, content)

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
    db.add(asset)

    cfg = dict(project.title_page_config or {})
    cfg["useUploadedDocx"] = True
    cfg["uploadedFileName"] = asset.original_filename
    cfg["uploadedHtmlPreview"] = html_preview
    cfg["uploadedAssetId"] = str(asset_id)
    project.title_page_config = cfg
    project.use_uploaded_title = True

    await db.commit()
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
