import React, { useState } from 'react';
import { Modal } from '../UI/Modal';
import { Upload, Image as ImageIcon, Check, Copy } from 'lucide-react';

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
}

export const ImageModal: React.FC<ImageModalProps> = ({
  isOpen,
  onClose,
  onInsert,
  storedImages,
  onAddStoredImage,
}) => {
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string>('');
  const [caption, setCaption] = useState<string>('');
  const [activeTab, setActiveTab] = useState<'upload' | 'gallery'>('upload');

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    if (e.target.files && e.target.files[0]) {
      const file = e.target.files[0];
      setSelectedFile(file);
      if (!caption) {
        // default caption from file name without extension
        const cleanName = file.name.replace(/\.[^/.]+$/, '').replace(/[_-]/g, ' ');
        setCaption(cleanName.charAt(0).toUpperCase() + cleanName.slice(1));
      }

      const reader = new FileReader();
      reader.onload = (event) => {
        setPreviewUrl(event.target?.result as string);
      };
      reader.readAsDataURL(file);
    }
  };

  const handleInsertNew = () => {
    if (!previewUrl) return;

    let cleanCaption = caption.trim();
    if (cleanCaption.endsWith('.')) {
      cleanCaption = cleanCaption.replace(/\.+$/, '');
    }
    if (!cleanCaption) {
      cleanCaption = 'Иллюстрационный материал';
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
    onClose();
  };

  const handleInsertExisting = (img: StoredImage) => {
    onInsert(`\n![${img.caption}](${img.dataUrl})\n`);
    onClose();
  };

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      title="Изображения и иллюстрации"
      subtitle="Загрузите рисунок для автоматической вставки и нумерации по ГОСТ 7.32"
      maxWidth="xl"
    >
      <div className="space-y-4">
        {/* Tabs */}
        <div className="flex border-b border-slate-800">
          <button
            type="button"
            onClick={() => setActiveTab('upload')}
            className={`pb-2.5 px-4 text-xs font-semibold border-b-2 transition-all ${
              activeTab === 'upload'
                ? 'border-brand-500 text-brand-400'
                : 'border-transparent text-slate-400 hover:text-slate-200'
            }`}
          >
            Загрузить новое
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('gallery')}
            className={`pb-2.5 px-4 text-xs font-semibold border-b-2 transition-all flex items-center gap-1.5 ${
              activeTab === 'gallery'
                ? 'border-brand-500 text-brand-400'
                : 'border-transparent text-slate-400 hover:text-slate-200'
            }`}
          >
            Галерея проекта ({storedImages.length})
          </button>
        </div>

        {activeTab === 'upload' ? (
          <div className="space-y-4">
            {/* File dropzone */}
            <div className="border-2 border-dashed border-slate-700 hover:border-brand-500/80 rounded-xl p-6 text-center transition-colors bg-slate-800/30">
              <input
                type="file"
                id="file-upload"
                accept="image/*"
                onChange={handleFileChange}
                className="hidden"
              />
              <label
                htmlFor="file-upload"
                className="cursor-pointer flex flex-col items-center justify-center space-y-2"
              >
                <div className="w-12 h-12 rounded-full bg-brand-500/10 text-brand-400 flex items-center justify-center mb-1">
                  <Upload className="w-6 h-6" />
                </div>
                <div className="text-sm font-medium text-slate-200">
                  {selectedFile ? selectedFile.name : 'Нажмите для выбора файла или перетащите сюда'}
                </div>
                <p className="text-xs text-slate-400">
                  Поддерживаются форматы PNG, JPG, SVG, WebP, GIF
                </p>
              </label>
            </div>

            {/* Caption */}
            <div>
              <label className="block text-xs font-medium text-slate-300 mb-1.5">
                Подрисуночная подпись (без точки в конце):
              </label>
              <input
                type="text"
                value={caption}
                onChange={(e) => setCaption(e.target.value)}
                placeholder="Например: Схема архитектуры модулей системы"
                className="w-full px-3.5 py-2 bg-slate-800/80 border border-slate-700 rounded-lg text-sm text-white placeholder-slate-500 focus:outline-none focus:ring-2 focus:ring-brand-500 focus:border-transparent"
              />
            </div>

            {/* Preview */}
            {previewUrl && (
              <div className="p-3 bg-slate-950 rounded-xl border border-slate-800">
                <div className="text-xs text-slate-400 mb-2">Предпросмотр:</div>
                <div className="flex flex-col items-center justify-center bg-white p-4 rounded-lg">
                  <img
                    src={previewUrl}
                    alt="Предпросмотр"
                    className="max-h-48 object-contain rounded"
                  />
                  <div className="mt-2 text-xs font-gost text-slate-900 text-center font-medium">
                    Рисунок N – {caption || 'Название рисунка'}
                  </div>
                </div>
              </div>
            )}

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
                onClick={handleInsertNew}
                disabled={!previewUrl}
                className="px-5 py-2 bg-gradient-to-r from-brand-600 to-brand-500 hover:from-brand-500 hover:to-brand-400 disabled:opacity-50 text-white rounded-xl text-sm font-semibold shadow-lg shadow-brand-500/25 flex items-center gap-2 transition-all"
              >
                <Check className="w-4 h-4" /> Вставить рисунок
              </button>
            </div>
          </div>
        ) : (
          <div className="space-y-3">
            {storedImages.length === 0 ? (
              <div className="text-center py-8 text-slate-400 text-xs">
                Пока нет сохраненных изображений. Загрузите первое изображение во вкладке «Загрузить новое».
              </div>
            ) : (
              <div className="grid grid-cols-2 gap-3 max-h-80 overflow-y-auto p-1">
                {storedImages.map((img) => (
                  <div
                    key={img.id}
                    className="p-3 bg-slate-800/60 border border-slate-700 rounded-xl flex flex-col justify-between hover:border-brand-500 transition-colors group"
                  >
                    <div className="h-28 bg-white/90 rounded flex items-center justify-center p-2 mb-2 overflow-hidden">
                      <img src={img.dataUrl} alt={img.caption} className="max-h-full object-contain" />
                    </div>
                    <div className="text-xs font-medium text-slate-200 truncate mb-1">
                      {img.caption}
                    </div>
                    <button
                      type="button"
                      onClick={() => handleInsertExisting(img)}
                      className="w-full mt-1 py-1.5 bg-brand-600/80 hover:bg-brand-600 text-white rounded-lg text-xs font-medium flex items-center justify-center gap-1 transition-colors"
                    >
                      <Check className="w-3.5 h-3.5" /> Вставить в документ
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
