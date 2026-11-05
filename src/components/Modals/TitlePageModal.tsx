import React, { useState } from 'react';
import { Modal } from '../UI/Modal';
import { TitlePageConfig } from '../../types/document';
import { parseUploadedTitleDocx } from '../../core/titlePageParser';
import { FileUp, Edit3, Trash2, Check, FileCheck } from 'lucide-react';

interface TitlePageModalProps {
  isOpen: boolean;
  onClose: () => void;
  config: TitlePageConfig;
  onSave: (newConfig: TitlePageConfig) => void;
}

export const TitlePageModal: React.FC<TitlePageModalProps> = ({
  isOpen,
  onClose,
  config,
  onSave,
}) => {
  const [formData, setFormData] = useState<TitlePageConfig>({ ...config });
  const [activeTab, setActiveTab] = useState<'form' | 'upload'>(
    config.useUploadedDocx ? 'upload' : 'form'
  );
  const [uploading, setUploading] = useState(false);
  const [uploadError, setUploadError] = useState<string | null>(null);

  const handleFieldChange = (field: keyof TitlePageConfig, val: any) => {
    setFormData((prev) => ({ ...prev, [field]: val }));
  };

  const handleFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    if (e.target.files && e.target.files[0]) {
      const file = e.target.files[0];
      if (!file.name.endsWith('.docx')) {
        setUploadError('Пожалуйста, загрузите файл формата Microsoft Word (.docx)');
        return;
      }
      setUploading(true);
      setUploadError(null);
      try {
        const { arrayBuffer, htmlPreview, fileName } = await parseUploadedTitleDocx(file);
        setFormData((prev) => ({
          ...prev,
          useUploadedDocx: true,
          uploadedFileName: fileName,
          uploadedDocxData: arrayBuffer,
          uploadedHtmlPreview: htmlPreview,
        }));
      } catch (err: any) {
        setUploadError('Не удалось прочитать .docx файл: ' + (err.message || 'ошибка чтения'));
      } finally {
        setUploading(false);
      }
    }
  };

  const handleClearUploaded = () => {
    setFormData((prev) => ({
      ...prev,
      useUploadedDocx: false,
      uploadedFileName: undefined,
      uploadedDocxData: null,
      uploadedHtmlPreview: undefined,
    }));
  };

  const handleSave = () => {
    onSave(formData);
    onClose();
  };

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      title="Настройка титульного листа"
      subtitle="Заполните стандартный титульный лист или загрузите готовую 1 страницу из Word (.docx)"
      maxWidth="2xl"
    >
      <div className="space-y-4">
        {/* Enable / Disable toggle */}
        <div className="flex items-center justify-between p-3 bg-slate-800/60 rounded-xl border border-slate-700">
          <div>
            <div className="text-sm font-medium text-white">Включить титульный лист в документ</div>
            <div className="text-xs text-slate-400">
              Титульный лист считается страницей 1, но номер на нем не печатается (по ГОСТ 7.32)
            </div>
          </div>
          <label className="relative inline-flex items-center cursor-pointer">
            <input
              type="checkbox"
              checked={formData.enabled}
              onChange={(e) => handleFieldChange('enabled', e.target.checked)}
              className="sr-only peer"
            />
            <div className="w-11 h-6 bg-slate-700 peer-focus:outline-none rounded-full peer peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:border-slate-300 after:border after:rounded-full after:h-5 after:w-5 after:transition-all peer-checked:bg-brand-600"></div>
          </label>
        </div>

        {formData.enabled && (
          <>
            {/* Tabs */}
            <div className="flex border-b border-slate-800">
              <button
                type="button"
                onClick={() => {
                  setActiveTab('form');
                  handleFieldChange('useUploadedDocx', false);
                }}
                className={`pb-2.5 px-4 text-xs font-semibold border-b-2 transition-all flex items-center gap-1.5 ${
                  activeTab === 'form' && !formData.useUploadedDocx
                    ? 'border-brand-500 text-brand-400'
                    : 'border-transparent text-slate-400 hover:text-slate-200'
                }`}
              >
                <Edit3 className="w-3.5 h-3.5" /> Вручную (Стандартный шаблон)
              </button>
              <button
                type="button"
                onClick={() => {
                  setActiveTab('upload');
                  if (formData.uploadedDocxData) {
                    handleFieldChange('useUploadedDocx', true);
                  }
                }}
                className={`pb-2.5 px-4 text-xs font-semibold border-b-2 transition-all flex items-center gap-1.5 ${
                  activeTab === 'upload' || formData.useUploadedDocx
                    ? 'border-brand-500 text-brand-400'
                    : 'border-transparent text-slate-400 hover:text-slate-200'
                }`}
              >
                <FileUp className="w-3.5 h-3.5" /> Загрузить из Word (.docx)
                {formData.uploadedFileName && (
                  <span className="w-2 h-2 rounded-full bg-emerald-400 inline-block ml-1" />
                )}
              </button>
            </div>

            {activeTab === 'upload' ? (
              <div className="space-y-4">
                {formData.uploadedDocxData && formData.uploadedFileName ? (
                  <div className="p-4 bg-slate-800/80 border border-emerald-500/50 rounded-xl space-y-3">
                    <div className="flex items-center justify-between">
                      <div className="flex items-center gap-2 text-emerald-400 text-sm font-medium">
                        <FileCheck className="w-5 h-5" />
                        Загружен титульный лист: {formData.uploadedFileName}
                      </div>
                      <button
                        type="button"
                        onClick={handleClearUploaded}
                        className="text-xs text-rose-400 hover:text-rose-300 flex items-center gap-1"
                      >
                        <Trash2 className="w-3.5 h-3.5" /> Удалить
                      </button>
                    </div>

                    {formData.uploadedHtmlPreview && (
                      <div className="bg-white text-slate-900 p-4 rounded-lg text-xs max-h-60 overflow-y-auto border border-slate-300 font-gost leading-normal">
                        <div
                          dangerouslySetInnerHTML={{ __html: formData.uploadedHtmlPreview }}
                        />
                      </div>
                    )}
                  </div>
                ) : (
                  <div className="border-2 border-dashed border-slate-700 hover:border-brand-500 rounded-xl p-8 text-center transition-colors bg-slate-800/30">
                    <input
                      type="file"
                      id="docx-title-upload"
                      accept=".docx"
                      onChange={handleFileUpload}
                      className="hidden"
                    />
                    <label
                      htmlFor="docx-title-upload"
                      className="cursor-pointer flex flex-col items-center justify-center space-y-3"
                    >
                      <div className="w-12 h-12 rounded-full bg-brand-500/10 text-brand-400 flex items-center justify-center">
                        <FileUp className="w-6 h-6" />
                      </div>
                      <div className="text-sm font-semibold text-white">
                        {uploading ? 'Чтение документа...' : 'Выберите Word файл (.docx) с титульным листом'}
                      </div>
                      <p className="text-xs text-slate-400 max-w-sm">
                        Создайте файл в Word, содержащий только 1 страницу вашего университетского титульника, и загрузите его сюда. Он автоматически встанет первой страницей!
                      </p>
                    </label>
                  </div>
                )}

                {uploadError && (
                  <div className="p-3 bg-rose-500/10 border border-rose-500/30 rounded-lg text-xs text-rose-400">
                    {uploadError}
                  </div>
                )}
              </div>
            ) : (
              <div className="space-y-3 max-h-[55vh] overflow-y-auto pr-1">
                <div>
                  <label className="block text-xs font-medium text-slate-300 mb-1">
                    Министерство / Ведомство:
                  </label>
                  <input
                    type="text"
                    value={formData.ministry}
                    onChange={(e) => handleFieldChange('ministry', e.target.value)}
                    className="w-full px-3 py-1.5 bg-slate-800/80 border border-slate-700 rounded-lg text-xs text-white"
                  />
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-300 mb-1">
                    Наименование ВУЗа / Организации:
                  </label>
                  <textarea
                    value={formData.university}
                    onChange={(e) => handleFieldChange('university', e.target.value)}
                    rows={2}
                    className="w-full px-3 py-1.5 bg-slate-800/80 border border-slate-700 rounded-lg text-xs text-white"
                  />
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-medium text-slate-300 mb-1">Факультет:</label>
                    <input
                      type="text"
                      value={formData.faculty}
                      onChange={(e) => handleFieldChange('faculty', e.target.value)}
                      className="w-full px-3 py-1.5 bg-slate-800/80 border border-slate-700 rounded-lg text-xs text-white"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-300 mb-1">Кафедра:</label>
                    <input
                      type="text"
                      value={formData.department}
                      onChange={(e) => handleFieldChange('department', e.target.value)}
                      className="w-full px-3 py-1.5 bg-slate-800/80 border border-slate-700 rounded-lg text-xs text-white"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-medium text-slate-300 mb-1">Вид работы:</label>
                    <select
                      value={formData.workType}
                      onChange={(e) => handleFieldChange('workType', e.target.value)}
                      className="w-full px-3 py-1.5 bg-slate-800 border border-slate-700 rounded-lg text-xs text-white"
                    >
                      <option value="КУРСОВОЙ ПРОЕКТ">КУРСОВОЙ ПРОЕКТ</option>
                      <option value="КУРСОВАЯ РАБОТА">КУРСОВАЯ РАБОТА</option>
                      <option value="ВЫПУСКНАЯ КВАЛИФИКАЦИОННАЯ РАБОТА">ВЫПУСКНАЯ КВАЛИФИКАЦИОННАЯ РАБОТА (ВКР)</option>
                      <option value="МАГИСТЕРСКАЯ ДИССЕРТАЦИЯ">МАГИСТЕРСКАЯ ДИССЕРТАЦИЯ</option>
                      <option value="РЕФЕРАТ">РЕФЕРАТ</option>
                      <option value="ОТЧЕТ ПО ПРАКТИКЕ">ОТЧЕТ ПО ПРАКТИКЕ</option>
                      <option value="НАУЧНЫЙ ДОКЛАД">НАУЧНЫЙ ДОКЛАД</option>
                    </select>
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-300 mb-1">Дисциплина (если есть):</label>
                    <input
                      type="text"
                      value={formData.discipline || ''}
                      onChange={(e) => handleFieldChange('discipline', e.target.value)}
                      placeholder="по дисциплине ..."
                      className="w-full px-3 py-1.5 bg-slate-800/80 border border-slate-700 rounded-lg text-xs text-white"
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-300 mb-1">Тема работы:</label>
                  <input
                    type="text"
                    value={formData.topic}
                    onChange={(e) => handleFieldChange('topic', e.target.value)}
                    className="w-full px-3 py-1.5 bg-slate-800/80 border border-slate-700 rounded-lg text-xs font-medium text-white"
                  />
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-medium text-slate-300 mb-1">Студент (ФИО):</label>
                    <input
                      type="text"
                      value={formData.studentName}
                      onChange={(e) => handleFieldChange('studentName', e.target.value)}
                      className="w-full px-3 py-1.5 bg-slate-800/80 border border-slate-700 rounded-lg text-xs text-white"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-300 mb-1">Группа:</label>
                    <input
                      type="text"
                      value={formData.studentGroup}
                      onChange={(e) => handleFieldChange('studentGroup', e.target.value)}
                      className="w-full px-3 py-1.5 bg-slate-800/80 border border-slate-700 rounded-lg text-xs text-white"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-medium text-slate-300 mb-1">Научный руководитель (ФИО):</label>
                    <input
                      type="text"
                      value={formData.supervisorName}
                      onChange={(e) => handleFieldChange('supervisorName', e.target.value)}
                      className="w-full px-3 py-1.5 bg-slate-800/80 border border-slate-700 rounded-lg text-xs text-white"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-300 mb-1">Звание / Должность:</label>
                    <input
                      type="text"
                      value={formData.supervisorTitle}
                      onChange={(e) => handleFieldChange('supervisorTitle', e.target.value)}
                      placeholder="канд. техн. наук, доцент"
                      className="w-full px-3 py-1.5 bg-slate-800/80 border border-slate-700 rounded-lg text-xs text-white"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-medium text-slate-300 mb-1">Город:</label>
                    <input
                      type="text"
                      value={formData.city}
                      onChange={(e) => handleFieldChange('city', e.target.value)}
                      className="w-full px-3 py-1.5 bg-slate-800/80 border border-slate-700 rounded-lg text-xs text-white"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-300 mb-1">Год:</label>
                    <input
                      type="text"
                      value={formData.year}
                      onChange={(e) => handleFieldChange('year', e.target.value)}
                      className="w-full px-3 py-1.5 bg-slate-800/80 border border-slate-700 rounded-lg text-xs text-white"
                    />
                  </div>
                </div>
              </div>
            )}
          </>
        )}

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
            onClick={handleSave}
            className="px-5 py-2 bg-gradient-to-r from-brand-600 to-brand-500 hover:from-brand-500 hover:to-brand-400 text-white rounded-xl text-sm font-semibold shadow-lg shadow-brand-500/25 flex items-center gap-2 transition-all"
          >
            <Check className="w-4 h-4" /> Применить
          </button>
        </div>
      </div>
    </Modal>
  );
};
