import React, { useState } from 'react';
import { HelpCircle, ChevronUp, ChevronDown, BookOpen } from 'lucide-react';

interface ContextHintsProps {
  currentLineText: string;
  cursorLine: number;
  onOpenCheatsheet: () => void;
}

export const ContextHints: React.FC<ContextHintsProps> = ({
  currentLineText,
  cursorLine,
  onOpenCheatsheet,
}) => {
  const [isExpanded, setIsExpanded] = useState<boolean>(true);
  const trimmed = currentLineText.trim();

  let title = 'Основной текст (СТО СГАУ)';
  let tip =
    'Times New Roman 12–14 pt, интервал 1.5, отступ 1,25 см, поля 30/15/20/20 мм. Нумерация страниц внизу по центру без точки.';
  let ruleCode = 'СТО п. 3.2, 4.2';

  if (trimmed.startsWith('#')) {
    const level = trimmed.match(/^#+/)?.[0].length || 1;
    if (
      trimmed.includes('ВВЕДЕНИЕ') ||
      trimmed.includes('ЗАКЛЮЧЕНИЕ') ||
      trimmed.includes('СОДЕРЖАНИЕ') ||
      trimmed.includes('РЕФЕРАТ') ||
      trimmed.includes('СПИСОК')
    ) {
      title = 'Структурный элемент';
      tip =
        'Печатается ПРОПИСНЫМИ буквами по центру строки без номера и без точки в конце. Начинается с новой страницы.';
      ruleCode = 'СТО п. 4.1.2';
    } else if (level === 1) {
      title = 'Заголовок раздела (# 1 НАЗВАНИЕ)';
      tip =
        'Начинается с новой страницы, с абзацного отступа. Номер без точки и заголовок без точки в конце.';
      ruleCode = 'СТО п. 4.1.4';
    } else {
      title = `Подраздел / пункт (${'#'.repeat(level)})`;
      tip =
        'С абзацного отступа с прописной буквы, без точки в конце. Соблюдайте иерархию 1 → 1.1 → 1.1.1.';
      ruleCode = 'СТО п. 4.1.7';
    }
  } else if (/^[-*•—]\s+/.test(trimmed) || /^([а-яёa-z]|\d+)[\.\)]\s+/i.test(trimmed)) {
    title = 'Элемент перечисления';
    tip =
      'Перед перечнем ставится «:». Допустимы уровни: «а)» (без ё, з, й, о, ч, ь, ы, ъ), «1)» и «-». Пункты со строчной буквы, через «;», в конце «.».';
    ruleCode = 'СТО п. 4.1.10';
  } else if (trimmed.startsWith(':::table')) {
    title = 'Таблица (CSV)';
    tip =
      'Подпись «Таблица N – Название» помещается над таблицей слева без абзацного отступа и без точки. В пустых ячейках ставится «-».';
    ruleCode = 'СТО п. 6.2';
  } else if (trimmed.startsWith('$$') || trimmed.startsWith('$')) {
    title = 'Формула (LaTeX)';
    tip =
      'Выделяется отдельной строкой со свободной строкой выше и ниже. Номер — справа в скобках (1). Пояснение со слова «где» без двоеточия.';
    ruleCode = 'СТО п. 6.3';
  } else if (trimmed.startsWith('![')) {
    title = 'Иллюстрация / Рисунок';
    tip =
      'Располагается по центру. Подпись снизу по центру: «Рисунок N – Название» без точки в конце.';
    ruleCode = 'СТО п. 6.1';
  } else if (trimmed.startsWith(':::bib') || trimmed.startsWith('- key:')) {
    title = 'Библиография (ГОСТ 7.1-2003)';
    tip =
      'Источники располагаются в порядке первого упоминания [@key] и нумеруются арабскими цифрами без точки с абзацного отступа.';
    ruleCode = 'СТО п. 5.9';
  } else if (trimmed.startsWith(':::appendix')) {
    title = 'Приложение';
    tip =
      'Начинается с новой страницы. Обозначается прописными буквами (кроме Ё, З, Й, О, Ч, Ь, Ъ, Ы).';
    ruleCode = 'СТО п. 5.10';
  }

  return (
    <div className="border-t border-line bg-canvas/85 px-4 py-2 text-xs">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          <span className="p-1 rounded-md bg-brand-50 dark:bg-brand-950/60 text-brand-700 dark:text-brand-300 border border-brand-200 dark:border-brand-800 shrink-0">
            <BookOpen className="w-3.5 h-3.5" />
          </span>
          <span className="font-bold text-ink truncate">{title}</span>
          <span className="text-[10px] px-2 py-0.5 rounded-full bg-surface text-brand-700 dark:text-brand-300 border border-line font-mono font-semibold shrink-0">
            {ruleCode}
          </span>
          <span className="text-muted text-[11px] hidden md:inline shrink-0">
            стр. {cursorLine}
          </span>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={onOpenCheatsheet}
            className="text-[11px] text-brand-700 hover:text-brand-800 flex items-center gap-1 font-semibold transition-colors"
          >
            <HelpCircle className="w-3.5 h-3.5" /> Справочник СТО
          </button>
          <button
            type="button"
            onClick={() => setIsExpanded(!isExpanded)}
            className="p-1 text-muted hover:text-ink rounded transition-colors"
          >
            {isExpanded ? <ChevronDown className="w-3.5 h-3.5" /> : <ChevronUp className="w-3.5 h-3.5" />}
          </button>
        </div>
      </div>

      {isExpanded && (
        <div className="mt-1 text-muted pl-7 text-[11.5px] leading-relaxed">{tip}</div>
      )}
    </div>
  );
};
