import Papa from 'papaparse';
import { TableBlock, TableColumnConfig } from '../types/document';

export interface ParsedTableConfig {
  title: string;
  fontSizePt: number;
  columnsConfig: TableColumnConfig[];
  csvContent: string;
}

/**
 * Parses table options from header like:
 * [title="Результаты тестов", widths="25%,35%,40%", size="12", align="left,center,right"]
 */
export function parseTableAttributes(attrString: string): {
  title: string;
  fontSizePt: number;
  columnsConfig: TableColumnConfig[];
} {
  const result: {
    title: string;
    fontSizePt: number;
    columnsConfig: TableColumnConfig[];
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

  // Also check if second line or first line is a title like "# Таблица ..."
  let explicitTitle = '';
  if (csvLines.length > 0 && (csvLines[0].startsWith('#') || csvLines[0].startsWith('//') || csvLines[0].startsWith('Таблица'))) {
    explicitTitle = csvLines[0].replace(/^#+\s*|^\/\/\s*|^(Таблица\s*\d*[\s–—-]*)?/i, '').trim();
    csvText = csvLines.slice(1).join('\n').trim();
  }

  const attrs = parseTableAttributes(attrStr);
  const finalTitle = explicitTitle || attrs.title || `Таблица данных ${tableNumber}`;

  // Parse CSV rows
  const parsed = Papa.parse<string[]>(csvText, {
    skipEmptyLines: 'greedy',
  });

  const rawRows: string[][] = (parsed.data as string[][]) || [];
  let headers: string[] = [];
  let rows: string[][] = [];

  if (rawRows.length > 0) {
    headers = rawRows[0].map(c => (c ?? '').toString().trim());
    rows = rawRows.slice(1).map(row => row.map(c => (c ?? '').toString().trim()));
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
    headers,
    rows,
    fontSizePt: attrs.fontSizePt,
    columnsConfig: colConfigs,
    rawCsv: csvText,
  };
}
