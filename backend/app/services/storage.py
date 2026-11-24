"""Safe disk storage helper inside the backend Docker volume."""

import os
import re
import uuid
from pathlib import Path

from fastapi import HTTPException, status

from app.config import get_settings

settings = get_settings()

_SAFE_NAME_RE = re.compile(r"[^a-zA-Z0-9а-яА-ЯёЁ._-]+")


def ensure_storage_root() -> Path:
    root = settings.storage_path
    root.mkdir(parents=True, exist_ok=True)
    return root


def sanitize_filename(name: str, fallback: str = "file") -> str:
    cleaned = _SAFE_NAME_RE.sub("_", name.strip()).strip("._")
    return cleaned[:120] if cleaned else fallback


def resolve_safe_storage_path(relative_path: str) -> Path:
    """Resolve a relative storage key and prevent path traversal outside STORAGE_DIR."""
    root = ensure_storage_root()
    candidate = (root / relative_path).resolve()
    if not candidate.is_relative_to(root):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Некорректный путь к файлу в хранилище",
        )
    return candidate


def save_bytes(relative_path: str, content: bytes) -> str:
    """Write bytes to relative_path inside STORAGE_DIR and return normalized relative path."""
    target = resolve_safe_storage_path(relative_path)
    target.parent.mkdir(parents=True, exist_ok=True)
    target.write_bytes(content)
    return relative_path.replace("\\", "/")


def build_asset_rel_path(
    user_id: uuid.UUID, project_id: uuid.UUID, asset_id: uuid.UUID, ext: str
) -> str:
    clean_ext = ext.lstrip(".").lower() or "bin"
    return f"users/{user_id}/projects/{project_id}/assets/{asset_id}.{clean_ext}"


def build_export_rel_path(
    user_id: uuid.UUID, file_id: uuid.UUID, ext: str
) -> str:
    clean_ext = ext.lstrip(".").lower() or "bin"
    return f"users/{user_id}/exports/{file_id}.{clean_ext}"


def delete_file_safe(relative_path: str | None) -> None:
    """Remove a stored file if it exists without failing on already missing paths."""
    if not relative_path:
        return
    try:
        target = resolve_safe_storage_path(relative_path)
        if target.exists() and target.is_file():
            os.remove(target)
    except Exception:
        pass
