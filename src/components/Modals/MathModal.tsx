import React, { useState, useEffect, useRef } from 'react';
import katex from 'katex';
import { Modal } from '../UI/Modal';
import { sanitizeLatexInput } from '../../core/latexToOmml';
import { Sigma, Check } from 'lucide-react';

interface MathModalProps {
  isOpen: boolean;
  onClose: () => void;
  onInsert: (formulaMarkdown: string) => void;
}

export const MathModal: React.FC<MathModalProps> = ({ isOpen, onClose, onInsert }) => {
  const [latex, setLatex] = useState<string>('E = m c^2');
  const [isBlock, setIsBlock] = useState<boolean>(true);
  const [explanation, setExplanation] = useState<string>('');
  const [renderError, setRenderError] = useState<string | null>(null);
  const previewRef = useRef<HTMLDivElement>(null);

  const normalizedLatex = sanitizeLatexInput(latex);

  useEffect(() => {
    if (!isOpen || !previewRef.current) return;
    setRenderError(null);
    if (!normalizedLatex) {
      previewRef.current.innerHTML = '';
      setRenderError('Введите выражение LaTeX');
      return;
    }
    try {
      katex.render(normalizedLatex, previewRef.current, {
        displayMode: isBlock,
        throwOnError: true,
      });
    } catch (err: unknown) {
      previewRef.current.innerHTML = '';
      setRenderError(err instanceof Error ? err.message : 'Ошибка в формуле LaTeX');
    }
  }, [normalizedLatex, isBlock, isOpen]);

  const insertSymbol = (sym: string) => {
    setLatex((prev) => prev + sym);
  };

  const handleInsert = () => {
    if (renderError || !normalizedLatex) return;
    let snippet = '';
    if (isBlock) {
      snippet = `\n$$ ${normalizedLatex} $$\n`;
      const cleanExpl = explanation
        .trim()
        .replace(/^где\s+/i, '')
        .replace(/\s*—\s*/g, ' – ')
        .replace(/\s+;/g, ';');
      if (cleanExpl) {
        snippet += `\nгде ${cleanExpl}\n`;
      }
    } else {
      snippet = `$${normalizedLatex}$`;
    }
    onInsert(snippet);
    onClose();
  };

  const SYMBOLS = [
    { label: 'a/b', code: '\\frac{a}{b}' },
    { label: '√x', code: '\\sqrt{x}' },
    { label: 'x²', code: 'x^2' },
    { label: 'xᵢ', code: 'x_i' },
    { label: '∑', code: '\\sum_{i=1}^{n}' },
    { label: '∫', code: '\\int_{a}^{b}' },
    { label: 'α', code: '\\alpha' },
    { label: 'β', code: '\\beta' },
    { label: 'γ', code: '\\gamma' },
    { label: 'λ', code: '\\lambda' },
    { label: 'σ', code: '\\sigma' },
    { label: 'μ', code: '\\mu' },
    { label: 'π', code: '\\pi' },
    { label: 'ω', code: '\\omega' },
    { label: 'Δ', code: '\\Delta' },
    { label: '±', code: '\\pm' },
    { label: '≈', code: '\\approx' },
    { label: '≠', code: '\\neq' },
    { label: '≤', code: '\\le' },
    { label: '≥', code: '\\ge' },
    { label: '∞', code: '\\infty' },
    { label: '×', code: '\\times' },
    { label: '·', code: '\\cdot' },
    { label: '∈', code: '\\in' },
  ];

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      title="Конструктор формул (LaTeX / СТО п. 6.3)"
      subtitle="Выключные формулы нумеруются автоматически справа в круглых скобках и конвертируются в Word OMML"
      maxWidth="lg"
    >
      <div className="space-y-4">
        <div className="flex bg-subtle p-1 rounded-xl border border-line">
          <button
            type="button"
            onClick={() => setIsBlock(true)}
            className={`flex-1 py-1.5 text-xs font-semibold rounded-lg transition-all ${
              isBlock ? 'bg-surface text-ink shadow-sm' : 'text-muted hover:text-ink'
            }`}
          >
            Выключная (отдельная строка с номером)
          </button>
          <button
            type="button"
            onClick={() => setIsBlock(false)}
            className={`flex-1 py-1.5 text-xs font-semibold rounded-lg transition-all ${
              !isBlock ? 'bg-surface text-ink shadow-sm' : 'text-muted hover:text-ink'
            }`}
          >
            Внутритекстовая ($inline$)
          </button>
        </div>

        <div>
          <div className="text-xs font-semibold text-ink mb-1.5">Быстрые символы:</div>
          <div className="flex flex-wrap gap-1.5">
            {SYMBOLS.map((s, idx) => (
              <button
                key={idx}
                type="button"
                onClick={() => insertSymbol(s.code)}
                className="px-2.5 py-1 bg-canvas hover:bg-brand-50 dark:hover:bg-brand-950/60 hover:text-brand-700 dark:hover:text-brand-300 hover:border-brand-200 dark:hover:border-brand-800 text-ink rounded-lg text-xs font-mono transition-colors border border-line"
              >
                {s.label}
              </button>
            ))}
          </div>
        </div>

        <div>
          <label className="block text-xs font-semibold text-ink mb-1">Код выражения LaTeX:</label>
          <textarea
            value={latex}
            onChange={(e) => setLatex(e.target.value)}
            rows={3}
            className="w-full px-3.5 py-2.5 bg-canvas font-mono text-xs text-ink border border-line rounded-xl focus:outline-none focus:ring-2 focus:ring-brand-500/30"
            placeholder="f(x) = \frac{1}{\sqrt{2\pi}} ..."
          />
        </div>

        <div>
          <div className="text-xs font-semibold text-muted mb-1.5 flex items-center justify-between">
            <span className="flex items-center gap-1.5">
              <Sigma className="w-3.5 h-3.5 text-brand-600" /> Живой рендеринг (KaTeX):
            </span>
            {isBlock && <span className="text-[11px] font-mono">(1)</span>}
          </div>
          <div className="min-h-16 p-4 bg-white rounded-xl border border-line flex items-center justify-center text-black overflow-x-auto">
            {renderError && (
              <div className="text-xs text-rose-600 font-medium text-center">{renderError}</div>
            )}
            <div ref={previewRef} className={renderError ? 'hidden' : 'text-base'} />
          </div>
          {normalizedLatex !== latex.trim() && normalizedLatex && !renderError && (
            <div className="text-[11px] text-muted mt-1">
              Обёртки окружений (equation, label, доллары) автоматически очищены.
            </div>
          )}
        </div>

        {isBlock && (
          <div>
            <label className="block text-xs font-semibold text-ink mb-1">
              Пояснение символов (по СТО п. 6.3.2 со слова «где» без двоеточия):
            </label>
            <input
              type="text"
              value={explanation}
              onChange={(e) => setExplanation(e.target.value)}
              placeholder="m — масса образца, кг; V — объем образца, м^3."
              className="w-full px-3.5 py-2 bg-canvas border border-line rounded-xl text-xs text-ink focus:outline-none focus:ring-2 focus:ring-brand-500/30"
            />
          </div>
        )}

        <div className="flex justify-end gap-2.5 pt-3 border-t border-line">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 bg-subtle hover:bg-line text-ink rounded-xl text-xs font-semibold"
          >
            Отмена
          </button>
          <button
            type="button"
            onClick={handleInsert}
            disabled={!!renderError}
            className="px-5 py-2 bg-brand-600 hover:bg-brand-700 disabled:opacity-50 text-white rounded-xl text-xs font-bold flex items-center gap-1.5"
          >
            <Check className="w-4 h-4" /> Вставить формулу
          </button>
        </div>
      </div>
    </Modal>
  );
};
