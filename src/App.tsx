import React, { useState, useMemo, useEffect, useRef, useCallback } from 'react';
import { Header } from './components/Header';
import { EditorPane } from './components/EditorPane';
import { PreviewPane } from './components/PreviewPane';
import { LinterPanel } from './components/LinterPanel';
import { CabinetView } from './components/CabinetView';
import { TableModal } from './components/Modals/TableModal';
import { ImageModal, StoredImage } from './components/Modals/ImageModal';
import { MathModal } from './components/Modals/MathModal';
import { BibModal } from './components/Modals/BibModal';
import { TitlePageModal } from './components/Modals/TitlePageModal';
import { ExportModal } from './components/Modals/ExportModal';
import { CheatsheetModal } from './components/Modals/CheatsheetModal';
import { AuthModal } from './components/Modals/AuthModal';
import { parseMarkdownToDocument } from './core/parser';
import { lintDocument } from './core/gostLinter';
import { autoFixDocumentMarkdown } from './core/gostFormatter';
import { generateDocxDocument, downloadDocx } from './core/docxExporter';
import { DEFAULT_MARKDOWN } from './data/defaultDocument';
import { DEFAULT_TITLE_PAGE } from './core/titlePageParser';
import {
  TitlePageConfig,
  DocumentSettings,
  ProjectAssetItem,
} from './types/document';
import { useAuth } from './context/AuthContext';
import {
  apiCreateProject,
  apiDownloadGeneratedFile,
  apiExportProject,
  apiGetProject,
  apiImportGuestDraft,
  apiListProjects,
  apiUpdateProject,
  apiUploadProjectImage,
} from './api/client';
import { Edit3, Eye, Sparkles, CheckCircle2, AlertCircle, UploadCloud, X } from 'lucide-react';

const GUEST_MD_KEY = 'sniudoc_guest_markdown';
const GUEST_TITLE_KEY = 'sniudoc_guest_title_config';

