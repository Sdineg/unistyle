import {
  ParsedBlock,
  HeadingBlock,
  ParagraphBlock,
  ListBlock,
  FigureBlock,
  FormulaBlock,
  AppendixBlock,
  BibliographyBlock,
  TocBlock,
  BibSource,
} from '../types/document';
import { parseCsvTable } from './csvTableParser';
import { parseBibBlock } from './bibEngine';

// Russian letters allowed in GOST for appendices (excluding Ё, З, Й, О, Ч, Ь, Ъ, Ы)
const GOST_APPENDIX_LETTERS = [
  'А', 'Б', 'В', 'Г', 'Д', 'Е', 'Ж', 'И', 'К', 'Л', 'М', 'Н', 'П', 'Р', 'С', 'Т', 'У', 'Ф', 'Х', 'Ц', 'Ш', 'Щ', 'Э', 'Ю', 'Я'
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
  citationMap: Map<string, number>; // key -> 1-based index [1]
}

const STRUCTURAL_HEADINGS = new Set([
  'ВВЕДЕНИЕ',
  'ЗАКЛЮЧЕНИЕ',
  'СОДЕРЖАНИЕ',
  'СПИСОК ИСПОЛЬЗОВАННЫХ ИСТОЧНИКОВ',
  'СПИСОК ЛИТЕРАТУРЫ',
  'СПИСОК ИСТОЧНИКОВ',
  'ОБОЗНАЧЕНИЯ И СОКРАЩЕНИЯ',
  'ТЕРМИНЫ И ОПРЕДЕЛЕНИЯ',
  'РЕФЕРАТ',
  'АННОТАЦИЯ',
]);

