const ALLOWED_TAGS = new Set([
  'P',
  'BR',
  'STRONG',
  'B',
  'EM',
  'I',
  'U',
  'S',
  'SUB',
  'SUP',
  'H1',
  'H2',
  'H3',
  'H4',
  'H5',
  'H6',
  'TABLE',
  'THEAD',
  'TBODY',
  'TFOOT',
  'TR',
  'TH',
  'TD',
  'UL',
  'OL',
  'LI',
  'SPAN',
  'DIV',
  'BLOCKQUOTE',
  'PRE',
  'CODE',
]);

const DROP_TAGS = new Set(['SCRIPT', 'STYLE', 'IFRAME', 'OBJECT', 'EMBED', 'SVG']);

function cleanNode(node: Node, doc: Document): Node | null {
  if (node.nodeType === Node.TEXT_NODE) {
    return doc.createTextNode(node.textContent || '');
  }
  if (node.nodeType !== Node.ELEMENT_NODE) {
    return null;
  }

  const el = node as Element;
  const tag = el.tagName.toUpperCase();
  if (DROP_TAGS.has(tag)) {
    return null;
  }

  if (!ALLOWED_TAGS.has(tag)) {
    const frag = doc.createDocumentFragment();
    el.childNodes.forEach((child) => {
      const cleaned = cleanNode(child, doc);
      if (cleaned) frag.appendChild(cleaned);
    });
    return frag;
  }

  const out = doc.createElement(tag.toLowerCase());
  if (tag === 'TD' || tag === 'TH') {
    for (const attr of ['colspan', 'rowspan']) {
      const val = el.getAttribute(attr);
      if (val && /^\d+$/.test(val.trim())) {
        out.setAttribute(attr, val.trim());
      }
    }
  }

  el.childNodes.forEach((child) => {
    const cleaned = cleanNode(child, doc);
    if (cleaned) out.appendChild(cleaned);
  });

  return out;
}

/**
 * Strictly sanitizes HTML previews (from mammoth or stored config) against XSS.
 */
export function sanitizeHtml(rawHtml: string): string {
  if (!rawHtml) return '';
  if (typeof DOMParser === 'undefined' || typeof document === 'undefined') {
    return rawHtml.replace(/<[^>]*>/g, '');
  }

  const parser = new DOMParser();
  const parsed = parser.parseFromString(rawHtml, 'text/html');
  const container = document.createElement('div');

  parsed.body.childNodes.forEach((child) => {
    const cleaned = cleanNode(child, document);
    if (cleaned) container.appendChild(cleaned);
  });

  return container.innerHTML;
}
