import { TableBlock } from '../types/document';

/**
 * Formats the table caption per STO 6.2.4. When the title came from an explicit
 * `title=` attribute or a comment-title line, the caption includes it; otherwise
 * only `Таблица N` is rendered (no duplicated default placeholder).
 */
export function formatTableCaption(
  block: Pick<TableBlock, 'tableNumber' | 'title' | 'titleExplicit'>
): string {
  const title = (block.title || '').trim();
  return block.titleExplicit && title
    ? `Таблица ${block.tableNumber} – ${title}`
    : `Таблица ${block.tableNumber}`;
}
