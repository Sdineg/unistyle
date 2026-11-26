import { describe, expect, it } from 'vitest';

import { formatStoBibRecord, parseBibBlock } from '../bibEngine';
import type { BibSource } from '../../types/document';

function book(overrides: Partial<BibSource> = {}): BibSource {
  return {
    id: 'book1',
    citeKey: 'book1',
    type: 'book',
    authors: 'Иванов И. И.',
    title: 'Программирование',
    city: 'М.',
    publisher: 'Наука',
    year: '2020',
    pages: '320',
    ...overrides,
  };
}

describe('formatStoBibRecord', () => {
  it('оформляет книгу по ГОСТ 7.1-2003', () => {
    expect(formatStoBibRecord(book())).toBe(
      'Иванов, И. И. Программирование [Текст] / И.И. Иванов. – М. : Наука, 2020. – 320 с.'
    );
  });

  it('оформляет книгу без авторов', () => {
    const source = book({ authors: '', title: 'Сборник задач', publisher: 'Самар. ун-т', city: 'Самара' });
    expect(formatStoBibRecord(source)).toBe(
      'Сборник задач [Текст]. – Самара : Самар. ун-т, 2020. – 320 с.'
    );
  });

  it('оформляет статью', () => {
    const source: BibSource = {
      id: 'a1',
      citeKey: 'a1',
      type: 'article',
      authors: 'Петров П. П.',
      title: 'Методы анализа',
      journal: 'Вестник науки',
      year: '2021',
      volume: '5',
      issue: '2',
      pages: '10-20',
    };
    expect(formatStoBibRecord(source)).toBe(
      'Петров, П. П. Методы анализа [Текст] / П.П. Петров // Вестник науки. ' +
        '– 2021. – Т. 5, № 2. – С. 10-20.'
    );
  });

  it('оформляет электронный ресурс', () => {
    const source: BibSource = {
      id: 'w1',
      citeKey: 'w1',
      type: 'web',
      authors: 'Сидоров С. С.',
      title: 'Онлайн-курс',
      url: 'https://example.com',
      accessDate: '01.02.2025',
    };
    expect(formatStoBibRecord(source)).toBe(
      'Сидоров, С. С. Онлайн-курс [Электронный ресурс] / С.С. Сидоров ' +
        '– URL: https://example.com (дата обращения: 01.02.2025).'
    );
  });

  it('оформляет ГОСТ', () => {
    const source: BibSource = {
      id: 'g1',
      citeKey: 'g1',
      type: 'gost',
      gostNumber: 'ГОСТ 7.1-2003',
      title: 'Библиографическая запись',
      city: 'М.',
      publisher: 'Изд-во стандартов',
      year: '2004',
      pages: '166',
    };
    expect(formatStoBibRecord(source)).toBe(
      'ГОСТ 7.1-2003. Библиографическая запись [Текст]. ' +
        '– М. : Изд-во стандартов, 2004. – 166 с.'
    );
  });

  it('возвращает formattedText без изменений', () => {
    expect(
      formatStoBibRecord(book({ formattedText: 'Готовая запись.' }))
    ).toBe('Готовая запись.');
  });
});

describe('parseBibBlock', () => {
  it('разбирает структурированный блок :::bib', () => {
    const content = [
      '- key: stosgau2018',
      '  type: gost',
      '  gostNumber: СТО СГАУ 02068410-004-2018',
      '  title: Общие требования',
      '  year: 2019',
      '',
      '- key: milchin2003',
      '  type: book',
      '  authors: Мильчин А. Э., Чельцова Л. К.',
      '  title: Справочник издателя',
      '  city: М.',
      '  year: 2003',
    ].join('\n');

    const sources = parseBibBlock(content);
    expect(sources).toHaveLength(2);
    expect(sources[0].citeKey).toBe('stosgau2018');
    expect(sources[0].gostNumber).toBe('СТО СГАУ 02068410-004-2018');
    expect(sources[1].authors).toBe('Мильчин А. Э., Чельцова Л. К.');
    expect(sources[1].type).toBe('book');
  });
});