export const App: React.FC = () => {
  const { user, isAuthenticated, isLoading: authLoading, logout } = useAuth();

  // View & project state
  const [view, setView] = useState<'editor' | 'cabinet'>('editor');
  const [activeProjectId, setActiveProjectId] = useState<string | null>(null);
  const [activeProjectTitle, setActiveProjectTitle] = useState<string | null>(null);
  const [serverAssets, setServerAssets] = useState<ProjectAssetItem[]>([]);
  const [isSavingProject, setIsSavingProject] = useState<boolean>(false);
  const [showImportDraftBanner, setShowImportDraftBanner] = useState<boolean>(false);

  // Document state
  const [markdown, setMarkdown] = useState<string>(() => {
    return localStorage.getItem(GUEST_MD_KEY) || DEFAULT_MARKDOWN;
  });

  const [titleConfig, setTitleConfig] = useState<TitlePageConfig>(() => {
    const saved = localStorage.getItem(GUEST_TITLE_KEY);
    if (!saved) return DEFAULT_TITLE_PAGE;
    try {
      return { ...DEFAULT_TITLE_PAGE, ...JSON.parse(saved) };
    } catch {
      return DEFAULT_TITLE_PAGE;
    }
  });

  const [storedImages, setStoredImages] = useState<StoredImage[]>([]);

  const [settings] = useState<DocumentSettings>({
    standard: 'sto-sgau-2018',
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
    pageNumberPosition: 'bottom-center',
    showPageNumbersOnFirstPage: false,
    strictRussianTypography: true,
  });

  // UI state
  const [activeModal, setActiveModal] = useState<
    'table' | 'image' | 'math' | 'bib' | 'title' | 'export' | 'cheatsheet' | 'auth' | null
  >(null);
  const [isLinterOpen, setIsLinterOpen] = useState<boolean>(false);
  const [activeLineTarget, setActiveLineTarget] = useState<{ line: number; seq: number } | null>(null);
  const [isGeneratingDocx, setIsGeneratingDocx] = useState<boolean>(false);
  const [splitRatio, setSplitRatio] = useState<number>(50);
  const [mobileTab, setMobileTab] = useState<'editor' | 'preview'>('editor');
  const [toast, setToast] = useState<{ message: string; type: 'success' | 'info' | 'error' } | null>(
    null
  );

  const skipNextAutosaveRef = useRef<boolean>(false);
  const insertAtCursorRef = useRef<((snippet: string) => void) | null>(null);

  const notify = useCallback((message: string, type: 'success' | 'info' | 'error' = 'info') => {
    setToast({ message, type });
  }, []);

  useEffect(() => {
    if (!toast) return;
    const timer = setTimeout(() => setToast(null), 3800);
    return () => clearTimeout(timer);
  }, [toast]);

  // Save guest draft to localStorage ONLY when in guest mode
  useEffect(() => {
    if (!isAuthenticated) {
      localStorage.setItem(GUEST_MD_KEY, markdown);
    }
  }, [markdown, isAuthenticated]);

  useEffect(() => {
    if (!isAuthenticated) {
      const serializable = { ...titleConfig, uploadedDocxData: undefined };
      localStorage.setItem(GUEST_TITLE_KEY, JSON.stringify(serializable));
    }
  }, [titleConfig, isAuthenticated]);

  // Refresh only server assets (and optionally uploaded title metadata) without overwriting unsaved markdown
  const refreshProjectAssets = useCallback(
    async (projectId: string, syncTitleMetadata = false) => {
      try {
        const detail = await apiGetProject(projectId);
        setServerAssets(detail.assets);
        if (syncTitleMetadata) {
          const titleAsset = detail.assets.find((a) => a.asset_type === 'title_docx');
          setTitleConfig((prev) => ({
            ...prev,
            useUploadedDocx: detail.use_uploaded_title,
            uploadedFileName: titleAsset?.original_filename || undefined,
            uploadedHtmlPreview: titleAsset?.html_preview || undefined,
            uploadedAssetId: titleAsset?.id || undefined,
            uploadedDocxData: null,
          }));
        }
      } catch (err: any) {
        notify(err.message || 'Не удалось обновить файлы проекта', 'error');
      }
    },
    [notify]
  );

  // Load project from backend
  const loadServerProject = useCallback(
    async (projectId: string, switchToEditor = false) => {
      try {
        const detail = await apiGetProject(projectId);
        skipNextAutosaveRef.current = true;
        setActiveProjectId(detail.id);
        setActiveProjectTitle(detail.title);
        setMarkdown(detail.markdown_content);

        const titleAsset = detail.assets.find((a) => a.asset_type === 'title_docx');
        setTitleConfig({
          ...DEFAULT_TITLE_PAGE,
          ...detail.title_page_config,
          useUploadedDocx: detail.use_uploaded_title,
          uploadedFileName: titleAsset?.original_filename || detail.title_page_config?.uploadedFileName,
          uploadedHtmlPreview: titleAsset?.html_preview || detail.title_page_config?.uploadedHtmlPreview,
          uploadedAssetId: titleAsset?.id,
          uploadedDocxData: null,
        });
        setServerAssets(detail.assets);
        if (switchToEditor) setView('editor');
      } catch (err: any) {
        notify(err.message || 'Не удалось загрузить проект', 'error');
      }
    },
    [notify]
  );

  // Sync user's latest project on initial authenticated mount
  useEffect(() => {
    if (authLoading) return;
    if (!isAuthenticated) {
      setActiveProjectId(null);
      setActiveProjectTitle(null);
      setServerAssets([]);
      return;
    }

    let active = true;
    (async () => {
      try {
        const projects = await apiListProjects();
        if (!active) return;
        if (projects.length > 0) {
          await loadServerProject(projects[0].id);
        } else {
          // Auto-create starter project with student's profile data
          const created = await apiCreateProject({
            title: titleConfig.topic || 'Учебный документ по СТО СГАУ',
            work_type: titleConfig.workType || 'КУРСОВАЯ РАБОТА',
          });
          if (!active) return;
          skipNextAutosaveRef.current = true;
          setActiveProjectId(created.id);
          setActiveProjectTitle(created.title);
          setMarkdown(created.markdown_content);
          setTitleConfig({ ...DEFAULT_TITLE_PAGE, ...created.title_page_config });
          setServerAssets(created.assets);
        }
      } catch {
        // ignore silent bootstrap errors
      }
    })();

    return () => {
      active = false;
    };
  }, [isAuthenticated, authLoading]);

  // Debounced autosave to backend when editing an authenticated project
  useEffect(() => {
    if (!isAuthenticated || !activeProjectId) return;
    if (skipNextAutosaveRef.current) {
      skipNextAutosaveRef.current = false;
      return;
    }

    const timer = setTimeout(async () => {
      setIsSavingProject(true);
      try {
        const derivedTitle = titleConfig.topic?.trim() || activeProjectTitle || 'Учебный документ';
        await apiUpdateProject(activeProjectId, {
          title: derivedTitle.slice(0, 255),
          work_type: titleConfig.workType || 'КУРСОВАЯ РАБОТА',
          markdown_content: markdown,
          title_page_config: titleConfig,
          use_uploaded_title: titleConfig.useUploadedDocx,
        });
        setActiveProjectTitle(derivedTitle.slice(0, 255));
      } catch {
        // silent retry on next edit
      } finally {
        setIsSavingProject(false);
      }
    }, 1100);

    return () => clearTimeout(timer);
  }, [markdown, titleConfig, isAuthenticated, activeProjectId]);

  const flushCurrentProjectSave = async () => {
    if (!isAuthenticated || !activeProjectId) return;
    const derivedTitle = titleConfig.topic?.trim() || activeProjectTitle || 'Учебный документ';
    await apiUpdateProject(activeProjectId, {
      title: derivedTitle.slice(0, 255),
      work_type: titleConfig.workType || 'КУРСОВАЯ РАБОТА',
      markdown_content: markdown,
      title_page_config: titleConfig,
      use_uploaded_title: titleConfig.useUploadedDocx,
    });
  };

  // Parse AST & Lint
  const parseResult = useMemo(() => parseMarkdownToDocument(markdown), [markdown]);
  const lintErrors = useMemo(() => lintDocument(markdown, parseResult), [markdown, parseResult]);

  const handleAutoFix = () => {
    const { newMarkdown, changesCount } = autoFixDocumentMarkdown(markdown);
    setMarkdown(newMarkdown);
    if (changesCount > 0) {
      notify(`Исправлено элементов по СТО СГАУ: ${changesCount}`, 'success');
    } else {
      notify('Оформление списков и заголовков уже соответствует СТО 02068410-004-2018', 'info');
    }
  };

  const handleServerExport = async (format: 'docx' | 'pdf' | 'zip' | 'md_base64') => {
    if (!isAuthenticated || !activeProjectId) return;
    setIsGeneratingDocx(true);
    try {
      await flushCurrentProjectSave();
      const generated = await apiExportProject(activeProjectId, format);
      await apiDownloadGeneratedFile(generated.id, generated.file_name);
      notify(
        `Файл ${generated.file_name} собран, сохранён в Личный кабинет и скачан!`,
        'success'
      );
    } catch (err: any) {
      notify(err.message || 'Ошибка серверной сборки документа', 'error');
    } finally {
      setIsGeneratingDocx(false);
    }
  };

  const handlePrimaryDocxAction = async () => {
    if (isAuthenticated && activeProjectId) {
      await handleServerExport('docx');
      return;
    }

    setIsGeneratingDocx(true);
    try {
      const blob = await generateDocxDocument(parseResult, titleConfig, settings);
      const fileName = titleConfig.topic
        ? `${titleConfig.topic.slice(0, 30).replace(/[^a-zA-Zа-яА-Я0-9]/g, '_')}_СТО_СГАУ.docx`
        : 'документ_СТО_СГАУ.docx';
      downloadDocx(blob, fileName);
      notify('DOCX сформирован и скачан (гостевой режим)', 'success');
    } catch (err: any) {
      notify('Ошибка генерации DOCX: ' + (err.message || 'неизвестная ошибка'), 'error');
    } finally {
      setIsGeneratingDocx(false);
    }
  };

  const handleResetToDefault = () => {
    if (confirm('Восстановить стандартный демонстрационный шаблон СТО СГАУ 02068410-004-2018?')) {
      setMarkdown(DEFAULT_MARKDOWN);
      setTitleConfig(DEFAULT_TITLE_PAGE);
      notify('Шаблон СТО СГАУ восстановлен', 'info');
    }
  };

  const handleInsertSnippet = (snippet: string) => {
    if (insertAtCursorRef.current) {
      insertAtCursorRef.current(snippet);
    } else {
      setMarkdown((prev) => prev + snippet);
    }
  };

  const handleInsertBibEntry = (entrySnippet: string) => {
    setMarkdown((prev) => {
      const bibStartIdx = prev.indexOf(':::bib');
      if (bibStartIdx !== -1) {
        const afterStart = prev.slice(bibStartIdx);
        const closeMatch = afterStart.match(/\n:::/);
        if (closeMatch && closeMatch.index !== undefined) {
          const insertPos = bibStartIdx + closeMatch.index;
          return `${prev.slice(0, insertPos)}\n\n${entrySnippet}${prev.slice(insertPos)}`;
        }
      }
      return `${prev}\n\n:::bib\n${entrySnippet}\n:::\n`;
    });
  };

  const handleDropImageFile = async (file: File): Promise<string | null> => {
    if (!isAuthenticated || !activeProjectId) return null;
    try {
      const cleanName = file.name.replace(/\.[^/.]+$/, '').replace(/[_-]+/g, ' ');
      const asset = await apiUploadProjectImage(activeProjectId, file, cleanName);
      await refreshProjectAssets(activeProjectId);
      notify('Изображение загружено в проект', 'success');
      return `\n![${asset.caption || cleanName}](asset://${asset.id})\n`;
    } catch (err: any) {
      notify(err.message || 'Ошибка загрузки изображения', 'error');
      return null;
    }
  };

  const handleAuthSuccess = () => {
    const guestDraft = localStorage.getItem(GUEST_MD_KEY);
    if (guestDraft && guestDraft.trim() !== DEFAULT_MARKDOWN.trim()) {
      setShowImportDraftBanner(true);
    }
    notify('Вы успешно вошли в личный кабинет', 'success');
  };

  const handleImportGuestDraft = async () => {
    try {
      const guestMd = localStorage.getItem(GUEST_MD_KEY) || markdown;
      const guestCfgRaw = localStorage.getItem(GUEST_TITLE_KEY);
      const guestCfg = guestCfgRaw ? { ...DEFAULT_TITLE_PAGE, ...JSON.parse(guestCfgRaw) } : titleConfig;

      const created = await apiImportGuestDraft({
        title: guestCfg.topic?.slice(0, 120) || 'Импортированный отчет',
        work_type: guestCfg.workType || 'КУРСОВАЯ РАБОТА',
        markdown_content: guestMd,
        title_page_config: guestCfg,
      });
      setShowImportDraftBanner(false);
      await loadServerProject(created.id, true);
      notify('Гостевой черновик перенесен в ваш личный кабинет!', 'success');
    } catch (err: any) {
      notify(err.message || 'Не удалось импортировать черновик', 'error');
    }
  };

  const handleLogout = async () => {
    await logout();
    setActiveProjectId(null);
    setActiveProjectTitle(null);
    setServerAssets([]);
    setShowImportDraftBanner(false);
    setView('editor');
    const savedGuestMd = localStorage.getItem(GUEST_MD_KEY) || DEFAULT_MARKDOWN;
    setMarkdown(savedGuestMd);
    const savedGuestTitleRaw = localStorage.getItem(GUEST_TITLE_KEY);
    if (savedGuestTitleRaw) {
      try {
        setTitleConfig({ ...DEFAULT_TITLE_PAGE, ...JSON.parse(savedGuestTitleRaw) });
      } catch {
        setTitleConfig(DEFAULT_TITLE_PAGE);
      }
    } else {
      setTitleConfig(DEFAULT_TITLE_PAGE);
    }
    notify('Вы вышли из аккаунта', 'info');
  };

  const uploadedTitleAsset = serverAssets.find((a) => a.asset_type === 'title_docx') || null;

  return (
    <div className="flex flex-col h-screen w-screen overflow-hidden bg-canvas font-sans text-ink">
      <Header
        parseResult={parseResult}
        lintErrors={lintErrors}
        titleConfig={titleConfig}
        view={view}
        onChangeView={setView}
        user={user}
        activeProjectTitle={activeProjectTitle}
        isSavingProject={isSavingProject}
        onOpenAuthModal={() => setActiveModal('auth')}
        onLogout={handleLogout}
        onOpenTitleModal={() => setActiveModal('title')}
        onOpenExportModal={() => setActiveModal('export')}
        onOpenLinter={() => setIsLinterOpen(!isLinterOpen)}
        onAutoFix={handleAutoFix}
        onDownloadDocx={handlePrimaryDocxAction}
        onResetToDefault={handleResetToDefault}
        isGeneratingDocx={isGeneratingDocx}
      />

      {/* Optional Guest Draft Import Banner */}
      {showImportDraftBanner && isAuthenticated && (
        <div className="bg-brand-50 border-b border-brand-200 px-4 py-2 flex items-center justify-between gap-3 text-xs shrink-0">
          <div className="flex items-center gap-2 text-brand-900 font-medium">
            <UploadCloud className="w-4 h-4 text-brand-600 shrink-0" />
            <span>Обнаружен гостевой черновик документа. Перенести его в ваш Личный кабинет?</span>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={handleImportGuestDraft}
              className="px-3 py-1 bg-brand-600 hover:bg-brand-700 text-white rounded-lg font-bold transition-colors"
            >
              Перенести в ЛК
            </button>
            <button
              type="button"
              onClick={() => setShowImportDraftBanner(false)}
              className="p-1 text-brand-700 hover:bg-brand-100 rounded-lg"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>
      )}

      {view === 'cabinet' && isAuthenticated ? (
        <CabinetView
          activeProjectId={activeProjectId}
          onOpenProject={(pid) => loadServerProject(pid, true)}
          onNewProjectCreated={(pid) => loadServerProject(pid, true)}
          onProjectDeleted={async (pid) => {
            if (pid !== activeProjectId) return;
            setActiveProjectId(null);
            setActiveProjectTitle(null);
            setServerAssets([]);
            try {
              const remaining = await apiListProjects();
              if (remaining.length > 0) {
                await loadServerProject(remaining[0].id);
                return;
              }
            } catch {
              // ignore list error
            }
            skipNextAutosaveRef.current = true;
            setMarkdown(DEFAULT_MARKDOWN);
            setTitleConfig(DEFAULT_TITLE_PAGE);
          }}
          onLogout={handleLogout}
          onNotify={notify}
        />
      ) : (
        <>
          {/* Mobile Tab Switcher */}
          <div className="md:hidden flex border-b border-line bg-surface shrink-0">
            <button
              type="button"
              onClick={() => setMobileTab('editor')}
              className={`flex-1 py-2 text-xs font-bold flex items-center justify-center gap-1.5 ${
                mobileTab === 'editor'
                  ? 'border-b-2 border-brand-600 text-brand-700 bg-brand-50/40'
                  : 'text-muted'
              }`}
            >
              <Edit3 className="w-3.5 h-3.5" /> Редактор
            </button>
            <button
              type="button"
              onClick={() => setMobileTab('preview')}
              className={`flex-1 py-2 text-xs font-bold flex items-center justify-center gap-1.5 ${
                mobileTab === 'preview'
                  ? 'border-b-2 border-brand-600 text-brand-700 bg-brand-50/40'
                  : 'text-muted'
              }`}
            >
              <Eye className="w-3.5 h-3.5" /> Лист А4
            </button>
          </div>

          {/* Main Split Screen Body */}
          <div className="flex-1 flex overflow-hidden relative">
            <div
              style={{ width: `${splitRatio}%` }}
              className={`editor-pane-container h-full flex flex-col ${
                mobileTab === 'editor' ? 'flex max-md:!w-full' : 'hidden md:flex'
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
                onDropImageFile={isAuthenticated && activeProjectId ? handleDropImageFile : undefined}
                activeLine={activeLineTarget}
                onRegisterInsertAtCursor={(fn) => {
                  insertAtCursorRef.current = fn;
                }}
              />
            </div>

            {/* Split Divider */}
            <div
              className="hidden md:flex w-1.5 bg-line hover:bg-brand-500 transition-colors cursor-col-resize items-center justify-center shrink-0 z-10"
              title="Перетащите для изменения ширины"
              onMouseDown={(e) => {
                const startX = e.clientX;
                const startRatio = splitRatio;
                const onMouseMove = (moveEvent: MouseEvent) => {
                  const delta = moveEvent.clientX - startX;
                  const newRatio = Math.max(
                    28,
                    Math.min(72, startRatio + (delta / window.innerWidth) * 100)
                  );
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
              <div className="w-0.5 h-8 bg-muted/30 rounded-full" />
            </div>

            <div
              style={{ width: `${100 - splitRatio}%` }}
              className={`preview-pane-container h-full flex flex-col ${
                mobileTab === 'preview' ? 'flex max-md:!w-full' : 'hidden md:flex'
              }`}
            >
              <PreviewPane
                parseResult={parseResult}
                titleConfig={titleConfig}
                settings={settings}
              />
            </div>
          </div>
        </>
      )}

      {/* Modals */}
      <AuthModal
        isOpen={activeModal === 'auth'}
        onClose={() => setActiveModal(null)}
        onSuccess={handleAuthSuccess}
      />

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
        activeProjectId={isAuthenticated ? activeProjectId : null}
        serverAssets={serverAssets}
        onAssetsChanged={() => {
          if (activeProjectId) refreshProjectAssets(activeProjectId);
        }}
      />

      <MathModal
        isOpen={activeModal === 'math'}
        onClose={() => setActiveModal(null)}
        onInsert={handleInsertSnippet}
      />

      <BibModal
        isOpen={activeModal === 'bib'}
        onClose={() => setActiveModal(null)}
        onInsert={handleInsertBibEntry}
        isAuthenticated={isAuthenticated}
      />

      <TitlePageModal
        isOpen={activeModal === 'title'}
        onClose={() => setActiveModal(null)}
        config={titleConfig}
        onSave={setTitleConfig}
        activeProjectId={isAuthenticated ? activeProjectId : null}
        uploadedTitleAsset={uploadedTitleAsset}
        onAssetChanged={() => {
          if (activeProjectId) refreshProjectAssets(activeProjectId, true);
        }}
      />

      <ExportModal
        isOpen={activeModal === 'export'}
        onClose={() => setActiveModal(null)}
        isAuthenticated={isAuthenticated}
        activeProjectId={activeProjectId}
        markdown={markdown}
        onClientExportDocx={handlePrimaryDocxAction}
        onServerExport={handleServerExport}
        isExporting={isGeneratingDocx}
        onOpenAuth={() => setActiveModal('auth')}
      />

      <CheatsheetModal
        isOpen={activeModal === 'cheatsheet'}
        onClose={() => setActiveModal(null)}
        onInsertSnippet={handleInsertSnippet}
      />

      <LinterPanel
        isOpen={isLinterOpen}
        onClose={() => setIsLinterOpen(false)}
        errors={lintErrors}
        onAutoFix={handleAutoFix}
        onSelectLine={(line) => {
          setActiveLineTarget((prev) => ({ line, seq: (prev?.seq || 0) + 1 }));
          setMobileTab('editor');
        }}
      />

      {/* Toast Notification */}
      {toast && (
        <div className="fixed bottom-6 left-1/2 -translate-x-1/2 z-50 bg-ink text-white shadow-float px-4 py-2.5 rounded-full flex items-center gap-2 text-xs font-semibold animate-slideUp">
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
