"""Server-side DOCX, LibreOffice PDF, and ZIP archive builder for STO SGAU 02068410-004-2018."""

from __future__ import annotations

import asyncio
import base64
import io
import math
import re
import tempfile
import uuid
import zipfile
from pathlib import Path
from typing import Any

from docx import Document
from docx.enum.section import WD_SECTION
from docx.enum.table import WD_TABLE_ALIGNMENT
from docx.enum.text import WD_ALIGN_PARAGRAPH
from docx.oxml import OxmlElement
from docx.oxml.ns import qn
from docx.shared import Cm, Mm, Pt, RGBColor
from docxcompose.composer import Composer
from latex2mathml.converter import convert as latex_to_mathml
from lxml import etree
from PIL import Image

from app.config import get_settings
from app.services.data_uri import (
    image_ext_for_subtype,
    iter_markdown_data_images,
    parse_data_uri,
    rasterize_svg_to_png,
)
from app.services.sto_parser import format_sto_bib_record, format_table_caption, parse_markdown_to_sto
from app.services.svg_sanitizer import SvgValidationError, sanitize_svg_bytes

settings = get_settings()

_ASSET_URL_RE = re.compile(r"^asset://([0-9a-fA-F-]{36})$")
PAGE_CAPACITY_LINES = 34
_CHARS_PER_LINE = 85

OMML_NS = "http://schemas.openxmlformats.org/officeDocument/2006/math"
W_NS = "http://schemas.openxmlformats.org/wordprocessingml/2006/main"


def _add_page_number_field(paragraph) -> None:
    """Insert Word PAGE field into a paragraph with Times New Roman 12pt."""
    run_begin = paragraph.add_run()
    run_begin.font.name = "Times New Roman"
    run_begin.font.size = Pt(12)
    fld_begin = OxmlElement("w:fldChar")
    fld_begin.set(qn("w:fldCharType"), "begin")
    run_begin._r.append(fld_begin)

    run_instr = paragraph.add_run()
    run_instr.font.name = "Times New Roman"
    run_instr.font.size = Pt(12)
    instr_text = OxmlElement("w:instrText")
    instr_text.set(qn("xml:space"), "preserve")
    instr_text.text = " PAGE "
    run_instr._r.append(instr_text)

    run_sep = paragraph.add_run()
    fld_sep = OxmlElement("w:fldChar")
    fld_sep.set(qn("w:fldCharType"), "separate")
    run_sep._r.append(fld_sep)

    run_val = paragraph.add_run("2")
    run_val.font.name = "Times New Roman"
    run_val.font.size = Pt(12)

    run_end = paragraph.add_run()
    fld_end = OxmlElement("w:fldChar")
    fld_end.set(qn("w:fldCharType"), "end")
    run_end._r.append(fld_end)


def _configure_sto_section(section, show_first_page_number: bool = False) -> None:
    """Configure A4 dimensions, STO SGAU margins (30/15/20/20 mm), and bottom-center page numbers."""
    section.page_width = Mm(210)
    section.page_height = Mm(297)
    section.left_margin = Mm(30)
    section.right_margin = Mm(15)
    section.top_margin = Mm(20)
    section.bottom_margin = Mm(20)
    section.header_distance = Mm(10)
    section.footer_distance = Mm(10)

    section.different_first_page_header_footer = not show_first_page_number

    footer = section.footer
    footer.is_linked_to_previous = False
    p = footer.paragraphs[0] if footer.paragraphs else footer.add_paragraph()
    p.alignment = WD_ALIGN_PARAGRAPH.CENTER
    p.paragraph_format.first_line_indent = Cm(0)
    p.paragraph_format.space_before = Pt(0)
    p.paragraph_format.space_after = Pt(0)
    p.text = ""
    _add_page_number_field(p)


def _set_cell_borders(cell, top: bool = True, bottom: bool = True, left: bool = True, right: bool = True) -> None:
    tc_pr = cell._tc.get_or_add_tcPr()
    borders = OxmlElement("w:tcBorders")
    for side, enabled in (("top", top), ("bottom", bottom), ("left", left), ("right", right)):
        el = OxmlElement(f"w:{side}")
        if enabled:
            el.set(qn("w:val"), "single")
            el.set(qn("w:sz"), "6")
            el.set(qn("w:space"), "0")
            el.set(qn("w:color"), "000000")
        else:
            el.set(qn("w:val"), "none")
        borders.append(el)
    tc_pr.append(borders)


def _add_styled_run(p, text: str, size_pt: float = 14, bold: bool = False, italic: bool = False) -> None:
    run = p.add_run(text)
    run.font.name = "Times New Roman"
    run.font.size = Pt(size_pt)
    run.font.color.rgb = RGBColor(0, 0, 0)
    run.bold = bold
    run.italic = italic


