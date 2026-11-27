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
  LintMessage,
} from './types/document';
import { useAuth } from './context/AuthContext';
import {
  ApiError,
  apiAutofixDocument,
  apiCreateProject,
  apiDownloadGeneratedFile,
  apiExportProject,
  apiGetProject,
  apiImportGuestDraft,
  apiLintDocument,
  apiListProjects,
  apiUpdateProject,
  apiUpdateProjectKeepalive,
  apiUploadProjectImage,
} from './api/client';
import { Edit3, Eye, Sparkles, CheckCircle2, AlertCircle, UploadCloud, X } from 'lucide-react';

const GUEST_MD_KEY = 'sniudoc_guest_markdown';
const GUEST_TITLE_KEY = 'sniudoc_guest_title_config';
const THEME_KEY = 'sniudoc_theme';

function getInitialTheme(): 'light' | 'dark' {
  try {
    const saved = localStorage.getItem(THEME_KEY);
    if (saved === 'light' || saved === 'dark') return saved;
    if (typeof window !== 'undefined' && window.matchMedia?.('(prefers-color-scheme: dark)').matches) {
      return 'dark';
    }
  } catch {
    // ignore storage errors
  }
  return 'light';
}

// Undo/redo: at most 100 snapshots; continuous typing is merged into one step
// until there is a pause longer than TYPING_COALESCE_MS.
const HISTORY_LIMIT = 100;
const TYPING_COALESCE_MS = 800;

function asText(value: unknown): string {
  if (typeof value === 'string') return value;
  if (value == null) return '';
  return String(value);
}

