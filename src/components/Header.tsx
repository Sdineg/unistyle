import React from 'react';
import {
  FileText,
  Download,
  Share2,
  Wand2,
  AlertCircle,
  CheckCircle2,
  GraduationCap,
  RotateCcw,
  LogIn,
  LogOut,
  ArrowLeft,
  Loader2,
  Sun,
  Moon,
} from 'lucide-react';
import { ParseResult } from '../core/parser';
import { formatShortUserDisplayName } from '../core/personName';
import { LintMessage, TitlePageConfig, UserProfile } from '../types/document';

interface HeaderProps {
  parseResult: ParseResult;
  lintErrors: LintMessage[];
  titleConfig: TitlePageConfig;
  view: 'editor' | 'cabinet';
  onChangeView: (v: 'editor' | 'cabinet') => void;
  user: UserProfile | null;
  activeProjectTitle: string | null;
  isSavingProject: boolean;
  onOpenAuthModal: () => void;
  onLogout: () => void;
  onOpenTitleModal: () => void;
  onOpenExportModal: () => void;
  onOpenLinter: () => void;
  onAutoFix: () => void;
  onDownloadDocx: () => void;
  onResetToDefault: () => void;
  isGeneratingDocx: boolean;
  theme: 'light' | 'dark';
  onToggleTheme: () => void;
}

