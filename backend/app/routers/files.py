"""Personal cabinet generated files endpoints (list, inline preview, download, delete)."""

import io
import uuid
import zipfile

import mammoth
from fastapi import APIRouter, Depends, HTTPException, Query, status
from fastapi.concurrency import run_in_threadpool
from fastapi.responses import FileResponse
from sqlalchemy import desc, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.database import get_db
from app.models import GeneratedFile, User
from app.routers.documents import _to_generated_file_out
from app.schemas import FileTextPreviewOut, GeneratedFileOut, MessageResponse, ZipPreviewEntry
from app.security import get_current_user
from app.services.storage import delete_file_safe, resolve_safe_storage_path

router = APIRouter(prefix="/files", tags=["Personal Cabinet Files"])


def _extract_docx_text(disk_path) -> str:
    """Blocking DOCX text extraction, executed in a worker thread."""

    return mammoth.extract_raw_text(io.BytesIO(disk_path.read_bytes())).value


async def _get_owned_file(file_id: uuid.UUID, current_user: User, db: AsyncSession) -> GeneratedFile:
    res = await db.execute(
        select(GeneratedFile).where(
            GeneratedFile.id == file_id,
            GeneratedFile.owner_id == current_user.id,
        )
    )
    gf = res.scalar_one_or_none()
    if not gf:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Файл не найден или недоступен для текущего пользователя.",
        )
    return gf


@router.get("", response_model=list[GeneratedFileOut], summary="Список готовых файлов в личном кабинете")
async def list_generated_files(
    file_format: str | None = Query(default=None, max_length=16),
    project_id: uuid.UUID | None = Query(default=None),
    search: str | None = Query(default=None, max_length=120),
    limit: int = Query(default=100, ge=1, le=500),
    offset: int = Query(default=0, ge=0),
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    stmt = select(GeneratedFile).where(GeneratedFile.owner_id == current_user.id)
    if file_format and file_format.strip():
        stmt = stmt.where(GeneratedFile.file_format == file_format.strip().lower())
    if project_id is not None:
        stmt = stmt.where(GeneratedFile.project_id == project_id)
    if search and search.strip():
        q = f"%{search.strip()}%"
        stmt = stmt.where(
            GeneratedFile.file_name.ilike(q) | GeneratedFile.project_title_snapshot.ilike(q)
        )
    stmt = stmt.order_by(desc(GeneratedFile.created_at)).limit(limit).offset(offset)
    files = (await db.execute(stmt)).scalars().all()
    return [_to_generated_file_out(f) for f in files]


@router.get("/{file_id}/download", summary="Скачать обработанный файл из личного кабинета")
async def download_generated_file(
    file_id: uuid.UUID,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    gf = await _get_owned_file(file_id, current_user, db)
    disk_path = resolve_safe_storage_path(gf.storage_path)
    if not disk_path.exists():
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Файл отсутствует на диске.")

    return FileResponse(
        path=str(disk_path),
        media_type=gf.mime_type,
        filename=gf.file_name,
    )


@router.get("/{file_id}/preview", summary="Просмотр файла (PDF в браузере, текст Markdown или содержимое ZIP)")
async def preview_generated_file(
    file_id: uuid.UUID,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    gf = await _get_owned_file(file_id, current_user, db)

    # 1. PDF stream (direct PDF or LibreOffice-converted preview of DOCX)
    if gf.preview_pdf_path:
        pdf_path = resolve_safe_storage_path(gf.preview_pdf_path)
        if pdf_path.exists():
            return FileResponse(
                path=str(pdf_path),
                media_type="application/pdf",
                headers={"Content-Disposition": 'inline; filename="preview.pdf"'},
            )

    disk_path = resolve_safe_storage_path(gf.storage_path)
    if not disk_path.exists():
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Файл отсутствует на диске.")

    # 2. Fallback for DOCX if LibreOffice preview wasn't generated
    if gf.file_format == "docx":
        content = await run_in_threadpool(_extract_docx_text, disk_path)
        return FileTextPreviewOut(
            file_id=gf.id,
            file_name=gf.file_name,
            file_format=gf.file_format,
            content=content,
        )

    # 3. Markdown preview
    if gf.file_format == "md":
        text = disk_path.read_text(encoding="utf-8", errors="replace")
        return FileTextPreviewOut(
            file_id=gf.id,
            file_name=gf.file_name,
            file_format=gf.file_format,
            content=text,
        )

    # 4. ZIP contents + document.md preview
    if gf.file_format == "zip":
        entries: list[ZipPreviewEntry] = []
        md_content: str | None = None
        with zipfile.ZipFile(disk_path, "r") as zf:
            for info in zf.infolist():
                entries.append(ZipPreviewEntry(name=info.filename, size_bytes=info.file_size))
                if info.filename == "document.md":
                    md_content = zf.read(info.filename).decode("utf-8", errors="replace")
        return FileTextPreviewOut(
            file_id=gf.id,
            file_name=gf.file_name,
            file_format=gf.file_format,
            content=md_content,
            zip_entries=entries,
        )

    raise HTTPException(status_code=status.HTTP_415_UNSUPPORTED_MEDIA_TYPE, detail="Предпросмотр не поддерживается.")


@router.delete("/{file_id}", response_model=MessageResponse, summary="Удалить обработанный файл из личного кабинета")
async def delete_generated_file(
    file_id: uuid.UUID,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    gf = await _get_owned_file(file_id, current_user, db)
    paths_to_delete = [gf.storage_path]
    if gf.preview_pdf_path and gf.preview_pdf_path != gf.storage_path:
        paths_to_delete.append(gf.preview_pdf_path)

    await db.delete(gf)
    await db.commit()
    for path in paths_to_delete:
        delete_file_safe(path)
    return MessageResponse(message="Файл успешно удален из личного кабинета.")
