"""Structure validator and automatic style corrector for STO SGAU 02068410-004-2018."""

from __future__ import annotations

import csv
import re
from typing import Any

from app.services.sto_parser import STRUCTURAL_HEADINGS, detect_csv_delimiter, parse_markdown_to_sto

FORBIDDEN_RU_LETTERS = {"Ё", "З", "Й", "О", "Ч", "Ь", "Ъ", "Ы"}
_LIST_ITEM_RE = re.compile(r"^(\s*)([-*•—]|(?:\d+|[а-яёa-z])[\.\)])\s+(.*)$", re.IGNORECASE)
_ALPHA_MARKER_RE = re.compile(r"^([а-яё])\)$", re.IGNORECASE)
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


def _parse_csv_cells(raw_line: str) -> list[str]:
    delimiter = detect_csv_delimiter(raw_line)
    row = next(csv.reader([raw_line], delimiter=delimiter, skipinitialspace=True), [])
    return [c.strip() for c in row]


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

    # Track blocks we should skip for raw line checks (inside :::table, :::bib, :::appendix)
    in_fence = False
    last_heading_level = 0

    for idx, raw_line in enumerate(lines):
        stripped = raw_line.strip()
        if stripped.startswith(":::"):
            if in_fence:
                if stripped == ":::":
                    in_fence = False
            elif stripped != ":::" and not stripped.startswith(":::toc"):
                if any(lines[j].strip() == ":::" for j in range(idx + 1, len(lines))):
                    in_fence = True
            continue
        if in_fence:
            continue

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

    # 3. Figures (STO 6.1.8)
    for idx, raw_line in enumerate(lines):
        m = re.match(r"^!\[(.*?)\]\((.+)\)$", raw_line.strip())
        if m:
            title = m.group(1).strip()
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

    # 4. Tables & Appendices
    for block in parsed.blocks:
        if block["type"] == "table":
            t_num = block["table_number"]
            if not block.get("title_explicit", False):
                errors.append(
                    {
                        "id": f"err_tab_title_{t_num}",
                        "severity": "warning",
                        "category": "tables",
                        "title": f"Таблица {t_num} без названия",
                        "message": f'По СТО п. 6.2.4 над таблицей указывается: "Таблица {t_num} – Название".',
                        "ruleCode": "STO-6.2.4",
                    }
                )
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

    # Check raw table lines for literal empty CSV cells
    in_table = False
    for idx, raw_line in enumerate(lines):
        s = raw_line.strip()
        if s.startswith(":::table"):
            if any(lines[j].strip() == ":::" for j in range(idx + 1, len(lines))):
                in_table = True
            if re.search(r'title=["\'][^"\']+\.["\']', s):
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
        if in_table and s == ":::":
            in_table = False
            continue
        if in_table and s:
            cells = _parse_csv_cells(raw_line)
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

    return errors


def autofix_markdown(markdown: str) -> tuple[str, int]:
    """Automatically fix headings, lists, punctuation, captions, and empty cells per STO SGAU."""
    changes = 0
    lines = markdown.replace("\r\n", "\n").split("\n")
    out: list[str] = []
    in_fence = False
    in_table = False

    for idx, raw_line in enumerate(lines):
        stripped = raw_line.strip()

        if stripped.startswith(":::table"):
            has_close = any(lines[j].strip() == ":::" for j in range(idx + 1, len(lines)))
            in_fence = has_close
            in_table = has_close
            if 'title="' in raw_line or "title='" in raw_line:
                def _strip_dot(m: re.Match[str]) -> str:
                    nonlocal changes
                    t = m.group(1)
                    if t.endswith("."):
                        changes += 1
                        return f'title="{t.rstrip(".")}"'
                    return m.group(0)

                raw_line = re.sub(r'title=["\']([^"\']+)["\']', _strip_dot, raw_line)
            out.append(raw_line)
            continue

        if stripped == ":::":
            in_fence = False
            in_table = False
            out.append(raw_line)
            continue

        if stripped.startswith(":::") and not stripped.startswith(":::toc"):
            in_fence = any(lines[j].strip() == ":::" for j in range(idx + 1, len(lines)))
            in_table = False
            out.append(raw_line)
            continue

        if in_table and stripped:
            parts = _parse_csv_cells(raw_line)
            if any(p == "" for p in parts):
                fixed_parts = [p if p != "" else "-" for p in parts]
                delimiter = detect_csv_delimiter(raw_line)
                raw_line = _format_csv_cells(fixed_parts, delimiter)
                changes += 1
            out.append(raw_line)
            continue

        if in_fence:
            out.append(raw_line)
            continue

        # Headings
        if stripped.startswith("#"):
            m = re.match(r"^(\s*#+\s*)(.*)$", raw_line)
            if m:
                prefix, text = m.group(1), m.group(2).strip()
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

        out.append(raw_line)

    return "\n".join(out), changes
