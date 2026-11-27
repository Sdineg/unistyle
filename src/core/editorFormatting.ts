export interface TextEditResult {
  value: string;
  selectionStart: number;
  selectionEnd: number;
}

/**
 * Inserts prefix/suffix around the selected range (or defaultText when collapsed)
 * and selects the inner inserted text.
 */
export function insertAtSelection(
  text: string,
  start: number,
  end: number,
  prefix: string,
  suffix = '',
  defaultText = ''
): TextEditResult {
  const safeStart = Math.max(0, Math.min(start, text.length));
  const safeEnd = Math.max(safeStart, Math.min(end, text.length));
  const selected = text.slice(safeStart, safeEnd);
  const inner = selected || defaultText;
  const value = text.slice(0, safeStart) + prefix + inner + suffix + text.slice(safeEnd);
  const selectionStart = safeStart + prefix.length;
  const selectionEnd = selectionStart + inner.length;
  return { value, selectionStart, selectionEnd };
}

function hasExactOuterMarker(
  text: string,
  start: number,
  end: number,
  marker: '**' | '*'
): boolean {
  const mLen = marker.length;
  if (start < mLen || end + mLen > text.length) return false;
  if (text.slice(start - mLen, start) !== marker || text.slice(end, end + mLen) !== marker) {
    return false;
  }
  if (marker === '*') {
    // Distinguish *italic* from **bold** unless wrapped with ***both***
    const beforeBefore = text[start - 2] === '*';
    const afterAfter = text[end + 1] === '*';
    const tripleLeft = beforeBefore && text[start - 3] === '*';
    const tripleRight = afterAfter && text[end + 2] === '*';
    if ((beforeBefore && !tripleLeft) || (afterAfter && !tripleRight)) {
      return false;
    }
  }
  return true;
}

function hasExactInnerMarker(selected: string, marker: '**' | '*'): boolean {
  const mLen = marker.length;
  if (selected.length < mLen * 2) return false;
  if (!selected.startsWith(marker) || !selected.endsWith(marker)) {
    return false;
  }
  if (marker === '*') {
    // Guard against mistaking **bold** for *...*
    if (selected.startsWith('**') && !selected.startsWith('***')) return false;
    if (selected.endsWith('**') && !selected.endsWith('***')) return false;
  }
  const inner = selected.slice(mLen, selected.length - mLen);
  return inner.length > 0;
}

/**
 * Toggles inline markdown formatting (**bold** or *italic*) around the current selection.
 * Removes the marker if already applied around or inside the selection instead of nesting.
 */
export function toggleInlineFormatting(
  text: string,
  start: number,
  end: number,
  marker: '**' | '*',
  defaultText: string
): TextEditResult {
  const safeStart = Math.max(0, Math.min(start, text.length));
  const safeEnd = Math.max(safeStart, Math.min(end, text.length));
  const selected = text.slice(safeStart, safeEnd);
  const mLen = marker.length;

  // Case 1: markers sit directly outside the selection -> strip them
  if (selected.length > 0 && hasExactOuterMarker(text, safeStart, safeEnd, marker)) {
    const value =
      text.slice(0, safeStart - mLen) + selected + text.slice(safeEnd + mLen);
    return {
      value,
      selectionStart: safeStart - mLen,
      selectionEnd: safeEnd - mLen,
    };
  }

  // Case 2: selection itself includes the opening & closing markers -> unwrap them
  if (hasExactInnerMarker(selected, marker)) {
    const inner = selected.slice(mLen, selected.length - mLen);
    const value = text.slice(0, safeStart) + inner + text.slice(safeEnd);
    return {
      value,
      selectionStart: safeStart,
      selectionEnd: safeStart + inner.length,
    };
  }

  // Case 3: apply marker cleanly
  return insertAtSelection(text, safeStart, safeEnd, marker, marker, defaultText);
}
