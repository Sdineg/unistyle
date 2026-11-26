import {
  ParsedBlock,
  HeadingBlock,
  ListItem,
  BibSource,
} from '../types/document';
import { parseCsvTable } from './csvTableParser';
import { parseBibBlock } from './bibEngine';

// Allowed Russian letters for appendices per STO 02068410-004-2018 p. 5.10.6 (excluding Ё, З, Й, О, Ч, Ь, Ъ, Ы)
const STO_APPENDIX_LETTERS = [
  'А', 'Б', 'В', 'Г', 'Д', 'Е', 'Ж', 'И', 'К', 'Л', 'М', 'Н', 'П', 'Р', 'С', 'Т', 'У', 'Ф', 'Х', 'Ц', 'Ш', 'Щ', 'Э', 'Ю', 'Я',
];

export interface ParseResult {
  blocks: ParsedBlock[];
  headings: HeadingBlock[];
  figuresCount: number;
  tablesCount: number;
  formulasCount: number;
  appendicesCount: number;
  sourcesCount: number;
  wordsCount: number;
  charsCount: number;
  bibliographySources: BibSource[];
  citationMap: Map<string, number>;
}

export const STRUCTURAL_HEADINGS = new Set([
  'РЕФЕРАТ',
  'СОДЕРЖАНИЕ',
  'ВВЕДЕНИЕ',
  'ЗАКЛЮЧЕНИЕ',
  'ОПРЕДЕЛЕНИЯ, ОБОЗНАЧЕНИЯ И СОКРАЩЕНИЯ',
  'ТЕРМИНЫ И ОПРЕДЕЛЕНИЯ',
  'СПИСОК ИСПОЛЬЗОВАННЫХ ИСТОЧНИКОВ',
  'СПИСОК ЛИТЕРАТУРЫ',
  'СПИСОК ИСТОЧНИКОВ',
  'АННОТАЦИЯ',
]);

const LIST_BULLET_RE = /^(\s*)[-*•—]\s+(.*)$/;
const LIST_NUM_RE = /^(\s*)(\d+|[а-яёa-z])([\.\)])\s+(.*)$/i;

export function isFenceOpener(line: string): boolean {
  const trimmed = line.trim();
  return (
    trimmed.startsWith(':::table') ||
    trimmed.startsWith(':::bib') ||
    trimmed.startsWith(':::appendix') ||
    trimmed.startsWith(':::toc')
  );
}

function collectFencedBlock(
  rawLines: string[],
  startIdx: number
): { innerLines: string[]; nextIdx: number; hasClose: boolean } {
  // Only an exact `:::` line closes a fenced block. A new opener before that
  // point means the current block is unterminated: stop without consuming it.
  let firstCloseIdx = -1;
  let firstOpenerIdx = -1;
  for (let i = startIdx + 1; i < rawLines.length; i++) {
    const trimmed = rawLines[i].trim();
    if (firstCloseIdx === -1 && trimmed === ':::') firstCloseIdx = i;
    if (firstOpenerIdx === -1 && isFenceOpener(trimmed)) firstOpenerIdx = i;
    if (firstCloseIdx !== -1 && firstOpenerIdx !== -1) break;
  }

  // A close that belongs to a later opener must not validate this block.
  const hasClosing =
    firstCloseIdx !== -1 && (firstOpenerIdx === -1 || firstCloseIdx < firstOpenerIdx);

  const innerLines: string[] = [];
  let idx = startIdx + 1;

  while (idx < rawLines.length) {
    const trimmed = rawLines[idx].trim();
    if (trimmed === ':::') {
      return { innerLines, nextIdx: idx + 1, hasClose: true };
    }
    if (isFenceOpener(trimmed)) {
      return { innerLines, nextIdx: idx, hasClose: false };
    }
    // A `#` line is valid content when the block has a real closing fence
    // before any new opener (e.g. a table comment-title `# Название`).
    // Without a valid close it signals an unterminated block.
    if (trimmed.startsWith('#') && !hasClosing) {
      return { innerLines, nextIdx: idx, hasClose: false };
    }
    innerLines.push(rawLines[idx]);
    idx++;
  }

  return { innerLines, nextIdx: idx, hasClose: false };
}

const PAGE_CAPACITY_LINES = 34;

/**
 * Rough line estimate used for A4 pagination preview. Deliberately approximate:
 * the real Word/LibreOffice layout depends on fonts, wrapping and table heights.
 */
