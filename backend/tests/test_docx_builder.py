"""Unit tests for the backend DOCX builder (styles, auto-TOC, dashes, OMML)."""

from __future__ import annotations

import importlib
import io
import sys
import types
import unittest
import zipfile
from xml.etree import ElementTree as StdET

try:
    import docx  # noqa: F401
    from lxml import etree
    HAS_DOCX_AND_LXML = True
except ImportError:
    HAS_DOCX_AND_LXML = False


def _install_missing_optional_stubs() -> tuple[list[str], list[str]]:
    """Insert minimal stubs only for optional packages missing in local environment."""
    added_stubs: list[str] = []
    pre_existing = set(sys.modules.keys())

    def add_stub(name: str, attrs: dict[str, object]) -> None:
        if name in sys.modules:
            return
        try:
            importlib.import_module(name)
        except ImportError:
            mod = types.ModuleType(name)
            for k, v in attrs.items():
                setattr(mod, k, v)
            sys.modules[name] = mod
            added_stubs.append(name)

    add_stub("docxcompose", {})
    add_stub("docxcompose.composer", {"Composer": type("Composer", (), {})})
    add_stub("cairosvg", {"svg2png": lambda **kwargs: b""})
    add_stub("latex2mathml", {})
    add_stub("latex2mathml.converter", {"convert": lambda expr: f"<math><mi>{expr}</mi></math>"})

    if "pydantic_settings" not in sys.modules:
        try:
            importlib.import_module("pydantic_settings")
        except ImportError:
            class _FakeBaseSettings:
                def __init__(self, **kwargs):
                    for k, v in type(self).__annotations__.items() if hasattr(type(self), "__annotations__") else []:
                        pass
            mod = types.ModuleType("pydantic_settings")
            mod.BaseSettings = _FakeBaseSettings  # type: ignore[attr-defined]
            mod.SettingsConfigDict = lambda **kwargs: kwargs  # type: ignore[attr-defined]
            sys.modules["pydantic_settings"] = mod
            added_stubs.append("pydantic_settings")

    if "app.config" not in sys.modules and "pydantic_settings" in added_stubs:
        cfg_mod = types.ModuleType("app.config")
        cfg_mod.get_settings = lambda: types.SimpleNamespace(  # type: ignore[attr-defined]
            LIBREOFFICE_BIN="soffice",
            MAX_ASSET_SIZE_BYTES=15 * 1024 * 1024,
        )
        sys.modules["app.config"] = cfg_mod
        added_stubs.append("app.config")

    if "defusedxml" not in sys.modules:
        try:
            importlib.import_module("defusedxml")
        except ImportError:
            d_common = types.ModuleType("defusedxml.common")
            d_common.DefusedXmlException = Exception  # type: ignore[attr-defined]
            d_et = types.ModuleType("defusedxml.ElementTree")
            d_et.fromstring = StdET.fromstring  # type: ignore[attr-defined]
            d_et.tostring = StdET.tostring  # type: ignore[attr-defined]
            d_root = types.ModuleType("defusedxml")
            d_root.ElementTree = d_et  # type: ignore[attr-defined]
            d_root.common = d_common  # type: ignore[attr-defined]
            sys.modules["defusedxml"] = d_root
            sys.modules["defusedxml.ElementTree"] = d_et
            sys.modules["defusedxml.common"] = d_common
            added_stubs.extend(["defusedxml", "defusedxml.ElementTree", "defusedxml.common"])

    return added_stubs, list(pre_existing)


