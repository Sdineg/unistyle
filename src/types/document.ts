export type BlockType =
  | 'heading'
  | 'paragraph'
  | 'bullet-list'
  | 'numbered-list'
  | 'table'
  | 'figure'
  | 'formula'
  | 'page-break'
  | 'appendix'
  | 'bibliography'
  | 'toc'
  | 'raw';

export interface HeadingBlock {
  type: 'heading';
  level: number; // 1, 2, 3
  text: string;
  number?: string; // e.g. "1", "1.1", "1.1.1" or undefined for structural (ВВЕДЕНИЕ)
  isStructural?: boolean; // Введение, Заключение, etc.
  id: string;
}

export interface ParagraphBlock {
  type: 'paragraph';
  text: string;
  isFirstAfterHeading?: boolean;
}

export interface ListItem {
  text: string;
  prefix?: string; // e.g. "а)", "б)" or "1)", "2)" or "—"
}

export interface ListBlock {
  type: 'bullet-list' | 'numbered-list';
  items: ListItem[];
  listType: 'bullet' | 'alpha' | 'numeric';
}

export interface TableColumnConfig {
  widthPercent?: number;
  align?: 'left' | 'center' | 'right';
}

export interface TableBlock {
  type: 'table';
  title: string;
  tableNumber: number;
  headers: string[];
  rows: string[][];
  fontSizePt?: number; // 10, 11, 12, 14
  columnsConfig?: TableColumnConfig[];
  rawCsv?: string;
  id: string;
}

export interface FigureBlock {
  type: 'figure';
  figureNumber: number;
  title: string;
  src: string; // base64 or url
  widthPercent?: number; // default 80%
  id: string;
}

export interface FormulaBlock {
  type: 'formula';
  formulaNumber?: number;
  latex: string;
  isNumbered: boolean;
  explanation?: string;
  id: string;
}

export interface AppendixBlock {
  type: 'appendix';
  letter: string; // А, Б, В...
  appendixType: 'обязательное' | 'рекомендуемое' | 'справочное';
  title: string;
  content: string;
  id: string;
}

export interface BibSource {
  id: string;
  citeKey: string; // e.g. "ivanov2023"
  type: 'book' | 'article' | 'web' | 'gost' | 'patent' | 'legislation';
  authors?: string;
  title: string;
  year?: string;
  city?: string;
  publisher?: string;
  pages?: string;
  url?: string;
  accessDate?: string;
  journal?: string;
  issue?: string;
  gostNumber?: string;
  formattedText?: string;
}

export interface BibliographyBlock {
  type: 'bibliography';
  sources: BibSource[];
}

export interface TocBlock {
  type: 'toc';
  title: string;
}

export type ParsedBlock =
  | HeadingBlock
  | ParagraphBlock
  | ListBlock
  | TableBlock
  | FigureBlock
  | FormulaBlock
  | AppendixBlock
  | BibliographyBlock
  | TocBlock;

export interface LintMessage {
  id: string;
  line?: number;
  severity: 'error' | 'warning' | 'info';
  category: 'headings' | 'lists' | 'tables' | 'figures' | 'formulas' | 'bibliography' | 'typography';
  title: string;
  message: string;
  ruleCode: string;
  quickFix?: {
    label: string;
    action: () => void;
  };
}

export interface TitlePageConfig {
  enabled: boolean;
  useUploadedDocx: boolean;
  uploadedFileName?: string;
  uploadedDocxData?: ArrayBuffer | null;
  uploadedHtmlPreview?: string;
  ministry: string;
  university: string;
  faculty: string;
  department: string;
  workType: string; // "КУРСОВОЙ ПРОЕКТ", "ВЫПУСКНАЯ КВАЛИФИКАЦИОННАЯ РАБОТА", "РЕФЕРАТ"
  discipline?: string;
  topic: string;
  studentName: string;
  studentGroup: string;
  supervisorName: string;
  supervisorTitle: string;
  consultantName?: string;
  city: string;
  year: string;
}

export interface DocumentSettings {
  standard: 'gost-7-32' | 'vkr-standard' | 'simple-report';
  fontFamily: 'Times New Roman' | 'Liberation Serif';
  fontSizePt: number; // 14
  lineSpacing: number; // 1.5
  paragraphIndentCm: number; // 1.25
  marginsMm: {
    top: number; // 20
    bottom: number; // 20
    left: number; // 30
    right: number; // 15
  };
  pageNumberPosition: 'top-right' | 'top-center' | 'bottom-center' | 'bottom-right';
  showPageNumbersOnFirstPage: boolean;
  strictRussianTypography: boolean; // non-breaking spaces before units, dashes etc.
}
