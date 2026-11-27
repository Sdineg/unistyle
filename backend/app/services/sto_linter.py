"""Structure validator and automatic style corrector for STO SGAU 02068410-004-2018."""

from __future__ import annotations

import csv
from dataclasses import dataclass
import re
from typing import Any

from app.services.sto_parser import (
    STRUCTURAL_HEADINGS,
    _is_fence_opener,
    detect_csv_delimiter,
    normalize_dashes,
    parse_markdown_to_sto,
    parse_table_delimiter_attr,
)

FORBIDDEN_RU_LETTERS = {"Ё", "З", "Й", "О", "Ч", "Ь", "Ъ", "Ы"}
_LIST_ITEM_RE = re.compile(r"^(\s*)([-*•—]|(?:\d+|[а-яёa-z])[\.\)])\s+(.*)$", re.IGNORECASE)
_ALPHA_MARKER_RE = re.compile(r"^([а-яё])\)$", re.IGNORECASE)
_TABLE_REF_RE = re.compile(r"(?:таблиц[а-яё]*|табл\.)\s*(?:№\s*)?(\d+(?:\s*(?:[–\-]|,|и)\s*\d+)*)", re.IGNORECASE)
_FIGURE_REF_RE = re.compile(r"(?:рисунк[а-яё]*|рис\.)\s*(?:№\s*)?(\d+(?:\s*(?:[–\-]|,|и)\s*\d+)*)", re.IGNORECASE)


def _collect_referenced_numbers(prose: str, pattern: re.Pattern[str]) -> set[int]:
    nums: set[int] = set()
    for match in pattern.finditer(prose):
        tail = match.group(1)
        range_m = re.match(r"^(\d+)\s*[–\-]\s*(\d+)$", tail)
        if range_m:
            a, b = int(range_m.group(1)), int(range_m.group(2))
            if a <= b and b - a <= 50:
                nums.update(range(a, b + 1))
                continue
        for token in re.findall(r"\d+", tail):
            nums.add(int(token))
    return nums
# Conservative whitelist for safe first-word lowercasing in autofix. Anything else
# (proper nouns such as «Москва», abbreviations) is left untouched.
_SAFE_LOWERCASE_FIRST_WORDS = frozenset(
    {
        "это", "этот", "эта", "эти", "данный", "данная", "данное", "данные",
        "первый", "первая", "первое", "первые", "второй", "вторая", "второе",
        "третий", "основной", "основная", "основное", "основные", "необходимо",
        "следует", "например", "также", "при", "для", "в", "во", "на", "из",
        "по", "с", "со", "к", "ко", "о", "об", "от", "до", "за", "под", "над",
        "без", "через", "между", "перед", "после", "что", "чтобы", "который",
        "которая", "которое", "которые", "если", "когда", "где", "как", "все",
        "каждый", "каждая", "каждое", "любой", "любая", "любое", "можно",
        "нужно", "является", "являются", "такой", "такая", "такое", "такие",
        "один", "одна", "одно", "два", "две", "три", "так", "то", "но", "или",
        "либо", "и", "а", "у", "их", "его", "ее", "её", "они", "он", "она",
        "оно", "мы", "вы", "важно", "кроме", "согласно", "ввиду", "вследствие",
    }
)


def _is_list_line(line: str) -> bool:
    return bool(_LIST_ITEM_RE.match(line))


def _indent_len(raw: str) -> int:
    return len(raw.replace("\t", "  "))


def _starts_with_acronym(text: str) -> bool:
    return bool(re.match(r"^[А-ЯЁA-Z]{2,}", text))


def _can_lowercase_first_word(text: str) -> bool:
    """Allow lowercasing only for a conservative whitelist of safe first words."""
    if not text or _starts_with_acronym(text):
        return False
    first_word = text.split(maxsplit=1)[0]
    normalized = re.sub(r"[^\w-]+$", "", first_word, flags=re.UNICODE).lower()
    return normalized in _SAFE_LOWERCASE_FIRST_WORDS


