"""Extended Markdown parser and GOST 7.1-2003 / STO SGAU 02068410-004-2018 bibliography formatter."""

from __future__ import annotations

import csv
import io
import re
from dataclasses import dataclass, field
from typing import Any

# Allowed uppercase letters for appendices per STO 02068410-004-2018 p. 5.10.6
STO_APPENDIX_LETTERS = [
    "А", "Б", "В", "Г", "Д", "Е", "Ж", "И", "К", "Л", "М", "Н",
    "П", "Р", "С", "Т", "У", "Ф", "Х", "Ц", "Ш", "Щ", "Э", "Ю", "Я",
]

STRUCTURAL_HEADINGS = {
    "РЕФЕРАТ",
    "СОДЕРЖАНИЕ",
    "ВВЕДЕНИЕ",
    "ЗАКЛЮЧЕНИЕ",
    "ОПРЕДЕЛЕНИЯ, ОБОЗНАЧЕНИЯ И СОКРАЩЕНИЯ",
    "ТЕРМИНЫ И ОПРЕДЕЛЕНИЯ",
    "СПИСОК ИСПОЛЬЗОВАННЫХ ИСТОЧНИКОВ",
    "СПИСОК ЛИТЕРАТУРЫ",
    "СПИСОК ИСТОЧНИКОВ",
    "АННОТАЦИЯ",
}

_LIST_BULLET_RE = re.compile(r"^(\s*)[-*•—]\s+(.*)$")
_LIST_NUM_RE = re.compile(r"^(\s*)(\d+|[а-яёa-z])([\.\)])\s+(.*)$", re.IGNORECASE)
_IMG_RE = re.compile(r"^!\[([^\]]*)\]\((.+)\)$")
_CITE_RE = re.compile(r"\[@([a-zA-Z0-9_-]+)\]")

_EN_DASH = "\u2013"
_TOC_EXCLUDED_HEADINGS = frozenset({"РЕФЕРАТ", "АННОТАЦИЯ", "СОДЕРЖАНИЕ"})
_UPPERCASE_ACRONYMS = frozenset(
    {
        "СТО", "СГАУ", "ГОСТ", "ВКР", "НИР", "DOCX", "PDF", "ZIP", "API", "URL",
        "DOI", "CNN", "LSTM", "RNN", "BERT", "SVM", "ЭКГ", "МРТ", "КТ", "ИИ",
        "РФ", "SQL", "JSON", "XML", "SVG", "PNG", "HTML", "CSS", "HTTP", "JWT",
        "RBAC", "CSP", "3D", "2D", "STL", "A4", "А4", "AI", "ML", "NLP",
    }
)
_PRESERVED_CASE_TOKENS = {
    "LATEX": "LaTeX",
    "MARKDOWN": "Markdown",
    "FASTAPI": "FastAPI",
    "POSTGRESQL": "PostgreSQL",
    "LIBREOFFICE": "LibreOffice",
    "KATEX": "KaTeX",
    "WORD": "Word",
}
_DASH_SEGMENT_RE = re.compile(
    r"(\$\$[\s\S]*?\$\$|(?<!\\)\$(?!\s)[^$\n]+?(?<!\s)\$(?!\d)|data:image/[^\s)]+|https?://\S+)"
)


def normalize_dashes(text: str) -> str:
    """Replace em-dashes, horizontal bars, figure dashes and spaced '--'/'---' with en-dash '–'."""
    if not text:
        return text
    parts = _DASH_SEGMENT_RE.split(text)
    for idx in range(0, len(parts), 2):
        part = re.sub(r"[\u2014\u2015\u2012]", _EN_DASH, parts[idx])
        part = re.sub(r"([ \t])---?(?=[ \t]|$)", lambda m: f"{m.group(1)}{_EN_DASH}", part)
        parts[idx] = part
    return "".join(parts)


def is_excluded_from_toc(heading_text: str) -> bool:
    """Return True if a heading is excluded from the TOC (РЕФЕРАТ, АННОТАЦИЯ, СОДЕРЖАНИЕ)."""
    return heading_text.strip().rstrip(".").upper() in _TOC_EXCLUDED_HEADINGS


