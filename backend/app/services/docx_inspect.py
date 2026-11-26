"""Structural DOCX page estimation used as a LibreOffice fallback.

The estimator is intentionally conservative and dependency-light: it only
needs ``python-docx`` (already required for export) and never executes
LibreOffice. It is used when the exact DOCX->PDF page count cannot be obtained
(for example during local development without LibreOffice installed).
"""

from __future__ import annotations

import io

from docx import Document
from docx.oxml.ns import qn


def estimate_docx_pages(content: bytes) -> int:
    """Estimate the number of pages in a DOCX document.

    Counts explicit page breaks (``w:br w:type="page"``), page breaks recorded
    by a previous renderer (``w:lastRenderedPageBreak``) and section breaks.
    The result can overestimate, which is safe for the "single page" title
    check but must not be treated as exact pagination.

    Raises whatever ``python-docx`` raises for an unreadable document.
    """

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
