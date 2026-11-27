import React from 'react';
import { Modal } from '../UI/Modal';
import {
  FileText,
  Download,
  Code,
  Printer,
  FileArchive,
  FileCheck2,
  Loader2,
  LogIn,
} from 'lucide-react';
import { saveAs } from 'file-saver';
import { stripEmbeddedImageSources } from '../../core/markdownCleanup';

interface ExportModalProps {
  isOpen: boolean;
  onClose: () => void;
  isAuthenticated: boolean;
  activeProjectId: string | null;
  markdown: string;
  onClientExportDocx: () => void;
  onServerExport: (format: 'docx' | 'pdf' | 'zip' | 'md_base64') => Promise<void>;
  isExporting: boolean;
  onOpenAuth: () => void;
}

export const ExportModal: React.FC<ExportModalProps> = ({
  isOpen,
  onClose,
  isAuthenticated,
  activeProjectId,
  markdown,
  onClientExportDocx,
  onServerExport,
  isExporting,
  onOpenAuth,
}) => {
  const canUseBackend = isAuthenticated && !!activeProjectId;

  const handleClientMarkdownBase64 = () => {
    const blob = new Blob([markdown], { type: 'text/markdown;charset=utf-8' });
    saveAs(blob, 'document-sto-sgau-full.md');
    onClose();
  };

  const handleClientCleanMarkdown = () => {
    const clean = stripEmbeddedImageSources(markdown);
    const blob = new Blob([clean], { type: 'text/markdown;charset=utf-8' });
    saveAs(blob, 'document-sto-sgau-clean.md');
    onClose();
  };

  const handlePrintPdf = () => {
    onClose();
    setTimeout(() => window.print(), 200);
  };

  const runServer = async (fmt: 'docx' | 'pdf' | 'zip' | 'md_base64') => {
    await onServerExport(fmt);
    onClose();
  };

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      title="Экспорт и сборка документа (СТО СГАУ)"
      subtitle={
        canUseBackend
          ? 'Все собранные файлы автоматически сохраняются в вашем Личном кабинете и скачиваются'
          : 'Гостевой экспорт на стороне браузера'
      }
      maxWidth="md"
    >
      <div className="space-y-2.5">
        {!canUseBackend && (
          <div className="p-3 bg-brand-50 dark:bg-brand-950/50 border border-brand-200 dark:border-brand-800 rounded-xl flex items-center justify-between gap-3">
            <div className="text-xs text-brand-900 dark:text-brand-200">
              Войдите в аккаунт, чтобы файлы <strong>.docx</strong>, <strong>.pdf</strong> и{' '}
              <strong>.zip</strong> сохранялись в Личном кабинете с просмотром PDF.
            </div>
            <button
              type="button"
              onClick={() => {
                onClose();
                onOpenAuth();
              }}
              className="px-3 py-1.5 bg-brand-600 hover:bg-brand-700 text-white rounded-lg text-xs font-bold flex items-center gap-1 shrink-0"
            >
              <LogIn className="w-3.5 h-3.5" /> Войти
            </button>
          </div>
        )}

        {/* DOCX */}
        <button
          type="button"
          disabled={isExporting}
          onClick={() => {
            if (canUseBackend) {
              runServer('docx');
            } else {
              onClientExportDocx();
              onClose();
            }
          }}
          className="w-full p-3.5 bg-brand-50 dark:bg-brand-950/50 hover:bg-brand-100/70 dark:hover:bg-brand-950/80 border border-brand-200 dark:border-brand-800 rounded-2xl flex items-center justify-between text-left transition-all disabled:opacity-50"
        >
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-brand-600 text-white flex items-center justify-center shrink-0">
              {isExporting ? <Loader2 className="w-5 h-5 animate-spin" /> : <FileText className="w-5 h-5" />}
            </div>
            <div>
              <div className="text-sm font-bold text-ink flex items-center gap-2">
                Документ Word (.docx)
                <span className="text-[10px] px-2 py-0.5 rounded-full bg-brand-600 text-white font-semibold">
                  СТО СГАУ
                </span>
              </div>
              <div className="text-xs text-muted mt-0.5">
                {canUseBackend
                  ? 'Сборка на сервере + PDF-превью в ЛК + вклейка .docx-титульника'
                  : 'Times New Roman 14pt, 30/15/20/20 мм, нумерация снизу по центру'}
              </div>
            </div>
          </div>
          <Download className="w-4 h-4 text-brand-700 dark:text-brand-300 shrink-0" />
        </button>

        {/* Server PDF */}
        {canUseBackend && (
          <button
            type="button"
            disabled={isExporting}
            onClick={() => runServer('pdf')}
            className="w-full p-3.5 bg-canvas hover:bg-subtle border border-line rounded-xl flex items-center justify-between text-left transition-all disabled:opacity-50"
          >
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 rounded-xl bg-rose-50 dark:bg-rose-950/60 border border-rose-200 dark:border-rose-800 text-rose-700 dark:text-rose-300 flex items-center justify-center shrink-0">
                <FileCheck2 className="w-5 h-5" />
              </div>
              <div>
                <div className="text-sm font-bold text-ink">Готовый PDF-документ (LibreOffice)</div>
                <div className="text-xs text-muted">
                  Конвертация через LibreOffice с сохранением в ЛК
                </div>
              </div>
            </div>
            <Download className="w-4 h-4 text-muted shrink-0" />
          </button>
        )}

        {/* ZIP archive (.md + images) */}
        {canUseBackend ? (
          <button
            type="button"
            disabled={isExporting}
            onClick={() => runServer('zip')}
            className="w-full p-3.5 bg-canvas hover:bg-subtle border border-line rounded-xl flex items-center justify-between text-left transition-all disabled:opacity-50"
          >
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 rounded-xl bg-amber-50 dark:bg-amber-950/60 border border-amber-200 dark:border-amber-800 text-amber-700 dark:text-amber-300 flex items-center justify-center shrink-0">
                <FileArchive className="w-5 h-5" />
              </div>
              <div>
                <div className="text-sm font-bold text-ink">ZIP-архив (Markdown + папка images/)</div>
                <div className="text-xs text-muted">
                  Исходный .md файл с отдельными изображениями проекта
                </div>
              </div>
            </div>
            <Download className="w-4 h-4 text-muted shrink-0" />
          </button>
        ) : (
          <button
            type="button"
            onClick={handleClientCleanMarkdown}
            className="w-full p-3.5 bg-canvas hover:bg-subtle border border-line rounded-xl flex items-center justify-between text-left transition-all"
          >
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 rounded-xl bg-amber-50 dark:bg-amber-950/60 border border-amber-200 dark:border-amber-800 text-amber-700 dark:text-amber-300 flex items-center justify-center shrink-0">
                <Code className="w-5 h-5" />
              </div>
              <div>
                <div className="text-sm font-bold text-ink">Чистый Markdown (.md)</div>
                <div className="text-xs text-muted">Без встроенного Base64-кода картинок</div>
              </div>
            </div>
            <Download className="w-4 h-4 text-muted shrink-0" />
          </button>
        )}

        {/* Markdown with Base64 */}
        <button
          type="button"
          disabled={isExporting}
          onClick={() => (canUseBackend ? runServer('md_base64') : handleClientMarkdownBase64())}
          className="w-full p-3.5 bg-canvas hover:bg-subtle border border-line rounded-xl flex items-center justify-between text-left transition-all disabled:opacity-50"
        >
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-emerald-50 dark:bg-emerald-950/60 border border-emerald-200 dark:border-emerald-800 text-emerald-700 dark:text-emerald-300 flex items-center justify-center shrink-0">
              <Code className="w-5 h-5" />
            </div>
            <div>
              <div className="text-sm font-bold text-ink">Markdown + изображения в Base64 (.md)</div>
              <div className="text-xs text-muted">Единый автономный текстовый файл со всеми картинками</div>
            </div>
          </div>
          <Download className="w-4 h-4 text-muted shrink-0" />
        </button>

        {/* Browser Print */}
        <button
          type="button"
          onClick={handlePrintPdf}
          className="w-full p-3.5 bg-canvas hover:bg-subtle border border-line rounded-xl flex items-center justify-between text-left transition-all"
        >
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-subtle border border-line text-ink flex items-center justify-center shrink-0">
              <Printer className="w-5 h-5" />
            </div>
            <div>
              <div className="text-sm font-bold text-ink">Печать / Сохранить макет А4 через браузер</div>
              <div className="text-xs text-muted">Быстрая печать текущего предпросмотра</div>
            </div>
          </div>
        </button>
      </div>
    </Modal>
  );
};
