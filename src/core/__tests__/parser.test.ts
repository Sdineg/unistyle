import { describe, expect, it } from 'vitest';

import { DEFAULT_MARKDOWN } from '../../data/defaultDocument';
import { paginateBlocks, parseMarkdownToDocument } from '../parser';

describe('parseMarkdownToDocument — демонстрационный документ', () => {
  const result = parseMarkdownToDocument(DEFAULT_MARKDOWN);

  it('считает структурные элементы', () => {
    expect(result.tablesCount).toBe(1);
    expect(result.figuresCount).toBe(1);
    expect(result.formulasCount).toBe(1);
    expect(result.appendicesCount).toBe(1);
    expect(result.sourcesCount).toBe(8);
  });

  it('нумерует источники в порядке первого упоминания', () => {
    expect(result.citationMap.get('stosgau2018')).toBe(1);
    expect(result.bibliographySources.map((s) => s.citeKey)).toEqual([
      'stosgau2018',
      'gost70100',
      'milchin2003',
      'krylova2010',
      'khazova2026',
      'gaidel2018',
      'wang2024',
      'alzaiti2023',
    ]);
  });

  it('распознаёт структурные заголовки и их уровни', () => {
    const structural = result.headings.filter((h) => h.isStructural).map((h) => h.text);
    expect(structural).toContain('РЕФЕРАТ');
    expect(structural).toContain('ВВЕДЕНИЕ');
    expect(structural).toContain('ЗАКЛЮЧЕНИЕ');
    expect(result.headings.some((h) => h.level === 2)).toBe(true);
    const referat = result.headings.find((h) => h.text === 'РЕФЕРАТ');
    expect(referat?.number).toBeUndefined();
  });

  it('встраивает демонстрационный рисунок как PNG base64', () => {
    const figures = result.blocks.filter((b) => b.type === 'figure');
    expect(figures).toHaveLength(1);
    if (figures[0]?.type === 'figure') {
      expect(figures[0].src.startsWith('data:image/png;base64,')).toBe(true);
    }
  });

  it('оставляет ровно один блок библиографии', () => {
    expect(result.blocks.filter((b) => b.type === 'bibliography')).toHaveLength(1);
  });
});

describe('parseMarkdownToDocument — дедупликация библиографии', () => {
  it('объединяет несколько :::bib в один блок и сохраняет порядок цитирования', () => {
    const markdown = [
      '# ВВЕДЕНИЕ',
      '',
      'Текст [@b] и [@a].',
      '',
      ':::bib',
      '- key: a',
      '  type: book',
      '  title: A',
      ':::',
      '',
      ':::bib',
      '- key: b',
      '  type: book',
      '  title: B',
      ':::',
    ].join('\n');

    const result = parseMarkdownToDocument(markdown);
    const bibliography = result.blocks.filter((b) => b.type === 'bibliography');

    expect(bibliography).toHaveLength(1);
    expect(result.bibliographySources.map((s) => s.citeKey)).toEqual(['b', 'a']);
    expect(result.citationMap.get('b')).toBe(1);
    expect(result.citationMap.get('a')).toBe(2);
  });
});