export function estimateBlockLines(block: ParsedBlock, headingCount = 0): number {
  switch (block.type) {
    case 'heading':
      return 3;
    case 'paragraph':
      return Math.max(1, Math.ceil((block.text || '').length / 85) + 1);
    case 'bullet-list':
    case 'numbered-list': {
      if (!block.items.length) return 1;
      return block.items.reduce(
        (sum, item) => sum + Math.max(1, Math.ceil((item.text || '').length / 85)),
        0
      );
    }
    case 'table':
      return 2 + (block.rows?.length || 0) * 1.5;
    case 'figure':
      return 14;
    case 'formula':
      return 3;
    case 'bibliography':
      return 2 + (block.sources?.length || 0) * 2;
    case 'appendix':
      return 5 + Math.ceil((block.content || '').length / 80);
    case 'toc':
      return 2 + headingCount;
    default:
      return 1;
  }
}

export interface PaginatedBlocks {
  /** Content pages only (no title page). Never contains empty pages. */
  pages: ParsedBlock[][];
  /** Absolute page numbers (title page counts as page 1 when enabled). */
  headingPages: Map<string, number>;
}

/**
 * Splits parsed blocks into approximate A4 pages. Blocks are never split.
 * The page number of the first content page depends on whether the title page
 * is enabled (page 2) or not (page 1).
 */
export function paginateBlocks(blocks: ParsedBlock[], titleEnabled: boolean): PaginatedBlocks {
  const pages: ParsedBlock[][] = [];
  const headingPages = new Map<string, number>();
  const contentStartPage = titleEnabled ? 2 : 1;
  const headingCount = blocks.filter((block) => block.type === 'heading').length;

  let pageNumber = contentStartPage;
  let current: ParsedBlock[] = [];
  let usedLines = 0;

  const flushPage = () => {
    if (current.length === 0) return;
    pages.push(current);
    current = [];
    usedLines = 0;
    pageNumber++;
  };

  const isNewPageTrigger = (block: ParsedBlock): boolean =>
    block.type === 'toc' ||
    block.type === 'appendix' ||
    (block.type === 'bibliography' && !block.headingAlreadyRendered) ||
    (block.type === 'heading' && (block.level === 1 || !!block.isStructural));

  for (let i = 0; i < blocks.length; i++) {
    const block = blocks[i];
    const lines = estimateBlockLines(block, headingCount);
    const pageHasOnlyHeadings =
      current.length > 0 && current.every((item) => item.type === 'heading');

    // A structural heading immediately before TOC / appendix / bibliography
    // already opened a page — do not create a blank page or orphan the heading.
    const followsRenderedHeading =
      block.type === 'bibliography' && !!block.headingAlreadyRendered;
    const shareWithHeading =
      pageHasOnlyHeadings &&
      (block.type === 'toc' || block.type === 'appendix' || block.type === 'bibliography');
    // Never orphan a heading on an almost empty page: let the first meaningful
    // block share the page even if the rough estimate slightly overflows.
    const keepHeadingWithFirstBlock = pageHasOnlyHeadings && !isNewPageTrigger(block);

    if (isNewPageTrigger(block) && current.length > 0 && !shareWithHeading) {
      flushPage();
    }

    if (
      !followsRenderedHeading &&
      !shareWithHeading &&
      !keepHeadingWithFirstBlock &&
      current.length > 0
    ) {
      if (usedLines + lines > PAGE_CAPACITY_LINES) {
        flushPage();
      }
    }

    current.push(block);
    usedLines += lines;

    if (block.type === 'heading') {
      headingPages.set(block.id, pageNumber);
    }
  }

  if (current.length > 0) {
    pages.push(current);
  }

  return { pages, headingPages };
}

export function computeHeadingPageMap(
  blocks: ParsedBlock[],
  titleEnabled: boolean
): Map<string, number> {
  return paginateBlocks(blocks, titleEnabled).headingPages;
}

