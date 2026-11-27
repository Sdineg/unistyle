import { LintMessage } from '../types/document';
import {
  advanceQuoteState,
  detectCsvDelimiter,
  parseCsvRow,
  type CsvDelimiter,
} from './csvTableParser';
import { ParseResult, STRUCTURAL_HEADINGS, isFenceOpener } from './parser';
import { normalizeDashes } from './typography';

const FORBIDDEN_RU_LETTERS = new Set(['Ё', 'З', 'Й', 'О', 'Ч', 'Ь', 'Ъ', 'Ы']);
const LIST_ITEM_RE = /^(\s*)([-*•—]|(?:\d+|[а-яёa-z])[\.\)])\s+(.*)$/i;

function indentLen(raw: string): number {
  return raw.replace(/\t/g, '  ').length;
}

function startsWithAcronym(text: string): boolean {
  return /^[А-ЯЁA-Z]{2,}/.test(text);
}

export function lintDocument(markdown: string, parseResult: ParseResult): LintMessage[] {
  const errors: LintMessage[] = [];
  const lines = markdown.replace(/\r\n/g, '\n').split('\n');

  let inFence = false;
  let inTable = false;
  let tableInQuotes = false;
  let tableDelimiter: CsvDelimiter = ',';
  let fenceOpener: 'appendix' | 'other' | null = null;
  let fenceClosedAhead = false;
  let tableCounter = 0;
  let lastHeadingLevel = 0;
  let inDisplayMath = false;

  // Valid close means the first exact `:::` comes before any new opener.
  const hasValidCloseAhead = (fromIdx: number): boolean => {
    let closeIdx = -1;
    let openerIdx = -1;
    for (let i = fromIdx + 1; i < lines.length; i++) {
      const trimmed = lines[i].trim();
      if (closeIdx === -1 && trimmed === ':::') closeIdx = i;
      if (openerIdx === -1 && isFenceOpener(trimmed)) openerIdx = i;
      if (closeIdx !== -1 && openerIdx !== -1) break;
    }
    return closeIdx !== -1 && (openerIdx === -1 || closeIdx < openerIdx);
  };

  for (let idx = 0; idx < lines.length; idx++) {
    const rawLine = lines[idx];
    const line = rawLine.trim();

    if (line === ':::') {
      inFence = false;
      inTable = false;
      tableInQuotes = false;
      fenceOpener = null;
      fenceClosedAhead = false;
      continue;
    }

    // A new opener terminates an unterminated outer block. Check it BEFORE
    // table-row parsing so `:::bib` is not treated as CSV data.
    if ((inFence || inTable) && isFenceOpener(line)) {
      inFence = false;
      inTable = false;
      tableInQuotes = false;
      fenceOpener = null;
      fenceClosedAhead = false;
    }

    // Without a valid closing fence a `#` line means the table/bib block is
    // unterminated: stop it and lint the line as a normal heading. With a valid
    // close it is regular content (e.g. a table comment-title). Appendix keeps
    // headings in both cases.
    if (
      (inFence || inTable) &&
      line.startsWith('#') &&
      fenceOpener !== 'appendix' &&
      !fenceClosedAhead
    ) {
      inFence = false;
      inTable = false;
      tableInQuotes = false;
      fenceOpener = null;
      fenceClosedAhead = false;
    }

    if (inTable && line) {
      if (tableInQuotes) {
        tableInQuotes = advanceQuoteState(rawLine, true, tableDelimiter);
        continue;
      }

      // An opening quoted field may contain empty-looking separators before the
      // quote; do not report those as empty table cells.
      if (advanceQuoteState(rawLine, false, tableDelimiter)) {
        tableInQuotes = true;
        continue;
      }

      const cells = parseCsvRow(rawLine, tableDelimiter);
      if (cells.some((c) => c === '')) {
        errors.push({
          id: `err_tab_empty_${idx}`,
          line: idx + 1,
          severity: 'info',
          category: 'tables',
          title: 'Пустые ячейки в таблице',
          message: 'По СТО п. 6.2.7 пустые ячейки таблицы не допускаются — при отсутствии данных ставится прочерк «-».',
          ruleCode: 'STO-6.2.7',
        });
      }
      tableInQuotes = false;
      continue;
    }

    if (inFence) continue;

    if (line.startsWith('$$')) {
      if (!(line.endsWith('$$') && line.length >= 4)) {
        inDisplayMath = !inDisplayMath;
      }
      continue;
    }
    if (inDisplayMath) continue;

    const dashSubject = rawLine.match(LIST_ITEM_RE)?.[3] ?? rawLine;
    if (normalizeDashes(dashSubject) !== dashSubject) {
      errors.push({
        id: `err_dash_${idx}`,
        line: idx + 1,
        severity: 'info',
        category: 'typography',
        title: 'Длинное тире вместо среднего',
        message: 'По СТО СГАУ и правилам русской типографики в тексте следует использовать среднее тире «–».',
        ruleCode: 'STO-3.2',
      });
    }

    if (line.startsWith(':::table')) {
      const hasClose = hasValidCloseAhead(idx);
      inFence = hasClose;
      inTable = hasClose;
      tableInQuotes = false;
      fenceClosedAhead = hasClose;
      fenceOpener = hasClose ? 'other' : null;
      tableCounter++;
      tableDelimiter = detectCsvDelimiter(lines.slice(idx + 1, idx + 6).join('\n'));

      if (/title=["'][^"']+\.["']/.test(line)) {
        errors.push({
          id: `err_tab_raw_dot_${idx}`,
          line: idx + 1,
          severity: 'error',
          category: 'tables',
          title: 'Точка в названии таблицы',
          message: 'По СТО 02068410-004-2018 п. 6.2.4 точка в конце названия таблицы не ставится.',
          ruleCode: 'STO-6.2.4',
        });
      }

      const titleMatch = line.match(/title\s*=\s*["']([^"']*)["']/i);
      const hasTitleAttr = !!titleMatch && titleMatch[1].trim().length > 0;
      if (!hasTitleAttr) {
        const firstInner = lines
          .slice(idx + 1)
          .find((l) => l.trim() && l.trim() !== ':::');
        const hasCommentTitle =
          !!firstInner &&
          (firstInner.trim().startsWith('#') || firstInner.trim().startsWith('//'));
        if (!hasCommentTitle) {
          errors.push({
            id: `err_tab_no_title_${idx}`,
            line: idx + 1,
            severity: 'warning',
            category: 'tables',
            title: `Таблица ${tableCounter} без названия`,
            message:
              'По СТО п. 6.2.4 таблица должна иметь название. Добавьте title="..." в заголовок :::table.',
            ruleCode: 'STO-6.2.4',
          });
        }
      }
      continue;
    }

    if (line.startsWith(':::toc')) {
      fenceOpener = null;
      fenceClosedAhead = false;
      continue;
    }

    if (line.startsWith(':::')) {
      inFence = hasValidCloseAhead(idx);
      inTable = false;
      tableInQuotes = false;
      fenceClosedAhead = inFence;
      fenceOpener = inFence
        ? line.startsWith(':::appendix')
          ? 'appendix'
          : 'other'
        : null;
      continue;
    }

    // 1. Headings (STO 4.1.2, 4.1.5, 4.1.7)
    if (line.startsWith('#')) {
      const match = line.match(/^(#+)\s*(.*)$/);
      if (match) {
        const level = match[1].length;
        const text = match[2].trim();

        if (!text) {
          errors.push({
            id: `err_h_empty_${idx}`,
            line: idx + 1,
            severity: 'error',
            category: 'headings',
            title: 'Пустой заголовок',
            message: `Заголовок уровня ${level} не содержит текста.`,
            ruleCode: 'STO-4.1.5',
          });
        }

        if (text.endsWith('.')) {
          errors.push({
            id: `err_h_dot_${idx}`,
            line: idx + 1,
            severity: 'error',
            category: 'headings',
            title: 'Точка в конце заголовка',
            message: `По СТО 02068410-004-2018 п. 4.1.5 точку в конце заголовка ставить не допускается: "${text}".`,
            ruleCode: 'STO-4.1.5',
          });
        }

        const upper = text.replace(/\.+$/, '').toUpperCase();
        if (STRUCTURAL_HEADINGS.has(upper) && text.replace(/\.+$/, '') !== upper) {
          errors.push({
            id: `err_h_case_${idx}`,
            line: idx + 1,
            severity: 'warning',
            category: 'headings',
            title: 'Регистр структурного элемента',
            message: `Структурный заголовок "${text}" по СТО п. 4.1.2 следует печатать ПРОПИСНЫМИ буквами: "${upper}".`,
            ruleCode: 'STO-4.1.2',
          });
        }

        if (level > lastHeadingLevel + 1 && lastHeadingLevel > 0) {
          errors.push({
            id: `err_h_skip_${idx}`,
            line: idx + 1,
            severity: 'warning',
            category: 'headings',
            title: 'Пропуск уровня заголовка',
            message: `Переход с уровня ${lastHeadingLevel} сразу на уровень ${level}. Соблюдайте иерархию 1 → 1.1 → 1.1.1 (п. 4.1.7).`,
            ruleCode: 'STO-4.1.7',
          });
        }
        lastHeadingLevel = level;
      }
      continue;
    }

    // 2. Lists (STO 4.1.10 & Milchin-Cheltsova)
    const lm = rawLine.match(LIST_ITEM_RE);
    if (lm) {
      const curIndent = indentLen(lm[1]);
      const marker = lm[2];
      const itemText = lm[3].trim();

      let prevIdx = idx - 1;
      while (prevIdx >= 0 && !lines[prevIdx].trim()) {
        prevIdx--;
      }
      if (prevIdx >= 0 && !LIST_ITEM_RE.test(lines[prevIdx])) {
        const prevLine = lines[prevIdx].trim();
        if (!prevLine.endsWith(':') && !prevLine.startsWith('#')) {
          errors.push({
            id: `err_list_colon_${idx}`,
            line: prevIdx + 1,
            severity: 'warning',
            category: 'lists',
            title: 'Отсутствует двоеточие перед перечислением',
            message: 'Вводное предложение перед перечнем по СТО п. 4.1.10 заканчивается двоеточием «:».',
            ruleCode: 'STO-4.1.10',
          });
        }
      }

      const alphaMatch = marker.match(/^([а-яё])\)$/i);
      if (alphaMatch && FORBIDDEN_RU_LETTERS.has(alphaMatch[1].toUpperCase())) {
        errors.push({
          id: `err_list_letter_${idx}`,
          line: idx + 1,
          severity: 'error',
          category: 'lists',
          title: `Запрещенная буква перечисления «${alphaMatch[1]}»`,
          message: 'По СТО п. 4.1.10 запрещено использовать буквы ё, з, й, о, ч, ь, ы, ъ.',
          ruleCode: 'STO-4.1.10',
        });
      }

      const isParenOrDash = ['-', '*', '•', '—'].includes(marker) || marker.endsWith(')');
      const firstChar = itemText.charAt(0);
      if (
        isParenOrDash &&
        !startsWithAcronym(itemText) &&
        firstChar &&
        firstChar === firstChar.toUpperCase() &&
        /[А-ЯЁA-Z]/.test(firstChar)
      ) {
        errors.push({
          id: `err_list_case_${idx}`,
          line: idx + 1,
          severity: 'warning',
          category: 'lists',
          title: 'Заглавная буква в элементе перечисления',
          message: `Элементы с маркером "${marker}" начинаются со строчной буквы: "${itemText.slice(0, 26)}...".`,
          ruleCode: 'STO-4.1.10',
        });
      }

      let nxtIdx = idx + 1;
      while (nxtIdx < lines.length && !lines[nxtIdx].trim()) {
        nxtIdx++;
      }
      const nxtMatch = nxtIdx < lines.length ? lines[nxtIdx].match(LIST_ITEM_RE) : null;

      if (nxtMatch) {
        const nxtIndent = indentLen(nxtMatch[1]);
        if (nxtIndent > curIndent) {
          if (!itemText.endsWith(':')) {
            errors.push({
              id: `err_list_subcolon_${idx}`,
              line: idx + 1,
              severity: 'warning',
              category: 'lists',
              title: 'Ожидается двоеточие перед вложенным перечнем',
              message: 'Перед вложенным перечислением элемент должен заканчиваться двоеточием «:».',
              ruleCode: 'STO-4.1.10',
            });
          }
        } else if (!itemText.endsWith(';') && !itemText.endsWith(',')) {
          errors.push({
            id: `err_list_semi_${idx}`,
            line: idx + 1,
            severity: 'warning',
            category: 'lists',
            title: 'Неверный знак в конце элемента списка',
            message: 'Промежуточные пункты перечисления заканчиваются «;» (или «,» для простых элементов).',
            ruleCode: 'STO-4.1.10',
          });
        }
      } else if (!itemText.endsWith('.')) {
        errors.push({
          id: `err_list_end_${idx}`,
          line: idx + 1,
          severity: 'warning',
          category: 'lists',
          title: 'Пропущена точка в конце перечисления',
          message: 'Последний элемент перечисления должен заканчиваться точкой «.».',
          ruleCode: 'STO-4.1.10',
        });
      }
    }

    // 3. Figures (STO 6.1.8)
    const figM = line.match(/^!\[(.*?)\]\((.+)\)$/);
    if (figM) {
      const figTitle = figM[1].trim();
      if (!figTitle) {
        errors.push({
          id: `err_fig_empty_${idx}`,
          line: idx + 1,
          severity: 'error',
          category: 'figures',
          title: 'Иллюстрация без подписи',
          message: 'По СТО п. 6.1.8 каждый рисунок должен иметь подрисуночную подпись без точки в конце.',
          ruleCode: 'STO-6.1.8',
        });
      } else if (figTitle.endsWith('.')) {
        errors.push({
          id: `err_fig_dot_${idx}`,
          line: idx + 1,
          severity: 'error',
          category: 'figures',
          title: 'Точка в подписи рисунка',
          message: 'По СТО п. 6.1.8 точка в конце наименования рисунка не ставится.',
          ruleCode: 'STO-6.1.8',
        });
      }
    }
  }

  // 4. Appendices (STO 5.10.6)
  for (const block of parseResult.blocks) {
    if (block.type === 'appendix' && FORBIDDEN_RU_LETTERS.has(block.letter.toUpperCase())) {
      errors.push({
        id: `err_app_letter_${block.letter}`,
        severity: 'error',
        category: 'headings',
        title: `Недопустимая буква приложения: ${block.letter}`,
        message: 'По СТО п. 5.10.6 запрещено использовать буквы Ё, З, Й, О, Ч, Ь, Ъ, Ы.',
        ruleCode: 'STO-5.10.6',
      });
    }
  }

  return errors;
}
