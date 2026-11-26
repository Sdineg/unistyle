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

    def test_more_than_three_authors_use_et_al(self) -> None:
        entry = BibEntry(
            id="many",
            cite_key="many",
            type="book",
            authors="Иванов И. И., Петров П. П., Сидоров С. С., Кузнецов К. К.",
            title="Коллективная монография",
            city="М.",
            publisher="Наука",
            year="2019",
        )
        formatted = format_sto_bib_record(entry)
        self.assertTrue(formatted.startswith("Коллективная монография [Текст] /"))
        self.assertIn("[и др.]", formatted)


if __name__ == "__main__":
    unittest.main()
