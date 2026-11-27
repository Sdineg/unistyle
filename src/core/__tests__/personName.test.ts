import { describe, expect, it } from 'vitest';

import { formatPersonName, formatShortUserDisplayName } from '../personName';

describe('formatPersonName', () => {
  it('форматирует ФИО в "И. О. Фамилия" и "Фамилия И. О."', () => {
    expect(formatPersonName('Иванов Иван Иванович', 'initials-first')).toBe('И. И. Иванов');
    expect(formatPersonName('Иванов Иван Иванович', 'surname-first')).toBe('Иванов И. И.');
  });

  it('поддерживает порядок "Имя Отчество Фамилия"', () => {
    expect(formatPersonName('Андрей Вячеславович Силантьев', 'initials-first')).toBe(
      'А. В. Силантьев'
    );
    expect(formatPersonName('Андрей Вячеславович Силантьев', 'surname-first')).toBe(
      'Силантьев А. В.'
    );
  });

  it('разбирает слитные инициалы вида И.И.Иванов и Петров П.П.', () => {
    expect(formatPersonName('И.И.Иванов', 'initials-first')).toBe('И. И. Иванов');
    expect(formatPersonName('Петров П.П.', 'initials-first')).toBe('П. П. Петров');
  });

  it('сохраняет двойную фамилию через дефис', () => {
    expect(formatPersonName('Петрова-Сидорова Анна Сергеевна', 'initials-first')).toBe(
      'А. С. Петрова-Сидорова'
    );
  });
});

describe('formatShortUserDisplayName', () => {
  it('извлекает короткое имя для кнопки профиля в шапке', () => {
    expect(formatShortUserDisplayName('Иванов Иван Иванович')).toBe('Иван');
    expect(formatShortUserDisplayName('Андрей Вячеславович Силантьев')).toBe('Андрей');
    expect(formatShortUserDisplayName('Силантьев А. В.')).toBe('А. В. Силантьев');
  });
});
