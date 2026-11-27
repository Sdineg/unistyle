import {
  advanceQuoteState,
  detectCsvDelimiter,
  formatCsvRow,
  parseCsvRow,
  type CsvDelimiter,
} from './csvTableParser';
import { STRUCTURAL_HEADINGS, isFenceOpener } from './parser';
import { normalizeDashes } from './typography';

const LIST_ITEM_RE = /^(\s*)([-*•—]|(?:\d+|[а-яёa-z])[\.\)])\s+(.*)$/i;

/**
 * Conservative list of sentence-starting words that are safe to lowercase in
 * list items. Matches the backend autofix policy; proper nouns ("Москва") and
 * abbreviations ("ГОСТ", "РФ") are never touched.
 */
const SAFE_FIRST_WORDS = new Set<string>([
  'это', 'этот', 'эта', 'эти', 'данный', 'данная', 'данное', 'данные',
  'первый', 'первая', 'первое', 'первые', 'второй', 'вторая', 'второе',
  'третий', 'основной', 'основная', 'основное', 'основные', 'необходимо',
  'следует', 'например', 'также', 'при', 'для', 'в', 'во', 'на', 'из',
  'по', 'с', 'со', 'к', 'ко', 'о', 'об', 'от', 'до', 'за', 'под', 'над',
  'без', 'через', 'между', 'перед', 'после', 'что', 'чтобы', 'который',
  'которая', 'которое', 'которые', 'если', 'когда', 'где', 'как', 'все',
  'каждый', 'каждая', 'каждое', 'любой', 'любая', 'любое', 'можно',
  'нужно', 'является', 'являются', 'такой', 'такая', 'такое', 'такие',
  'один', 'одна', 'одно', 'два', 'две', 'три', 'так', 'то', 'но', 'или',
  'либо', 'и', 'а', 'у', 'их', 'его', 'ее', 'её', 'они', 'он', 'она',
  'оно', 'мы', 'вы', 'важно', 'кроме', 'согласно', 'ввиду', 'вследствие',
]);

function indentLen(raw: string): number {
  return raw.replace(/\t/g, '  ').length;
}

function startsWithAcronym(text: string): boolean {
  return /^[А-ЯЁA-Z]{2,}/.test(text);
}

function shouldLowercaseFirstWord(text: string): boolean {
  const trimmed = text.trim();
  if (!trimmed || startsWithAcronym(trimmed)) return false;

  const match = trimmed.match(/^([А-ЯЁA-Z][а-яёa-z-]*)/);
  if (!match) return false;

  const word = match[1];
  // Never lowercase a single-letter initial such as "В.И. Ленин".
  if (word.length === 1 && trimmed.slice(word.length).startsWith('.')) return false;

  return SAFE_FIRST_WORDS.has(word.toLowerCase());
}

/**
 * Automatic normalizer & fixer for Samara University STO 02068410-004-2018 documents.
 */
