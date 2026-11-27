import { describe, expect, it } from 'vitest';

import {
  advanceQuoteState,
  formatCsvRow,
  parseCsvRow,
  parseCsvTable,
  parseTableAttributes,
} from '../csvTableParser';

describe('parseCsvRow', () => {
  it('понимает запятую внутри кавычек и пробелы после разделителя', () => {
    expect(parseCsvRow('"A, B", "1,25", ""')).toEqual(['A, B', '1,25', '']);
  });

  it('раскрывает удвоенные кавычки', () => {
    expect(parseCsvRow('"Он сказал ""да""", 2')).toEqual(['Он сказал "да"', '2']);
  });

  it('сохраняет пустые ячейки', () => {
    expect(parseCsvRow('A, , C')).toEqual(['A', '', 'C']);
  });
});

describe('advanceQuoteState', () => {
  it('не включает multiline на кавычке внутри незакавыченного поля', () => {
    expect(advanceQuoteState('Диаметр, 5"', false, ',')).toBe(false);
    expect(advanceQuoteState('Диаметр; 5"', false, ';')).toBe(false);
  });

  it('открывает и закрывает реальное quoted-поле', () => {
    expect(advanceQuoteState('A, "первая', false, ',')).toBe(true);
    expect(advanceQuoteState('вторая"', true, ',')).toBe(false);
  });

  it('корректно обрабатывает экранированные кавычки ""', () => {
    expect(advanceQuoteState('A, "он сказал ""да""', false, ',')).toBe(true);
    expect(advanceQuoteState('A, "он сказал ""да"""', false, ',')).toBe(false);
  });
});

describe('formatCsvRow', () => {
  it('экранирует запятые и кавычки', () => {
    expect(formatCsvRow(['A, B', 'Он сказал "да"', '3'])).toBe(
      '"A, B", "Он сказал ""да""", 3'
    );
  });
});

describe('parseTableAttributes', () => {
  it('извлекает title, size, widths и align', () => {
    const attrs = parseTableAttributes(
      'title="Результаты", widths="25%,35%,40%", size="10", align="left,center,right"'
    );
    expect(attrs.title).toBe('Результаты');
    expect(attrs.fontSizePt).toBe(10);
    expect(attrs.columnsConfig.map((c) => c.widthPercent)).toEqual([25, 35, 40]);
    expect(attrs.columnsConfig.map((c) => c.align)).toEqual(['left', 'center', 'right']);
  });

  it('ограничивает размер шрифта диапазоном 8–14 pt', () => {
    expect(parseTableAttributes('size="20"').fontSizePt).toBe(14);
    expect(parseTableAttributes('size="4"').fontSizePt).toBe(8);
  });
});

describe('parseCsvTable', () => {
  it('разбирает таблицу с quoted comma', () => {
    const markdown = [':::table [title="Т"]', 'A, B, C', '1, "x, y", 3', ':::'].join('\n');
    const table = parseCsvTable(markdown, 1);
    expect(table.title).toBe('Т');
    expect(table.headers).toEqual(['A', 'B', 'C']);
    expect(table.rows[0]).toEqual(['1', 'x, y', '3']);
  });

  it('понимает точку с запятой как разделитель', () => {
    const markdown = [':::table [title="Т"]', 'A; B; C', '1; 2; 3', ':::'].join('\n');
    const table = parseCsvTable(markdown, 1);
    expect(table.headers).toEqual(['A', 'B', 'C']);
    expect(table.rows[0]).toEqual(['1', '2', '3']);
  });

  it('поддерживает перенос строки внутри кавычек', () => {
    const markdown = [
      ':::table [title="Т"]',
      'A, B',
      '1, "первая строка',
      'вторая строка"',
      ':::',
    ].join('\n');
    const table = parseCsvTable(markdown, 1);
    const cell = table.rows[0]?.[1] ?? '';
    expect(cell).toContain('первая строка');
    expect(cell).toContain('вторая строка');
  });

  it('сохраняет пустые ячейки для последующей валидации', () => {
    const markdown = [':::table [title="Т"]', 'A, B', '1, ', ':::'].join('\n');
    const table = parseCsvTable(markdown, 1);
    expect(table.rows[0]).toEqual(['1', '']);
  });

  it('генерирует заголовок по умолчанию, если title не задан', () => {
    const markdown = [':::table', 'A, B', '1, 2', ':::'].join('\n');
    const table = parseCsvTable(markdown, 3);
    expect(table.title.length).toBeGreaterThan(0);
    expect(table.tableNumber).toBe(3);
    expect(table.titleExplicit).toBe(false);
  });

  it('считает comment-title первой строки явным названием', () => {
    const markdown = [':::table', '# Название', 'A, B', '1, 2', ':::'].join('\n');
    const table = parseCsvTable(markdown, 1);
    expect(table.title).toBe('Название');
    expect(table.titleExplicit).toBe(true);
    expect(table.headers).toEqual(['A', 'B']);
  });

  it('автоопределяет табуляцию (TSV из Excel) при запятых внутри ячеек', () => {
    const markdown = [
      ':::table [title="TSV-данные"]',
      'Показатель\tЗначение\tАвтор',
      'Коэффициент\t1,25\tИванов, И. И.',
      ':::',
    ].join('\n');
    const table = parseCsvTable(markdown, 1);
    expect(table.headers).toEqual(['Показатель', 'Значение', 'Автор']);
    expect(table.rows).toEqual([['Коэффициент', '1,25', 'Иванов, И. И.']]);
  });

  it('поддерживает явный атрибут delimiter="tab" и многострочные ячейки TSV', () => {
    const markdown = [
      ':::table [title="TSV", delimiter="tab"]',
      'Колонка 1\tКолонка 2',
      'А\t"Строка 1',
      'Строка 2"',
      ':::',
    ].join('\n');
    const table = parseCsvTable(markdown, 1);
    expect(table.headers).toEqual(['Колонка 1', 'Колонка 2']);
    expect(table.rows[0]?.[0]).toBe('А');
    expect(table.rows[0]?.[1]).toContain('Строка 1');
    expect(table.rows[0]?.[1]).toContain('Строка 2');
  });
});
