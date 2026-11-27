import { describe, expect, it } from 'vitest';

import { lintDocument } from '../gostLinter';
import { parseMarkdownToDocument } from '../parser';

function lint(markdown: string) {
  return lintDocument(markdown, parseMarkdownToDocument(markdown));
}

describe('lintDocument — заголовки', () => {
  it('точка в конце заголовка — ошибка', () => {
    const issues = lint('# Введение.\n');
    expect(issues.some((i) => i.severity === 'error' && i.ruleCode === 'STO-4.1.5')).toBe(
      true
    );
  });

  it('строчный структурный заголовок — предупреждение', () => {
    const issues = lint('# Введение\n');
    expect(issues.some((i) => i.severity === 'warning' && i.ruleCode === 'STO-4.1.2')).toBe(
      true
    );
  });

  it('корректный структурный заголовок не даёт замечаний', () => {
    const issues = lint('# ВВЕДЕНИЕ\n');
    expect(issues).toHaveLength(0);
  });
});

describe('lintDocument — списки', () => {
  it('запрещённая буква перечисления — ошибка', () => {
    const issues = lint('Перечень:\nо) пункт;\n');
    expect(issues.some((i) => i.severity === 'error' && i.ruleCode === 'STO-4.1.10')).toBe(
      true
    );
  });

  it('отсутствие двоеточия перед перечислением — предупреждение', () => {
    const issues = lint('Вводный текст\n- пункт;\n- второй.\n');
    const colonIssue = issues.find((i) => i.title.toLowerCase().includes('двоеточие'));
    expect(colonIssue?.severity).toBe('warning');
    expect(colonIssue?.line).toBe(1);
  });

  it('промежуточный элемент без ; — предупреждение', () => {
    const issues = lint('Перечень:\n- пункт\n- второй.\n');
    expect(issues.some((i) => i.severity === 'warning' && i.ruleCode === 'STO-4.1.10')).toBe(
      true
    );
  });
});

describe('lintDocument — таблицы', () => {
  it('пустая ячейка — info', () => {
    const markdown = ':::table [title="Т"]\nA, B\n1, \n:::\n';
    const issues = lint(markdown);
    expect(issues.some((i) => i.severity === 'info' && i.ruleCode === 'STO-6.2.7')).toBe(
      true
    );
  });

  it('точка в названии таблицы — ошибка', () => {
    const markdown = ':::table [title="Название."]\nA, B\n1, 2\n:::\n';
    const issues = lint(markdown);
    expect(issues.some((i) => i.severity === 'error' && i.ruleCode === 'STO-6.2.4')).toBe(
      true
    );
  });

  it('таблица без title= — предупреждение', () => {
    const markdown = ':::table\nA, B\n1, 2\n:::\n';
    const issues = lint(markdown);
    expect(issues.some((i) => i.severity === 'warning' && i.ruleCode === 'STO-6.2.4')).toBe(
      true
    );
    expect(issues.some((i) => i.title.toLowerCase().includes('без названия'))).toBe(true);
  });

  it('таблица с ; и пустой ячейкой — info', () => {
    const markdown = ':::table [title="Т"]\nA; B\n1; \n:::\n';
    const issues = lint(markdown);
    expect(issues.some((i) => i.severity === 'info' && i.ruleCode === 'STO-6.2.7')).toBe(
      true
    );
  });

  it('не считает пустой ячейку в первой строке multiline quoted поля', () => {
    const markdown = [
      ':::table [title="Т"]',
      'A, B',
      ', "первая',
      'вторая"',
      ':::',
    ].join('\n');
    const issues = lint(markdown);
    expect(issues.some((i) => i.ruleCode === 'STO-6.2.7')).toBe(false);
  });

  it(':::bib внутри незакрытой таблицы не парсится как CSV-строка', () => {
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
    const issues = lint(markdown);
    expect(issues.some((i) => i.title.includes('Пустые ячейки'))).toBe(false);
  });

  it('5" в ячейке не включает multiline и следующая пустая ячейка находится', () => {
    const markdown = [
      ':::table [title="Т"]',
      'Параметр, Значение',
      'Труба, 5"',
      'Пусто, ',
      ':::',
    ].join('\n');
    const issues = lint(markdown);
    expect(issues.some((i) => i.ruleCode === 'STO-6.2.7')).toBe(true);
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
    const issues = lint(markdown);

    expect(
      issues.some((i) => i.line === 4 && i.ruleCode === 'STO-4.1.5')
    ).toBe(true);
  });

  it('#-строка в валидной таблице не считается заголовком', () => {
    const markdown = [
      ':::table [title="Т"]',
      'A, B',
      '# Плохой.',
      ':::',
    ].join('\n');
    const issues = lint(markdown);

    expect(issues.some((i) => i.ruleCode === 'STO-4.1.5')).toBe(false);
    expect(issues.some((i) => i.ruleCode === 'STO-6.2.7')).toBe(false);
  });
});

describe('lintDocument — рисунки', () => {
  it('рисунок без подписи — ошибка', () => {
    const issues = lint('![](data:image/png;base64,AAA)\n');
    expect(issues.some((i) => i.severity === 'error' && i.ruleCode === 'STO-6.1.8')).toBe(
      true
    );
  });

  it('предупреждает о таблице без ссылки в тексте (STO-6.2.1) и снимает после добавления ссылки', () => {
    const unreferenced = [
      '# РАЗДЕЛ',
      '',
      'Текст без упоминания.',
      '',
      ':::table [title="Показатели"]',
      'А, Б',
      '1, 2',
      ':::',
    ].join('\n');
    const warnIssues = lint(unreferenced);
    expect(warnIssues.some((i) => i.severity === 'warning' && i.ruleCode === 'STO-6.2.1')).toBe(
      true
    );

    const referenced = [
      '# РАЗДЕЛ',
      '',
      'Данные приведены в таблице 1.',
      '',
      ':::table [title="Показатели"]',
      'А, Б',
      '1, 2',
      ':::',
    ].join('\n');
    expect(lint(referenced).some((i) => i.ruleCode === 'STO-6.2.1')).toBe(false);

    const rangeReferenced = [
      '# РАЗДЕЛ',
      '',
      'Результаты представлены в таблицах 1–2.',
      '',
      ':::table [title="Первая"]',
      'А, Б',
      '1, 2',
      ':::',
      '',
      ':::table [title="Вторая"]',
      'В, Г',
      '3, 4',
      ':::',
    ].join('\n');
    expect(lint(rangeReferenced).some((i) => i.ruleCode === 'STO-6.2.1')).toBe(false);
  });

  it('предупреждает о рисунке без ссылки в тексте (STO-6.1.1) и снимает после добавления ссылки', () => {
    const unreferenced = ['# РАЗДЕЛ', '', 'Текст без рисунка.', '', '![Схема](asset://1)'].join(
      '\n'
    );
    expect(
      lint(unreferenced).some((i) => i.severity === 'warning' && i.ruleCode === 'STO-6.1.1')
    ).toBe(true);

    const referenced = [
      '# РАЗДЕЛ',
      '',
      'Архитектура показана на рисунке 1.',
      '',
      '![Схема](asset://1)',
    ].join('\n');
    expect(lint(referenced).some((i) => i.ruleCode === 'STO-6.1.1')).toBe(false);
  });
});
