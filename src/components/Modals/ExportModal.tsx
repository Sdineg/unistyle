import React from 'react';
import { Modal } from '../UI/Modal';
import { FileText, Download, Code, Printer, Sparkles } from 'lucide-react';
import { saveAs } from 'file-saver';

interface ExportModalProps {
  isOpen: boolean;
  onClose: () => void;
  onExportDocx: () => void;
  markdown: string;
}

export const ExportModal: React.FC<ExportModalProps> = ({
  isOpen,
  onClose,
  onExportDocx,
  markdown,
}) => {
  const handleExportMarkdownWithBase64 = () => {
    const blob = new Blob([markdown], { type: 'text/markdown;charset=utf-8' });
    saveAs(blob, 'document-gost-full.md');
    onClose();
  };

  const handleExportCleanMarkdown = () => {
    // Replace giant base64 data URLs with clean image placeholders
    const clean = markdown.replace(
      /!\[(.*?)\]\(data:image\/[^;]+;base64,[^)]+\)/g,
      '![$1](./images/illustration.png)'
    );
    const blob = new Blob([clean], { type: 'text/markdown;charset=utf-8' });
    saveAs(blob, 'document-gost-clean.md');
    onClose();
  };

  const handlePrintPdf = () => {
    onClose();
    setTimeout(() => {
      window.print();
    }, 200);
  };

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      title="Экспорт документа"
      subtitle="Выберите целевой формат для сохранения вашей работы"
      maxWidth="md"
    >
      <div className="space-y-3">
        {/* DOCX button */}
        <button
          type="button"
          onClick={() => {
            onExportDocx();
            onClose();
          }}
          className="w-full p-4 bg-gradient-to-r from-brand-600/30 to-brand-500/20 hover:from-brand-600/40 hover:to-brand-500/30 border border-brand-500/50 rounded-2xl flex items-center justify-between text-left group transition-all"
        >
          <div className="flex items-center gap-3.5">
            <div className="w-11 h-11 rounded-xl bg-brand-500 text-white flex items-center justify-center shadow-lg shadow-brand-500/30">
              <FileText className="w-6 h-6" />
            </div>
            <div>
              <div className="text-sm font-semibold text-white flex items-center gap-2">
                Документ Word (.docx)
                <span className="text-[10px] px-2 py-0.5 rounded-full bg-brand-400/20 text-brand-300 font-normal">
                  Рекомендуется
                </span>
              </div>
              <div className="text-xs text-slate-300 mt-0.5">
                Times New Roman 14pt, интервал 1.5, поля 30-15-20-20, таблицы, титульник
              </div>
            </div>
          </div>
          <Download className="w-5 h-5 text-brand-400 group-hover:translate-y-0.5 transition-transform" />
        </button>

        {/* Markdown with Base64 */}
        <button
          type="button"
          onClick={handleExportMarkdownWithBase64}
          className="w-full p-3.5 bg-slate-800/50 hover:bg-slate-800 border border-slate-700/80 rounded-xl flex items-center justify-between text-left transition-all"
        >
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-lg bg-emerald-500/10 text-emerald-400 flex items-center justify-center">
              <Code className="w-5 h-5" />
            </div>
            <div>
              <div className="text-sm font-medium text-slate-200">
                Markdown + вшитые иллюстрации (Base64)
              </div>
              <div className="text-xs text-slate-400">
                Единый автономный .md файл со всеми картинками внутри
              </div>
            </div>
          </div>
          <Download className="w-4 h-4 text-slate-400" />
        </button>

        {/* Clean Markdown */}
        <button
          type="button"
          onClick={handleExportCleanMarkdown}
          className="w-full p-3.5 bg-slate-800/50 hover:bg-slate-800 border border-slate-700/80 rounded-xl flex items-center justify-between text-left transition-all"
        >
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-lg bg-purple-500/10 text-purple-400 flex items-center justify-center">
              <Code className="w-5 h-5" />
            </div>
            <div>
              <div className="text-sm font-medium text-slate-200">
                Чистый Markdown (.md)
              </div>
              <div className="text-xs text-slate-400">
                Легковесный файл без тяжелых base64-кодов
              </div>
            </div>
          </div>
          <Download className="w-4 h-4 text-slate-400" />
        </button>

        {/* Print / PDF */}
        <button
          type="button"
          onClick={handlePrintPdf}
          className="w-full p-3.5 bg-slate-800/50 hover:bg-slate-800 border border-slate-700/80 rounded-xl flex items-center justify-between text-left transition-all"
        >
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-lg bg-amber-500/10 text-amber-400 flex items-center justify-center">
              <Printer className="w-5 h-5" />
            </div>
            <div>
              <div className="text-sm font-medium text-slate-200">
                Печать / Сохранить как PDF
              </div>
              <div className="text-xs text-slate-400">
                Прямая печать через системный диалог браузера с макетом A4
              </div>
            </div>
          </div>
          <Printer className="w-4 h-4 text-slate-400" />
        </button>
      </div>
    </Modal>
  );
};
