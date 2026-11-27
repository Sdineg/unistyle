"""Unit tests for the pure-stdlib STO Markdown parser.

Run (PowerShell):
    $env:PYTHONPATH='backend'; python -m unittest discover -s backend/tests -v
"""

from __future__ import annotations

import unittest

from app.defaults import DEFAULT_STO_MARKDOWN
from app.services.sto_parser import parse_markdown_to_sto


class DefaultDocumentParserTests(unittest.TestCase):
    """Structural contract of the bundled demo document."""

    @classmethod
    def setUpClass(cls) -> None:
        cls.doc = parse_markdown_to_sto(DEFAULT_STO_MARKDOWN)

    def test_counter_values(self) -> None:
        self.assertEqual(self.doc.tables_count, 1)
        self.assertEqual(self.doc.figures_count, 1)
        self.assertEqual(self.doc.formulas_count, 1)
        self.assertEqual(self.doc.appendices_count, 1)
        self.assertEqual(self.doc.sources_count, 8)

    def test_citation_map_is_citation_order(self) -> None:
        self.assertEqual(self.doc.citation_map.get("stosgau2018"), 1)
        self.assertEqual(
            [source.cite_key for source in self.doc.bibliography_sources],
            [
                "stosgau2018",
                "gost70100",
                "milchin2003",
                "krylova2010",
                "khazova2026",
                "gaidel2018",
                "wang2024",
                "alzaiti2023",
            ],
        )

    def test_structural_headings_are_detected(self) -> None:
        structural = {h["text"] for h in self.doc.headings if h["is_structural"]}
        self.assertIn("РЕФЕРАТ", structural)
        self.assertIn("ВВЕДЕНИЕ", structural)
        self.assertIn("ЗАКЛЮЧЕНИЕ", structural)

    def test_heading_levels_and_blocks(self) -> None:
        heading_types = [b for b in self.doc.blocks if b["type"] == "heading"]
        self.assertTrue(heading_types)
        levels = {h["level"] for h in self.doc.headings}
        self.assertIn(1, levels)
        self.assertIn(2, levels)
        # Structural headings must not receive automatic numbering.
        referat = next(h for h in self.doc.headings if h["text"] == "РЕФЕРАТ")
        self.assertIsNone(referat["number"])

    def test_demo_figure_is_embedded_png(self) -> None:
        figures = [b for b in self.doc.blocks if b["type"] == "figure"]
        self.assertEqual(len(figures), 1)
        self.assertTrue(figures[0]["src"].startswith("data:image/png;base64,"))

    def test_single_bibliography_block(self) -> None:
        bibliography = [b for b in self.doc.blocks if b["type"] == "bibliography"]
        self.assertEqual(len(bibliography), 1)
        self.assertEqual(len(bibliography[0]["sources"]), 8)

    def test_bibliography_entries_have_formatted_text(self) -> None:
        # Demo entries are structured (not formattedText) and must be rendered by the formatter.
        first = self.doc.bibliography_sources[0]
        self.assertEqual(first.type, "gost")
        self.assertIn("СТО СГАУ 02068410-004-2018", first.gost_number)


class DuplicateBibliographyTests(unittest.TestCase):
    """Only one bibliography block must survive, even if :::bib appears twice."""

    def test_duplicate_bib_blocks_are_deduplicated(self) -> None:
        markdown = (
            "# ВВЕДЕНИЕ\n\n"
            "Текст [@b] и [@a].\n\n"
            ":::bib\n- key: a\n  type: book\n  title: A\n:::\n\n"
            ":::bib\n- key: b\n  type: book\n  title: B\n:::\n"
        )
        doc = parse_markdown_to_sto(markdown)
        bibliography = [b for b in doc.blocks if b["type"] == "bibliography"]
        self.assertEqual(len(bibliography), 1)
        self.assertEqual(doc.sources_count, 2)
        # Order follows first citation: b, then a.
        self.assertEqual(
            [source.cite_key for source in bibliography[0]["sources"]],
            ["b", "a"],
        )
        self.assertEqual(doc.citation_map["b"], 1)
        self.assertEqual(doc.citation_map["a"], 2)


class FenceParsingTests(unittest.TestCase):
    """Fenced blocks must only close on an exact ':::' marker."""

    def test_unclosed_table_before_heading_without_later_fence_stops_at_heading(self) -> None:
        markdown = ":::table\nA, B\n1, 2\n\n# Следующий раздел\n\nТекст."
        doc = parse_markdown_to_sto(markdown)
        texts = [b["text"] for b in doc.blocks if b["type"] == "heading"]
        self.assertIn("Следующий раздел", texts)
        self.assertEqual(doc.tables_count, 1)

    def test_unclosed_table_does_not_swallow_following_heading_and_bib(self) -> None:
        markdown = (
            ":::table\nA, B\n1, 2\n\n"
            "# Следующий раздел\n\n"
            "Текст.\n\n"
            ":::bib\n- key: x\n  type: book\n  title: T\n:::\n"
        )
        doc = parse_markdown_to_sto(markdown)
        texts = [b["text"] for b in doc.blocks if b["type"] == "heading"]
        self.assertIn("Следующий раздел", texts)
        self.assertEqual(doc.tables_count, 1)
        self.assertEqual(doc.sources_count, 1)
        self.assertEqual(doc.citation_map.get("x"), 1)

    def test_exact_closing_marker_is_not_confused_with_another_block(self) -> None:
        markdown = (
            ":::table [title=\"Т\"]\n"
            "A, B\n"
            "1, 2\n"
            ":::\n\n"
            "# РАЗДЕЛ\n"
        )
        doc = parse_markdown_to_sto(markdown)
        self.assertEqual(doc.tables_count, 1)
        self.assertEqual(len(doc.blocks), 2)
        self.assertEqual(doc.blocks[1]["type"], "heading")

    def test_closed_appendix_keeps_markdown_headings(self) -> None:
        markdown = (
            ":::appendix [type=\"обязательное\", title=\"П\"]\n"
            "# Внутренний заголовок\n"
            "Текст приложения.\n"
            ":::\n"
        )
        doc = parse_markdown_to_sto(markdown)
        appendix = next(b for b in doc.blocks if b["type"] == "appendix")
        self.assertIn("# Внутренний заголовок", appendix["content"])
        self.assertEqual(doc.appendices_count, 1)