describe('parseMarkdownToDocument — CSV и закрытие блоков', () => {
  it('поддерживает запятую внутри кавычек', () => {
    const markdown = [
      ':::table [title="Т"]',
      'A, B, C',
      '1, "x, y", 3',
      ':::',
    ].join('\n');
    const table = parseMarkdownToDocument(markdown).blocks[0];
    expect(table.type).toBe('table');
    if (table.type === 'table') {
      expect(table.headers).toEqual(['A', 'B', 'C']);
      expect(table.rows[0]).toEqual(['1', 'x, y', '3']);
    }
  });

  it('незакрытый :::table не съедает следующий заголовок и :::bib', () => {
    const markdown = [
      ':::table',
      'A, B',
      '1, 2',
      '',
      '# Следующий раздел',
      '',
      'Текст.',
      '',
      ':::bib',
      '- key: x',
      '  type: book',
      '  title: T',
      ':::',
    ].join('\n');

    const result = parseMarkdownToDocument(markdown);
    const headings = result.blocks.filter((b) => b.type === 'heading');
    expect(headings).toHaveLength(1);
    if (headings[0]?.type === 'heading') {
      expect(headings[0].text).toBe('Следующий раздел');
    }
    expect(result.tablesCount).toBe(1);
    expect(result.sourcesCount).toBe(1);
    expect(result.citationMap.get('x')).toBe(1);
    expect(result.blocks.filter((b) => b.type === 'bibliography')).toHaveLength(1);
  });

  it('незакрытый :::table останавливается перед обычным заголовком', () => {
    const markdown = [
      ':::table [title="Т"]',
      'A, B',
      '1, 2',
      '# 1 Раздел',
      '',
      'Текст раздела.',
    ].join('\n');
    const result = parseMarkdownToDocument(markdown);

    expect(result.blocks.map((b) => b.type)).toEqual(['table', 'heading', 'paragraph']);
    const table = result.blocks[0];
    if (table.type === 'table') {
      expect(table.rows).toEqual([['1', '2']]);
    }
    expect(result.headings[0].text).toBe('Раздел');
  });

  it(':::appendix разрешает # внутри блока при наличии закрытия', () => {
    const markdown = [
      ':::appendix [type="обязательное", title="Тест"]',
      '# Подзаголовок',
      'Текст приложения.',
      ':::',
    ].join('\n');
    const result = parseMarkdownToDocument(markdown);
    const appendix = result.blocks[0];

    expect(appendix.type).toBe('appendix');
    if (appendix.type === 'appendix') {
      expect(appendix.content).toContain('# Подзаголовок');
      expect(appendix.content).toContain('Текст приложения.');
    }
  });

  it('валидная :::table с точным ::: не ломается', () => {
    const markdown = [
      ':::table [title="Т"]',
      'A, B',
      '1, 2',
      ':::',
      '',
      'После таблицы.',
    ].join('\n');
    const result = parseMarkdownToDocument(markdown);

    expect(result.blocks.map((b) => b.type)).toEqual(['table', 'paragraph']);
    const table = result.blocks[0];
    if (table.type === 'table') {
      expect(table.rows).toEqual([['1', '2']]);
    }
  });

  it('сохраняет #-ячейку в валидной таблице как содержимое', () => {
    const markdown = [
      ':::table',
      '#, Name',
      '1, A',
      ':::',
    ].join('\n');
    const result = parseMarkdownToDocument(markdown);
    const table = result.blocks[0];

    expect(table.type).toBe('table');
    if (table.type === 'table') {
      expect(table.headers).toEqual(['#', 'Name']);
      expect(table.rows).toEqual([['1', 'A']]);
    }
  });

  it('распознаёт comment-title первой строкой таблицы', () => {
    const markdown = [
      ':::table',
      '# Название таблицы',
      'A, B',
      '1, 2',
      ':::',
    ].join('\n');
    const result = parseMarkdownToDocument(markdown);
    const table = result.blocks[0];

    expect(table.type).toBe('table');
    if (table.type === 'table') {
      expect(table.title).toBe('Название таблицы');
      expect(table.titleExplicit).toBe(true);
      expect(table.headers).toEqual(['A', 'B']);
      expect(table.rows).toEqual([['1', '2']]);
    }
  });
});

