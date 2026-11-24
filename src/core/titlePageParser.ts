import mammoth from 'mammoth';
import { TitlePageConfig } from '../types/document';

export const DEFAULT_TITLE_PAGE: TitlePageConfig = {
  enabled: true,
  useUploadedDocx: false,
  uploadedFileName: undefined,
  uploadedDocxData: null,
  uploadedHtmlPreview: undefined,
  uploadedAssetId: undefined,
  ministry: 'МИНИСТЕРСТВО НАУКИ И ВЫСШЕГО ОБРАЗОВАНИЯ РОССИЙСКОЙ ФЕДЕРАЦИИ',
  university:
    'ФЕДЕРАЛЬНОЕ ГОСУДАРСТВЕННОЕ АВТОНОМНОЕ ОБРАЗОВАТЕЛЬНОЕ УЧРЕЖДЕНИЕ ВЫСШЕГО ОБРАЗОВАНИЯ\n«САМАРСКИЙ НАЦИОНАЛЬНЫЙ ИССЛЕДОВАТЕЛЬСКИЙ УНИВЕРСИТЕТ\nИМЕНИ АКАДЕМИКА С. П. КОРОЛЕВА»\n(Самарский университет)',
  institute: 'Институт информатики и кибернетики',
  faculty: 'Факультет информатики',
  department: 'Кафедра программных систем',
  workType: 'КУРСОВАЯ РАБОТА',
  direction: 'по направлению подготовки 09.03.04 Программная инженерия',
  educationLevel: '(уровень бакалавриата)',
  profile: 'направленность (профиль) «Разработка программно-информационных систем»',
  topic:
    'Разработка веб-сервиса автоматического форматирования текстовых документов по стандарту СТО 02068410-004-2018',
  studentName: 'Иванов И. И.',
  studentGroup: '6401-010302D',
  supervisorName: 'Петров П. П.',
  supervisorTitle: 'канд. техн. наук, доцент',
  consultantName: '',
  normocontrolName: '',
  city: 'Самара',
  year: '2026',
};

/**
 * Handles uploaded docx file: parses it with Mammoth to extract HTML preview
 */
export async function parseUploadedTitleDocx(file: File): Promise<{
  arrayBuffer: ArrayBuffer;
  htmlPreview: string;
  fileName: string;
}> {
  const arrayBuffer = await file.arrayBuffer();
  const result = await mammoth.convertToHtml({ arrayBuffer });
  return {
    arrayBuffer,
    htmlPreview: result.value,
    fileName: file.name,
  };
}
