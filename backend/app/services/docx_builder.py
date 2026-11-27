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
from docx.enum.style import WD_STYLE_TYPE
from docx.enum.table import WD_TABLE_ALIGNMENT
from docx.enum.text import WD_ALIGN_PARAGRAPH, WD_TAB_ALIGNMENT, WD_TAB_LEADER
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
from app.services.sto_parser import (
    build_title_render_model,
    format_formula_explanation,
    format_sto_bib_record,
    format_table_caption,
    format_toc_title,
    is_excluded_from_toc,
    normalize_dashes,
    parse_markdown_to_sto,
)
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
            omml = _latex_to_omml_element(latex_expr, display_mode=False)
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
                _add_styled_run(p, normalize_dashes(sub[2:-2]), size_pt=size_pt, bold=True)
            elif sub.startswith("*") and sub.endswith("*") and len(sub) > 2:
                _add_styled_run(p, normalize_dashes(sub[1:-1]), size_pt=size_pt, italic=True)
            else:
                _add_styled_run(p, normalize_dashes(sub), size_pt=size_pt)


# ---------- Compact LaTeX -> MathML -> Word OMML converter ----------

_NARY_OPS = frozenset({"∑", "∏", "∫", "∬", "∭", "∮", "⋃", "⋂"})
_BINARY_BREAK_OPS = frozenset({"=", "+", "−", "-", "<", ">", "≤", "≥", "≠", "≈", ",", ";"})
_OPEN_CLOSE_DELIMS = {"(": ")", "[": "]", "{": "}", "⟨": "⟩"}
_ACCENT_CHARS = frozenset({"¯", "‾", "ˆ", "^", "˜", "~", "→", "˙", "¨"})


def _omml_el(tag: str) -> etree._Element:
    return etree.Element(f"{{{OMML_NS}}}{tag}", nsmap={"m": OMML_NS, "w": W_NS})


def _omml_r(text: str, italic: bool = False, normal_text: bool = False) -> etree._Element:
    r = _omml_el("r")
    if normal_text:
        r_pr = etree.SubElement(r, f"{{{OMML_NS}}}rPr")
        etree.SubElement(r_pr, f"{{{OMML_NS}}}nor")
    elif not italic:
        r_pr = etree.SubElement(r, f"{{{OMML_NS}}}rPr")
        sty = etree.SubElement(r_pr, f"{{{OMML_NS}}}sty")
        sty.set(f"{{{OMML_NS}}}val", "p")
    w_rpr = etree.SubElement(r, f"{{{W_NS}}}rPr")
    fonts = etree.SubElement(w_rpr, f"{{{W_NS}}}rFonts")
    fonts.set(f"{{{W_NS}}}ascii", "Cambria Math")
    fonts.set(f"{{{W_NS}}}hAnsi", "Cambria Math")
    sz = etree.SubElement(w_rpr, f"{{{W_NS}}}sz")
    sz.set(f"{{{W_NS}}}val", "28")
    t = etree.SubElement(r, f"{{{OMML_NS}}}t")
    if text.startswith(" ") or text.endswith(" "):
        t.set(f"{{{OMML_NS}}}space" if False else qn("xml:space"), "preserve")
    t.text = text
    return r


def _build_nary_omml(
    op_char: str,
    sub_node: etree._Element | None,
    sup_node: etree._Element | None,
    body_nodes: list[etree._Element],
    display_mode: bool,
) -> etree._Element:
    nary = _omml_el("nary")
    pr = etree.SubElement(nary, f"{{{OMML_NS}}}naryPr")
    chr_el = etree.SubElement(pr, f"{{{OMML_NS}}}chr")
    chr_el.set(f"{{{OMML_NS}}}val", op_char)
    lim_loc = etree.SubElement(pr, f"{{{OMML_NS}}}limLoc")
    lim_loc.set(f"{{{OMML_NS}}}val", "undOvr" if display_mode else "subSup")

    sub_els = _convert_mathml_node(sub_node, display_mode) if sub_node is not None else []
    sup_els = _convert_mathml_node(sup_node, display_mode) if sup_node is not None else []
    if not sub_els:
        hide_sub = etree.SubElement(pr, f"{{{OMML_NS}}}subHide")
        hide_sub.set(f"{{{OMML_NS}}}val", "1")
    if not sup_els:
        hide_sup = etree.SubElement(pr, f"{{{OMML_NS}}}supHide")
        hide_sup.set(f"{{{OMML_NS}}}val", "1")

    sub_el = etree.SubElement(nary, f"{{{OMML_NS}}}sub")
    for el in sub_els:
        sub_el.append(el)
    sup_el = etree.SubElement(nary, f"{{{OMML_NS}}}sup")
    for el in sup_els:
        sup_el.append(el)

    e_el = etree.SubElement(nary, f"{{{OMML_NS}}}e")
    converted_body = _convert_mathml_children(body_nodes, display_mode) if body_nodes else []
    if converted_body:
        for el in converted_body:
            e_el.append(el)
    else:
        e_el.append(_omml_r("\u200b"))
    return nary


def _extract_nary_spec(
    node: etree._Element,
) -> tuple[str, etree._Element | None, etree._Element | None] | None:
    local = etree.QName(node).localname
    children = list(node)
    if not children:
        return None
    base_txt = "".join(children[0].itertext()).strip()
    if base_txt not in _NARY_OPS:
        return None
    if local in ("munder", "msub"):
        return (base_txt, children[1] if len(children) >= 2 else None, None)
    if local in ("mover", "msup"):
        return (base_txt, None, children[1] if len(children) >= 2 else None)
    if local in ("munderover", "msubsup"):
        return (
            base_txt,
            children[1] if len(children) >= 2 else None,
            children[2] if len(children) >= 3 else None,
        )
    return None


