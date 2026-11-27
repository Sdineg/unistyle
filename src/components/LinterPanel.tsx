import React from 'react';
import { LintMessage } from '../types/document';
import { AlertCircle, AlertTriangle, Info, CheckCircle2, Wand2, X } from 'lucide-react';

interface LinterPanelProps {
  errors: LintMessage[];
  isOpen: boolean;
  onClose: () => void;
  onAutoFix: () => void;
  onSelectLine?: (line: number) => void;
  source?: 'server' | 'local';
}

export const LinterPanel: React.FC<LinterPanelProps> = ({
  errors,
  isOpen,
  onClose,
  onAutoFix,
  onSelectLine,
  source,
}) => {
  if (!isOpen) return null;

  const errorCount = errors.filter((e) => e.severity === 'error').length;
  const warnCount = errors.filter((e) => e.severity === 'warning').length;
  const infoCount = errors.filter((e) => e.severity === 'info').length;

  return (
    <div className="fixed bottom-0 right-0 z-40 w-full sm:w-[450px] max-h-[82vh] bg-surface border-l border-t border-line shadow-float rounded-tl-2xl flex flex-col animate-slideUp">
      <div className="px-5 py-3.5 border-b border-line flex items-center justify-between bg-canvas/70">
        <div className="flex items-center gap-2.5">
          <div className="p-1.5 rounded-lg bg-brand-50 dark:bg-brand-950/60 text-brand-700 dark:text-brand-300 border border-brand-200 dark:border-brand-800">
            <AlertCircle className="w-4 h-4" />
          </div>
          <div>
            <h4 className="text-sm font-bold text-ink">Валидатор структуры СТО СГАУ</h4>
            <div className="text-[11px] text-muted flex items-center gap-2 mt-0.5">
              <span>{errorCount} ошибок</span>
              <span>•</span>
              <span>{warnCount} предупреждений</span>
              {infoCount > 0 && (
                <>
                  <span>•</span>
                  <span>{infoCount} реком.</span>
                </>
              )}
              {source && (
                <>
                  <span>•</span>
                  <span
                    className={`px-1.5 py-0.5 rounded font-mono text-[10px] border ${
                      source === 'server'
                        ? 'bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300 border-emerald-200 dark:border-emerald-800'
                        : 'bg-subtle text-muted border-line'
                    }`}
                    title={
                      source === 'server'
                        ? 'Проверка выполнена на сервере'
                        : 'Проверка выполнена локально в браузере'
                    }
                  >
                    {source === 'server' ? 'сервер' : 'локально'}
                  </span>
                </>
              )}
            </div>
          </div>
        </div>

        <button
          type="button"
          onClick={onClose}
          className="p-1.5 text-muted hover:text-ink rounded-lg transition-colors"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      <div className="px-4 py-2.5 bg-brand-50/70 dark:bg-brand-950/40 border-b border-brand-100 dark:border-brand-900 flex items-center justify-between gap-2">
        <div className="text-[11.5px] text-brand-900 dark:text-brand-200 font-medium">
          Привести перечисления, точки и регистр к СТО:
        </div>
        <button
          type="button"
          onClick={onAutoFix}
          className="px-3 py-1.5 bg-brand-600 hover:bg-brand-700 text-white rounded-lg text-xs font-semibold flex items-center gap-1.5 shrink-0 transition-colors"
        >
          <Wand2 className="w-3.5 h-3.5" /> Исправить всё
        </button>
      </div>

      <div className="overflow-y-auto p-4 space-y-2.5 max-h-[58vh]">
        {errors.length === 0 ? (
          <div className="py-10 text-center flex flex-col items-center justify-center space-y-2.5">
            <div className="w-11 h-11 rounded-full bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800 flex items-center justify-center">
              <CheckCircle2 className="w-5 h-5" />
            </div>
            <div>
              <div className="text-sm font-bold text-ink">Нарушений СТО 02068410-004-2018 не найдено</div>
              <p className="text-xs text-muted mt-1 max-w-xs">
                Заголовки, перечисления, таблицы и рисунки соответствуют требованиям стандарта.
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
                className={`p-3 rounded-xl border text-xs cursor-pointer transition-all ${
                  isErr
                    ? 'bg-rose-50/70 dark:bg-rose-950/40 border-rose-200 dark:border-rose-800 hover:border-rose-300 dark:hover:border-rose-700'
                    : isWarn
                    ? 'bg-amber-50/70 dark:bg-amber-950/40 border-amber-200 dark:border-amber-800 hover:border-amber-300 dark:hover:border-amber-700'
                    : 'bg-blue-50/70 dark:bg-blue-950/40 border-blue-200 dark:border-blue-800 hover:border-blue-300 dark:hover:border-blue-700'
                }`}
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="flex items-center gap-1.5 font-bold text-ink">
                    {isErr ? (
                      <AlertCircle className="w-3.5 h-3.5 text-rose-600 dark:text-rose-400 shrink-0" />
                    ) : isWarn ? (
                      <AlertTriangle className="w-3.5 h-3.5 text-amber-600 dark:text-amber-400 shrink-0" />
                    ) : (
                      <Info className="w-3.5 h-3.5 text-brand-600 dark:text-brand-400 shrink-0" />
                    )}
                    <span>{item.title}</span>
                  </div>
                  <div className="flex items-center gap-1 shrink-0 font-mono text-[10px] text-muted">
                    {item.line && <span>стр. {item.line}</span>}
                    <span className="px-1.5 py-0.5 rounded bg-surface border border-line text-ink">
                      {item.ruleCode}
                    </span>
                  </div>
                </div>
                <div className="mt-1 text-muted leading-relaxed">{item.message}</div>
              </div>
            );
          })
        )}
      </div>
    </div>
  );
};
