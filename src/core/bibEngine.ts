import { BibSource } from '../types/document';

function splitAuthors(raw?: string): string[] {
  if (!raw || !raw.trim()) return [];
  return raw
    .split(/[,;]+/)
    .map((s) => s.trim())
    .filter(Boolean);
}

function toHeadingAuthor(author: string): string {
  const tokens = author.trim().split(/\s+/);
  if (tokens.length < 2) return author.trim();
  if (tokens[0].includes('.') && !tokens[tokens.length - 1].includes('.')) {
    const surname = tokens[tokens.length - 1];
    const initials = tokens.slice(0, -1).join(' ');
    return `${surname}, ${initials}`;
  }
  const surname = tokens[0].replace(/,$/, '');
  const initials = tokens.slice(1).join(' ');
  return `${surname}, ${initials}`;
}

function toRespAuthor(author: string): string {
  const tokens = author.trim().split(/\s+/);
  if (tokens.length < 2) return author.trim();
  if (tokens[0].includes('.') && !tokens[tokens.length - 1].includes('.')) {
    return author.trim();
  }
  const surname = tokens[0].replace(/,$/, '');
  const rest = tokens.slice(1);
  const allInitials = rest.every((t) => t.length <= 3 && t.includes('.'));
  const initials = allInitials ? rest.join('') : rest.join(' ');
  return `${initials} ${surname}`;
}

/**
 * Formats a bibliographic record strictly per GOST 7.1-2003 & STO SGAU 02068410-004-2018 (Appendix G).
 */
export function formatStoBibRecord(source: BibSource): string {
  if (source.formattedText && source.formattedText.trim().length > 0) {
    return source.formattedText.trim();
  }

  const authorsList = splitAuthors(source.authors);
  const title = (source.title || '').trim();
  const year = (source.year || '').trim();
  const city = (source.city || '').trim();
  const publisher = (source.publisher || '').trim();
  const pages = (source.pages || '').trim();
  const url = (source.url || '').trim();
  const accessDate = (source.accessDate || '').trim();
  const journal = (source.journal || '').trim();
  const volume = (source.volume || '').trim();
  const issue = (source.issue || '').trim();
  const gostNumber = (source.gostNumber || '').trim();

  switch (source.type) {
    case 'book': {
      const parts: string[] = [];
      if (authorsList.length >= 1 && authorsList.length <= 3) {
        const head = toHeadingAuthor(authorsList[0]);
        const resp = authorsList.map(toRespAuthor).join(', ');
        parts.push(`${head} ${title} [Текст] / ${resp}.`);
      } else if (authorsList.length > 3) {
        parts.push(`${title} [Текст] / ${toRespAuthor(authorsList[0])} [и др.].`);
      } else {
        parts.push(`${title} [Текст].`);
      }

      const pubParts: string[] = [];
      if (city && publisher) pubParts.push(`${city} : ${publisher}`);
      else if (city) pubParts.push(city);
      else if (publisher) pubParts.push(publisher);
      if (year) {
        if (pubParts.length > 0) pubParts[pubParts.length - 1] += `, ${year}`;
        else pubParts.push(year);
      }
      if (pubParts.length > 0) {
        parts.push(`– ${pubParts.join('')}.`);
      }
      if (pages) {
        parts.push(`– ${pages} с.`);
      }
      return parts.join(' ');
    }

    case 'article': {
      let base = '';
      if (authorsList.length >= 1 && authorsList.length <= 3) {
        const head = toHeadingAuthor(authorsList[0]);
        const resp = authorsList.map(toRespAuthor).join(', ');
        base = `${head} ${title} [Текст] / ${resp}`;
      } else if (authorsList.length > 3) {
        base = `${title} [Текст] / ${toRespAuthor(authorsList[0])} [и др.]`;
      } else {
        base = `${title} [Текст]`;
      }

      let res = journal ? `${base} // ${journal}.` : `${base}.`;
      if (year) res += ` – ${year}.`;
      if (volume && issue) res += ` – Т. ${volume}, № ${issue}.`;
      else if (volume) res += ` – Т. ${volume}.`;
      else if (issue) res += ` – № ${issue}.`;
      if (pages) res += ` – С. ${pages}.`;
      return res;
    }

    case 'web': {
      let res = '';
      if (authorsList.length >= 1 && authorsList.length <= 3) {
        const head = toHeadingAuthor(authorsList[0]);
        const resp = authorsList.map(toRespAuthor).join(', ');
        res = `${head} ${title} [Электронный ресурс] / ${resp}`;
      } else if (authorsList.length > 3) {
        res = `${title} [Электронный ресурс] / ${toRespAuthor(authorsList[0])} [и др.]`;
      } else {
        res = `${title} [Электронный ресурс]`;
      }

      if (journal) res += ` // ${journal}.`;
      if (city || year) {
        const loc = [city, year].filter(Boolean).join(', ');
        res += ` – ${loc}.`;
      }
      if (url) res += ` – URL: ${url}`;
      if (accessDate) res += ` (дата обращения: ${accessDate}).`;
      else if (!res.endsWith('.')) res += '.';
      return res;
    }

    case 'gost': {
      const head = gostNumber ? `${gostNumber}. ${title}` : title;
      let res = `${head} [Текст]`;
      const locParts: string[] = [];
      if (city && publisher) locParts.push(`${city} : ${publisher}`);
      else if (city) locParts.push(city);
      else if (publisher) locParts.push(publisher);
      if (year) {
        if (locParts.length > 0) locParts[locParts.length - 1] += `, ${year}`;
        else locParts.push(year);
      }
      if (locParts.length > 0) res += `. – ${locParts.join('')}.`;
      else res += '.';
      if (pages) res += ` – ${pages} с.`;
      return res;
    }

    case 'legislation': {
      let res = `Нормативно-правовой акт. ${title} [Текст]`;
      if (year) res += ` (${year})`;
      if (journal) res += ` // ${journal}.`;
      else if (url) res += ` // URL: ${url}.`;
      else res += '.';
      return res;
    }

    default:
      return `${title} [Текст].`;
  }
}

export const formatGostBibRecord = formatStoBibRecord;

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
      const colonIdx = line.indexOf(':');
      if (colonIdx > 0) {
        const key = line.substring(0, colonIdx).trim();
        const val = line.substring(colonIdx + 1).trim().replace(/^["']|["']$/g, '');
        if (key === 'type') currentSource.type = val as BibSource['type'];
        else if (key === 'authors') currentSource.authors = val;
        else if (key === 'title') currentSource.title = val;
        else if (key === 'year') currentSource.year = val;
        else if (key === 'city') currentSource.city = val;
        else if (key === 'publisher') currentSource.publisher = val;
        else if (key === 'pages') currentSource.pages = val;
        else if (key === 'url') currentSource.url = val;
        else if (key === 'accessDate' || key === 'access_date') currentSource.accessDate = val;
        else if (key === 'journal') currentSource.journal = val;
        else if (key === 'volume') currentSource.volume = val;
        else if (key === 'issue') currentSource.issue = val;
        else if (key === 'gostNumber' || key === 'gost_number') currentSource.gostNumber = val;
      }
    }
  }

  if (currentSource && currentSource.title) {
    sources.push(currentSource as BibSource);
  }

  return sources;
}
