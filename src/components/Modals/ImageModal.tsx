import React, { useEffect, useState } from 'react';
import { Modal } from '../UI/Modal';
import { ProjectAssetItem } from '../../types/document';
import { apiDeleteAsset, apiFetchAssetBlobUrl, apiUploadProjectImage } from '../../api/client';
import { Upload, Image as ImageIcon, Check, Trash2, Loader2 } from 'lucide-react';

export interface StoredImage {
  id: string;
  name: string;
  dataUrl: string;
  caption: string;
  date: string;
}

interface ImageModalProps {
  isOpen: boolean;
  onClose: () => void;
  onInsert: (markdownImage: string) => void;
  storedImages: StoredImage[];
  onAddStoredImage: (img: StoredImage) => void;
  activeProjectId: string | null;
  serverAssets: ProjectAssetItem[];
  onAssetsChanged?: () => void;
}

const ServerAssetThumb: React.FC<{ assetId: string; alt: string }> = ({ assetId, alt }) => {
  const [url, setUrl] = useState<string>('');
  useEffect(() => {
    let active = true;
    let objUrl: string | null = null;
    apiFetchAssetBlobUrl(assetId)
      .then((u) => {
        if (!active) {
          URL.revokeObjectURL(u);
          return;
        }
        objUrl = u;
        setUrl(u);
      })
      .catch(() => {});
    return () => {
      active = false;
      if (objUrl) URL.revokeObjectURL(objUrl);
    };
  }, [assetId]);

  if (!url) return <div className="w-full h-24 bg-subtle rounded-lg animate-pulse" />;
  return <img src={url} alt={alt} className="w-full h-24 object-cover rounded-lg border border-line" />;
};

