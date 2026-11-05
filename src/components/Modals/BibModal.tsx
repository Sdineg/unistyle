import React, { useState } from 'react';
import { Modal } from '../UI/Modal';
import { BibSource } from '../../types/document';
import { formatGostBibRecord } from '../../core/bibEngine';
import { BookOpen, FileText, Globe, Bookmark, Award, Check } from 'lucide-react';

interface BibModalProps {
  isOpen: boolean;
  onClose: () => void;
  onInsert: (bibMarkdown: string) => void;
}

export const BibModal: React.FC<BibModalProps> = ({ isOpen, onClose, onInsert }) => {
  const [type, setType] = useState<BibSource['type']>('book');
  const [citeKey, setCiteKey] = useState<string>('source1');
  const [authors, setAuthors] = useState<string>('Иванов И. И., Петров П. П.');
  const [title, setTitle] = useState<string>('Методы обработки текстовых данных');
  const [year, setYear] = useState<string>('2024');
  const [city, setCity] = useState<string>('М.');
  const [publisher, setPublisher] = useState<string>('Наука');
  const [pages, setPages] = useState<string>('240');
  const [url, setUrl] = useState<string>('https://example.com/article');
  const [accessDate, setAccessDate] = useState<string>('04.11.2026');
  const [journal, setJournal] = useState<string>('Программная инженерия');
  const [issue, setIssue] = useState<string>('3');
  const [gostNumber, setGostNumber] = useState<string>('ГОСТ 7.32-2017');

  const currentSource: BibSource = {
    id: citeKey || 'ref1',
    citeKey: citeKey || 'ref1',
    type,
    authors,
    title,
    year,
    city,
    publisher,
    pages,
    url,
    accessDate,
    journal,
    issue,
    gostNumber,
  };

  const previewFormatted = formatGostBibRecord(currentSource);

  const handleInsert = () => {
    let block = `
- key: ${citeKey.trim() || 'source'}
  type: ${type}
  title: "${title.trim()}"`;

    if (authors.trim()) block += `\n  authors: "${authors.trim()}"`;
    if (year.trim()) block += `\n  year: ${year.trim()}`;
    if (city.trim() && (type === 'book' || type === 'gost')) block += `\n  city: "${city.trim()}"`;
    if (publisher.trim() && (type === 'book' || type === 'gost')) block += `\n  publisher: "${publisher.trim()}"`;
    if (pages.trim()) block += `\n  pages: ${pages.trim()}`;
    if (journal.trim() && type === 'article') block += `\n  journal: "${journal.trim()}"`;
    if (issue.trim() && type === 'article') block += `\n  issue: "${issue.trim()}"`;
    if (url.trim() && (type === 'web' || type === 'legislation')) block += `\n  url: "${url.trim()}"`;
    if (accessDate.trim() && type === 'web') block += `\n  accessDate: "${accessDate.trim()}"`;
    if (gostNumber.trim() && type === 'gost') block += `\n  gostNumber: "${gostNumber.trim()}"`;

    onInsert(block + '\n');
    onClose();
  };

  const TYPES = [
    { id: 'book' as const, label: 'Книга', icon: BookOpen },
    { id: 'article' as const, label: 'Статья в журнале', icon: FileText },
    { id: 'web' as const, label: 'Сайт / Интернет', icon: Globe },
    { id: 'gost' as const, label: 'ГОСТ / Стандарт', icon: Bookmark },
    { id: 'legislation' as const, label: 'Закон / Норматив', icon: Award },
  ];

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      title="Мастер библиографического описания (ГОСТ 7.0.5-2008)"
      subtitle="Выберите тип источника — поля сформируются автоматически по правилам нормоконтроля"
      maxWidth="xl"
    >
      <div className="space-y-4">
        {/* Source types */}
        <div className="grid grid-cols-2 sm:grid-cols-5 gap-2">
          {TYPES.map((t) => {
            const Icon = t.icon;
            const active = type === t.id;
            return (
              <button
                key={t.id}
                type="button"
                onClick={() => setType(t.id)}
                className={`p-2.5 rounded-xl border flex flex-col items-center justify-center gap-1.5 transition-all text-xs font-medium ${
                  active
                    ? 'border-brand-500 bg-brand-500/10 text-brand-300 shadow-sm'
                    : 'border-slate-800 bg-slate-800/40 text-slate-400 hover:text-slate-200 hover:bg-slate-800'
                }`}
              >
                <Icon className={`w-4 h-4 ${active ? 'text-brand-400' : 'text-slate-400'}`} />
                <span>{t.label}</span>
              </button>
            );
          })}
        </div>

        {/* Cite key */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          <div>
            <label className="block text-xs font-medium text-slate-300 mb-1">
              Ключ для ссылки в тексте (citeKey):
            </label>
            <div className="relative">
              <input
                type="text"
                value={citeKey}
                onChange={(e) => setCiteKey(e.target.value.replace(/[^a-zA-Z0-9_-]/g, ''))}
                placeholder="ivanov2024"
                className="w-full px-3 py-1.5 bg-slate-800/80 border border-slate-700 rounded-lg text-xs font-mono text-brand-300 focus:outline-none focus:ring-2 focus:ring-brand-500"
              />
            </div>
            <p className="text-[11px] text-slate-400 mt-1">
              В тексте вставляется как: <span className="text-brand-300 font-mono">[@{citeKey || 'key'}]</span>
            </p>
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-300 mb-1">
              {type === 'gost' ? 'Обозначение стандарта:' : 'Авторы (Фамилия И. О.):'}
            </label>
            {type === 'gost' ? (
              <input
                type="text"
                value={gostNumber}
                onChange={(e) => setGostNumber(e.target.value)}
                placeholder="ГОСТ 7.32-2017"
                className="w-full px-3 py-1.5 bg-slate-800/80 border border-slate-700 rounded-lg text-xs text-white focus:outline-none focus:ring-2 focus:ring-brand-500"
              />
            ) : (
              <input
                type="text"
                value={authors}
                onChange={(e) => setAuthors(e.target.value)}
                placeholder="Иванов И. И., Петров П. П."
                className="w-full px-3 py-1.5 bg-slate-800/80 border border-slate-700 rounded-lg text-xs text-white focus:outline-none focus:ring-2 focus:ring-brand-500"
              />
            )}
          </div>
        </div>

        {/* Title */}
        <div>
          <label className="block text-xs font-medium text-slate-300 mb-1">
            Название {type === 'web' ? 'интернет-ресурса' : type === 'article' ? 'статьи' : 'произведения'}:
          </label>
          <input
            type="text"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder="Полное наименование источника"
            className="w-full px-3.5 py-2 bg-slate-800/80 border border-slate-700 rounded-lg text-xs text-white focus:outline-none focus:ring-2 focus:ring-brand-500"
          />
        </div>

        {/* Dynamic Fields */}
        {type === 'article' && (
          <div className="grid grid-cols-3 gap-3">
            <div>
              <label className="block text-xs font-medium text-slate-300 mb-1">Название журнала:</label>
              <input
                type="text"
                value={journal}
                onChange={(e) => setJournal(e.target.value)}
                placeholder="Информационные технологии"
                className="w-full px-3 py-1.5 bg-slate-800/80 border border-slate-700 rounded-lg text-xs text-white focus:outline-none focus:ring-2 focus:ring-brand-500"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-300 mb-1">Номер / Выпуск:</label>
              <input
                type="text"
                value={issue}
                onChange={(e) => setIssue(e.target.value)}
                placeholder="4"
                className="w-full px-3 py-1.5 bg-slate-800/80 border border-slate-700 rounded-lg text-xs text-white focus:outline-none focus:ring-2 focus:ring-brand-500"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-300 mb-1">Страницы (С.):</label>
              <input
                type="text"
                value={pages}
                onChange={(e) => setPages(e.target.value)}
                placeholder="15–24"
                className="w-full px-3 py-1.5 bg-slate-800/80 border border-slate-700 rounded-lg text-xs text-white focus:outline-none focus:ring-2 focus:ring-brand-500"
              />
            </div>
          </div>
        )}

        {type === 'book' && (
          <div className="grid grid-cols-4 gap-3">
            <div>
              <label className="block text-xs font-medium text-slate-300 mb-1">Город:</label>
              <input
                type="text"
                value={city}
                onChange={(e) => setCity(e.target.value)}
                placeholder="М. или СПб."
                className="w-full px-3 py-1.5 bg-slate-800/80 border border-slate-700 rounded-lg text-xs text-white focus:outline-none focus:ring-2 focus:ring-brand-500"
              />
            </div>
            <div className="col-span-2">
              <label className="block text-xs font-medium text-slate-300 mb-1">Издательство:</label>
              <input
                type="text"
                value={publisher}
                onChange={(e) => setPublisher(e.target.value)}
                placeholder="Наука, Юрайт, БХВ"
                className="w-full px-3 py-1.5 bg-slate-800/80 border border-slate-700 rounded-lg text-xs text-white focus:outline-none focus:ring-2 focus:ring-brand-500"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-300 mb-1">Всего страниц:</label>
              <input
                type="text"
                value={pages}
                onChange={(e) => setPages(e.target.value)}
                placeholder="320"
                className="w-full px-3 py-1.5 bg-slate-800/80 border border-slate-700 rounded-lg text-xs text-white focus:outline-none focus:ring-2 focus:ring-brand-500"
              />
            </div>
          </div>
        )}

        {type === 'web' && (
          <div className="grid grid-cols-3 gap-3">
            <div className="col-span-2">
              <label className="block text-xs font-medium text-slate-300 mb-1">URL адрес:</label>
              <input
                type="text"
                value={url}
                onChange={(e) => setUrl(e.target.value)}
                placeholder="https://docs.example.com"
                className="w-full px-3 py-1.5 bg-slate-800/80 border border-slate-700 rounded-lg text-xs text-white focus:outline-none focus:ring-2 focus:ring-brand-500"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-300 mb-1">Дата обращения:</label>
              <input
                type="text"
                value={accessDate}
                onChange={(e) => setAccessDate(e.target.value)}
                placeholder="04.11.2026"
                className="w-full px-3 py-1.5 bg-slate-800/80 border border-slate-700 rounded-lg text-xs text-white focus:outline-none focus:ring-2 focus:ring-brand-500"
              />
            </div>
          </div>
        )}

        <div>
          <label className="block text-xs font-medium text-slate-300 mb-1">Год издания / публикации:</label>
          <input
            type="text"
            value={year}
            onChange={(e) => setYear(e.target.value)}
            placeholder="2024"
            className="w-24 px-3 py-1.5 bg-slate-800/80 border border-slate-700 rounded-lg text-xs text-white focus:outline-none focus:ring-2 focus:ring-brand-500"
          />
        </div>

        {/* Live formatted output according to GOST 7.0.5 */}
        <div className="p-3 bg-slate-950 rounded-xl border border-slate-800">
          <div className="text-[11px] font-medium text-slate-400 mb-1">
            Как запись будет выглядеть в Списке использованных источников:
          </div>
          <div className="text-xs font-gost text-white bg-slate-900 p-2.5 rounded-lg border border-slate-800">
            1. {previewFormatted}
          </div>
        </div>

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
            className="px-5 py-2 bg-gradient-to-r from-brand-600 to-brand-500 hover:from-brand-500 hover:to-brand-400 text-white rounded-xl text-sm font-semibold shadow-lg shadow-brand-500/25 flex items-center gap-2 transition-all"
          >
            <Check className="w-4 h-4" /> Добавить в библиографию
          </button>
        </div>
      </div>
    </Modal>
  );
};
