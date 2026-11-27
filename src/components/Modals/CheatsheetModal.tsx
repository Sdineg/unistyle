import React from 'react';
import { Modal } from '../UI/Modal';
import { Copy, Check } from 'lucide-react';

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
      title: 'Структурные элементы (СТО п. 4.1.2)',
      desc: 'РЕФЕРАТ, СОДЕРЖАНИЕ, ВВЕДЕНИЕ, ЗАКЛЮЧЕНИЕ — прописными по центру без номера и точки',
      code: '# ВВЕДЕНИЕ\n\nТекст введения...\n\n# ЗАКЛЮЧЕНИЕ\n\nТекст заключения...',
    },
    {
      title: 'Разделы и подразделы (СТО п. 4.1.4–4.1.7)',
      desc: 'Автоматическая нумерация 1, 1.1, 1.1.1 (вводить номера вручную не нужно)',
      code: '# Название раздела\n\n## Название подраздела\n\n### Название пункта',
    },
    {
      title: 'Абзацы в Markdown (два Enter)',
      desc: 'Чтобы начать новый абзац с красной строкой, оставьте между строками пустую строку',
      code: 'Первый абзац текста.\n\nВторой абзац начинается после пустой строки.',
    },
    {
      title: 'Многоуровневое перечисление (СТО п. 4.1.10)',
      desc: 'Уровни: строчные буквы а) (без ё, з, й, о, ч, ь, ы, ъ), арабские цифры 1), дефис -',
      code: 'Основные этапы работы:\nа) первый этап;\nб) второй этап:\n  1) подпункт первый;\n  2) подпункт второй:\n    - деталь первая;\n    - деталь вторая;\nв) завершающий этап.',
    },
    {
      title: 'Таблица из CSV (СТО п. 6.2)',
      desc: 'Надпись «Таблица N – Название» слева без отступа; пустые ячейки — «-»',
      code: ':::table [title="Сравнительные показатели", widths="30%,35%,35%", size="12"]\nПоказатель, Вариант 1, Вариант 2\nСкорость (мс), 120, 85\nОтказы, -, 0\n:::',
    },
    {
      title: 'Формулы LaTeX (СТО п. 6.3)',
      desc: 'Отдельная строка с номером справа (1) и пояснением со слова «где» без двоеточия',
      code: '$$ \\rho = \\frac{m}{V} $$\n\nгде $m$ – масса образца, кг; $V$ – объем образца, м$^3$.',
    },
    {
      title: 'Библиография (ГОСТ 7.1-2003 / СТО п. 5.9)',
      desc: 'Ссылки [@key] нумеруются в порядке упоминания; список нумеруется без точки',
      code: 'Правила оформления приведены в стандарте [@stosgau2018].\n\n:::bib\n- key: stosgau2018\n  type: gost\n  gostNumber: СТО СГАУ 02068410-004-2018\n  title: Общие требования к учебным текстовым документам\n  city: Самара\n  publisher: Самар. ун-т\n  year: 2019\n  pages: 37\n:::',
    },
    {
      title: 'Приложение (СТО п. 5.10)',
      desc: 'С новой страницы; буквы кроме Ё, З, Й, О, Ч, Ь, Ъ, Ы',
      code: ':::appendix [type="обязательное", title="Листинг программного модуля"]\nТекст или фрагмент кода...\n:::',
    },
    {
      title: 'Автособираемое Содержание',
      desc: 'Вставляет оглавление на основе заголовков документа',
      code: ':::toc',
    },
  ];

  const handleCopy = async (code: string, idx: number) => {
    let ok = false;
    if (navigator.clipboard?.writeText) {
      try {
        await navigator.clipboard.writeText(code);
        ok = true;
      } catch {
        ok = false;
      }
    }
    if (!ok) {
      try {
        const tmp = document.createElement('textarea');
        tmp.value = code;
        tmp.style.position = 'fixed';
        tmp.style.opacity = '0';
        document.body.appendChild(tmp);
        tmp.select();
        ok = document.execCommand('copy');
        document.body.removeChild(tmp);
      } catch {
        ok = false;
      }
    }
    if (ok) {
      setCopiedIdx(idx);
      setTimeout(() => setCopiedIdx(null), 1500);
    }
  };

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      title="Справочник синтаксиса (СТО СГАУ 02068410-004-2018)"
      subtitle="Контекстные конструкции для быстрого оформления отчетов и ВКР Самарского университета"
      maxWidth="2xl"
    >
      <div className="space-y-3.5 max-h-[65vh] overflow-y-auto pr-1">
        {SNIPPETS.map((s, idx) => (
          <div key={idx} className="bg-canvas border border-line rounded-xl p-3.5 space-y-2">
            <div className="flex items-start justify-between gap-3">
              <div>
                <div className="text-xs font-bold text-ink">{s.title}</div>
                <div className="text-[11px] text-muted mt-0.5">{s.desc}</div>
              </div>
              <div className="flex items-center gap-1.5 shrink-0">
                <button
                  type="button"
                  onClick={() => handleCopy(s.code, idx)}
                  className="p-1.5 bg-surface hover:bg-subtle text-muted hover:text-ink border border-line rounded-lg transition-colors"
                  title="Копировать"
                >
                  {copiedIdx === idx ? <Check className="w-3.5 h-3.5 text-emerald-600" /> : <Copy className="w-3.5 h-3.5" />}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    onInsertSnippet(`\n${s.code}\n`);
                    onClose();
                  }}
                  className="px-2.5 py-1 bg-brand-600 hover:bg-brand-700 text-white rounded-lg text-[11px] font-bold transition-colors"
                >
                  Вставить
                </button>
              </div>
            </div>
            <pre className="p-2.5 bg-surface border border-line rounded-lg text-[11px] font-mono text-ink overflow-x-auto leading-relaxed">
              {s.code}
            </pre>
          </div>
        ))}
      </div>
    </Modal>
  );
};