export const ImageModal: React.FC<ImageModalProps> = ({
  isOpen,
  onClose,
  onInsert,
  storedImages,
  onAddStoredImage,
  activeProjectId,
  serverAssets,
  onAssetsChanged,
}) => {
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string>('');
  const [caption, setCaption] = useState<string>('');
  const [activeTab, setActiveTab] = useState<'upload' | 'gallery'>('upload');
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const imageAssets = serverAssets.filter((a) => a.asset_type === 'image');

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    if (e.target.files && e.target.files[0]) {
      const file = e.target.files[0];
      setSelectedFile(file);
      setError(null);
      if (!caption) {
        const cleanName = file.name.replace(/\.[^/.]+$/, '').replace(/[_-]+/g, ' ');
        setCaption(cleanName.charAt(0).toUpperCase() + cleanName.slice(1));
      }
      const reader = new FileReader();
      reader.onload = (event) => setPreviewUrl(event.target?.result as string);
      reader.readAsDataURL(file);
    }
  };

  const handleInsertNew = async () => {
    if (!selectedFile && !previewUrl) return;
    let cleanCaption = caption.trim().replace(/\.+$/, '');
    if (!cleanCaption) cleanCaption = 'Иллюстрационный материал';

    if (activeProjectId && selectedFile) {
      setUploading(true);
      setError(null);
      try {
        const created = await apiUploadProjectImage(activeProjectId, selectedFile, cleanCaption);
        onAssetsChanged?.();
        onInsert(`\n![${created.caption || cleanCaption}](asset://${created.id})\n`);
        setSelectedFile(null);
        setPreviewUrl('');
        setCaption('');
        onClose();
      } catch (err: any) {
        setError(err.message || 'Ошибка загрузки изображения');
      } finally {
        setUploading(false);
      }
      return;
    }

    const newImg: StoredImage = {
      id: `img_${Date.now()}`,
      name: selectedFile?.name || 'Изображение',
      dataUrl: previewUrl,
      caption: cleanCaption,
      date: new Date().toLocaleTimeString(),
    };
    onAddStoredImage(newImg);
    onInsert(`\n![${cleanCaption}](${previewUrl})\n`);
    setSelectedFile(null);
    setPreviewUrl('');
    setCaption('');
    onClose();
  };

  const handleDeleteServerAsset = async (assetId: string) => {
    try {
      await apiDeleteAsset(assetId);
      onAssetsChanged?.();
    } catch (err: any) {
      setError(err.message || 'Ошибка удаления');
    }
  };

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      title="Изображения проекта (СТО п. 6.1)"
      subtitle={
        activeProjectId
          ? 'Загружается на сервер проекта и вставляется в текст по короткой ссылке asset://'
          : 'Локальная загрузка (для сохранения файлов на сервере войдите в личный кабинет)'
      }
      maxWidth="xl"
    >
      <div className="space-y-4">
        <div className="flex border-b border-line">
          <button
            type="button"
            onClick={() => setActiveTab('upload')}
            className={`pb-2.5 px-4 text-xs font-bold border-b-2 transition-all ${
              activeTab === 'upload'
                ? 'border-brand-600 text-brand-700'
                : 'border-transparent text-muted hover:text-ink'
            }`}
          >
            Загрузить новое
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('gallery')}
            className={`pb-2.5 px-4 text-xs font-bold border-b-2 transition-all flex items-center gap-1.5 ${
              activeTab === 'gallery'
                ? 'border-brand-600 text-brand-700'
                : 'border-transparent text-muted hover:text-ink'
            }`}
          >
            Галерея проекта
            <span className="px-1.5 py-0.5 rounded-full bg-subtle text-ink text-[10px]">
              {activeProjectId ? imageAssets.length : storedImages.length}
            </span>
          </button>
        </div>

        {error && (
          <div className="p-3 bg-rose-50 dark:bg-rose-950/50 border border-rose-200 dark:border-rose-800 rounded-xl text-xs text-rose-700 dark:text-rose-300">
            {error}
          </div>
        )}

        {activeTab === 'upload' ? (
          <div className="space-y-4">
            <div className="border-2 border-dashed border-line hover:border-brand-500 rounded-xl p-6 text-center transition-colors bg-canvas/50">
              <input
                type="file"
                id="sto-img-upload"
                accept="image/png,image/jpeg,image/webp,image/svg+xml"
                onChange={handleFileChange}
                className="hidden"
              />
              <label htmlFor="sto-img-upload" className="cursor-pointer flex flex-col items-center gap-2">
                {previewUrl ? (
                  <img src={previewUrl} alt="Превью" className="max-h-44 rounded-lg border border-line" />
                ) : (
                  <div className="w-11 h-11 rounded-full bg-brand-50 dark:bg-brand-950/60 text-brand-600 dark:text-brand-400 border border-brand-200 dark:border-brand-800 flex items-center justify-center">
                    <Upload className="w-5 h-5" />
                  </div>
                )}
                <div className="text-xs font-bold text-ink">
                  {selectedFile ? selectedFile.name : 'Нажмите для выбора изображения (PNG, JPG, WebP, SVG)'}
                </div>
              </label>
            </div>

            <div>
              <label className="block text-xs font-semibold text-ink mb-1">
                Подрисуночная подпись (без точки на конце, СТО п. 6.1.8):
              </label>
              <input
                type="text"
                value={caption}
                onChange={(e) => setCaption(e.target.value)}
                placeholder="Например: Архитектурная схема системы"
                className="w-full px-3.5 py-2 bg-canvas border border-line rounded-xl text-xs text-ink focus:outline-none focus:ring-2 focus:ring-brand-500/30"
              />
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
                disabled={!previewUrl || uploading}
                onClick={handleInsertNew}
                className="px-5 py-2 bg-brand-600 hover:bg-brand-700 disabled:opacity-50 text-white rounded-xl text-xs font-bold flex items-center gap-1.5"
              >
                {uploading ? <Loader2 className="w-4 h-4 animate-spin" /> : <Check className="w-4 h-4" />}
                {activeProjectId ? 'Сохранить в проект и вставить' : 'Вставить рисунок'}
              </button>
            </div>
          </div>
        ) : (
          <div className="max-h-80 overflow-y-auto">
            {activeProjectId ? (
              imageAssets.length === 0 ? (
                <div className="py-10 text-center text-xs text-muted">
                  В этом проекте пока нет сохранённых изображений.
                </div>
              ) : (
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
                  {imageAssets.map((asset) => (
                    <div
                      key={asset.id}
                      className="bg-canvas border border-line rounded-xl p-2 flex flex-col gap-2"
                    >
                      <ServerAssetThumb assetId={asset.id} alt={asset.caption || asset.original_filename} />
                      <div className="text-[11px] font-semibold text-ink truncate">
                        {asset.caption || asset.original_filename}
                      </div>
                      <div className="flex items-center justify-between gap-1">
                        <button
                          type="button"
                          onClick={() => {
                            onInsert(`\n![${asset.caption || 'Иллюстрация'}](asset://${asset.id})\n`);
                            onClose();
                          }}
                          className="flex-1 py-1 bg-brand-600 hover:bg-brand-700 text-white rounded-lg text-[11px] font-semibold"
                        >
                          Вставить
                        </button>
                        <button
                          type="button"
                          onClick={() => handleDeleteServerAsset(asset.id)}
                          className="p-1 text-muted hover:text-rose-600 rounded-lg"
                          title="Удалить из проекта"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )
            ) : storedImages.length === 0 ? (
              <div className="py-10 text-center text-xs text-muted flex flex-col items-center gap-2">
                <ImageIcon className="w-8 h-8 text-muted/40" />
                <span>Локальная галерея пуста</span>
              </div>
            ) : (
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
                {storedImages.map((img) => (
                  <div key={img.id} className="bg-canvas border border-line rounded-xl p-2 flex flex-col gap-2">
                    <img src={img.dataUrl} alt={img.caption} className="w-full h-24 object-cover rounded-lg" />
                    <div className="text-[11px] font-semibold text-ink truncate">{img.caption}</div>
                    <button
                      type="button"
                      onClick={() => {
                        onInsert(`\n![${img.caption}](${img.dataUrl})\n`);
                        onClose();
                      }}
                      className="py-1 bg-brand-600 text-white rounded-lg text-[11px] font-semibold"
                    >
                      Вставить
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}
      </div>
    </Modal>
  );
};
