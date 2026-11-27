import { TableBlock, TableColumnConfig } from '../types/document';

export interface ParsedTableConfig {
  title: string;
  fontSizePt: number;
  columnsConfig: TableColumnConfig[];
  csvContent: string;
}

export type CsvDelimiter = ',' | ';' | '\t';

export function normalizeCsvDelimiterAttr(raw?: string): CsvDelimiter | undefined {
  const val = (raw || '').trim().toLowerCase();
  if (!val) return undefined;
  if (val === 'tab' || val === '\\t' || val === 'tsv' || val === '\t') return '\t';
  if (val === ';' || val === 'semicolon') return ';';
  if (val === ',' || val === 'comma') return ',';
  return undefined;
}

/**
 * Detects the table delimiter (tab, semicolon, or comma) from the first non-empty
 * logical line, ignoring delimiters inside quoted fields. Defaults to comma.
 */
export function detectCsvDelimiter(text: string, fallback: CsvDelimiter = ','): CsvDelimiter {
  let inQuotes = false;
  let commaCount = 0;
  let semicolonCount = 0;
  let tabCount = 0;

  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (ch === '"') {
      if (inQuotes && text[i + 1] === '"') {
        i++;
      } else {
        inQuotes = !inQuotes;
      }
      continue;
    }
    if (inQuotes) continue;

    if (ch === '\n') {
      if (tabCount > 0 || commaCount > 0 || semicolonCount > 0) break;
      continue;
    }
    if (ch === '\t') tabCount++;
    else if (ch === ',') commaCount++;
    else if (ch === ';') semicolonCount++;
  }

  if (tabCount > 0 && tabCount >= semicolonCount && tabCount >= commaCount) return '\t';
  if (semicolonCount > commaCount) return ';';
  if (commaCount > semicolonCount) return ',';
  return fallback;
}

/**
 * Tracks whether a physical line ends inside an open quoted CSV field.
 * Handles escaped double quotes ("").
 *
 * A quote only opens a quoted field at the start of a field (leading spaces and
 * tabs are allowed). Inside an unquoted field a quote is an ordinary character,
 * e.g. `Диаметр, 5"` must not switch the whole table into multiline mode.
 */
export function advanceQuoteState(
  line: string,
  inQuotes = false,
  delimiter?: CsvDelimiter
): boolean {
  let open = inQuotes;
  let atFieldStart = !inQuotes;

  for (let i = 0; i < line.length; i++) {
    const ch = line[i];

    if (open) {
      if (ch === '"') {
        if (line[i + 1] === '"') {
          i++;
        } else {
          open = false;
          atFieldStart = false;
        }
      }
      continue;
    }

    if (atFieldStart && (ch === ' ' || (ch === '\t' && delimiter !== '\t'))) continue;

    if (ch === '"' && atFieldStart) {
      open = true;
      atFieldStart = false;
      continue;
    }

    if (delimiter ? ch === delimiter : (ch === ',' || ch === ';' || ch === '\t')) {
      atFieldStart = true;
      continue;
    }

    atFieldStart = false;
  }

  return open;
}

function parseCsvRecords(text: string, delimiter: CsvDelimiter): string[][] {
  const src = text.replace(/\r\n/g, '\n').replace(/\r/g, '\n');
  const rows: string[][] = [];
  let row: string[] = [];
  let cur = '';
  let inQuotes = false;
  let atFieldStart = true;

  const finishRow = () => {
    row.push(cur.trim());
    cur = '';
    atFieldStart = true;
    // Skip blank physical lines, but keep rows with meaningful empty cells.
    if (row.length > 1 || row[0] !== '') rows.push(row);
    row = [];
  };

  for (let i = 0; i < src.length; i++) {
    const ch = src[i];

    if (inQuotes) {
      if (ch === '"') {
        if (src[i + 1] === '"') {
          cur += '"';
          i++;
        } else {
          inQuotes = false;
          atFieldStart = false;
        }
      } else {
        cur += ch;
      }
      continue;
    }

    if (atFieldStart && (ch === ' ' || (ch === '\t' && delimiter !== '\t'))) {
      continue;
    }

    if (ch === '"' && atFieldStart) {
      inQuotes = true;
      atFieldStart = false;
      continue;
    }

    if (ch === delimiter) {
      row.push(cur.trim());
      cur = '';
      atFieldStart = true;
      continue;
    }

    if (ch === '\n') {
      finishRow();
      continue;
    }

    atFieldStart = false;
    cur += ch;
  }

  row.push(cur.trim());
  if (row.length > 1 || row[0] !== '') rows.push(row);

  return rows;
}

/**
 * Parses a full CSV/TSV-ish table text into rows, supporting quoted fields with
 * embedded delimiters and line breaks. Delimiter is auto-detected (`,` or `;`).
 */
export function parseCsvText(text: string, delimiter?: CsvDelimiter): string[][] {
  const delim = delimiter || detectCsvDelimiter(text);
  return parseCsvRecords(text, delim);
}

/**
 * Parses a single RFC-4180 CSV line while tolerating spaces after commas
 * (e.g. `"A, B", "1,25", ""`). Kept for backward compatibility; for multiline
 * fields use parseCsvText.
 */
export function parseCsvRow(rawLine: string, delimiter: CsvDelimiter = ','): string[] {
  return parseCsvRecords(rawLine, delimiter)[0] || [''];
}

/**
 * Formats CSV cells safely, quoting values that contain the delimiter, quotes
 * or line breaks.
 */
