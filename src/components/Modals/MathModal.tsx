import React, { useState, useEffect, useRef } from 'react';
import katex from 'katex';
import { Modal } from '../UI/Modal';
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

  useEffect(() => {
    if (!previewRef.current) return;
    try {
      katex.render(latex || ' ', previewRef.current, {
        displayMode: isBlock,
        throwOnError: true,
      });
      setRenderError(null);
    } catch (err: any) {
      setRenderError(err.message || 'Ошибка в формуле LaTeX');
    }
  }, [latex, isBlock]);

  const insertSymbol = (sym: string) => {
    setLatex((prev) => prev + sym);
  };

  const handleInsert = () => {
    if (renderError) return;
    let snippet = '';
    if (isBlock) {
      snippet = `\n$$ ${latex.trim()} $$\n`;
      if (explanation.trim()) {
        snippet += `\nгде ${explanation.trim()}\n`;
      }
    } else {
      snippet = `$${latex.trim()}$`;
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
      title="Конструктор математических выражений (LaTeX / KaTeX)"
      subtitle="Формулы автоматически нумеруются по ГОСТ 7.32 справа в круглых скобках"
      maxWidth="lg"
    >
      <div className="space-y-4">
        {/* Block vs Inline toggle */}
        <div className="flex bg-slate-800 p-1 rounded-xl">
          <button
            type="button"
            onClick={() => setIsBlock(true)}
            className={`flex-1 py-1.5 text-xs font-semibold rounded-lg transition-all ${
              isBlock ? 'bg-brand-600 text-white shadow' : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            Выключная (отдельная строка с номером)
          </button>
          <button
            type="button"
            onClick={() => setIsBlock(false)}
            className={`flex-1 py-1.5 text-xs font-semibold rounded-lg transition-all ${
              !isBlock ? 'bg-brand-600 text-white shadow' : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            Внутритекстовая ($inline$)
          </button>
        </div>

        {/* Quick symbols keyboard */}
        <div>
          <div className="text-xs font-medium text-slate-400 mb-1.5">Быстрые символы:</div>
          <div className="flex flex-wrap gap-1.5">
            {SYMBOLS.map((s, idx) => (
              <button
                key={idx}
                type="button"
                onClick={() => insertSymbol(s.code)}
                className="px-2.5 py-1 bg-slate-800 hover:bg-slate-700 hover:text-brand-300 text-slate-300 rounded text-xs font-mono transition-colors border border-slate-700/60"
              >
                {s.label}
              </button>
            ))}
          </div>
        </div>

        {/* Latex input */}
        <div>
          <label className="block text-xs font-medium text-slate-300 mb-1.5">
            Код выражения LaTeX:
          </label>
          <textarea
            value={latex}
            onChange={(e) => setLatex(e.target.value)}
            rows={3}
            className="w-full px-3.5 py-2.5 bg-slate-950 font-mono text-xs text-brand-300 border border-slate-700 rounded-lg focus:outline-none focus:ring-2 focus:ring-brand-500 focus:border-transparent"
            placeholder="f(x) = \frac{1}{\sqrt{2\pi}} ..."
          />
        </div>

        {/* Live Preview */}
        <div>
          <div className="text-xs font-medium text-slate-400 mb-1.5 flex items-center justify-between">
            <span className="flex items-center gap-1.5">
              <Sigma className="w-3.5 h-3.5 text-brand-400" /> Живой рендеринг формулы:
            </span>
            {isBlock && <span className="text-[11px] text-slate-500 font-mono">(1)</span>}
          </div>
          <div className="min-h-16 p-4 bg-white rounded-xl flex items-center justify-center text-slate-900 overflow-x-auto shadow-inner">
            {renderError ? (
              <div className="text-xs text-rose-600 font-medium">⚠️ {renderError}</div>
            ) : (
              <div ref={previewRef} className="text-base" />
            )}
          </div>
        </div>

        {/* Optional explanation */}
        {isBlock && (
          <div>
            <label className="block text-xs font-medium text-slate-300 mb-1">
              Экспликация формулы (пояснение параметров по ГОСТ):
            </label>
            <input
              type="text"
              value={explanation}
              onChange={(e) => setExplanation(e.target.value)}
              placeholder="m — масса тела; c — скорость света в вакууме"
              className="w-full px-3.5 py-2 bg-slate-800/80 border border-slate-700 rounded-lg text-xs text-white placeholder-slate-500 focus:outline-none focus:ring-2 focus:ring-brand-500 focus:border-transparent"
            />
            <p className="text-[11px] text-slate-400 mt-1">
              По ГОСТ 7.32 экспликация начинается со слова «где» без двоеточия после него.
            </p>
          </div>
        )}

        {/* Actions */}
        <div className="flex justify-end gap-3 pt-3 border-t border-slate-800">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 bg-slate-800 hover:bg-slate-700 text-slate-300 rounded-xl text-sm font-medium transition-colors"
          >
            Отмена
          </button>
          <button
            type="button"
            onClick={handleInsert}
            disabled={!!renderError}
            className="px-5 py-2 bg-gradient-to-r from-brand-600 to-brand-500 hover:from-brand-500 hover:to-brand-400 disabled:opacity-50 text-white rounded-xl text-sm font-semibold shadow-lg shadow-brand-500/25 flex items-center gap-2 transition-all"
          >
            <Check className="w-4 h-4" /> Вставить формулу
          </button>
        </div>
      </div>
    </Modal>
  );
};
