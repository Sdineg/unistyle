import React, { useRef, useState, useEffect } from 'react';
import {
  Heading1,
  Heading2,
  Heading3,
  Bold,
  Italic,
  List,
  ListOrdered,
  Table as TableIcon,
  Image as ImageIcon,
  Sigma,
  BookMarked,
  Layers,
  Wand2,
  Bookmark,
  FileCode,
} from 'lucide-react';
import { ContextHints } from './ContextHints';

interface EditorPaneProps {
  value: string;
  onChange: (val: string) => void;
  onOpenTableModal: () => void;
  onOpenImageModal: () => void;
  onOpenMathModal: () => void;
  onOpenBibModal: () => void;
  onOpenCheatsheet: () => void;
  onAutoFix: () => void;
  activeLine?: number;
}

export const EditorPane: React.FC<EditorPaneProps> = ({
  value,
  onChange,
  onOpenTableModal,
  onOpenImageModal,
  onOpenMathModal,
  onOpenBibModal,
  onOpenCheatsheet,
  onAutoFix,
  activeLine,
}) => {
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const lineNumbersRef = useRef<HTMLDivElement>(null);
  const [cursorLine, setCursorLine] = useState<number>(1);
  const [currentLineText, setCurrentLineText] = useState<string>('');

  const lines = value.split('\n');
  const lineCount = lines.length;

  // Track cursor position to feed contextual hints
  const updateCursorPosition = () => {
    if (!textareaRef.current) return;
    const pos = textareaRef.current.selectionStart;
    const textBefore = value.substring(0, pos);
    const lineIndex = textBefore.split('\n').length;
    setCursorLine(lineIndex);
    setCurrentLineText(lines[lineIndex - 1] || '');
  };

  // Sync line numbers scrolling with textarea
  const handleScroll = () => {
    if (textareaRef.current && lineNumbersRef.current) {
      lineNumbersRef.current.scrollTop = textareaRef.current.scrollTop;
    }
  };

  // Insert helper at cursor
  const insertTextAtCursor = (prefix: string, suffix = '', defaultText = '') => {
    const textarea = textareaRef.current;
    if (!textarea) return;

    const start = textarea.selectionStart;
    const end = textarea.selectionEnd;
    const selectedText = value.substring(start, end) || defaultText;

    const replacement = prefix + selectedText + suffix;
    const newValue = value.substring(0, start) + replacement + value.substring(end);
    onChange(newValue);

    setTimeout(() => {
      textarea.focus();
      const newCursor = start + prefix.length + selectedText.length;
      textarea.setSelectionRange(newCursor, newCursor);
      updateCursorPosition();
    }, 10);
  };

  // Drag and drop image directly into textarea
  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault();
    if (e.dataTransfer.files && e.dataTransfer.files[0]) {
      const file = e.dataTransfer.files[0];
      if (file.type.startsWith('image/')) {
        const reader = new FileReader();
        reader.onload = (event) => {
          const base64 = event.target?.result as string;
          const cleanName = file.name.replace(/\.[^/.]+$/, '');
          insertTextAtCursor(`\n![${cleanName}](${base64})\n`);
        };
        reader.readAsDataURL(file);
      }
    }
  };

  // Focus specific line if requested by linter
  useEffect(() => {
    if (activeLine && textareaRef.current) {
      const linesArr = value.split('\n');
      let charIndex = 0;
      for (let i = 0; i < Math.min(activeLine - 1, linesArr.length); i++) {
        charIndex += linesArr[i].length + 1;
      }
      textareaRef.current.focus();
      textareaRef.current.setSelectionRange(charIndex, charIndex);
      updateCursorPosition();
    }
  }, [activeLine]);

  return (
    <div className="flex-1 flex flex-col h-full bg-slate-900 border-r border-slate-800 overflow-hidden">
      {/* Editor Toolbar */}
      <div className="h-12 border-b border-slate-800 bg-slate-900/95 px-3 flex items-center justify-between shrink-0 overflow-x-auto gap-2 select-none">
        {/* Headings group */}
        <div className="flex items-center gap-1 shrink-0">
          <button
            type="button"
            title="Раздел (# 1 НАЗВАНИЕ)"
            onClick={() => insertTextAtCursor('\n# 1 ', '\n', 'НАЗВАНИЕ РАЗДЕЛА')}
            className="p-1.5 text-slate-300 hover:text-white hover:bg-slate-800 rounded-lg transition-colors flex items-center gap-1 text-xs font-semibold"
          >
            <Heading1 className="w-4 h-4 text-brand-400" />
            <span className="hidden sm:inline">Раздел</span>
          </button>
          <button
            type="button"
            title="Подраздел (## 1.1 Название)"
            onClick={() => insertTextAtCursor('\n## 1.1 ', '\n', 'Название подраздела')}
            className="p-1.5 text-slate-300 hover:text-white hover:bg-slate-800 rounded-lg transition-colors flex items-center gap-1 text-xs font-semibold"
          >
            <Heading2 className="w-4 h-4 text-brand-400" />
            <span className="hidden sm:inline">Подраздел</span>
          </button>
          <button
            type="button"
            title="Пункт (### 1.1.1 Название)"
            onClick={() => insertTextAtCursor('\n### 1.1.1 ', '\n', 'Название пункта')}
            className="p-1.5 text-slate-300 hover:text-white hover:bg-slate-800 rounded-lg transition-colors"
          >
            <Heading3 className="w-4 h-4 text-brand-400" />
          </button>
        </div>

        <div className="h-4 w-px bg-slate-800 shrink-0" />

        {/* Structural headings dropdown / quick buttons */}
        <div className="flex items-center gap-1 shrink-0">
          <button
            type="button"
            title="ВВЕДЕНИЕ"
            onClick={() => insertTextAtCursor('\n# ВВЕДЕНИЕ\n\n')}
            className="px-2 py-1 text-[11px] font-semibold text-slate-300 hover:text-white hover:bg-slate-800 rounded transition-colors"
          >
            Введение
          </button>
          <button
            type="button"
            title="ЗАКЛЮЧЕНИЕ"
            onClick={() => insertTextAtCursor('\n# ЗАКЛЮЧЕНИЕ\n\n')}
            className="px-2 py-1 text-[11px] font-semibold text-slate-300 hover:text-white hover:bg-slate-800 rounded transition-colors"
          >
            Заключение
          </button>
          <button
            type="button"
            title="Динамическое содержание (:::toc)"
            onClick={() => insertTextAtCursor('\n:::toc\n')}
            className="px-2 py-1 text-[11px] font-semibold text-brand-300 hover:text-white hover:bg-slate-800 rounded transition-colors flex items-center gap-1"
          >
            <Bookmark className="w-3 h-3" />
            Содержание
          </button>
        </div>

        <div className="h-4 w-px bg-slate-800 shrink-0" />

        {/* Text styling */}
        <div className="flex items-center gap-1 shrink-0">
          <button
            type="button"
            title="Жирный шрифт (**текст**)"
            onClick={() => insertTextAtCursor('**', '**', 'жирный текст')}
            className="p-1.5 text-slate-300 hover:text-white hover:bg-slate-800 rounded-lg transition-colors"
          >
            <Bold className="w-4 h-4" />
          </button>
          <button
            type="button"
            title="Курсив (*текст*)"
            onClick={() => insertTextAtCursor('*', '*', 'курсив')}
            className="p-1.5 text-slate-300 hover:text-white hover:bg-slate-800 rounded-lg transition-colors"
          >
            <Italic className="w-4 h-4" />
          </button>
          <button
            type="button"
            title="Список ГОСТ (тире)"
            onClick={() => insertTextAtCursor('\n— ', ';\n— пункт 2.')}
            className="p-1.5 text-slate-300 hover:text-white hover:bg-slate-800 rounded-lg transition-colors"
          >
            <List className="w-4 h-4" />
          </button>
          <button
            type="button"
            title="Нумерованный список ГОСТ (а) б) или 1) 2))"
            onClick={() => insertTextAtCursor('\nа) ', ';\nб) пункт 2.')}
            className="p-1.5 text-slate-300 hover:text-white hover:bg-slate-800 rounded-lg transition-colors"
          >
            <ListOrdered className="w-4 h-4" />
          </button>
        </div>

        <div className="h-4 w-px bg-slate-800 shrink-0" />

        {/* Advanced Modals group */}
        <div className="flex items-center gap-1 shrink-0">
          <button
            type="button"
            onClick={onOpenTableModal}
            className="px-2 py-1 text-xs font-medium text-slate-200 hover:text-white hover:bg-slate-800 rounded-lg transition-colors flex items-center gap-1.5 border border-slate-700/60"
            title="Вставить таблицу из CSV с настройкой колонок"
          >
            <TableIcon className="w-3.5 h-3.5 text-brand-400" />
            <span>Таблица CSV</span>
          </button>

          <button
            type="button"
            onClick={onOpenImageModal}
            className="px-2 py-1 text-xs font-medium text-slate-200 hover:text-white hover:bg-slate-800 rounded-lg transition-colors flex items-center gap-1.5 border border-slate-700/60"
            title="Загрузить изображение и сохранить в библиотеку"
          >
            <ImageIcon className="w-3.5 h-3.5 text-brand-400" />
            <span>Рисунок</span>
          </button>

          <button
            type="button"
            onClick={onOpenMathModal}
            className="px-2 py-1 text-xs font-medium text-slate-200 hover:text-white hover:bg-slate-800 rounded-lg transition-colors flex items-center gap-1.5 border border-slate-700/60"
            title="Математическая формула LaTeX с живым KaTeX"
          >
            <Sigma className="w-3.5 h-3.5 text-brand-400" />
            <span>LaTeX</span>
          </button>

          <button
            type="button"
            onClick={onOpenBibModal}
            className="px-2 py-1 text-xs font-medium text-slate-200 hover:text-white hover:bg-slate-800 rounded-lg transition-colors flex items-center gap-1.5 border border-slate-700/60"
            title="Мастер источников по ГОСТ 7.0.5"
          >
            <BookMarked className="w-3.5 h-3.5 text-brand-400" />
            <span>Источник</span>
          </button>
        </div>
      </div>

      {/* Editor Main Text Area with Line Numbers */}
      <div className="flex-1 flex relative overflow-hidden bg-slate-950 font-mono text-xs">
        {/* Line Numbers */}
        <div
          ref={lineNumbersRef}
          className="w-12 py-4 select-none text-right pr-3 text-slate-600 bg-slate-950/80 border-r border-slate-800/80 overflow-hidden shrink-0 font-mono"
        >
          {Array.from({ length: lineCount }).map((_, idx) => (
            <div
              key={idx}
              className={`leading-6 h-6 transition-colors ${
                idx + 1 === cursorLine ? 'text-brand-400 font-bold' : ''
              }`}
            >
              {idx + 1}
            </div>
          ))}
        </div>

        {/* Textarea */}
        <textarea
          ref={textareaRef}
          value={value}
          onChange={(e) => {
            onChange(e.target.value);
            updateCursorPosition();
          }}
          onKeyUp={updateCursorPosition}
          onClick={updateCursorPosition}
          onScroll={handleScroll}
          onDrop={handleDrop}
          placeholder="Начните писать разметку работы здесь или используйте кнопки панели..."
          className="flex-1 h-full py-4 px-4 bg-transparent text-slate-100 placeholder-slate-600 resize-none focus:outline-none font-mono leading-6 selection:bg-brand-600/40 selection:text-white overflow-y-auto"
          spellCheck={false}
        />
      </div>

      {/* Bottom Contextual Hints Bar */}
      <ContextHints
        currentLineText={currentLineText}
        cursorLine={cursorLine}
        onOpenCheatsheet={onOpenCheatsheet}
      />
    </div>
  );
};