export function parseMarkdownToDocument(markdown: string): ParseResult {
  const blocks: ParsedBlock[] = [];
  const headings: HeadingBlock[] = [];
  let tableCounter = 0;
  let figureCounter = 0;
  let formulaCounter = 0;
  let appendixIndex = 0;

  let h1Count = 0;
  let h2Count = 0;
  let h3Count = 0;

  let allBibSources: BibSource[] = [];

  const rawLines = markdown.replace(/\r\n/g, '\n').split('\n');
  let i = 0;

  while (i < rawLines.length) {
    const rawLine = rawLines[i];
    const line = rawLine.trim();

    if (!line) {
      i++;
      continue;
    }

    // 1. Table Block :::table ... :::
    if (line.startsWith(':::table')) {
      const { innerLines, nextIdx, hasClose } = collectFencedBlock(rawLines, i);
      const tableLines = [rawLine, ...innerLines, ...(hasClose ? [':::'] : [])];
      i = nextIdx;
      tableCounter++;
      const tableBlock = parseCsvTable(tableLines.join('\n'), tableCounter);
      blocks.push(tableBlock);
      continue;
    }

    // 2. Bibliography Block :::bib or :::bibliography
    if (line.startsWith(':::bib') || line.startsWith(':::bibliography')) {
      const { innerLines, nextIdx } = collectFencedBlock(rawLines, i);
      i = nextIdx;
      const sources = parseBibBlock(innerLines.join('\n'));
      allBibSources = [...allBibSources, ...sources];
      blocks.push({
        type: 'bibliography',
        sources,
      });
      continue;
    }

    // 3. Appendix Block :::appendix [type="...", title="..."]
    if (line.startsWith(':::appendix')) {
      const typeMatch = line.match(/type=["']([^"']+)["']/i);
      const titleMatch = line.match(/title=["']([^"']+)["']/i);
      const appType = (typeMatch ? typeMatch[1] : 'обязательное') as
        | 'обязательное'
        | 'рекомендуемое'
        | 'справочное';
      const appTitle = titleMatch ? titleMatch[1] : '';

      const { innerLines, nextIdx } = collectFencedBlock(rawLines, i);
      i = nextIdx;

      const letter = STO_APPENDIX_LETTERS[appendixIndex % STO_APPENDIX_LETTERS.length] || 'А';
      appendixIndex++;

      blocks.push({
        type: 'appendix',
        letter,
        appendixType: appType,
        title: appTitle,
        content: innerLines.join('\n').trim(),
        id: `appendix_${letter}`,
      });
      continue;
    }

    // 4. TOC Block :::toc
    if (line.startsWith(':::toc')) {
      i++;
      blocks.push({
        type: 'toc',
        title: 'СОДЕРЖАНИЕ',
      });
      continue;
    }

    // 5. Formula Block $$ ... $$
    if (line.startsWith('$$')) {
      if (line.endsWith('$$') && line.length >= 4) {
        formulaCounter++;
        blocks.push({
          type: 'formula',
          formulaNumber: formulaCounter,
          latex: line.slice(2, -2).trim(),
          isNumbered: true,
          id: `formula_${formulaCounter}`,
        });
        i++;
        continue;
      }

      const closeRel = rawLines.slice(i + 1).findIndex((l) => l.includes('$$'));
      if (closeRel !== -1) {
        const closeIdx = i + 1 + closeRel;
        const mathLines = [
          line.slice(2),
          ...rawLines.slice(i + 1, closeIdx),
          rawLines[closeIdx].replace('$$', ''),
        ];
        i = closeIdx + 1;
        formulaCounter++;
        blocks.push({
          type: 'formula',
          formulaNumber: formulaCounter,
          latex: mathLines.join('\n').trim(),
          isNumbered: true,
          id: `formula_${formulaCounter}`,
        });
        continue;
      }
    }

    // 6. Figure: ![caption](src)
    const imgMatch = line.match(/^!\[([^\]]*)\]\((.+)\)$/);
    if (imgMatch) {
      figureCounter++;
      const title = (imgMatch[1] || `Иллюстрация ${figureCounter}`).trim().replace(/\.+$/, '');
      const src = imgMatch[2].trim();
      blocks.push({
        type: 'figure',
        figureNumber: figureCounter,
        title,
        src,
        id: `figure_${figureCounter}`,
      });
      i++;
      continue;
    }

    // 7. Headings (#, ##, ###)
    if (line.startsWith('#')) {
      const level = Math.min(3, line.match(/^#+/)?.[0].length || 1);
      let text = line.replace(/^#+\s*/, '').trim();
      const cleanText = text.replace(/\.+$/, '');
      if (!cleanText) {
        i++;
        continue;
      }
      const upper = cleanText.toUpperCase();
      const isStructural = STRUCTURAL_HEADINGS.has(upper) || upper.startsWith('ПРИЛОЖЕНИЕ');

      let number: string | undefined = undefined;

      if (!isStructural) {
        if (level === 1) {
          h1Count++;
          h2Count = 0;
          h3Count = 0;
          number = `${h1Count}`;
        } else if (level === 2) {
          h2Count++;
          h3Count = 0;
          number = `${Math.max(1, h1Count)}.${h2Count}`;
        } else if (level === 3) {
          h3Count++;
          number = `${Math.max(1, h1Count)}.${Math.max(1, h2Count)}.${h3Count}`;
        }

        text = cleanText.replace(/^(\d+(?:\.\d+)*)\s*[.\-–—]?\s*/, '').trim();
      } else {
        text = cleanText;
      }

      const headingBlock: HeadingBlock = {
        type: 'heading',
        level,
        text,
        number,
        isStructural,
        id: `heading_${headings.length + 1}`,
      };

      headings.push(headingBlock);
      blocks.push(headingBlock);
      i++;
      continue;
    }

    // 8. Lists (bulleted or numbered, multi-level)
    const isBullet = LIST_BULLET_RE.test(rawLine);
    const isNumbered = LIST_NUM_RE.test(rawLine);

    if (isBullet || isNumbered) {
      const listItems: ListItem[] = [];
      const listType = isBullet ? 'bullet' : (/^\s*[а-яёa-z]\)/i.test(rawLine) ? 'alpha' : 'numeric');

      while (i < rawLines.length) {
        const curRaw = rawLines[i];
        const itemLine = curRaw.trim();
        if (!itemLine) {
          if (
            i + 1 < rawLines.length &&
            (LIST_BULLET_RE.test(rawLines[i + 1]) || LIST_NUM_RE.test(rawLines[i + 1]))
          ) {
            i++;
            continue;
          }
          break;
        }

        const bMatch = curRaw.match(LIST_BULLET_RE);
        const nMatch = curRaw.match(LIST_NUM_RE);

        if (bMatch) {
          const indentLevel = Math.floor(bMatch[1].replace(/\t/g, '  ').length / 2);
          listItems.push({ text: bMatch[2].trim(), prefix: '-', indentLevel });
          i++;
        } else if (nMatch) {
          const indentLevel = Math.floor(nMatch[1].replace(/\t/g, '  ').length / 2);
          listItems.push({ text: nMatch[4].trim(), prefix: `${nMatch[2]}${nMatch[3]}`, indentLevel });
          i++;
        } else {
          if (listItems.length > 0) {
            listItems[listItems.length - 1].text += ' ' + itemLine;
            i++;
          } else {
            break;
          }
        }
      }

      blocks.push({
        type: isBullet ? 'bullet-list' : 'numbered-list',
        items: listItems,
        listType,
      });
      continue;
    }

    // 9. Paragraph
    const paragraphLines: string[] = [rawLine.trim()];
    i++;
    while (
      i < rawLines.length &&
      rawLines[i].trim() &&
      !rawLines[i].trim().startsWith('#') &&
      !rawLines[i].trim().startsWith(':::') &&
      !rawLines[i].trim().startsWith('$$') &&
      !rawLines[i].trim().startsWith('![') &&
      !LIST_BULLET_RE.test(rawLines[i]) &&
      !LIST_NUM_RE.test(rawLines[i])
    ) {
      paragraphLines.push(rawLines[i].trim());
      i++;
    }

    blocks.push({
      type: 'paragraph',
      text: paragraphLines.join(' ').trim(),
    });
  }

  // Order bibliography by first appearance of [@key] in text (STO 5.9.1)
  const mentionOrder: string[] = [];
  const citeRegex = /\[@([a-zA-Z0-9_-]+)\]/g;
  let m: RegExpExecArray | null;
  while ((m = citeRegex.exec(markdown)) !== null) {
    if (!mentionOrder.includes(m[1])) {
      mentionOrder.push(m[1]);
    }
  }

  const byKey = new Map<string, BibSource>();
  for (const src of allBibSources) {
    byKey.set(src.citeKey, src);
  }

  const orderedSources: BibSource[] = [];
  const seenKeys = new Set<string>();
  for (const key of mentionOrder) {
    const found = byKey.get(key);
    if (found && !seenKeys.has(key)) {
      orderedSources.push(found);
      seenKeys.add(key);
    }
  }
  for (const src of allBibSources) {
    if (!seenKeys.has(src.citeKey)) {
      orderedSources.push(src);
      seenKeys.add(src.citeKey);
    }
  }

  const citationMap = new Map<string, number>();
  orderedSources.forEach((src, idx) => {
    citationMap.set(src.citeKey, idx + 1);
    citationMap.set(src.id, idx + 1);
  });

  const finalBlocks: ParsedBlock[] = [];
  let bibEmitted = false;
  for (const block of blocks) {
    if (block.type === 'bibliography') {
      if (!bibEmitted) {
        block.sources = orderedSources;
        const prev = finalBlocks[finalBlocks.length - 1];
        block.headingAlreadyRendered =
          !!prev &&
          prev.type === 'heading' &&
          !!prev.isStructural &&
          prev.text.trim().toUpperCase().startsWith('СПИСОК');
        finalBlocks.push(block);
        bibEmitted = true;
      }
    } else {
      finalBlocks.push(block);
    }
  }

  let wordsCount = 0;
  let charsCount = 0;
  for (const block of finalBlocks) {
    if (block.type === 'paragraph' || block.type === 'heading') {
      wordsCount += block.text.split(/\s+/).filter(Boolean).length;
      charsCount += block.text.length;
    }
  }

  return {
    blocks: finalBlocks,
    headings,
    figuresCount: figureCounter,
    tablesCount: tableCounter,
    formulasCount: formulaCounter,
    appendicesCount: appendixIndex,
    sourcesCount: orderedSources.length,
    wordsCount,
    charsCount,
    bibliographySources: orderedSources,
    citationMap,
  };
}