def format_toc_title(text: str, is_structural: bool = False) -> str:  # noqa: ARG001
    """Format an ALL-CAPS heading into Sentence case for TOC while keeping acronyms intact."""
    clean = text.strip().rstrip(".")
    if not clean:
        return ""
    has_lower = any(ch.isalpha() and ch.islower() for ch in clean)
    has_upper = any(ch.isalpha() and ch.isupper() for ch in clean)
    if has_lower or not has_upper:
        return clean

    is_first_word = True
    out_chunks: list[str] = []
    for chunk in re.split(r"(\s+)", clean):
        if not chunk or chunk.isspace():
            out_chunks.append(chunk)
            continue
        sub_out: list[str] = []
        for sub in re.split(r"(-|\u2013)", chunk):
            if sub in ("-", _EN_DASH, ""):
                sub_out.append(sub)
                continue
            m = re.match(r"^([^A-Za-zА-Яа-яЁё0-9]*)(.*?)([^A-Za-zА-Яа-яЁё0-9]*)$", sub)
            if not m or not m.group(2):
                sub_out.append(sub)
                continue
            lead, core, trail = m.group(1), m.group(2), m.group(3)
            upper_core = core.upper()
            had_letter = any(ch.isalpha() for ch in core)
            was_first = is_first_word and had_letter
            if had_letter:
                is_first_word = False

            if upper_core in _PRESERVED_CASE_TOKENS:
                sub_out.append(f"{lead}{_PRESERVED_CASE_TOKENS[upper_core]}{trail}")
            elif upper_core in _UPPERCASE_ACRONYMS:
                sub_out.append(f"{lead}{upper_core}{trail}")
            else:
                low = core.lower()
                fmt = (low[0].upper() + low[1:]) if was_first else low
                sub_out.append(f"{lead}{fmt}{trail}")
        out_chunks.append("".join(sub_out))
    return "".join(out_chunks)


def detect_csv_delimiter(sample: str) -> str:
    """Detect ',' or ';' CSV delimiter; fall back to the more frequent one."""
    text = sample.strip("\n")
    if not text.strip():
        return ","
    try:
        return csv.Sniffer().sniff(text, delimiters=",;").delimiter
    except csv.Error:
        pass
    first_line = text.splitlines()[0] if text.splitlines() else text
    return ";" if first_line.count(";") > first_line.count(",") else ","


_FENCE_OPENERS = (
    ":::table",
    ":::bib",
    ":::bibliography",
    ":::appendix",
    ":::toc",
)


def _is_fence_opener(line: str) -> bool:
    return line.startswith(_FENCE_OPENERS)


def _collect_fenced_lines(
    raw_lines: list[str],
    start_idx: int,
) -> tuple[list[str], int, bool]:
    """Collect lines of a ``:::...:::`` block.

    Only a line that is exactly ``:::`` closes a block. A new opening fence
    before that closure means the current block is unclosed, so collection
    stops at the opener and the opener is left for the main parser.

    A ``#`` line is valid block content (tables may start a row with ``#``,
    appendices may contain headings) when a closing fence exists before any
    new opener. If the block has no such valid closure, a ``#`` line starts
    a document heading and collection stops so the heading is not swallowed.
    """
    close_idx = next(
        (j for j in range(start_idx + 1, len(raw_lines)) if raw_lines[j].strip() == ":::"),
        None,
    )
    opener_idx = next(
        (j for j in range(start_idx + 1, len(raw_lines)) if _is_fence_opener(raw_lines[j].strip())),
        None,
    )
    validly_closed = close_idx is not None and (opener_idx is None or close_idx < opener_idx)

    collected: list[str] = []
    i = start_idx + 1
    while i < len(raw_lines):
        stripped = raw_lines[i].strip()

        if stripped == ":::":
            return collected, i + 1, True

        if _is_fence_opener(stripped):
            return collected, i, False

        if stripped.startswith("#") and not validly_closed:
            return collected, i, False

        collected.append(raw_lines[i])
        i += 1
    return collected, i, False


@dataclass
class BibEntry:
    id: str
    cite_key: str
    type: str = "book"
    authors: str = ""
    title: str = ""
    year: str = ""
    city: str = ""
    publisher: str = ""
    pages: str = ""
    url: str = ""
    doi: str = ""
    access_date: str = ""
    journal: str = ""
    volume: str = ""
    issue: str = ""
    gost_number: str = ""
    formatted_text: str = ""


