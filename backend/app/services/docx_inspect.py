"""Structural DOCX page estimation used as a LibreOffice fallback.

The estimator is intentionally conservative and dependency-light: it only
needs ``python-docx`` (already required for export) and never executes
LibreOffice. It is used when the exact DOCX->PDF page count cannot be obtained
(for example during local development without LibreOffice installed).
"""

from __future__ import annotations

import io
import zipfile

MAX_DOCX_UNCOMPRESSED_BYTES = 50 * 1024 * 1024
MAX_DOCX_MEMBER_BYTES = 25 * 1024 * 1024
MAX_DOCX_ENTRIES = 2_000


def validate_docx_archive(
    content: bytes,
    *,
    max_uncompressed_bytes: int = MAX_DOCX_UNCOMPRESSED_BYTES,
    max_member_bytes: int = MAX_DOCX_MEMBER_BYTES,
    max_entries: int = MAX_DOCX_ENTRIES,
) -> None:
    """Validate ZIP archive structure and uncompressed size limits before parsing XML.

    Guards ``python-docx``, ``mammoth`` and LibreOffice against malformed archives
    or compressed XML bombs packed inside the 15 MB upload allowance.
    """

    try:
        with zipfile.ZipFile(io.BytesIO(content)) as archive:
            infos = archive.infolist()
            if len(infos) > max_entries:
                raise ValueError("DOCX archive contains too many entries")

            has_document_xml = False
            total_uncompressed = 0
            for info in infos:
                if info.file_size < 0 or info.file_size > max_member_bytes:
                    raise ValueError("DOCX archive member exceeds size limit")
                total_uncompressed += info.file_size
                if total_uncompressed > max_uncompressed_bytes:
                    raise ValueError("DOCX uncompressed content exceeds size limit")
                if info.filename == "word/document.xml":
                    has_document_xml = True

            if not has_document_xml:
                raise ValueError("Missing word/document.xml in DOCX archive")

            with archive.open("word/document.xml") as doc_stream:
                if len(doc_stream.read(max_member_bytes + 1)) > max_member_bytes:
                    raise ValueError("DOCX word/document.xml stream exceeds size limit")
    except zipfile.BadZipFile as exc:
        raise ValueError("Invalid DOCX ZIP archive") from exc


def estimate_docx_pages(content: bytes) -> int:
    """Estimate the number of pages in a DOCX document.

    Counts explicit page breaks (``w:br w:type="page"``), page breaks recorded
    by a previous renderer (``w:lastRenderedPageBreak``) and section breaks.
    The result can overestimate, which is safe for the "single page" title
    check but must not be treated as exact pagination.

    Raises ``ValueError`` if archive safety checks fail or whatever ``python-docx``
    raises for an unreadable document.
    """

    validate_docx_archive(content)
    from docx import Document
    from docx.oxml.ns import qn

    document = Document(io.BytesIO(content))
    body = document.element.body

    explicit_page_breaks = sum(
        1
        for node in body.iter(qn("w:br"))
        if node.get(qn("w:type")) == "page"
    )
    rendered_page_breaks = sum(1 for _ in body.iter(qn("w:lastRenderedPageBreak")))
    section_breaks = max(0, len(document.sections) - 1)

    return max(1, 1 + explicit_page_breaks + rendered_page_breaks + section_breaks)
