import React, { useEffect, useState } from 'react';
import { Modal } from '../UI/Modal';
import { FileTextPreview, GeneratedFileItem } from '../../types/document';
import { apiDownloadGeneratedFile, apiPreviewGeneratedFile } from '../../api/client';
import { Download, FileArchive, FileText, Loader2, AlertCircle } from 'lucide-react';

interface FilePreviewModalProps {
  file: GeneratedFileItem | null;
  onClose: () => void;
}

export const FilePreviewModal: React.FC<FilePreviewModalProps> = ({ file, onClose }) => {
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [downloadError, setDownloadError] = useState<string | null>(null);
  const [downloading, setDownloading] = useState(false);
  const [pdfUrl, setPdfUrl] = useState<string | null>(null);
  const [textPreview, setTextPreview] = useState<FileTextPreview | null>(null);

  useEffect(() => {
    let active = true;
    let createdUrl: string | null = null;

    setDownloadError(null);

    if (!file) {
      setPdfUrl(null);
      setTextPreview(null);
      setError(null);
      return;
    }

    setLoading(true);
    setError(null);
    setPdfUrl(null);
    setTextPreview(null);

    apiPreviewGeneratedFile(file.id)
      .then((res) => {
        if (!active) {
          if (res.kind === 'pdf') URL.revokeObjectURL(res.blobUrl);
          return;
        }
        if (res.kind === 'pdf') {
          createdUrl = res.blobUrl;
          setPdfUrl(res.blobUrl);
        } else {
          setTextPreview(res.data);
        }
      })
      .catch((err: any) => {
        if (active) setError(err.message || 'Не удалось загрузить предпросмотр');
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
      if (createdUrl) URL.revokeObjectURL(createdUrl);
    };
  }, [file]);

  const handleDownload = async () => {
    if (!file || downloading) return;
    setDownloadError(null);
    setDownloading(true);
    try {
      await apiDownloadGeneratedFile(file.id, file.file_name);
    } catch (err) {
      setDownloadError(
        err instanceof Error && err.message ? err.message : 'Не удалось скачать файл'
      );
    } finally {
      setDownloading(false);
    }
  };

  return (
    <Modal
      isOpen={!!file}
      onClose={onClose}
      title={file ? file.file_name : 'Просмотр файла'}
      subtitle={file ? `Проект: ${file.project_title_snapshot}` : undefined}
      maxWidth="5xl"
    >
      <div className="space-y-4">
        <div className="flex items-center justify-between gap-3 bg-canvas border border-line rounded-xl px-4 py-2.5">
          <div className="text-xs text-muted flex items-center gap-3">
            <span className="uppercase font-bold px-2 py-0.5 rounded bg-brand-50 dark:bg-brand-950/60 text-brand-700 dark:text-brand-300 border border-brand-200 dark:border-brand-800">
              {file?.file_format}
            </span>
            <span>{(file ? file.size_bytes / 1024 : 0).toFixed(1)} КБ</span>
            {file && file.has_pdf_preview && file.file_format === 'docx' && (
              <span className="text-emerald-700 dark:text-emerald-300 font-medium">PDF-рендер (LibreOffice)</span>
            )}
          </div>
          <button
            type="button"
            onClick={handleDownload}
            disabled={downloading}
            className="px-3.5 py-1.5 bg-brand-600 hover:bg-brand-700 disabled:bg-brand-300 disabled:cursor-wait text-white rounded-lg text-xs font-semibold flex items-center gap-1.5 transition-colors"
          >
            {downloading ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
            ) : (
              <Download className="w-3.5 h-3.5" />
            )}
            {downloading ? 'Скачивание...' : 'Скачать файл'}
          </button>
        </div>

        {downloadError && (
          <div className="p-3 bg-rose-50 dark:bg-rose-950/50 border border-rose-200 dark:border-rose-800 rounded-xl text-xs text-rose-700 dark:text-rose-300 flex items-center gap-2">
            <AlertCircle className="w-4 h-4 shrink-0" />
            <span>{downloadError}</span>
          </div>
        )}

        {loading && (
          <div className="h-[60vh] flex flex-col items-center justify-center text-muted gap-2">
            <Loader2 className="w-6 h-6 animate-spin text-brand-600" />
            <span className="text-xs font-medium">Загрузка предпросмотра...</span>
          </div>
        )}

        {error && (
          <div className="p-4 bg-rose-50 dark:bg-rose-950/50 border border-rose-200 dark:border-rose-800 rounded-xl text-xs text-rose-700 dark:text-rose-300 flex items-center gap-2">
            <AlertCircle className="w-4 h-4 shrink-0" />
            <span>{error}</span>
          </div>
        )}

        {!loading && pdfUrl && (
          <div className="border border-line rounded-xl overflow-hidden bg-subtle h-[68vh]">
            <iframe src={pdfUrl} title="PDF предпросмотр" className="w-full h-full" />
          </div>
        )}

        {!loading && textPreview && (
          <div className="space-y-3">
            {textPreview.zip_entries && (
              <div className="bg-canvas border border-line rounded-xl p-3">
                <div className="text-xs font-bold text-ink mb-2 flex items-center gap-1.5">
                  <FileArchive className="w-4 h-4 text-brand-600" /> Содержимое архива ({textPreview.zip_entries.length}):
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
                  {textPreview.zip_entries.map((entry) => (
                    <div
                      key={entry.name}
                      className="flex items-center justify-between text-xs bg-surface border border-line rounded-lg px-3 py-1.5"
                    >
                      <span className="font-mono text-ink truncate">{entry.name}</span>
                      <span className="text-muted shrink-0 ml-2">{(entry.size_bytes / 1024).toFixed(1)} КБ</span>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {textPreview.content && (
              <div className="bg-canvas border border-line rounded-xl p-4 max-h-[54vh] overflow-y-auto">
                <div className="text-xs font-semibold text-muted mb-2 flex items-center gap-1.5">
                  <FileText className="w-3.5 h-3.5" /> Текст документа:
                </div>
                <pre className="text-xs font-mono text-ink whitespace-pre-wrap leading-relaxed">
                  {textPreview.content}
                </pre>
              </div>
            )}
          </div>
        )}
      </div>
    </Modal>
  );
};