@dataclass
class ListItemData:
    text: str
    prefix: str
    indent_level: int = 0


@dataclass
class ParsedDocument:
    blocks: list[dict[str, Any]] = field(default_factory=list)
    headings: list[dict[str, Any]] = field(default_factory=list)
    figures_count: int = 0
    tables_count: int = 0
    formulas_count: int = 0
    appendices_count: int = 0
    sources_count: int = 0
    words_count: int = 0
    chars_count: int = 0
    bibliography_sources: list[BibEntry] = field(default_factory=list)
    citation_map: dict[str, int] = field(default_factory=dict)


def _split_authors(authors_raw: str) -> list[str]:
    if not authors_raw.strip():
        return []
    return [a.strip() for a in re.split(r"[,;]+", authors_raw) if a.strip()]


def _to_heading_author(author: str) -> str:
    """Convert 'Иванов И. И.' or 'И.И. Иванов' to 'Фамилия, И.О.' for GOST 7.1-2003 heading."""
    tokens = author.strip().split()
    if len(tokens) < 2:
        return author.strip()
    if "." in tokens[0] and "." not in tokens[-1]:
        surname = tokens[-1]
        initials = " ".join(tokens[:-1])
        return f"{surname}, {initials}"
    surname = tokens[0].rstrip(",")
    initials = " ".join(tokens[1:])
    return f"{surname}, {initials}"


def _to_resp_author(author: str) -> str:
    """Convert 'Иванов И. И.' to 'И.И. Иванов' for area of responsibility."""
    tokens = author.strip().split()
    if len(tokens) < 2:
        return author.strip()
    if "." in tokens[0] and "." not in tokens[-1]:
        return author.strip()
    surname = tokens[0].rstrip(",")
    initials = "".join(tokens[1:]) if all(len(t) <= 3 and "." in t for t in tokens[1:]) else " ".join(tokens[1:])
    return f"{initials} {surname}"


def _is_english_bib_source(authors: str, title: str) -> bool:
    sample = f"{authors} {title}".strip()
    return bool(re.search(r"[A-Za-z]", sample)) and not bool(re.search(r"[А-Яа-яЁё]", sample))


def _format_author_header_and_resp(authors_list: list[str], is_english: bool) -> tuple[str, str]:
    if not authors_list:
        return "", ""
    if len(authors_list) <= 3:
        return f"{_to_heading_author(authors_list[0])} ", ", ".join(
            _to_resp_author(a) for a in authors_list
        )
    if len(authors_list) == 4:
        return "", ", ".join(_to_resp_author(a) for a in authors_list)
    et_al = "[et al.]" if is_english else "[и др.]"
    return "", f"{', '.join(_to_resp_author(a) for a in authors_list[:3])} {et_al}"


