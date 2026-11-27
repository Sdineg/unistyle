const PATRONYMIC_RE =
  /(?:ович|евич|ич|овна|евна|ична|инична|оглы|кызы)$/i;

const SURNAME_SUFFIX_RE =
  /(?:ов|ова|ев|ева|ёв|ёва|ин|ина|ын|ына|ский|ская|цкий|цкая|ой|ая|ий|их|ых|енко|ко|ук|юк|дзе|швили|ян|идзе)$/i;

function isInitialToken(token: string): boolean {
  const clean = token.replace(/\.$/, '');
  if (!clean) return false;
  if (token.endsWith('.') && clean.length <= 2) return true;
  return clean.length === 1 && /^[А-ЯЁA-Z]$/i.test(clean);
}

function toInitial(token: string): string {
  const clean = token.trim().replace(/\.$/, '');
  if (!clean) return '';
  return `${clean.charAt(0).toUpperCase()}.`;
}

function splitCompactTokens(raw: string): string[] {
  return raw
    .trim()
    .replace(/\s+/g, ' ')
    .replace(/([А-ЯЁA-Z]\.)(?=[А-ЯЁA-Z])/g, '$1 ')
    .split(/\s+/)
    .filter(Boolean);
}

function extractSurnameAndInitials(
  raw: string
): { surname: string; initials: string[] } | null {
  const tokens = splitCompactTokens(raw);
  if (tokens.length < 2) return null;

  const initialFlags = tokens.map(isInitialToken);

  // Leading initials: "А. В. Силантьев" or "А. Силантьев"
  if (initialFlags[0]) {
    let splitIdx = 0;
    while (splitIdx < tokens.length && initialFlags[splitIdx]) {
      splitIdx++;
    }
    const initials = tokens.slice(0, splitIdx).map(toInitial).filter(Boolean);
    const surname = tokens.slice(splitIdx).join(' ');
    if (surname && initials.length > 0) {
      return { surname, initials };
    }
  }

  // Trailing initials: "Силантьев А. В." or "Петров П.П."
  if (initialFlags[tokens.length - 1]) {
    let splitIdx = tokens.length;
    while (splitIdx > 0 && initialFlags[splitIdx - 1]) {
      splitIdx--;
    }
    const surname = tokens.slice(0, splitIdx).join(' ');
    const initials = tokens.slice(splitIdx).map(toInitial).filter(Boolean);
    if (surname && initials.length > 0) {
      return { surname, initials };
    }
  }

  // 3+ full words
  if (tokens.length >= 3) {
    if (PATRONYMIC_RE.test(tokens[tokens.length - 1])) {
      // "Силантьев Андрей Вячеславович"
      return {
        surname: tokens[0],
        initials: tokens.slice(1).map(toInitial).filter(Boolean),
      };
    }
    if (PATRONYMIC_RE.test(tokens[1])) {
      // "Андрей Вячеславович Силантьев"
      return {
        surname: tokens.slice(2).join(' '),
        initials: tokens.slice(0, 2).map(toInitial).filter(Boolean),
      };
    }
    return {
      surname: tokens[0],
      initials: tokens.slice(1).map(toInitial).filter(Boolean),
    };
  }

  // 2 full words: decide "Фамилия Имя" vs "Имя Фамилия"
  const [first, second] = tokens;
  if (SURNAME_SUFFIX_RE.test(second) && !SURNAME_SUFFIX_RE.test(first)) {
    return { surname: second, initials: [toInitial(first)] };
  }
  return { surname: first, initials: [toInitial(second)] };
}

/**
 * Normalizes a Russian/Latin person name into "И. О. Фамилия" or "Фамилия И. О.".
 * Single-word strings or empty inputs are returned trimmed unchanged.
 */
export function formatPersonName(
  raw?: string | null,
  order: 'initials-first' | 'surname-first' = 'initials-first'
): string {
  const clean = (raw || '').trim();
  if (!clean) return '';

  const parsed = extractSurnameAndInitials(clean);
  if (!parsed) return clean;

  const initStr = parsed.initials.join(' ');
  return order === 'surname-first'
    ? `${parsed.surname} ${initStr}`
    : `${initStr} ${parsed.surname}`;
}

/**
 * Extracts a friendly short display name (typically the given first name)
 * for UI headers from a full name string, keeping full name for tooltips.
 */
export function formatShortUserDisplayName(fullName?: string | null): string {
  const clean = (fullName || '').trim();
  if (!clean) return '';
  const tokens = splitCompactTokens(clean);
  if (tokens.length === 1) return tokens[0];

  // Initials form -> keep initials + surname
  if (tokens.some(isInitialToken)) {
    return formatPersonName(clean, 'initials-first');
  }

  if (tokens.length >= 3) {
    if (PATRONYMIC_RE.test(tokens[1])) {
      return tokens[0]; // "Андрей Вячеславович Силантьев" -> "Андрей"
    }
    return tokens[1]; // "Силантьев Андрей Вячеславович" -> "Андрей"
  }

  const [first, second] = tokens;
  if (SURNAME_SUFFIX_RE.test(second) && !SURNAME_SUFFIX_RE.test(first)) {
    return first;
  }
  if (SURNAME_SUFFIX_RE.test(first) && !SURNAME_SUFFIX_RE.test(second)) {
    return second;
  }
  return second;
}
