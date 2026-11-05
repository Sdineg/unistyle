import React, { useState } from 'react';
import { HelpCircle, ChevronUp, ChevronDown, CheckCircle2, AlertTriangle, BookOpen } from 'lucide-react';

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

  // Determine hint state
  let icon = <BookOpen className="w-4 h-4 text-brand-400" />;
  let title = 'Нормоконтроль: Основной текст';
  let tip = 'Шрифт Times New Roman 14 pt, полуторный межстрочный интервал, абзацный отступ 1,25 см. Выравнивание по ширине страницы.';
  let ruleCode = 'ГОСТ 7.32 п. 6.2';

  if (trimmed.startsWith('#')) {
    const level = trimmed.match(/^#+/)?.[0].length || 1;
    if (trimmed.includes('ВВЕДЕНИЕ') || trimmed.includes('ЗАКЛЮЧЕНИЕ') || trimmed.includes('СОДЕРЖАНИЕ') || trimmed.includes('СПИСОК')) {
      title = 'Структурный элемент (Введение, Заключение...)';
      tip = 'Печатается ПРОПИСНЫМИ буквами по центру. Без номера и без точки на конце. Каждый структурный элемент начинается с новой страницы.';
      ruleCode = 'ГОСТ 7.32 п. 6.3.3';
    } else if (level === 1) {
      title = 'Заголовок раздела (# 1 НАЗВАНИЕ)';
      tip = 'Начинается с новой страницы. Номер арабской цифрой без точки в конце номера и без точки в конце заголовка. Переносы слов не допускаются.';
      ruleCode = 'ГОСТ 7.32 п. 6.3.1';
    } else {
      title = `Заголовок подраздела (${'#'.repeat(level)} X.${level - 1} Название)`;
      tip = 'Печатается с абзацного отступа 1,25 см с прописной буквы. Точка в конце не ставится. Иерархия: 1 -> 1.1 -> 1.1.1.';
      ruleCode = 'ГОСТ 7.32 п. 6.3.2';
    }
  } else if (/^[-*•]\s+/.test(trimmed) || /^([а-яёa-z]|\d+)[\.\)]\s+/i.test(trimmed)) {
    title = 'Элемент перечисления (списка)';
    tip = 'Перед списком в тексте обязательно ставится двоеточие «:». Пункты начинаются со строчной (маленькой) буквы и заканчиваются «;». Последний пункт заканчивается точкой «.».';
    ruleCode = 'ГОСТ 7.32 п. 6.4';
  } else if (trimmed.startsWith(':::table')) {
    title = 'Табличный блок (CSV)';
    tip = 'Номер и название таблицы пишутся над ней с абзацного отступа: «Таблица 1 – Название». Размер шрифта разрешен от 10 до 14 pt. Запрещены пустые ячейки (ставьте «—»).';
    ruleCode = 'ГОСТ 7.32 п. 6.8';
  } else if (trimmed.startsWith('$$') || trimmed.startsWith('$')) {
    title = 'Математическая формула (LaTeX)';
    tip = 'Выключные формулы располагаются по центру, номер формулы — справа в круглых скобках: (1). Пояснения символов начинаются со слова «где» без двоеточия.';
    ruleCode = 'ГОСТ 7.32 п. 6.7';
  } else if (trimmed.startsWith('![')) {
    title = 'Иллюстрация / Рисунок';
    tip = 'Иллюстрации центрируются. Подпись располагается строго ПОД рисунком по центру: «Рисунок 1 – Название рисунка» без точки в конце.';
    ruleCode = 'ГОСТ 7.32 п. 6.5';
  } else if (trimmed.startsWith(':::bib') || trimmed.startsWith('- key:')) {
    title = 'Библиографическая запись';
    tip = 'Источники оформляются по ГОСТ 7.0.5-2008. Ссылки в тексте делаются через [@key], которые автоматически становятся номерами [1], [2].';
    ruleCode = 'ГОСТ 7.0.5-2008';
  } else if (trimmed.startsWith(':::appendix')) {
    title = 'Приложение';
    tip = 'Обозначаются буквами русского алфавита, за исключением Ё, З, Й, О, Ч, Ь, Ъ, Ы. Каждое приложение начинается с нового листа.';
    ruleCode = 'ГОСТ 7.32 п. 6.14';
  }

  return (
    <div className="border-t border-slate-800 bg-slate-900/95 backdrop-blur px-4 py-2 text-xs transition-all">
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-2 text-slate-300">
          <span className="p-1 rounded bg-slate-800 text-brand-400">{icon}</span>
          <span className="font-semibold text-white">{title}</span>
          <span className="text-[11px] px-2 py-0.5 rounded bg-brand-500/10 text-brand-300 font-mono">
            {ruleCode}
          </span>
          <span className="text-slate-400 text-[11px] hidden md:inline">
            (строка {cursorLine})
          </span>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={onOpenCheatsheet}
            className="text-[11px] text-brand-400 hover:text-brand-300 flex items-center gap-1 font-medium transition-colors"
          >
            <HelpCircle className="w-3.5 h-3.5" /> Справочник разметки
          </button>
          <button
            type="button"
            onClick={() => setIsExpanded(!isExpanded)}
            className="p-1 text-slate-400 hover:text-white rounded transition-colors"
          >
            {isExpanded ? <ChevronDown className="w-4 h-4" /> : <ChevronUp className="w-4 h-4" />}
          </button>
        </div>
      </div>

      {isExpanded && (
        <div className="mt-1.5 text-slate-300 pl-7 text-[12px] leading-relaxed">
          {tip}
        </div>
      )}
    </div>
  );
};