def _add_formatted_inline(p, text: str, citation_map: dict[str, int], size_pt: float = 14) -> None:
    """Render [@key] citations, inline $math$, **bold**, and *italic* inside a Word paragraph."""
    replaced = re.sub(
        r"\[@([^\]]+)\]",
        lambda m: f"[{citation_map[m.group(1)]}]" if m.group(1) in citation_map else m.group(0),
        text,
    )
    parts = re.split(r"((?<!\\)\$(?!\s)(?:[^$\n])+?(?<!\s)\$(?!\d))", replaced)
    for part in parts:
        if part.startswith("$") and part.endswith("$") and len(part) > 2:
            latex_expr = part[1:-1].strip()
            omml = _latex_to_omml_element(latex_expr)
            if omml is not None:
                p._p.append(omml)
            else:
                _add_styled_run(p, _latex_fallback_text(latex_expr), size_pt=size_pt, italic=True)
            continue

        sub_parts = re.split(r"(\*\*[^*]+\*\*|\*[^*]+\*)", part)
        for sub in sub_parts:
            if not sub:
                continue
            if sub.startswith("**") and sub.endswith("**") and len(sub) > 4:
                _add_styled_run(p, sub[2:-2], size_pt=size_pt, bold=True)
            elif sub.startswith("*") and sub.endswith("*") and len(sub) > 2:
                _add_styled_run(p, sub[1:-1], size_pt=size_pt, italic=True)
            else:
                _add_styled_run(p, sub, size_pt=size_pt)


# ---------- Compact LaTeX -> MathML -> Word OMML converter ----------

def _omml_el(tag: str) -> etree._Element:
    return etree.Element(f"{{{OMML_NS}}}{tag}", nsmap={"m": OMML_NS, "w": W_NS})


def _omml_r(text: str, italic: bool = False) -> etree._Element:
    r = _omml_el("r")
    r_pr = etree.SubElement(r, f"{{{OMML_NS}}}rPr")
    if not italic:
        sty = etree.SubElement(r_pr, f"{{{OMML_NS}}}sty")
        sty.set(f"{{{OMML_NS}}}val", "p")
    w_rpr = etree.SubElement(r, f"{{{W_NS}}}rPr")
    fonts = etree.SubElement(w_rpr, f"{{{W_NS}}}rFonts")
    fonts.set(f"{{{W_NS}}}ascii", "Cambria Math")
    fonts.set(f"{{{W_NS}}}hAnsi", "Cambria Math")
    sz = etree.SubElement(w_rpr, f"{{{W_NS}}}sz")
    sz.set(f"{{{W_NS}}}val", "28")
    t = etree.SubElement(r, f"{{{OMML_NS}}}t")
    t.text = text
    return r


def _convert_mathml_node(node: etree._Element) -> list[etree._Element]:
    local = etree.QName(node).localname
    if local in ("math", "mrow", "mstyle", "mpadded"):
        out: list[etree._Element] = []
        for child in node:
            out.extend(_convert_mathml_node(child))
        return out

    if local in ("mi", "mn", "mo", "mtext", "ms"):
        txt = "".join(node.itertext())
        return [_omml_r(txt, italic=(local == "mi" and len(txt) == 1))]

    if local == "mfrac":
        children = list(node)
        if len(children) >= 2:
            f = _omml_el("f")
            num = etree.SubElement(f, f"{{{OMML_NS}}}num")
            den = etree.SubElement(f, f"{{{OMML_NS}}}den")
            for el in _convert_mathml_node(children[0]):
                num.append(el)
            for el in _convert_mathml_node(children[1]):
                den.append(el)
            return [f]

    if local == "msup":
        children = list(node)
        if len(children) >= 2:
            s_sup = _omml_el("sSup")
            e = etree.SubElement(s_sup, f"{{{OMML_NS}}}e")
            sup = etree.SubElement(s_sup, f"{{{OMML_NS}}}sup")
            for el in _convert_mathml_node(children[0]):
                e.append(el)
            for el in _convert_mathml_node(children[1]):
                sup.append(el)
            return [s_sup]

    if local == "msub":
        children = list(node)
        if len(children) >= 2:
            s_sub = _omml_el("sSub")
            e = etree.SubElement(s_sub, f"{{{OMML_NS}}}e")
            sub = etree.SubElement(s_sub, f"{{{OMML_NS}}}sub")
            for el in _convert_mathml_node(children[0]):
                e.append(el)
            for el in _convert_mathml_node(children[1]):
                sub.append(el)
            return [s_sub]

    if local == "msubsup":
        children = list(node)
        if len(children) >= 3:
            s = _omml_el("sSubSup")
            e = etree.SubElement(s, f"{{{OMML_NS}}}e")
            sub = etree.SubElement(s, f"{{{OMML_NS}}}sub")
            sup = etree.SubElement(s, f"{{{OMML_NS}}}sup")
            for el in _convert_mathml_node(children[0]):
                e.append(el)
            for el in _convert_mathml_node(children[1]):
                sub.append(el)
            for el in _convert_mathml_node(children[2]):
                sup.append(el)
            return [s]

    if local in ("munder", "mover", "munderover"):
        children = list(node)
        base = children[0] if children else None
        if base is not None and "".join(base.itertext()).strip() in ("∑", "∏", "∫", "∬"):
            nary = _omml_el("nary")
            pr = etree.SubElement(nary, f"{{{OMML_NS}}}naryPr")
            chr_el = etree.SubElement(pr, f"{{{OMML_NS}}}chr")
            chr_el.set(f"{{{OMML_NS}}}val", "".join(base.itertext()).strip())
            sub = etree.SubElement(nary, f"{{{OMML_NS}}}sub")
            sup = etree.SubElement(nary, f"{{{OMML_NS}}}sup")
            e = etree.SubElement(nary, f"{{{OMML_NS}}}e")
            if local == "munder" and len(children) >= 2:
                for el in _convert_mathml_node(children[1]):
                    sub.append(el)
            elif local == "mover" and len(children) >= 2:
                for el in _convert_mathml_node(children[1]):
                    sup.append(el)
            elif local == "munderover" and len(children) >= 3:
                for el in _convert_mathml_node(children[1]):
                    sub.append(el)
                for el in _convert_mathml_node(children[2]):
                    sup.append(el)
            return [nary]
        out = []
        for c in children:
            out.extend(_convert_mathml_node(c))
        return out

    if local == "msqrt":
        rad = _omml_el("rad")
        pr = etree.SubElement(rad, f"{{{OMML_NS}}}radPr")
        deg_hide = etree.SubElement(pr, f"{{{OMML_NS}}}degHide")
        deg_hide.set(f"{{{OMML_NS}}}val", "1")
        etree.SubElement(rad, f"{{{OMML_NS}}}deg")
        e = etree.SubElement(rad, f"{{{OMML_NS}}}e")
        for c in node:
            for el in _convert_mathml_node(c):
                e.append(el)
        return [rad]

    if local == "mroot":
        children = list(node)
        if len(children) >= 2:
            rad = _omml_el("rad")
            e = etree.SubElement(rad, f"{{{OMML_NS}}}e")
            deg = etree.SubElement(rad, f"{{{OMML_NS}}}deg")
            for el in _convert_mathml_node(children[0]):
                e.append(el)
            for el in _convert_mathml_node(children[1]):
                deg.append(el)
            return [rad]

    if local == "mfenced":
        d = _omml_el("d")
        pr = etree.SubElement(d, f"{{{OMML_NS}}}dPr")
        beg = etree.SubElement(pr, f"{{{OMML_NS}}}begChr")
        beg.set(f"{{{OMML_NS}}}val", node.get("open", "("))
        end = etree.SubElement(pr, f"{{{OMML_NS}}}endChr")
        end.set(f"{{{OMML_NS}}}val", node.get("close", ")"))
        e = etree.SubElement(d, f"{{{OMML_NS}}}e")
        for c in node:
            for el in _convert_mathml_node(c):
                e.append(el)
        return [d]

    out = []
    for c in node:
        out.extend(_convert_mathml_node(c))
    return out


