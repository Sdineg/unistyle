import React, { useState } from 'react';
import Papa from 'papaparse';
import { Modal } from '../UI/Modal';
import { Table, Sparkles, Check } from 'lucide-react';

interface TableModalProps {
  isOpen: boolean;
  onClose: () => void;
  onInsert: (markdownTable: string) => void;
}

export const TableModal: React.FC<TableModalProps> = ({ isOpen, onClose, onInsert }) => {
  const [title, setTitle] = useState('Сравнительные показатели эффективности');
  const [fontSize, setFontSize] = useState<number>(12);
  const [csvRaw, setCsvRaw] = useState(
    'Параметр, Метод А, Метод Б, Эффект (%)\n' +
    'Время выполнения (мс), 145, 82, +43.4\n' +
    'Объем памяти (МБ), 24.5, 18.2, +25.7\n' +
    'Точность классификации, 0.94, 0.98, +4.2'
  );
  const [colWidths, setColWidths] = useState<string>('35%, 20%, 20%, 25%');

  const parsed = Papa.parse<string[]>(csvRaw.trim(), { skipEmptyLines: 'greedy' });
  const rows: string[][] = (parsed.data as string[][]) || [];
  const headers = rows[0] || [];
  const bodyRows = rows.slice(1);

  const handleInsert = () => {
    let cleanTitle = title.trim();
    if (cleanTitle.endsWith('.')) {
      cleanTitle = cleanTitle.replace(/\.+$/, '');
    }

    const attrParts: string[] = [];
    if (cleanTitle) attrParts.push(`title="${cleanTitle}"`);
    if (colWidths.trim()) attrParts.push(`widths="${colWidths.trim()}"`);
    if (fontSize) attrParts.push(`size="${fontSize}"`);

    const attrString = attrParts.length > 0 ? ` [${attrParts.join(', ')}]` : '';
    const tableBlock = `\n:::table${attrString}\n${csvRaw.trim()}\n:::\n`;

    onInsert(tableBlock);
    onClose();
  };

  const handleDistributeEvenly = () => {
    if (headers.length === 0) return;
    const pct = Math.floor(100 / headers.length);
    const widthsArr = headers.map(() => `${pct}%`);
    setColWidths(widthsArr.join(', '));
  };

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      title="Конструктор таблицы (CSV / Табличные данные)"
      subtitle="Вставьте CSV из Excel, укажите ширину колонок и размер шрифта по ГОСТ"
      maxWidth="2xl"
    >
      <div className="space-y-4">
        {/* Title input */}
        <div>
          <label className="block text-xs font-medium text-slate-300 mb-1.5">
            Название таблицы (без точки на конце, ГОСТ 7.32):
          </label>
          <input
            type="text"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder="Например: Результаты сравнительного анализа"
            className="w-full px-3.5 py-2 bg-slate-800/80 border border-slate-700 rounded-lg text-sm text-white placeholder-slate-500 focus:outline-none focus:ring-2 focus:ring-brand-500 focus:border-transparent"
          />
        </div>

        {/* Font size & Widths controls */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div>
            <label className="block text-xs font-medium text-slate-300 mb-1.5">
              Кегль шрифта (ГОСТ допускает 10, 11, 12 или 14 pt):
            </label>
            <div className="flex gap-2">
              {[10, 11, 12, 14].map((sz) => (
                <button
                  key={sz}
                  type="button"
                  onClick={() => setFontSize(sz)}
                  className={`flex-1 py-1.5 px-3 rounded-lg text-xs font-medium transition-all ${
                    fontSize === sz
                      ? 'bg-brand-600 text-white shadow-sm ring-1 ring-brand-400'
                      : 'bg-slate-800 text-slate-300 hover:bg-slate-700'
                  }`}
                >
                  {sz} pt {sz === 12 && '(Стандарт)'}
                </button>
              ))}
            </div>
          </div>

          <div>
            <div className="flex justify-between items-center mb-1.5">
              <label className="text-xs font-medium text-slate-300">Ширины колонок (%):</label>
              <button
                type="button"
                onClick={handleDistributeEvenly}
                className="text-xs text-brand-400 hover:text-brand-300 flex items-center gap-1"
              >
                <Sparkles className="w-3 h-3" /> Поровну
              </button>
            </div>
            <input
              type="text"
              value={colWidths}
              onChange={(e) => setColWidths(e.target.value)}
              placeholder="30%, 35%, 35%"
              className="w-full px-3.5 py-2 bg-slate-800/80 border border-slate-700 rounded-lg text-sm text-white placeholder-slate-500 focus:outline-none focus:ring-2 focus:ring-brand-500 focus:border-transparent"
            />
          </div>
        </div>

        {/* Raw CSV editor */}
        <div>
          <label className="block text-xs font-medium text-slate-300 mb-1.5">
            Данные в формате CSV (разделитель — запятая, переносы строк):
          </label>
          <textarea
            value={csvRaw}
            onChange={(e) => setCsvRaw(e.target.value)}
            rows={5}
            className="w-full px-3.5 py-2.5 bg-slate-950 font-mono text-xs text-slate-200 border border-slate-700/80 rounded-lg focus:outline-none focus:ring-2 focus:ring-brand-500 focus:border-transparent"
            placeholder="Заголовок 1, Заголовок 2, Заголовок 3..."
          />
        </div>

        {/* Live Grid Preview */}
        {rows.length > 0 && (
          <div>
            <div className="text-xs font-medium text-slate-400 mb-2 flex items-center gap-1.5">
              <Table className="w-3.5 h-3.5 text-brand-400" />
              Предпросмотр таблицы (Таблица – {title || 'Без названия'}):
            </div>
            <div className="overflow-x-auto border border-slate-700 rounded-lg bg-white text-slate-900 p-2">
              <table className="w-full text-left border-collapse text-xs font-gost">
                <thead>
                  <tr className="border-b-2 border-slate-900 bg-slate-50">
                    {headers.map((h, i) => (
                      <th key={i} className="border border-slate-400 px-2.5 py-1.5 font-bold">
                        {h || '—'}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {bodyRows.map((r, ri) => (
                    <tr key={ri} className="border-b border-slate-300 hover:bg-slate-50">
                      {r.map((cell, ci) => (
                        <td key={ci} className="border border-slate-400 px-2.5 py-1.5">
                          {cell.trim() || '—'}
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {/* Action buttons */}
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
            className="px-5 py-2 bg-gradient-to-r from-brand-600 to-brand-500 hover:from-brand-500 hover:to-brand-400 text-white rounded-xl text-sm font-semibold shadow-lg shadow-brand-500/25 flex items-center gap-2 transition-all"
          >
            <Check className="w-4 h-4" /> Вставить в документ
          </button>
        </div>
      </div>
    </Modal>
  );
};
