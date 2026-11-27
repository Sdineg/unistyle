import mammoth from 'mammoth';
import { TitlePageConfig } from '../types/document';
import { formatPersonName } from './personName';

export interface TitleRenderModel {
  isVkr: boolean;
  institute: string;
  faculty: string;
  department: string;
  needsFacultySpacer: boolean;
  workType: string;
  topicText: string;
  subtitleLines: string[];
  sigRows: { left: string; right: string }[];
}

export function buildTitleRenderModel(cfg: TitlePageConfig): TitleRenderModel {
  const institute = (cfg.institute || '').trim();
  const faculty = (cfg.faculty || '').trim();
  const department = (cfg.department || '').trim();
  const workType = (cfg.workType || 'КУРСОВАЯ РАБОТА').trim();
  const rawTopic = (cfg.topic || '').trim();
  const direction = (cfg.direction || '').trim();
  const eduLevel = (cfg.educationLevel || '').trim();
  const profile = (cfg.profile || '').trim();
  const studentGroup = (cfg.studentGroup || '').trim();
  const supervisorTitle = (cfg.supervisorTitle || '').trim();

  const isVkr =
    /выпускная\s+квалификационная|магистерская\s+диссертация/i.test(workType);
  const cleanTopic = rawTopic.replace(/^[«"„]+|[»"“]+$/g, '').trim() || rawTopic;
  const topicText = isVkr ? cleanTopic : `«${cleanTopic}»`;

  const subtitleLines: string[] = [];
  if (isVkr) {
    let progLine = '';
    if (/бакалавр/i.test(eduLevel)) {
      progLine = 'по программе бакалавриата';
    } else if (/магистр/i.test(eduLevel)) {
      progLine = 'по программе магистратуры';
    } else if (/специали/i.test(eduLevel)) {
      progLine = 'по программе специалитета';
    } else if (eduLevel) {
      progLine = eduLevel;
    }

    if (progLine && direction && !direction.toLowerCase().startsWith('по программе')) {
      subtitleLines.push(`${progLine} ${direction}`);
    } else if (direction) {
      subtitleLines.push(direction);
    } else if (progLine) {
      subtitleLines.push(progLine);
    }
    if (profile) subtitleLines.push(profile);
  } else {
    for (const part of [direction, eduLevel, profile]) {
      if (part) subtitleLines.push(part);
    }
  }

  const studentName = formatPersonName(cfg.studentName, 'initials-first');
  const supervisorName = formatPersonName(cfg.supervisorName, 'initials-first');
  const consultantName = formatPersonName(cfg.consultantName, 'initials-first');
  const normocontrolName = formatPersonName(cfg.normocontrolName, 'initials-first');

  const sigRows: { left: string; right: string }[] = isVkr
    ? [
        {
          left: `Обучающийся${studentGroup ? ` гр. ${studentGroup}` : ''} ______________________`,
          right: studentName,
        },
        {
          left: `Научный руководитель ВКР${supervisorTitle ? `, ${supervisorTitle}` : ''} _____________`,
          right: supervisorName,
        },
        ...(consultantName
          ? [{ left: 'Консультант __________________', right: consultantName }]
          : []),
        ...(normocontrolName
          ? [{ left: 'Нормоконтролер _____________', right: normocontrolName }]
          : []),
      ]
    : [
        {
          left: `Студент${studentGroup ? ` гр. ${studentGroup}` : ''} ______________________`,
          right: studentName,
        },
        {
          left: `Руководитель${supervisorTitle ? ` (${supervisorTitle})` : ''} _____________`,
          right: supervisorName,
        },
        ...(consultantName
          ? [{ left: 'Консультант (при наличии) __________________', right: consultantName }]
          : []),
        ...(normocontrolName
          ? [{ left: 'Нормоконтролер (при наличии) _____________', right: normocontrolName }]
          : []),
      ];

  return {
    isVkr,
    institute,
    faculty,
    department,
    needsFacultySpacer: !faculty && Boolean(institute) && Boolean(department),
    workType: workType.toUpperCase(),
    topicText,
    subtitleLines,
    sigRows,
  };
}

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
  faculty: '',
  department: 'Кафедра программных систем',
  workType: 'КУРСОВАЯ РАБОТА',
  direction: 'по направлению подготовки 09.03.04 Программная инженерия',
  educationLevel: '(уровень бакалавриата)',
  profile: 'направленность (профиль) «Разработка программно-информационных систем»',
  topic:
    'Разработка веб-сервиса автоматического форматирования текстовых документов по стандарту СТО 02068410-004-2018',
  studentName: 'И. И. Иванов',
  studentGroup: '6401-010302D',
  supervisorName: 'П. П. Петров',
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