def _latex_to_omml_element(latex: str) -> etree._Element | None:
    try:
        mathml_str = latex_to_mathml(latex)
        root = etree.fromstring(mathml_str.encode("utf-8"))
        omath = _omml_el("oMath")
        for el in _convert_mathml_node(root):
            omath.append(el)
        return omath
    except Exception:
        return None


def _latex_fallback_text(latex: str) -> str:
    replacements = {
        r"\cdot": "·",
        r"\times": "×",
        r"\le": "≤",
        r"\ge": "≥",
        r"\neq": "≠",
        r"\approx": "≈",
        r"\sum": "∑",
        r"\int": "∫",
        r"\alpha": "α",
        r"\beta": "β",
        r"\gamma": "γ",
        r"\sigma": "σ",
        r"\mu": "μ",
        r"\pi": "π",
        r"\left": "",
        r"\right": "",
    }
    txt = latex
    for k, v in replacements.items():
        txt = txt.replace(k, v)
    return txt


def _resolve_image_stream(src: str, assets_map: dict[str, Path]) -> io.BytesIO | None:
    """Load PNG/JPEG bytes from asset://<uuid> or a base64/utf8 data URI for python-docx.

    SVG sources are rasterized to PNG when optional ``cairosvg`` is installed;
    otherwise the caller renders a caption placeholder instead of failing.
    """
    raw_bytes: bytes | None = None
    is_svg = False

    am = _ASSET_URL_RE.match(src.strip())
    if am:
        asset_path = assets_map.get(am.group(1).lower())
        if asset_path and asset_path.exists():
            raw_bytes = asset_path.read_bytes()
            is_svg = asset_path.suffix.lower() == ".svg"
    else:
        parsed = parse_data_uri(src)
        if parsed:
            subtype, raw_bytes = parsed
            is_svg = image_ext_for_subtype(subtype) == ("svg", "image/svg+xml")

    if not raw_bytes:
        return None

    if is_svg:
        try:
            raw_bytes = sanitize_svg_bytes(raw_bytes, max_bytes=settings.MAX_ASSET_SIZE_BYTES)
        except SvgValidationError:
            return None

        png_bytes = rasterize_svg_to_png(raw_bytes)
        if not png_bytes:
            return None
        stream = io.BytesIO(png_bytes)
        stream.seek(0)
        return stream

    try:
        with Image.open(io.BytesIO(raw_bytes)) as img:
            out = io.BytesIO()
            if img.mode in ("RGBA", "P") and img.format != "PNG":
                img = img.convert("RGB")
            fmt = "PNG" if img.format == "PNG" else "JPEG"
            img.save(out, format=fmt)
            out.seek(0)
            return out
    except Exception:
        return None