describe('paginateBlocks', () => {
  it('страницы не пустые и покрывают все блоки', () => {
    const parsed = parseMarkdownToDocument(DEFAULT_MARKDOWN);
    const { pages } = paginateBlocks(parsed.blocks, false);
    expect(pages.length).toBeGreaterThan(0);
    for (const page of pages) {
      expect(Array.isArray(page)).toBe(true);
      expect(page.length).toBeGreaterThan(0);
    }
    const blockCount = pages.reduce((sum, page) => sum + page.length, 0);
    expect(blockCount).toBe(parsed.blocks.length);
  });

  it('headingPages содержит идентификаторы заголовков', () => {
    const parsed = parseMarkdownToDocument(DEFAULT_MARKDOWN);
    const { headingPages } = paginateBlocks(parsed.blocks, false);
    expect(headingPages.size).toBeGreaterThan(0);
    const headingIds = parsed.headings.map((h) => h.id);
    for (const id of headingPages.keys()) {
      expect(headingIds).toContain(id);
      expect(headingPages.get(id)).toBeGreaterThan(0);
    }
  });

  it('длинный документ разбивается более чем на одну страницу', () => {
    const paragraphs = Array.from(
      { length: 120 },
      (_, i) =>
        `Абзац ${i + 1}. ` +
        'Достаточно длинный текст для проверки разбиения документа на страницы А4. '.repeat(3)
    );
    const markdown = `# РАЗДЕЛ\n\n${paragraphs.join('\n\n')}`;
    const parsed = parseMarkdownToDocument(markdown);
    const { pages } = paginateBlocks(parsed.blocks, false);
    expect(pages.length).toBeGreaterThan(1);
  });

  it('не отрывает заголовок от первого длинного абзаца и переносит хвост', () => {
    const longParagraph =
      'Достаточно длинный текст для проверки пагинации. '.repeat(60).trim();
    const parsed = parseMarkdownToDocument(`# РАЗДЕЛ\n\n${longParagraph}`);
    const { pages } = paginateBlocks(parsed.blocks, false);

    expect(pages.length).toBeGreaterThanOrEqual(2);
    expect(pages[0].map((b) => b.type)).toEqual(['heading', 'paragraph']);
    expect(pages[1][0]?.type).toBe('paragraph');
    if (pages[1][0]?.type === 'paragraph') {
      expect(pages[1][0].isContinuation).toBe(true);
    }
  });

  it('пересчитывает сквозную нумерацию при вставке # / ## без цифр', () => {
    const markdown = [
      '# Вводный раздел',
      '## Подраздел альфа',
      '# Следующий раздел',
      '## Подраздел бета',
    ].join('\n');
    const parsed = parseMarkdownToDocument(markdown);
    expect(parsed.headings.map((h) => `${h.number} ${h.text}`)).toEqual([
      '1 Вводный раздел',
      '1.1 Подраздел альфа',
      '2 Следующий раздел',
      '2.1 Подраздел бета',
    ]);
  });

  it('помечает пояснение "где ..." после формулы без абзацного отступа и чистит знаки', () => {
    const markdown = ['$$y = k x + b$$', '', 'Где: $k$ - наклон прямой; $b$ — сдвиг.'].join('\n');
    const parsed = parseMarkdownToDocument(markdown);
    const para = parsed.blocks.find((b) => b.type === 'paragraph');
    expect(para?.type).toBe('paragraph');
    if (para?.type === 'paragraph') {
      expect(para.isFormulaExplanation).toBe(true);
      expect(para.text).toBe('где $k$ \u2013 наклон прямой; $b$ \u2013 сдвиг.');
    }
  });

  it('не разрывает $...$ и **...** при переносе длинного абзаца между страницами', () => {
    const partA = 'Слова для заполнения первой страницы документа без потери смысла. '.repeat(35);
    const tailAnchor = 'важный фрагмент **неразрывное выделение** и формула $a + b = c$ в конце ';
    const partB = 'Продолжение абзаца после разрыва страницы А4 для проверки целостности. '.repeat(20);
    const parsed = parseMarkdownToDocument(`# РАЗДЕЛ\n\n${partA}${tailAnchor}${partB}`);
    const { pages } = paginateBlocks(parsed.blocks, false);

    expect(pages.length).toBeGreaterThanOrEqual(2);
    const joined = pages
      .flat()
      .filter((b) => b.type === 'paragraph')
      .map((b) => (b.type === 'paragraph' ? b.text : ''))
      .join(' ');
    expect(joined).toContain('**неразрывное выделение**');
    expect(joined).toContain('$a + b = c$');
  });

  it('разбивает длинную таблицу (30 строк) с "Продолжение таблицы"', () => {
    const rows = Array.from({ length: 30 }, (_, idx) => `${idx + 1}, Значение ${idx + 1}`).join(
      '\n'
    );
    const markdown = [':::table [title="Длинная таблица"]', '№, Данные', rows, ':::'].join('\n');
    const parsed = parseMarkdownToDocument(markdown);
    const { pages } = paginateBlocks(parsed.blocks, false);

    expect(pages.length).toBeGreaterThan(1);
    const tableBlocks = pages.flat().filter((b) => b.type === 'table');
    expect(tableBlocks.length).toBeGreaterThan(1);
    if (tableBlocks[1]?.type === 'table') {
      expect(tableBlocks[1].isContinuation).toBe(true);
    }
  });
});
