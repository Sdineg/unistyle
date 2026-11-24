import { STRUCTURAL_HEADINGS } from './parser';

const LIST_ITEM_RE = /^(\s*)([-*•—]|(?:\d+|[а-яёa-z])[\.\)])\s+(.*)$/i;

function indentLen(raw: string): number {
  return raw.replace(/\t/g, '  ').length;
}

/**
 * Automatic normalizer & fixer for Samara University STO 02068410-004-2018 documents.
 */
export function autoFixDocumentMarkdown(markdown: string): {
  newMarkdown: string;
  changesCount: number;
} {
  let changesCount = 0;
  const lines = markdown.replace(/\r\n/g, '\n').split('\n');
  const resultLines: string[] = [];

  let inFence = false;
  let inTable = false;

  for (let i = 0; i < lines.length; i++) {
    let line = lines[i];
    const trimmed = line.trim();

    if (trimmed.startsWith(':::table')) {
      inFence = true;
      inTable = true;
      if (line.includes('title=')) {
        line = line.replace(/title=["']([^"']+)["']/i, (_, title: string) => {
          if (title.endsWith('.')) {
            changesCount++;
            return `title="${title.replace(/\.+$/, '')}"`;
          }
          return `title="${title}"`;
        });
      }
      resultLines.push(line);
      continue;
    }

    if (trimmed.startsWith(':::') && !trimmed.startsWith(':::toc')) {
      inFence = !inFence;
      if (!inFence) inTable = false;
      resultLines.push(line);
      continue;
    }

    if (inTable && trimmed) {
      const cells = line.split(',').map((c) => c.trim());
      if (cells.some((c) => c === '')) {
        line = cells.map((c) => (c === '' ? '-' : c)).join(', ');
        changesCount++;
      }
      resultLines.push(line);
      continue;
    }

    if (inFence) {
      resultLines.push(line);
      continue;
    }

    // 1. Headings
    if (trimmed.startsWith('#')) {
      const match = line.match(/^(\s*#+\s*)(.*)$/);
      if (match) {
        const prefix = match[1];
        let text = match[2].trim();
        if (text.endsWith('.')) {
          text = text.replace(/\.+$/, '');
          changesCount++;
        }
        const upper = text.toUpperCase();
        if (STRUCTURAL_HEADINGS.has(upper) && text !== upper) {
          text = upper;
          changesCount++;
        }
        line = `${prefix}${text}`;
      }
      resultLines.push(line);
      continue;
    }

    // 2. Figures
    const figMatch = trimmed.match(/^!\[(.*)\]\((.*)\)$/);
    if (figMatch) {
      let figTitle = figMatch[1].trim();
      const figSrc = figMatch[2].trim();
      if (figTitle.endsWith('.')) {
        figTitle = figTitle.replace(/\.+$/, '');
        line = `![${figTitle}](${figSrc})`;
        changesCount++;
      }
      resultLines.push(line);
      continue;
    }

    // 3. Lists
    const lm = line.match(LIST_ITEM_RE);
    if (lm) {
      const leadingWs = lm[1];
      let marker = lm[2];
      let itemText = lm[3].trim();
      const curIndent = indentLen(leadingWs);

      let prevIdx = resultLines.length - 1;
      while (prevIdx >= 0 && !resultLines[prevIdx].trim()) {
        prevIdx--;
      }
      if (prevIdx >= 0 && !LIST_ITEM_RE.test(resultLines[prevIdx])) {
        const prev = resultLines[prevIdx].trim();
        if (!prev.endsWith(':') && !prev.startsWith('#') && (prev.endsWith('.') || !/[!?:;]/.test(prev.slice(-1)))) {
          resultLines[prevIdx] = resultLines[prevIdx].replace(/[.\s]+$/, '') + ':';
          changesCount++;
        }
      }

      if (['*', '•', '—'].includes(marker)) {
        marker = '-';
        changesCount++;
      }

      if (marker === '-' || marker.endsWith(')')) {
        const firstChar = itemText.charAt(0);
        if (firstChar && /[А-ЯЁA-Z]/.test(firstChar)) {
          itemText = firstChar.toLowerCase() + itemText.slice(1);
          changesCount++;
        }
      }

      let nxtIdx = i + 1;
      while (nxtIdx < lines.length && !lines[nxtIdx].trim()) {
        nxtIdx++;
      }
      const nxtMatch = nxtIdx < lines.length ? lines[nxtIdx].match(LIST_ITEM_RE) : null;

      if (nxtMatch) {
        const nxtIndent = indentLen(nxtMatch[1]);
        if (nxtIndent > curIndent) {
          if (!itemText.endsWith(':')) {
            itemText = itemText.replace(/[.,;:]+$/, '') + ':';
            changesCount++;
          }
        } else if (!itemText.endsWith(';') && !itemText.endsWith(',')) {
          itemText = itemText.replace(/[.,;:]+$/, '') + ';';
          changesCount++;
        }
      } else if (!itemText.endsWith('.')) {
        itemText = itemText.replace(/[.,;:]+$/, '') + '.';
        changesCount++;
      }

      resultLines.push(`${leadingWs}${marker} ${itemText}`);
      continue;
    }

    resultLines.push(line);
  }

  return {
    newMarkdown: resultLines.join('\n'),
    changesCount,
  };
}
