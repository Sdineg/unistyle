import React from 'react';
import { Modal } from '../UI/Modal';
import { BookOpen, Copy, Check } from 'lucide-react';

interface CheatsheetModalProps {
  isOpen: boolean;
  onClose: () => void;
  onInsertSnippet: (snippet: string) => void;
}

export const CheatsheetModal: React.FC<CheatsheetModalProps> = ({
  isOpen,
  onClose,
  onInsertSnippet,
}) => {
  const [copiedIdx, setCopiedIdx] = React.useState<number | null>(null);

  const SNIPPETS = [
    {
      title: 'Структурные элементы',
      desc: 'Введение, Заключение, Содержание (пишутся ПРОПИСНЫМИ, без номеров)',
      code: '# ВВЕДЕНИЕ\n\nТекст введения...\n\n# ЗАКЛЮЧЕНИЕ\n\nТекст заключения...',
    },
    {
      title: 'Нумерованные разделы и подразделы',
      desc: 'Автоматическая нумерация по ГОСТ (1, 1.1, 1.1.1 без точек на конце)',
      code: '# 1 НАЗВАНИЕ РАЗДЕЛА\n\n## 1.1 Название подраздела\n\n### 1.1.1 Название пункта',
    },
    {
      title: 'Таблица из CSV (с ширинами и размером шрифта)',
      desc: 'Импорт из Excel: запятые, заголовок и настраиваемый кегль',
      code: ':::table [title="Сравнительные результаты", widths="30%,35%,35%", size="12"]\nПоказатель, Метод 1, Метод 2\nСкорость (мс), 120, 85\nПамять (МБ), 32, 24\n:::',
    },
    {
      title: 'Иллюстрации и рисунки',
      desc: 'Центрируются, подпись строго под рисунком: Рисунок N – Название',
      code: '![Архитектурная схема программного комплекса](https://images.unsplash.com/photo-1551288049-bebda4e38f71?w=800)',
    },
    {
      title: 'Математические формулы (LaTeX)',
      desc: 'Автоматическая нумерация справа (1) и экспликация со слова «где»',
      code: '$$ E = m c^2 $$\n\nгде $m$ — масса покоя; $c$ — скорость света в вакууме.',
    },
    {
      title: 'Перечисления (списки) по ГОСТ',
      desc: 'Перед списком двоеточие, пункты с маленькой буквы и точкой с запятой',
      code: 'Для решения задачи выполнены следующие этапы:\n— анализ исходных данных;\n— проектирование архитектуры алгоритма;\n— проведение экспериментальной валидации.',
    },
    {
      title: 'Библиография и ссылки в тексте',
      desc: 'Ссылки в тексте [@key] автоматически конвертируются в [1]',
      code: 'Согласно современным исследованиям [@ivanov2024], данный подход эффективен.\n\n:::bib\n- key: ivanov2024\n  type: book\n  authors: "Иванов И. И."\n  title: "Алгоритмы оптимизации"\n  city: "М."\n  publisher: "Наука"\n  year: 2024\n  pages: 280\n:::',
    },
    {
      title: 'Приложение',
      desc: 'Приложения нумеруются буквами А, Б, В... (исключая Ё, З, Й, О, Ч, Ь, Ъ, Ы)',
      code: ':::appendix [type="обязательное", title="Листинг исходного кода программы"]\nТекст приложения или код...\n:::',
    },
    {
      title: 'Автоматическое Содержание',
      desc: 'Вставляет динамическое оглавление со всеми разделами',
      code: ':::toc',
    },
  ];

  const handleCopy = (code: string, idx: number) => {
    navigator.clipboard.writeText(code);
    setCopiedIdx(idx);
    setTimeout(() => setCopiedIdx(null), 1500);
  };

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      title="Справочник разметки и синтаксиса ГОСТ"
      subtitle="Все конструкции специально адаптированы под требования университетского нормоконтроля"
      maxWidth="2xl"
    >
      <div className="space-y-4 max-h-[65vh] overflow-y-auto pr-1">
        {SNIPPETS.map((s, idx) => (
          <div key={idx} className="p-4 bg-slate-800/50 border border-slate-700/80 rounded-xl space-y-2">
            <div className="flex items-center justify-between">
              <div>
                <h5 className="text-sm font-semibold text-white">{s.title}</h5>
                <p className="text-xs text-slate-400 mt-0.5">{s.desc}</p>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => handleCopy(s.code, idx)}
                  className="px-2.5 py-1 bg-slate-700/70 hover:bg-slate-700 text-slate-300 rounded text-xs flex items-center gap-1 transition-colors"
                >
                  {copiedIdx === idx ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
                  {copiedIdx === idx ? 'Скопировано' : 'Копировать'}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    onInsertSnippet(`\n${s.code}\n`);
                    onClose();
                  }}
                  className="px-2.5 py-1 bg-brand-600/80 hover:bg-brand-600 text-white rounded text-xs font-medium transition-colors"
                >
                  Вставить
                </button>
              </div>
            </div>

            <pre className="p-3 bg-slate-950 text-brand-300 font-mono text-xs rounded-lg overflow-x-auto border border-slate-800/80">
              <code>{s.code}</code>
            </pre>
          </div>
        ))}
      </div>
    </Modal>
  );
};
