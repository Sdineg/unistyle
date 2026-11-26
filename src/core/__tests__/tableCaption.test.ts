import { describe, expect, it } from 'vitest';

import { formatTableCaption } from '../tableCaption';

describe('formatTableCaption', () => {
  it('без явного названия выводит только номер таблицы', () => {
    expect(
      formatTableCaption({
        tableNumber: 3,
        title: 'Таблица данных 3',
        titleExplicit: false,
      })
    ).toBe('Таблица 3');
  });

  it('с явным названием выводит номер и название', () => {
    expect(
      formatTableCaption({
        tableNumber: 3,
        title: 'Результаты испытаний',
        titleExplicit: true,
      })
    ).toBe('Таблица 3 – Результаты испытаний');
  });

  it('не выводит пустое название даже при titleExplicit', () => {
    expect(
      formatTableCaption({
        tableNumber: 1,
        title: '   ',
        titleExplicit: true,
      })
    ).toBe('Таблица 1');
  });
});