def _convert_mathml_children(
    children: list[etree._Element],
    display_mode: bool = False,
) -> list[etree._Element]:
    out: list[etree._Element] = []
    idx = 0
    n = len(children)

    while idx < n:
        child = children[idx]
        local = etree.QName(child).localname

        # Pair matching stretchy delimiter <mo>(</mo> ... <mo>)</mo> inside flat <mrow>
        if local == "mo":
            mo_txt = "".join(child.itertext()).strip()
            expected_close = _OPEN_CLOSE_DELIMS.get(mo_txt)
            if expected_close:
                depth = 1
                j = idx + 1
                match_idx = -1
                while j < n:
                    j_local = etree.QName(children[j]).localname
                    if j_local == "mo":
                        j_txt = "".join(children[j].itertext()).strip()
                        if j_txt == mo_txt:
                            depth += 1
                        elif j_txt == expected_close:
                            depth -= 1
                            if depth == 0:
                                match_idx = j
                                break
                    j += 1
                if match_idx != -1:
                    d = _omml_el("d")
                    pr = etree.SubElement(d, f"{{{OMML_NS}}}dPr")
                    beg = etree.SubElement(pr, f"{{{OMML_NS}}}begChr")
                    beg.set(f"{{{OMML_NS}}}val", mo_txt)
                    end = etree.SubElement(pr, f"{{{OMML_NS}}}endChr")
                    end.set(f"{{{OMML_NS}}}val", expected_close)
                    e = etree.SubElement(d, f"{{{OMML_NS}}}e")
                    inner_els = _convert_mathml_children(children[idx + 1 : match_idx], display_mode)
                    for el in (inner_els or [_omml_r("\u200b")]):
                        e.append(el)
                    out.append(d)
                    idx = match_idx + 1
                    continue

        # Capture the operand expression for n-ary operators (\sum, \int, \prod)
        nary_spec = _extract_nary_spec(child)
        if nary_spec is not None:
            op_char, sub_node, sup_node = nary_spec
            j = idx + 1
            paren_depth = 0
            while j < n:
                j_local = etree.QName(children[j]).localname
                if j_local == "mo":
                    j_txt = "".join(children[j].itertext()).strip()
                    if j_txt in _OPEN_CLOSE_DELIMS:
                        paren_depth += 1
                    elif j_txt in _OPEN_CLOSE_DELIMS.values():
                        if paren_depth == 0:
                            break
                        paren_depth -= 1
                    elif paren_depth == 0 and j_txt in _BINARY_BREAK_OPS:
                        break
                j += 1
            out.append(_build_nary_omml(op_char, sub_node, sup_node, children[idx + 1 : j], display_mode))
            idx = j
            continue

        out.extend(_convert_mathml_node(child, display_mode))
        idx += 1

    return out


def _convert_mathml_node(node: etree._Element, display_mode: bool = False) -> list[etree._Element]:
    local = etree.QName(node).localname
    if local in ("math", "mrow", "mstyle", "mpadded"):
        return _convert_mathml_children(list(node), display_mode)

    if local == "mspace":
        return [_omml_r(" ")]

    if local in ("mi", "mn", "mo", "mtext", "ms"):
        txt = "".join(node.itertext())
        if local == "mtext":
            return [_omml_r(txt or "\u200b", italic=False, normal_text=True)]
        is_single_var = local == "mi" and len(txt.strip()) == 1 and txt.strip().isalpha()
        return [_omml_r(txt, italic=is_single_var)]

    if local == "mfrac":
        children = list(node)
        if len(children) >= 2:
            f = _omml_el("f")
            f_pr = etree.SubElement(f, f"{{{OMML_NS}}}fPr")
            ftype = etree.SubElement(f_pr, f"{{{OMML_NS}}}type")
            ftype.set(f"{{{OMML_NS}}}val", "bar")
            num = etree.SubElement(f, f"{{{OMML_NS}}}num")
            den = etree.SubElement(f, f"{{{OMML_NS}}}den")
            num_els = _convert_mathml_node(children[0], display_mode) or [_omml_r("\u200b")]
            den_els = _convert_mathml_node(children[1], display_mode) or [_omml_r("\u200b")]
            for el in num_els:
                num.append(el)
            for el in den_els:
                den.append(el)
            return [f]

    if local == "msup":
        nary_spec = _extract_nary_spec(node)
        if nary_spec is not None:
            return [_build_nary_omml(nary_spec[0], nary_spec[1], nary_spec[2], [], display_mode)]
        children = list(node)
        if len(children) >= 2:
            s_sup = _omml_el("sSup")
            etree.SubElement(s_sup, f"{{{OMML_NS}}}sSupPr")
            e = etree.SubElement(s_sup, f"{{{OMML_NS}}}e")
            sup = etree.SubElement(s_sup, f"{{{OMML_NS}}}sup")
            for el in (_convert_mathml_node(children[0], display_mode) or [_omml_r("\u200b")]):
                e.append(el)
            for el in (_convert_mathml_node(children[1], display_mode) or [_omml_r("\u200b")]):
                sup.append(el)
            return [s_sup]

    if local == "msub":
        nary_spec = _extract_nary_spec(node)
        if nary_spec is not None:
            return [_build_nary_omml(nary_spec[0], nary_spec[1], nary_spec[2], [], display_mode)]
        children = list(node)
        if len(children) >= 2:
            s_sub = _omml_el("sSub")
            etree.SubElement(s_sub, f"{{{OMML_NS}}}sSubPr")
            e = etree.SubElement(s_sub, f"{{{OMML_NS}}}e")
            sub = etree.SubElement(s_sub, f"{{{OMML_NS}}}sub")
            for el in (_convert_mathml_node(children[0], display_mode) or [_omml_r("\u200b")]):
                e.append(el)
            for el in (_convert_mathml_node(children[1], display_mode) or [_omml_r("\u200b")]):
                sub.append(el)
            return [s_sub]

    if local == "msubsup":
        nary_spec = _extract_nary_spec(node)
        if nary_spec is not None:
            return [_build_nary_omml(nary_spec[0], nary_spec[1], nary_spec[2], [], display_mode)]
        children = list(node)
        if len(children) >= 3:
            s = _omml_el("sSubSup")
            etree.SubElement(s, f"{{{OMML_NS}}}sSubSupPr")
            e = etree.SubElement(s, f"{{{OMML_NS}}}e")
            sub = etree.SubElement(s, f"{{{OMML_NS}}}sub")
            sup = etree.SubElement(s, f"{{{OMML_NS}}}sup")
            for el in (_convert_mathml_node(children[0], display_mode) or [_omml_r("\u200b")]):
                e.append(el)
            for el in (_convert_mathml_node(children[1], display_mode) or [_omml_r("\u200b")]):
                sub.append(el)
            for el in (_convert_mathml_node(children[2], display_mode) or [_omml_r("\u200b")]):
                sup.append(el)
            return [s]

    if local in ("munder", "mover", "munderover"):
        nary_spec = _extract_nary_spec(node)
        if nary_spec is not None:
            return [_build_nary_omml(nary_spec[0], nary_spec[1], nary_spec[2], [], display_mode)]
        children = list(node)
        if local == "mover" and len(children) >= 2:
            accent_txt = "".join(children[1].itertext()).strip()
            if accent_txt in _ACCENT_CHARS:
                acc = _omml_el("acc")
                pr = etree.SubElement(acc, f"{{{OMML_NS}}}accPr")
                chr_el = etree.SubElement(pr, f"{{{OMML_NS}}}chr")
                chr_el.set(f"{{{OMML_NS}}}val", accent_txt)
                e = etree.SubElement(acc, f"{{{OMML_NS}}}e")
                for el in (_convert_mathml_node(children[0], display_mode) or [_omml_r("\u200b")]):
                    e.append(el)
                return [acc]
            lim_upp = _omml_el("limUpp")
            e = etree.SubElement(lim_upp, f"{{{OMML_NS}}}e")
            lim = etree.SubElement(lim_upp, f"{{{OMML_NS}}}lim")
            for el in (_convert_mathml_node(children[0], display_mode) or [_omml_r("\u200b")]):
                e.append(el)
            for el in (_convert_mathml_node(children[1], display_mode) or [_omml_r("\u200b")]):
                lim.append(el)
            return [lim_upp]
        if local == "munder" and len(children) >= 2:
            lim_low = _omml_el("limLow")
            e = etree.SubElement(lim_low, f"{{{OMML_NS}}}e")
            lim = etree.SubElement(lim_low, f"{{{OMML_NS}}}lim")
            for el in (_convert_mathml_node(children[0], display_mode) or [_omml_r("\u200b")]):
                e.append(el)
            for el in (_convert_mathml_node(children[1], display_mode) or [_omml_r("\u200b")]):
                lim.append(el)
            return [lim_low]
        return _convert_mathml_children(children, display_mode)

    if local == "msqrt":
        rad = _omml_el("rad")
        pr = etree.SubElement(rad, f"{{{OMML_NS}}}radPr")
        deg_hide = etree.SubElement(pr, f"{{{OMML_NS}}}degHide")
        deg_hide.set(f"{{{OMML_NS}}}val", "1")
        etree.SubElement(rad, f"{{{OMML_NS}}}deg")
        e = etree.SubElement(rad, f"{{{OMML_NS}}}e")
        for el in (_convert_mathml_children(list(node), display_mode) or [_omml_r("\u200b")]):
            e.append(el)
        return [rad]

    if local == "mroot":
        children = list(node)
        if len(children) >= 2:
            rad = _omml_el("rad")
            etree.SubElement(rad, f"{{{OMML_NS}}}radPr")
            deg = etree.SubElement(rad, f"{{{OMML_NS}}}deg")
            e = etree.SubElement(rad, f"{{{OMML_NS}}}e")
            for el in (_convert_mathml_node(children[1], display_mode) or [_omml_r("\u200b")]):
                deg.append(el)
            for el in (_convert_mathml_node(children[0], display_mode) or [_omml_r("\u200b")]):
                e.append(el)
            return [rad]

    if local == "mfenced":
        d = _omml_el("d")
        pr = etree.SubElement(d, f"{{{OMML_NS}}}dPr")
        beg = etree.SubElement(pr, f"{{{OMML_NS}}}begChr")
        beg.set(f"{{{OMML_NS}}}val", node.get("open", "("))
        end = etree.SubElement(pr, f"{{{OMML_NS}}}endChr")
        end.set(f"{{{OMML_NS}}}val", node.get("close", ")"))
        e = etree.SubElement(d, f"{{{OMML_NS}}}e")
        for el in (_convert_mathml_children(list(node), display_mode) or [_omml_r("\u200b")]):
            e.append(el)
        return [d]

    if local == "mtable":
        m_el = _omml_el("m")
        etree.SubElement(m_el, f"{{{OMML_NS}}}mPr")
        for row_node in node:
            if etree.QName(row_node).localname != "mtr":
                continue
            mr = etree.SubElement(m_el, f"{{{OMML_NS}}}mr")
            for cell_node in row_node:
                e = etree.SubElement(mr, f"{{{OMML_NS}}}e")
                for el in (_convert_mathml_children(list(cell_node), display_mode) or [_omml_r("\u200b")]):
                    e.append(el)
        return [m_el]

    return _convert_mathml_children(list(node), display_mode)