def _render_sto_title_page(doc: Document, title_cfg: dict[str, Any]) -> None:
    """Render Samara University title page strictly matching STO 02068410-004-2018 Appendix A."""
    ministry = title_cfg.get("ministry") or "МИНИСТЕРСТВО НАУКИ И ВЫСШЕГО ОБРАЗОВАНИЯ РОССИЙСКОЙ ФЕДЕРАЦИИ"
    university = title_cfg.get("university") or (
        "ФЕДЕРАЛЬНОЕ ГОСУДАРСТВЕННОЕ АВТОНОМНОЕ ОБРАЗОВАТЕЛЬНОЕ УЧРЕЖДЕНИЕ ВЫСШЕГО ОБРАЗОВАНИЯ\n"
        "«САМАРСКИЙ НАЦИОНАЛЬНЫЙ ИССЛЕДОВАТЕЛЬСКИЙ УНИВЕРСИТЕТ ИМЕНИ АКАДЕМИКА С. П. КОРОЛЕВА»\n"
        "(Самарский университет)"
    )
    institute = title_cfg.get("institute", "")
    faculty = title_cfg.get("faculty", "")
    department = title_cfg.get("department", "")
    work_type = title_cfg.get("workType") or "КУРСОВАЯ РАБОТА"
    topic = title_cfg.get("topic") or "Тема работы"
    direction = title_cfg.get("direction", "")
    edu_level = title_cfg.get("educationLevel", "")
    profile = title_cfg.get("profile", "")
    student_name = title_cfg.get("studentName") or "И. О. Фамилия"
    student_group = title_cfg.get("studentGroup", "")
    supervisor_name = title_cfg.get("supervisorName") or "И. О. Фамилия"
    supervisor_title = title_cfg.get("supervisorTitle", "")
    consultant_name = title_cfg.get("consultantName", "")
    normocontrol_name = title_cfg.get("normocontrolName", "")
    city = title_cfg.get("city") or "Самара"
    year = title_cfg.get("year") or "2026"

    for text, sz, bold, space_after in (
        (ministry, 11, False, 6),
        (university, 11, False, 10),
    ):
        p = doc.add_paragraph()
        p.alignment = WD_ALIGN_PARAGRAPH.CENTER
        p.paragraph_format.first_line_indent = Cm(0)
        p.paragraph_format.line_spacing = 1.15
        p.paragraph_format.space_after = Pt(space_after)
        _add_styled_run(p, text, size_pt=sz, bold=bold)

    for line in [institute, faculty, department]:
        if line and line.strip():
            p = doc.add_paragraph()
            p.alignment = WD_ALIGN_PARAGRAPH.CENTER
            p.paragraph_format.first_line_indent = Cm(0)
            p.paragraph_format.line_spacing = 1.15
            p.paragraph_format.space_after = Pt(2)
            _add_styled_run(p, line.strip(), size_pt=12)

    spacer = doc.add_paragraph()
    spacer.paragraph_format.space_before = Pt(36)

    p_wt = doc.add_paragraph()
    p_wt.alignment = WD_ALIGN_PARAGRAPH.CENTER
    p_wt.paragraph_format.first_line_indent = Cm(0)
    p_wt.paragraph_format.space_after = Pt(14)
    _add_styled_run(p_wt, work_type.upper(), size_pt=14, bold=False)

    p_topic = doc.add_paragraph()
    p_topic.alignment = WD_ALIGN_PARAGRAPH.CENTER
    p_topic.paragraph_format.first_line_indent = Cm(0)
    p_topic.paragraph_format.space_after = Pt(14)
    _add_styled_run(p_topic, f"«{topic}»", size_pt=14, bold=True)

    for sub in [direction, edu_level, profile]:
        if sub and sub.strip():
            p_sub = doc.add_paragraph()
            p_sub.alignment = WD_ALIGN_PARAGRAPH.CENTER
            p_sub.paragraph_format.first_line_indent = Cm(0)
            p_sub.paragraph_format.line_spacing = 1.15
            p_sub.paragraph_format.space_after = Pt(2)
            _add_styled_run(p_sub, sub.strip(), size_pt=12)

    spacer2 = doc.add_paragraph()
    spacer2.paragraph_format.space_before = Pt(42)

    # Signature rows per Appendix A (left label + line + right I.O. Surname)
    sig_rows: list[tuple[str, str]] = [
        (f"Студент{(' гр. ' + student_group) if student_group else ''} _________________________", student_name),
        (f"Руководитель{(' (' + supervisor_title + ')') if supervisor_title else ''} ______________", supervisor_name),
    ]
    if consultant_name and consultant_name.strip():
        sig_rows.append(("Консультант (при наличии) _____________________", consultant_name.strip()))
    if normocontrol_name and normocontrol_name.strip():
        sig_rows.append(("Нормоконтролер (при наличии) ________________", normocontrol_name.strip()))

    sig_table = doc.add_table(rows=len(sig_rows), cols=2)
    sig_table.alignment = WD_TABLE_ALIGNMENT.CENTER
    for row_idx, (left_txt, right_txt) in enumerate(sig_rows):
        row = sig_table.rows[row_idx]
        c0, c1 = row.cells[0], row.cells[1]
        c0.width = Mm(115)
        c1.width = Mm(50)
        _set_cell_borders(c0, False, False, False, False)
        _set_cell_borders(c1, False, False, False, False)

        p0 = c0.paragraphs[0]
        p0.alignment = WD_ALIGN_PARAGRAPH.LEFT
        p0.paragraph_format.first_line_indent = Cm(0)
        p0.paragraph_format.space_after = Pt(6)
        _add_styled_run(p0, left_txt, size_pt=12)

        p1 = c1.paragraphs[0]
        p1.alignment = WD_ALIGN_PARAGRAPH.RIGHT
        p1.paragraph_format.first_line_indent = Cm(0)
        p1.paragraph_format.space_after = Pt(6)
        _add_styled_run(p1, right_txt, size_pt=12)

    spacer3 = doc.add_paragraph()
    spacer3.paragraph_format.space_before = Pt(36)

    p_city = doc.add_paragraph()
    p_city.alignment = WD_ALIGN_PARAGRAPH.CENTER
    p_city.paragraph_format.first_line_indent = Cm(0)
    _add_styled_run(p_city, f"{city} {year}", size_pt=12)


def _estimate_paragraph_lines(text: str) -> int:
    return max(1, math.ceil(len(text) / _CHARS_PER_LINE))


