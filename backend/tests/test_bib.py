"""Unit tests for GOST 7.1-2003 bibliography record formatting (stdlib only)."""

from __future__ import annotations

import unittest

from app.services.sto_parser import BibEntry, format_sto_bib_record


class BibRecordFormattingTests(unittest.TestCase):
    def test_book(self) -> None:
        entry = BibEntry(
            id="book1",
            cite_key="book1",
            type="book",
            authors="Иванов И. И.",
            title="Программирование",
            city="М.",
            publisher="Наука",
            year="2020",
            pages="320",
        )
        self.assertEqual(
            format_sto_bib_record(entry),
            "Иванов, И. И. Программирование [Текст] / И.И. Иванов. – М. : Наука, 2020. – 320 с.",
        )

    def test_book_without_authors(self) -> None:
        entry = BibEntry(
            id="book2",
            cite_key="book2",
            type="book",
            title="Сборник задач",
            city="Самара",
            publisher="Самар. ун-т",
            year="2022",
        )
        self.assertEqual(
            format_sto_bib_record(entry),
            "Сборник задач [Текст]. – Самара : Самар. ун-т, 2022.",
        )

    def test_article(self) -> None:
        entry = BibEntry(
            id="article1",
            cite_key="article1",
            type="article",
            authors="Петров П. П.",
            title="Методы анализа",
            journal="Вестник науки",
            year="2021",
            volume="5",
            issue="2",
            pages="10-20",
        )
        self.assertEqual(
            format_sto_bib_record(entry),
            "Петров, П. П. Методы анализа [Текст] / П.П. Петров // Вестник науки. "
            "– 2021. – Т. 5, № 2. – С. 10-20.",
        )

    def test_web_resource(self) -> None:
        entry = BibEntry(
            id="web1",
            cite_key="web1",
            type="web",
            authors="Сидоров С. С.",
            title="Онлайн-курс",
            url="https://example.com",
            access_date="01.02.2025",
        )
        self.assertEqual(
            format_sto_bib_record(entry),
            "Сидоров, С. С. Онлайн-курс [Электронный ресурс] / С.С. Сидоров "
            "– URL: https://example.com (дата обращения: 01.02.2025).",
        )

    def test_gost_standard(self) -> None:
        entry = BibEntry(
            id="gost1",
            cite_key="gost1",
            type="gost",
            gost_number="ГОСТ 7.1-2003",
            title="Библиографическая запись",
            city="М.",
            publisher="Изд-во стандартов",
            year="2004",
            pages="166",
        )
        self.assertEqual(
            format_sto_bib_record(entry),
            "ГОСТ 7.1-2003. Библиографическая запись [Текст]. "
            "– М. : Изд-во стандартов, 2004. – 166 с.",
        )

    def test_formatted_text_has_priority(self) -> None:
        entry = BibEntry(
            id="custom",
            cite_key="custom",
            type="book",
            title="Игнорируется",
            formatted_text="Готовая библиографическая запись.",
        )
        self.assertEqual(format_sto_bib_record(entry), "Готовая библиографическая запись.")

    def test_four_authors_lists_all_four_without_et_al(self) -> None:
        entry = BibEntry(
            id="four",
            cite_key="four",
            type="article",
            authors="Хазова Е. В., Шулаева П. А., Савзиханова Р. Р., Малкова М. И.",
            title="Анализ ЭКГ",
            journal="Российский кардиологический журнал",
            year="2026",
            doi="10.15829/1560-4071-2026-6835",
        )
        formatted = format_sto_bib_record(entry)
        self.assertTrue(formatted.startswith("Анализ ЭКГ [Текст] /"))
        self.assertIn("Е.В. Хазова, П.А. Шулаева, Р.Р. Савзиханова, М.И. Малкова", formatted)
        self.assertIn("DOI: 10.15829/1560-4071-2026-6835", formatted)
        self.assertNotIn("[и др.]", formatted)

    def test_five_or_more_authors_use_et_al(self) -> None:
        entry = BibEntry(
            id="many",
            cite_key="many",
            type="book",
            authors="Иванов И. И., Петров П. П., Сидоров С. С., Кузнецов К. К., Смирнов А. А.",
            title="Коллективная монография",
            city="М.",
            publisher="Наука",
            year="2019",
        )
        formatted = format_sto_bib_record(entry)
        self.assertTrue(formatted.startswith("Коллективная монография [Текст] / И.И. Иванов, П.П. Петров, С.С. Сидоров [и др.]."))
        self.assertNotIn("Кузнецов", formatted)

    def test_english_article_with_doi_and_et_al(self) -> None:
        entry = BibEntry(
            id="eng5",
            cite_key="eng5",
            type="article",
            authors="Al-Zaiti S. S., Martin-Gill C., Zegre-Hemsey J. K., Bouzid Z., Faramand Z.",
            title="Machine learning for ECG diagnosis",
            journal="Nature Medicine",
            year="2023",
            volume="29",
            issue="7",
            pages="1804–1813",
            doi="10.1038/s41591-023-02396-3",
        )
        formatted = format_sto_bib_record(entry)
        self.assertIn("[et al.]", formatted)
        self.assertIn("DOI: 10.1038/s41591-023-02396-3", formatted)
        self.assertIn("Vol. 29, No. 7", formatted)
        self.assertIn("P. 1804–1813.", formatted)
        self.assertNotIn("[Текст]", formatted)


if __name__ == "__main__":
    unittest.main()