def format_sto_bib_record(entry: BibEntry) -> str:
    """Format bibliography record strictly per GOST 7.1-2003 / GOST R 7.0.100-2018 & STO SGAU."""
    if entry.formatted_text and entry.formatted_text.strip():
        return normalize_dashes(entry.formatted_text.strip())

    authors_list = _split_authors(entry.authors)
    title = entry.title.strip()
    year = entry.year.strip()
    city = entry.city.strip()
    publisher = entry.publisher.strip()
    pages = entry.pages.strip()
    url = entry.url.strip()
    doi = re.sub(r"^doi:\s*", "", entry.doi.strip(), flags=re.IGNORECASE)
    access_date = entry.access_date.strip()
    journal = entry.journal.strip()
    volume = entry.volume.strip()
    issue = entry.issue.strip()
    gost_num = entry.gost_number.strip()

    is_eng = _is_english_bib_source(entry.authors, title)
    head_author, resp_area = _format_author_header_and_resp(authors_list, is_eng)

    result = ""
    if entry.type == "book":
        marker = "" if is_eng else " [Текст]"
        base = f"{head_author}{title}{marker}"
        if resp_area:
            base += f" / {resp_area}"
        base += "."
        parts = [base]

        pub_parts = []
        if city and publisher:
            pub_parts.append(f"{city} : {publisher}")
        elif city:
            pub_parts.append(city)
        elif publisher:
            pub_parts.append(publisher)
        if year:
            if pub_parts:
                pub_parts[-1] += f", {year}"
            else:
                pub_parts.append(year)
        if pub_parts:
            parts.append("– " + "".join(pub_parts) + ".")
        if pages:
            parts.append(f"– {pages} {'p.' if is_eng else 'с.'}")
        if doi:
            parts.append(f"– DOI: {doi}.")
        if url:
            u = f"– URL: {url}"
            if access_date:
                u += f" (дата обращения: {access_date})."
            parts.append(u)
        result = " ".join(parts)

    elif entry.type == "article":
        marker = "" if is_eng else " [Текст]"
        base = f"{head_author}{title}{marker}"
        if resp_area:
            base += f" / {resp_area}"
        res = base
        if doi:
            res += f". – DOI: {doi}"
        res += f" // {journal}." if journal else "."
        if year:
            res += f" – {year}."
        vol_lbl = "Vol." if is_eng else "Т."
        iss_lbl = "No." if is_eng else "№"
        page_lbl = "P." if is_eng else "С."
        if volume and issue:
            res += f" – {vol_lbl} {volume}, {iss_lbl} {issue}."
        elif volume:
            res += f" – {vol_lbl} {volume}."
        elif issue:
            res += f" – {iss_lbl} {issue}."
        if pages:
            res += f" – {page_lbl} {pages}."
        if url:
            res += f" – URL: {url}"
            if access_date:
                res += f" (дата обращения: {access_date})."
            elif not res.endswith("."):
                res += "."
        result = res

    elif entry.type == "web":
        marker = " [Электронный ресурс]"
        res = f"{head_author}{title}{marker}"
        if resp_area:
            res += f" / {resp_area}"
        if doi:
            res += f". – DOI: {doi}"
        if journal:
            res += f" // {journal}."
        if city or year:
            loc = ", ".join(p for p in [city, year] if p)
            res += f" – {loc}."
        if url:
            res += f" – URL: {url}"
        if access_date:
            res += f" (дата обращения: {access_date})."
        elif not res.endswith("."):
            res += "."
        result = res

    elif entry.type == "gost":
        head = f"{gost_num}. {title}" if gost_num else title
        res = f"{head} [Текст]"
        if city or publisher or year:
            loc_parts = []
            if city and publisher:
                loc_parts.append(f"{city} : {publisher}")
            elif city:
                loc_parts.append(city)
            elif publisher:
                loc_parts.append(publisher)
            if year:
                if loc_parts:
                    loc_parts[-1] += f", {year}"
                else:
                    loc_parts.append(year)
            res += ". – " + "".join(loc_parts) + "."
        else:
            res += "."
        if pages:
            res += f" – {pages} с."
        result = res

    elif entry.type == "legislation":
        res = f"Нормативно-правовой акт. {title} [Текст]"
        if year:
            res += f" ({year})"
        if journal:
            res += f" // {journal}."
        elif url:
            res += f" // URL: {url}."
        else:
            res += "."
        result = res

    else:
        result = f"{title} [Текст]."

    return normalize_dashes(result)


def _parse_bib_block(content: str) -> list[BibEntry]:
    sources: list[BibEntry] = []
    current: BibEntry | None = None

    for raw_line in content.splitlines():
        line = raw_line.strip()
        if not line:
            continue

        if line.startswith("- id:") or line.startswith("- key:"):
            if current and current.title:
                sources.append(current)
            cite_key = re.sub(r"^- (id|key):\s*", "", line).strip()
            key_val = cite_key or f"source_{len(sources) + 1}"
            current = BibEntry(id=key_val, cite_key=key_val)
            continue

        if current is None and line.startswith("- "):
            text = line[2:].strip()
            idx = len(sources) + 1
            sources.append(
                BibEntry(
                    id=f"source_{idx}",
                    cite_key=f"ref_{idx}",
                    title=text,
                    formatted_text=text,
                )
            )
            continue

        if current and ":" in line:
            key, raw_val = line.split(":", 1)
            key = key.strip()
            val = raw_val.strip().strip('"').strip("'")
            field_map = {
                "type": "type",
                "authors": "authors",
                "title": "title",
                "year": "year",
                "city": "city",
                "publisher": "publisher",
                "pages": "pages",
                "url": "url",
                "doi": "doi",
                "accessDate": "access_date",
                "access_date": "access_date",
                "journal": "journal",
                "volume": "volume",
                "issue": "issue",
                "gostNumber": "gost_number",
                "gost_number": "gost_number",
            }
            attr = field_map.get(key)
            if attr:
                setattr(current, attr, val)

    if current and current.title:
        sources.append(current)
    return sources


