import mammoth from 'mammoth';
import { TitlePageConfig } from '../types/document';

export const DEFAULT_TITLE_PAGE: TitlePageConfig = {
  enabled: true,
  useUploadedDocx: false,
  uploadedFileName: undefined,
  uploadedDocxData: null,
  uploadedHtmlPreview: undefined,
  ministry: 'МИНИСТЕРСТВО НАУКИ И ВЫСШЕГО ОБРАЗОВАНИЯ РОССИЙСКОЙ ФЕДЕРАЦИИ',
  university: 'ФЕДЕРАЛЬНОЕ ГОСУДАРСТВЕННОЕ БЮДЖЕТНОЕ ОБРАЗОВАТЕЛЬНОЕ УЧРЕЖДЕНИЕ ВЫСШЕГО ОБРАЗОВАНИЯ\n«МОСКОВСКИЙ ГОСУДАРСТВЕННЫЙ ТЕХНИЧЕСКИЙ УНИВЕРСИТЕТ ИМЕНИ Н.Э. БАУМАНА»',
  faculty: 'Факультет «Информатика и системы управления»',
  department: 'Кафедра «Программное обеспечение ЭВМ и информационные технологии»',
  workType: 'КУРСОВАЯ РАБОТА',
  discipline: 'по дисциплине «Инженерия программного обеспечения»',
  topic: 'Разработка автоматизированной системы нормоконтроля и верстки студенческих документов по стандарту ГОСТ',
  studentName: 'Иванов Иван Иванович',
  studentGroup: 'ИУ7-71Б',
  supervisorName: 'Петров Петр Петрович',
  supervisorTitle: 'канд. техн. наук, доцент',
  consultantName: '',
  city: 'Москва',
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
