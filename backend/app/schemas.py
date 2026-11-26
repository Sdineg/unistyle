"""Pydantic v2 schemas for API-first contracts and OpenAPI documentation."""

from __future__ import annotations

import json
import uuid
from datetime import datetime
from typing import Any, Literal

from pydantic import BaseModel, ConfigDict, EmailStr, Field, field_validator


def _validate_bcrypt_password(v: str) -> str:
    if len(v.encode("utf-8")) > 72:
        raise ValueError("Пароль не должен превышать 72 байта (до ~36 кириллических символов).")
    return v


def _validate_title_cfg_size(v: dict[str, Any] | None) -> dict[str, Any] | None:
    if v is not None and len(json.dumps(v, ensure_ascii=False).encode("utf-8")) > 200_000:
        raise ValueError("Настройки титульного листа превышают допустимый размер.")
    return v


class RoleOut(BaseModel):
    code: str
    name: str
    model_config = ConfigDict(from_attributes=True)


class UserRegister(BaseModel):
    email: EmailStr
    password: str = Field(min_length=6, max_length=72)
    full_name: str = Field(min_length=2, max_length=255)
    student_group: str | None = Field(default=None, max_length=64)
    institute: str | None = Field(default=None, max_length=255)
    faculty: str | None = Field(default=None, max_length=255)
    department: str | None = Field(default=None, max_length=255)

    @field_validator("password")
    @classmethod
    def check_password_bytes(cls, v: str) -> str:
        return _validate_bcrypt_password(v)


class UserLogin(BaseModel):
    email: EmailStr
    password: str = Field(min_length=1, max_length=72)

    @field_validator("password")
    @classmethod
    def check_password_bytes(cls, v: str) -> str:
        return _validate_bcrypt_password(v)


class UserUpdate(BaseModel):
    full_name: str | None = Field(default=None, min_length=2, max_length=255)
    student_group: str | None = Field(default=None, max_length=64)
    institute: str | None = Field(default=None, max_length=255)
    faculty: str | None = Field(default=None, max_length=255)
    department: str | None = Field(default=None, max_length=255)


class UserOut(BaseModel):
    id: uuid.UUID
    email: EmailStr
    full_name: str
    student_group: str | None
    institute: str | None
    faculty: str | None
    department: str | None
    role: RoleOut
    is_active: bool
    created_at: datetime

    model_config = ConfigDict(from_attributes=True)


class TokenPair(BaseModel):
    access_token: str
    refresh_token: str
    token_type: str = "bearer"
    expires_in: int
    user: UserOut


class RefreshRequest(BaseModel):
    refresh_token: str


class LogoutRequest(BaseModel):
    refresh_token: str | None = None


class MessageResponse(BaseModel):
    message: str


class PasswordChange(BaseModel):
    current_password: str = Field(min_length=6, max_length=72)
    new_password: str = Field(min_length=6, max_length=72)

    @field_validator("current_password", "new_password")
    @classmethod
    def check_password_bytes(cls, v: str) -> str:
        return _validate_bcrypt_password(v)


class AdminUserUpdate(BaseModel):
    is_active: bool | None = None
    role_code: Literal["student", "admin"] | None = None


class ProjectAssetOut(BaseModel):
    id: uuid.UUID
    project_id: uuid.UUID
    asset_type: str
    original_filename: str
    mime_type: str
    size_bytes: int
    caption: str | None
    html_preview: str | None
    created_at: datetime

    model_config = ConfigDict(from_attributes=True)


class ProjectCreate(BaseModel):
    title: str = Field(min_length=1, max_length=255)
    work_type: str = Field(default="КУРСОВАЯ РАБОТА", max_length=120)
    markdown_content: str | None = Field(default=None, max_length=2_000_000)
    title_page_config: dict[str, Any] | None = None

    @field_validator("title_page_config")
    @classmethod
    def check_cfg_size(cls, v: dict[str, Any] | None) -> dict[str, Any] | None:
        return _validate_title_cfg_size(v)


