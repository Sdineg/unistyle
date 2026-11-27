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

  it('оформляет источник с 4 авторами без заголовочного автора', () => {
    const source: BibSource = {
      id: 'a4',
      citeKey: 'a4',
      type: 'article',
      authors: 'Хазова Е. В., Шулаева П. А., Савзиханова Р. Р., Малкова М. И.',
      title: 'Интеграция технологий ИИ',
      journal: 'Российский кардиологический журнал',
      year: '2026',
      volume: '31',
      issue: '1',
      pages: '45-52',
      doi: '10.15829/1560-4071-2026-1',
    };
    expect(formatStoBibRecord(source)).toBe(
      'Интеграция технологий ИИ [Текст] / Е.В. Хазова, П.А. Шулаева, Р.Р. Савзиханова, М.И. Малкова. ' +
        '– DOI: 10.15829/1560-4071-2026-1 // Российский кардиологический журнал. – 2026. – Т. 31, № 1. – С. 45-52.'
    );
  });

  it('оформляет источник с 5+ авторами ([и др.]) и англоязычную статью ([et al.], Vol., No., P., DOI, URL)', () => {
    const ru5: BibSource = {
      id: 'r5',
      citeKey: 'r5',
      type: 'book',
      authors: 'Гайдель А. В., Зельтер П. М., Капишников А. В., Колсанов А. В., Храмов А. Г.',
      title: 'Анализ текстуры изображений',
      city: 'Самара',
      publisher: 'Самар. ун-т',
      year: '2024',
      pages: '180',
    };
    expect(formatStoBibRecord(ru5)).toBe(
      'Анализ текстуры изображений [Текст] / А.В. Гайдель, П.М. Зельтер, А.В. Капишников [и др.]. ' +
        '– Самара : Самар. ун-т, 2024. – 180 с.'
    );

    const enArticle: BibSource = {
      id: 'en5',
      citeKey: 'en5',
      type: 'article',
      authors: 'Al-Zaiti S. S., Martin-Gill C., Zegre-Hemsey J. K., Bouzid Z., Faramand Z.',
      title: 'Machine learning for ECG diagnosis',
      journal: 'Nature Medicine',
      year: '2023',
      volume: '29',
      issue: '7',
      pages: '1804-1813',
      doi: '10.1038/s41591-023-02396-3',
      url: 'https://www.nature.com/articles/s41591-023-02396-3',
    };
    expect(formatStoBibRecord(enArticle)).toBe(
      'Machine learning for ECG diagnosis / S.S. Al-Zaiti, C. Martin-Gill, J.K. Zegre-Hemsey [et al.]. ' +
        '– DOI: 10.1038/s41591-023-02396-3 // Nature Medicine. – 2023. – Vol. 29, No. 7. – P. 1804-1813. ' +
        '– URL: https://www.nature.com/articles/s41591-023-02396-3.'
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
