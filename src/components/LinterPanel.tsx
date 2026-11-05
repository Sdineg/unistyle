import React from 'react';
import { LintMessage } from '../types/document';
import { AlertCircle, AlertTriangle, Info, CheckCircle2, Wand2, X } from 'lucide-react';

interface LinterPanelProps {
  errors: LintMessage[];
  isOpen: boolean;
  onClose: () => void;
  onAutoFix: () => void;
  onSelectLine?: (line: number) => void;
}

export const LinterPanel: React.FC<LinterPanelProps> = ({
  errors,
  isOpen,
  onClose,
  onAutoFix,
  onSelectLine,
}) => {
  if (!isOpen) return null;

  const errorCount = errors.filter((e) => e.severity === 'error').length;
  const warnCount = errors.filter((e) => e.severity === 'warning').length;
  const infoCount = errors.filter((e) => e.severity === 'info').length;

  return (
    <div className="fixed bottom-0 right-0 z-40 w-full sm:w-[460px] max-h-[85vh] bg-slate-900/95 backdrop-blur-md border-l border-t border-slate-700 shadow-2xl rounded-tl-2xl flex flex-col animate-slideUp">
      {/* Header */}
      <div className="px-5 py-4 border-b border-slate-800 flex items-center justify-between bg-slate-900/80">
        <div className="flex items-center gap-2.5">
          <div className="p-1.5 rounded-lg bg-rose-500/10 text-rose-400">
            <AlertCircle className="w-5 h-5" />
          </div>
          <div>
            <h4 className="text-sm font-semibold text-white">Журнал нормоконтроля</h4>
            <div className="text-xs text-slate-400 flex items-center gap-2 mt-0.5">
              <span>{errorCount} ошибок</span>
              <span>•</span>
              <span>{warnCount} предупреждений</span>
              {infoCount > 0 && (
                <>
                  <span>•</span>
                  <span>{infoCount} реком.</span>
                </>
              )}
            </div>
          </div>
        </div>

        <button
          onClick={onClose}
          className="p-1.5 text-slate-400 hover:text-white rounded-lg transition-colors"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      {/* Auto fix banner */}
      <div className="p-3 bg-brand-500/10 border-b border-brand-500/20 flex items-center justify-between">
        <div className="text-xs text-brand-200">
          Автоматическое исправление перечислений, знаков препинания и точек:
        </div>
        <button
          type="button"
          onClick={onAutoFix}
          className="px-3 py-1.5 bg-brand-600 hover:bg-brand-500 text-white rounded-lg text-xs font-semibold flex items-center gap-1.5 shadow-sm transition-all"
        >
          <Wand2 className="w-3.5 h-3.5" /> Исправить всё
        </button>
      </div>

      {/* List */}
      <div className="overflow-y-auto p-4 space-y-3 max-h-[60vh]">
        {errors.length === 0 ? (
          <div className="py-12 text-center flex flex-col items-center justify-center space-y-3">
            <div className="w-12 h-12 rounded-full bg-emerald-500/10 text-emerald-400 flex items-center justify-center">
              <CheckCircle2 className="w-6 h-6" />
            </div>
            <div>
              <div className="text-sm font-semibold text-white">
                Замечаний нет! Документ соответствует ГОСТ
              </div>
              <p className="text-xs text-slate-400 mt-1 max-w-xs">
                Все заголовки, списки, таблицы и формулы оформлены без нарушений стандартов.
              </p>
            </div>
          </div>
        ) : (
          errors.map((item) => {
            const isErr = item.severity === 'error';
            const isWarn = item.severity === 'warning';

            return (
              <div
                key={item.id}
                onClick={() => item.line && onSelectLine?.(item.line)}
                className={`p-3.5 rounded-xl border text-xs cursor-pointer transition-all ${
                  isErr
                    ? 'bg-rose-950/20 border-rose-500/30 hover:border-rose-500/60 text-rose-200'
                    : isWarn
                    ? 'bg-amber-950/20 border-amber-500/30 hover:border-amber-500/60 text-amber-200'
                    : 'bg-blue-950/20 border-blue-500/30 hover:border-blue-500/60 text-blue-200'
                }`}
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="flex items-center gap-1.5 font-semibold text-white">
                    {isErr ? (
                      <AlertCircle className="w-3.5 h-3.5 text-rose-400 shrink-0" />
                    ) : isWarn ? (
                      <AlertTriangle className="w-3.5 h-3.5 text-amber-400 shrink-0" />
                    ) : (
                      <Info className="w-3.5 h-3.5 text-blue-400 shrink-0" />
                    )}
                    <span>{item.title}</span>
                  </div>
                  <div className="flex items-center gap-1 shrink-0 font-mono text-[10px] text-slate-400">
                    {item.line && <span>стр. {item.line}</span>}
                    <span className="px-1.5 py-0.5 rounded bg-slate-800 text-slate-300">
                      {item.ruleCode}
                    </span>
                  </div>
                </div>
                <div className="mt-1.5 text-slate-300 leading-relaxed">{item.message}</div>
              </div>
            );
          })
        )}
      </div>
    </div>
  );
};