def _mathml_to_omml_element(mathml_str: str, display_mode: bool = False) -> etree._Element | None:
    try:
        root = etree.fromstring(mathml_str.encode("utf-8"))
        omath = _omml_el("oMath")
        for el in _convert_mathml_node(root, display_mode=display_mode):
            omath.append(el)
        if display_mode:
            omath_para = _omml_el("oMathPara")
            omath_para.append(omath)
            return omath_para
        return omath
    except Exception:
        return None


def _sanitize_latex_input(raw: str) -> str:
    cleaned = (raw or "").strip()
    if not cleaned:
        return ""
    cleaned = re.sub(r"\\begin\{(?:equation|align|gather|multline)\*?\}", "", cleaned, flags=re.IGNORECASE)
    cleaned = re.sub(r"\\end\{(?:equation|align|gather|multline)\*?\}", "", cleaned, flags=re.IGNORECASE)
    cleaned = re.sub(r"\\label\{[^}]*\}", "", cleaned)
    cleaned = re.sub(r"\\tag\*?\{[^}]*\}", "", cleaned)
    cleaned = cleaned.strip()
    if (
        (cleaned.startswith("$$") and cleaned.endswith("$$") and len(cleaned) >= 4)
        or (cleaned.startswith(r"\[") and cleaned.endswith(r"\]") and len(cleaned) >= 4)
    ):
        cleaned = cleaned[2:-2].strip()
    elif cleaned.startswith("$") and cleaned.endswith("$") and len(cleaned) >= 2:
        cleaned = cleaned[1:-1].strip()
    return re.sub(r"\s*\n+\s*", " ", cleaned).strip()


