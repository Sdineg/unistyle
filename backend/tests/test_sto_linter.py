"""Unit tests for the STO structure linter (stdlib only)."""

from __future__ import annotations

import unittest

from app.services.sto_linter import autofix_markdown, lint_markdown


def _issues(markdown: str) -> list[dict]:
    return lint_markdown(markdown)


def _has(issues: list[dict], *, severity: str | None = None, rule: str | None = None) -> bool:
    for issue in issues:
        if severity and issue.get("severity") != severity:
            continue
        if rule and issue.get("ruleCode") != rule:
            continue
        return True
    return False


class HeadingsLintTests(unittest.TestCase):
    def test_trailing_dot_in_heading_is_error(self) -> None:
        issues = _issues("# Введение.\n")
        self.assertTrue(_has(issues, severity="error", rule="STO-4.1.5"))

    def test_lowercase_structural_heading_is_warning(self) -> None:
        issues = _issues("# Введение\n")
        self.assertTrue(_has(issues, severity="warning", rule="STO-4.1.2"))

    def test_uppercase_structural_heading_is_clean(self) -> None:
        issues = _issues("# ВВЕДЕНИЕ\n")
        self.assertFalse(_has(issues, severity="warning", rule="STO-4.1.2"))
        self.assertFalse(_has(issues, severity="error", rule="STO-4.1.5"))

    def test_heading_level_skip_is_warning(self) -> None:
        issues = _issues("# РАЗДЕЛ\n\n### Пункт\n")
        self.assertTrue(_has(issues, severity="warning", rule="STO-4.1.7"))


class ListsLintTests(unittest.TestCase):
    def test_forbidden_alpha_marker_is_error(self) -> None:
        issues = _issues("Перечень:\nо) пункт;\n")
        self.assertTrue(_has(issues, severity="error", rule="STO-4.1.10"))

    def test_allowed_alpha_marker_is_clean(self) -> None:
        issues = _issues("Перечень:\nб) пункт.\n")
        self.assertFalse(_has(issues, severity="error", rule="STO-4.1.10"))

    def test_missing_colon_before_list_is_warning(self) -> None:
        issues = _issues("Вводный текст\n- пункт;\n- второй.\n")
        self.assertTrue(_has(issues, severity="warning", rule="STO-4.1.10"))
        # The warning must point at the intro line (line 1).
        colon = next(i for i in issues if "двоеточие" in i["title"].lower())
        self.assertEqual(colon["line"], 1)


class TableLintTests(unittest.TestCase):
    def test_empty_csv_cell_is_info(self) -> None:
        markdown = ":::table [title=\"Т\"]\nA, B\n1, \n:::\n"
        issues = _issues(markdown)
        self.assertTrue(_has(issues, severity="info", rule="STO-6.2.7"))

    def test_trailing_dot_in_table_title_is_error(self) -> None:
        markdown = ":::table [title=\"Название.\"]\nA, B\n1, 2\n:::\n"
        issues = _issues(markdown)
        self.assertTrue(_has(issues, severity="error", rule="STO-6.2.4"))

    def test_table_without_title_is_warning(self) -> None:
        markdown = ":::table\nA, B\n1, 2\n:::\n"
        issues = _issues(markdown)
        self.assertTrue(_has(issues, severity="warning", rule="STO-6.2.4"))
        self.assertTrue(any("без названия" in i["title"].lower() for i in issues))

    def test_semicolon_table_empty_cell_is_info(self) -> None:
        markdown = ":::table [title=\"Т\"]\nA; B\n1; \n:::\n"
        issues = _issues(markdown)
        self.assertTrue(_has(issues, severity="info", rule="STO-6.2.7"))


class FigureLintTests(unittest.TestCase):
    def test_figure_without_caption_is_error(self) -> None:
        issues = _issues("![](data:image/png;base64,AAA)\n")
        self.assertTrue(_has(issues, severity="error", rule="STO-6.1.8"))

    def test_figure_caption_with_dot_is_error(self) -> None:
        issues = _issues("![Схема.](data:image/png;base64,AAA)\n")
        self.assertTrue(_has(issues, severity="error", rule="STO-6.1.8"))