export function formatCsvRow(cells: string[], delimiter: CsvDelimiter = ','): string {
  return cells
    .map((c) => {
      if (c.includes(delimiter) || c.includes('"') || c.includes('\n') || c.includes('\r')) {
        return `"${c.replace(/"/g, '""')}"`;
      }
      return c;
    })
    .join(`${delimiter} `);
}

/**
 * Parses table options from header like:
 * [title="Результаты тестов", widths="25%,35%,40%", size="12", align="left,center,right"]
 */
export function parseTableAttributes(attrString: string): {
  title: string;
  fontSizePt: number;
  columnsConfig: TableColumnConfig[];
  delimiter?: CsvDelimiter;
} {
  const result: {
    title: string;
    fontSizePt: number;
    columnsConfig: TableColumnConfig[];
    delimiter?: CsvDelimiter;
  } = {
    title: '',
    fontSizePt: 12, // Standard GOST allows 10-12pt for tables to fit better
    columnsConfig: [],
  };

  if (!attrString) return result;

  // Extract title
  const titleMatch = attrString.match(/title=["']([^"']+)["']/i);
  if (titleMatch) {
    result.title = titleMatch[1];
  }

  const delimMatch = attrString.match(/delimiter=["']([^"']+)["']/i);
  if (delimMatch) {
    result.delimiter = normalizeCsvDelimiterAttr(delimMatch[1]);
  }

  // Extract font size
  const sizeMatch = attrString.match(/size=["']?(\d+)(pt)?["']?/i);
  if (sizeMatch) {
    const size = parseInt(sizeMatch[1], 10);
    if (!isNaN(size)) {
      result.fontSizePt = Math.max(8, Math.min(14, size));
    }
  }

  // Extract widths & aligns
  const widthsMatch = attrString.match(/widths?=["']([^"']+)["']/i);
  const alignMatch = attrString.match(/aligns?=["']([^"']+)["']/i);

  const widths = widthsMatch ? widthsMatch[1].split(',').map(s => {
    const num = parseFloat(s.replace('%', '').trim());
    return isNaN(num) ? undefined : num;
  }) : [];

  const aligns = alignMatch ? alignMatch[1].split(',').map(s => {
    const clean = s.trim().toLowerCase();
    if (clean === 'center' || clean === 'right') return clean as 'center' | 'right';
    return 'left' as 'left';
  }) : [];

  const count = Math.max(widths.length, aligns.length);
  for (let i = 0; i < count; i++) {
    result.columnsConfig.push({
      widthPercent: widths[i],
      align: aligns[i] || 'left',
    });
  }

  return result;
}

/**
 * Parses a CSV table block
 */
export function parseCsvTable(
  rawCsvBlock: string,
  tableNumber: number
): TableBlock {
  // Check if first line has :::table [attributes]
  const lines = rawCsvBlock.trim().split('\n');
  let attrStr = '';
  let contentStartIndex = 0;

  if (lines[0].startsWith(':::table')) {
    attrStr = lines[0].replace(/^:::table\s*/, '').trim();
    if (attrStr.startsWith('[') && attrStr.endsWith(']')) {
      attrStr = attrStr.substring(1, attrStr.length - 1);
    }
    contentStartIndex = 1;
  }

  // Check if last line is :::
  let contentEndIndex = lines.length;
  if (lines[lines.length - 1].trim() === ':::') {
    contentEndIndex = lines.length - 1;
  }

  const csvLines = lines.slice(contentStartIndex, contentEndIndex);
  let csvText = csvLines.join('\n').trim();
  const attrs = parseTableAttributes(attrStr);

  // Only treat explicit comment/markdown heading line as title if title attribute is omitted
  let explicitTitle = '';
  if (
    !attrs.title &&
    csvLines.length > 0 &&
    !csvLines[0].includes(',') &&
    !csvLines[0].includes(';') &&
    !csvLines[0].includes('\t') &&
    (csvLines[0].trim().startsWith('#') || csvLines[0].trim().startsWith('//'))
  ) {
    explicitTitle = csvLines[0].trim().replace(/^#+\s*|^\/\/\s*/, '').trim();
    csvText = csvLines.slice(1).join('\n').trim();
  }

  const finalTitle = attrs.title || explicitTitle || `Таблица данных ${tableNumber}`;
  const delimiter = attrs.delimiter || detectCsvDelimiter(csvText);

  // Parse CSV rows (supports ';', quoted delimiters and multi-line quoted cells)
  const rawRows: string[][] = parseCsvText(csvText, delimiter)
    .map((cells) => cells.map((cell) => cell.trim()))
    .filter((cells) => cells.some((cell) => cell !== ''));

  let headers: string[] = [];
  let rows: string[][] = [];

  if (rawRows.length > 0) {
    headers = rawRows[0];
    rows = rawRows.slice(1);
  }

  // Build column configs matching actual number of columns
  const numCols = Math.max(headers.length, ...rows.map(r => r.length), 1);
  const colConfigs: TableColumnConfig[] = [];
  const defaultWidth = 100 / numCols;

  for (let i = 0; i < numCols; i++) {
    const existing = attrs.columnsConfig[i];
    colConfigs.push({
      widthPercent: existing?.widthPercent || defaultWidth,
      align: existing?.align || 'left',
    });
  }

  return {
    type: 'table',
    id: `table_${tableNumber}`,
    tableNumber,
    title: finalTitle,
    titleExplicit: !!(attrs.title || explicitTitle),
    headers,
    rows,
    fontSizePt: attrs.fontSizePt,
    columnsConfig: colConfigs,
    rawCsv: csvText,
  };
}
