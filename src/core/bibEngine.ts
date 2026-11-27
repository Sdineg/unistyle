import { BibSource } from '../types/document';
import { normalizeDashes } from './typography';

function splitAuthors(raw?: string): string[] {
  if (!raw || !raw.trim()) return [];
  return raw
    .split(/[,;]+/)
    .map((s) => s.trim())
    .filter(Boolean);
}

function isEnglishBibSource(authors: string, title: string): boolean {
  const sample = `${authors} ${title}`.trim();
  return /[A-Za-z]/.test(sample) && !/[А-Яа-яЁё]/.test(sample);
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

function formatAuthorHeaderAndResp(
  authorsList: string[],
  isEnglish: boolean
): { headAuthor: string; respArea: string } {
  if (authorsList.length === 0) {
    return { headAuthor: '', respArea: '' };
  }
  if (authorsList.length <= 3) {
    return {
      headAuthor: `${toHeadingAuthor(authorsList[0])} `,
      respArea: authorsList.map(toRespAuthor).join(', '),
    };
  }
  if (authorsList.length === 4) {
    return {
      headAuthor: '',
      respArea: authorsList.map(toRespAuthor).join(', '),
    };
  }
  const etAl = isEnglish ? '[et al.]' : '[и др.]';
  return {
    headAuthor: '',
    respArea: `${authorsList.slice(0, 3).map(toRespAuthor).join(', ')} ${etAl}`,
  };
}

/**
 * Formats a bibliographic record strictly per GOST 7.1-2003 / GOST R 7.0.100-2018 & STO SGAU.
 */
export function formatStoBibRecord(source: BibSource): string {
  if (source.formattedText && source.formattedText.trim().length > 0) {
    return normalizeDashes(source.formattedText.trim());
  }

  const authorsList = splitAuthors(source.authors);
  const title = (source.title || '').trim();
  const year = (source.year || '').trim();
  const city = (source.city || '').trim();
  const publisher = (source.publisher || '').trim();
  const pages = (source.pages || '').trim();
  const url = (source.url || '').trim();
  const doi = (source.doi || '').trim().replace(/^doi:\s*/i, '');
  const accessDate = (source.accessDate || '').trim();
  const journal = (source.journal || '').trim();
  const volume = (source.volume || '').trim();
  const issue = (source.issue || '').trim();
  const gostNumber = (source.gostNumber || '').trim();

  const isEng = isEnglishBibSource(source.authors || '', title);
  const { headAuthor, respArea } = formatAuthorHeaderAndResp(authorsList, isEng);

  let result = '';

  switch (source.type) {
    case 'book': {
      const marker = isEng ? '' : ' [Текст]';
      let base = `${headAuthor}${title}${marker}`;
      if (respArea) base += ` / ${respArea}`;
      base += '.';
      const parts: string[] = [base];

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
        parts.push(`– ${pages} ${isEng ? 'p.' : 'с.'}`);
      }
      if (doi) {
        parts.push(`– DOI: ${doi}.`);
      }
      if (url) {
        let u = `– URL: ${url}`;
        if (accessDate) u += ` (дата обращения: ${accessDate}).`;
        parts.push(u);
      }
      result = parts.join(' ');
      break;
    }

    case 'article': {
      const marker = isEng ? '' : ' [Текст]';
      let base = `${headAuthor}${title}${marker}`;
      if (respArea) base += ` / ${respArea}`;

      let res = base;
      if (doi) {
        res += `. – DOI: ${doi}`;
      }
      res += journal ? ` // ${journal}.` : doi ? '.' : '.';
      if (year) res += ` – ${year}.`;
      const volLabel = isEng ? 'Vol.' : 'Т.';
      const issLabel = isEng ? 'No.' : '№';
      const pageLabel = isEng ? 'P.' : 'С.';
      if (volume && issue) res += ` – ${volLabel} ${volume}, ${issLabel} ${issue}.`;
      else if (volume) res += ` – ${volLabel} ${volume}.`;
      else if (issue) res += ` – ${issLabel} ${issue}.`;
      if (pages) res += ` – ${pageLabel} ${pages}.`;
      if (url) {
        res += ` – URL: ${url}`;
        if (accessDate) res += ` (дата обращения: ${accessDate}).`;
        else if (!res.endsWith('.')) res += '.';
      }
      result = res;
      break;
    }

    case 'web': {
      const marker = ' [Электронный ресурс]';
      let res = `${headAuthor}${title}${marker}`;
      if (respArea) res += ` / ${respArea}`;
      if (doi) res += `. – DOI: ${doi}`;
      if (journal) res += ` // ${journal}.`;
      if (city || year) {
        const loc = [city, year].filter(Boolean).join(', ');
        res += ` – ${loc}.`;
      }
      if (url) res += ` – URL: ${url}`;
      if (accessDate) res += ` (дата обращения: ${accessDate}).`;
      else if (!res.endsWith('.')) res += '.';
      result = res;
      break;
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
      result = res;
      break;
    }

    case 'legislation': {
      let res = `Нормативно-правовой акт. ${title} [Текст]`;
      if (year) res += ` (${year})`;
      if (journal) res += ` // ${journal}.`;
      else if (url) res += ` // URL: ${url}.`;
      else res += '.';
      result = res;
      break;
    }

    default:
      result = `${title} [Текст].`;
  }

  return normalizeDashes(result);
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
        else if (key === 'doi') currentSource.doi = val;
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