export function parseMarkdownToDocument(markdown: string): ParseResult {
  const blocks: ParsedBlock[] = [];
  const headings: HeadingBlock[] = [];
  let tableCounter = 0;
  let figureCounter = 0;
  let formulaCounter = 0;
  let appendixIndex = 0;

  // Numbering trackers
  let h1Count = 0;
  let h2Count = 0;
  let h3Count = 0;

  let allBibSources: BibSource[] = [];

  // Normalize line breaks
  const rawLines = markdown.replace(/\r\n/g, '\n').split('\n');
  let i = 0;

  while (i < rawLines.length) {
    const rawLine = rawLines[i];
    const line = rawLine.trim();

    // Skip empty lines
    if (!line) {
      i++;
      continue;
    }

    // 1. Table Block :::table ... :::
    if (line.startsWith(':::table')) {
      const tableLines: string[] = [rawLine];
      i++;
      while (i < rawLines.length && !rawLines[i].trim().startsWith(':::')) {
        tableLines.push(rawLines[i]);
        i++;
      }
      if (i < rawLines.length && rawLines[i].trim().startsWith(':::')) {
        tableLines.push(rawLines[i]);
        i++;
      }
      tableCounter++;
      const tableBlock = parseCsvTable(tableLines.join('\n'), tableCounter);
      blocks.push(tableBlock);
      continue;
    }

    // 2. Bibliography Block :::bib or :::bibliography
    if (line.startsWith(':::bib') || line.startsWith(':::bibliography')) {
      const bibLines: string[] = [];
      i++;
      while (i < rawLines.length && !rawLines[i].trim().startsWith(':::')) {
        bibLines.push(rawLines[i]);
        i++;
      }
      if (i < rawLines.length && rawLines[i].trim().startsWith(':::')) {
        i++;
      }
      const sources = parseBibBlock(bibLines.join('\n'));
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
      const appType = (typeMatch ? typeMatch[1] : 'обязательное') as 'обязательное' | 'рекомендуемое' | 'справочное';
      const appTitle = titleMatch ? titleMatch[1] : '';

      const contentLines: string[] = [];
      i++;
      while (i < rawLines.length && !rawLines[i].trim().startsWith(':::')) {
        contentLines.push(rawLines[i]);
        i++;
      }
      if (i < rawLines.length && rawLines[i].trim().startsWith(':::')) {
        i++;
      }

      const letter = GOST_APPENDIX_LETTERS[appendixIndex % GOST_APPENDIX_LETTERS.length] || 'А';
      appendixIndex++;

      blocks.push({
        type: 'appendix',
        letter,
        appendixType: appType,
        title: appTitle,
        content: contentLines.join('\n').trim(),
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

    // 5. Formula Block $$ ... $$ or :::formula
    if (line.startsWith('$$')) {
      let latex = '';
      if (line.endsWith('$$') && line.length > 2) {
        latex = line.slice(2, -2).trim();
        i++;
      } else {
        const mathLines: string[] = [line.slice(2)];
        i++;
        while (i < rawLines.length && !rawLines[i].trim().includes('$$')) {
          mathLines.push(rawLines[i]);
          i++;
        }
        if (i < rawLines.length) {
          const endLine = rawLines[i].trim();
          mathLines.push(endLine.replace('$$', ''));
          i++;
        }
        latex = mathLines.join('\n').trim();
      }

      formulaCounter++;
      blocks.push({
        type: 'formula',
        formulaNumber: formulaCounter,
        latex,
        isNumbered: true,
        id: `formula_${formulaCounter}`,
      });
      continue;
    }

    // 6. Figure in markdown: ![caption](src)
    const imgMatch = line.match(/^!\[([^\]]*)\]\(([^)]+)\)$/);
    if (imgMatch) {
      figureCounter++;
      const title = imgMatch[1] || `Иллюстрация ${figureCounter}`;
      const src = imgMatch[2];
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

      // Check if heading has a trailing dot (which is illegal in GOST)
      // We clean it up for display/numbering
      const cleanText = text.replace(/\.$/, '');

      const upper = cleanText.toUpperCase();
      const isStructural = STRUCTURAL_HEADINGS.has(upper) || cleanText.startsWith('ПРИЛОЖЕНИЕ');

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

        // If user already wrote a number like "1 НАЗВАНИЕ" or "1.1 Название", strip it
        text = cleanText.replace(/^(\d+(\.\d+)*)\s*[\.\-–—]?\s*/, '').trim();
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

    // 8. Lists (bulleted or numbered)
    const isBullet = /^[-*•]\s+/.test(line);
    const isNumbered = /^(\d+|[а-яёa-z])[\.\)]\s+/i.test(line);

    if (isBullet || isNumbered) {
      const listItems: { text: string; prefix?: string }[] = [];
      const listType = isBullet ? 'bullet' : (/^[а-яёa-z]\)/i.test(line) ? 'alpha' : 'numeric');

      while (i < rawLines.length) {
        const itemLine = rawLines[i].trim();
        if (!itemLine) {
          // allow empty line if next line is still a list item
          if (i + 1 < rawLines.length && (/^[-*•]\s+/.test(rawLines[i + 1].trim()) || /^(\d+|[а-яёa-z])[\.\)]\s+/i.test(rawLines[i + 1].trim()))) {
            i++;
            continue;
          }
          break;
        }

        const bMatch = itemLine.match(/^[-*•]\s+(.*)$/);
        const nMatch = itemLine.match(/^(\d+|[а-яёa-z])[\.\)]\s+(.*)$/i);

        if (bMatch) {
          listItems.push({ text: bMatch[1], prefix: '—' });
          i++;
        } else if (nMatch) {
          listItems.push({ text: nMatch[2], prefix: `${nMatch[1]})` });
          i++;
        } else {
          // Multiline list item continuation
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

    // 9. Standard Paragraph (can span multiple lines until blank line)
    const paragraphLines: string[] = [rawLine];
    i++;
    while (
      i < rawLines.length &&
      rawLines[i].trim() &&
      !rawLines[i].trim().startsWith('#') &&
      !rawLines[i].trim().startsWith(':::') &&
      !rawLines[i].trim().startsWith('$$') &&
      !rawLines[i].trim().startsWith('![') &&
      !/^[-*•]\s+/.test(rawLines[i].trim()) &&
      !/^(\d+|[а-яёa-z])[\.\)]\s+/i.test(rawLines[i].trim())
    ) {
      paragraphLines.push(rawLines[i]);
      i++;
    }

    blocks.push({
      type: 'paragraph',
      text: paragraphLines.join(' ').trim(),
    });
  }

  // Count words & chars
  let wordsCount = 0;
  let charsCount = 0;
  for (const block of blocks) {
    if (block.type === 'paragraph') {
      wordsCount += block.text.split(/\s+/).filter(Boolean).length;
      charsCount += block.text.length;
    } else if (block.type === 'heading') {
      wordsCount += block.text.split(/\s+/).filter(Boolean).length;
      charsCount += block.text.length;
    }
  }

  // Build citation map: [@citeKey] -> [1], [2], etc.
  const citationMap = new Map<string, number>();
  allBibSources.forEach((src, idx) => {
    citationMap.set(src.citeKey, idx + 1);
    citationMap.set(src.id, idx + 1);
  });

  return {
    blocks,
    headings,
    figuresCount: figureCounter,
    tablesCount: tableCounter,
    formulasCount: formulaCounter,
    appendicesCount: appendixIndex,
    sourcesCount: allBibSources.length,
    wordsCount,
    charsCount,
    bibliographySources: allBibSources,
    citationMap,
  };
}