class ProjectImportDraft(BaseModel):
    title: str = Field(default="Импортированный отчет", min_length=1, max_length=255)
    work_type: str = Field(default="КУРСОВАЯ РАБОТА", max_length=120)
    markdown_content: str = Field(max_length=2_000_000)
    title_page_config: dict[str, Any]

    @field_validator("title_page_config")
    @classmethod
    def check_cfg_size(cls, v: dict[str, Any]) -> dict[str, Any]:
        return _validate_title_cfg_size(v) or {}


class ProjectUpdate(BaseModel):
    title: str | None = Field(default=None, min_length=1, max_length=255)
    work_type: str | None = Field(default=None, max_length=120)
    markdown_content: str | None = Field(default=None, max_length=2_000_000)
    title_page_config: dict[str, Any] | None = None
    use_uploaded_title: bool | None = None
    expected_updated_at: datetime | None = None

    @field_validator("title_page_config")
    @classmethod
    def check_cfg_size(cls, v: dict[str, Any] | None) -> dict[str, Any] | None:
        return _validate_title_cfg_size(v)


class ProjectSummaryOut(BaseModel):
    id: uuid.UUID
    title: str
    work_type: str
    use_uploaded_title: bool
    created_at: datetime
    updated_at: datetime
    assets_count: int = 0
    files_count: int = 0


class ProjectDetailOut(BaseModel):
    id: uuid.UUID
    owner_id: uuid.UUID
    title: str
    work_type: str
    markdown_content: str
    title_page_config: dict[str, Any]
    use_uploaded_title: bool
    created_at: datetime
    updated_at: datetime
    assets: list[ProjectAssetOut] = []


class LintRequest(BaseModel):
    markdown: str = Field(max_length=2_000_000)


class LintIssueOut(BaseModel):
    id: str
    line: int | None = None
    severity: Literal["error", "warning", "info"]
    category: str
    title: str
    message: str
    ruleCode: str


class LintResponse(BaseModel):
    issues: list[LintIssueOut]
    error_count: int
    warning_count: int
    info_count: int


class AutofixResponse(BaseModel):
    new_markdown: str
    changes_count: int


class ExportRequest(BaseModel):
    format: Literal["docx", "pdf", "zip", "md_base64"] = "docx"


class GeneratedFileOut(BaseModel):
    id: uuid.UUID
    project_id: uuid.UUID | None
    project_title_snapshot: str
    file_name: str
    file_format: str
    mime_type: str
    size_bytes: int
    has_pdf_preview: bool
    lint_errors_count: int
    created_at: datetime


class ZipPreviewEntry(BaseModel):
    name: str
    size_bytes: int


class FileTextPreviewOut(BaseModel):
    file_id: uuid.UUID
    file_name: str
    file_format: str
    content: str | None = None
    zip_entries: list[ZipPreviewEntry] | None = None


class BibSourceCreate(BaseModel):
    cite_key: str = Field(min_length=1, max_length=100)
    source_type: Literal["book", "article", "web", "gost", "legislation"]
    authors: str | None = Field(default=None, max_length=500)
    title: str = Field(min_length=1, max_length=500)
    year: str | None = Field(default=None, max_length=16)
    city: str | None = Field(default=None, max_length=120)
    publisher: str | None = Field(default=None, max_length=255)
    pages: str | None = Field(default=None, max_length=64)
    url: str | None = Field(default=None, max_length=512)
    access_date: str | None = Field(default=None, max_length=32)
    journal: str | None = Field(default=None, max_length=255)
    volume: str | None = Field(default=None, max_length=64)
    issue: str | None = Field(default=None, max_length=64)
    gost_number: str | None = Field(default=None, max_length=120)


class BibSourceOut(BaseModel):
    id: uuid.UUID
    cite_key: str
    source_type: str
    authors: str | None
    title: str
    year: str | None
    city: str | None
    publisher: str | None
    pages: str | None
    url: str | None
    access_date: str | None
    journal: str | None
    volume: str | None
    issue: str | None
    gost_number: str | None
    formatted_text: str
    created_at: datetime


class AdminStatsOut(BaseModel):
    users_count: int
    projects_count: int
    generated_files_count: int
    assets_count: int
    total_storage_bytes: int