def _has_valid_close_ahead(lines: list[str], start_idx: int) -> bool:
    """Return True if the first ``:::`` close precedes any new fence opener."""
    close_idx = next(
        (j for j in range(start_idx + 1, len(lines)) if lines[j].strip() == ":::"),
        None,
    )
    opener_idx = next(
        (j for j in range(start_idx + 1, len(lines)) if _is_fence_opener(lines[j].strip())),
        None,
    )
    return close_idx is not None and (opener_idx is None or close_idx < opener_idx)


def _advance_quote_state(line: str, in_quotes: bool = False, delimiter: str | None = None) -> bool:
    """Track whether a physical CSV line ends inside an open quoted field."""
    open_quote = in_quotes
    at_field_start = not in_quotes
    i = 0
    n = len(line)

    while i < n:
        ch = line[i]
        if open_quote:
            if ch == '"':
                if i + 1 < n and line[i + 1] == '"':
                    i += 2
                    continue
                open_quote = False
                at_field_start = False
            i += 1
            continue

        if at_field_start and (ch == " " or (ch == "\t" and delimiter != "\t")):
            i += 1
            continue

        if ch == '"' and at_field_start:
            open_quote = True
            at_field_start = False
            i += 1
            continue

        is_delim = ch == delimiter if delimiter else ch in (",", ";", "\t")
        if is_delim:
            at_field_start = True
            i += 1
            continue

        at_field_start = False
        i += 1

    return open_quote


def _is_comment_title_line(stripped: str) -> bool:
    return (
        (stripped.startswith("#") or stripped.startswith("//"))
        and "," not in stripped
        and ";" not in stripped
        and "\t" not in stripped
    )


def _detect_table_delimiter(lines: list[str], table_idx: int, has_explicit_title: bool) -> str:
    """Detect '\\t', ',', or ';' for an entire ``:::table`` block rather than row-by-row."""
    explicit_delim = parse_table_delimiter_attr(lines[table_idx])
    if explicit_delim:
        return explicit_delim
    sample_lines: list[str] = []
    skipped_comment = has_explicit_title
    for raw in lines[table_idx + 1 :]:
        s = raw.strip()
        if s == ":::" or _is_fence_opener(s):
            break
        if not s:
            continue
        if not skipped_comment:
            skipped_comment = True
            if _is_comment_title_line(s):
                continue
        sample_lines.append(raw)
        if len(sample_lines) >= 6:
            break
    return detect_csv_delimiter("\n".join(sample_lines))


def _parse_csv_cells(raw_line: str, delimiter: str | None = None) -> list[str]:
    sep = delimiter or detect_csv_delimiter(raw_line)
    row = next(csv.reader([raw_line], delimiter=sep, skipinitialspace=(sep != "\t")), [])
    return [c.strip() for c in row]


@dataclass
class _FenceState:
    """Shared fence and multi-line table CSV state tracker for linter and autofix."""

    in_fence: bool = False
    in_table: bool = False
    table_in_quotes: bool = False
    table_delimiter: str = ","
    table_expect_comment_title: bool = False
    fence_opener: str | None = None
    fence_closed_ahead: bool = False

    def reset(self) -> None:
        self.in_fence = False
        self.in_table = False
        self.table_in_quotes = False
        self.table_expect_comment_title = False
        self.fence_opener = None
        self.fence_closed_ahead = False

    def step(self, lines: list[str], idx: int, raw_line: str, stripped: str) -> str:
        if stripped == ":::":
            self.reset()
            return "close"

        # A new fence opener terminates an outer unclosed fence before table CSV checks.
        if (self.in_fence or self.in_table) and _is_fence_opener(stripped):
            self.reset()

        if (
            (self.in_fence or self.in_table)
            and stripped.startswith("#")
            and self.fence_opener != "appendix"
            and not self.fence_closed_ahead
        ):
            self.reset()

        if self.in_table and stripped:
            if self.table_expect_comment_title:
                self.table_expect_comment_title = False
                if _is_comment_title_line(stripped):
                    return "table_skip"
            if self.table_in_quotes:
                self.table_in_quotes = _advance_quote_state(raw_line, True, self.table_delimiter)
                return "table_skip"
            if _advance_quote_state(raw_line, False, self.table_delimiter):
                self.table_in_quotes = True
                return "table_skip"
            return "table_row"

        if self.in_fence:
            return "fence_skip"

        if stripped.startswith(":::table"):
            has_close = _has_valid_close_ahead(lines, idx)
            self.in_fence = has_close
            self.in_table = has_close
            self.table_in_quotes = False
            self.fence_closed_ahead = has_close
            self.fence_opener = "other" if has_close else None
            has_explicit_title = bool(re.search(r'title\s*=\s*["\'][^"\']+["\']', stripped, re.IGNORECASE))
            self.table_expect_comment_title = not has_explicit_title
            self.table_delimiter = _detect_table_delimiter(lines, idx, has_explicit_title)
            return "table_opener"

        if stripped.startswith(":::toc"):
            self.fence_opener = None
            self.fence_closed_ahead = False
            return "toc_opener"

        if stripped.startswith(":::"):
            has_close = _has_valid_close_ahead(lines, idx)
            self.in_fence = has_close
            self.in_table = False
            self.table_in_quotes = False
            self.table_expect_comment_title = False
            self.fence_closed_ahead = has_close
            self.fence_opener = (
                ("appendix" if stripped.startswith(":::appendix") else "other")
                if has_close
                else None
            )
            return "other_opener"

        return "outside"