function readStoredGuestTitleConfig(fallback: TitlePageConfig = DEFAULT_TITLE_PAGE): TitlePageConfig {
  const saved = localStorage.getItem(GUEST_TITLE_KEY);
  if (!saved) return fallback;
  try {
    return { ...DEFAULT_TITLE_PAGE, ...JSON.parse(saved) };
  } catch {
    return fallback;
  }
}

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

  const [titleConfig, setTitleConfig] = useState<TitlePageConfig>(() =>
    readStoredGuestTitleConfig(DEFAULT_TITLE_PAGE)
  );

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
  const [autosaveConflict, setAutosaveConflict] = useState<boolean>(false);
  const [serverLintErrors, setServerLintErrors] = useState<LintMessage[] | null>(null);
  const [theme, setTheme] = useState<'light' | 'dark'>(() => getInitialTheme());

  useEffect(() => {
    document.documentElement.classList.toggle('dark', theme === 'dark');
    try {
      localStorage.setItem(THEME_KEY, theme);
    } catch {
      // ignore storage errors
    }
  }, [theme]);

  const toggleTheme = useCallback(() => {
    setTheme((prev) => (prev === 'dark' ? 'light' : 'dark'));
  }, []);

  const skipNextAutosaveRef = useRef<boolean>(false);
  const insertAtCursorRef = useRef<((snippet: string) => void) | null>(null);
  const projectUpdatedAtRef = useRef<Map<string, string>>(new Map());
  const autosaveHaltedRef = useRef<boolean>(false);
  const autosaveErrorNotifiedRef = useRef<boolean>(false);
  const conflictNotifiedRef = useRef<boolean>(false);
  const wasAuthenticatedRef = useRef<boolean>(false);
  const manualLogoutRef = useRef<boolean>(false);
  const lintSequenceRef = useRef<number>(0);
  const quotaNotifiedRef = useRef<boolean>(false);
  const autoFixInFlightRef = useRef<boolean>(false);
  const lastKeepaliveAtRef = useRef<number>(0);
  const lastKeepaliveMarkdownRef = useRef<Map<string, string>>(new Map());
  const saveQueueRef = useRef<Promise<void>>(Promise.resolve());

  // Always-fresh values for unload handlers (registered once, not per keystroke).
  const markdownRef = useRef(markdown);
  const titleConfigRef = useRef(titleConfig);
  const activeProjectTitleRef = useRef(activeProjectTitle);
  const activeProjectIdRef = useRef(activeProjectId);
  markdownRef.current = markdown;
  titleConfigRef.current = titleConfig;
  activeProjectTitleRef.current = activeProjectTitle;
  activeProjectIdRef.current = activeProjectId;

  // ---------------------------------------------------------------------------
  // Markdown undo/redo history (owned here because App owns the markdown state).
  // Ref-based so handlers never see stale snapshots and do not re-subscribe.
  // ---------------------------------------------------------------------------
  const historyRef = useRef<{ past: string[]; future: string[] }>({ past: [], future: [] });
  const [historyFlags, setHistoryFlags] = useState<{ canUndo: boolean; canRedo: boolean }>({
    canUndo: false,
    canRedo: false,
  });
  const lastTypingAtRef = useRef<number>(0);
  const typingBurstOpenRef = useRef<boolean>(false);

  const refreshHistoryFlags = useCallback(() => {
    setHistoryFlags({
      canUndo: historyRef.current.past.length > 0,
      canRedo: historyRef.current.future.length > 0,
    });
  }, []);

  const resetHistory = useCallback(() => {
    historyRef.current = { past: [], future: [] };
    lastTypingAtRef.current = 0;
    typingBurstOpenRef.current = false;
    refreshHistoryFlags();
  }, [refreshHistoryFlags]);

  const pushHistorySnapshot = useCallback(
    (snapshot: string) => {
      const history = historyRef.current;
      if (history.past[history.past.length - 1] === snapshot) return;
      history.past.push(snapshot);
      if (history.past.length > HISTORY_LIMIT) {
        history.past.splice(0, history.past.length - HISTORY_LIMIT);
      }
      // A new edit invalidates the redo branch, like in Word.
      history.future = [];
      refreshHistoryFlags();
    },
    [refreshHistoryFlags]
  );

  // Writes the document without touching history (used when a snapshot is
  // pushed separately or when the document is replaced from outside).
  const replaceMarkdown = useCallback((next: string) => {
    markdownRef.current = next;
    setMarkdown(next);
  }, []);

  // Regular editor input (typing/paste/backspace). Coalesced into bursts so a
  // continuous keystroke run becomes a single undo step.
  const handleMarkdownChange = useCallback(
    (next: string, options?: { coalesce?: boolean }) => {
      const previous = markdownRef.current;
      if (next === previous) return;

      const coalesce = options?.coalesce === true;
      const now = Date.now();
      const continuesBurst =
        coalesce &&
        typingBurstOpenRef.current &&
        now - lastTypingAtRef.current <= TYPING_COALESCE_MS;

      if (!continuesBurst) {
        pushHistorySnapshot(previous);
      }

      typingBurstOpenRef.current = coalesce;
      lastTypingAtRef.current = now;
      replaceMarkdown(next);
    },
    [pushHistorySnapshot, replaceMarkdown]
  );

  // Atomic action (autofix, snippet, image drop, bibliography, reset). Always
  // starts a new undo step so undo reverts the whole action at once.
  const applyActionMarkdown = useCallback(
    (next: string) => {
      const previous = markdownRef.current;
      if (next === previous) return;
      pushHistorySnapshot(previous);
      typingBurstOpenRef.current = false;
      lastTypingAtRef.current = 0;
      replaceMarkdown(next);
    },
    [pushHistorySnapshot, replaceMarkdown]
  );

  const handleUndo = useCallback((): boolean => {
    const history = historyRef.current;
    const previous = history.past.pop();
    if (previous === undefined) return false;

    history.future.push(markdownRef.current);
    if (history.future.length > HISTORY_LIMIT) {
      history.future.splice(0, history.future.length - HISTORY_LIMIT);
    }
    typingBurstOpenRef.current = false;
    lastTypingAtRef.current = 0;
    replaceMarkdown(previous);
    refreshHistoryFlags();
    return true;
  }, [refreshHistoryFlags, replaceMarkdown]);

  const handleRedo = useCallback((): boolean => {
    const history = historyRef.current;
    const next = history.future.pop();
    if (next === undefined) return false;

    history.past.push(markdownRef.current);
    if (history.past.length > HISTORY_LIMIT) {
      history.past.splice(0, history.past.length - HISTORY_LIMIT);
    }
    typingBurstOpenRef.current = false;
    lastTypingAtRef.current = 0;
    replaceMarkdown(next);
    refreshHistoryFlags();
    return true;
  }, [refreshHistoryFlags, replaceMarkdown]);

  const notify = useCallback((message: string, type: 'success' | 'info' | 'error' = 'info') => {
    setToast({ message, type });
  }, []);

  useEffect(() => {
    if (!toast) return;
    const timer = setTimeout(() => setToast(null), 3800);
    return () => clearTimeout(timer);
  }, [toast]);

  const safeSetGuestStorage = useCallback(
    (key: string, value: string) => {
      try {
        localStorage.setItem(key, value);
      } catch (err: any) {
        if (quotaNotifiedRef.current) return;
        quotaNotifiedRef.current = true;
        const isQuota =
          err?.name === 'QuotaExceededError' ||
          err?.name === 'NS_ERROR_DOM_QUOTA_REACHED' ||
          err?.code === 22 ||
          err?.code === 1014;
        notify(
          isQuota
            ? 'Не удалось сохранить черновик: превышен лимит хранилища браузера. Уменьшите количество вставленных изображений.'
            : 'Не удалось сохранить черновик в хранилище браузера.',
          'error'
        );
      }
    },
    [notify]
  );

  // Save guest draft to localStorage ONLY when genuinely in guest mode
  // (never overwrite guest storage while transitioning down from an expired session).
  useEffect(() => {
    if (!authLoading && !isAuthenticated && !wasAuthenticatedRef.current) {
      safeSetGuestStorage(GUEST_MD_KEY, markdown);
    }
  }, [markdown, isAuthenticated, authLoading, safeSetGuestStorage]);

  useEffect(() => {
    if (!authLoading && !isAuthenticated && !wasAuthenticatedRef.current) {
      const serializable = { ...titleConfig, uploadedDocxData: undefined };
      safeSetGuestStorage(GUEST_TITLE_KEY, JSON.stringify(serializable));
    }
  }, [titleConfig, isAuthenticated, authLoading, safeSetGuestStorage]);

  // Serializes PATCH requests so a manual flush (export/logout) and a debounced
  // autosave never race each other with the same expected_updated_at value.
  // The project id and snapshot are captured when the save is enqueued, so a
  // late request can never write the newly opened project's text into the old one.
  const performProjectSave = useCallback(
    async (
      projectId: string,
      markdownSnapshot: string,
      titleSnapshot: TitlePageConfig,
      derivedTitle: string
    ) => {
      const updated = await apiUpdateProject(projectId, {
        title: derivedTitle.slice(0, 255),
        work_type: asText(titleSnapshot.workType) || 'КУРСОВАЯ РАБОТА',
        markdown_content: markdownSnapshot,
        title_page_config: titleSnapshot,
        use_uploaded_title: !!titleSnapshot.useUploadedDocx,
        expected_updated_at: projectUpdatedAtRef.current.get(projectId),
      });

      if (updated?.updated_at) {
        projectUpdatedAtRef.current.set(projectId, updated.updated_at);
      }

      // Only the currently open project updates header/status UI state.
      if (projectId === activeProjectIdRef.current) {
        setActiveProjectTitle(derivedTitle.slice(0, 255));
        autosaveErrorNotifiedRef.current = false;
      }
    },
    []
  );

  const enqueueProjectSave = useCallback((): Promise<void> => {
    const projectId = activeProjectId;
    if (!projectId) return Promise.resolve();

    const cfg = titleConfigRef.current;
    const markdownSnapshot = markdownRef.current;
    const derivedTitle =
      asText(cfg.topic).trim() || activeProjectTitleRef.current || 'Учебный документ';

    const run = saveQueueRef.current
      .catch(() => {})
      .then(() => performProjectSave(projectId, markdownSnapshot, cfg, derivedTitle));
    saveQueueRef.current = run.catch(() => {});
    return run;
  }, [activeProjectId, performProjectSave]);

  // Refresh only server assets (and optionally uploaded title metadata) without overwriting unsaved markdown
  const refreshProjectAssets = useCallback(
    async (projectId: string, syncTitleMetadata = false) => {
      try {
        const detail = await apiGetProject(projectId);
        // Sync expected_updated_at whenever server endpoints (like title-docx upload/delete)
        // mutate project metadata, preventing a false single-tab 409 on the next autosave.
        projectUpdatedAtRef.current.set(detail.id, detail.updated_at);
        lastKeepaliveMarkdownRef.current.delete(detail.id);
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
        projectUpdatedAtRef.current.set(detail.id, detail.updated_at);
        lastKeepaliveMarkdownRef.current.delete(detail.id);
        autosaveHaltedRef.current = false;
        autosaveErrorNotifiedRef.current = false;
        conflictNotifiedRef.current = false;
        setAutosaveConflict(false);
        setActiveProjectId(detail.id);
        setActiveProjectTitle(detail.title);
        replaceMarkdown(detail.markdown_content);
        resetHistory();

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
    [notify, replaceMarkdown, resetHistory]
  );

  // Sync user's latest project on initial authenticated mount, and cleanly restore guest draft on logout/expiry.
  useEffect(() => {
    if (authLoading) return;
    if (!isAuthenticated) {
      const lostSession = wasAuthenticatedRef.current;
      wasAuthenticatedRef.current = false;

      lastKeepaliveMarkdownRef.current.clear();
      autosaveHaltedRef.current = false;
      autosaveErrorNotifiedRef.current = false;
      conflictNotifiedRef.current = false;
      setAutosaveConflict(false);
      setActiveProjectId(null);
      setActiveProjectTitle(null);
      setServerAssets([]);
      setShowImportDraftBanner(false);
      setView('editor');

      if (lostSession) {
        replaceMarkdown(localStorage.getItem(GUEST_MD_KEY) || DEFAULT_MARKDOWN);
        resetHistory();
        setTitleConfig(readStoredGuestTitleConfig(DEFAULT_TITLE_PAGE));
        const isManual = manualLogoutRef.current;
        manualLogoutRef.current = false;
        notify(
          isManual
            ? 'Вы вышли из аккаунта'
            : 'Сессия истекла — выполнен переход в гостевой режим',
          'info'
        );
      }
      return;
    }

    wasAuthenticatedRef.current = true;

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
            title: asText(titleConfig.topic) || 'Учебный документ по СТО СГАУ',
            work_type: asText(titleConfig.workType) || 'КУРСОВАЯ РАБОТА',
          });
          if (!active) return;
          skipNextAutosaveRef.current = true;
          projectUpdatedAtRef.current.set(created.id, created.updated_at);
          autosaveHaltedRef.current = false;
          autosaveErrorNotifiedRef.current = false;
          conflictNotifiedRef.current = false;
          setAutosaveConflict(false);
          setActiveProjectId(created.id);
          setActiveProjectTitle(created.title);
          replaceMarkdown(created.markdown_content);
          resetHistory();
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
    if (autosaveHaltedRef.current) return;
    if (skipNextAutosaveRef.current) {
      skipNextAutosaveRef.current = false;
      return;
    }

    const timer = setTimeout(async () => {
      if (autosaveHaltedRef.current) return;
      setIsSavingProject(true);
      try {
        await enqueueProjectSave();
      } catch (err: any) {
        // Ignore stale saves from a project the user has already left.
        if (activeProjectIdRef.current !== activeProjectId) return;

        if (err instanceof ApiError && err.status === 409) {
          const keepaliveMarkdown = lastKeepaliveMarkdownRef.current.get(activeProjectId);

          // Our own keepalive PATCH may have won the race while the tab was hidden.
          // In that case refresh the timestamp and retry once instead of scaring
          // the user with a false "changed in another tab" warning.
          if (keepaliveMarkdown !== undefined) {
            try {
              const latest = await apiGetProject(activeProjectId);
              if (latest.markdown_content === keepaliveMarkdown) {
                projectUpdatedAtRef.current.set(activeProjectId, latest.updated_at);
                lastKeepaliveMarkdownRef.current.delete(activeProjectId);

                if (latest.markdown_content === markdownRef.current) {
                  autosaveErrorNotifiedRef.current = false;
                  return;
                }

                try {
                  await enqueueProjectSave();
                } catch (retryErr: any) {
                  if (!autosaveErrorNotifiedRef.current) {
                    autosaveErrorNotifiedRef.current = true;
                    notify(retryErr?.message || 'Не удалось сохранить проект', 'error');
                  }
                }
                return;
              }
            } catch {
              // Fall through to the regular conflict handling below.
            }
          }

          // Another tab has already saved a newer version. Keep local edits
          // visible and stop autosaving until the conflict is resolved.
          autosaveHaltedRef.current = true;
          setAutosaveConflict(true);
          if (!conflictNotifiedRef.current) {
            conflictNotifiedRef.current = true;
            notify(
              'Проект изменён в другой вкладке. Автосохранение остановлено — выберите действие на панели сверху.',
              'error'
            );
          }
        } else if (!autosaveErrorNotifiedRef.current) {
          autosaveErrorNotifiedRef.current = true;
          notify(err?.message || 'Не удалось сохранить проект', 'error');
        }
      } finally {
        setIsSavingProject(false);
      }
    }, 1100);

    return () => clearTimeout(timer);
  }, [markdown, titleConfig, isAuthenticated, activeProjectId, notify, enqueueProjectSave]);

  const flushCurrentProjectSave = async () => {
    await enqueueProjectSave();
  };

  // Best-effort save when the tab is closed or hidden. Uses keepalive fetch
  // without waiting for token refresh; browsers may drop oversized payloads.
  const flushProjectOnUnload = useCallback(() => {
    if (!isAuthenticated || !activeProjectId) return;
    if (autosaveHaltedRef.current) return;

    const now = Date.now();
    if (now - lastKeepaliveAtRef.current < 1500) return;
    lastKeepaliveAtRef.current = now;

    const cfg = titleConfigRef.current;
    const topic = asText(cfg.topic);
    const workType = asText(cfg.workType);
    const derivedTitle = (
      topic.trim() ||
      activeProjectTitleRef.current ||
      'Учебный документ'
    ).slice(0, 255);

    const markdownSnapshot = markdownRef.current;
    lastKeepaliveMarkdownRef.current.set(activeProjectId, markdownSnapshot);

    void apiUpdateProjectKeepalive(activeProjectId, {
      title: derivedTitle,
      work_type: workType || 'КУРСОВАЯ РАБОТА',
      markdown_content: markdownSnapshot,
      title_page_config: cfg,
      use_uploaded_title: !!cfg.useUploadedDocx,
      expected_updated_at: projectUpdatedAtRef.current.get(activeProjectId),
    }).then((detail) => {
      if (detail?.updated_at) {
        projectUpdatedAtRef.current.set(activeProjectId, detail.updated_at);
      }
      // The keepalive attempt is finished (success or failure). Do not leave a
      // marker that could trigger a false 409 recovery for a later save.
      if (lastKeepaliveMarkdownRef.current.get(activeProjectId) === markdownSnapshot) {
        lastKeepaliveMarkdownRef.current.delete(activeProjectId);
      }
    });
  }, [isAuthenticated, activeProjectId]);

  useEffect(() => {
    const handleBeforeUnload = () => flushProjectOnUnload();
    const handleVisibilityChange = () => {
      if (document.visibilityState === 'hidden') flushProjectOnUnload();
    };

    window.addEventListener('beforeunload', handleBeforeUnload);
    document.addEventListener('visibilitychange', handleVisibilityChange);
    return () => {
      window.removeEventListener('beforeunload', handleBeforeUnload);
      document.removeEventListener('visibilitychange', handleVisibilityChange);
    };
  }, [flushProjectOnUnload]);

  // Parse AST & Lint
  const parseResult = useMemo(() => parseMarkdownToDocument(markdown), [markdown]);
  const localLintErrors = useMemo(
    () => lintDocument(markdown, parseResult),
    [markdown, parseResult]
  );

  // For authenticated users the backend linter is authoritative. Debounce to
  // avoid a request per keystroke and ignore stale responses.
  useEffect(() => {
    const sequence = ++lintSequenceRef.current;

    if (!isAuthenticated || !markdown.trim()) {
      setServerLintErrors(null);
      return;
    }

    // Show local results immediately while the server request is pending.
    setServerLintErrors(null);

    const timer = setTimeout(() => {
      apiLintDocument(markdown)
        .then((result) => {
          if (sequence !== lintSequenceRef.current) return;
          setServerLintErrors(Array.isArray(result.issues) ? result.issues : []);
        })
        .catch(() => {
          if (sequence !== lintSequenceRef.current) return;
          setServerLintErrors(null);
        });
    }, 800);

    return () => clearTimeout(timer);
  }, [markdown, isAuthenticated]);

  const lintErrors = serverLintErrors ?? localLintErrors;
  const lintSource: 'server' | 'local' = serverLintErrors ? 'server' : 'local';

  const handleAutoFix = async () => {
    if (autoFixInFlightRef.current) return;
    autoFixInFlightRef.current = true;
    const baseMarkdown = markdown;

    try {
      if (isAuthenticated && baseMarkdown.trim()) {
        try {
          const result = await apiAutofixDocument(baseMarkdown);
          if (markdownRef.current !== baseMarkdown) {
            notify(
              'Документ изменён во время автоисправления — серверный результат не применён.',
              'info'
            );
            return;
          }
          applyActionMarkdown(result.new_markdown);
          notify(
            result.changes_count > 0
              ? `Исправлено элементов по СТО СГАУ: ${result.changes_count}`
              : 'Оформление списков и заголовков уже соответствует СТО 02068410-004-2018',
            result.changes_count > 0 ? 'success' : 'info'
          );
          return;
        } catch {
          // Fall back to the local formatter below; never block the UI.
        }
      }

      const { newMarkdown, changesCount } = autoFixDocumentMarkdown(baseMarkdown);
      if (markdownRef.current !== baseMarkdown) {
        notify('Документ изменён во время автоисправления — результат не применён.', 'info');
        return;
      }
      applyActionMarkdown(newMarkdown);
      if (changesCount > 0) {
        notify(`Исправлено элементов по СТО СГАУ: ${changesCount}`, 'success');
      } else {
        notify('Оформление списков и заголовков уже соответствует СТО 02068410-004-2018', 'info');
      }
    } finally {
      autoFixInFlightRef.current = false;
    }
  };

  const handleOverwriteConflictWithLocal = async () => {
    if (!isAuthenticated || !activeProjectId) return;
    setIsSavingProject(true);
    try {
      const latest = await apiGetProject(activeProjectId);
      projectUpdatedAtRef.current.set(latest.id, latest.updated_at);
      lastKeepaliveMarkdownRef.current.delete(latest.id);
      autosaveHaltedRef.current = false;
      autosaveErrorNotifiedRef.current = false;
      conflictNotifiedRef.current = false;
      setAutosaveConflict(false);
      await enqueueProjectSave();
      notify('Локальные правки сохранены поверх версии сервера', 'success');
    } catch (err: any) {
      autosaveHaltedRef.current = true;
      setAutosaveConflict(true);
      notify(err?.message || 'Не удалось перезаписать версию проекта', 'error');
    } finally {
      setIsSavingProject(false);
    }
  };

  const handleServerExport = async (format: 'docx' | 'pdf' | 'zip' | 'md_base64') => {
    if (!isAuthenticated || !activeProjectId) return;
    if (autosaveHaltedRef.current) {
      notify('Сначала разрешите конфликт версий на верхней панели.', 'error');
      return;
    }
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

    const guestUploadedTitleWarning = !isAuthenticated && !!titleConfig.useUploadedDocx;
    if (guestUploadedTitleWarning) {
      notify(
        'В гостевом режиме загруженный DOCX-титульник не вклеивается — будет использован шаблон. Войдите в личный кабинет для склейки.',
        'info'
      );
    }

    setIsGeneratingDocx(true);
    try {
      const blob = await generateDocxDocument(parseResult, titleConfig, settings);
      const fileTopic = asText(titleConfig.topic);
      const fileName = fileTopic
        ? `${fileTopic.slice(0, 30).replace(/[^a-zA-Zа-яА-Я0-9]/g, '_')}_СТО_СГАУ.docx`
        : 'документ_СТО_СГАУ.docx';
      downloadDocx(blob, fileName);
      if (!guestUploadedTitleWarning) {
        notify('DOCX сформирован и скачан (гостевой режим)', 'success');
      }
    } catch (err: any) {
      notify('Ошибка генерации DOCX: ' + (err.message || 'неизвестная ошибка'), 'error');
    } finally {
      setIsGeneratingDocx(false);
    }
  };

  const handleResetToDefault = () => {
    if (confirm('Восстановить стандартный демонстрационный шаблон СТО СГАУ 02068410-004-2018?')) {
      applyActionMarkdown(DEFAULT_MARKDOWN);
      setTitleConfig(DEFAULT_TITLE_PAGE);
      notify('Шаблон СТО СГАУ восстановлен', 'info');
    }
  };

  const handleInsertSnippet = (snippet: string) => {
    if (insertAtCursorRef.current) {
      insertAtCursorRef.current(snippet);
    } else {
      applyActionMarkdown(markdownRef.current + snippet);
    }
  };

  const handleInsertBibEntry = (entrySnippet: string) => {
    const prev = markdownRef.current;
    const bibStartIdx = prev.indexOf(':::bib');
    if (bibStartIdx !== -1) {
      const afterStart = prev.slice(bibStartIdx);
      const closeMatch = afterStart.match(/\n:::/);
      if (closeMatch && closeMatch.index !== undefined) {
        const insertPos = bibStartIdx + closeMatch.index;
        applyActionMarkdown(
          `${prev.slice(0, insertPos)}\n\n${entrySnippet}${prev.slice(insertPos)}`
        );
        return;
      }
    }
    applyActionMarkdown(`${prev}\n\n:::bib\n${entrySnippet}\n:::\n`);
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
      const guestCfg = readStoredGuestTitleConfig(titleConfig);
      const hadUploadedTitle = !!guestCfg.useUploadedDocx;

      const created = await apiImportGuestDraft({
        title: asText(guestCfg.topic).slice(0, 120) || 'Импортированный отчет',
        work_type: asText(guestCfg.workType) || 'КУРСОВАЯ РАБОТА',
        markdown_content: guestMd,
        title_page_config: guestCfg,
      });
      setShowImportDraftBanner(false);
      await loadServerProject(created.id, true);
      notify(
        hadUploadedTitle
          ? 'Гостевой черновик перенесён в личный кабинет. Загруженный DOCX-титульник не переносится — загрузите его заново после входа.'
          : 'Гостевой черновик перенесен в ваш личный кабинет!',
        hadUploadedTitle ? 'info' : 'success'
      );
    } catch (err: any) {
      notify(err.message || 'Не удалось импортировать черновик', 'error');
    }
  };

  const handleLogout = async () => {
    if (isAuthenticated && activeProjectId && !autosaveHaltedRef.current) {
      try {
        await flushCurrentProjectSave();
      } catch {
        // Best effort: logout must still work if the save fails.
      }
    }
    manualLogoutRef.current = true;
    await logout();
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
        theme={theme}
        onToggleTheme={toggleTheme}
      />

      {/* Persistent Version Conflict Recovery Banner */}
      {autosaveConflict && isAuthenticated && activeProjectId && (
        <div className="bg-rose-50 dark:bg-rose-950/50 border-b border-rose-200 dark:border-rose-800 px-4 py-2 flex flex-wrap items-center justify-between gap-3 text-xs shrink-0">
          <div className="flex items-center gap-2 text-rose-900 dark:text-rose-200 font-medium">
            <AlertCircle className="w-4 h-4 text-rose-600 dark:text-rose-400 shrink-0" />
            <span>
              Проект изменён в другой вкладке. Автосохранение остановлено, чтобы не затереть чужие правки.
            </span>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => loadServerProject(activeProjectId, false)}
              className="px-3 py-1 bg-surface hover:bg-rose-100 dark:hover:bg-rose-950 text-rose-900 dark:text-rose-200 border border-rose-300 dark:border-rose-700 rounded-lg font-bold transition-colors"
            >
              Загрузить с сервера
            </button>
            <button
              type="button"
              onClick={handleOverwriteConflictWithLocal}
              className="px-3 py-1 bg-rose-600 hover:bg-rose-700 text-white rounded-lg font-bold transition-colors"
            >
              Сохранить мои правки поверх
            </button>
          </div>
        </div>
      )}

      {/* Optional Guest Draft Import Banner */}
      {showImportDraftBanner && isAuthenticated && (
        <div className="bg-brand-50 dark:bg-brand-950/50 border-b border-brand-200 dark:border-brand-800 px-4 py-2 flex items-center justify-between gap-3 text-xs shrink-0">
          <div className="flex items-center gap-2 text-brand-900 dark:text-brand-200 font-medium">
            <UploadCloud className="w-4 h-4 text-brand-600 dark:text-brand-400 shrink-0" />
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
              className="p-1 text-brand-700 dark:text-brand-300 hover:bg-brand-100 dark:hover:bg-brand-900/50 rounded-lg"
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
            projectUpdatedAtRef.current.delete(pid);
            autosaveHaltedRef.current = false;
            autosaveErrorNotifiedRef.current = false;
            conflictNotifiedRef.current = false;
            replaceMarkdown(DEFAULT_MARKDOWN);
            resetHistory();
            setAutosaveConflict(false);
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
                  ? 'border-b-2 border-brand-600 text-brand-700 dark:text-brand-300 bg-brand-50/40 dark:bg-brand-950/40'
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
                  ? 'border-b-2 border-brand-600 text-brand-700 dark:text-brand-300 bg-brand-50/40 dark:bg-brand-950/40'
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
                onChange={handleMarkdownChange}
                onUndo={handleUndo}
                onRedo={handleRedo}
                canUndo={historyFlags.canUndo}
                canRedo={historyFlags.canRedo}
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
        source={lintSource}
        onSelectLine={(line) => {
          setActiveLineTarget((prev) => ({ line, seq: (prev?.seq || 0) + 1 }));
          setMobileTab('editor');
        }}
      />

      {/* Toast Notification */}
      {toast && (
        <div className="fixed bottom-6 left-1/2 -translate-x-1/2 z-50 bg-ink text-canvas shadow-float px-4 py-2.5 rounded-full flex items-center gap-2 text-xs font-semibold animate-slideUp">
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
