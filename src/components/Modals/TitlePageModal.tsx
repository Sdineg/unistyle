import React, { useEffect, useRef, useState } from 'react';
import { Modal } from '../UI/Modal';
import { ProjectAssetItem, TitlePageConfig } from '../../types/document';
import { parseUploadedTitleDocx } from '../../core/titlePageParser';
import { formatPersonName } from '../../core/personName';
import { sanitizeHtml } from '../../core/sanitizeHtml';
import { apiDeleteAsset, apiUploadTitleDocx } from '../../api/client';
import { FileUp, Edit3, Trash2, Check, FileCheck, Loader2 } from 'lucide-react';

interface TitlePageModalProps {
  isOpen: boolean;
  onClose: () => void;
  config: TitlePageConfig;
  onSave: (newConfig: TitlePageConfig) => void;
  activeProjectId: string | null;
  uploadedTitleAsset?: ProjectAssetItem | null;
  onAssetChanged?: () => void;
}

export const TitlePageModal: React.FC<TitlePageModalProps> = ({
  isOpen,
  onClose,
  config,
  onSave,
  activeProjectId,
  uploadedTitleAsset,
  onAssetChanged,
}) => {
  const [formData, setFormData] = useState<TitlePageConfig>({ ...config });
  const [activeTab, setActiveTab] = useState<'form' | 'upload'>(
    config.useUploadedDocx ? 'upload' : 'form'
  );
  const [uploading, setUploading] = useState(false);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const wasOpenRef = useRef(false);

  useEffect(() => {
    if (isOpen && !wasOpenRef.current) {
      setFormData({ ...config });
      setActiveTab(config.useUploadedDocx ? 'upload' : 'form');
      setUploadError(null);
    }
    wasOpenRef.current = isOpen;
  }, [isOpen, config]);

  const handleFieldChange = (field: keyof TitlePageConfig, val: any) => {
    setFormData((prev) => ({ ...prev, [field]: val }));
  };

  const handleFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    if (!e.target.files || !e.target.files[0]) return;
    const file = e.target.files[0];
    if (!file.name.toLowerCase().endsWith('.docx')) {
      setUploadError('Загрузите файл Microsoft Word формата .docx');
      return;
    }
    setUploading(true);
    setUploadError(null);
    try {
      if (activeProjectId) {
        const asset = await apiUploadTitleDocx(activeProjectId, file);
        setFormData((prev) => ({
          ...prev,
          useUploadedDocx: true,
          uploadedFileName: asset.original_filename,
          uploadedHtmlPreview: asset.html_preview || undefined,
          uploadedAssetId: asset.id,
          uploadedDocxData: null,
        }));
        onAssetChanged?.();
      } else {
        const { arrayBuffer, htmlPreview, fileName } = await parseUploadedTitleDocx(file);
        setFormData((prev) => ({
          ...prev,
          useUploadedDocx: true,
          uploadedFileName: fileName,
          uploadedDocxData: arrayBuffer,
          uploadedHtmlPreview: htmlPreview,
        }));
      }
    } catch (err: any) {
      setUploadError(err.message || 'Не удалось прочитать .docx файл');
    } finally {
      setUploading(false);
    }
  };

  const handleClearUploaded = async () => {
    if (activeProjectId && (formData.uploadedAssetId || uploadedTitleAsset?.id)) {
      const targetId = formData.uploadedAssetId || uploadedTitleAsset?.id;
      if (targetId) {
        try {
          await apiDeleteAsset(targetId);
          onAssetChanged?.();
        } catch {
          // ignore
        }
      }
    }
    setFormData((prev) => ({
      ...prev,
      useUploadedDocx: false,
      uploadedFileName: undefined,
      uploadedDocxData: null,
      uploadedHtmlPreview: undefined,
      uploadedAssetId: undefined,
    }));
  };

  const handleSave = () => {
    onSave(formData);
    onClose();
  };

  const hasUploaded = Boolean(
    formData.uploadedFileName && (formData.uploadedHtmlPreview || formData.uploadedDocxData || uploadedTitleAsset)
  );

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      title="Титульный лист (СТО СГАУ 02068410-004-2018)"
      subtitle="Шаблон титульного листа Самарского университета (Приложение А к СТО) или загрузка готовой страницы .docx"
      maxWidth="2xl"
    >
      <div className="space-y-4">
        <div className="flex items-center justify-between p-3.5 bg-canvas rounded-xl border border-line">
          <div>
            <div className="text-xs font-bold text-ink">Включить титульный лист в документ</div>
            <div className="text-[11px] text-muted mt-0.5">
              По СТО п. 4.2.2 титульный лист считается страницей 1, но номер на нём не проставляется
            </div>
          </div>
          <label className="relative inline-flex items-center cursor-pointer">
            <input
              type="checkbox"
              checked={formData.enabled}
              onChange={(e) => handleFieldChange('enabled', e.target.checked)}
              className="sr-only peer"
            />
            <div className="w-10 h-5 bg-line rounded-full peer peer-checked:bg-brand-600 after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:rounded-full after:h-4 after:w-4 after:transition-all peer-checked:after:translate-x-5"></div>
          </label>
        </div>

        {formData.enabled && (
          <>
            <div className="flex border-b border-line">
              <button
                type="button"
                onClick={() => {
                  setActiveTab('form');
                  handleFieldChange('useUploadedDocx', false);
                }}
                className={`pb-2.5 px-4 text-xs font-bold border-b-2 transition-all flex items-center gap-1.5 ${
                  activeTab === 'form' && !formData.useUploadedDocx
                    ? 'border-brand-600 text-brand-700'
                    : 'border-transparent text-muted hover:text-ink'
                }`}
              >
                <Edit3 className="w-3.5 h-3.5" /> Шаблон Самарского университета
              </button>
              <button
                type="button"
                onClick={() => {
                  setActiveTab('upload');
                  if (hasUploaded) {
                    handleFieldChange('useUploadedDocx', true);
                  }
                }}
                className={`pb-2.5 px-4 text-xs font-bold border-b-2 transition-all flex items-center gap-1.5 ${
                  activeTab === 'upload' || formData.useUploadedDocx
                    ? 'border-brand-600 text-brand-700'
                    : 'border-transparent text-muted hover:text-ink'
                }`}
              >
                <FileUp className="w-3.5 h-3.5" /> Загрузить 1 стр. из Word (.docx)
                {formData.uploadedFileName && (
                  <span className="w-2 h-2 rounded-full bg-emerald-500 inline-block ml-1" />
                )}
              </button>
            </div>

            {activeTab === 'upload' ? (
              <div className="space-y-4">
                {hasUploaded ? (
                  <div className="p-4 bg-canvas border border-emerald-200 rounded-xl space-y-3">
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2 text-emerald-700 text-xs font-bold">
                        <FileCheck className="w-4 h-4 shrink-0" />
                        <span>Загружен файл: {formData.uploadedFileName}</span>
                      </div>
                      <button
                        type="button"
                        onClick={handleClearUploaded}
                        className="text-xs text-rose-600 hover:text-rose-700 font-semibold flex items-center gap-1"
                      >
                        <Trash2 className="w-3.5 h-3.5" /> Удалить
                      </button>
                    </div>

                    {formData.uploadedHtmlPreview && (
                      <div className="bg-white text-black p-4 rounded-lg text-xs max-h-56 overflow-y-auto border border-line font-gost leading-normal">
                        <div dangerouslySetInnerHTML={{ __html: sanitizeHtml(formData.uploadedHtmlPreview) }} />
                      </div>
                    )}
                  </div>
                ) : (
                  <div className="border-2 border-dashed border-line hover:border-brand-500 rounded-xl p-8 text-center transition-colors bg-canvas/50">
                    <input
                      type="file"
                      id="docx-title-upload"
                      accept=".docx"
                      onChange={handleFileUpload}
                      className="hidden"
                    />
                    <label
                      htmlFor="docx-title-upload"
                      className="cursor-pointer flex flex-col items-center justify-center space-y-2.5"
                    >
                      <div className="w-11 h-11 rounded-full bg-brand-50 dark:bg-brand-950/60 text-brand-600 dark:text-brand-400 flex items-center justify-center border border-brand-200 dark:border-brand-800">
                        {uploading ? <Loader2 className="w-5 h-5 animate-spin" /> : <FileUp className="w-5 h-5" />}
                      </div>
                      <div className="text-sm font-bold text-ink">
                        {uploading ? 'Загрузка и чтение...' : 'Выберите одностраничный .docx титульник'}
                      </div>
                      <p className="text-xs text-muted max-w-sm">
                        {activeProjectId
                          ? 'Файл сохранится в проекте на сервере и будет вклеен первой страницей при экспорте DOCX и PDF.'
                          : 'В гостевом режиме доступен предпросмотр. Войдите в ЛК, чтобы титульник вклеивался при сборке на сервере.'}
                      </p>
                    </label>
                  </div>
                )}

                {uploadError && (
                  <div className="p-3 bg-rose-50 dark:bg-rose-950/50 border border-rose-200 dark:border-rose-800 rounded-xl text-xs text-rose-700 dark:text-rose-300">
                    {uploadError}
                  </div>
                )}
              </div>
            ) : (
              <div className="space-y-3 max-h-[54vh] overflow-y-auto pr-1">
                <div>
                  <label className="block text-xs font-semibold text-ink mb-1">Министерство:</label>
                  <input
                    type="text"
                    value={formData.ministry}
                    onChange={(e) => handleFieldChange('ministry', e.target.value)}
                    className="w-full px-3 py-1.5 bg-canvas border border-line rounded-lg text-xs text-ink"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-ink mb-1">Университет:</label>
                  <textarea
                    value={formData.university}
                    onChange={(e) => handleFieldChange('university', e.target.value)}
                    rows={3}
                    className="w-full px-3 py-1.5 bg-canvas border border-line rounded-lg text-xs text-ink"
                  />
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                  <div>
                    <label className="block text-xs font-semibold text-ink mb-1">Институт:</label>
                    <input
                      type="text"
                      value={formData.institute || ''}
                      onChange={(e) => handleFieldChange('institute', e.target.value)}
                      className="w-full px-3 py-1.5 bg-canvas border border-line rounded-lg text-xs text-ink"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-ink mb-1">Факультет:</label>
                    <input
                      type="text"
                      value={formData.faculty || ''}
                      onChange={(e) => handleFieldChange('faculty', e.target.value)}
                      className="w-full px-3 py-1.5 bg-canvas border border-line rounded-lg text-xs text-ink"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-ink mb-1">Кафедра:</label>
                    <input
                      type="text"
                      value={formData.department || ''}
                      onChange={(e) => handleFieldChange('department', e.target.value)}
                      className="w-full px-3 py-1.5 bg-canvas border border-line rounded-lg text-xs text-ink"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  <div>
                    <label className="block text-xs font-semibold text-ink mb-1">Вид работы:</label>
                    <select
                      value={formData.workType}
                      onChange={(e) => handleFieldChange('workType', e.target.value)}
                      className="w-full px-3 py-1.5 bg-canvas border border-line rounded-lg text-xs text-ink"
                    >
                      <option value="КУРСОВАЯ РАБОТА">КУРСОВАЯ РАБОТА</option>
                      <option value="КУРСОВОЙ ПРОЕКТ">КУРСОВОЙ ПРОЕКТ</option>
                      <option value="ВЫПУСКНАЯ КВАЛИФИКАЦИОННАЯ РАБОТА">ВЫПУСКНАЯ КВАЛИФИКАЦИОННАЯ РАБОТА</option>
                      <option value="МАГИСТЕРСКАЯ ДИССЕРТАЦИЯ">МАГИСТЕРСКАЯ ДИССЕРТАЦИЯ</option>
                      <option value="ОТЧЕТ ПО ПРАКТИКЕ">ОТЧЕТ ПО ПРАКТИКЕ</option>
                      <option value="РЕФЕРАТ">РЕФЕРАТ</option>
                    </select>
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-ink mb-1">Уровень подготовки:</label>
                    <input
                      type="text"
                      value={formData.educationLevel || ''}
                      onChange={(e) => handleFieldChange('educationLevel', e.target.value)}
                      placeholder="(уровень бакалавриата)"
                      className="w-full px-3 py-1.5 bg-canvas border border-line rounded-lg text-xs text-ink"
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-ink mb-1">Тема работы:</label>
                  <input
                    type="text"
                    value={formData.topic}
                    onChange={(e) => handleFieldChange('topic', e.target.value)}
                    className="w-full px-3 py-1.5 bg-canvas border border-line rounded-lg text-xs font-medium text-ink"
                  />
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  <div>
                    <label className="block text-xs font-semibold text-ink mb-1">Направление подготовки:</label>
                    <input
                      type="text"
                      value={formData.direction || ''}
                      onChange={(e) => handleFieldChange('direction', e.target.value)}
                      className="w-full px-3 py-1.5 bg-canvas border border-line rounded-lg text-xs text-ink"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-ink mb-1">Профиль:</label>
                    <input
                      type="text"
                      value={formData.profile || ''}
                      onChange={(e) => handleFieldChange('profile', e.target.value)}
                      className="w-full px-3 py-1.5 bg-canvas border border-line rounded-lg text-xs text-ink"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-2.5">
                  <div>
                    <label className="block text-xs font-semibold text-ink mb-1">Студент (И. О. Фамилия):</label>
                    <input
                      type="text"
                      value={formData.studentName}
                      onChange={(e) => handleFieldChange('studentName', e.target.value)}
                      placeholder="И. И. Иванов или полное ФИО"
                      className="w-full px-3 py-1.5 bg-canvas border border-line rounded-lg text-xs text-ink"
                    />
                    {formData.studentName.trim() &&
                      formatPersonName(formData.studentName, 'initials-first') !== formData.studentName.trim() && (
                        <div className="text-[10px] text-muted mt-0.5">
                          На титульнике: {formatPersonName(formData.studentName, 'initials-first')}
                        </div>
                      )}
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-ink mb-1">Группа:</label>
                    <input
                      type="text"
                      value={formData.studentGroup}
                      onChange={(e) => handleFieldChange('studentGroup', e.target.value)}
                      className="w-full px-3 py-1.5 bg-canvas border border-line rounded-lg text-xs text-ink"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-2.5">
                  <div>
                    <label className="block text-xs font-semibold text-ink mb-1">Руководитель (И. О. Фамилия):</label>
                    <input
                      type="text"
                      value={formData.supervisorName}
                      onChange={(e) => handleFieldChange('supervisorName', e.target.value)}
                      placeholder="П. П. Петров или полное ФИО"
                      className="w-full px-3 py-1.5 bg-canvas border border-line rounded-lg text-xs text-ink"
                    />
                    {formData.supervisorName.trim() &&
                      formatPersonName(formData.supervisorName, 'initials-first') !==
                        formData.supervisorName.trim() && (
                        <div className="text-[10px] text-muted mt-0.5">
                          На титульнике: {formatPersonName(formData.supervisorName, 'initials-first')}
                        </div>
                      )}
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-ink mb-1">Степень, звание:</label>
                    <input
                      type="text"
                      value={formData.supervisorTitle}
                      onChange={(e) => handleFieldChange('supervisorTitle', e.target.value)}
                      className="w-full px-3 py-1.5 bg-canvas border border-line rounded-lg text-xs text-ink"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-2.5">
                  <div>
                    <label className="block text-xs font-semibold text-ink mb-1">Консультант (при наличии):</label>
                    <input
                      type="text"
                      value={formData.consultantName || ''}
                      onChange={(e) => handleFieldChange('consultantName', e.target.value)}
                      placeholder="С. С. Сидоров"
                      className="w-full px-3 py-1.5 bg-canvas border border-line rounded-lg text-xs text-ink"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-ink mb-1">Нормоконтролер (при наличии):</label>
                    <input
                      type="text"
                      value={formData.normocontrolName || ''}
                      onChange={(e) => handleFieldChange('normocontrolName', e.target.value)}
                      placeholder="К. К. Кузнецов"
                      className="w-full px-3 py-1.5 bg-canvas border border-line rounded-lg text-xs text-ink"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-2.5">
                  <div>
                    <label className="block text-xs font-semibold text-ink mb-1">Город:</label>
                    <input
                      type="text"
                      value={formData.city}
                      onChange={(e) => handleFieldChange('city', e.target.value)}
                      className="w-full px-3 py-1.5 bg-canvas border border-line rounded-lg text-xs text-ink"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-ink mb-1">Год:</label>
                    <input
                      type="text"
                      value={formData.year}
                      onChange={(e) => handleFieldChange('year', e.target.value)}
                      className="w-full px-3 py-1.5 bg-canvas border border-line rounded-lg text-xs text-ink"
                    />
                  </div>
                </div>
              </div>
            )}
          </>
        )}

        <div className="flex justify-end gap-2.5 pt-3 border-t border-line">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 bg-subtle hover:bg-line text-ink rounded-xl text-xs font-semibold transition-colors"
          >
            Отмена
          </button>
          <button
            type="button"
            onClick={handleSave}
            className="px-5 py-2 bg-brand-600 hover:bg-brand-700 text-white rounded-xl text-xs font-bold flex items-center gap-1.5 transition-colors"
          >
            <Check className="w-4 h-4" /> Применить
          </button>
        </div>
      </div>
    </Modal>
  );
};
