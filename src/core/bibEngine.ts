import { BibSource } from '../types/document';

/**
 * Formats a single bibliographic record according to GOST 7.0.5-2008 / GOST 7.1-2003
 */
export function formatGostBibRecord(source: BibSource): string {
  if (source.formattedText && source.formattedText.trim().length > 0) {
    return source.formattedText.trim();
  }

  const {
    type,
    authors = '',
    title,
    year = '',
    city = 'М.',
    publisher = '',
    pages = '',
    url = '',
    accessDate = '',
    journal = '',
    issue = '',
    gostNumber = '',
  } = source;

  switch (type) {
    case 'book': {
      let res = '';
      if (authors) {
        res += `${authors.trim()} `;
      }
      res += `${title.trim()}`;
      if (city || publisher || year) {
        res += ' – ';
        if (city) res += `${city.trim()} : `;
        if (publisher) res += `${publisher.trim()}, `;
        if (year) res += `${year.trim()}.`;
      }
      if (pages) {
        res += ` – ${pages.trim()} с.`;
      }
      return res;
    }

    case 'article': {
      let res = '';
      if (authors) {
        res += `${authors.trim()} `;
      }
      res += `${title.trim()} // `;
      if (journal) res += `${journal.trim()}.`;
      if (year) res += ` – ${year.trim()}.`;
      if (issue) res += ` – № ${issue.trim()}.`;
      if (pages) res += ` – С. ${pages.trim()}.`;
      return res;
    }

    case 'web': {
      let res = `${title.trim()} [Электронный ресурс]`;
      if (url) {
        res += ` // URL: ${url.trim()}`;
      }
      if (accessDate) {
        res += ` (дата обращения: ${accessDate.trim()}).`;
      } else {
        res += '.';
      }
      return res;
    }

    case 'gost': {
      let res = '';
      if (gostNumber) {
        res += `${gostNumber.trim()}. `;
      }
      res += `${title.trim()}.`;
      if (city || publisher || year) {
        res += ' – ';
        if (city) res += `${city.trim()} : `;
        if (publisher) res += `${publisher.trim()}, `;
        if (year) res += `${year.trim()}.`;
      }
      if (pages) {
        res += ` – ${pages.trim()} с.`;
      }
      return res;
    }

    case 'legislation': {
      let res = `${title.trim()}`;
      if (year) res += ` от ${year.trim()}`;
      if (url) res += ` // СПС «КонсультантПлюс». URL: ${url.trim()}`;
      return res;
    }

    default:
      return `${authors ? authors + ' ' : ''}${title}. ${year ? '– ' + year : ''}`;
  }
}

/**
 * Extracts and parses bibliography block from custom markdown syntax
 * Syntax example:
 * :::bib
 * - id: gost732
 *   type: gost
 *   gostNumber: ГОСТ 7.32-2017
 *   title: Отчет о научно-исследовательской работе
 *   year: 2018
 *   city: М.
 *   publisher: Стандартинформ
 *   pages: 28
 * :::
 */
export function parseBibBlock(content: string): BibSource[] {
  const sources: BibSource[] = [];
  const lines = content.split('\n');
  let currentSource: Partial<BibSource> | null = null;

  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line) continue;

    if (line.startsWith('- id:') || line.startsWith('- key:')) {
      if (currentSource && currentSource.title) {
        sources.push(currentSource as BibSource);
      }
      const citeKey = line.replace(/^- (id|key):\s*/, '').trim();
      currentSource = {
        id: citeKey || `source_${sources.length + 1}`,
        citeKey: citeKey || `source_${sources.length + 1}`,
        type: 'book',
        title: '',
      };
      continue;
    }

    if (!currentSource && line.startsWith('- ')) {
      // Freeform bibliographic item starting with bullet
      const text = line.substring(2).trim();
      sources.push({
        id: `source_${sources.length + 1}`,
        citeKey: `ref_${sources.length + 1}`,
        type: 'book',
        title: text,
        formattedText: text,
      });
      continue;
    }

    if (currentSource) {
      const match = line.match(/^([a-zA-Z0-9_]+):\s*(.*)$/);
      if (match) {
        const [, key, val] = match;
        const cleanVal = val.replace(/^["']|["']$/g, '').trim();
        (currentSource as Record<string, string>)[key] = cleanVal;
      }
    }
  }

  if (currentSource && currentSource.title) {
    sources.push(currentSource as BibSource);
  }

  return sources;
}
