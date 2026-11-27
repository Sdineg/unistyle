import React, { useRef, useState, useEffect, useMemo } from 'react';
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
  Bookmark,
  Undo2,
  Redo2,
  Minimize2,
  Maximize2,
} from 'lucide-react';
import { ContextHints } from './ContextHints';
import {
  countFoldableBase64Images,
  foldBase64Images,
  unfoldBase64Images,
} from '../core/base64Folding';

interface EditorPaneProps {
  value: string;
  onChange: (val: string, options?: { coalesce?: boolean }) => void;
  onUndo: () => boolean;
  onRedo: () => boolean;
  canUndo: boolean;
  canRedo: boolean;
  onOpenTableModal: () => void;
  onOpenImageModal: () => void;
  onOpenMathModal: () => void;
  onOpenBibModal: () => void;
  onOpenCheatsheet: () => void;
  onDropImageFile?: (file: File) => Promise<string | null>;
  activeLine?: { line: number; seq: number } | null;
  onRegisterInsertAtCursor?: (fn: (snippet: string) => void) => void;
}

export const EditorPane: React.FC<EditorPaneProps> = ({
  value,
  onChange,
  onUndo,
  onRedo,
  canUndo,
  canRedo,
  onOpenTableModal,
  onOpenImageModal,
  onOpenMathModal,
  onOpenBibModal,
  onOpenCheatsheet,
  onDropImageFile,
  activeLine,
  onRegisterInsertAtCursor,
}) => {
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const lineNumbersRef = useRef<HTMLDivElement>(null);
  const onChangeRef = useRef(onChange);
  onChangeRef.current = onChange;
  const [cursorLine, setCursorLine] = useState<number>(1);
  const [currentLineText, setCurrentLineText] = useState<string>('');
  const [foldBase64, setFoldBase64] = useState<boolean>(true);

  const rawBase64Count = useMemo(() => countFoldableBase64Images(value), [value]);
  const folded = useMemo(
    () =>
      foldBase64
        ? foldBase64Images(value)
        : { displayText: value, tokenMap: new Map<string, string>(), foldedCount: 0 },
    [value, foldBase64]
  );
  const foldedRef = useRef(folded);
  foldedRef.current = folded;

  const lines = folded.displayText.split('\n');
  const lineCount = lines.length;

  const updateCursorPosition = () => {
    if (!textareaRef.current) return;
    const pos = textareaRef.current.selectionStart;
    const currentVal = textareaRef.current.value;
    const currentLines = currentVal.split('\n');
    const textBefore = currentVal.substring(0, pos);
    const lineIndex = textBefore.split('\n').length;
    setCursorLine(lineIndex);
    setCurrentLineText(currentLines[lineIndex - 1] || '');
  };

  const handleScroll = () => {
    if (textareaRef.current && lineNumbersRef.current) {
      lineNumbersRef.current.scrollTop = textareaRef.current.scrollTop;
    }
  };

  const applyHistory = (action: () => boolean) => {
    if (!action()) return;
    setTimeout(() => {
      textareaRef.current?.focus();
      updateCursorPosition();
    }, 0);
  };

  // Ctrl/Cmd+Z -> undo; Ctrl/Cmd+Y and Ctrl/Cmd+Shift+Z -> redo.
  // Bound to the textarea only, so other inputs and modals keep native behavior.
  const handleHistoryKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (!e.ctrlKey && !e.metaKey) return;
    if (e.altKey) return;
    const key = e.key.toLowerCase();
    const isZ = e.code === 'KeyZ' || key === 'z' || key === 'я';
    const isY = e.code === 'KeyY' || key === 'y' || key === 'н';
    if (!isZ && !isY) return;

    const handled = isZ && !e.shiftKey ? onUndo() : onRedo();
    if (handled) {
      e.preventDefault();
      setTimeout(updateCursorPosition, 0);
    }
  };

  const insertTextAtCursor = (prefix: string, suffix = '', defaultText = '') => {
    const textarea = textareaRef.current;
    if (!textarea) return;

    const currentVal = textarea.value;
    const start = textarea.selectionStart;
    const end = textarea.selectionEnd;
    const selectedText = currentVal.substring(start, end) || defaultText;

    const replacement = prefix + selectedText + suffix;
    const nextDisplay =
      currentVal.substring(0, start) + replacement + currentVal.substring(end);
    const newValue = unfoldBase64Images(nextDisplay, foldedRef.current.tokenMap);
    // Toolbar/modal insertion is an atomic action: it must be its own undo step.
    onChangeRef.current(newValue, { coalesce: false });

    setTimeout(() => {
      textarea.focus();
      const newCursor = start + prefix.length + selectedText.length;
      textarea.setSelectionRange(newCursor, newCursor);
      updateCursorPosition();
    }, 10);
  };

  useEffect(() => {
    onRegisterInsertAtCursor?.((snippet: string) => insertTextAtCursor(snippet));
  }, [onRegisterInsertAtCursor]);

  const handleDrop = async (e: React.DragEvent) => {
    e.preventDefault();
    if (e.dataTransfer.files && e.dataTransfer.files[0]) {
      const file = e.dataTransfer.files[0];
      if (file.type.startsWith('image/')) {
        const cleanName = file.name.replace(/\.[^/.]+$/, '').replace(/[_-]+/g, ' ');
        if (onDropImageFile) {
          const uploadedMd = await onDropImageFile(file);
          if (uploadedMd) {
            insertTextAtCursor(uploadedMd);
            return;
          }
        }
        const reader = new FileReader();
        reader.onload = (event) => {
          const base64 = event.target?.result as string;
          insertTextAtCursor(`\n![${cleanName}](${base64})\n`);
        };
        reader.readAsDataURL(file);
      }
    }
  };

  useEffect(() => {
    if (activeLine && textareaRef.current) {
      const textarea = textareaRef.current;
      const linesArr = textarea.value.split('\n');
      let charIndex = 0;
      for (let i = 0; i < Math.min(activeLine.line - 1, linesArr.length); i++) {
        charIndex += linesArr[i].length + 1;
      }
      textarea.focus();
      textarea.setSelectionRange(charIndex, charIndex);
      textarea.scrollTop = Math.max(0, (activeLine.line - 4) * 24);
      if (lineNumbersRef.current) {
        lineNumbersRef.current.scrollTop = textarea.scrollTop;
      }
      updateCursorPosition();
    }
  }, [activeLine?.seq]);

  return (
    <div className="flex-1 flex flex-col h-full bg-surface border-r border-line overflow-hidden">
      {/* Clean Editorial Toolbar */}
      <div className="h-11 border-b border-line bg-canvas/70 px-3 flex items-center justify-between shrink-0 overflow-x-auto gap-2 select-none">
        <div className="flex items-center gap-0.5 shrink-0">
          <button
            type="button"
            title="Отменить (Ctrl+Z)"
            aria-label="Отменить (Ctrl+Z)"
            onClick={() => applyHistory(onUndo)}
            disabled={!canUndo}
            className="p-1.5 rounded-lg transition-colors text-muted hover:text-ink hover:bg-subtle disabled:opacity-40 disabled:cursor-not-allowed disabled:hover:bg-transparent disabled:hover:text-muted"
          >
            <Undo2 className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            title="Повторить (Ctrl+Y)"
            aria-label="Повторить (Ctrl+Y)"
            onClick={() => applyHistory(onRedo)}
            disabled={!canRedo}
            className="p-1.5 rounded-lg transition-colors text-muted hover:text-ink hover:bg-subtle disabled:opacity-40 disabled:cursor-not-allowed disabled:hover:bg-transparent disabled:hover:text-muted"
          >
            <Redo2 className="w-3.5 h-3.5" />
          </button>
        </div>

        <div className="h-4 w-px bg-line shrink-0" />

        <div className="flex items-center gap-1 shrink-0">
          <button
            type="button"
            title="Раздел (# 1 НАЗВАНИЕ)"
            onClick={() => insertTextAtCursor('\n# 1 ', '\n', 'НАЗВАНИЕ РАЗДЕЛА')}
            className="px-2 py-1 text-ink hover:bg-subtle rounded-lg transition-colors flex items-center gap-1 text-xs font-semibold"
          >
            <Heading1 className="w-3.5 h-3.5 text-brand-600" />
            <span className="hidden sm:inline">Раздел</span>
          </button>
          <button
            type="button"
            title="Подраздел (## 1.1 Название)"
            onClick={() => insertTextAtCursor('\n## 1.1 ', '\n', 'Название подраздела')}
            className="px-2 py-1 text-ink hover:bg-subtle rounded-lg transition-colors flex items-center gap-1 text-xs font-semibold"
          >
            <Heading2 className="w-3.5 h-3.5 text-brand-600" />
            <span className="hidden sm:inline">Подраздел</span>
          </button>
          <button
            type="button"
            title="Пункт (### 1.1.1 Название)"
            onClick={() => insertTextAtCursor('\n### 1.1.1 ', '\n', 'Название пункта')}
            className="p-1.5 text-ink hover:bg-subtle rounded-lg transition-colors"
          >
            <Heading3 className="w-3.5 h-3.5 text-brand-600" />
          </button>
        </div>

        <div className="h-4 w-px bg-line shrink-0" />

        <div className="flex items-center gap-1 shrink-0">
          <button
            type="button"
            onClick={() => insertTextAtCursor('\n# ВВЕДЕНИЕ\n\n')}
            className="px-2 py-1 text-[11px] font-semibold text-muted hover:text-ink hover:bg-subtle rounded-lg transition-colors"
          >
            Введение
          </button>
          <button
            type="button"
            onClick={() => insertTextAtCursor('\n# ЗАКЛЮЧЕНИЕ\n\n')}
            className="px-2 py-1 text-[11px] font-semibold text-muted hover:text-ink hover:bg-subtle rounded-lg transition-colors"
          >
            Заключение
          </button>
          <button
            type="button"
            title="Динамическое содержание (:::toc)"
            onClick={() => insertTextAtCursor('\n:::toc\n')}
            className="px-2 py-1 text-[11px] font-semibold text-brand-700 dark:text-brand-300 hover:bg-brand-50 dark:hover:bg-brand-950/60 rounded-lg transition-colors flex items-center gap-1"
          >
            <Bookmark className="w-3 h-3" />
            Содержание
          </button>
        </div>

        <div className="h-4 w-px bg-line shrink-0" />

        <div className="flex items-center gap-0.5 shrink-0">
          <button
            type="button"
            title="Жирный (**текст**)"
            onClick={() => insertTextAtCursor('**', '**', 'жирный текст')}
            className="p-1.5 text-muted hover:text-ink hover:bg-subtle rounded-lg transition-colors"
          >
            <Bold className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            title="Курсив (*текст*)"
            onClick={() => insertTextAtCursor('*', '*', 'курсив')}
            className="p-1.5 text-muted hover:text-ink hover:bg-subtle rounded-lg transition-colors"
          >
            <Italic className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            title="Перечисление с дефисом по СТО"
            onClick={() => insertTextAtCursor('\n- ', ';\n- второй элемент.')}
            className="p-1.5 text-muted hover:text-ink hover:bg-subtle rounded-lg transition-colors"
          >
            <List className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            title="Буквенное перечисление по СТО (а) б))"
            onClick={() => insertTextAtCursor('\nа) ', ';\nб) второй элемент.')}
            className="p-1.5 text-muted hover:text-ink hover:bg-subtle rounded-lg transition-colors"
          >
            <ListOrdered className="w-3.5 h-3.5" />
          </button>
        </div>

        <div className="h-4 w-px bg-line shrink-0" />

        <div className="flex items-center gap-1 shrink-0">
          <button
            type="button"
            onClick={onOpenTableModal}
            className="px-2 py-1 text-xs font-semibold text-ink hover:bg-subtle rounded-lg transition-colors flex items-center gap-1 border border-line bg-surface"
          >
            <TableIcon className="w-3.5 h-3.5 text-brand-600" />
            <span>Таблица</span>
          </button>
          <button
            type="button"
            onClick={onOpenImageModal}
            className="px-2 py-1 text-xs font-semibold text-ink hover:bg-subtle rounded-lg transition-colors flex items-center gap-1 border border-line bg-surface"
          >
            <ImageIcon className="w-3.5 h-3.5 text-brand-600" />
            <span>Рисунок</span>
          </button>
          <button
            type="button"
            onClick={onOpenMathModal}
            className="px-2 py-1 text-xs font-semibold text-ink hover:bg-subtle rounded-lg transition-colors flex items-center gap-1 border border-line bg-surface"
          >
            <Sigma className="w-3.5 h-3.5 text-brand-600" />
            <span>LaTeX</span>
          </button>
          <button
            type="button"
            onClick={onOpenBibModal}
            className="px-2 py-1 text-xs font-semibold text-ink hover:bg-subtle rounded-lg transition-colors flex items-center gap-1 border border-line bg-surface"
          >
            <BookMarked className="w-3.5 h-3.5 text-brand-600" />
            <span>Источник</span>
          </button>
          {rawBase64Count > 0 && (
            <button
              type="button"
              onClick={() => setFoldBase64((prev) => !prev)}
              title={
                foldBase64
                  ? 'Показать полные base64-строки изображений в редакторе'
                  : 'Свернуть длинные base64-строки изображений в компактные метки'
              }
              className={`px-2 py-1 text-xs font-semibold rounded-lg transition-colors flex items-center gap-1 border ${
                foldBase64
                  ? 'bg-brand-50 dark:bg-brand-950/50 text-brand-700 dark:text-brand-300 border-brand-200 dark:border-brand-800'
                  : 'bg-surface text-ink hover:bg-subtle border-line'
              }`}
            >
              {foldBase64 ? (
                <Maximize2 className="w-3 h-3" />
              ) : (
                <Minimize2 className="w-3 h-3" />
              )}
              <span>Base64 ({rawBase64Count})</span>
            </button>
          )}
        </div>
      </div>

      {/* Main Editor Area */}
      <div className="flex-1 flex relative overflow-hidden bg-surface font-mono text-[13px]">
        <div
          ref={lineNumbersRef}
          className="w-12 py-4 select-none text-right pr-3 text-muted/50 bg-canvas/50 border-r border-line overflow-hidden shrink-0 font-mono"
        >
          {Array.from({ length: lineCount }).map((_, idx) => (
            <div
              key={idx}
              className={`leading-6 h-6 transition-colors ${
                idx + 1 === cursorLine ? 'text-brand-600 font-bold' : ''
              }`}
            >
              {idx + 1}
            </div>
          ))}
        </div>

        <textarea
          ref={textareaRef}
          value={folded.displayText}
          onChange={(e) => {
            const restored = unfoldBase64Images(e.target.value, foldedRef.current.tokenMap);
            onChange(restored, { coalesce: true });
            updateCursorPosition();
          }}
          onKeyDown={handleHistoryKeyDown}
          onKeyUp={updateCursorPosition}
          onClick={updateCursorPosition}
          onScroll={handleScroll}
          onDrop={handleDrop}
          placeholder="Начните ввод текста документа в расширенном Markdown или вставьте элементы с панели..."
          className="flex-1 h-full py-4 px-5 bg-transparent text-ink placeholder-muted/40 resize-none focus:outline-none font-mono leading-6 selection:bg-brand-100 selection:text-brand-900 dark:selection:bg-brand-900/60 dark:selection:text-brand-100 overflow-y-auto"
          spellCheck={false}
        />
      </div>

      <ContextHints
        currentLineText={currentLineText}
        cursorLine={cursorLine}
        onOpenCheatsheet={onOpenCheatsheet}
      />
    </div>
  );
};
