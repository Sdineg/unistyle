import { LintMessage } from '../types/document';
import { ParseResult } from './parser';

export function lintDocument(markdown: string, parseResult: ParseResult): LintMessage[] {
  const errors: LintMessage[] = [];
  const lines = markdown.replace(/\r\n/g, '\n').split('\n');

  // 1. Heading checks
  let lastHeadingLevel = 0;
  for (let idx = 0; idx < lines.length; idx++) {
    const line = lines[idx].trim();
    if (line.startsWith('#')) {
      const match = line.match(/^(#+)\s*(.*)$/);
      if (match) {
        const level = match[1].length;
        const text = match[2].trim();

        // Check empty heading
        if (!text) {
          errors.push({
            id: `err_h_empty_${idx}`,
            line: idx + 1,
            severity: 'error',
            category: 'headings',
            title: 'Пустой заголовок',
            message: `Заголовок уровня ${level} не содержит текста.`,
            ruleCode: 'GOST-7.32-H1',
          });
        }

        // Check trailing dot in heading
        if (text.endsWith('.')) {
          errors.push({
            id: `err_h_dot_${idx}`,
            line: idx + 1,
            severity: 'error',
            category: 'headings',
            title: 'Точка в конце заголовка',
            message: `По ГОСТ 7.32-2017 п. 6.3 точку в конце заголовка ставить запрещено. Заголовок: "${text}"`,
            ruleCode: 'GOST-7.32-H2',
          });
        }

        // Check structural heading case (Введение -> ВВЕДЕНИЕ)
        const upper = text.toUpperCase();
        if (
          ['ВВЕДЕНИЕ', 'ЗАКЛЮЧЕНИЕ', 'СОДЕРЖАНИЕ', 'СПИСОК ИСПОЛЬЗОВАННЫХ ИСТОЧНИКОВ'].includes(upper) &&
          text !== upper
        ) {
          errors.push({
            id: `err_h_case_${idx}`,
            line: idx + 1,
            severity: 'warning',
            category: 'headings',
            title: 'Регистр структурного заголовка',
            message: `Структурный заголовок "${text}" по ГОСТ рекомендуется писать ПРОПИСНЫМИ буквами: "${upper}".`,
            ruleCode: 'GOST-7.32-H3',
          });
        }

        // Check level skip (e.g. from 1 to 3)
        if (level > lastHeadingLevel + 1 && lastHeadingLevel > 0) {
          errors.push({
            id: `err_h_skip_${idx}`,
            line: idx + 1,
            severity: 'warning',
            category: 'headings',
            title: 'Пропуск уровня заголовка',
            message: `Переход с уровня ${lastHeadingLevel} сразу на уровень ${level}. Рекомендуется соблюдать строгую иерархию (1 -> 1.1 -> 1.1.1).`,
            ruleCode: 'GOST-7.32-H4',
          });
        }
        lastHeadingLevel = level;
      }
    }
  }

  // 2. Lists checks
  for (let idx = 0; idx < lines.length; idx++) {
    const line = lines[idx].trim();
    const isListItem = /^[-*•]\s+/.test(line) || /^([а-яёa-z]|\d+)[\.\)]\s+/i.test(line);

    if (isListItem) {
      // Check if previous non-empty line ends with a colon
      let prevIdx = idx - 1;
      while (prevIdx >= 0 && !lines[prevIdx].trim()) {
        prevIdx--;
      }

      if (prevIdx >= 0) {
        const prevLine = lines[prevIdx].trim();
        const prevIsListItem = /^[-*•]\s+/.test(prevLine) || /^([а-яёa-z]|\d+)[\.\)]\s+/i.test(prevLine);

        // If this is the first item of a list, check colon in preceding text
        if (!prevIsListItem && !prevLine.endsWith(':')) {
          errors.push({
            id: `err_list_colon_${idx}`,
            line: prevIdx + 1,
            severity: 'warning',
            category: 'lists',
            title: 'Отсутствует двоеточие перед списком',
            message: `По ГОСТ перед перечислением в конце вводного предложения должно стоять двоеточие «:».`,
            ruleCode: 'GOST-7.32-L1',
          });
        }
      }

      // Check item starting case and ending punctuation
      const textMatch = line.match(/^([-*•]|\d+[\.\)]|[а-яёa-z]\))\s+(.*)$/i);
      if (textMatch) {
        const itemText = textMatch[2].trim();
        const firstChar = itemText.charAt(0);

        // Check if starts with uppercase in bullet or alpha list
        if (
          (/^[-*•]/.test(line) || /^[а-яёa-z]\)/i.test(line)) &&
          firstChar &&
          firstChar === firstChar.toUpperCase() &&
          /[А-ЯЁA-Z]/.test(firstChar)
        ) {
          errors.push({
            id: `err_list_case_${idx}`,
            line: idx + 1,
            severity: 'warning',
            category: 'lists',
            title: 'Заглавная буква в элементе списка',
            message: `Элементы перечисления должны начинаться со строчной (маленькой) буквы: "${itemText.slice(0, 25)}..."`,
            ruleCode: 'GOST-7.32-L2',
          });
        }

        // Check ending punctuation: should be ';' or '.'
        const isNextLineListItem =
          idx + 1 < lines.length &&
          (/^[-*•]\s+/.test(lines[idx + 1].trim()) || /^([а-яёa-z]|\d+)[\.\)]\s+/i.test(lines[idx + 1].trim()));

        if (isNextLineListItem) {
          if (!itemText.endsWith(';')) {
            errors.push({
              id: `err_list_punct_${idx}`,
              line: idx + 1,
              severity: 'warning',
              category: 'lists',
              title: 'Пропущена точка с запятой в списке',
              message: `Промежуточные пункты перечисления должны заканчиваться точкой с запятой «;». Найдено: "${itemText.slice(-3)}"`,
              ruleCode: 'GOST-7.32-L3',
            });
          }
        } else {
          // Last item
          if (!itemText.endsWith('.')) {
            errors.push({
              id: `err_list_end_${idx}`,
              line: idx + 1,
              severity: 'warning',
              category: 'lists',
              title: 'Пропущена точка в конце списка',
              message: `Последний пункт перечисления должен заканчиваться точкой «.».`,
              ruleCode: 'GOST-7.32-L4',
            });
          }
        }
      }
    }
  }

  // 3. Figures checks
  for (const block of parseResult.blocks) {
    if (block.type === 'figure') {
      if (!block.title || block.title.trim() === '') {
        errors.push({
          id: `err_fig_title_${block.figureNumber}`,
          severity: 'error',
          category: 'figures',
          title: `Рисунок ${block.figureNumber} без подписи`,
          message: `По ГОСТ 7.32 каждый рисунок должен иметь подрисуночную подпись и номер.`,
          ruleCode: 'GOST-7.32-F1',
        });
      } else if (block.title.trim().endsWith('.')) {
        errors.push({
          id: `err_fig_dot_${block.figureNumber}`,
          severity: 'error',
          category: 'figures',
          title: `Точка в конце названия рисунка ${block.figureNumber}`,
          message: `В подписи рисунка точку в конце не ставят: "Рисунок ${block.figureNumber} – ${block.title.replace(/\.$/, '')}"`,
          ruleCode: 'GOST-7.32-F2',
        });
      }
    }
  }

  // 4. Tables checks
  for (const block of parseResult.blocks) {
    if (block.type === 'table') {
      if (!block.title || block.title.trim() === '') {
        errors.push({
          id: `err_tab_title_${block.tableNumber}`,
          severity: 'warning',
          category: 'tables',
          title: `Таблица ${block.tableNumber} без названия`,
          message: `Рекомендуется указывать тематический заголовок таблицы: "Таблица ${block.tableNumber} – Название"`,
          ruleCode: 'GOST-7.32-T1',
        });
      } else if (block.title.trim().endsWith('.')) {
        errors.push({
          id: `err_tab_dot_${block.tableNumber}`,
          severity: 'error',
          category: 'tables',
          title: `Точка в конце названия таблицы ${block.tableNumber}`,
          message: `В названии таблицы точку в конце не ставят: "Таблица ${block.tableNumber} – ${block.title.replace(/\.$/, '')}"`,
          ruleCode: 'GOST-7.32-T2',
        });
      }

      // Check empty cells
      let hasEmptyCell = false;
      for (const row of block.rows) {
        for (const cell of row) {
          if (!cell || cell.trim() === '') {
            hasEmptyCell = true;
            break;
          }
        }
        if (hasEmptyCell) break;
      }

      if (hasEmptyCell) {
        errors.push({
          id: `err_tab_empty_cell_${block.tableNumber}`,
          severity: 'info',
          category: 'tables',
          title: `Пустые ячейки в таблице ${block.tableNumber}`,
          message: `По ГОСТ 2.105 в пустых ячейках таблицы при отсутствии данных следует ставить прочерк «—».`,
          ruleCode: 'GOST-7.32-T3',
        });
      }
    }
  }

  // 5. Appendices checks (Forbidden letters: Ё, З, Й, О, Ч, Ь, Ъ, Ы)
  const forbiddenLetters = new Set(['Ё', 'З', 'Й', 'О', 'Ч', 'Ь', 'Ъ', 'Ы']);
  for (const block of parseResult.blocks) {
    if (block.type === 'appendix') {
      if (forbiddenLetters.has(block.letter.toUpperCase())) {
        errors.push({
          id: `err_app_letter_${block.letter}`,
          severity: 'error',
          category: 'headings',
          title: `Недопустимая буква приложения: ${block.letter}`,
          message: `По ГОСТ 7.32 п. 6.14 для обозначения приложений запрещено использовать буквы: Ё, З, Й, О, Ч, Ь, Ъ, Ы.`,
          ruleCode: 'GOST-7.32-A1',
        });
      }
    }
  }

  return errors;
}
