"""Regression tests for fenced-block collection and inline data-URI extraction.

These cover the review findings: appendix content may contain Markdown headings,
an unclosed table/bib must not swallow a following heading or block, and SVG
data URIs may contain ``)`` characters (e.g. ``rgba(...)``).
"""

from __future__ import annotations

import unittest

from app.services.data_uri import (
    MARKDOWN_DATA_IMAGE_RE,
    iter_markdown_data_images,
    parse_data_uri,
)
from app.services.sto_parser import format_table_caption, parse_markdown_to_sto


class FencedBlockCollectionTests(unittest.TestCase):
    def test_closed_appendix_keeps_markdown_headings_in_content(self) -> None:
        markdown = (
            ':::appendix [type="справочное", title="Тест"]\n'
            "# Подзаголовок\n"
            "Текст приложения.\n"
            ":::\n"
        )
        doc = parse_markdown_to_sto(markdown)

        appendix = next(block for block in doc.blocks if block["type"] == "appendix")
        self.assertIn("# Подзаголовок", appendix["content"])
        self.assertIn("Текст приложения.", appendix["content"])
        # The line must stay inside the appendix, not become a document heading.
        self.assertFalse(any(block["type"] == "heading" for block in doc.blocks))

    def test_unclosed_table_stops_before_heading(self) -> None:
        markdown = ":::table\nA, B\n1, 2\n\n# 1 Раздел\n\nТекст."
        doc = parse_markdown_to_sto(markdown)

        headings = [block for block in doc.blocks if block["type"] == "heading"]
        self.assertEqual(len(headings), 1)
        self.assertEqual(headings[0]["number"], "1")
        self.assertEqual(headings[0]["text"], "Раздел")
        self.assertEqual(doc.tables_count, 1)

    def test_unclosed_table_stops_before_new_bib_opener(self) -> None:
        markdown = (
            ":::table\nA, B\n1, 2\n\n"
            ":::bib\n- key: x\n  type: book\n  title: T\n:::\n"
        )
        doc = parse_markdown_to_sto(markdown)

        self.assertEqual([block["type"] for block in doc.blocks], ["table", "bibliography"])
        table = doc.blocks[0]
        self.assertEqual(table["headers"], ["A", "B"])
        self.assertEqual(table["rows"], [["1", "2"]])
        self.assertEqual(doc.sources_count, 1)
        self.assertEqual(doc.citation_map.get("x"), 1)

    def test_table_title_explicit_and_semicolon_delimiter(self) -> None:
        markdown = ":::table\nA; B\n1; \n:::"
        table = parse_markdown_to_sto(markdown).blocks[0]

        self.assertFalse(table["title_explicit"])
        self.assertEqual(table["headers"], ["A", "B"])
        self.assertEqual(table["rows"], [["1", "-"]])

    def test_closed_table_can_start_a_cell_with_hash(self) -> None:
        markdown = ":::table\n#, Name\n1, A\n:::"
        table = parse_markdown_to_sto(markdown).blocks[0]

        self.assertEqual(table["headers"], ["#", "Name"])
        self.assertEqual(table["rows"], [["1", "A"]])
        self.assertFalse(table["title_explicit"])

    def test_comment_title_hash_and_slash_forms(self) -> None:
        for header in ("# Название таблицы", "// Название таблицы"):
            with self.subTest(header=header):
                markdown = f":::table\n{header}\nA, B\n1, 2\n:::"
                table = parse_markdown_to_sto(markdown).blocks[0]

                self.assertTrue(table["title_explicit"])
                self.assertEqual(table["title"], "Название таблицы")
                self.assertEqual(table["headers"], ["A", "B"])
                self.assertEqual(table["rows"], [["1", "2"]])

    def test_caption_does_not_duplicate_generated_title(self) -> None:
        self.assertEqual(format_table_caption(1, "Таблица 1", False), "Таблица 1")
        self.assertEqual(format_table_caption(1, "Название", True), "Таблица 1 – Название")
        self.assertEqual(format_table_caption(2, "Таблица 2", False), "Таблица 2")


class MarkdownDataUriTests(unittest.TestCase):
    def test_svg_utf8_data_uri_with_parentheses_is_captured_fully(self) -> None:
        svg = '<svg xmlns="http://www.w3.org/2000/svg"><rect fill="rgba(0,0,0,0.5)"/></svg>'
        uri = f"data:image/svg+xml;utf8,{svg}"
        markdown = f"![Схема]({uri})"

        matches = list(MARKDOWN_DATA_IMAGE_RE.finditer(markdown))
        self.assertEqual(len(matches), 1)
        self.assertEqual(matches[0].group(1), "Схема")
        self.assertEqual(matches[0].group(2), uri)

        subtype, payload = parse_data_uri(matches[0].group(2))
        self.assertEqual(subtype, "svg+xml")
        self.assertIn(b"rgba(0,0,0,0.5)", payload)

    def test_multiple_images_on_different_lines_are_not_broken(self) -> None:
        first = '![A](data:image/svg+xml;utf8,<svg><text>(1)</text></svg>)'
        second = '![B](data:image/svg+xml;utf8,<svg><text>(2)</text></svg>)'
        markdown = f"Вводный текст.\n{first}\n{second}\n"

        matches = list(MARKDOWN_DATA_IMAGE_RE.finditer(markdown))
        self.assertEqual([match.group(1) for match in matches], ["A", "B"])
        self.assertIn("(1)", matches[0].group(2))
        self.assertIn("(2)", matches[1].group(2))

    def test_svg_with_parentheses_and_trailing_prose_is_left_inline(self) -> None:
        markdown = '![A](data:image/svg+xml;utf8,<svg><text>(1)</text></svg>) и текст'

        self.assertEqual(list(iter_markdown_data_images(markdown)), [])

    def test_inline_base64_image_with_surrounding_text_is_extracted(self) -> None:
        uri = "data:image/png;base64,AAAA"
        markdown = f"До картинки ![A]({uri}) после картинки."

        matches = list(iter_markdown_data_images(markdown))
        self.assertEqual(len(matches), 1)
        self.assertEqual(matches[0].group(1), "A")
        self.assertEqual(matches[0].group(2), uri)
        self.assertIsNotNone(parse_data_uri(matches[0].group(2)))

    def test_inline_base64_with_parentheses_in_prose_keeps_short_match(self) -> None:
        uri = "data:image/png;base64,AAAA"
        markdown = f"До ![A]({uri}) после (пояснение)."

        matches = list(iter_markdown_data_images(markdown))
        self.assertEqual(len(matches), 1)
        self.assertEqual(matches[0].group(2), uri)


if __name__ == "__main__":
    unittest.main()
