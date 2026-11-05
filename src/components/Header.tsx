import React from 'react';
import {
  FileText,
  Download,
  Share2,
  Wand2,
  AlertCircle,
  CheckCircle2,
  GraduationCap,
  Sparkles,
  BookMarked,
  Eye,
  RotateCcw,
} from 'lucide-react';
import { ParseResult } from '../core/parser';
import { LintMessage, TitlePageConfig } from '../types/document';

interface HeaderProps {
  parseResult: ParseResult;
  lintErrors: LintMessage[];
  titleConfig: TitlePageConfig;
  onOpenTitleModal: () => void;
  onOpenExportModal: () => void;
  onOpenLinter: () => void;
  onAutoFix: () => void;
  onDownloadDocx: () => void;
  onResetToDefault: () => void;
  isGeneratingDocx: boolean;
}

export const Header: React.FC<HeaderProps> = ({
  parseResult,
  lintErrors,
  titleConfig,
  onOpenTitleModal,
  onOpenExportModal,
  onOpenLinter,
  onAutoFix,
  onDownloadDocx,
  onResetToDefault,
  isGeneratingDocx,
}) => {
  const errorCount = lintErrors.filter((e) => e.severity === 'error').length;
  const warnCount = lintErrors.filter((e) => e.severity === 'warning').length;

  return (
    <header className="h-16 border-b border-slate-800 bg-slate-900/90 backdrop-blur-md px-4 sm:px-6 flex items-center justify-between shrink-0 select-none z-30">
      {/* Left: Brand & Title */}
      <div className="flex items-center gap-3">
        <div className="w-10 h-10 rounded-xl bg-gradient-to-tr from-brand-600 to-sky-400 p-0.5 shadow-lg shadow-brand-500/20 flex items-center justify-center">
          <div className="w-full h-full bg-slate-900 rounded-[10px] flex items-center justify-center">
            <FileText className="w-5 h-5 text-brand-400" />
          </div>
        </div>

        <div>
          <div className="flex items-center gap-2">
            <h1 className="text-base font-bold text-white tracking-tight flex items-center gap-1.5">
              UniDoc <span className="text-brand-400">ГОСТ</span>
            </h1>
            <span className="text-[10px] uppercase tracking-wider px-2 py-0.5 rounded-full bg-brand-500/10 text-brand-300 font-semibold border border-brand-500/20">
              ГОСТ 7.32 / 2.105
            </span>
          </div>
          <p className="text-xs text-slate-400 hidden sm:block">
            Автоматический нормоконтроль и генератор студенческих работ
          </p>
        </div>
      </div>

      {/* Center: Live Stats & Linter Status Pill */}
      <div className="hidden lg:flex items-center gap-4 bg-slate-950/60 border border-slate-800/80 px-3.5 py-1.5 rounded-full text-xs">
        {/* Linter Status */}
        <button
          type="button"
          onClick={onOpenLinter}
          className={`flex items-center gap-1.5 px-2.5 py-1 rounded-full font-medium transition-all ${
            errorCount > 0
              ? 'bg-rose-500/20 text-rose-300 hover:bg-rose-500/30 ring-1 ring-rose-500/30'
              : warnCount > 0
              ? 'bg-amber-500/20 text-amber-300 hover:bg-amber-500/30 ring-1 ring-amber-500/30'
              : 'bg-emerald-500/15 text-emerald-300 hover:bg-emerald-500/25 ring-1 ring-emerald-500/30'
          }`}
        >
          {errorCount > 0 ? (
            <AlertCircle className="w-3.5 h-3.5 text-rose-400" />
          ) : warnCount > 0 ? (
            <AlertCircle className="w-3.5 h-3.5 text-amber-400" />
          ) : (
            <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400" />
          )}
          <span>
            {errorCount > 0
              ? `${errorCount} ${errorCount === 1 ? 'ошибка' : errorCount < 5 ? 'ошибки' : 'ошибок'}`
              : warnCount > 0
              ? `${warnCount} замеч.`
              : 'Нормоконтроль пройден'}
          </span>
        </button>

        <div className="h-4 w-px bg-slate-800" />

        {/* Stats */}
        <div className="flex items-center gap-3 text-slate-400">
          <span>
            <strong className="text-slate-200">{parseResult.wordsCount}</strong> слов
          </span>
          <span>•</span>
          <span>
            <strong className="text-slate-200">{parseResult.tablesCount}</strong> табл.
          </span>
          <span>•</span>
          <span>
            <strong className="text-slate-200">{parseResult.figuresCount}</strong> рис.
          </span>
          <span>•</span>
          <span>
            <strong className="text-slate-200">{parseResult.formulasCount}</strong> форм.
          </span>
          <span>•</span>
          <span>
            <strong className="text-slate-200">{parseResult.sourcesCount}</strong> ист.
          </span>
        </div>
      </div>

      {/* Right: Actions */}
      <div className="flex items-center gap-2 sm:gap-3">
        {/* Reset Template */}
        <button
          type="button"
          onClick={onResetToDefault}
          title="Восстановить демонстрационный шаблон"
          className="p-2 text-slate-400 hover:text-slate-200 hover:bg-slate-800 rounded-xl transition-colors hidden sm:flex items-center justify-center"
        >
          <RotateCcw className="w-4 h-4" />
        </button>

        {/* Auto Fix */}
        <button
          type="button"
          onClick={onAutoFix}
          title="Автоматически исправить списки, регистр и точки"
          className="px-3 py-1.5 bg-slate-800 hover:bg-slate-700 text-slate-200 hover:text-white rounded-xl text-xs font-semibold flex items-center gap-1.5 border border-slate-700/80 transition-all"
        >
          <Wand2 className="w-3.5 h-3.5 text-brand-400" />
          <span className="hidden md:inline">Авто-исправление</span>
        </button>

        {/* Title page */}
        <button
          type="button"
          onClick={onOpenTitleModal}
          className="px-3 py-1.5 bg-slate-800 hover:bg-slate-700 text-slate-200 hover:text-white rounded-xl text-xs font-semibold flex items-center gap-1.5 border border-slate-700/80 transition-all"
        >
          <GraduationCap className="w-3.5 h-3.5 text-brand-400" />
          <span className="hidden md:inline">Титульный лист</span>
          {titleConfig.useUploadedDocx && (
            <span className="w-2 h-2 rounded-full bg-emerald-400" title="Загружен Word титульник" />
          )}
        </button>

        {/* Export Dropdown / Modal */}
        <button
          type="button"
          onClick={onOpenExportModal}
          className="p-2 bg-slate-800 hover:bg-slate-700 text-slate-200 rounded-xl transition-colors border border-slate-700/80"
          title="Дополнительные опции экспорта (Markdown, Base64, PDF)"
        >
          <Share2 className="w-4 h-4" />
        </button>

        {/* Primary Download DOCX CTA */}
        <button
          type="button"
          onClick={onDownloadDocx}
          disabled={isGeneratingDocx}
          className="px-4 py-2 bg-gradient-to-r from-brand-600 to-sky-500 hover:from-brand-500 hover:to-sky-400 active:scale-[0.98] text-white rounded-xl text-xs sm:text-sm font-bold shadow-lg shadow-brand-500/30 flex items-center gap-2 transition-all disabled:opacity-50"
        >
          <Download className="w-4 h-4" />
          <span>{isGeneratingDocx ? 'Генерация...' : 'Скачать DOCX'}</span>
        </button>
      </div>
    </header>
  );
};