def _latex_to_omml_element(latex: str, display_mode: bool = False) -> etree._Element | None:
    try:
        cleaned = _sanitize_latex_input(latex)
        if not cleaned:
            return None
        mathml_str = latex_to_mathml(cleaned)
        return _mathml_to_omml_element(mathml_str, display_mode=display_mode)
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
    """Render Samara University title page strictly matching STO 02068410-004-2018 Appendix A / VKR."""
    ministry = title_cfg.get("ministry") or "МИНИСТЕРСТВО НАУКИ И ВЫСШЕГО ОБРАЗОВАНИЯ РОССИЙСКОЙ ФЕДЕРАЦИИ"
    university = title_cfg.get("university") or (
        "ФЕДЕРАЛЬНОЕ ГОСУДАРСТВЕННОЕ АВТОНОМНОЕ ОБРАЗОВАТЕЛЬНОЕ УЧРЕЖДЕНИЕ ВЫСШЕГО ОБРАЗОВАНИЯ\n"
        "«САМАРСКИЙ НАЦИОНАЛЬНЫЙ ИССЛЕДОВАТЕЛЬСКИЙ УНИВЕРСИТЕТ ИМЕНИ АКАДЕМИКА С. П. КОРОЛЕВА»\n"
        "(Самарский университет)"
    )
    model = build_title_render_model(title_cfg)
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

    for line in [model["institute"], model["faculty"], " " if model["needs_faculty_spacer"] else "", model["department"]]:
        if line:
            p = doc.add_paragraph()
            p.alignment = WD_ALIGN_PARAGRAPH.CENTER
            p.paragraph_format.first_line_indent = Cm(0)
            p.paragraph_format.line_spacing = 1.15
            p.paragraph_format.space_after = Pt(2)
            _add_styled_run(p, line.strip() or " ", size_pt=12)

    spacer = doc.add_paragraph()
    spacer.paragraph_format.space_before = Pt(36)

    p_wt = doc.add_paragraph()
    p_wt.alignment = WD_ALIGN_PARAGRAPH.CENTER
    p_wt.paragraph_format.first_line_indent = Cm(0)
    p_wt.paragraph_format.space_after = Pt(14)
    _add_styled_run(p_wt, model["work_type"], size_pt=14, bold=False)

    p_topic = doc.add_paragraph()
    p_topic.alignment = WD_ALIGN_PARAGRAPH.CENTER
    p_topic.paragraph_format.first_line_indent = Cm(0)
    p_topic.paragraph_format.space_after = Pt(14)
    _add_styled_run(p_topic, model["topic_text"], size_pt=14, bold=True)

    for sub in model["subtitle_lines"]:
        p_sub = doc.add_paragraph()
        p_sub.alignment = WD_ALIGN_PARAGRAPH.CENTER
        p_sub.paragraph_format.first_line_indent = Cm(0)
        p_sub.paragraph_format.line_spacing = 1.15
        p_sub.paragraph_format.space_after = Pt(2)
        _add_styled_run(p_sub, sub, size_pt=12)

    spacer2 = doc.add_paragraph()
    spacer2.paragraph_format.space_before = Pt(42)

    sig_rows: list[tuple[str, str]] = model["sig_rows"]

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


