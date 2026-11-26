"""Raster image format detection.

The declared ``Content-Type`` and file extension are untrusted: the actual
bytes decide the stored extension and MIME type. Keeping this helper free of
FastAPI imports lets it be unit tested directly.
"""

from __future__ import annotations

import io
from pathlib import PurePosixPath

# detected Pillow format -> (stored extension, canonical MIME type)
RASTER_FORMATS: dict[str, tuple[str, str]] = {
    "PNG": ("png", "image/png"),
    "JPEG": ("jpg", "image/jpeg"),
    "WEBP": ("webp", "image/webp"),
}


class UnsupportedImageFormat(ValueError):
    """Raised when the uploaded bytes are not a supported raster image."""


def detect_raster_mime(content: bytes) -> tuple[str, str]:
    """Return ``(extension, mime_type)`` derived from the image content.

    Raises :class:`UnsupportedImageFormat` for unknown formats and re-raises
    Pillow errors for corrupted files so callers can distinguish them.
    """

    # Imported lazily so filename/MIME mapping helpers stay importable without
    # Pillow (the CI stdlib job does not install backend requirements).
    from PIL import Image, UnidentifiedImageError

    try:
        with Image.open(io.BytesIO(content)) as image:
            image.verify()
            detected_format = (image.format or "").upper()
    except UnidentifiedImageError as exc:
        raise UnsupportedImageFormat("unrecognised image format") from exc

    try:
        return RASTER_FORMATS[detected_format]
    except KeyError as exc:
        raise UnsupportedImageFormat(f"unsupported image format: {detected_format}") from exc


def normalize_image_filename(filename: str | None, extension: str) -> str:
    """Replace the filename suffix with the detected extension.

    The result still goes through ``sanitize_filename`` before storage, which
    strips path separators and unsafe characters.
    """

    candidate = (filename or "").replace("\\", "/").strip()
    name = PurePosixPath(candidate).name if candidate else ""
    stem = name.rsplit(".", 1)[0] if "." in name.lstrip(".") else name
    stem = stem.strip().strip(".") or "image"
    return f"{stem}.{extension.lstrip('.').lower()}"
