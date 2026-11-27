export interface FoldedMarkdownResult {
  displayText: string;
  tokenMap: Map<string, string>;
  foldedCount: number;
}

export const MIN_FOLD_BASE64_LENGTH = 64;

const DATA_IMAGE_URI_RE =
  /data:image\/([a-zA-Z0-9.+-]+);base64,([A-Za-z0-9+/=]{64,})/g;

const PLACEHOLDER_RE = /\[\[IMG_DATA_\d+:[^:\]]+:[^\]]+\]\]/g;

function formatPayloadSize(base64Length: number): string {
  const approxBytes = Math.round((base64Length * 3) / 4);
  if (approxBytes < 1024) {
    return `${approxBytes}B`;
  }
  const kb = approxBytes / 1024;
  return kb >= 10 ? `${Math.round(kb)}KB` : `${kb.toFixed(1)}KB`;
}

/**
 * Counts foldable base64 data:image URIs in markdown source.
 */
export function countFoldableBase64Images(markdown: string): number {
  if (!markdown || !markdown.includes('data:image/')) return 0;
  let count = 0;
  DATA_IMAGE_URI_RE.lastIndex = 0;
  while (DATA_IMAGE_URI_RE.exec(markdown) !== null) {
    count++;
  }
  return count;
}

/**
 * Replaces bulky inline base64 data:image URIs with compact human-readable
 * placeholders so the markdown editor remains responsive and easy to read.
 */
export function foldBase64Images(markdown: string): FoldedMarkdownResult {
  const tokenMap = new Map<string, string>();
  if (!markdown || !markdown.includes('data:image/')) {
    return { displayText: markdown, tokenMap, foldedCount: 0 };
  }

  const uriToPlaceholder = new Map<string, string>();
  let nextIdx = 1;
  let foldedCount = 0;

  DATA_IMAGE_URI_RE.lastIndex = 0;
  const displayText = markdown.replace(
    DATA_IMAGE_URI_RE,
    (fullMatch, rawSubtype: string, payload: string) => {
      foldedCount++;
      const existing = uriToPlaceholder.get(fullMatch);
      if (existing) return existing;

      const ext = rawSubtype.toLowerCase().replace(/\+xml$/, '');
      const placeholder = `[[IMG_DATA_${nextIdx}:${ext}:${formatPayloadSize(payload.length)}]]`;
      nextIdx++;
      uriToPlaceholder.set(fullMatch, placeholder);
      tokenMap.set(placeholder, fullMatch);
      return placeholder;
    }
  );

  return { displayText, tokenMap, foldedCount };
}

/**
 * Restores folded placeholders back into their exact original base64 data:image URIs.
 */
export function unfoldBase64Images(
  displayText: string,
  tokenMap: Map<string, string>
): string {
  if (!displayText || tokenMap.size === 0) return displayText;
  return displayText.replace(PLACEHOLDER_RE, (token) => tokenMap.get(token) ?? token);
}
