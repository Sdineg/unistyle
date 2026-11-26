"""CRUD endpoints for student document projects with strict owner data isolation."""

import logging
import uuid
from datetime import datetime, timezone
from typing import Any

from fastapi import APIRouter, Depends, HTTPException, Query, status
from sqlalchemy import desc, func, select
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import selectinload

from app.config import get_settings
from app.database import get_db
from app.defaults import DEFAULT_STO_MARKDOWN, build_title_config_for_user
from app.models import GeneratedFile, Project, ProjectAsset, User
from app.schemas import (
    MessageResponse,
    ProjectAssetOut,
    ProjectCreate,
    ProjectDetailOut,
    ProjectImportDraft,
    ProjectSummaryOut,
    ProjectUpdate,
)
from app.security import get_current_user
from app.services.data_uri import image_ext_for_subtype, iter_markdown_data_images, parse_data_uri
from app.services.html_sanitizer import sanitize_html
from app.services.storage import build_asset_rel_path, delete_file_safe, save_bytes
from app.services.svg_sanitizer import SvgValidationError, sanitize_svg_bytes

router = APIRouter(prefix="/projects", tags=["Projects"])
settings = get_settings()
logger = logging.getLogger(__name__)

_TITLE_CFG_STRING_LIMITS: dict[str, int] = {
    "ministry": 500,
    "university": 1500,
    "institute": 500,
    "faculty": 500,
    "department": 500,
    "workType": 120,
    "direction": 500,
    "educationLevel": 255,
    "profile": 500,
    "topic": 1000,
    "studentName": 255,
    "studentGroup": 64,
    "supervisorName": 255,
    "supervisorTitle": 255,
    "consultantName": 255,
    "normocontrolName": 255,
    "city": 120,
    "year": 16,
    "uploadedFileName": 255,
    "uploadedAssetId": 64,
}


async def get_owned_project(
    project_id: uuid.UUID,
    current_user: User,
    db: AsyncSession,
    with_assets: bool = False,
) -> Project:
    stmt = select(Project).where(Project.id == project_id, Project.owner_id == current_user.id)
    if with_assets:
        stmt = stmt.options(selectinload(Project.assets))
    res = await db.execute(stmt)
    project = res.scalar_one_or_none()
    if not project:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Проект не найден или недоступен для текущего пользователя.",
        )
    return project


def _coerce_bool(value: Any, default: bool = False) -> bool:
    if isinstance(value, bool):
        return value
    if isinstance(value, str):
        lowered = value.strip().lower()
        if lowered in ("", "0", "false", "no", "off"):
            return False
        if lowered in ("1", "true", "yes", "on"):
            return True
        return default
    if isinstance(value, (int, float)):
        return bool(value)
    return default


