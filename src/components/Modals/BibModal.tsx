import React, { useEffect, useState } from 'react';
import { Modal } from '../UI/Modal';
import { BibSource, BibSourceRecord } from '../../types/document';
import { formatStoBibRecord } from '../../core/bibEngine';
import { apiCreateBibSource, apiDeleteBibSource, apiListBibSources } from '../../api/client';
import { BookOpen, FileText, Globe, Bookmark, Award, Check, Trash2, Library } from 'lucide-react';

interface BibModalProps {
  isOpen: boolean;
  onClose: () => void;
  onInsert: (bibEntrySnippet: string) => void;
  isAuthenticated: boolean;
}

export const BibModal: React.FC<BibModalProps> = ({
  isOpen,
  onClose,
  onInsert,
  isAuthenticated,
}) => {
  const [tab, setTab] = useState<'new' | 'library'>('new');
  const [type, setType] = useState<BibSource['type']>('book');
  const [citeKey, setCiteKey] = useState<string>('source1');
  const [authors, setAuthors] = useState<string>('Иванов И. И., Петров П. П.');
  const [title, setTitle] = useState<string>('Методы обработки текстовых данных');
  const [year, setYear] = useState<string>('2024');
  const [city, setCity] = useState<string>('М.');
  const [publisher, setPublisher] = useState<string>('Наука');
  const [pages, setPages] = useState<string>('240');
  const [url, setUrl] = useState<string>('https://example.com/article');
  const [accessDate, setAccessDate] = useState<string>('10.05.2026');
  const [journal, setJournal] = useState<string>('Компьютерная оптика');
  const [volume, setVolume] = useState<string>('48');
  const [issue, setIssue] = useState<string>('3');
  const [gostNumber, setGostNumber] = useState<string>('СТО СГАУ 02068410-004-2018');
  const [saveToLibrary, setSaveToLibrary] = useState<boolean>(true);
  const [savedSources, setSavedSources] = useState<BibSourceRecord[]>([]);

  useEffect(() => {
    if (isOpen && isAuthenticated) {
      apiListBibSources()
        .then(setSavedSources)
        .catch(() => {});
    }
  }, [isOpen, isAuthenticated]);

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
    volume,
    issue,
    gostNumber,
  };

  const previewFormatted = formatStoBibRecord(currentSource);

  const buildYamlSnippet = (s: {
    citeKey: string;
    type: BibSource['type'];
    title: string;
    authors?: string | null;
    year?: string | null;
    city?: string | null;
    publisher?: string | null;
    pages?: string | null;
    journal?: string | null;
    volume?: string | null;
    issue?: string | null;
    url?: string | null;
    accessDate?: string | null;
    gostNumber?: string | null;
  }) => {
    let block = `- key: ${s.citeKey.trim() || 'source'}\n  type: ${s.type}\n  title: "${s.title.trim()}"`;
    if (s.authors?.trim()) block += `\n  authors: "${s.authors.trim()}"`;
    if (s.year?.trim()) block += `\n  year: ${s.year.trim()}`;
    if (s.city?.trim() && (s.type === 'book' || s.type === 'gost' || s.type === 'web'))
      block += `\n  city: "${s.city.trim()}"`;
    if (s.publisher?.trim() && (s.type === 'book' || s.type === 'gost'))
      block += `\n  publisher: "${s.publisher.trim()}"`;
    if (s.pages?.trim()) block += `\n  pages: ${s.pages.trim()}`;
    if (s.journal?.trim() && (s.type === 'article' || s.type === 'web' || s.type === 'legislation'))
      block += `\n  journal: "${s.journal.trim()}"`;
    if (s.volume?.trim() && s.type === 'article') block += `\n  volume: "${s.volume.trim()}"`;
    if (s.issue?.trim() && s.type === 'article') block += `\n  issue: "${s.issue.trim()}"`;
    if (s.url?.trim() && (s.type === 'web' || s.type === 'legislation'))
      block += `\n  url: "${s.url.trim()}"`;
    if (s.accessDate?.trim() && s.type === 'web') block += `\n  accessDate: "${s.accessDate.trim()}"`;
    if (s.gostNumber?.trim() && s.type === 'gost') block += `\n  gostNumber: "${s.gostNumber.trim()}"`;
    return block;
  };

  const handleInsert = async () => {
    const snippet = buildYamlSnippet({
      citeKey,
      type,
      title,
      authors,
      year,
      city,
      publisher,
      pages,
      journal,
      volume,
      issue,
      url,
      accessDate,
      gostNumber,
    });

    if (isAuthenticated && saveToLibrary) {
      try {
        await apiCreateBibSource({
          cite_key: citeKey.trim() || 'source',
          source_type: type,
          authors: authors.trim() || undefined,
          title: title.trim(),
          year: year.trim() || undefined,
          city: city.trim() || undefined,
          publisher: publisher.trim() || undefined,
          pages: pages.trim() || undefined,
          url: url.trim() || undefined,
          access_date: accessDate.trim() || undefined,
          journal: journal.trim() || undefined,
          volume: volume.trim() || undefined,
          issue: issue.trim() || undefined,
          gost_number: gostNumber.trim() || undefined,
        });
      } catch {
        // Non-blocking
      }
    }

    onInsert(snippet);
    onClose();
  };

  const handleInsertFromLibrary = (src: BibSourceRecord) => {
    const snippet = buildYamlSnippet({
      citeKey: src.cite_key,
      type: src.source_type,
      title: src.title,
      authors: src.authors,
      year: src.year,
      city: src.city,
      publisher: src.publisher,
      pages: src.pages,
      journal: src.journal,
      volume: src.volume,
      issue: src.issue,
      url: src.url,
      accessDate: src.access_date,
      gostNumber: src.gost_number,
    });
    onInsert(snippet);
    onClose();
  };

  const handleDeleteFromLibrary = async (id: string) => {
    try {
      await apiDeleteBibSource(id);
      setSavedSources((prev) => prev.filter((s) => s.id !== id));
    } catch {
      // ignore
    }
  };

  const TYPES = [
    { id: 'book' as const, label: 'Книга', icon: BookOpen },
    { id: 'article' as const, label: 'Статья', icon: FileText },
    { id: 'web' as const, label: 'Эл. ресурс', icon: Globe },
    { id: 'gost' as const, label: 'ГОСТ / СТО', icon: Bookmark },
    { id: 'legislation' as const, label: 'Закон', icon: Award },
  ];

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      title="Библиография (ГОСТ 7.1-2003 / СТО СГАУ п. 5.9)"
      subtitle="Выберите тип источника — обязательные поля и разделители «. – » сформируются по стандарту"
      maxWidth="xl"
    >
      <div className="space-y-4">
        {isAuthenticated && (
          <div className="flex border-b border-line">
            <button
              type="button"
              onClick={() => setTab('new')}
              className={`pb-2 px-4 text-xs font-bold border-b-2 transition-all ${
                tab === 'new' ? 'border-brand-600 text-brand-700' : 'border-transparent text-muted'
              }`}
            >
              Создать запись
            </button>
            <button
              type="button"
              onClick={() => setTab('library')}
              className={`pb-2 px-4 text-xs font-bold border-b-2 transition-all flex items-center gap-1.5 ${
                tab === 'library' ? 'border-brand-600 text-brand-700' : 'border-transparent text-muted'
              }`}
            >
              <Library className="w-3.5 h-3.5" /> Моя библиотека ({savedSources.length})
            </button>
          </div>
        )}

        {tab === 'library' && isAuthenticated ? (
          <div className="max-h-80 overflow-y-auto space-y-2.5">
            {savedSources.length === 0 ? (
              <div className="py-10 text-center text-xs text-muted">
                В вашей библиотеке пока нет сохранённых источников.
              </div>
            ) : (
              savedSources.map((src) => (
                <div
                  key={src.id}
                  className="p-3 bg-canvas border border-line rounded-xl flex items-start justify-between gap-3"
                >
                  <div className="min-w-0">
                    <div className="text-[11px] font-mono font-bold text-brand-700">[@{src.cite_key}]</div>
                    <div className="text-xs font-gost text-ink mt-1">{src.formatted_text}</div>
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0">
                    <button
                      type="button"
                      onClick={() => handleInsertFromLibrary(src)}
                      className="px-2.5 py-1 bg-brand-600 hover:bg-brand-700 text-white rounded-lg text-[11px] font-semibold"
                    >
                      Вставить
                    </button>
                    <button
                      type="button"
                      onClick={() => handleDeleteFromLibrary(src.id)}
                      className="p-1 text-muted hover:text-rose-600 rounded-lg"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              ))
            )}
          </div>
        ) : (
          <>
            <div className="grid grid-cols-2 sm:grid-cols-5 gap-2">
              {TYPES.map((t) => {
                const Icon = t.icon;
                const active = type === t.id;
                return (
                  <button
                    key={t.id}
                    type="button"
                    onClick={() => setType(t.id)}
                    className={`p-2.5 rounded-xl border flex flex-col items-center justify-center gap-1.5 transition-all text-xs font-semibold ${
                      active
                        ? 'border-brand-600 bg-brand-50 dark:bg-brand-950/60 text-brand-700 dark:text-brand-300'
                        : 'border-line bg-canvas text-muted hover:text-ink hover:bg-subtle'
                    }`}
                  >
                    <Icon className="w-4 h-4" />
                    <span>{t.label}</span>
                  </button>
                );
              })}
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-semibold text-ink mb-1">
                  Ключ для ссылки в тексте:
                </label>
                <input
                  type="text"
                  value={citeKey}
                  onChange={(e) => setCiteKey(e.target.value.replace(/[^a-zA-Z0-9_-]/g, ''))}
                  className="w-full px-3 py-1.5 bg-canvas border border-line rounded-lg text-xs font-mono text-brand-700"
                />
                <p className="text-[11px] text-muted mt-1">
                  В тексте: <span className="font-mono font-semibold text-brand-700">[@{citeKey || 'key'}]</span> → [1]
                </p>
              </div>

              <div>
                <label className="block text-xs font-semibold text-ink mb-1">
                  {type === 'gost' ? 'Обозначение стандарта:' : 'Авторы (через запятую):'}
                </label>
                {type === 'gost' ? (
                  <input
                    type="text"
                    value={gostNumber}
                    onChange={(e) => setGostNumber(e.target.value)}
                    className="w-full px-3 py-1.5 bg-canvas border border-line rounded-lg text-xs text-ink"
                  />
                ) : (
                  <input
                    type="text"
                    value={authors}
                    onChange={(e) => setAuthors(e.target.value)}
                    className="w-full px-3 py-1.5 bg-canvas border border-line rounded-lg text-xs text-ink"
                  />
                )}
              </div>
            </div>

            <div>
              <label className="block text-xs font-semibold text-ink mb-1">Заглавие источника:</label>
              <input
                type="text"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                className="w-full px-3.5 py-2 bg-canvas border border-line rounded-lg text-xs text-ink"
              />
            </div>

            {type === 'article' && (
              <div className="space-y-2.5">
                <div>
                  <label className="block text-xs font-semibold text-ink mb-1">Журнал / Сборник:</label>
                  <input
                    type="text"
                    value={journal}
                    onChange={(e) => setJournal(e.target.value)}
                    className="w-full px-3 py-1.5 bg-canvas border border-line rounded-lg text-xs text-ink"
                  />
                </div>
                <div className="grid grid-cols-3 gap-2.5">
                  <div>
                    <label className="block text-xs font-semibold text-ink mb-1">Том (Т.):</label>
                    <input
                      type="text"
                      value={volume}
                      onChange={(e) => setVolume(e.target.value)}
                      placeholder="48"
                      className="w-full px-3 py-1.5 bg-canvas border border-line rounded-lg text-xs text-ink"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-ink mb-1">Номер (№):</label>
                    <input
                      type="text"
                      value={issue}
                      onChange={(e) => setIssue(e.target.value)}
                      placeholder="3"
                      className="w-full px-3 py-1.5 bg-canvas border border-line rounded-lg text-xs text-ink"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-ink mb-1">Страницы (С.):</label>
                    <input
                      type="text"
                      value={pages}
                      onChange={(e) => setPages(e.target.value)}
                      placeholder="12–24"
                      className="w-full px-3 py-1.5 bg-canvas border border-line rounded-lg text-xs text-ink"
                    />
                  </div>
                </div>
              </div>
            )}

            {(type === 'book' || type === 'gost') && (
              <div className="grid grid-cols-4 gap-2.5">
                <div>
                  <label className="block text-xs font-semibold text-ink mb-1">Город:</label>
                  <input
                    type="text"
                    value={city}
                    onChange={(e) => setCity(e.target.value)}
                    className="w-full px-3 py-1.5 bg-canvas border border-line rounded-lg text-xs text-ink"
                  />
                </div>
                <div className="col-span-2">
                  <label className="block text-xs font-semibold text-ink mb-1">Издательство:</label>
                  <input
                    type="text"
                    value={publisher}
                    onChange={(e) => setPublisher(e.target.value)}
                    className="w-full px-3 py-1.5 bg-canvas border border-line rounded-lg text-xs text-ink"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-ink mb-1">Страниц:</label>
                  <input
                    type="text"
                    value={pages}
                    onChange={(e) => setPages(e.target.value)}
                    className="w-full px-3 py-1.5 bg-canvas border border-line rounded-lg text-xs text-ink"
                  />
                </div>
              </div>
            )}

            {type === 'web' && (
              <div className="grid grid-cols-3 gap-2.5">
                <div className="col-span-2">
                  <label className="block text-xs font-semibold text-ink mb-1">URL-адрес:</label>
                  <input
                    type="text"
                    value={url}
                    onChange={(e) => setUrl(e.target.value)}
                    className="w-full px-3 py-1.5 bg-canvas border border-line rounded-lg text-xs text-ink"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-ink mb-1">Дата обращения:</label>
                  <input
                    type="text"
                    value={accessDate}
                    onChange={(e) => setAccessDate(e.target.value)}
                    className="w-full px-3 py-1.5 bg-canvas border border-line rounded-lg text-xs text-ink"
                  />
                </div>
              </div>
            )}

            <div className="flex items-center justify-between gap-4">
              <div>
                <label className="block text-xs font-semibold text-ink mb-1">Год издания:</label>
                <input
                  type="text"
                  value={year}
                  onChange={(e) => setYear(e.target.value)}
                  className="w-24 px-3 py-1.5 bg-canvas border border-line rounded-lg text-xs text-ink"
                />
              </div>

              {isAuthenticated && (
                <label className="flex items-center gap-2 text-xs text-ink cursor-pointer pt-4">
                  <input
                    type="checkbox"
                    checked={saveToLibrary}
                    onChange={(e) => setSaveToLibrary(e.target.checked)}
                    className="rounded border-line text-brand-600"
                  />
                  <span>Сохранить также в мою библиотеку (БД)</span>
                </label>
              )}
            </div>

            <div className="p-3 bg-canvas rounded-xl border border-line">
              <div className="text-[11px] font-semibold text-muted mb-1">
                Предпросмотр записи по СТО СГАУ п. 5.9.1 (нумерация без точки):
              </div>
              <div className="text-xs font-gost text-black bg-white p-2.5 rounded-lg border border-line">
                1 {previewFormatted}
              </div>
            </div>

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
                <Check className="w-4 h-4" /> Добавить в список источников
              </button>
            </div>
          </>
        )}
      </div>
    </Modal>
  );
};