def _estimate_block_lines(blk: dict[str, Any], heading_count: int) -> float:
    """Rough line estimate used to approximate page numbers (A4, 1.5 spacing)."""
    btype = blk["type"]
    if btype == "heading":
        return 3
    if btype == "paragraph":
        return _estimate_paragraph_lines(blk.get("text", "")) + 1
    if btype == "list":
        return sum(_estimate_paragraph_lines(item.text) for item in blk.get("items", []))
    if btype == "table":
        return 2 + len(blk.get("rows", [])) * 1.5
    if btype == "figure":
        return 14
    if btype == "formula":
        return 3
    if btype == "bibliography":
        return 2 + len(blk.get("sources", [])) * 2
    if btype == "appendix":
        return 5 + math.ceil(len(blk.get("content", "")) / 80)
    if btype == "toc":
        return 2 + heading_count
    return 1


def _compute_heading_pages(blocks: list[dict[str, Any]], title_enabled: bool) -> list[int]:
    """Estimate realistic page numbers for each heading using page-break rules and line capacity."""
    page_num = 2 if title_enabled else 1
    used_lines = 0.0
    first_content = True
    heading_count = sum(1 for blk in blocks if blk["type"] == "heading")
    heading_pages: list[int] = []

    for blk in blocks:
        btype = blk["type"]
        starts_new_page = (
            btype in ("toc", "appendix")
            or (btype == "bibliography" and not blk.get("heading_already_rendered"))
            or (btype == "heading" and (blk["level"] == 1 or blk["is_structural"]))
        )

        if starts_new_page:
            if first_content:
                first_content = False
                used_lines = 0.0
            else:
                page_num += 1
                used_lines = 0.0
        else:
            first_content = False

        if btype == "heading":
            heading_pages.append(page_num)

        used_lines += _estimate_block_lines(blk, heading_count)
        if used_lines > PAGE_CAPACITY_LINES:
            # Number of extra pages after the current one. Using ceil(...) - 1 keeps
            # a page that is exactly full as the current page (used == capacity),
            # so the next page-break block advances by exactly one page.
            overflow_pages = max(0, math.ceil(used_lines / PAGE_CAPACITY_LINES) - 1)
            page_num += overflow_pages
            used_lines -= overflow_pages * PAGE_CAPACITY_LINES

    return heading_pages