def _format_csv_cells(cells: list[str], delimiter: str = ",") -> str:
    formatted: list[str] = []
    for c in cells:
        if delimiter in c or '"' in c or "\n" in c:
            escaped = c.replace('"', '""')
            formatted.append(f'"{escaped}"')
        else:
            formatted.append(c)
    return f"{delimiter} ".join(formatted)


def lint_markdown(markdown: str) -> list[dict[str, Any]]:
    """Validate Markdown against STO SGAU 02068410-004-2018 rules and return structured issues."""
    errors: list[dict[str, Any]] = []
    lines = markdown.replace("\r\n", "\n").split("\n")
    parsed = parse_markdown_to_sto(markdown)

    state = _FenceState()
    table_lines: list[int] = []
    figure_lines: list[int] = []
    last_heading_level = 0
    in_display_math = False

    for idx, raw_line in enumerate(lines):
        stripped = raw_line.strip()
        action = state.step(lines, idx, raw_line, stripped)

        if action == "table_row":
            cells = _parse_csv_cells(raw_line, state.table_delimiter)
            if any(c == "" for c in cells):
                errors.append(
                    {
                        "id": f"err_tab_empty_{idx}",
                        "line": idx + 1,
                        "severity": "info",
                        "category": "tables",
                        "title": "Пустые ячейки в таблице",
                        "message": "По СТО п. 6.2.7 пустые ячейки таблицы не допускаются — при отсутствии данных ставится прочерк «-».",
                        "ruleCode": "STO-6.2.7",
                    }
                )
            continue

        if action == "table_opener":
            table_lines.append(idx + 1)
            if re.search(r'title\s*=\s*["\'][^"\']+\.["\']', stripped, re.IGNORECASE):
                errors.append(
                    {
                        "id": f"err_tab_raw_dot_{idx}",
                        "line": idx + 1,
                        "severity": "error",
                        "category": "tables",
                        "title": "Точка в названии таблицы",
                        "message": "По СТО п. 6.2.4 точка в конце названия таблицы не ставится.",
                        "ruleCode": "STO-6.2.4",
                    }
                )
            continue

        if action != "outside":
            continue

        if stripped.startswith("$$"):
            if not (stripped.endswith("$$") and len(stripped) >= 4):
                in_display_math = not in_display_math
            continue
        if in_display_math:
            continue

        dash_m = _LIST_ITEM_RE.match(raw_line)
        dash_subject = dash_m.group(3) if dash_m else raw_line
        if normalize_dashes(dash_subject) != dash_subject:
            errors.append(
                {
                    "id": f"err_dash_{idx}",
                    "line": idx + 1,
                    "severity": "info",
                    "category": "typography",
                    "title": "Длинное тире вместо среднего",
                    "message": "По СТО СГАУ и правилам русской типографики в тексте следует использовать среднее тире «–».",
                    "ruleCode": "STO-3.2",
                }
            )

        # 1. Headings (STO 4.1.2, 4.1.5, 4.1.7)
        if stripped.startswith("#"):
            m = re.match(r"^(#+)\s*(.*)$", stripped)
            if m:
                level = len(m.group(1))
                text = m.group(2).strip()
                if not text:
                    errors.append(
                        {
                            "id": f"err_h_empty_{idx}",
                            "line": idx + 1,
                            "severity": "error",
                            "category": "headings",
                            "title": "Пустой заголовок",
                            "message": f"Заголовок уровня {level} не содержит текста.",
                            "ruleCode": "STO-4.1.5",
                        }
                    )
                if text.endswith("."):
                    errors.append(
                        {
                            "id": f"err_h_dot_{idx}",
                            "line": idx + 1,
                            "severity": "error",
                            "category": "headings",
                            "title": "Точка в конце заголовка",
                            "message": f'По СТО 02068410-004-2018 п. 4.1.5 точка в конце заголовка не ставится: "{text}".',
                            "ruleCode": "STO-4.1.5",
                        }
                    )
                upper = text.rstrip(".").upper()
                if upper in STRUCTURAL_HEADINGS and text.rstrip(".") != upper:
                    errors.append(
                        {
                            "id": f"err_h_case_{idx}",
                            "line": idx + 1,
                            "severity": "warning",
                            "category": "headings",
                            "title": "Регистр структурного элемента",
                            "message": f'Заголовок структурного элемента "{text}" по СТО п. 4.1.2 должен печататься ПРОПИСНЫМИ: "{upper}".',
                            "ruleCode": "STO-4.1.2",
                        }
                    )
                if level > last_heading_level + 1 and last_heading_level > 0:
                    errors.append(
                        {
                            "id": f"err_h_skip_{idx}",
                            "line": idx + 1,
                            "severity": "warning",
                            "category": "headings",
                            "title": "Нарушена иерархия разделов",
                            "message": f"Переход с уровня {last_heading_level} сразу на уровень {level}. Соблюдайте последовательность 1 → 1.1 → 1.1.1 (п. 4.1.7).",
                            "ruleCode": "STO-4.1.7",
                        }
                    )
                last_heading_level = level
            continue

        # 2. Lists (STO 4.1.10 & Milchin-Cheltsova)
        lm = _LIST_ITEM_RE.match(raw_line)
        if lm:
            cur_indent = _indent_len(lm.group(1))
            marker = lm.group(2)
            item_text = lm.group(3).strip()

            # Check preceding non-empty line for colon if first item of top-level list
            prev_idx = idx - 1
            while prev_idx >= 0 and not lines[prev_idx].strip():
                prev_idx -= 1
            if prev_idx >= 0 and not _is_list_line(lines[prev_idx]):
                prev_trim = lines[prev_idx].strip()
                if not prev_trim.endswith(":") and not prev_trim.startswith("#"):
                    errors.append(
                        {
                            "id": f"err_list_colon_{idx}",
                            "line": prev_idx + 1,
                            "severity": "warning",
                            "category": "lists",
                            "title": "Отсутствует двоеточие перед перечислением",
                            "message": "Вводное предложение перед перечнем, как правило, должно заканчиваться двоеточием «:» (СТО п. 4.1.10).",
                            "ruleCode": "STO-4.1.10",
                        }
                    )

            # Check forbidden letters in alpha list: ё, з, й, о, ч, ь, ы, ъ
            am = _ALPHA_MARKER_RE.match(marker)
            if am and am.group(1).upper() in FORBIDDEN_RU_LETTERS:
                errors.append(
                    {
                        "id": f"err_list_letter_{idx}",
                        "line": idx + 1,
                        "severity": "error",
                        "category": "lists",
                        "title": f'Запрещенная буква перечисления «{am.group(1)}»',
                        "message": "По СТО п. 4.1.10 для буквенных перечислений запрещены буквы ё, з, й, о, ч, ь, ы, ъ.",
                        "ruleCode": "STO-4.1.10",
                    }
                )

            # Lowercase check for '-', 'а)', '1)' markers (preserving acronyms like DOCX, СТО)
            is_paren_or_dash = marker in ("-", "*", "•", "—") or marker.endswith(")")
            if is_paren_or_dash and item_text and not _starts_with_acronym(item_text):
                first_ch = item_text[0]
                if first_ch.isupper() and first_ch.isalpha():
                    errors.append(
                        {
                            "id": f"err_list_case_{idx}",
                            "line": idx + 1,
                            "severity": "warning",
                            "category": "lists",
                            "title": "Заглавная буква в элементе перечисления",
                            "message": f'Элементы перечисления с маркером "{marker}" должны начинаться со строчной буквы: "{item_text[:28]}...".',
                            "ruleCode": "STO-4.1.10",
                        }
                    )

            # Check next non-empty line to determine expected punctuation
            nxt_idx = idx + 1
            while nxt_idx < len(lines) and not lines[nxt_idx].strip():
                nxt_idx += 1
            nxt_match = _LIST_ITEM_RE.match(lines[nxt_idx]) if nxt_idx < len(lines) else None

            if nxt_match:
                nxt_indent = _indent_len(nxt_match.group(1))
                if nxt_indent > cur_indent:
                    if not item_text.endswith(":"):
                        errors.append(
                            {
                                "id": f"err_list_subcolon_{idx}",
                                "line": idx + 1,
                                "severity": "warning",
                                "category": "lists",
                                "title": "Ожидается двоеточие перед вложенным перечнем",
                                "message": "Перед вложенным перечислением элемент должен заканчиваться двоеточием «:».",
                                "ruleCode": "STO-4.1.10",
                            }
                        )
                else:
                    if not item_text.endswith((";", ",")):
                        errors.append(
                            {
                                "id": f"err_list_semi_{idx}",
                                "line": idx + 1,
                                "severity": "warning",
                                "category": "lists",
                                "title": "Неверный знак в конце элемента списка",
                                "message": "Промежуточные пункты перечисления должны заканчиваться «;» (или «,» для простых элементов).",
                                "ruleCode": "STO-4.1.10",
                            }
                        )
            else:
                if not item_text.endswith("."):
                    errors.append(
                        {
                            "id": f"err_list_end_{idx}",
                            "line": idx + 1,
                            "severity": "warning",
                            "category": "lists",
                            "title": "Пропущена точка в конце перечисления",
                            "message": "Последний элемент перечисления должен заканчиваться точкой «.».",
                            "ruleCode": "STO-4.1.10",
                        }
                    )
            continue

        # 3. Figures (STO 6.1.8)
        fig_m = re.match(r"^!\[(.*?)\]\((.+)\)$", stripped)
        if fig_m:
            figure_lines.append(idx + 1)
            title = fig_m.group(1).strip()
            if not title:
                errors.append(
                    {
                        "id": f"err_fig_empty_{idx}",
                        "line": idx + 1,
                        "severity": "error",
                        "category": "figures",
                        "title": "Иллюстрация без подписи",
                        "message": "По СТО п. 6.1.8 каждый рисунок должен иметь наименование: ![Название](ссылка).",
                        "ruleCode": "STO-6.1.8",
                    }
                )
            elif title.endswith("."):
                errors.append(
                    {
                        "id": f"err_fig_dot_{idx}",
                        "line": idx + 1,
                        "severity": "error",
                        "category": "figures",
                        "title": "Точка в подписи рисунка",
                        "message": "По СТО п. 6.1.8 точка в конце подрисуночной подписи не ставится.",
                        "ruleCode": "STO-6.1.8",
                    }
                )

    # 4. Tables, Figures & Appendices
    prose_parts: list[str] = []
    for block in parsed.blocks:
        if block["type"] == "paragraph":
            prose_parts.append(block.get("text", ""))
        elif block["type"] == "list":
            for item in block.get("items", []):
                prose_parts.append(item.text)
        elif block["type"] == "appendix":
            if block.get("content"):
                prose_parts.append(block["content"])

    prose_text = "\n".join(prose_parts)
    referenced_tables = _collect_referenced_numbers(prose_text, _TABLE_REF_RE)
    referenced_figures = _collect_referenced_numbers(prose_text, _FIGURE_REF_RE)

    seen_fig_idx = 0
    for block in parsed.blocks:
        if block["type"] == "table":
            t_num = block["table_number"]
            if not block.get("title_explicit", False):
                issue: dict[str, Any] = {
                    "id": f"err_tab_title_{t_num}",
                    "severity": "warning",
                    "category": "tables",
                    "title": f"Таблица {t_num} без названия",
                    "message": f'По СТО п. 6.2.4 над таблицей указывается: "Таблица {t_num} – Название".',
                    "ruleCode": "STO-6.2.4",
                }
                if 1 <= t_num <= len(table_lines):
                    issue["line"] = table_lines[t_num - 1]
                errors.append(issue)
            if t_num not in referenced_tables:
                ref_issue: dict[str, Any] = {
                    "id": f"err_tab_ref_{t_num}",
                    "severity": "warning",
                    "category": "tables",
                    "title": f"Нет ссылки на таблицу {t_num} в тексте",
                    "message": f"По СТО п. 6.2.1 на каждую таблицу должна быть дана ссылка в тексте документа (например, «в таблице {t_num}» или «(см. таблицу {t_num})»).",
                    "ruleCode": "STO-6.2.1",
                }
                if 1 <= t_num <= len(table_lines):
                    ref_issue["line"] = table_lines[t_num - 1]
                errors.append(ref_issue)
        elif block["type"] == "figure":
            f_num = block["figure_number"]
            line_no = figure_lines[seen_fig_idx] if seen_fig_idx < len(figure_lines) else None
            seen_fig_idx += 1
            if f_num not in referenced_figures:
                fig_issue: dict[str, Any] = {
                    "id": f"err_fig_ref_{f_num}",
                    "severity": "warning",
                    "category": "figures",
                    "title": f"Нет ссылки на рисунок {f_num} в тексте",
                    "message": f"По СТО п. 6.1.1 на каждый рисунок должна быть дана ссылка в тексте документа (например, «на рисунке {f_num}» или «(рисунок {f_num})»).",
                    "ruleCode": "STO-6.1.1",
                }
                if line_no is not None:
                    fig_issue["line"] = line_no
                errors.append(fig_issue)
        elif block["type"] == "appendix":
            if block["letter"].upper() in FORBIDDEN_RU_LETTERS:
                errors.append(
                    {
                        "id": f"err_app_{block['letter']}",
                        "severity": "error",
                        "category": "headings",
                        "title": f"Недопустимая буква приложения: {block['letter']}",
                        "message": "По СТО п. 5.10.6 запрещены буквы Ё, З, Й, О, Ч, Ь, Ъ, Ы.",
                        "ruleCode": "STO-5.10.6",
                    }
                )

    return errors