class CsvTableTests(unittest.TestCase):
    """CSV inside :::table must respect quoting and (optionally) ';' delimiters."""

    def test_quoted_comma_cell(self) -> None:
        markdown = (
            ":::table [title=\"Т\"]\n"
            "A, B, C\n"
            "1, \"x, y\", 3\n"
            ":::"
        )
        table = parse_markdown_to_sto(markdown).blocks[0]
        self.assertEqual(table["headers"], ["A", "B", "C"])
        self.assertEqual(table["rows"], [["1", "x, y", "3"]])

    def test_semicolon_delimiter(self) -> None:
        markdown = (
            ":::table [title=\"Т\"]\n"
            "A; B; C\n"
            "1; \"x, y\"; 3\n"
            ":::"
        )
        table = parse_markdown_to_sto(markdown).blocks[0]
        self.assertEqual(table["headers"], ["A", "B", "C"])
        self.assertEqual(table["rows"], [["1", "x, y", "3"]])

    def test_empty_cells_are_normalized_to_dash(self) -> None:
        markdown = ":::table [title=\"Т\"]\nA, B\n1, \n:::"
        table = parse_markdown_to_sto(markdown).blocks[0]
        self.assertEqual(table["rows"], [["1", "-"]])


class DuplicateStructuralHeadingTests(unittest.TestCase):
    """Optional marker used to avoid rendering a repeated structural heading twice."""

    def test_structural_heading_before_bibliography_is_marked(self) -> None:
        markdown = (
            "# ВВЕДЕНИЕ\n\nТекст.\n\n"
            "# СПИСОК ИСПОЛЬЗОВАННЫХ ИСТОЧНИКОВ\n\n"
            ":::bib\n- key: x\n  type: book\n  title: T\n:::\n"
        )
        doc = parse_markdown_to_sto(markdown)
        bibliography = next(b for b in doc.blocks if b["type"] == "bibliography")
        self.assertIn("heading_already_rendered", bibliography)
        self.assertTrue(bibliography["heading_already_rendered"])

    def test_tsv_delimiter_with_commas_inside_cells(self) -> None:
        markdown = (
            ":::table [title=\"TSV\"]\n"
            "Показатель\tЗначение\tАвтор\n"
            "Коэффициент\t1,25\tИванов, И. И.\n"
            ":::"
        )
        table = parse_markdown_to_sto(markdown).blocks[0]
        self.assertEqual(table["headers"], ["Показатель", "Значение", "Автор"])
        self.assertEqual(table["rows"], [["Коэффициент", "1,25", "Иванов, И. И."]])

    def test_person_name_vkr_title_model_and_formula_explanation(self) -> None:
        from app.services.sto_parser import build_title_render_model, format_person_name

        self.assertEqual(format_person_name("Иванов Иван Иванович"), "И. И. Иванов")
        self.assertEqual(format_person_name("И.И.Иванов"), "И. И. Иванов")
        self.assertEqual(format_person_name("Силантьев Андрей Вячеславович", "surname-first"), "Силантьев А. В.")

        model = build_title_render_model(
            {
                "workType": "ВЫПУСКНАЯ КВАЛИФИКАЦИОННАЯ РАБОТА",
                "topic": "«Разработка системы»",
                "faculty": "",
                "direction": "09.03.01 Информатика",
                "educationLevel": "Бакалавриат",
                "studentName": "Иванов Иван Иванович",
                "supervisorName": "Силантьев Андрей Вячеславович",
            }
        )
        self.assertEqual(model["topic_text"], "Разработка системы")
        self.assertFalse(model["faculty"])
        self.assertEqual(model["subtitle_lines"][0], "по программе бакалавриата 09.03.01 Информатика")
        self.assertIn("Обучающийся", model["sig_rows"][0][0])
        self.assertEqual(model["sig_rows"][0][1], "И. И. Иванов")
        self.assertIn("Научный руководитель ВКР", model["sig_rows"][1][0])
        self.assertEqual(model["sig_rows"][1][1], "А. В. Силантьев")

        doc = parse_markdown_to_sto("$$E = m c^2$$\n\nГде: $E$ - энергия.\n")
        para = next(b for b in doc.blocks if b["type"] == "paragraph")
        self.assertTrue(para.get("is_formula_explanation"))
        self.assertEqual(para["text"], "где $E$ \u2013 энергия.")


if __name__ == "__main__":
    unittest.main()
