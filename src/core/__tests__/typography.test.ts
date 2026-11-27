import { describe, expect, it } from 'vitest';
import { formatTocTitle, isExcludedFromToc, normalizeDashes } from '../typography';

describe('normalizeDashes', () => {
  it('заменяет длинные тире и разряженные дефисы на короткое тире', () => {
    expect(normalizeDashes('Объект — система — модель')).toBe('Объект – система – модель');
    expect(normalizeDashes('Связь ― прямая ‒ чёткая')).toBe('Связь – прямая – чёткая');
    expect(normalizeDashes('A -- B --- C')).toBe('A – B – C');
  });

  it('сохраняет математические выражения, URL и data URI без изменений', () => {
    const mathInput = 'Значение $a - b -- c$ и $$x --- y$$ плюс — текст.';
    expect(normalizeDashes(mathInput)).toBe(
      'Значение $a - b -- c$ и $$x --- y$$ плюс – текст.'
    );
    const uri = 'https://example.com/a---b и ![pic](data:image/png;base64,AAA---BBB) — ок';
    expect(normalizeDashes(uri)).toBe(
      'https://example.com/a---b и ![pic](data:image/png;base64,AAA---BBB) – ок'
    );
  });

  it('не трогает маркеры маркированного списка и дефисы в словах', () => {
    expect(normalizeDashes('- первый-пункт\n- второй -- пояснение')).toBe(
      '- первый-пункт\n- второй – пояснение'
    );
  });
});

describe('isExcludedFromToc', () => {
  it('исключает РЕФЕРАТ, АННОТАЦИЯ и СОДЕРЖАНИЕ из оглавления', () => {
    expect(isExcludedFromToc('РЕФЕРАТ')).toBe(true);
    expect(isExcludedFromToc('Реферат.')).toBe(true);
    expect(isExcludedFromToc('АННОТАЦИЯ')).toBe(true);
    expect(isExcludedFromToc('Содержание')).toBe(true);
  });

  it('включает ВВЕДЕНИЕ, разделы и ЗАКЛЮЧЕНИЕ', () => {
    expect(isExcludedFromToc('ВВЕДЕНИЕ')).toBe(false);
    expect(isExcludedFromToc('ЗАКЛЮЧЕНИЕ')).toBe(false);
    expect(isExcludedFromToc('СПИСОК ИСПОЛЬЗОВАННЫХ ИСТОЧНИКОВ')).toBe(false);
    expect(isExcludedFromToc('1 Анализ предметной области')).toBe(false);
  });
});

describe('formatTocTitle', () => {
  it('переводит заголовки ВЕРХНЕГО РЕГИСТРА в Sentence case с сохранением аббревиатур', () => {
    expect(formatTocTitle('ВВЕДЕНИЕ', true)).toBe('Введение');
    expect(formatTocTitle('СПИСОК ИСПОЛЬЗОВАННЫХ ИСТОЧНИКОВ', true)).toBe(
      'Список использованных источников'
    );
    expect(formatTocTitle('АНАЛИЗ ТРЕБОВАНИЙ СТО СГАУ И EXPORT DOCX В FASTAPI', false)).toBe(
      'Анализ требований СТО СГАУ и export DOCX в FastAPI'
    );
  });

  it('оставляет смешанный регистр заголовков неизменным', () => {
    expect(formatTocTitle('1.1 Интеграция модели CNN-LSTM')).toBe('1.1 Интеграция модели CNN-LSTM');
  });
});