def _estimate_table_row_lines(row: list[str], col_count: int) -> float:
    safe_cols = max(1, col_count)
    chars_per_cell_line = max(14, 72 // safe_cols)
    max_wrapped = 1
    for cell in row:
        length = len((cell or "").strip())
        if length > chars_per_cell_line:
            max_wrapped = max(max_wrapped, math.ceil(length / chars_per_cell_line))
    return 1.5 if max_wrapped == 1 else max_wrapped * 1.15


def _split_table_rows_for_docx(
    rows: list[list[str]],
    col_count: int,
    max_lines: float = 28.5,
) -> list[list[list[str]]]:
    if not rows:
        return [[]]
    chunks: list[list[list[str]]] = []
    current_chunk: list[list[str]] = []
    used_lines = 0.0
    for row in rows:
        row_lines = _estimate_table_row_lines(row, col_count)
        if current_chunk and used_lines + row_lines > max_lines:
            chunks.append(current_chunk)
            current_chunk = [row]
            used_lines = row_lines
        else:
            current_chunk.append(row)
            used_lines += row_lines
    if current_chunk:
        chunks.append(current_chunk)
    return chunks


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
        col_count = max(len(blk.get("headers", [])), 1)
        return 2 + sum(_estimate_table_row_lines(r, col_count) for r in blk.get("rows", []))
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


def _enable_update_fields(doc: Document) -> None:
    """Ask Word and LibreOffice to update fields (such as TOC page numbers) on open."""
    settings_el = doc.settings.element
    existing = settings_el.find(qn("w:updateFields"))
    if existing is None:
        uf = OxmlElement("w:updateFields")
        uf.set(qn("w:val"), "true")
        settings_el.append(uf)
    else:
        existing.set(qn("w:val"), "true")


def _set_style_fonts(
    style,
    font_name: str = "Times New Roman",
    size_pt: float = 14,
    bold: bool = False,
    italic: bool = False,
    all_caps: bool = False,
) -> None:
    style.font.name = font_name
    style.font.size = Pt(size_pt)
    style.font.color.rgb = RGBColor(0, 0, 0)
    style.font.bold = bold
    style.font.italic = italic
    r_pr = style.element.get_or_add_rPr()
    r_fonts = r_pr.find(qn("w:rFonts"))
    if r_fonts is None:
        r_fonts = OxmlElement("w:rFonts")
        r_pr.insert(0, r_fonts)
    for attr in ("w:ascii", "w:hAnsi", "w:cs", "w:eastAsia"):
        r_fonts.set(qn(attr), font_name)
    caps = r_pr.find(qn("w:caps"))
    if all_caps:
        if caps is None:
            caps = OxmlElement("w:caps")
            r_pr.append(caps)
        caps.set(qn("w:val"), "true")
    elif caps is not None:
        r_pr.remove(caps)


def _set_style_outline_lvl(style, level: int | None) -> None:
    p_pr = style.element.get_or_add_pPr()
    existing = p_pr.find(qn("w:outlineLvl"))
    if level is None:
        if existing is not None:
            p_pr.remove(existing)
        return
    if existing is None:
        existing = OxmlElement("w:outlineLvl")
        p_pr.append(existing)
    existing.set(qn("w:val"), str(level))


def _get_or_create_paragraph_style(doc: Document, name: str, base_style_name: str = "Normal"):
    try:
        style = doc.styles[name]
    except KeyError:
        style = doc.styles.add_style(name, WD_STYLE_TYPE.PARAGRAPH)
    if name != base_style_name:
        try:
            style.base_style = doc.styles[base_style_name]
        except KeyError:
            pass
    return style


def _register_sto_styles(doc: Document) -> None:
    """Register and configure explicit STO SGAU paragraph and TOC styles."""
    normal = _get_or_create_paragraph_style(doc, "Normal", "Normal")
    _set_style_fonts(normal, size_pt=14, bold=False, italic=False, all_caps=False)
    normal.paragraph_format.alignment = WD_ALIGN_PARAGRAPH.JUSTIFY
    normal.paragraph_format.first_line_indent = Cm(1.25)
    normal.paragraph_format.line_spacing = 1.5
    normal.paragraph_format.space_before = Pt(0)
    normal.paragraph_format.space_after = Pt(0)

    heading_specs = [
        ("Heading 1", 0, Pt(0), Pt(9)),
        ("Heading 2", 1, Pt(12), Pt(9)),
        ("Heading 3", 2, Pt(10), Pt(7)),
    ]
    for h_name, out_lvl, sp_before, sp_after in heading_specs:
        h_style = _get_or_create_paragraph_style(doc, h_name, "Normal")
        _set_style_fonts(h_style, size_pt=14, bold=True)
        _set_style_outline_lvl(h_style, out_lvl)
        h_style.paragraph_format.alignment = WD_ALIGN_PARAGRAPH.LEFT
        h_style.paragraph_format.first_line_indent = Cm(1.25)
        h_style.paragraph_format.line_spacing = 1.5
        h_style.paragraph_format.space_before = sp_before
        h_style.paragraph_format.space_after = sp_after
        h_style.paragraph_format.keep_with_next = True

    s_hdr = _get_or_create_paragraph_style(doc, "STO Structural Heading", "Normal")
    _set_style_fonts(s_hdr, size_pt=14, bold=True, all_caps=True)
    _set_style_outline_lvl(s_hdr, 0)
    s_hdr.paragraph_format.alignment = WD_ALIGN_PARAGRAPH.CENTER
    s_hdr.paragraph_format.first_line_indent = Cm(0)
    s_hdr.paragraph_format.line_spacing = 1.5
    s_hdr.paragraph_format.space_before = Pt(0)
    s_hdr.paragraph_format.space_after = Pt(12)
    s_hdr.paragraph_format.keep_with_next = True

    s_notoc = _get_or_create_paragraph_style(doc, "STO Structural NoTOC", "Normal")
    _set_style_fonts(s_notoc, size_pt=14, bold=True, all_caps=True)
    _set_style_outline_lvl(s_notoc, None)
    s_notoc.paragraph_format.alignment = WD_ALIGN_PARAGRAPH.CENTER
    s_notoc.paragraph_format.first_line_indent = Cm(0)
    s_notoc.paragraph_format.line_spacing = 1.5
    s_notoc.paragraph_format.space_before = Pt(0)
    s_notoc.paragraph_format.space_after = Pt(12)
    s_notoc.paragraph_format.keep_with_next = True

    s_list = _get_or_create_paragraph_style(doc, "STO List Item", "Normal")
    _set_style_fonts(s_list, size_pt=14)
    s_list.paragraph_format.alignment = WD_ALIGN_PARAGRAPH.JUSTIFY
    s_list.paragraph_format.first_line_indent = Cm(1.25)
    s_list.paragraph_format.line_spacing = 1.5
    s_list.paragraph_format.space_after = Pt(0)

    s_tcap = _get_or_create_paragraph_style(doc, "STO Table Caption", "Normal")
    _set_style_fonts(s_tcap, size_pt=14)
    s_tcap.paragraph_format.alignment = WD_ALIGN_PARAGRAPH.LEFT
    s_tcap.paragraph_format.first_line_indent = Cm(0)
    s_tcap.paragraph_format.line_spacing = 1.5
    s_tcap.paragraph_format.space_before = Pt(8)
    s_tcap.paragraph_format.space_after = Pt(4)
    s_tcap.paragraph_format.keep_with_next = True

    s_fcap = _get_or_create_paragraph_style(doc, "STO Figure Caption", "Normal")
    _set_style_fonts(s_fcap, size_pt=14)
    s_fcap.paragraph_format.alignment = WD_ALIGN_PARAGRAPH.CENTER
    s_fcap.paragraph_format.first_line_indent = Cm(0)
    s_fcap.paragraph_format.line_spacing = 1.5
    s_fcap.paragraph_format.space_before = Pt(4)
    s_fcap.paragraph_format.space_after = Pt(12)

    s_tbl = _get_or_create_paragraph_style(doc, "STO Table Text", "Normal")
    _set_style_fonts(s_tbl, size_pt=12)
    s_tbl.paragraph_format.alignment = WD_ALIGN_PARAGRAPH.LEFT
    s_tbl.paragraph_format.first_line_indent = Cm(0)
    s_tbl.paragraph_format.line_spacing = 1.15
    s_tbl.paragraph_format.space_before = Pt(2)
    s_tbl.paragraph_format.space_after = Pt(2)

    s_frm = _get_or_create_paragraph_style(doc, "STO Formula", "Normal")
    _set_style_fonts(s_frm, size_pt=14)
    s_frm.paragraph_format.alignment = WD_ALIGN_PARAGRAPH.CENTER
    s_frm.paragraph_format.first_line_indent = Cm(0)
    s_frm.paragraph_format.line_spacing = 1.5
    s_frm.paragraph_format.space_before = Pt(6)
    s_frm.paragraph_format.space_after = Pt(6)

    s_fexp = _get_or_create_paragraph_style(doc, "STO Formula Explanation", "Normal")
    _set_style_fonts(s_fexp, size_pt=14)
    s_fexp.paragraph_format.alignment = WD_ALIGN_PARAGRAPH.JUSTIFY
    s_fexp.paragraph_format.first_line_indent = Cm(0)
    s_fexp.paragraph_format.line_spacing = 1.5
    s_fexp.paragraph_format.space_after = Pt(0)

    s_bib = _get_or_create_paragraph_style(doc, "STO Bibliography Item", "Normal")
    _set_style_fonts(s_bib, size_pt=14)
    s_bib.paragraph_format.alignment = WD_ALIGN_PARAGRAPH.JUSTIFY
    s_bib.paragraph_format.first_line_indent = Cm(1.25)
    s_bib.paragraph_format.line_spacing = 1.5
    s_bib.paragraph_format.space_after = Pt(0)

    for lvl in (1, 2, 3):
        toc_style = _get_or_create_paragraph_style(doc, f"TOC {lvl}", "Normal")
        toc_style.style_id = f"TOC{lvl}"
        _set_style_fonts(toc_style, size_pt=14)
        toc_style.paragraph_format.alignment = WD_ALIGN_PARAGRAPH.LEFT
        toc_style.paragraph_format.first_line_indent = Cm(0)
        toc_style.paragraph_format.left_indent = Cm(0 if lvl == 1 else (0.5 if lvl == 2 else 1.0))
        toc_style.paragraph_format.line_spacing = 1.15
        toc_style.paragraph_format.space_after = Pt(3)
        toc_style.paragraph_format.tab_stops.clear_all()
        toc_style.paragraph_format.tab_stops.add_tab_stop(Mm(165), WD_TAB_ALIGNMENT.RIGHT, WD_TAB_LEADER.DOTS)


def _collect_toc_entries(blocks: list[dict[str, Any]], title_enabled: bool) -> list[dict[str, Any]]:
    """Collect TOC entries in document order (post-TOC headings, implicit bibliography, appendices)."""
    page_num = 2 if title_enabled else 1
    used_lines = 0.0
    first_content = True
    heading_count = sum(1 for blk in blocks if blk["type"] == "heading")
    toc_indices = [i for i, blk in enumerate(blocks) if blk["type"] == "toc"]
    toc_idx = toc_indices[0] if toc_indices else -1
    entries: list[dict[str, Any]] = []

    for idx, blk in enumerate(blocks):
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

        if toc_idx < 0 or idx > toc_idx:
            if btype == "heading":
                if not is_excluded_from_toc(blk["text"]):
                    title = (
                        format_toc_title(blk["text"], True)
                        if blk["is_structural"]
                        else (
                            f"{blk['number']} {normalize_dashes(format_toc_title(blk['text'], False))}"
                            if blk.get("number")
                            else normalize_dashes(format_toc_title(blk["text"], False))
                        )
                    )
                    entries.append(
                        {
                            "title": title,
                            "level": min(max(int(blk["level"]), 1), 3),
                            "page": page_num,
                        }
                    )
            elif btype == "bibliography" and not blk.get("heading_already_rendered"):
                entries.append(
                    {
                        "title": "Список использованных источников",
                        "level": 1,
                        "page": page_num,
                    }
                )
            elif btype == "appendix":
                ttl = blk.get("title", "").strip()
                label = normalize_dashes(
                    f"Приложение {blk['letter']}. {ttl}" if ttl else f"Приложение {blk['letter']}"
                )
                entries.append(
                    {
                        "title": label,
                        "level": 1,
                        "page": page_num,
                    }
                )

        used_lines += _estimate_block_lines(blk, heading_count)
        if used_lines > PAGE_CAPACITY_LINES:
            overflow_pages = max(0, math.ceil(used_lines / PAGE_CAPACITY_LINES) - 1)
            page_num += overflow_pages
            used_lines -= overflow_pages * PAGE_CAPACITY_LINES

    return entries


def _append_toc_sdt_field(doc: Document, entries: list[dict[str, Any]]) -> None:
    """Append an OOXML Table of Contents SDT containing a real TOC field and cached rows."""
    sdt = OxmlElement("w:sdt")
    sdt_pr = OxmlElement("w:sdtPr")
    doc_part = OxmlElement("w:docPartObj")
    gallery = OxmlElement("w:docPartGallery")
    gallery.set(qn("w:val"), "Table of Contents")
    doc_part.append(gallery)
    doc_part.append(OxmlElement("w:docPartUnique"))
    sdt_pr.append(doc_part)
    sdt.append(sdt_pr)

    sdt_content = OxmlElement("w:sdtContent")
    sdt.append(sdt_content)

    body_el = doc._body._body
    sect_pr = body_el.find(qn("w:sectPr"))
    if sect_pr is not None:
        sect_pr.addprevious(sdt)
    else:
        body_el.append(sdt)

    def make_toc_paragraph(level: int):
        lvl = min(max(level, 1), 3)
        p = doc.add_paragraph(style=f"TOC {lvl}")
        p.alignment = WD_ALIGN_PARAGRAPH.LEFT
        p.paragraph_format.first_line_indent = Cm(0)
        p.paragraph_format.left_indent = Cm(0 if lvl == 1 else (0.5 if lvl == 2 else 1.0))
        p.paragraph_format.line_spacing = 1.15
        p.paragraph_format.space_after = Pt(3)
        p.paragraph_format.tab_stops.clear_all()
        p.paragraph_format.tab_stops.add_tab_stop(Mm(165), WD_TAB_ALIGNMENT.RIGHT, WD_TAB_LEADER.DOTS)
        p._p.getparent().remove(p._p)
        sdt_content.append(p._p)
        return p

    def append_field_begin_runs(p) -> None:
        r_begin = p.add_run()
        r_begin.font.name = "Times New Roman"
        r_begin.font.size = Pt(14)
        fld_begin = OxmlElement("w:fldChar")
        fld_begin.set(qn("w:fldCharType"), "begin")
        fld_begin.set(qn("w:dirty"), "true")
        r_begin._r.append(fld_begin)

        r_instr = p.add_run()
        r_instr.font.name = "Times New Roman"
        r_instr.font.size = Pt(14)
        instr = OxmlElement("w:instrText")
        instr.set(qn("xml:space"), "preserve")
        instr.text = ' TOC \\o "1-3" \\h \\z \\u '
        r_instr._r.append(instr)

        r_sep = p.add_run()
        r_sep.font.name = "Times New Roman"
        r_sep.font.size = Pt(14)
        fld_sep = OxmlElement("w:fldChar")
        fld_sep.set(qn("w:fldCharType"), "separate")
        r_sep._r.append(fld_sep)

    def append_field_end_run(p) -> None:
        r_end = p.add_run()
        r_end.font.name = "Times New Roman"
        r_end.font.size = Pt(14)
        fld_end = OxmlElement("w:fldChar")
        fld_end.set(qn("w:fldCharType"), "end")
        r_end._r.append(fld_end)

    if not entries:
        p_empty = make_toc_paragraph(1)
        append_field_begin_runs(p_empty)
        _add_styled_run(p_empty, "Обновите поле оглавления (F9)", size_pt=14)
        append_field_end_run(p_empty)
        return

    for idx, entry in enumerate(entries):
        p_row = make_toc_paragraph(int(entry.get("level", 1)))
        if idx == 0:
            append_field_begin_runs(p_row)
        _add_styled_run(p_row, entry["title"], size_pt=14)
        r_tab = p_row.add_run()
        r_tab.font.name = "Times New Roman"
        r_tab.font.size = Pt(14)
        r_tab.add_tab()
        _add_styled_run(p_row, str(entry["page"]), size_pt=14)
        if idx == len(entries) - 1:
            append_field_end_run(p_row)


def _append_body_blocks(
    doc: Document,
    parsed,
    assets_map: dict[str, Path],
    title_enabled: bool,
) -> None:
    """Append STO SGAU formatted body blocks into doc."""
    first_content_block = True
    toc_indices = [i for i, b in enumerate(parsed.blocks) if b["type"] == "toc"]
    toc_idx = toc_indices[0] if toc_indices else -1

    def ensure_page_break() -> None:
        nonlocal first_content_block
        if first_content_block:
            if title_enabled:
                doc.add_page_break()
            first_content_block = False
        else:
            doc.add_page_break()

    for block_idx, block in enumerate(parsed.blocks):
        btype = block["type"]

        if btype == "toc":
            ensure_page_break()
            p_t = doc.add_paragraph(style="STO Structural NoTOC")
            p_t.alignment = WD_ALIGN_PARAGRAPH.CENTER
            p_t.paragraph_format.first_line_indent = Cm(0)
            p_t.paragraph_format.space_after = Pt(12)
            _add_styled_run(p_t, "Содержание", size_pt=14, bold=True)

            toc_entries = _collect_toc_entries(parsed.blocks, title_enabled)
            _append_toc_sdt_field(doc, toc_entries)
            continue

        if btype == "heading":
            if block["level"] == 1 or block["is_structural"]:
                ensure_page_break()
            else:
                first_content_block = False

            excluded_from_toc = is_excluded_from_toc(block["text"]) or (toc_idx >= 0 and block_idx < toc_idx)

            if block["is_structural"]:
                style_name = "STO Structural NoTOC" if excluded_from_toc else "STO Structural Heading"
                p = doc.add_paragraph(style=style_name)
                p.alignment = WD_ALIGN_PARAGRAPH.CENTER
                p.paragraph_format.first_line_indent = Cm(0)
                p.paragraph_format.line_spacing = 1.5
                p.paragraph_format.space_before = Pt(0)
                p.paragraph_format.space_after = Pt(12)
                p.paragraph_format.keep_with_next = True
                _add_styled_run(p, format_toc_title(block["text"], True), size_pt=14, bold=True)
            else:
                lvl = min(max(int(block["level"]), 1), 3)
                style_name = "Normal" if excluded_from_toc else f"Heading {lvl}"
                p = doc.add_paragraph(style=style_name)
                p.alignment = WD_ALIGN_PARAGRAPH.LEFT
                p.paragraph_format.first_line_indent = Cm(1.25)
                p.paragraph_format.line_spacing = 1.5
                p.paragraph_format.space_before = Pt(0 if lvl == 1 else (12 if lvl == 2 else 10))
                p.paragraph_format.space_after = Pt(9 if lvl < 3 else 7)
                p.paragraph_format.keep_with_next = True
                clean_title = normalize_dashes(format_toc_title(block["text"], False))
                heading_label = f"{block['number']} {clean_title}" if block["number"] else clean_title
                _add_styled_run(p, heading_label, size_pt=14, bold=True)
            continue

        if btype == "paragraph":
            first_content_block = False
            is_explanation = bool(block.get("is_formula_explanation"))
            p = doc.add_paragraph(
                style="STO Formula Explanation" if is_explanation else "Normal"
            )
            p.alignment = WD_ALIGN_PARAGRAPH.JUSTIFY
            p.paragraph_format.first_line_indent = Cm(0 if is_explanation else 1.25)
            p.paragraph_format.line_spacing = 1.5
            p.paragraph_format.space_after = Pt(0)
            para_text = (
                format_formula_explanation(block["text"])
                if is_explanation
                else block["text"]
            )
            _add_formatted_inline(p, para_text, parsed.citation_map, size_pt=14)
            continue

        if btype == "list":
            first_content_block = False
            for item in block["items"]:
                p = doc.add_paragraph(style="STO List Item")
                p.alignment = WD_ALIGN_PARAGRAPH.JUSTIFY
                extra_indent = item.indent_level * 0.6
                p.paragraph_format.left_indent = Cm(extra_indent)
                p.paragraph_format.first_line_indent = Cm(1.25)
                p.paragraph_format.line_spacing = 1.5
                p.paragraph_format.space_after = Pt(0)
                _add_styled_run(p, f"{normalize_dashes(item.prefix)} ", size_pt=14)
                _add_formatted_inline(p, item.text, parsed.citation_map, size_pt=14)
            continue

        if btype == "table":
            first_content_block = False
            headers = block["headers"]
            rows = block["rows"]
            col_count = max(len(headers), len(rows[0]) if rows else 0)
            if col_count == 0:
                continue

            tbl_font = block["font_size_pt"]
            widths = block["widths"]
            avail_mm = 165.0  # 210 - 30 - 15
            row_chunks = _split_table_rows_for_docx(rows, col_count)

            for chunk_idx, chunk_rows in enumerate(row_chunks):
                is_continuation = chunk_idx > 0
                # STO 6.2.4: left-aligned without paragraph indent above table
                p_cap = doc.add_paragraph(style="STO Table Caption")
                p_cap.alignment = WD_ALIGN_PARAGRAPH.LEFT
                p_cap.paragraph_format.first_line_indent = Cm(0)
                p_cap.paragraph_format.space_before = Pt(0 if is_continuation else 8)
                p_cap.paragraph_format.space_after = Pt(4)
                p_cap.paragraph_format.keep_with_next = True
                if is_continuation:
                    p_cap.paragraph_format.page_break_before = True

                cap_text = (
                    f"Продолжение таблицы {block['table_number']}"
                    if is_continuation
                    else normalize_dashes(
                        format_table_caption(
                            block["table_number"],
                            block["title"],
                            bool(block.get("title_explicit")),
                        )
                    )
                )
                _add_styled_run(p_cap, cap_text, size_pt=14)

                total_rows = (1 if headers else 0) + len(chunk_rows)
                tbl = doc.add_table(rows=total_rows, cols=col_count)
                tbl.alignment = WD_TABLE_ALIGNMENT.CENTER

                r_offset = 0
                if headers:
                    hdr_row = tbl.rows[0]
                    # Repeat header on page break and keep row intact
                    tr_pr = hdr_row._tr.get_or_add_trPr()
                    tr_pr.append(OxmlElement("w:tblHeader"))
                    tr_pr.append(OxmlElement("w:cantSplit"))
                    for c_idx in range(col_count):
                        cell = hdr_row.cells[c_idx]
                        _set_cell_borders(cell)
                        if c_idx < len(widths):
                            cell.width = Mm(avail_mm * (widths[c_idx] / 100.0))
                        cp = cell.paragraphs[0]
                        cp.style = doc.styles["STO Table Text"]
                        cp.alignment = WD_ALIGN_PARAGRAPH.CENTER
                        cp.paragraph_format.first_line_indent = Cm(0)
                        cp.paragraph_format.line_spacing = 1.15
                        raw_hdr = headers[c_idx] if c_idx < len(headers) else "-"
                        _add_styled_run(cp, normalize_dashes(raw_hdr), size_pt=tbl_font, bold=True)
                    r_offset = 1

                for r_idx, row_vals in enumerate(chunk_rows):
                    w_row = tbl.rows[r_idx + r_offset]
                    w_row._tr.get_or_add_trPr().append(OxmlElement("w:cantSplit"))
                    for c_idx in range(col_count):
                        cell = w_row.cells[c_idx]
                        _set_cell_borders(cell)
                        if c_idx < len(widths):
                            cell.width = Mm(avail_mm * (widths[c_idx] / 100.0))
                        cp = cell.paragraphs[0]
                        cp.style = doc.styles["STO Table Text"]
                        cp.alignment = WD_ALIGN_PARAGRAPH.LEFT
                        cp.paragraph_format.first_line_indent = Cm(0)
                        cp.paragraph_format.line_spacing = 1.15
                        val = row_vals[c_idx] if c_idx < len(row_vals) and row_vals[c_idx] else "-"
                        _add_styled_run(cp, normalize_dashes(val), size_pt=tbl_font)

            p_after = doc.add_paragraph(style="Normal")
            p_after.paragraph_format.first_line_indent = Cm(0)
            p_after.paragraph_format.space_after = Pt(6)
            continue

        if btype == "figure":
            first_content_block = False
            stream = _resolve_image_stream(block["src"], assets_map)
            p_img = doc.add_paragraph(style="Normal")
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
                _add_styled_run(p_img, f"[Изображение: {normalize_dashes(block['title'])}]", size_pt=12, italic=True)

            p_cap = doc.add_paragraph(style="STO Figure Caption")
            p_cap.alignment = WD_ALIGN_PARAGRAPH.CENTER
            p_cap.paragraph_format.first_line_indent = Cm(0)
            p_cap.paragraph_format.space_after = Pt(8)
            _add_styled_run(p_cap, normalize_dashes(f"Рисунок {block['figure_number']} – {block['title']}"), size_pt=14)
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
            p_mid.style = doc.styles["STO Formula"]
            p_mid.alignment = WD_ALIGN_PARAGRAPH.CENTER
            p_mid.paragraph_format.first_line_indent = Cm(0)
            p_mid.paragraph_format.space_before = Pt(6)
            p_mid.paragraph_format.space_after = Pt(6)
            omml = _latex_to_omml_element(block["latex"], display_mode=True)
            if omml is not None:
                p_mid._p.append(omml)
            else:
                _add_styled_run(p_mid, _latex_fallback_text(block["latex"]), size_pt=14, italic=True)

            p_num = c_right.paragraphs[0]
            p_num.alignment = WD_ALIGN_PARAGRAPH.RIGHT
            p_num.paragraph_format.first_line_indent = Cm(0)
            p_num.paragraph_format.space_before = Pt(6)
            p_num.paragraph_format.space_after = Pt(6)
            if block.get("formula_number"):
                _add_styled_run(p_num, f"({block['formula_number']})", size_pt=14)
            continue

        if btype == "bibliography":
            if block.get("heading_already_rendered"):
                first_content_block = False
            else:
                ensure_page_break()
                p_hdr = doc.add_paragraph(style="STO Structural Heading")
                p_hdr.alignment = WD_ALIGN_PARAGRAPH.CENTER
                p_hdr.paragraph_format.first_line_indent = Cm(0)
                p_hdr.paragraph_format.space_after = Pt(12)
                p_hdr.paragraph_format.keep_with_next = True
                _add_styled_run(p_hdr, "Список использованных источников", size_pt=14, bold=True)

            for idx, src in enumerate(block["sources"], start=1):
                p_item = doc.add_paragraph(style="STO Bibliography Item")
                p_item.alignment = WD_ALIGN_PARAGRAPH.JUSTIFY
                p_item.paragraph_format.first_line_indent = Cm(1.25)
                p_item.paragraph_format.line_spacing = 1.5
                p_item.paragraph_format.space_after = Pt(0)
                # STO 5.9.1: Arabic numeral WITHOUT dot and with paragraph indent
                _add_styled_run(p_item, normalize_dashes(f"{idx} {format_sto_bib_record(src)}"), size_pt=14)
            continue

        if btype == "appendix":
            ensure_page_break()
            p_a = doc.add_paragraph(style="STO Structural Heading")
            p_a.alignment = WD_ALIGN_PARAGRAPH.CENTER
            p_a.paragraph_format.first_line_indent = Cm(0)
            p_a.paragraph_format.space_after = Pt(4)
            p_a.paragraph_format.keep_with_next = True
            _add_styled_run(p_a, f"Приложение {block['letter']}", size_pt=14, bold=True)

            p_t = doc.add_paragraph(style="Normal")
            p_t.alignment = WD_ALIGN_PARAGRAPH.CENTER
            p_t.paragraph_format.first_line_indent = Cm(0)
            p_t.paragraph_format.space_after = Pt(6)
            p_t.paragraph_format.keep_with_next = True
            _add_styled_run(p_t, f"({block['appendix_type']})", size_pt=14, italic=True)

            if block["title"]:
                p_ttl = doc.add_paragraph(style="Normal")
                p_ttl.alignment = WD_ALIGN_PARAGRAPH.CENTER
                p_ttl.paragraph_format.first_line_indent = Cm(0)
                p_ttl.paragraph_format.space_after = Pt(12)
                p_ttl.paragraph_format.keep_with_next = True
                _add_styled_run(p_ttl, normalize_dashes(block["title"]), size_pt=14, bold=True)

            for para_line in block["content"].splitlines():
                if para_line.strip():
                    p_c = doc.add_paragraph(style="Normal")
                    p_c.alignment = WD_ALIGN_PARAGRAPH.JUSTIFY
                    p_c.paragraph_format.first_line_indent = Cm(1.25)
                    p_c.paragraph_format.line_spacing = 1.5
                    p_c.paragraph_format.space_after = Pt(0)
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
        _register_sto_styles(body_doc)
        _enable_update_fields(body_doc)
        _append_body_blocks(body_doc, parsed, assets_map, title_enabled=False)

        new_sec = base_doc.add_section(WD_SECTION.NEW_PAGE)
        _configure_sto_section(new_sec, show_first_page_number=True)

        composer = Composer(base_doc)
        composer.append(body_doc)
        _register_sto_styles(composer.doc)
        _enable_update_fields(composer.doc)
        buf = io.BytesIO()
        composer.save(buf)
        return buf.getvalue()

    doc = Document()
    _configure_sto_section(doc.sections[0], show_first_page_number=not title_enabled)
    _register_sto_styles(doc)
    _enable_update_fields(doc)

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
