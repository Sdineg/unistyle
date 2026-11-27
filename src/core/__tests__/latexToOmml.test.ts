import { describe, expect, it } from 'vitest';
import { Document, Packer, Paragraph } from 'docx';
import JSZip from 'jszip';

import { latexToDocxMath, sanitizeLatexInput } from '../latexToOmml';
import { parseMarkdownToDocument } from '../parser';
import { generateDocxDocument } from '../docxExporter';
import { DEFAULT_MARKDOWN } from '../../data/defaultDocument';
import { DEFAULT_TITLE_PAGE } from '../titlePageParser';
import type { DocumentSettings } from '../../types/document';

const TEST_SETTINGS: DocumentSettings = {
  standard: 'sto-sgau-2018',
  fontFamily: 'Times New Roman',
  fontSizePt: 14,
  lineSpacing: 1.5,
  paragraphIndentCm: 1.25,
  marginsMm: { top: 20, bottom: 20, left: 30, right: 15 },
  pageNumberPosition: 'bottom-center',
  showPageNumbersOnFirstPage: false,
  strictRussianTypography: true,
};

async function mathExprToDocumentXml(latex: string): Promise<string> {
  const doc = new Document({
    sections: [
      {
        children: [
          new Paragraph({
            children: [latexToDocxMath(latex)],
          }),
        ],
      },
    ],
  });
  const buffer = await Packer.toBuffer(doc);
  const zip = await JSZip.loadAsync(buffer);
  return await zip.file('word/document.xml')!.async('string');
}

describe('latexToOmml', () => {
  it('конвертирует дробь, степень и радикал в нативные OMML-узлы', async () => {
    const xml = await mathExprToDocumentXml(
      String.raw`y = \frac{\sqrt{x^2 + 1}}{x_i + \alpha}`
    );
    expect(xml).toContain('<m:oMath>');
    expect(xml).toContain('<m:f>');
    expect(xml).toContain('<m:rad>');
    expect(xml).toContain('<m:sSup>');
    expect(xml).toContain('<m:sSub>');
    expect(xml).toContain('α');
  });

  it('конвертирует суммы и интегралы с непустым телом <m:e> в <m:nary>', async () => {
    const sumXml = await mathExprToDocumentXml(String.raw`\sum_{i=1}^{n} w_i \cdot x_i`);
    expect(sumXml).toContain('<m:nary>');
    expect(sumXml).toContain('m:val="∑"');
    expect(sumXml).toContain('<m:e>');
    expect(sumXml).not.toContain('<m:e/>');

    const intXml = await mathExprToDocumentXml(String.raw`\int_{0}^{\infty} f(x) dx`);
    expect(intXml).toContain('<m:nary>');
    expect(intXml).not.toContain('<m:e/>');
    expect(intXml).toContain('∞');
  });

  it('генерирует клиентский DOCX с updateFields, стилями, автооглавлением и OMML', async () => {
    const parsed = parseMarkdownToDocument(DEFAULT_MARKDOWN);
    const blob = await generateDocxDocument(parsed, DEFAULT_TITLE_PAGE, TEST_SETTINGS);
    const arrayBuffer = await blob.arrayBuffer();
    const zip = await JSZip.loadAsync(arrayBuffer);

    const docXml = await zip.file('word/document.xml')!.async('string');
    const stylesXml = await zip.file('word/styles.xml')!.async('string');
    const settingsXml = await zip.file('word/settings.xml')!.async('string');

    expect(settingsXml).toContain('w:updateFields');
    expect(stylesXml).toContain('w:styleId="Heading1"');
    expect(stylesXml).toContain('w:styleId="STOStructuralHeading"');
    expect(stylesXml).toContain('w:styleId="STOStructuralNoTOC"');
    expect(stylesXml).toContain('w:styleId="STOBibliographyItem"');
    expect(stylesXml).toContain('w:styleId="TOC1"');

    // OMML formulas present in body (both block and inline)
    expect(docXml).toContain('<m:oMath>');
    expect(docXml).toContain('<m:nary>');
    expect(docXml).not.toContain('<m:e/>');

    // Real TOC field with \u, \h, \z, right dot leader, and Sentence case entries; РЕФЕРАТ excluded from TOC
    expect(docXml).toContain('TOC \\h \\o &quot;1-3&quot; \\u \\z');
    expect(docXml).toContain('w:leader="dot"');
    const sdtStart = docXml.indexOf('<w:sdt>');
    const sdtEnd = docXml.indexOf('</w:sdt>', sdtStart);
    expect(sdtStart).toBeGreaterThan(-1);
    const sdtXml = docXml.slice(sdtStart, sdtEnd);
    expect(sdtXml).toContain('Введение');
    expect(sdtXml).toContain('1 Анализ требований стандарта СТО 02068410-004-2018');
    expect(sdtXml).toContain('Список использованных источников');
    expect(sdtXml).not.toContain('РЕФЕРАТ');
    expect(sdtXml).not.toContain('Реферат');

    // En-dashes normalized in body XML
    expect(docXml).toContain('\u2013');
    expect(docXml).not.toContain('\u2014');
  });

  it('sanitizeLatexInput очищает окружения equation, label, tag и внешние $$', () => {
    const raw = String.raw`\begin{equation}\label{eq:1}\tag{1}
$$E = m c^2$$
\end{equation}`;
    expect(sanitizeLatexInput(raw)).toBe('E = m c^2');
  });

  it('DOCX-экспорт соблюдает правила ВКР, пояснения "где" и разбиения 30-строчной таблицы', async () => {
    const rows = Array.from({ length: 30 }, (_, idx) => `${idx + 1}, Значение ${idx + 1}`).join(
      '\n'
    );
    const md = [
      '# РАЗДЕЛ',
      '',
      '$$E = m c^2$$',
      '',
      'Где: $E$ - энергия.',
      '',
      ':::table [title="Длинная таблица"]',
      '№, Значение',
      rows,
      ':::',
    ].join('\n');

    const vkrTitle = {
      ...DEFAULT_TITLE_PAGE,
      enabled: true,
      workType: 'ВЫПУСКНАЯ КВАЛИФИКАЦИОННАЯ РАБОТА',
      educationLevel: 'Бакалавриат',
      direction: '09.03.01 Информатика',
      faculty: '',
      topic: 'Разработка сервиса',
      studentName: 'Иванов Иван Иванович',
      supervisorName: 'Силантьев Андрей Вячеславович',
    };

    const parsed = parseMarkdownToDocument(md);
    const blob = await generateDocxDocument(parsed, vkrTitle, TEST_SETTINGS);
    const zip = await JSZip.loadAsync(await blob.arrayBuffer());
    const docXml = await zip.file('word/document.xml')!.async('string');

    expect(docXml).toContain('ВЫПУСКНАЯ КВАЛИФИКАЦИОННАЯ РАБОТА');
    expect(docXml).toContain('по программе бакалавриата');
    expect(docXml).toContain('Обучающийся');
    expect(docXml).toContain('Научный руководитель ВКР');
    expect(docXml).toContain('И. И. Иванов');
    expect(docXml).toContain('А. В. Силантьев');
    expect(docXml).not.toContain('«Разработка сервиса»');

    expect(docXml).toContain('STOFormulaExplanation');
    expect(docXml).toContain('Продолжение таблицы 1');
    expect(docXml).toContain('<w:cantSplit/>');
    expect(docXml).toContain('<w:tblHeader/>');
  });
});
