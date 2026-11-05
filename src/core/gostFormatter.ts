/**
 * Automatic normalizer & fixer for Russian University / GOST standard documents
 */

export function autoFixDocumentMarkdown(markdown: string): {
  newMarkdown: string;
  changesCount: number;
} {
  let changesCount = 0;
  const lines = markdown.replace(/\r\n/g, '\n').split('\n');
  const resultLines: string[] = [];

  for (let i = 0; i < lines.length; i++) {
    let line = lines[i];

    // 1. Fix headings trailing dots
    if (line.trim().startsWith('#')) {
      const match = line.match(/^(\s*#+\s*)(.*)$/);
      if (match) {
        const prefix = match[1];
        let text = match[2].trim();

        // Remove trailing dot
        if (text.endsWith('.')) {
          text = text.replace(/\.+$/, '');
          changesCount++;
        }

        // Capitalize structural headings
        const upper = text.toUpperCase();
        if (
          ['ВВЕДЕНИЕ', 'ЗАКЛЮЧЕНИЕ', 'СОДЕРЖАНИЕ', 'СПИСОК ИСПОЛЬЗОВАННЫХ ИСТОЧНИКОВ', 'СПИСОК ЛИТЕРАТУРЫ'].includes(upper) &&
          text !== upper
        ) {
          text = upper;
          changesCount++;
        }

        line = `${prefix}${text}`;
      }
      resultLines.push(line);
      continue;
    }

    // 2. Fix Lists: check if list item
    const isBullet = /^[-*•]\s+/.test(line.trim());
    const isNumbered = /^([а-яёa-z]|\d+)[\.\)]\s+/i.test(line.trim());

    if (isBullet || isNumbered) {
      // Check previous line for colon
      if (resultLines.length > 0) {
        let prevIdx = resultLines.length - 1;
        while (prevIdx >= 0 && !resultLines[prevIdx].trim()) {
          prevIdx--;
        }
        if (prevIdx >= 0) {
          const prev = resultLines[prevIdx].trim();
          const prevIsList = /^[-*•]\s+/.test(prev) || /^([а-яёa-z]|\d+)[\.\)]\s+/i.test(prev);
          if (!prevIsList && !prev.endsWith(':') && (prev.endsWith('.') || !/[!?:;]/.test(prev.slice(-1)))) {
            resultLines[prevIdx] = resultLines[prevIdx].replace(/[\.\s]+$/, '') + ':';
            changesCount++;
          }
        }
      }

      // Check next line to determine if this is the last list item
      let nextIdx = i + 1;
      let nextIsList = false;
      while (nextIdx < lines.length) {
        const nextTrim = lines[nextIdx].trim();
        if (!nextTrim) {
          nextIdx++;
          continue;
        }
        nextIsList = /^[-*•]\s+/.test(nextTrim) || /^([а-яёa-z]|\d+)[\.\)]\s+/i.test(nextTrim);
        break;
      }

      const match = line.match(/^(\s*[-*•]|\s*[а-яёa-z]\)|\s*\d+[\.\)])\s+(.*)$/i);
      if (match) {
        const prefix = match[1];
        let itemText = match[2].trim();

        // Lowercase first letter for bullet/alpha lists
        if (/^(\s*[-*•]|\s*[а-яёa-z]\))/i.test(prefix)) {
          const firstChar = itemText.charAt(0);
          if (firstChar && /[А-ЯЁA-Z]/.test(firstChar)) {
            itemText = firstChar.toLowerCase() + itemText.slice(1);
            changesCount++;
          }
        }

        // Fix ending punctuation
        if (nextIsList) {
          // Intermediate item should end with ';'
          if (!itemText.endsWith(';')) {
            itemText = itemText.replace(/[\.,;:]+$/, '') + ';';
            changesCount++;
          }
        } else {
          // Last item should end with '.'
          if (!itemText.endsWith('.')) {
            itemText = itemText.replace(/[\.,;:]+$/, '') + '.';
            changesCount++;
          }
        }

        line = `${prefix} ${itemText}`;
      }

      resultLines.push(line);
      continue;
    }

    // 3. Fix figure title trailing dots
    const figMatch = line.match(/^!\[(.*)\]\((.*)\)$/);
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

    // 4. Fix table title trailing dots in :::table [title="..."]
    if (line.trim().startsWith(':::table')) {
      if (line.includes('title=')) {
        line = line.replace(/title=["']([^"']+)["']/i, (_, title) => {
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

    resultLines.push(line);
  }

  return {
    newMarkdown: resultLines.join('\n'),
    changesCount,
  };
}