export const Header: React.FC<HeaderProps> = ({
  parseResult,
  lintErrors,
  titleConfig,
  view,
  onChangeView,
  user,
  activeProjectTitle,
  isSavingProject,
  onOpenAuthModal,
  onLogout,
  onOpenTitleModal,
  onOpenExportModal,
  onOpenLinter,
  onAutoFix,
  onDownloadDocx,
  onResetToDefault,
  isGeneratingDocx,
  theme,
  onToggleTheme,
}) => {
  const errorCount = lintErrors.filter((e) => e.severity === 'error').length;
  const warnCount = lintErrors.filter((e) => e.severity === 'warning').length;

  return (
    <header className="h-14 border-b border-line bg-surface/95 backdrop-blur-md px-3 sm:px-5 flex items-center justify-between gap-3 shrink-0 select-none z-30">
      {/* Left: Brand & Back-to-editor action when in Cabinet */}
      <div className="flex items-center gap-3 min-w-0">
        <button
          type="button"
          onClick={() => onChangeView('editor')}
          title={view === 'cabinet' ? 'Перейти в редактор' : undefined}
          className="flex items-center gap-2.5 shrink-0 text-left hover:opacity-90 transition-opacity"
        >
          <div className="w-9 h-9 rounded-xl bg-brand-600 text-white flex items-center justify-center shadow-sm">
            <FileText className="w-4 h-4" />
          </div>
          <div className="hidden sm:block">
            <div className="flex items-center gap-1.5">
              <span className="text-sm font-extrabold text-ink tracking-tight">СниуДок</span>
              <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-brand-50 dark:bg-brand-950/60 text-brand-700 dark:text-brand-300 border border-brand-200 dark:border-brand-800">
                СТО СГАУ 02068410-004-2018
              </span>
            </div>
            <div className="text-[11px] text-muted truncate max-w-[240px]">
              {activeProjectTitle
                ? `${activeProjectTitle}${isSavingProject ? ' • сохранение...' : ''}`
                : 'Гостевая песочница'}
            </div>
          </div>
        </button>

        {view === 'cabinet' && (
          <button
            type="button"
            onClick={() => onChangeView('editor')}
            className="px-2.5 py-1.5 rounded-xl bg-subtle hover:bg-line/70 text-xs font-semibold text-ink border border-line flex items-center gap-1.5 transition-colors shrink-0"
          >
            <ArrowLeft className="w-3.5 h-3.5 text-brand-600" />
            <span>К редактору</span>
          </button>
        )}
      </div>

      {/* Center: Compact Linter & Stats Pill (Editor view) */}
      {view === 'editor' && (
        <div className="hidden xl:flex items-center gap-3 bg-canvas border border-line px-3 py-1 rounded-full text-xs">
          <button
            type="button"
            onClick={onOpenLinter}
            className={`flex items-center gap-1.5 px-2.5 py-0.5 rounded-full font-semibold transition-colors ${
              errorCount > 0
                ? 'bg-rose-50 dark:bg-rose-950/60 text-rose-700 dark:text-rose-300 border border-rose-200 dark:border-rose-800 hover:bg-rose-100 dark:hover:bg-rose-950'
                : warnCount > 0
                ? 'bg-amber-50 dark:bg-amber-950/60 text-amber-800 dark:text-amber-300 border border-amber-200 dark:border-amber-800 hover:bg-amber-100 dark:hover:bg-amber-950'
                : 'bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800 hover:bg-emerald-100 dark:hover:bg-emerald-950'
            }`}
          >
            {errorCount > 0 ? (
              <AlertCircle className="w-3.5 h-3.5" />
            ) : warnCount > 0 ? (
              <AlertCircle className="w-3.5 h-3.5" />
            ) : (
              <CheckCircle2 className="w-3.5 h-3.5" />
            )}
            <span>
              {errorCount > 0
                ? `${errorCount} ошиб.`
                : warnCount > 0
                ? `${warnCount} замеч.`
                : 'СТО соблюден'}
            </span>
          </button>

          <div className="h-3.5 w-px bg-line" />

          <div className="flex items-center gap-2.5 text-muted text-[11px]">
            <span>
              <strong className="text-ink">{parseResult.wordsCount}</strong> сл.
            </span>
            <span>•</span>
            <span>
              <strong className="text-ink">{parseResult.tablesCount}</strong> табл.
            </span>
            <span>•</span>
            <span>
              <strong className="text-ink">{parseResult.figuresCount}</strong> рис.
            </span>
            <span>•</span>
            <span>
              <strong className="text-ink">{parseResult.formulasCount}</strong> форм.
            </span>
          </div>
        </div>
      )}

      {/* Right: Actions + Auth */}
      <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
        {view === 'editor' && (
          <>
            {!user && (
              <button
                type="button"
                onClick={onResetToDefault}
                title="Восстановить шаблон СТО СГАУ"
                className="p-2 text-muted hover:text-ink hover:bg-subtle rounded-xl transition-colors hidden sm:flex"
              >
                <RotateCcw className="w-4 h-4" />
              </button>
            )}

            <button
              type="button"
              onClick={onOpenLinter}
              title="Открыть валидатор СТО СГАУ"
              className={`xl:hidden relative p-2 rounded-xl border transition-colors ${
                errorCount > 0
                  ? 'text-rose-700 dark:text-rose-300 bg-rose-50 dark:bg-rose-950/60 hover:bg-rose-100 dark:hover:bg-rose-950 border-rose-200 dark:border-rose-800'
                  : warnCount > 0
                  ? 'text-amber-800 dark:text-amber-300 bg-amber-50 dark:bg-amber-950/60 hover:bg-amber-100 dark:hover:bg-amber-950 border-amber-200 dark:border-amber-800'
                  : 'text-emerald-700 dark:text-emerald-300 bg-emerald-50 dark:bg-emerald-950/60 hover:bg-emerald-100 dark:hover:bg-emerald-950 border-emerald-200 dark:border-emerald-800'
              }`}
            >
              <AlertCircle className="w-4 h-4" />
              {errorCount + warnCount > 0 && (
                <span className="absolute -top-1 -right-1 min-w-[15px] h-[15px] px-0.5 rounded-full bg-ink text-canvas text-[9px] font-bold leading-[15px] text-center">
                  {errorCount + warnCount > 99 ? '99+' : errorCount + warnCount}
                </span>
              )}
            </button>

            <button
              type="button"
              onClick={onAutoFix}
              title="Автоматически исправить списки, регистр и точки"
              className="px-2.5 py-1.5 bg-surface hover:bg-subtle text-ink rounded-xl text-xs font-semibold flex items-center gap-1.5 border border-line transition-colors"
            >
              <Wand2 className="w-3.5 h-3.5 text-brand-600" />
              <span className="hidden lg:inline">Авто-исправление</span>
            </button>

            <button
              type="button"
              onClick={onOpenTitleModal}
              className="px-2.5 py-1.5 bg-surface hover:bg-subtle text-ink rounded-xl text-xs font-semibold flex items-center gap-1.5 border border-line transition-colors"
            >
              <GraduationCap className="w-3.5 h-3.5 text-brand-600" />
              <span className="hidden lg:inline">Титульник</span>
              {titleConfig.useUploadedDocx && (
                <span className="w-2 h-2 rounded-full bg-emerald-500" title="Загружен DOCX титульник" />
              )}
            </button>

            <button
              type="button"
              onClick={onOpenExportModal}
              className="p-2 bg-surface hover:bg-subtle text-ink rounded-xl border border-line transition-colors"
              title="Экспорт (DOCX, PDF, ZIP, Markdown)"
            >
              <Share2 className="w-4 h-4" />
            </button>

            <button
              type="button"
              onClick={onDownloadDocx}
              disabled={isGeneratingDocx}
              className="px-3.5 py-1.5 bg-brand-600 hover:bg-brand-700 active:scale-[0.99] text-white rounded-xl text-xs font-bold shadow-sm flex items-center gap-1.5 transition-all disabled:opacity-50"
            >
              {isGeneratingDocx ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <Download className="w-3.5 h-3.5" />
              )}
              <span className="hidden sm:inline">
                {user ? 'Собрать DOCX' : 'Скачать DOCX'}
              </span>
            </button>
          </>
        )}

        <button
          type="button"
          onClick={onToggleTheme}
          title={theme === 'dark' ? 'Включить светлую тему' : 'Включить тёмную тему'}
          aria-label={theme === 'dark' ? 'Включить светлую тему' : 'Включить тёмную тему'}
          className="p-2 text-muted hover:text-ink hover:bg-subtle rounded-xl border border-transparent hover:border-line transition-colors"
        >
          {theme === 'dark' ? (
            <Sun className="w-4 h-4 text-amber-400" />
          ) : (
            <Moon className="w-4 h-4" />
          )}
        </button>

        <div className="h-5 w-px bg-line mx-0.5" />

        {user ? (
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => onChangeView(view === 'cabinet' ? 'editor' : 'cabinet')}
              className={`flex items-center gap-1.5 px-2 sm:px-2.5 py-1.5 rounded-xl text-xs font-semibold transition-colors border ${
                view === 'cabinet'
                  ? 'bg-brand-50 dark:bg-brand-950/60 text-brand-700 dark:text-brand-300 border-brand-200 dark:border-brand-800 ring-2 ring-brand-500/20'
                  : 'bg-subtle hover:bg-line/70 text-ink border-transparent'
              }`}
              title={
                view === 'cabinet'
                  ? `Вернуться в редактор (${user.full_name})`
                  : `${user.full_name} (${user.email})`
              }
            >
              <span className="w-5 h-5 rounded-full bg-brand-600 text-white text-[10px] font-bold flex items-center justify-center shrink-0">
                {(formatShortUserDisplayName(user.full_name) || user.full_name)
                  .charAt(0)
                  .toUpperCase()}
              </span>
              <span className="hidden sm:inline max-w-[110px] truncate">
                {formatShortUserDisplayName(user.full_name) || user.full_name}
              </span>
            </button>
            <button
              type="button"
              onClick={onLogout}
              title="Выйти из аккаунта"
              className="p-2 text-muted hover:text-rose-700 dark:hover:text-rose-300 hover:bg-rose-50 dark:hover:bg-rose-950/60 rounded-xl transition-colors"
            >
              <LogOut className="w-4 h-4" />
            </button>
          </div>
        ) : (
          <button
            type="button"
            onClick={onOpenAuthModal}
            className="px-3 py-1.5 bg-ink hover:bg-ink/90 text-canvas rounded-xl text-xs font-bold flex items-center gap-1.5 transition-colors"
          >
            <LogIn className="w-3.5 h-3.5" />
            <span>Войти</span>
          </button>
        )}
      </div>
    </header>
  );
};