@unittest.skipUnless(HAS_DOCX_AND_LXML, "python-docx and lxml are required for DOCX builder tests")
class DocxBuilderTests(unittest.TestCase):
    """Verify server DOCX generation structure: styles, auto-TOC, spacing, dashes, and OMML."""

    _added_stubs: list[str] = []
    _newly_loaded_app_modules: list[str] = []

    @classmethod
    def setUpClass(cls) -> None:
        pre_existing = set(sys.modules.keys())
        stubs, _ = _install_missing_optional_stubs()
        cls._added_stubs = stubs
        cls.docx_builder = importlib.import_module("app.services.docx_builder")
        from app.defaults import DEFAULT_STO_MARKDOWN
        cls.default_md = DEFAULT_STO_MARKDOWN
        if stubs:
            cls._newly_loaded_app_modules = [
                name
                for name in list(sys.modules.keys())
                if name not in pre_existing and name.startswith("app.")
            ]

    @classmethod
    def tearDownClass(cls) -> None:
        for name in sorted(cls._newly_loaded_app_modules, key=len, reverse=True):
            sys.modules.pop(name, None)
            parent_name, _, attr = name.rpartition(".")
            parent = sys.modules.get(parent_name)
            if parent is not None and hasattr(parent, attr):
                try:
                    delattr(parent, attr)
                except AttributeError:
                    pass
        for name in sorted(cls._added_stubs, key=len, reverse=True):
            sys.modules.pop(name, None)
            parent_name, _, attr = name.rpartition(".")
            parent = sys.modules.get(parent_name)
            if parent is not None and hasattr(parent, attr):
                try:
                    delattr(parent, attr)
                except AttributeError:
                    pass

    def test_build_docx_styles_update_fields_toc_and_spacing(self) -> None:
        raw = self.docx_builder.build_docx_bytes(
            self.default_md,
            {"enabled": True, "topic": "Тест", "city": "Самара", "year": "2026"},
            {},
        )
        with zipfile.ZipFile(io.BytesIO(raw)) as zf:
            settings_xml = zf.read("word/settings.xml").decode("utf-8")
            styles_xml = zf.read("word/styles.xml").decode("utf-8")
            doc_xml = zf.read("word/document.xml").decode("utf-8")

        self.assertIn("w:updateFields", settings_xml)
        for style_id in (
            "Heading1",
            "STOStructuralHeading",
            "STOStructuralNoTOC",
            "STOBibliographyItem",
            "TOC1",
        ):
            self.assertIn(f'w:styleId="{style_id}"', styles_xml)

        ns = {"w": self.docx_builder.W_NS, "m": self.docx_builder.OMML_NS}
        doc_root = etree.fromstring(doc_xml.encode("utf-8"))

        # Must contain real auto-TOC field inside w:sdt with TOC \o "1-3" \h \z \u
        instr_nodes = doc_root.xpath(".//w:sdt//w:instrText/text()", namespaces=ns)
        self.assertTrue(any('TOC \\o "1-3"' in txt and "\\u" in txt for txt in instr_nodes))

        toc_text = "".join(doc_root.xpath(".//w:sdt//w:t/text()", namespaces=ns))
        self.assertIn("Введение", toc_text)
        self.assertIn("1 Анализ требований стандарта СТО 02068410-004-2018", toc_text)
        self.assertIn("Список использованных источников", toc_text)
        self.assertNotIn("РЕФЕРАТ", toc_text)
        self.assertNotIn("Реферат", toc_text)

        # Dotted right tab stop inside TOC paragraphs
        tabs = doc_root.xpath(".//w:sdt//w:tabs/w:tab/@w:leader", namespaces=ns)
        self.assertIn("dot", tabs)

        # Bibliography items must have space_after = 0
        bib_paras = doc_root.xpath(
            ".//w:p[w:pPr/w:pStyle[@w:val='STOBibliographyItem']]",
            namespaces=ns,
        )
        self.assertGreaterEqual(len(bib_paras), 8)
        for bp in bib_paras:
            after_vals = bp.xpath("./w:pPr/w:spacing/@w:after", namespaces=ns)
            if after_vals:
                self.assertEqual(after_vals[0], "0")

        # Typographic en-dashes used without em-dashes in body text
        body_text = "".join(doc_root.xpath(".//w:t/text()", namespaces=ns))
        self.assertIn("\u2013", body_text)
        self.assertNotIn("\u2014", body_text)

    def test_mathml_to_omml_converts_fraction_power_and_nary_nonempty_body(self) -> None:
        mathml = (
            '<math xmlns="http://www.w3.org/1998/Math/MathML">'
            "<mrow>"
            "<mi>Q</mi><mo>=</mo>"
            "<mrow><msubsup><mo>&#x2211;</mo>"
            "<mrow><mi>i</mi><mo>=</mo><mn>1</mn></mrow>"
            "<mi>n</mi>"
            "</msubsup>"
            "<mfrac><msub><mi>w</mi><mi>i</mi></msub><msup><mi>N</mi><mn>2</mn></msup></mfrac>"
            "</mrow>"
            "</mrow>"
            "</math>"
        )
        omml_para = self.docx_builder._mathml_to_omml_element(mathml, display_mode=True)
        self.assertIsNotNone(omml_para)
        xml_str = etree.tostring(omml_para, encoding="unicode")

        self.assertIn("oMathPara", xml_str)
        self.assertIn("oMath", xml_str)
        self.assertIn("nary", xml_str)
        self.assertIn('val="∑"', xml_str)
        self.assertIn('val="undOvr"', xml_str)
        self.assertNotIn("<m:e/>", xml_str)
        self.assertIn("<m:f>", xml_str)
        self.assertIn("<m:sSup>", xml_str)
        self.assertIn("<m:sSub>", xml_str)

        inline_omml = self.docx_builder._mathml_to_omml_element(mathml, display_mode=False)
        self.assertIsNotNone(inline_omml)
        inline_xml = etree.tostring(inline_omml, encoding="unicode")
        self.assertIn('val="subSup"', inline_xml)

    def test_vkr_title_formula_explanation_and_multipage_table_export(self) -> None:
        rows = "\n".join(f"{idx}, Значение {idx}" for idx in range(1, 31))
        markdown = (
            "# РАЗДЕЛ\n\n"
            "$$E = m c^2$$\n\n"
            "Где: $E$ - энергия.\n\n"
            ":::table [title=\"Большая таблица\"]\n"
            "№, Значение\n"
            f"{rows}\n"
            ":::\n"
        )
        raw = self.docx_builder.build_docx_bytes(
            markdown,
            {
                "enabled": True,
                "workType": "ВЫПУСКНАЯ КВАЛИФИКАЦИОННАЯ РАБОТА",
                "faculty": "",
                "topic": "Разработка сервиса",
                "direction": "09.03.01 Информатика",
                "educationLevel": "Бакалавриат",
                "studentName": "Иванов Иван Иванович",
                "supervisorName": "Силантьев Андрей Вячеславович",
                "city": "Самара",
                "year": "2026",
            },
            {},
        )
        with zipfile.ZipFile(io.BytesIO(raw)) as zf:
            styles_xml = zf.read("word/styles.xml").decode("utf-8")
            doc_xml = zf.read("word/document.xml").decode("utf-8")

        self.assertIn('w:styleId="STOFormulaExplanation"', styles_xml)

        ns = {"w": self.docx_builder.W_NS}
        doc_root = etree.fromstring(doc_xml.encode("utf-8"))
        body_text = "".join(doc_root.xpath(".//w:t/text()", namespaces=ns))

        self.assertIn("ВЫПУСКНАЯ КВАЛИФИКАЦИОННАЯ РАБОТА", body_text)
        self.assertIn("по программе бакалавриата", body_text)
        self.assertIn("Обучающийся", body_text)
        self.assertIn("Научный руководитель ВКР", body_text)
        self.assertIn("И. И. Иванов", body_text)
        self.assertIn("А. В. Силантьев", body_text)
        self.assertNotIn("«Разработка сервиса»", body_text)

        self.assertIn("Продолжение таблицы 1", body_text)
        self.assertIn("w:cantSplit", doc_xml)
        self.assertIn("w:tblHeader", doc_xml)

        expl_paras = doc_root.xpath(
            ".//w:p[w:pPr/w:pStyle[@w:val='STOFormulaExplanation']]",
            namespaces=ns,
        )
        self.assertEqual(len(expl_paras), 1)
        ind_vals = expl_paras[0].xpath("./w:pPr/w:ind/@w:firstLine", namespaces=ns)
        self.assertTrue(not ind_vals or ind_vals[0] == "0")


if __name__ == "__main__":
    unittest.main()
