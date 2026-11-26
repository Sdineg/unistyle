"""Shared helpers for inline ``data:image/...`` URIs used in Markdown.

Supports both base64 payloads (``;base64,``) and URL/UTF-8 encoded payloads
(``;utf8,`` / ``;charset=utf-8,``), which are emitted by the browser for SVG.
"""

from __future__ import annotations

import base64
import re
from collections.abc import Iterator
from urllib.parse import unquote

# Matches ``![alt](data:image/...)`` only when the image occupies the rest of a
# single line (browser data URIs are single-line). ``[^\n]+`` is greedy so the
# final ``)`` on the line is treated as Markdown's closing parenthesis, while
# parentheses inside an SVG payload (e.g. ``rgba(...)``) stay in the data URI.
MARKDOWN_DATA_IMAGE_RE = re.compile(
    r"!\[([^\]\n]*)\]\((data:image/[^\n]+)\)(?=[ \t]*\r?$)",
    re.IGNORECASE | re.MULTILINE,
)

# Safe fallback for base64 images embedded in a line of prose. The base64
# alphabet cannot contain ``)``, so the first ``)`` reliably ends the URI.
MARKDOWN_DATA_IMAGE_BASE64_RE = re.compile(
    r"!\[([^\]\n]*)\]\((data:image/(?:png|jpeg|jpg|webp|svg\+xml);base64,"
    r"[A-Za-z0-9+/=\s]+)\)",
    re.IGNORECASE,
)


def iter_markdown_data_images(markdown: str) -> Iterator[re.Match[str]]:
    """Yield non-overlapping Markdown data-image matches.

    Both the line-aware (SVG/utf8) and inline-base64 variants are considered.
    Shorter matches win on the same start position, which keeps a base64 image
    intact when prose after it also contains ``)`` and prevents a line-level
    match from swallowing several inline images.
    """
    matches = [
        *MARKDOWN_DATA_IMAGE_RE.finditer(markdown),
        *MARKDOWN_DATA_IMAGE_BASE64_RE.finditer(markdown),
    ]
    matches.sort(key=lambda match: (match.start(), match.end()))

    last_end = -1
    for match in matches:
        if match.start() < last_end:
            continue
        yield match
        last_end = match.end()

_DATA_URI_RE = re.compile(
    r"^data:image/(?P<subtype>[a-zA-Z0-9.+-]+)(?P<params>(?:;[^,]*)?),(?P<data>.*)$",
    re.IGNORECASE | re.DOTALL,
)

_SAFE_RASTER_EXT = {"png": "png", "jpeg": "jpg", "jpg": "jpg", "webp": "webp"}


def parse_data_uri(src: str) -> tuple[str, bytes] | None:
    """Return ``(subtype, decoded_bytes)`` for an image data URI or ``None``."""
    match = _DATA_URI_RE.match(src.strip())
    if not match:
        return None

    subtype = match.group("subtype").lower()
    params = (match.group("params") or "").lower()
    data = match.group("data")

    if "base64" in params:
        try:
            return subtype, base64.b64decode(data, validate=False)
        except Exception:
            return None

    try:
        return subtype, unquote(data).encode("utf-8")
    except Exception:
        return None


def image_ext_for_subtype(subtype: str) -> tuple[str, str] | None:
    """Map an image MIME subtype to ``(extension, mime_type)`` for safe raster/SVG types."""
    subtype = subtype.lower()
    if subtype in ("svg+xml", "svg"):
        return "svg", "image/svg+xml"
    ext = _SAFE_RASTER_EXT.get(subtype)
    if ext is None:
        return None
    return ext, "image/jpeg" if ext == "jpg" else f"image/{ext}"


def rasterize_svg_to_png(svg_bytes: bytes) -> bytes | None:
    """Rasterize SVG bytes to PNG when optional ``cairosvg`` is available.

    Returns ``None`` (never raises) so DOCX export can fall back to a caption
    placeholder instead of failing the whole document.
    """
    try:
        import cairosvg  # type: ignore[import-not-found]
    except Exception:
        return None

    try:
        # Bound the output width for print quality while keeping the aspect ratio.
        return cairosvg.svg2png(bytestring=svg_bytes, output_width=1600, unsafe=False)
    except Exception:
        return None
