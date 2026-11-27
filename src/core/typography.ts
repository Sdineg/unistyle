const EN_DASH = '\u2013';

const TOC_EXCLUDED_HEADINGS = new Set(['РЕФЕРАТ', 'АННОТАЦИЯ', 'СОДЕРЖАНИЕ']);

const UPPERCASE_ACRONYMS = new Set([
  'СТО',
  'СГАУ',
  'ГОСТ',
  'ВКР',
  'НИР',
  'DOCX',
  'PDF',
  'ZIP',
  'API',
  'URL',
  'DOI',
  'CNN',
  'LSTM',
  'RNN',
  'BERT',
  'SVM',
  'ЭКГ',
  'МРТ',
  'КТ',
  'ИИ',
  'РФ',
  'SQL',
  'JSON',
  'XML',
  'SVG',
  'PNG',
  'HTML',
  'CSS',
  'HTTP',
  'JWT',
  'RBAC',
  'CSP',
  '3D',
  '2D',
  'STL',
  'A4',
  'А4',
  'AI',
  'ML',
  'NLP',
]);

const PRESERVED_CASE_TOKENS: Record<string, string> = {
  LATEX: 'LaTeX',
  MARKDOWN: 'Markdown',
  FASTAPI: 'FastAPI',
  POSTGRESQL: 'PostgreSQL',
  LIBREOFFICE: 'LibreOffice',
  KATEX: 'KaTeX',
  WORD: 'Word',
};

const DASH_SEGMENT_RE =
  /(\$\$[\s\S]*?\$\$|(?<!\\)\$(?!\s)[^$\n]+?(?<!\s)\$(?!\d)|data:image\/[^\s)]+|https?:\/\/\S+)/g;

/**
 * Replaces em-dashes, horizontal bars, figure dashes, and spaced ASCII dashes
 * (`--`, `---`) with the typographic en-dash (`–`), leaving math spans, data
 * URIs, URLs, and leading markdown list markers untouched.
 */
export function normalizeDashes(text: string): string {
  if (!text) return text;
  const parts = text.split(DASH_SEGMENT_RE);
  return parts
    .map((part, idx) => {
      if (idx % 2 === 1) return part;
      return part
        .replace(/[\u2014\u2015\u2012]/g, EN_DASH)
        .replace(/([ \t])---?(?=[ \t]|$)/g, `$1${EN_DASH}`);
    })
    .join('');
}

/**
 * Formats a formula explanation paragraph ("где ...") per STO:
 * - starts lowercase ("где ") without a following colon or comma;
 * - converts dashes outside math spans to en-dash ("–").
 */
export function formatFormulaExplanation(text: string): string {
  if (!text) return text;
  const normalizedLead = text.trim().replace(/^где\s*[:,]?\s+/i, 'где ');
  const normalized = normalizeDashes(normalizedLead);
  const parts = normalized.split(DASH_SEGMENT_RE);
  return parts
    .map((part, idx) => {
      if (idx % 2 === 1) return part;
      return part.replace(/([ \t])-(?=[ \t])/g, `$1${EN_DASH}`);
    })
    .join('');
}

/**
 * Returns true when a heading must be omitted from the generated TOC
 * per STO SGAU / Samara University 2023 guidelines (РЕФЕРАТ, АННОТАЦИЯ, СОДЕРЖАНИЕ).
 */
export function isExcludedFromToc(headingText: string): boolean {
  const normalized = headingText.trim().replace(/\.+$/, '').toUpperCase();
  return TOC_EXCLUDED_HEADINGS.has(normalized);
}

/**
 * Formats ALL-CAPS headings (structural or chapter headings) to Sentence case
 * for use in TOC entries and normalized headings while preserving uppercase
 * acronyms and mixed-case brand/tech tokens.
 */
export function formatTocTitle(text: string, _isStructural?: boolean): string {
  const clean = text.trim().replace(/\.+$/, '');
  if (!clean) return '';

  const hasLower = /[a-zа-яё]/.test(clean);
  const hasUpper = /[A-ZА-ЯЁ]/.test(clean);
  if (hasLower || !hasUpper) {
    return clean;
  }

  let isFirstWord = true;
  return clean
    .split(/(\s+)/)
    .map((chunk) => {
      if (!chunk || /^\s+$/.test(chunk)) return chunk;

      return chunk
        .split(/(-|\u2013)/)
        .map((sub) => {
          if (sub === '-' || sub === EN_DASH || !sub) return sub;

          const match = sub.match(/^([^A-Za-zА-Яа-яЁё0-9]*)(.*?)([^A-Za-zА-Яа-яЁё0-9]*)$/);
          if (!match) return sub;
          const [, lead, core, trail] = match;
          if (!core) return sub;

          const upperCore = core.toUpperCase();
          const hadLetter = /[A-Za-zА-Яа-яЁё]/.test(core);
          const wasFirst = isFirstWord && hadLetter;
          if (hadLetter) {
            isFirstWord = false;
          }

          const preserved = PRESERVED_CASE_TOKENS[upperCore];
          if (preserved) {
            return `${lead}${preserved}${trail}`;
          }
          if (UPPERCASE_ACRONYMS.has(upperCore)) {
            return `${lead}${upperCore}${trail}`;
          }

          const lowered = core.toLowerCase();
          const formatted = wasFirst
            ? lowered.charAt(0).toUpperCase() + lowered.slice(1)
            : lowered;
          return `${lead}${formatted}${trail}`;
        })
        .join('');
    })
    .join('');
}