def _append_body_blocks(
    doc: Document,
    parsed,
    assets_map: dict[str, Path],
    title_enabled: bool,
) -> None:
    """Append STO SGAU formatted body blocks into doc."""
    first_content_block = True
    heading_pages = _compute_heading_pages(parsed.blocks, title_enabled)

    def ensure_page_break() -> None:
        nonlocal first_content_block
        if first_content_block:
            if title_enabled:
                doc.add_page_break()
            first_content_block = False
        else:
            doc.add_page_break()

    for block in parsed.blocks:
        btype = block["type"]

        if btype == "toc":
            ensure_page_break()
            p_t = doc.add_paragraph()
            p_t.alignment = WD_ALIGN_PARAGRAPH.CENTER
            p_t.paragraph_format.first_line_indent = Cm(0)
            p_t.paragraph_format.space_after = Pt(12)
            _add_styled_run(p_t, "СОДЕРЖАНИЕ", size_pt=14, bold=True)

            for idx, h in enumerate(parsed.headings):
                label = (
                    h["text"].upper()
                    if h["is_structural"]
                    else (f"{h['number']} {h['text']}" if h["number"] else h["text"])
                )
                indent_cm = 0 if h["level"] == 1 else (0.75 if h["level"] == 2 else 1.25)
                p_row = doc.add_paragraph()
                p_row.paragraph_format.first_line_indent = Cm(0)
                p_row.paragraph_format.left_indent = Cm(indent_cm)
                p_row.paragraph_format.line_spacing = 1.5
                p_row.paragraph_format.space_after = Pt(2)
                page_no = heading_pages[idx] if idx < len(heading_pages) else (idx + (2 if title_enabled else 1))
                _add_styled_run(p_row, f"{label}  ..........  {page_no}", size_pt=14)
            continue

        if btype == "heading":
            if block["level"] == 1 or block["is_structural"]:
                ensure_page_break()
            else:
                first_content_block = False

            p = doc.add_paragraph()
            p.paragraph_format.line_spacing = 1.5
            p.paragraph_format.keep_with_next = True

            if block["is_structural"]:
                p.alignment = WD_ALIGN_PARAGRAPH.CENTER
                p.paragraph_format.first_line_indent = Cm(0)
                p.paragraph_format.space_before = Pt(0)
                p.paragraph_format.space_after = Pt(12)
                _add_styled_run(p, block["text"].upper(), size_pt=14, bold=True)
            else:
                p.alignment = WD_ALIGN_PARAGRAPH.LEFT
                p.paragraph_format.first_line_indent = Cm(1.25)
                p.paragraph_format.space_before = Pt(12)
                p.paragraph_format.space_after = Pt(8)
                heading_label = f"{block['number']} {block['text']}" if block["number"] else block["text"]
                _add_styled_run(p, heading_label, size_pt=14, bold=True)
            continue

        if btype == "paragraph":
            first_content_block = False
            p = doc.add_paragraph()
            p.alignment = WD_ALIGN_PARAGRAPH.JUSTIFY
            p.paragraph_format.first_line_indent = Cm(1.25)
            p.paragraph_format.line_spacing = 1.5
            p.paragraph_format.space_after = Pt(0)
            _add_formatted_inline(p, block["text"], parsed.citation_map, size_pt=14)
            continue

        if btype == "list":
            first_content_block = False
            for item in block["items"]:
                p = doc.add_paragraph()
                p.alignment = WD_ALIGN_PARAGRAPH.JUSTIFY
                extra_indent = item.indent_level * 0.6
                p.paragraph_format.left_indent = Cm(extra_indent)
                p.paragraph_format.first_line_indent = Cm(1.25)
                p.paragraph_format.line_spacing = 1.5
                p.paragraph_format.space_after = Pt(0)
                _add_styled_run(p, f"{item.prefix} ", size_pt=14)
                _add_formatted_inline(p, item.text, parsed.citation_map, size_pt=14)
            continue

        if btype == "table":
            first_content_block = False
            # STO 6.2.4: left-aligned without paragraph indent above table
            p_cap = doc.add_paragraph()
            p_cap.alignment = WD_ALIGN_PARAGRAPH.LEFT
            p_cap.paragraph_format.first_line_indent = Cm(0)
            p_cap.paragraph_format.space_before = Pt(8)
            p_cap.paragraph_format.space_after = Pt(4)
            p_cap.paragraph_format.keep_with_next = True
            _add_styled_run(
                p_cap,
                format_table_caption(
                    block["table_number"],
                    block["title"],
                    bool(block.get("title_explicit")),
                ),
                size_pt=14,
            )

            headers = block["headers"]
            rows = block["rows"]
            col_count = max(len(headers), len(rows[0]) if rows else 0)
            if col_count == 0:
                continue

            total_rows = (1 if headers else 0) + len(rows)
            tbl = doc.add_table(rows=total_rows, cols=col_count)
            tbl.alignment = WD_TABLE_ALIGNMENT.CENTER
            tbl_font = block["font_size_pt"]
            widths = block["widths"]
            avail_mm = 165.0  # 210 - 30 - 15

            r_offset = 0
            if headers:
                hdr_row = tbl.rows[0]
                # Repeat header on page break
                tr_pr = hdr_row._tr.get_or_add_trPr()
                tr_pr.append(OxmlElement("w:tblHeader"))
                for c_idx in range(col_count):
                    cell = hdr_row.cells[c_idx]
                    _set_cell_borders(cell)
                    if c_idx < len(widths):
                        cell.width = Mm(avail_mm * (widths[c_idx] / 100.0))
                    cp = cell.paragraphs[0]
                    cp.alignment = WD_ALIGN_PARAGRAPH.CENTER
                    cp.paragraph_format.first_line_indent = Cm(0)
                    cp.paragraph_format.line_spacing = 1.15
                    _add_styled_run(cp, headers[c_idx] if c_idx < len(headers) else "-", size_pt=tbl_font, bold=True)
                r_offset = 1

            for r_idx, row_vals in enumerate(rows):
                w_row = tbl.rows[r_idx + r_offset]
                for c_idx in range(col_count):
                    cell = w_row.cells[c_idx]
                    _set_cell_borders(cell)
                    if c_idx < len(widths):
                        cell.width = Mm(avail_mm * (widths[c_idx] / 100.0))
                    cp = cell.paragraphs[0]
                    cp.alignment = WD_ALIGN_PARAGRAPH.LEFT
                    cp.paragraph_format.first_line_indent = Cm(0)
                    cp.paragraph_format.line_spacing = 1.15
                    val = row_vals[c_idx] if c_idx < len(row_vals) and row_vals[c_idx] else "-"
                    _add_styled_run(cp, val, size_pt=tbl_font)

            p_after = doc.add_paragraph()
            p_after.paragraph_format.space_after = Pt(6)
            continue

        if btype == "figure":
            first_content_block = False
            stream = _resolve_image_stream(block["src"], assets_map)
            p_img = doc.add_paragraph()
            p_img.alignment = WD_ALIGN_PARAGRAPH.CENTER
            p_img.paragraph_format.first_line_indent = Cm(0)
            p_img.paragraph_format.space_before = Pt(8)
            p_img.paragraph_format.space_after = Pt(4)
            p_img.paragraph_format.keep_with_next = True

            if stream is not None:
                try:
                    with Image.open(stream) as img:
                        w_px, h_px = img.size
                        dpi_val = img.info.get("dpi", (96, 96))
                        dpi_x = float(dpi_val[0]) if isinstance(dpi_val, (tuple, list)) and dpi_val and dpi_val[0] else 96.0
                        dpi_y = float(dpi_val[1]) if isinstance(dpi_val, (tuple, list)) and len(dpi_val) > 1 and dpi_val[1] else dpi_x
                    w_mm = (w_px * 25.4) / max(dpi_x, 72.0)
                    h_mm = (h_px * 25.4) / max(dpi_y, 72.0)
                    scale = min(1.0, 140.0 / max(w_mm, 1.0), 180.0 / max(h_mm, 1.0))
                    target_w_mm = max(10.0, w_mm * scale)
                    stream.seek(0)
                    p_img.add_run().add_picture(stream, width=Mm(target_w_mm))
                except Exception:
                    stream.seek(0)
                    p_img.add_run().add_picture(stream, width=Mm(140))
            else:
                _add_styled_run(p_img, f"[Изображение: {block['title']}]", size_pt=12, italic=True)

            p_cap = doc.add_paragraph()
            p_cap.alignment = WD_ALIGN_PARAGRAPH.CENTER
            p_cap.paragraph_format.first_line_indent = Cm(0)
            p_cap.paragraph_format.space_after = Pt(8)
            _add_styled_run(p_cap, f"Рисунок {block['figure_number']} – {block['title']}", size_pt=14)
            continue

        if btype == "formula":
            first_content_block = False
            tbl = doc.add_table(rows=1, cols=3)
            tbl.alignment = WD_TABLE_ALIGNMENT.CENTER
            c_left, c_mid, c_right = tbl.rows[0].cells
            c_left.width = Mm(20)
            c_mid.width = Mm(125)
            c_right.width = Mm(20)
            for c in (c_left, c_mid, c_right):
                _set_cell_borders(c, False, False, False, False)

            p_mid = c_mid.paragraphs[0]
            p_mid.alignment = WD_ALIGN_PARAGRAPH.CENTER
            p_mid.paragraph_format.first_line_indent = Cm(0)
            p_mid.paragraph_format.space_before = Pt(6)
            p_mid.paragraph_format.space_after = Pt(6)
            omml = _latex_to_omml_element(block["latex"])
            if omml is not None:
                p_mid._p.append(omml)
            else:
                _add_styled_run(p_mid, _latex_fallback_text(block["latex"]), size_pt=14, italic=True)

            p_num = c_right.paragraphs[0]
            p_num.alignment = WD_ALIGN_PARAGRAPH.RIGHT
            p_num.paragraph_format.first_line_indent = Cm(0)
            p_num.paragraph_format.space_before = Pt(6)
            p_num.paragraph_format.space_after = Pt(6)
            _add_styled_run(p_num, f"({block['formula_number']})", size_pt=14)
            continue

        if btype == "bibliography":
            if block.get("heading_already_rendered"):
                first_content_block = False
            else:
                ensure_page_break()
                p_hdr = doc.add_paragraph()
                p_hdr.alignment = WD_ALIGN_PARAGRAPH.CENTER
                p_hdr.paragraph_format.first_line_indent = Cm(0)
                p_hdr.paragraph_format.space_after = Pt(12)
                _add_styled_run(p_hdr, "СПИСОК ИСПОЛЬЗОВАННЫХ ИСТОЧНИКОВ", size_pt=14, bold=True)

            for idx, src in enumerate(block["sources"], start=1):
                p_item = doc.add_paragraph()
                p_item.alignment = WD_ALIGN_PARAGRAPH.JUSTIFY
                p_item.paragraph_format.first_line_indent = Cm(1.25)
                p_item.paragraph_format.line_spacing = 1.5
                p_item.paragraph_format.space_after = Pt(2)
                # STO 5.9.1: Arabic numeral WITHOUT dot and with paragraph indent
                _add_styled_run(p_item, f"{idx} {format_sto_bib_record(src)}", size_pt=14)
            continue

        if btype == "appendix":
            ensure_page_break()
            p_a = doc.add_paragraph()
            p_a.alignment = WD_ALIGN_PARAGRAPH.CENTER
            p_a.paragraph_format.first_line_indent = Cm(0)
            p_a.paragraph_format.space_after = Pt(4)
            _add_styled_run(p_a, f"ПРИЛОЖЕНИЕ {block['letter']}", size_pt=14, bold=True)

            p_t = doc.add_paragraph()
            p_t.alignment = WD_ALIGN_PARAGRAPH.CENTER
            p_t.paragraph_format.first_line_indent = Cm(0)
            p_t.paragraph_format.space_after = Pt(6)
            _add_styled_run(p_t, f"({block['appendix_type']})", size_pt=14, italic=True)

            if block["title"]:
                p_ttl = doc.add_paragraph()
                p_ttl.alignment = WD_ALIGN_PARAGRAPH.CENTER
                p_ttl.paragraph_format.first_line_indent = Cm(0)
                p_ttl.paragraph_format.space_after = Pt(12)
                _add_styled_run(p_ttl, block["title"], size_pt=14, bold=True)

            for para_line in block["content"].splitlines():
                if para_line.strip():
                    p_c = doc.add_paragraph()
                    p_c.alignment = WD_ALIGN_PARAGRAPH.JUSTIFY
                    p_c.paragraph_format.first_line_indent = Cm(1.25)
                    p_c.paragraph_format.line_spacing = 1.5
                    _add_formatted_inline(p_c, para_line.strip(), parsed.citation_map, size_pt=14)


