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
  level: number;
  text: string;
  number?: string;
  isStructural?: boolean;
  id: string;
}

export interface ParagraphBlock {
  type: 'paragraph';
  text: string;
  isFirstAfterHeading?: boolean;
  isFormulaExplanation?: boolean;
  isContinuation?: boolean;
}

export interface ListItem {
  text: string;
  prefix?: string;
  indentLevel?: number;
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
  fontSizePt?: number;
  columnsConfig?: TableColumnConfig[];
  rawCsv?: string;
  /** True only when an explicit title="..." attribute was provided. */
  titleExplicit?: boolean;
  isContinuation?: boolean;
  id: string;
}

export interface FigureBlock {
  type: 'figure';
  figureNumber: number;
  title: string;
  src: string;
  widthPercent?: number;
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
  letter: string;
  appendixType: 'обязательное' | 'рекомендуемое' | 'справочное';
  title: string;
  content: string;
  id: string;
}

export interface BibSource {
  id: string;
  citeKey: string;
  type: 'book' | 'article' | 'web' | 'gost' | 'legislation';
  authors?: string;
  title: string;
  year?: string;
  city?: string;
  publisher?: string;
  pages?: string;
  url?: string;
  doi?: string;
  accessDate?: string;
  journal?: string;
  volume?: string;
  issue?: string;
  gostNumber?: string;
  formattedText?: string;
}

export interface BibliographyBlock {
  type: 'bibliography';
  sources: BibSource[];
  /** True when a structural "СПИСОК ..." heading already opened the page. */
  headingAlreadyRendered?: boolean;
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
  uploadedAssetId?: string;
  ministry: string;
  university: string;
  institute: string;
  faculty: string;
  department: string;
  workType: string;
  direction?: string;
  educationLevel?: string;
  profile?: string;
  topic: string;
  studentName: string;
  studentGroup: string;
  supervisorName: string;
  supervisorTitle: string;
  consultantName?: string;
  normocontrolName?: string;
  city: string;
  year: string;
}

export interface DocumentSettings {
  standard: 'sto-sgau-2018';
  fontFamily: 'Times New Roman' | 'Liberation Serif';
  fontSizePt: number;
  lineSpacing: number;
  paragraphIndentCm: number;
  marginsMm: {
    top: number;
    bottom: number;
    left: number;
    right: number;
  };
  pageNumberPosition: 'bottom-center';
  showPageNumbersOnFirstPage: boolean;
  strictRussianTypography: boolean;
}

// ---------- Backend API Types ----------

export interface UserRole {
  code: 'student' | 'admin' | string;
  name: string;
}

export interface UserProfile {
  id: string;
  email: string;
  full_name: string;
  student_group: string | null;
  institute: string | null;
  faculty: string | null;
  department: string | null;
  role: UserRole;
  is_active: boolean;
  created_at: string;
}

export interface TokenPairResponse {
  access_token: string;
  refresh_token: string;
  token_type: string;
  expires_in: number;
  user: UserProfile;
}

export interface ProjectAssetItem {
  id: string;
  project_id: string;
  asset_type: 'image' | 'title_docx' | string;
  original_filename: string;
  mime_type: string;
  size_bytes: number;
  caption: string | null;
  html_preview: string | null;
  created_at: string;
}

export interface ProjectSummary {
  id: string;
  title: string;
  work_type: string;
  use_uploaded_title: boolean;
  created_at: string;
  updated_at: string;
  assets_count: number;
  files_count: number;
}

export interface ProjectDetail {
  id: string;
  owner_id: string;
  title: string;
  work_type: string;
  markdown_content: string;
  title_page_config: TitlePageConfig;
  use_uploaded_title: boolean;
  created_at: string;
  updated_at: string;
  assets: ProjectAssetItem[];
}

export interface GeneratedFileItem {
  id: string;
  project_id: string | null;
  project_title_snapshot: string;
  file_name: string;
  file_format: 'docx' | 'pdf' | 'zip' | 'md' | string;
  mime_type: string;
  size_bytes: number;
  has_pdf_preview: boolean;
  lint_errors_count: number;
  created_at: string;
}

export interface FileTextPreview {
  file_id: string;
  file_name: string;
  file_format: string;
  content: string | null;
  zip_entries: { name: string; size_bytes: number }[] | null;
}

export interface BibSourceRecord {
  id: string;
  cite_key: string;
  source_type: BibSource['type'];
  authors: string | null;
  title: string;
  year: string | null;
  city: string | null;
  publisher: string | null;
  pages: string | null;
  url: string | null;
  access_date: string | null;
  journal: string | null;
  volume: string | null;
  issue: string | null;
  gost_number: string | null;
  formatted_text: string;
  created_at: string;
}

export interface AdminStats {
  users_count: number;
  projects_count: number;
  generated_files_count: number;
  assets_count: number;
  total_storage_bytes: number;
}
