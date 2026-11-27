import { describe, expect, it } from 'vitest';

import { autoFixDocumentMarkdown } from '../gostFormatter';

function fix(markdown: string): string {
  return autoFixDocumentMarkdown(markdown).newMarkdown;
}

describe('autoFixDocumentMarkdown — заголовки', () => {
  it('убирает точку в конце заголовка', () => {
    expect(fix('# Введение.').trim()).toBe('# ВВЕДЕНИЕ');
  });

  it('приводит структурный заголовок к верхнему регистру', () => {
    expect(fix('# Введение').trim()).toBe('# ВВЕДЕНИЕ');
  });
});

describe('autoFixDocumentMarkdown — списки', () => {
  it('ставит точку с запятой промежуточному и точку последнему элементу', () => {
    const result = fix('Перечень:\n- Пункт\n- Раздел\n');
    expect(result).toContain('- Пункт;');
    expect(result).toContain('- Раздел.');
  });

  it('сохраняет аббревиатуры DOCX и СТО', () => {
    const result = fix('Перечень:\n- DOCX это формат;\n- СТО это стандарт.\n');
    expect(result).toContain('- DOCX это формат;');
    expect(result).toContain('- СТО это стандарт.');
  });

  it('не приводит к строчной букве имя собственное перед тире и заменяет длинное тире на среднее', () => {
    const result = fix('Перечень:\n- Москва — столица;\n- Самара — город.\n');
    expect(result).toContain('Москва – столица;');
    expect(result).toContain('Самара – город.');
  });

  it('не заменяет запрещённые буквы перечисления автоматически', () => {
    const result = fix('Перечень:\nо) пункт;\nз) второй.\n');
    expect(result).toContain('о) пункт;');
    expect(result).toContain('з) второй.');
  });

  it('добавляет двоеточие перед перечислением', () => {
    const result = fix('Вводный текст.\n- пункт;\n- второй.\n');
    expect(result).toContain('Вводный текст:');
  });
});

describe('autoFixDocumentMarkdown — таблицы и рисунки', () => {
  it('убирает точку из названия таблицы и заполняет пустые ячейки', () => {
    const markdown = [':::table [title="Название."]', 'A, B', '1, ', ':::'].join('\n');
    const result = fix(markdown);
    expect(result).toContain('title="Название"');
    expect(result).toContain('1, -');
  });

  it('убирает точку из подписи рисунка', () => {
    const result = fix('![Схема.](data:image/png;base64,AAA)');
    expect(result).toContain('![Схема](data:image/png;base64,AAA)');
  });

  it('не форматирует первую строку multiline quoted поля', () => {
    const markdown = [
      ':::table [title="Т"]',
      'A, B',
      ', "первая',
      'вторая"',
      ':::',
    ].join('\n');
    const result = fix(markdown);
    const lines = result.split('\n');
    expect(lines[2]).toBe(', "первая');
    expect(result).toContain('вторая"');
  });

  it('не включает multiline из-за кавычки в значении вроде 5"', () => {
    const markdown = [
      ':::table [title="Т"]',
      'Параметр, Значение',
      'Труба, 5"',
      'Пусто, ',
      ':::',
    ].join('\n');
    const result = fix(markdown);

    expect(result).toContain('Труба, 5"');
    expect(result).toContain('Пусто, -');
  });

  it('не съедает :::bib внутри незакрытой таблицы', () => {
    const markdown = [
      ':::table [title="Т"]',
      'A, B',
      '1, 2',
      ':::bib',
      '- id: a',
      '  type: book',
      '  title: Книга',
      ':::',
    ].join('\n');
    const result = fix(markdown);
    expect(result).toContain(':::bib');
    expect(result).toContain('- id: a');
  });

  it('не теряет заголовок после незакрытой таблицы', () => {
    const markdown = [
      ':::table [title="Т"]',
      'A, B',
      '1, 2',
      '# Введение.',
      ':::bib',
      '- id: a',
      '  type: book',
      '  title: Книга',
      ':::',
    ].join('\n');
    const result = fix(markdown);

    expect(result).toContain('# ВВЕДЕНИЕ');
    expect(result).toContain(':::bib');
  });

  it('#-строка в валидной таблице остаётся содержимым', () => {
    const markdown = [
      ':::table [title="Т"]',
      'A, B',
      '# Плохой.',
      ':::',
    ].join('\n');
    const result = fix(markdown);

    expect(result).toContain('# Плохой.');
  });
});
