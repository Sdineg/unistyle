import React, { useState, useMemo, useEffect } from 'react';
import { Header } from './components/Header';
import { EditorPane } from './components/EditorPane';
import { PreviewPane } from './components/PreviewPane';
import { LinterPanel } from './components/LinterPanel';
import { TableModal } from './components/Modals/TableModal';
import { ImageModal, StoredImage } from './components/Modals/ImageModal';
import { MathModal } from './components/Modals/MathModal';
import { BibModal } from './components/Modals/BibModal';
import { TitlePageModal } from './components/Modals/TitlePageModal';
import { ExportModal } from './components/Modals/ExportModal';
import { CheatsheetModal } from './components/Modals/CheatsheetModal';
import { parseMarkdownToDocument } from './core/parser';
import { lintDocument } from './core/gostLinter';
import { autoFixDocumentMarkdown } from './core/gostFormatter';
import { generateDocxDocument, downloadDocx } from './core/docxExporter';
import { DEFAULT_MARKDOWN } from './data/defaultDocument';
import { DEFAULT_TITLE_PAGE } from './core/titlePageParser';
import { TitlePageConfig, DocumentSettings } from './types/document';
import { Edit3, Eye, Sparkles, CheckCircle2, AlertCircle } from 'lucide-react';

export const App: React.FC = () => {
  // Document state
  const [markdown, setMarkdown] = useState<string>(() => {
    return localStorage.getItem('unistyle_doc_markdown') || DEFAULT_MARKDOWN;
  });

  const [titleConfig, setTitleConfig] = useState<TitlePageConfig>(() => {
    const saved = localStorage.getItem('unistyle_title_config');
    return saved ? JSON.parse(saved) : DEFAULT_TITLE_PAGE;
  });

  const [storedImages, setStoredImages] = useState<StoredImage[]>([]);

  const [settings] = useState<DocumentSettings>({
    standard: 'gost-7-32',
    fontFamily: 'Times New Roman',
    fontSizePt: 14,
    lineSpacing: 1.5,
    paragraphIndentCm: 1.25,
    marginsMm: {
      left: 30,
      right: 15,
      top: 20,
      bottom: 20,
    },
    pageNumberPosition: 'top-right',
    showPageNumbersOnFirstPage: false,
    strictRussianTypography: true,
  });

  // UI state
  const [activeModal, setActiveModal] = useState<
    'table' | 'image' | 'math' | 'bib' | 'title' | 'export' | 'cheatsheet' | null
  >(null);
  const [isLinterOpen, setIsLinterOpen] = useState<boolean>(false);
  const [activeLine, setActiveLine] = useState<number | undefined>(undefined);
  const [isGeneratingDocx, setIsGeneratingDocx] = useState<boolean>(false);
  const [splitRatio, setSplitRatio] = useState<number>(50); // 50% left, 50% right
  const [mobileTab, setMobileTab] = useState<'editor' | 'preview'>('editor');
  const [toast, setToast] = useState<{ message: string; type: 'success' | 'info' | 'error' } | null>(
    null
  );

  // Auto-save to localStorage
  useEffect(() => {
    localStorage.setItem('unistyle_doc_markdown', markdown);
  }, [markdown]);

  useEffect(() => {
    localStorage.setItem('unistyle_title_config', JSON.stringify(titleConfig));
  }, [titleConfig]);

  // Toast auto-dismiss
  useEffect(() => {
    if (!toast) return;
    const timer = setTimeout(() => setToast(null), 3500);
    return () => clearTimeout(timer);
  }, [toast]);

  // Parse AST and Lint
  const parseResult = useMemo(() => parseMarkdownToDocument(markdown), [markdown]);
  const lintErrors = useMemo(() => lintDocument(markdown, parseResult), [markdown, parseResult]);

  // Auto-Fix function
  const handleAutoFix = () => {
    const { newMarkdown, changesCount } = autoFixDocumentMarkdown(markdown);
    setMarkdown(newMarkdown);
    if (changesCount > 0) {
      setToast({
        message: `Успешно исправлено ${changesCount} элементов (списки, точки, регистр)!`,
        type: 'success',
      });
    } else {
      setToast({
        message: 'Все списки и заголовки уже соответствуют стандартам ГОСТ!',
        type: 'info',
      });
    }
  };

  // Download DOCX
  const handleDownloadDocx = async () => {
    setIsGeneratingDocx(true);
    try {
      const blob = await generateDocxDocument(parseResult, titleConfig, settings);
      const fileName = titleConfig.topic
        ? `${titleConfig.topic.slice(0, 30).replace(/[^a-zA-Zа-яА-Я0-9]/g, '_')}_ГОСТ.docx`
        : 'университетский_документ_ГОСТ.docx';
      downloadDocx(blob, fileName);
      setToast({
        message: 'Файл DOCX успешно сгенерирован и скачан!',
        type: 'success',
      });
    } catch (err: any) {
      console.error(err);
      setToast({
        message: 'Ошибка при формировании DOCX: ' + (err.message || 'неизвестная ошибка'),
        type: 'error',
      });
    } finally {
      setIsGeneratingDocx(false);
    }
  };

  const handleResetToDefault = () => {
    if (confirm('Сбросить текущий текст и восстановить стандартный демонстрационный шаблон ГОСТ?')) {
      setMarkdown(DEFAULT_MARKDOWN);
      setTitleConfig(DEFAULT_TITLE_PAGE);
      setToast({ message: 'Шаблон успешно восстановлен', type: 'info' });
    }
  };

  const handleInsertSnippet = (snippet: string) => {
    setMarkdown((prev) => prev + snippet);
  };

  return (
    <div className="flex flex-col h-screen w-screen overflow-hidden bg-slate-950 font-sans text-slate-100">
      {/* SaaS Header */}
      <Header
        parseResult={parseResult}
        lintErrors={lintErrors}
        titleConfig={titleConfig}
        onOpenTitleModal={() => setActiveModal('title')}
        onOpenExportModal={() => setActiveModal('export')}
        onOpenLinter={() => setIsLinterOpen(!isLinterOpen)}
        onAutoFix={handleAutoFix}
        onDownloadDocx={handleDownloadDocx}
        onResetToDefault={handleResetToDefault}
        isGeneratingDocx={isGeneratingDocx}
      />

      {/* Mobile Tab Switcher */}
      <div className="md:hidden flex border-b border-slate-800 bg-slate-900 shrink-0">
        <button
          onClick={() => setMobileTab('editor')}
          className={`flex-1 py-2 text-xs font-semibold flex items-center justify-center gap-1.5 ${
            mobileTab === 'editor'
              ? 'border-b-2 border-brand-500 text-brand-400 bg-slate-800/40'
              : 'text-slate-400'
          }`}
        >
          <Edit3 className="w-3.5 h-3.5" /> Редактор
        </button>
        <button
          onClick={() => setMobileTab('preview')}
          className={`flex-1 py-2 text-xs font-semibold flex items-center justify-center gap-1.5 ${
            mobileTab === 'preview'
              ? 'border-b-2 border-brand-500 text-brand-400 bg-slate-800/40'
              : 'text-slate-400'
          }`}
        >
          <Eye className="w-3.5 h-3.5" /> Документ A4
        </button>
      </div>

      {/* Main Split Screen Body */}
      <div className="flex-1 flex overflow-hidden relative">
        {/* Left: Editor Pane */}
        <div
          style={{ width: `${splitRatio}%` }}
          className={`editor-pane-container h-full flex flex-col ${
            mobileTab === 'editor' ? 'flex' : 'hidden md:flex'
          }`}
        >
          <EditorPane
            value={markdown}
            onChange={setMarkdown}
            onOpenTableModal={() => setActiveModal('table')}
            onOpenImageModal={() => setActiveModal('image')}
            onOpenMathModal={() => setActiveModal('math')}
            onOpenBibModal={() => setActiveModal('bib')}
            onOpenCheatsheet={() => setActiveModal('cheatsheet')}
            onAutoFix={handleAutoFix}
            activeLine={activeLine}
          />
        </div>

        {/* Desktop Split Divider */}
        <div
          className="hidden md:flex w-1 bg-slate-800 hover:bg-brand-500 transition-colors cursor-col-resize items-center justify-center shrink-0 z-10"
          title="Перетащите для изменения ширины колонок"
          onMouseDown={(e) => {
            const startX = e.clientX;
            const startRatio = splitRatio;
            const onMouseMove = (moveEvent: MouseEvent) => {
              const delta = moveEvent.clientX - startX;
              const newRatio = Math.max(25, Math.min(75, startRatio + (delta / window.innerWidth) * 100));
              setSplitRatio(newRatio);
            };
            const onMouseUp = () => {
              window.removeEventListener('mousemove', onMouseMove);
              window.removeEventListener('mouseup', onMouseUp);
            };
            window.addEventListener('mousemove', onMouseMove);
            window.addEventListener('mouseup', onMouseUp);
          }}
        >
          <div className="w-0.5 h-8 bg-slate-600 rounded-full" />
        </div>

        {/* Right: Document Preview Pane */}
        <div
          style={{ width: `${100 - splitRatio}%` }}
          className={`preview-pane-container h-full flex flex-col ${
            mobileTab === 'preview' ? 'flex' : 'hidden md:flex'
          }`}
        >
          <PreviewPane
            parseResult={parseResult}
            titleConfig={titleConfig}
            settings={settings}
          />
        </div>
      </div>

      {/* Modals */}
      <TableModal
        isOpen={activeModal === 'table'}
        onClose={() => setActiveModal(null)}
        onInsert={handleInsertSnippet}
      />

      <ImageModal
        isOpen={activeModal === 'image'}
        onClose={() => setActiveModal(null)}
        onInsert={handleInsertSnippet}
        storedImages={storedImages}
        onAddStoredImage={(img) => setStoredImages((prev) => [img, ...prev])}
      />

      <MathModal
        isOpen={activeModal === 'math'}
        onClose={() => setActiveModal(null)}
        onInsert={handleInsertSnippet}
      />

      <BibModal
        isOpen={activeModal === 'bib'}
        onClose={() => setActiveModal(null)}
        onInsert={handleInsertSnippet}
      />

      <TitlePageModal
        isOpen={activeModal === 'title'}
        onClose={() => setActiveModal(null)}
        config={titleConfig}
        onSave={setTitleConfig}
      />

      <ExportModal
        isOpen={activeModal === 'export'}
        onClose={() => setActiveModal(null)}
        onExportDocx={handleDownloadDocx}
        markdown={markdown}
      />

      <CheatsheetModal
        isOpen={activeModal === 'cheatsheet'}
        onClose={() => setActiveModal(null)}
        onInsertSnippet={handleInsertSnippet}
      />

      {/* Linter Flyout Drawer */}
      <LinterPanel
        isOpen={isLinterOpen}
        onClose={() => setIsLinterOpen(false)}
        errors={lintErrors}
        onAutoFix={handleAutoFix}
        onSelectLine={(line) => {
          setActiveLine(line);
          setMobileTab('editor');
        }}
      />

      {/* Floating Toast Notification */}
      {toast && (
        <div className="fixed bottom-6 left-1/2 -translate-x-1/2 z-50 bg-slate-900 border border-slate-700/80 shadow-2xl px-4 py-2.5 rounded-full flex items-center gap-2.5 text-xs font-medium text-white animate-slideUp">
          {toast.type === 'success' ? (
            <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
          ) : toast.type === 'error' ? (
            <AlertCircle className="w-4 h-4 text-rose-400 shrink-0" />
          ) : (
            <Sparkles className="w-4 h-4 text-brand-400 shrink-0" />
          )}
          <span>{toast.message}</span>
        </div>
      )}
    </div>
  );
};