def _to_millisecond_precision(value: datetime) -> datetime:
    """Normalize timestamps for conflict checks (JS ISO strings keep milliseconds)."""
    if value.tzinfo is None:
        value = value.replace(tzinfo=timezone.utc)
    return value.astimezone(timezone.utc).replace(microsecond=(value.microsecond // 1000) * 1000)


def _truncate_utf8(text: str, limit: int) -> str:
    encoded = text.encode("utf-8")
    if len(encoded) <= limit:
        return text
    return encoded[:limit].decode("utf-8", errors="ignore")


def _sanitize_title_cfg(raw_cfg: dict | None) -> dict:
    cfg = dict(raw_cfg or {})
    cfg.pop("uploadedDocxData", None)

    for key, limit in _TITLE_CFG_STRING_LIMITS.items():
        if key not in cfg or cfg[key] is None:
            continue
        value = cfg[key] if isinstance(cfg[key], str) else str(cfg[key])
        cfg[key] = value[:limit]

    for key in ("enabled", "useUploadedDocx"):
        if key in cfg:
            cfg[key] = _coerce_bool(cfg[key], default=(key == "enabled"))

    preview = cfg.get("uploadedHtmlPreview")
    if isinstance(preview, str):
        cfg["uploadedHtmlPreview"] = _truncate_utf8(
            sanitize_html(preview), settings.MAX_TITLE_CONFIG_BYTES
        )
    elif preview is not None:
        cfg["uploadedHtmlPreview"] = None

    return cfg


def _reset_uploaded_title(cfg: dict) -> dict:
    """Clear uploaded-title metadata for a project that cannot have a title asset yet."""
    cfg["useUploadedDocx"] = False
    cfg["uploadedFileName"] = None
    cfg["uploadedHtmlPreview"] = None
    cfg["uploadedAssetId"] = None
    return cfg


def _sync_uploaded_title(project: Project, desired: bool) -> None:
    """Keep ``use_uploaded_title`` and ``title_page_config.useUploadedDocx`` consistent."""
    has_title_asset = any(asset.asset_type == "title_docx" for asset in project.assets)
    final_value = bool(desired and has_title_asset)

    project.use_uploaded_title = final_value
    cfg = dict(project.title_page_config or {})
    cfg["useUploadedDocx"] = final_value
    if not has_title_asset:
        cfg["uploadedFileName"] = None
        cfg["uploadedHtmlPreview"] = None
        cfg["uploadedAssetId"] = None
    project.title_page_config = cfg


def _to_project_detail(project: Project) -> ProjectDetailOut:
    return ProjectDetailOut(
        id=project.id,
        owner_id=project.owner_id,
        title=project.title,
        work_type=project.work_type,
        markdown_content=project.markdown_content,
        title_page_config=project.title_page_config or {},
        use_uploaded_title=project.use_uploaded_title,
        created_at=project.created_at,
        updated_at=project.updated_at,
        assets=[ProjectAssetOut.model_validate(a) for a in sorted(project.assets, key=lambda x: x.created_at, reverse=True)],
    )


@router.get("", response_model=list[ProjectSummaryOut], summary="Список проектов текущего пользователя")
async def list_projects(
    search: str | None = Query(default=None, max_length=120),
    work_type: str | None = Query(default=None, max_length=120),
    limit: int = Query(default=50, ge=1, le=200),
    offset: int = Query(default=0, ge=0),
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    stmt = select(Project).where(Project.owner_id == current_user.id)
    if search and search.strip():
        stmt = stmt.where(Project.title.ilike(f"%{search.strip()}%"))
    if work_type and work_type.strip():
        stmt = stmt.where(Project.work_type == work_type.strip())
    stmt = stmt.order_by(desc(Project.updated_at)).limit(limit).offset(offset)

    projects = (await db.execute(stmt)).scalars().all()
    if not projects:
        return []

    project_ids = [p.id for p in projects]
    assets_counts = dict(
        (
            await db.execute(
                select(ProjectAsset.project_id, func.count(ProjectAsset.id))
                .where(ProjectAsset.project_id.in_(project_ids))
                .group_by(ProjectAsset.project_id)
            )
        ).all()
    )
    files_counts = dict(
        (
            await db.execute(
                select(GeneratedFile.project_id, func.count(GeneratedFile.id))
                .where(GeneratedFile.project_id.in_(project_ids))
                .group_by(GeneratedFile.project_id)
            )
        ).all()
    )

    return [
        ProjectSummaryOut(
            id=p.id,
            title=p.title,
            work_type=p.work_type,
            use_uploaded_title=p.use_uploaded_title,
            created_at=p.created_at,
            updated_at=p.updated_at,
            assets_count=int(assets_counts.get(p.id, 0)),
            files_count=int(files_counts.get(p.id, 0)),
        )
        for p in projects
    ]


@router.post("", response_model=ProjectDetailOut, status_code=status.HTTP_201_CREATED, summary="Создать новый проект")
async def create_project(
    payload: ProjectCreate,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    title_cfg = (
        _sanitize_title_cfg(payload.title_page_config)
        if payload.title_page_config
        else build_title_config_for_user(
            full_name=current_user.full_name,
            student_group=current_user.student_group,
            institute=current_user.institute,
            faculty=current_user.faculty,
            department=current_user.department,
            topic=payload.title.strip(),
            work_type=payload.work_type.strip(),
        )
    )
    _reset_uploaded_title(title_cfg)

    project = Project(
        owner_id=current_user.id,
        title=payload.title.strip(),
        work_type=payload.work_type.strip(),
        markdown_content=payload.markdown_content if payload.markdown_content is not None else DEFAULT_STO_MARKDOWN,
        title_page_config=title_cfg,
        use_uploaded_title=False,
    )
    db.add(project)
    await db.commit()
    loaded = await get_owned_project(project.id, current_user, db, with_assets=True)
    return _to_project_detail(loaded)


@router.post(
    "/import-draft",
    response_model=ProjectDetailOut,
    status_code=status.HTTP_201_CREATED,
    summary="Импорт гостевого черновика в личный кабинет",
)
async def import_guest_draft(
    payload: ProjectImportDraft,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    project_id = uuid.uuid4()
    markdown = payload.markdown_content
    created_assets: list[ProjectAsset] = []
    total_bytes = 0

    # Move inline data-URI images (base64 and utf8/charset-encoded SVG) into project assets.
    try:
        for match in list(iter_markdown_data_images(markdown)):
            caption = (match.group(1).strip() or "Иллюстрация")[:255]
            parsed = parse_data_uri(match.group(2))
            if not parsed:
                continue

            subtype, raw_bytes = parsed
            mapping = image_ext_for_subtype(subtype)
            if mapping is None or not raw_bytes:
                continue
            if len(raw_bytes) > settings.MAX_ASSET_SIZE_BYTES:
                continue

            ext, mime = mapping
            if mime == "image/svg+xml":
                try:
                    raw_bytes = sanitize_svg_bytes(
                        raw_bytes, max_bytes=settings.MAX_ASSET_SIZE_BYTES
                    )
                except SvgValidationError as exc:
                    logger.warning(
                        "Пропущено небезопасное inline SVG при импорте черновика: %s",
                        exc,
                    )
                    continue
                if len(raw_bytes) > settings.MAX_ASSET_SIZE_BYTES:
                    continue

            if total_bytes + len(raw_bytes) > settings.MAX_IMPORT_TOTAL_BYTES:
                break

            asset_id = uuid.uuid4()
            rel_path = build_asset_rel_path(current_user.id, project_id, asset_id, ext)
            asset = ProjectAsset(
                id=asset_id,
                project_id=project_id,
                owner_id=current_user.id,
                asset_type="image",
                original_filename=f"imported_{len(created_assets) + 1}.{ext}",
                mime_type=mime,
                size_bytes=len(raw_bytes),
                storage_path=rel_path,
                caption=caption,
            )
            created_assets.append(asset)
            save_bytes(rel_path, raw_bytes)
            total_bytes += len(raw_bytes)
            markdown = markdown.replace(match.group(0), f"![{caption}](asset://{asset_id})", 1)

        clean_cfg = _sanitize_title_cfg(payload.title_page_config)
        _reset_uploaded_title(clean_cfg)

        project = Project(
            id=project_id,
            owner_id=current_user.id,
            title=payload.title.strip(),
            work_type=payload.work_type.strip(),
            markdown_content=markdown,
            title_page_config=clean_cfg,
            use_uploaded_title=False,
        )
        db.add(project)
        for asset in created_assets:
            db.add(asset)
        await db.commit()
    except Exception:
        await db.rollback()
        for asset in created_assets:
            delete_file_safe(asset.storage_path)
        raise

    loaded = await get_owned_project(project.id, current_user, db, with_assets=True)
    return _to_project_detail(loaded)


@router.get("/{project_id}", response_model=ProjectDetailOut, summary="Получить проект по ID")
async def get_project(
    project_id: uuid.UUID,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    project = await get_owned_project(project_id, current_user, db, with_assets=True)
    return _to_project_detail(project)


@router.patch("/{project_id}", response_model=ProjectDetailOut, summary="Обновить содержимое и настройки проекта")
async def update_project(
    project_id: uuid.UUID,
    payload: ProjectUpdate,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    project = await get_owned_project(project_id, current_user, db, with_assets=True)

    if payload.expected_updated_at is not None:
        if _to_millisecond_precision(project.updated_at) != _to_millisecond_precision(
            payload.expected_updated_at
        ):
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail="Проект был изменен в другой вкладке. Обновите данные и повторите попытку.",
            )

    desired_uploaded_title = project.use_uploaded_title
    if payload.title_page_config is not None:
        new_cfg = _sanitize_title_cfg(payload.title_page_config)
        if "useUploadedDocx" in new_cfg:
            desired_uploaded_title = bool(new_cfg.get("useUploadedDocx"))
        project.title_page_config = new_cfg

    if payload.title is not None:
        project.title = payload.title.strip()
    if payload.work_type is not None:
        project.work_type = payload.work_type.strip()
    if payload.markdown_content is not None:
        project.markdown_content = payload.markdown_content
    if payload.use_uploaded_title is not None:
        desired_uploaded_title = payload.use_uploaded_title

    _sync_uploaded_title(project, desired_uploaded_title)

    await db.commit()
    loaded = await get_owned_project(project.id, current_user, db, with_assets=True)
    return _to_project_detail(loaded)


@router.delete("/{project_id}", response_model=MessageResponse, summary="Удалить проект и его ассеты")
async def delete_project(
    project_id: uuid.UUID,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    project = await get_owned_project(project_id, current_user, db, with_assets=True)
    asset_paths = [asset.storage_path for asset in project.assets]

    await db.delete(project)
    await db.commit()
    for path in asset_paths:
        delete_file_safe(path)
    return MessageResponse(message="Проект и связанные файлы успешно удалены.")
