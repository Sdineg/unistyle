"""Unit tests for the structural DOCX page estimator.

``python-docx`` is not installed by the CI stdlib test job, so the test class
is skipped there instead of failing the import.
"""

from __future__ import annotations

import io
import unittest
import zipfile

from app.services.docx_inspect import validate_docx_archive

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


def _build_zip_docx(entries: dict[str, bytes]) -> bytes:
    buf = io.BytesIO()
    with zipfile.ZipFile(buf, "w", compression=zipfile.ZIP_DEFLATED) as zf:
        for name, data in entries.items():
            zf.writestr(name, data)
    return buf.getvalue()


class ValidateDocxArchiveTests(unittest.TestCase):
    def test_valid_minimal_docx_archive_passes(self) -> None:
        content = _build_zip_docx({"word/document.xml": b"<w:document/>"})
        validate_docx_archive(content)

    def test_rejects_missing_document_xml(self) -> None:
        content = _build_zip_docx({"[Content_Types].xml": b"<Types/>"})
        with self.assertRaises(ValueError):
            validate_docx_archive(content)

    def test_rejects_bad_zip(self) -> None:
        with self.assertRaises(ValueError):
            validate_docx_archive(b"not-a-zip")

    def test_rejects_excessive_uncompressed_size(self) -> None:
        large_xml = b"<w:document>" + (b" " * (1024 * 64)) + b"</w:document>"
        content = _build_zip_docx({"word/document.xml": large_xml})
        with self.assertRaises(ValueError):
            validate_docx_archive(content, max_uncompressed_bytes=4096)

    def test_rejects_excessive_entry_count(self) -> None:
        entries = {"word/document.xml": b"<w:document/>"}
        for idx in range(15):
            entries[f"word/extra_{idx}.xml"] = b"<x/>"
        content = _build_zip_docx(entries)
        with self.assertRaises(ValueError):
            validate_docx_archive(content, max_entries=10)


if __name__ == "__main__":
    unittest.main()