def format_table_caption(table_number: int, title: str, title_explicit: bool) -> str:
    """Render a table caption without duplicating the generated placeholder title."""
    clean_title = (title or "").strip()
    if title_explicit and clean_title:
        return f"Таблица {table_number} – {clean_title}"
    return f"Таблица {table_number}"


def _parse_table_block(block_lines: list[str], table_number: int) -> dict[str, Any]:
    header_line = block_lines[0].strip()
    title_m = re.search(r'title=["\']([^"\']*)["\']', header_line, re.IGNORECASE)
    widths_m = re.search(r'widths=["\']([^"\']*)["\']', header_line, re.IGNORECASE)
    size_m = re.search(r'size=["\']?(\d+)["\']?', header_line, re.IGNORECASE)

    title_explicit = bool(title_m and title_m.group(1).strip())
    title = title_m.group(1).strip() if title_explicit else f"Таблица {table_number}"
    font_size = int(size_m.group(1)) if size_m else 12
    font_size = max(10, min(14, font_size))

    widths: list[float] = []
    if widths_m:
        for part in widths_m.group(1).split(","):
            num_str = part.strip().rstrip("%")
            try:
                widths.append(float(num_str))
            except ValueError:
                pass

    # Keep internal blank lines so csv.reader can parse quoted multi-line fields;
    # only the trailing closing fence marker is removed.
    csv_lines = list(block_lines[1:])
    if csv_lines and csv_lines[-1].strip() == ":::":
        csv_lines = csv_lines[:-1]

    # Frontend-compatible comment title: the first non-empty CSV line may be
    # ``# Название`` or ``// Название`` when no ``title=`` attribute is present.
    # A line containing a CSV delimiter is a real table row (e.g. a ``#`` cell).
    if not title_explicit:
        for csv_idx, raw_csv_line in enumerate(csv_lines):
            candidate = raw_csv_line.strip()
            if not candidate:
                continue
            if (
                (candidate.startswith("#") or candidate.startswith("//"))
                and "," not in candidate
                and ";" not in candidate
            ):
                comment_title = (
                    candidate[2:].strip()
                    if candidate.startswith("//")
                    else candidate.lstrip("#").strip()
                )
                if comment_title:
                    title = comment_title
                    title_explicit = True
                    del csv_lines[csv_idx]
            break

    csv_text = "\n".join(csv_lines)
    delimiter = detect_csv_delimiter(csv_text)
    reader = csv.reader(io.StringIO(csv_text), delimiter=delimiter, skipinitialspace=True)
    parsed_rows = [[cell.strip() for cell in row] for row in reader if any(c.strip() for c in row)]

    headers = parsed_rows[0] if parsed_rows else []
    body_rows = parsed_rows[1:] if len(parsed_rows) > 1 else []

    col_count = max([len(headers)] + [len(r) for r in body_rows]) if parsed_rows else 0
    normalized_rows: list[list[str]] = []
    for row in body_rows:
        norm = [(row[idx] if idx < len(row) and row[idx] else "-") for idx in range(col_count)]
        normalized_rows.append(norm)

    if col_count > 0 and len(widths) != col_count:
        even = round(100.0 / col_count, 2)
        widths = [even] * col_count

    return {
        "type": "table",
        "table_number": table_number,
        "title": title,
        "title_explicit": title_explicit,
        "headers": headers,
        "rows": normalized_rows,
        "font_size_pt": font_size,
        "widths": widths,
    }