def build_docx_bytes(
    markdown: str,
    title_cfg: dict[str, Any],
    assets_map: dict[str, Path],
    use_uploaded_title: bool = False,
    uploaded_title_path: Path | None = None,
) -> bytes:
    """Build a complete STO SGAU 02068410-004-2018 .docx document (merging uploaded 1-page title if set)."""
    parsed = parse_markdown_to_sto(markdown)
    title_enabled = bool(title_cfg.get("enabled", True))

    if title_enabled and use_uploaded_title and uploaded_title_path and uploaded_title_path.exists():
        # Merge uploaded 1-page .docx title with generated body document
        base_doc = Document(str(uploaded_title_path))
        sec0 = base_doc.sections[0]
        sec0.different_first_page_header_footer = False
        sec0.footer.is_linked_to_previous = False
        for fp in sec0.footer.paragraphs:
            fp.text = ""

        body_doc = Document()
        _configure_sto_section(body_doc.sections[0], show_first_page_number=True)
        _append_body_blocks(body_doc, parsed, assets_map, title_enabled=False)

        new_sec = base_doc.add_section(WD_SECTION.NEW_PAGE)
        _configure_sto_section(new_sec, show_first_page_number=True)

        composer = Composer(base_doc)
        composer.append(body_doc)
        buf = io.BytesIO()
        composer.save(buf)
        return buf.getvalue()

    doc = Document()
    _configure_sto_section(doc.sections[0], show_first_page_number=not title_enabled)

    # Set default Normal style to Times New Roman 14pt
    normal_style = doc.styles["Normal"]
    normal_style.font.name = "Times New Roman"
    normal_style.font.size = Pt(14)

    if title_enabled:
        _render_sto_title_page(doc, title_cfg)

    _append_body_blocks(doc, parsed, assets_map, title_enabled=title_enabled)

    buf = io.BytesIO()
    doc.save(buf)
    return buf.getvalue()