def autofix_markdown(markdown: str) -> tuple[str, int]:
    """Automatically fix headings, lists, punctuation, captions, and empty cells per STO SGAU."""
    changes = 0
    lines = markdown.replace("\r\n", "\n").split("\n")
    out: list[str] = []
    state = _FenceState()
    in_display_math = False

    for idx, raw_line in enumerate(lines):
        stripped = raw_line.strip()
        action = state.step(lines, idx, raw_line, stripped)

        if action == "table_row":
            parts = _parse_csv_cells(raw_line, state.table_delimiter)
            if any(p == "" for p in parts):
                fixed_parts = [p if p != "" else "-" for p in parts]
                raw_line = _format_csv_cells(fixed_parts, state.table_delimiter)
                changes += 1
            out.append(raw_line)
            continue

        if action == "table_opener":
            if re.search(r"title\s*=", raw_line, re.IGNORECASE):
                def _strip_dot(m: re.Match[str]) -> str:
                    nonlocal changes
                    t = m.group(1)
                    if t.endswith("."):
                        changes += 1
                        return f'title="{t.rstrip(".")}"'
                    return m.group(0)

                raw_line = re.sub(r'title\s*=\s*["\']([^"\']+)["\']', _strip_dot, raw_line, flags=re.IGNORECASE)
            out.append(raw_line)
            continue

        if action != "outside":
            out.append(raw_line)
            continue

        if stripped.startswith("$$"):
            if not (stripped.endswith("$$") and len(stripped) >= 4):
                in_display_math = not in_display_math
            out.append(raw_line)
            continue

        if in_display_math:
            out.append(raw_line)
            continue

        # Headings
        if stripped.startswith("#"):
            m = re.match(r"^(\s*#+\s*)(.*)$", raw_line)
            if m:
                prefix, text = m.group(1), m.group(2).strip()
                dashed = normalize_dashes(text)
                if dashed != text:
                    text = dashed
                    changes += 1
                if text.endswith("."):
                    text = text.rstrip(".")
                    changes += 1
                upper = text.upper()
                if upper in STRUCTURAL_HEADINGS and text != upper:
                    text = upper
                    changes += 1
                out.append(f"{prefix}{text}")
                continue

        # Figures
        fig_m = re.match(r"^!\[(.*)\]\((.+)\)$", stripped)
        if fig_m:
            title, src = fig_m.group(1).strip(), fig_m.group(2).strip()
            dashed_title = normalize_dashes(title)
            if dashed_title != title:
                title = dashed_title
                changes += 1
            if title.endswith("."):
                title = title.rstrip(".")
                changes += 1
            out.append(f"![{title}]({src})")
            continue

        # Lists
        lm = _LIST_ITEM_RE.match(raw_line)
        if lm:
            leading_ws, marker, item_text = lm.group(1), lm.group(2), lm.group(3).strip()
            cur_indent = _indent_len(leading_ws)
            dashed_item = normalize_dashes(item_text)
            if dashed_item != item_text:
                item_text = dashed_item
                changes += 1

            # Add colon to preceding intro line if needed
            prev_idx = len(out) - 1
            while prev_idx >= 0 and not out[prev_idx].strip():
                prev_idx -= 1
            if prev_idx >= 0 and not _is_list_line(out[prev_idx]):
                prev_s = out[prev_idx].strip()
                if not prev_s.endswith(":") and not prev_s.startswith("#") and (
                    prev_s.endswith(".") or prev_s[-1] not in "!?:;"
                ):
                    out[prev_idx] = re.sub(r"[.\s]+$", "", out[prev_idx]) + ":"
                    changes += 1

            # Normalize '*' or '•' bullet to '-' per STO 4.1.10
            if marker in ("*", "•", "—"):
                marker = "-"
                changes += 1

            # Lowercase only safe whitelisted first words; keep proper nouns and acronyms intact.
            if (marker == "-" or marker.endswith(")")) and item_text:
                if item_text[0].isupper() and item_text[0].isalpha() and _can_lowercase_first_word(item_text):
                    item_text = item_text[0].lower() + item_text[1:]
                    changes += 1

            # Look ahead to next non-empty line
            nxt_idx = idx + 1
            while nxt_idx < len(lines) and not lines[nxt_idx].strip():
                nxt_idx += 1
            nxt_match = _LIST_ITEM_RE.match(lines[nxt_idx]) if nxt_idx < len(lines) else None

            if nxt_match:
                nxt_indent = _indent_len(nxt_match.group(1))
                if nxt_indent > cur_indent:
                    if not item_text.endswith(":"):
                        item_text = item_text.rstrip(".,;:") + ":"
                        changes += 1
                else:
                    if not item_text.endswith((";", ",")):
                        item_text = item_text.rstrip(".,;:") + ";"
                        changes += 1
            else:
                if not item_text.endswith("."):
                    item_text = item_text.rstrip(".,;:") + "."
                    changes += 1

            out.append(f"{leading_ws}{marker} {item_text}")
            continue

        normalized_line = normalize_dashes(raw_line)
        if normalized_line != raw_line:
            raw_line = normalized_line
            changes += 1
        out.append(raw_line)

    return "\n".join(out), changes