def parse_markdown_to_sto(markdown: str) -> ParsedDocument:
    """Parse extended Markdown into structured blocks conforming to STO SGAU 02068410-004-2018."""
    doc = ParsedDocument()
    raw_lines = markdown.replace("\r\n", "\n").split("\n")
    i = 0

    h1 = h2 = h3 = 0
    table_counter = 0
    figure_counter = 0
    formula_counter = 0
    appendix_idx = 0
    all_bib: list[BibEntry] = []

    while i < len(raw_lines):
        raw_line = raw_lines[i]
        line = raw_line.strip()

        if not line:
            i += 1
            continue

        # Stray closing fence (e.g. left over from a truncated block) is ignored.
        if line == ":::":
            i += 1
            continue

        # 1. Table block :::table ... :::
        if line.startswith(":::table"):
            inner_lines, next_i, has_close = _collect_fenced_lines(raw_lines, i)
            tbl_lines = [raw_line, *inner_lines]
            if has_close:
                tbl_lines.append(":::")
            i = next_i
            table_counter += 1
            doc.blocks.append(_parse_table_block(tbl_lines, table_counter))
            continue

        # 2. Bibliography block :::bib ... :::
        if line.startswith(":::bib") or line.startswith(":::bibliography"):
            bib_lines, next_i, _ = _collect_fenced_lines(raw_lines, i)
            i = next_i
            entries = _parse_bib_block("\n".join(bib_lines))
            all_bib.extend(entries)
            prev_block = doc.blocks[-1] if doc.blocks else None
            heading_already_rendered = bool(
                prev_block
                and prev_block.get("type") == "heading"
                and prev_block.get("is_structural")
                and prev_block.get("text", "").strip().upper().startswith("СПИСОК")
            )
            doc.blocks.append(
                {
                    "type": "bibliography",
                    "sources": entries,
                    "heading_already_rendered": heading_already_rendered,
                }
            )
            continue

        # 3. Appendix block :::appendix ... :::
        if line.startswith(":::appendix"):
            type_m = re.search(r'type=["\']([^"\']+)["\']', line, re.IGNORECASE)
            title_m = re.search(r'title=["\']([^"\']+)["\']', line, re.IGNORECASE)
            app_type = type_m.group(1).strip() if type_m else "обязательное"
            app_title = title_m.group(1).strip() if title_m else ""
            content_lines, next_i, _ = _collect_fenced_lines(raw_lines, i)
            i = next_i
            letter = STO_APPENDIX_LETTERS[appendix_idx % len(STO_APPENDIX_LETTERS)]
            appendix_idx += 1
            doc.blocks.append(
                {
                    "type": "appendix",
                    "letter": letter,
                    "appendix_type": app_type,
                    "title": app_title,
                    "content": "\n".join(content_lines).strip(),
                }
            )
            continue

        # 4. Table of contents :::toc
        if line.startswith(":::toc"):
            i += 1
            doc.blocks.append({"type": "toc", "title": "СОДЕРЖАНИЕ"})
            continue

        # 5. Formula block $$ ... $$
        if line.startswith("$$"):
            if line.endswith("$$") and len(line) >= 4:
                latex = line[2:-2].strip()
                i += 1
                formula_counter += 1
                doc.blocks.append(
                    {
                        "type": "formula",
                        "formula_number": formula_counter,
                        "latex": latex,
                    }
                )
                continue
            close_idx = next((j for j in range(i + 1, len(raw_lines)) if "$$" in raw_lines[j]), None)
            if close_idx is not None:
                math_lines = [line[2:], *raw_lines[i + 1 : close_idx], raw_lines[close_idx].replace("$$", "")]
                i = close_idx + 1
                formula_counter += 1
                doc.blocks.append(
                    {
                        "type": "formula",
                        "formula_number": formula_counter,
                        "latex": "\n".join(math_lines).strip(),
                    }
                )
                continue

        # 6. Figure ![caption](src)
        img_m = _IMG_RE.match(line)
        if img_m:
            figure_counter += 1
            caption = img_m.group(1).strip().rstrip(".") or f"Иллюстрация {figure_counter}"
            src = img_m.group(2).strip()
            doc.blocks.append(
                {
                    "type": "figure",
                    "figure_number": figure_counter,
                    "title": caption,
                    "src": src,
                }
            )
            i += 1
            continue

        # 7. Headings #, ##, ###
        if line.startswith("#"):
            level = min(3, len(line) - len(line.lstrip("#")))
            clean_text = line.lstrip("#").strip().rstrip(".")
            if not clean_text:
                i += 1
                continue
            upper = clean_text.upper()
            is_structural = upper in STRUCTURAL_HEADINGS or upper.startswith("ПРИЛОЖЕНИЕ")

            number: str | None = None
            text = clean_text
            if not is_structural:
                if level == 1:
                    h1 += 1
                    h2 = h3 = 0
                    number = f"{h1}"
                elif level == 2:
                    h2 += 1
                    h3 = 0
                    number = f"{max(1, h1)}.{h2}"
                else:
                    h3 += 1
                    number = f"{max(1, h1)}.{max(1, h2)}.{h3}"
                text = re.sub(r"^(\d+(?:\.\d+)*)\s*[.\-–—]?\s*", "", clean_text).strip()

            heading_block = {
                "type": "heading",
                "level": level,
                "text": text,
                "number": number,
                "is_structural": is_structural,
            }
            doc.headings.append(heading_block)
            doc.blocks.append(heading_block)
            i += 1
            continue

        # 8. Lists (single & multi-level)
        if _LIST_BULLET_RE.match(raw_line) or _LIST_NUM_RE.match(raw_line):
            items: list[ListItemData] = []
            while i < len(raw_lines):
                cur_raw = raw_lines[i]
                cur_strip = cur_raw.strip()
                if not cur_strip:
                    if i + 1 < len(raw_lines) and (
                        _LIST_BULLET_RE.match(raw_lines[i + 1])
                        or _LIST_NUM_RE.match(raw_lines[i + 1])
                    ):
                        i += 1
                        continue
                    break

                bm = _LIST_BULLET_RE.match(cur_raw)
                nm = _LIST_NUM_RE.match(cur_raw)
                if bm:
                    indent = len(bm.group(1).replace("\t", "  ")) // 2
                    items.append(ListItemData(text=bm.group(2).strip(), prefix="-", indent_level=indent))
                    i += 1
                elif nm:
                    indent = len(nm.group(1).replace("\t", "  ")) // 2
                    items.append(
                        ListItemData(
                            text=nm.group(4).strip(),
                            prefix=f"{nm.group(2)}{nm.group(3)}",
                            indent_level=indent,
                        )
                    )
                    i += 1
                else:
                    if items:
                        items[-1].text += " " + cur_strip
                        i += 1
                    else:
                        break
            doc.blocks.append({"type": "list", "items": items})
            continue

        # 9. Paragraph
        para_lines = [line]
        i += 1
        while i < len(raw_lines):
            nxt = raw_lines[i]
            nxt_s = nxt.strip()
            if (
                not nxt_s
                or nxt_s.startswith("#")
                or nxt_s.startswith(":::")
                or nxt_s.startswith("$$")
                or nxt_s.startswith("![")
                or _LIST_BULLET_RE.match(nxt)
                or _LIST_NUM_RE.match(nxt)
            ):
                break
            para_lines.append(nxt_s)
            i += 1

        doc.blocks.append({"type": "paragraph", "text": " ".join(para_lines)})

    # Order bibliography entries by first appearance of [@key] in text (STO 5.9.1)
    mention_order: list[str] = []
    for match in _CITE_RE.finditer(markdown):
        k = match.group(1)
        if k not in mention_order:
            mention_order.append(k)

    by_key = {s.cite_key: s for s in all_bib}
    ordered_bib: list[BibEntry] = []
    seen_keys: set[str] = set()
    for k in mention_order:
        if k in by_key and k not in seen_keys:
            ordered_bib.append(by_key[k])
            seen_keys.add(k)
    for s in all_bib:
        if s.cite_key not in seen_keys:
            ordered_bib.append(s)
            seen_keys.add(s.cite_key)

    for idx, src in enumerate(ordered_bib, start=1):
        doc.citation_map[src.cite_key] = idx
        doc.citation_map[src.id] = idx

    dedup_blocks: list[dict[str, Any]] = []
    bib_emitted = False
    for b in doc.blocks:
        if b["type"] == "bibliography":
            if not bib_emitted:
                b["sources"] = ordered_bib
                dedup_blocks.append(b)
                bib_emitted = True
        else:
            dedup_blocks.append(b)
    doc.blocks = dedup_blocks

    words = 0
    chars = 0
    for b in doc.blocks:
        if b["type"] in ("paragraph", "heading"):
            words += len(b["text"].split())
            chars += len(b["text"])

    doc.figures_count = figure_counter
    doc.tables_count = table_counter
    doc.formulas_count = formula_counter
    doc.appendices_count = appendix_idx
    doc.sources_count = len(ordered_bib)
    doc.words_count = words
    doc.chars_count = chars
    doc.bibliography_sources = ordered_bib
    return doc