async def convert_docx_bytes_to_pdf_bytes(docx_bytes: bytes) -> bytes:
    """Convert DOCX bytes to PDF bytes using headless LibreOffice inside isolated temp dir."""
    with tempfile.TemporaryDirectory(prefix="snuidoc_lo_") as tmp_dir:
        tmp_path = Path(tmp_dir)
        in_docx = tmp_path / "document.docx"
        out_pdf = tmp_path / "document.pdf"
        lo_profile = tmp_path / "lo_profile"
        in_docx.write_bytes(docx_bytes)

        cmd = [
            settings.LIBREOFFICE_BIN,
            "--headless",
            "--norestore",
            "--invisible",
            f"-env:UserInstallation=file://{lo_profile.as_posix()}",
            "--convert-to",
            "pdf",
            "--outdir",
            str(tmp_path),
            str(in_docx),
        ]
        proc = await asyncio.create_subprocess_exec(
            *cmd,
            stdout=asyncio.subprocess.PIPE,
            stderr=asyncio.subprocess.PIPE,
        )
        try:
            _, stderr = await asyncio.wait_for(proc.communicate(), timeout=60.0)
        except asyncio.TimeoutError:
            proc.kill()
            raise RuntimeError("Превышено время ожидания конвертации DOCX в PDF (LibreOffice).")

        if proc.returncode != 0 or not out_pdf.exists():
            err_text = stderr.decode("utf-8", errors="ignore").strip()
            raise RuntimeError(f"Ошибка конвертации LibreOffice: {err_text or 'PDF не создан'}")

        return out_pdf.read_bytes()


def build_markdown_with_base64(markdown: str, assets_map: dict[str, Path], assets_mime: dict[str, str]) -> str:
    """Replace asset://<uuid> links with embedded Base64 data URLs."""
    def _repl(match: re.Match[str]) -> str:
        asset_id = match.group(2).lower()
        path = assets_map.get(asset_id)
        if path and path.exists():
            mime = assets_mime.get(asset_id, "image/png")
            encoded = base64.b64encode(path.read_bytes()).decode("ascii")
            return f"![{match.group(1)}](data:{mime};base64,{encoded})"
        return match.group(0)

    return re.sub(r"!\[([^\]]*)\]\(asset://([0-9a-fA-F-]{36})\)", _repl, markdown)


def build_zip_bundle_bytes(
    markdown: str,
    assets_map: dict[str, Path],
    assets_names: dict[str, str],
    uploaded_title_path: Path | None = None,
) -> bytes:
    """Create ZIP archive containing clean document.md, images/ folder, and optional title_page.docx."""
    used_files: dict[str, Path] = {}
    counter = 1

    def _repl(match: re.Match[str]) -> str:
        nonlocal counter
        caption = match.group(1)
        asset_id = match.group(2).lower()
        src_path = assets_map.get(asset_id)
        if src_path and src_path.exists():
            orig = assets_names.get(asset_id) or f"image_{counter}{src_path.suffix}"
            safe_name = f"{counter}_{Path(orig).name}"
            counter += 1
            used_files[safe_name] = src_path
            return f"![{caption}](./images/{safe_name})"
        return match.group(0)

    clean_md = re.sub(r"!\[([^\]]*)\]\(asset://([0-9a-fA-F-]{36})\)", _repl, markdown)

    # Also extract inline data URI images (base64 and utf8/charset-encoded SVG) into ./images/
    def _repl_data_uri(match: re.Match[str]) -> str:
        nonlocal counter
        caption, data_uri = match.group(1), match.group(2)
        parsed = parse_data_uri(data_uri)
        if not parsed:
            return match.group(0)
        subtype, decoded = parsed
        mapping = image_ext_for_subtype(subtype)
        if mapping is None or not decoded:
            return match.group(0)
        ext, _ = mapping
        fname = f"embedded_{counter}.{ext}"
        counter += 1
        used_files[fname] = decoded  # type: ignore[assignment]
        return f"![{caption}](./images/{fname})"

    pieces: list[str] = []
    last_pos = 0
    for match in iter_markdown_data_images(clean_md):
        pieces.append(clean_md[last_pos:match.start()])
        pieces.append(_repl_data_uri(match))
        last_pos = match.end()
    pieces.append(clean_md[last_pos:])
    clean_md = "".join(pieces)

    buf = io.BytesIO()
    with zipfile.ZipFile(buf, "w", compression=zipfile.ZIP_DEFLATED) as zf:
        zf.writestr("document.md", clean_md.encode("utf-8"))
        for fname, source in used_files.items():
            if isinstance(source, Path):
                zf.writestr(f"images/{fname}", source.read_bytes())
            else:
                zf.writestr(f"images/{fname}", source)
        if uploaded_title_path and uploaded_title_path.exists():
            zf.writestr("title_page.docx", uploaded_title_path.read_bytes())
    return buf.getvalue()