class AutofixTests(unittest.TestCase):
    def test_heading_trailing_dot_is_removed(self) -> None:
        fixed, changes = autofix_markdown("# Введение.\n")
        self.assertEqual(fixed.strip(), "# ВВЕДЕНИЕ")
        self.assertGreater(changes, 0)

    def test_list_items_receive_semicolon_and_final_dot(self) -> None:
        fixed, _ = autofix_markdown("Перечень:\n- пункт\n- второй\n")
        self.assertIn("- пункт;", fixed)
        self.assertIn("- второй.", fixed)

    def test_acronyms_keep_their_case(self) -> None:
        fixed, _ = autofix_markdown("Перечень:\n- DOCX это формат;\n- СТО это стандарт.\n")
        self.assertIn("- DOCX это формат;", fixed)
        self.assertIn("- СТО это стандарт.", fixed)

    def test_proper_noun_with_dash_is_not_lowercased(self) -> None:
        fixed, _ = autofix_markdown("Перечень:\n- Москва — столица;\n- Самара — город.\n")
        self.assertIn("Москва – столица;", fixed)
        self.assertIn("Самара – город.", fixed)

    def test_forbidden_alpha_markers_are_not_replaced_automatically(self) -> None:
        fixed, _ = autofix_markdown("Перечень:\nо) пункт;\nз) второй.\n")
        self.assertIn("о) пункт;", fixed)
        self.assertIn("з) второй.", fixed)

    def test_table_title_trailing_dot_is_removed(self) -> None:
        fixed, _ = autofix_markdown(
            ":::table [title=\"Название.\"]\nA, B\n1, 2\n:::\n"
        )
        self.assertIn('title="Название"', fixed)

    def test_empty_cells_are_filled_with_dash(self) -> None:
        fixed, _ = autofix_markdown(":::table [title=\"Т\"]\nA, B\n1, \n:::\n")
        self.assertIn("1, -", fixed)

    def test_multiline_quoted_csv_cell_is_not_flagged_or_rewritten(self) -> None:
        markdown = (
            ":::table [title=\"Параметры\"]\n"
            "Ключ, Описание\n"
            'A, "Строка 1\n'
            ', продолжение"\n'
            "B, Готово\n"
            ":::\n"
        )
        issues = _issues(markdown)
        self.assertFalse(_has(issues, rule="STO-6.2.7"))
        fixed, changes = autofix_markdown(markdown)
        self.assertEqual(changes, 0)
        self.assertEqual(fixed, markdown)

    def test_semicolon_table_preserves_commas_in_cells_on_autofix(self) -> None:
        from app.services.sto_parser import parse_markdown_to_sto

        markdown = ':::table [title="Т"]\nНазвание; Примечание\n"a, b"; \n:::\n'
        fixed, changes = autofix_markdown(markdown)
        self.assertGreater(changes, 0)
        self.assertIn("a, b; -", fixed)
        parsed = parse_markdown_to_sto(fixed)
        tbl = next(b for b in parsed.blocks if b["type"] == "table")
        self.assertEqual(tbl["rows"], [["a, b", "-"]])

    def test_unterminated_bib_before_closed_table_does_not_swallow_heading(self) -> None:
        markdown = (
            ":::bib\n"
            "Источник без закрытия\n"
            "\n"
            "# Заголовок с точкой.\n"
            "\n"
            ":::table [title=\"Т\"]\n"
            "A, B\n"
            "1, 2\n"
            ":::\n"
        )
        issues = _issues(markdown)
        self.assertTrue(_has(issues, severity="error", rule="STO-4.1.5"))
        fixed, _ = autofix_markdown(markdown)
        self.assertIn("# Заголовок с точкой\n", fixed)

    def test_unterminated_table_before_heading_keeps_heading_checks(self) -> None:
        markdown = ":::table [title=\"Т\"]\nA, B\n# РАЗДЕЛ.\n"
        issues = _issues(markdown)
        self.assertTrue(_has(issues, severity="error", rule="STO-4.1.5"))
        fixed, _ = autofix_markdown(markdown)
        self.assertIn("# РАЗДЕЛ", fixed)

    def test_table_without_title_includes_line_and_comment_title_works(self) -> None:
        markdown = "\n\n:::table\nA, B\n1, 2\n:::\n"
        issues = _issues(markdown)
        no_title = next(i for i in issues if i["id"] == "err_tab_title_1")
        self.assertEqual(no_title["line"], 3)

        commented = ":::table\n# Подпись комментарием\nA, B\n1, 2\n:::\n"
        comment_issues = _issues(commented)
        self.assertFalse(_has(comment_issues, rule="STO-6.2.4"))
        self.assertFalse(_has(comment_issues, rule="STO-6.2.7"))

    def test_unreferenced_table_and_figure_emit_warnings_and_clear_on_refs(self) -> None:
        unreferenced_tbl = "# РАЗДЕЛ\n\nТекст.\n\n:::table [title=\"Таблица данных\"]\nA, B\n1, 2\n:::\n"
        self.assertTrue(_has(_issues(unreferenced_tbl), severity="warning", rule="STO-6.2.1"))

        referenced_tbl = "# РАЗДЕЛ\n\nСм. таблицу 1.\n\n:::table [title=\"Таблица данных\"]\nA, B\n1, 2\n:::\n"
        self.assertFalse(_has(_issues(referenced_tbl), rule="STO-6.2.1"))

        range_tbl = (
            "# РАЗДЕЛ\n\nДанные в таблицах 1–2.\n\n"
            ":::table [title=\"Т1\"]\nA, B\n1, 2\n:::\n\n"
            ":::table [title=\"Т2\"]\nВ, Г\n3, 4\n:::\n"
        )
        self.assertFalse(_has(_issues(range_tbl), rule="STO-6.2.1"))

        unreferenced_fig = "# РАЗДЕЛ\n\nТекст.\n\n![Схема](asset://1)\n"
        self.assertTrue(_has(_issues(unreferenced_fig), severity="warning", rule="STO-6.1.1"))

        referenced_fig = "# РАЗДЕЛ\n\nПоказано на рис. 1.\n\n![Схема](asset://1)\n"
        self.assertFalse(_has(_issues(referenced_fig), rule="STO-6.1.1"))

    def test_tsv_table_with_decimal_commas_does_not_mismatch_columns(self) -> None:
        markdown = (
            ":::table [title=\"TSV\"]\n"
            "Показатель\tЗначение\tАвтор\n"
            "Индекс\t1,25\tИванов, И. И.\n"
            ":::\n"
        )
        issues = _issues(markdown)
        self.assertFalse(_has(issues, rule="STO-6.2.7"))


if __name__ == "__main__":
    unittest.main()
