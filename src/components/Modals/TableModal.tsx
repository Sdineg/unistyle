import React, { useState } from 'react';
import { Modal } from '../UI/Modal';
import { CsvDelimiter, detectCsvDelimiter, parseCsvText } from '../../core/csvTableParser';
import { Sparkles, Check, AlertTriangle } from 'lucide-react';

interface TableModalProps {
  isOpen: boolean;
  onClose: () => void;
  onInsert: (markdownTable: string) => void;
}

export const TableModal: React.FC<TableModalProps> = ({ isOpen, onClose, onInsert }) => {
  const [title, setTitle] = useState('Сравнительные показатели эффективности');
  const [fontSize, setFontSize] = useState<number>(12);
  const [delimiterMode, setDelimiterMode] = useState<'auto' | CsvDelimiter>('auto');
  const [csvRaw, setCsvRaw] = useState(
    'Параметр, Метод А, Метод Б, Эффект (%)\n' +
      'Время выполнения (мс), 145, 82, +43.4\n' +
      'Объем памяти (МБ), 24.5, 18.2, +25.7\n' +
      'Точность классификации, 0.94, 0.98, +4.2'
  );
  const [colWidths, setColWidths] = useState<string>('35%, 20%, 20%, 25%');

  const effectiveDelimiter: CsvDelimiter =
    delimiterMode === 'auto' ? detectCsvDelimiter(csvRaw) : delimiterMode;
  const rows: string[][] = parseCsvText(csvRaw, effectiveDelimiter);
  const headers = rows[0] || [];
  const bodyRows = rows.slice(1);
  const mismatchedRowIndices = bodyRows
    .map((r, idx) => (r.length !== headers.length ? idx + 2 : -1))
    .filter((n) => n > 0);

  const handleInsert = () => {
    const cleanTitle = title.trim().replace(/\.+$/, '');
    const attrParts: string[] = [];
    if (cleanTitle) attrParts.push(`title="${cleanTitle}"`);
    if (colWidths.trim()) attrParts.push(`widths="${colWidths.trim()}"`);
    if (fontSize) attrParts.push(`size="${fontSize}"`);
    if (effectiveDelimiter === '\t') {
      attrParts.push('delimiter="tab"');
    } else if (delimiterMode !== 'auto') {
      attrParts.push(`delimiter="${delimiterMode}"`);
    }

    const attrString = attrParts.length > 0 ? ` [${attrParts.join(', ')}]` : '';
    onInsert(`\n:::table${attrString}\n${csvRaw.trim()}\n:::\n`);
    onClose();
  };

  const handleDistributeEvenly = () => {
    if (headers.length === 0) return;
    const pct = Math.floor(100 / headers.length);
    setColWidths(headers.map(() => `${pct}%`).join(', '));
  };

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      title="Конструктор таблицы из CSV (СТО п. 6.2)"
      subtitle="Вставьте CSV из Excel, настройте ширины столбцов и кегль шрифта в допустимых пределах"
      maxWidth="2xl"
    >
      <div className="space-y-4">
        <div>
          <label className="block text-xs font-semibold text-ink mb-1">
            Название таблицы (слева без отступа и без точки в конце, СТО п. 6.2.4):
          </label>
          <input
            type="text"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            className="w-full px-3.5 py-2 bg-canvas border border-line rounded-xl text-xs text-ink focus:outline-none focus:ring-2 focus:ring-brand-500/30"
          />
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div>
            <label className="block text-xs font-semibold text-ink mb-1.5">
              Кегль шрифта таблицы (допускается 10–14 pt):
            </label>
            <div className="flex gap-2">
              {[10, 11, 12, 14].map((sz) => (
                <button
                  key={sz}
                  type="button"
                  onClick={() => setFontSize(sz)}
                  className={`flex-1 py-1.5 px-2 rounded-lg text-xs font-semibold border transition-all ${
                    fontSize === sz
                      ? 'bg-brand-600 text-white border-brand-600'
                      : 'bg-canvas text-ink border-line hover:bg-subtle'
                  }`}
                >
                  {sz} pt
                </button>
              ))}
            </div>
          </div>

          <div>
            <div className="flex justify-between items-center mb-1.5">
              <label className="text-xs font-semibold text-ink">Ширины столбцов (%):</label>
              <button
                type="button"
                onClick={handleDistributeEvenly}
                className="text-xs text-brand-700 hover:text-brand-800 font-semibold flex items-center gap-1"
              >
                <Sparkles className="w-3 h-3" /> Поровну
              </button>
            </div>
            <input
              type="text"
              value={colWidths}
              onChange={(e) => setColWidths(e.target.value)}
              className="w-full px-3.5 py-1.5 bg-canvas border border-line rounded-xl text-xs text-ink"
            />
          </div>
        </div>

        <div>
          <div className="flex flex-wrap items-center justify-between gap-2 mb-1.5">
            <label className="text-xs font-semibold text-ink">
              Данные CSV / TSV (первая строка — заголовки граф; пустые ячейки — «-»):
            </label>
            <div className="flex items-center gap-1 text-[11px]">
              <span className="text-muted mr-1">Разделитель:</span>
              {(
                [
                  { id: 'auto', label: `Авто (${effectiveDelimiter === '\t' ? 'Tab' : effectiveDelimiter})` },
                  { id: ',', label: 'Запятая (,)' },
                  { id: ';', label: 'Точка с зпт (;)' },
                  { id: '\t', label: 'Табуляция (TSV)' },
                ] as { id: 'auto' | CsvDelimiter; label: string }[]
              ).map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => setDelimiterMode(opt.id)}
                  className={`px-2 py-0.5 rounded-md border font-semibold transition-colors ${
                    delimiterMode === opt.id
                      ? 'bg-brand-600 text-white border-brand-600'
                      : 'bg-canvas text-ink border-line hover:bg-subtle'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>
          <textarea
            value={csvRaw}
            onChange={(e) => setCsvRaw(e.target.value)}
            rows={5}
            placeholder="Если внутри ячейки есть запятая, выберите разделитель «Точка с зпт (;)» / «Табуляция (TSV)» (вставка из Excel) или заключите ячейку в кавычки &quot;...&quot;"
            className="w-full px-3.5 py-2 bg-canvas border border-line rounded-xl font-mono text-xs text-ink focus:outline-none focus:ring-2 focus:ring-brand-500/30"
          />
          <p className="text-[11px] text-muted mt-1">
            Подсказка: если в ячейках есть запятые — выберите «Точка с зпт (;)», «Табуляция (TSV)» из Excel или заключите текст в кавычки <code>&quot;...&quot;</code>.
          </p>
        </div>

        {mismatchedRowIndices.length > 0 && (
          <div className="p-2.5 bg-amber-50 dark:bg-amber-950/50 border border-amber-200 dark:border-amber-800 rounded-xl text-xs text-amber-800 dark:text-amber-300 flex items-center gap-2">
            <AlertTriangle className="w-4 h-4 shrink-0" />
            <span>
              В строках {mismatchedRowIndices.join(', ')} число столбцов отличается от шапки ({headers.length}). Проверьте разделитель или кавычки.
            </span>
          </div>
        )}

        {headers.length > 0 && (
          <div className="border border-line rounded-xl overflow-hidden bg-surface">
            <div className="px-3 py-1.5 bg-canvas border-b border-line text-[11px] font-semibold text-muted">
              Предпросмотр таблицы ({fontSize} pt, столбцов: {headers.length})
            </div>
            <div className="p-3 overflow-x-auto bg-white text-black">
              <table className="w-full border-collapse border border-black font-gost text-black" style={{ fontSize: `${fontSize}pt` }}>
                <thead>
                  <tr>
                    {headers.map((h, i) => (
                      <th key={i} className="border border-black px-2 py-1 text-center font-bold">
                        {h || '-'}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {bodyRows.map((row, rIdx) => {
                    const isMismatch = row.length !== headers.length;
                    return (
                      <tr key={rIdx} className={isMismatch ? 'bg-amber-100' : undefined}>
                        {row.map((cell, cIdx) => (
                          <td key={cIdx} className="border border-black px-2 py-1">
                            {cell || '-'}
                          </td>
                        ))}
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        )}

        <div className="flex justify-end gap-2.5 pt-2 border-t border-line">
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
            className="px-5 py-2 bg-brand-600 hover:bg-brand-700 text-white rounded-xl text-xs font-bold flex items-center gap-1.5"
          >
            <Check className="w-4 h-4" /> Вставить таблицу
          </button>
        </div>
      </div>
    </Modal>
  );
};