export function autoFixDocumentMarkdown(markdown: string): {
  newMarkdown: string;
  changesCount: number;
} {
  let changesCount = 0;
  const lines = markdown.replace(/\r\n/g, '\n').split('\n');
  const resultLines: string[] = [];

  let inFence = false;
  let inTable = false;
  let tableInQuotes = false;
  let tableDelimiter: CsvDelimiter = ',';
  let fenceOpener: 'appendix' | 'other' | null = null;
  let fenceClosedAhead = false;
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

  for (let i = 0; i < lines.length; i++) {
    let line = lines[i];
    const trimmed = line.trim();

    if (trimmed === ':::') {
      inFence = false;
      inTable = false;
      tableInQuotes = false;
      fenceOpener = null;
      fenceClosedAhead = false;
      resultLines.push(line);
      continue;
    }

    // A new opener terminates an unterminated outer block. Check it BEFORE
    // table-row formatting so `:::bib` is never rewritten as a CSV row.
    if ((inFence || inTable) && isFenceOpener(trimmed)) {
      inFence = false;
      inTable = false;
      tableInQuotes = false;
      fenceOpener = null;
      fenceClosedAhead = false;
    }

    // Without a valid closing fence a `#` line means the table/bib block is
    // unterminated: stop it and format the line as a normal heading. With a
    // valid close it is regular content. Appendix keeps headings in both cases.
    if (
      (inFence || inTable) &&
      trimmed.startsWith('#') &&
      fenceOpener !== 'appendix' &&
      !fenceClosedAhead
    ) {
      inFence = false;
      inTable = false;
      tableInQuotes = false;
      fenceOpener = null;
      fenceClosedAhead = false;
    }

    if (inTable && trimmed) {
      if (tableInQuotes) {
        tableInQuotes = advanceQuoteState(line, true, tableDelimiter);
        resultLines.push(line);
        continue;
      }

      // Do not rewrite the opening line of a multi-line quoted cell: a leading
      // empty field there is part of the data, not an error to autofix.
      if (advanceQuoteState(line, false, tableDelimiter)) {
        tableInQuotes = true;
        resultLines.push(line);
        continue;
      }

      const cells = parseCsvRow(line, tableDelimiter);
      if (cells.some((c) => c === '')) {
        line = formatCsvRow(cells.map((c) => (c === '' ? '-' : c)), tableDelimiter);
        changesCount++;
      }
      tableInQuotes = false;
      resultLines.push(line);
      continue;
    }

    if (inFence) {
      resultLines.push(line);
      continue;
    }

    if (trimmed.startsWith(':::table')) {
      const hasClose = hasValidCloseAhead(i);
      inFence = hasClose;
      inTable = hasClose;
      tableInQuotes = false;
      fenceClosedAhead = hasClose;
      fenceOpener = hasClose ? 'other' : null;
      tableDelimiter = detectCsvDelimiter(lines.slice(i + 1, i + 6).join('\n'));

      if (line.includes('title=')) {
        line = line.replace(/title=["']([^"']+)["']/i, (_, title: string) => {
          if (title.endsWith('.')) {
            changesCount++;
            return `title="${title.replace(/\.+$/, '')}"`;
          }
          return `title="${title}"`;
        });
      }
      resultLines.push(line);
      continue;
    }

    if (trimmed.startsWith(':::toc')) {
      fenceOpener = null;
      fenceClosedAhead = false;
      resultLines.push(line);
      continue;
    }

    if (trimmed.startsWith(':::')) {
      inFence = hasValidCloseAhead(i);
      inTable = false;
      tableInQuotes = false;
      fenceClosedAhead = inFence;
      fenceOpener = inFence
        ? trimmed.startsWith(':::appendix')
          ? 'appendix'
          : 'other'
        : null;
      resultLines.push(line);
      continue;
    }

    if (trimmed.startsWith('$$')) {
      if (!(trimmed.endsWith('$$') && trimmed.length >= 4)) {
        inDisplayMath = !inDisplayMath;
      }
      resultLines.push(line);
      continue;
    }

    if (inDisplayMath) {
      resultLines.push(line);
      continue;
    }

    // 1. Headings
    if (trimmed.startsWith('#')) {
      const match = line.match(/^(\s*#+\s*)(.*)$/);
      if (match) {
        const prefix = match[1];
        let text = match[2].trim();
        const dashed = normalizeDashes(text);
        if (dashed !== text) {
          text = dashed;
          changesCount++;
        }
        if (text.endsWith('.')) {
          text = text.replace(/\.+$/, '');
          changesCount++;
        }
        const upper = text.toUpperCase();
        if (STRUCTURAL_HEADINGS.has(upper) && text !== upper) {
          text = upper;
          changesCount++;
        }
        line = `${prefix}${text}`;
      }
      resultLines.push(line);
      continue;
    }

    // 2. Figures
    const figMatch = trimmed.match(/^!\[(.*)\]\((.+)\)$/);
    if (figMatch) {
      let figTitle = figMatch[1].trim();
      const figSrc = figMatch[2].trim();
      const dashedTitle = normalizeDashes(figTitle);
      if (dashedTitle !== figTitle) {
        figTitle = dashedTitle;
        changesCount++;
      }
      if (figTitle.endsWith('.')) {
        figTitle = figTitle.replace(/\.+$/, '');
        changesCount++;
      }
      line = `![${figTitle}](${figSrc})`;
      resultLines.push(line);
      continue;
    }

    // 3. Lists
    const lm = line.match(LIST_ITEM_RE);
    if (lm) {
      const leadingWs = lm[1];
      let marker = lm[2];
      let itemText = lm[3].trim();
      const curIndent = indentLen(leadingWs);

      const dashedItem = normalizeDashes(itemText);
      if (dashedItem !== itemText) {
        itemText = dashedItem;
        changesCount++;
      }

      let prevIdx = resultLines.length - 1;
      while (prevIdx >= 0 && !resultLines[prevIdx].trim()) {
        prevIdx--;
      }
      if (prevIdx >= 0 && !LIST_ITEM_RE.test(resultLines[prevIdx])) {
        const prev = resultLines[prevIdx].trim();
        if (!prev.endsWith(':') && !prev.startsWith('#') && (prev.endsWith('.') || !/[!?:;]/.test(prev.slice(-1)))) {
          resultLines[prevIdx] = resultLines[prevIdx].replace(/[.\s]+$/, '') + ':';
          changesCount++;
        }
      }

      // Forbidden letters (ё, з, й, о, ч, ь, ы, ъ) are reported by the linter only:
      // silently renaming a list marker can break references to it.

      if (['*', '•', '—'].includes(marker)) {
        marker = '-';
        changesCount++;
      }

      if (
        (marker === '-' || marker.endsWith(')')) &&
        shouldLowercaseFirstWord(itemText)
      ) {
        itemText = itemText.charAt(0).toLowerCase() + itemText.slice(1);
        changesCount++;
      }

      let nxtIdx = i + 1;
      while (nxtIdx < lines.length && !lines[nxtIdx].trim()) {
        nxtIdx++;
      }
      const nxtMatch = nxtIdx < lines.length ? lines[nxtIdx].match(LIST_ITEM_RE) : null;

      if (nxtMatch) {
        const nxtIndent = indentLen(nxtMatch[1]);
        if (nxtIndent > curIndent) {
          if (!itemText.endsWith(':')) {
            itemText = itemText.replace(/[.,;:]+$/, '') + ':';
            changesCount++;
          }
        } else if (!itemText.endsWith(';') && !itemText.endsWith(',')) {
          itemText = itemText.replace(/[.,;:]+$/, '') + ';';
          changesCount++;
        }
      } else if (!itemText.endsWith('.')) {
        itemText = itemText.replace(/[.,;:]+$/, '') + '.';
        changesCount++;
      }

      resultLines.push(`${leadingWs}${marker} ${itemText}`);
      continue;
    }

    const normalizedLine = normalizeDashes(line);
    if (normalizedLine !== line) {
      line = normalizedLine;
      changesCount++;
    }
    resultLines.push(line);
  }

  return {
    newMarkdown: resultLines.join('\n'),
    changesCount,
  };
}
