"""Stateless STO SGAU validation/autofix endpoints and project export into Personal Cabinet."""

import logging
import uuid
from pathlib import Path

from fastapi import APIRouter, Depends, HTTPException, status
from fastapi.concurrency import run_in_threadpool
from sqlalchemy.ext.asyncio import AsyncSession

from app.database import get_db
from app.models import GeneratedFile, User
from app.routers.projects import get_owned_project
from app.schemas import (
    AutofixResponse,
    ExportRequest,
    GeneratedFileOut,
    LintIssueOut,
    LintRequest,
    LintResponse,
)
from app.security import get_current_user
from app.services.docx_builder import (
    build_docx_bytes,
    build_markdown_with_base64,
    build_zip_bundle_bytes,
    convert_docx_bytes_to_pdf_bytes,
)
from app.services.sto_linter import autofix_markdown, lint_markdown
from app.services.storage import build_export_rel_path, resolve_safe_storage_path, sanitize_filename, save_bytes

router = APIRouter(tags=["Documents & Export"])
logger = logging.getLogger("sniudoc")


def _to_generated_file_out(gf: GeneratedFile) -> GeneratedFileOut:
    return GeneratedFileOut(
        id=gf.id,
        project_id=gf.project_id,
        project_title_snapshot=gf.project_title_snapshot,
        file_name=gf.file_name,
        file_format=gf.file_format,
        mime_type=gf.mime_type,
        size_bytes=gf.size_bytes,
        has_pdf_preview=bool(gf.preview_pdf_path),
        lint_errors_count=gf.lint_errors_count,
        created_at=gf.created_at,
    )


@router.post("/documents/lint", response_model=LintResponse, summary="Проверка Markdown по СТО СГАУ 02068410-004-2018")
async def lint_document_endpoint(payload: LintRequest):
    raw_issues = await run_in_threadpool(lint_markdown, payload.markdown)
    issues = [LintIssueOut(**item) for item in raw_issues]
    return LintResponse(
        issues=issues,
        error_count=sum(1 for i in issues if i.severity == "error"),
        warning_count=sum(1 for i in issues if i.severity == "warning"),
        info_count=sum(1 for i in issues if i.severity == "info"),
    )


@router.post("/documents/autofix", response_model=AutofixResponse, summary="Автоматическое исправление нарушений СТО СГАУ")
async def autofix_document_endpoint(payload: LintRequest):
    fixed, changes = await run_in_threadpool(autofix_markdown, payload.markdown)
    return AutofixResponse(new_markdown=fixed, changes_count=changes)


@router.post(
    "/projects/{project_id}/export",
    response_model=GeneratedFileOut,
    status_code=status.HTTP_201_CREATED,
    summary="Сборка документа (DOCX / PDF / ZIP / MD) с сохранением в личный кабинет",
)
async def export_project(
    project_id: uuid.UUID,
    payload: ExportRequest,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    project = await get_owned_project(project_id, current_user, db, with_assets=True)

    assets_map: dict[str, Path] = {}
    assets_mime: dict[str, str] = {}
    assets_names: dict[str, str] = {}
    uploaded_title_path: Path | None = None

    for asset in project.assets:
        disk_path = resolve_safe_storage_path(asset.storage_path)
        if asset.asset_type == "image":
            aid = str(asset.id).lower()
            assets_map[aid] = disk_path
            assets_mime[aid] = asset.mime_type
            assets_names[aid] = asset.original_filename
        elif asset.asset_type == "title_docx":
            uploaded_title_path = disk_path

    issues = await run_in_threadpool(lint_markdown, project.markdown_content)
    lint_err_count = sum(1 for item in issues if item["severity"] == "error")

    base_slug = sanitize_filename(project.title[:48], "document_sto")
    file_id = uuid.uuid4()
    preview_pdf_rel: str | None = None

    if payload.format in ("docx", "pdf"):
        docx_bytes = await run_in_threadpool(
            build_docx_bytes,
            markdown=project.markdown_content,
            title_cfg=project.title_page_config or {},
            assets_map=assets_map,
            use_uploaded_title=project.use_uploaded_title,
            uploaded_title_path=uploaded_title_path,
        )

        if payload.format == "docx":
            rel_path = build_export_rel_path(current_user.id, file_id, "docx")
            save_bytes(rel_path, docx_bytes)
            file_name = f"{base_slug}_СТО_СГАУ.docx"
            mime_type = "application/vnd.openxmlformats-officedocument.wordprocessingml.document"
            size_bytes = len(docx_bytes)

            # Generate paired PDF preview via LibreOffice for in-browser viewing
            try:
                pdf_bytes = await convert_docx_bytes_to_pdf_bytes(docx_bytes)
                preview_rel = build_export_rel_path(current_user.id, uuid.uuid4(), "pdf")
                save_bytes(preview_rel, pdf_bytes)
                preview_pdf_rel = preview_rel
            except Exception:
                preview_pdf_rel = None
        else:
            try:
                pdf_bytes = await convert_docx_bytes_to_pdf_bytes(docx_bytes)
            except Exception:
                logger.exception("LibreOffice failed to build PDF for project %s", project.id)
                raise HTTPException(
                    status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
                    detail="Не удалось сформировать PDF. Попробуйте позже.",
                )
            rel_path = build_export_rel_path(current_user.id, file_id, "pdf")
            save_bytes(rel_path, pdf_bytes)
            preview_pdf_rel = rel_path
            file_name = f"{base_slug}_СТО_СГАУ.pdf"
            mime_type = "application/pdf"
            size_bytes = len(pdf_bytes)

    elif payload.format == "zip":
        zip_bytes = await run_in_threadpool(
            build_zip_bundle_bytes,
            markdown=project.markdown_content,
            assets_map=assets_map,
            assets_names=assets_names,
            uploaded_title_path=uploaded_title_path if project.use_uploaded_title else None,
        )
        rel_path = build_export_rel_path(current_user.id, file_id, "zip")
        save_bytes(rel_path, zip_bytes)
        file_name = f"{base_slug}_markdown_bundle.zip"
        mime_type = "application/zip"
        size_bytes = len(zip_bytes)

    else:  # md_base64
        md_full = await run_in_threadpool(
            build_markdown_with_base64, project.markdown_content, assets_map, assets_mime
        )
        md_bytes = md_full.encode("utf-8")
        rel_path = build_export_rel_path(current_user.id, file_id, "md")
        save_bytes(rel_path, md_bytes)
        file_name = f"{base_slug}_full.md"
        mime_type = "text/markdown; charset=utf-8"
        size_bytes = len(md_bytes)

    gf = GeneratedFile(
        id=file_id,
        project_id=project.id,
        owner_id=current_user.id,
        project_title_snapshot=project.title,
        file_name=file_name,
        file_format="md" if payload.format == "md_base64" else payload.format,
        mime_type=mime_type,
        size_bytes=size_bytes,
        storage_path=rel_path,
        preview_pdf_path=preview_pdf_rel,
        lint_errors_count=lint_err_count,
    )
    db.add(gf)
    await db.commit()
    await db.refresh(gf)
    return _to_generated_file_out(gf)
