import { describe, expect, it } from 'vitest';

import { insertAtSelection, toggleInlineFormatting } from '../editorFormatting';

describe('insertAtSelection', () => {
  it('оборачивает выделенный текст и возвращает точные границы выделения', () => {
    const res = insertAtSelection('Привет мир', 7, 10, '**', '**');
    expect(res.value).toBe('Привет **мир**');
    expect(res.value.slice(res.selectionStart, res.selectionEnd)).toBe('мир');
  });

  it('вставляет defaultText при схлопнутом курсоре', () => {
    const res = insertAtSelection('Текст ', 6, 6, '*', '*', 'курсив');
    expect(res.value).toBe('Текст *курсив*');
    expect(res.selectionStart).toBe(7);
    expect(res.selectionEnd).toBe(13);
  });
});

describe('toggleInlineFormatting', () => {
  it('включает и снимает жирный без вложенных ****', () => {
    const applied = toggleInlineFormatting('Привет мир', 7, 10, '**', 'жирный текст');
    expect(applied.value).toBe('Привет **мир**');
    expect(applied.value.slice(applied.selectionStart, applied.selectionEnd)).toBe('мир');

    const removed = toggleInlineFormatting(
      applied.value,
      applied.selectionStart,
      applied.selectionEnd,
      '**',
      'жирный текст'
    );
    expect(removed.value).toBe('Привет мир');
    expect(removed.value.slice(removed.selectionStart, removed.selectionEnd)).toBe('мир');
  });

  it('снимает маркер, если пользователь выделил строку вместе с **', () => {
    const res = toggleInlineFormatting('**мир**', 0, 7, '**', 'жирный текст');
    expect(res.value).toBe('мир');
    expect(res.selectionStart).toBe(0);
    expect(res.selectionEnd).toBe(3);
  });

  it('корректно различает *курсив* и **жирный**, включая ***жирный курсив***', () => {
    const italicInsideBold = toggleInlineFormatting('**мир**', 2, 5, '*', 'курсив');
    expect(italicInsideBold.value).toBe('***мир***');
    expect(
      italicInsideBold.value.slice(italicInsideBold.selectionStart, italicInsideBold.selectionEnd)
    ).toBe('мир');

    const italicRemoved = toggleInlineFormatting(
      italicInsideBold.value,
      italicInsideBold.selectionStart,
      italicInsideBold.selectionEnd,
      '*',
      'курсив'
    );
    expect(italicRemoved.value).toBe('**мир**');
  });

  it('при схлопнутом курсоре вставляет шаблон', () => {
    const res = toggleInlineFormatting('Слово ', 6, 6, '**', 'жирный текст');
    expect(res.value).toBe('Слово **жирный текст**');
    expect(res.value.slice(res.selectionStart, res.selectionEnd)).toBe('жирный текст');
  });
});
