"""Unit tests for the structural DOCX page estimator.

``python-docx`` is not installed by the CI stdlib test job, so the test class
is skipped there instead of failing the import.
"""

from __future__ import annotations

import io
import unittest

try:
    from docx import Document
    from docx.enum.text import WD_BREAK
    from docx.oxml import OxmlElement

    from app.services.docx_inspect import estimate_docx_pages
except ImportError:  # pragma: no cover - only when python-docx is missing
    Document = None  # type: ignore[assignment,misc]
    estimate_docx_pages = None  # type: ignore[assignment]


def _build_docx(*, explicit_breaks: int = 0, sections: int = 1, rendered_breaks: int = 0) -> bytes:
    document = Document()
    document.add_paragraph("Титульный лист")
    for _ in range(explicit_breaks):
        document.add_paragraph().add_run().add_break(WD_BREAK.PAGE)
    for _ in range(rendered_breaks):
        run = document.add_paragraph().add_run()
        run._r.append(OxmlElement("w:lastRenderedPageBreak"))
    for _ in range(sections - 1):
        document.add_section()

    buffer = io.BytesIO()
    document.save(buffer)
    return buffer.getvalue()


@unittest.skipIf(estimate_docx_pages is None, "python-docx is not installed")
class EstimateDocxPagesTests(unittest.TestCase):
    def test_single_page_document(self) -> None:
        self.assertEqual(estimate_docx_pages(_build_docx()), 1)

    def test_explicit_page_break_adds_a_page(self) -> None:
        self.assertEqual(estimate_docx_pages(_build_docx(explicit_breaks=1)), 2)

    def test_last_rendered_page_break_adds_a_page(self) -> None:
        self.assertEqual(estimate_docx_pages(_build_docx(rendered_breaks=1)), 2)

    def test_section_break_adds_a_page(self) -> None:
        self.assertEqual(estimate_docx_pages(_build_docx(sections=2)), 2)

    def test_multiple_breaks_are_summed(self) -> None:
        content = _build_docx(explicit_breaks=1, sections=2, rendered_breaks=1)
        self.assertEqual(estimate_docx_pages(content), 4)

    def test_invalid_document_raises(self) -> None:
        with self.assertRaises(Exception):
            estimate_docx_pages(b"not a docx file")


if __name__ == "__main__":
    unittest.main()
