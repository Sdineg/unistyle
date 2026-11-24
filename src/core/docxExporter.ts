import {
  Document,
  Packer,
  Paragraph,
  TextRun,
  Table,
  TableRow,
  TableCell,
  WidthType,
  AlignmentType,
  BorderStyle,
  convertMillimetersToTwip,
  Footer,
  PageNumber,
  ImageRun,
} from 'docx';
import { saveAs } from 'file-saver';
import { ParseResult } from './parser';
import { TitlePageConfig, DocumentSettings } from '../types/document';
import { formatStoBibRecord } from './bibEngine';

function base64ToUint8Array(base64String: string): Uint8Array | null {
  try {
    if (base64String.includes('image/svg+xml')) {
      return null;
    }
    const base64Data = base64String.replace(/^data:image\/\w+;base64,/, '');
    const binaryString = atob(base64Data);
    const bytes = new Uint8Array(binaryString.length);
    for (let i = 0; i < binaryString.length; i++) {
      bytes[i] = binaryString.charCodeAt(i);
    }
    return bytes;
  } catch (e) {
    console.error('Failed to parse base64 image', e);
    return null;
  }
}

/**
 * Client-side DOCX generator for Guest Sandbox mode conforming to STO SGAU 02068410-004-2018.
 */
export async function generateDocxDocument(
  parseResult: ParseResult,
  titleConfig: TitlePageConfig,
  settings: DocumentSettings
): Promise<Blob> {
  const sections = [];

  const margins = {
    top: convertMillimetersToTwip(settings.marginsMm.top),
    bottom: convertMillimetersToTwip(settings.marginsMm.bottom),
    left: convertMillimetersToTwip(settings.marginsMm.left),
    right: convertMillimetersToTwip(settings.marginsMm.right),
  };

  const lineSpacing = 360; // 1.5 line spacing
  const indentTwips = convertMillimetersToTwip(settings.paragraphIndentCm * 10); // 1.25 cm = 12.5 mm
  const baseFontSizeHalfPoints = settings.fontSizePt * 2; // 28 = 14pt

  // 1. Title Page Section (Samara University - Appendix A of STO 02068410-004-2018)
  if (titleConfig.enabled) {
    const titlePageChildren: (Paragraph | Table)[] = [
      new Paragraph({
        alignment: AlignmentType.CENTER,
        spacing: { after: 80, line: 276 },
        children: [
          new TextRun({
            text: titleConfig.ministry,
            font: settings.fontFamily,
            size: 22, // 11pt
          }),
        ],
      }),
      new Paragraph({
        alignment: AlignmentType.CENTER,
        spacing: { after: 140, line: 276 },
        children: [
          new TextRun({
            text: titleConfig.university,
            font: settings.fontFamily,
            size: 22,
          }),
        ],
      }),
      ...(titleConfig.institute
        ? [
            new Paragraph({
              alignment: AlignmentType.CENTER,
              spacing: { after: 40, line: 276 },
              children: [
                new TextRun({
                  text: titleConfig.institute,
                  font: settings.fontFamily,
                  size: 24,
                }),
              ],
            }),
          ]
        : []),
      ...(titleConfig.faculty
        ? [
            new Paragraph({
              alignment: AlignmentType.CENTER,
              spacing: { after: 40, line: 276 },
              children: [
                new TextRun({
                  text: titleConfig.faculty,
                  font: settings.fontFamily,
                  size: 24,
                }),
              ],
            }),
          ]
        : []),
      ...(titleConfig.department
        ? [
            new Paragraph({
              alignment: AlignmentType.CENTER,
              spacing: { after: 120, line: 276 },
              children: [
                new TextRun({
                  text: titleConfig.department,
                  font: settings.fontFamily,
                  size: 24,
                }),
              ],
            }),
          ]
        : []),
      new Paragraph({ spacing: { before: 700 } }),
      new Paragraph({
        alignment: AlignmentType.CENTER,
        spacing: { after: 240 },
        children: [
          new TextRun({
            text: titleConfig.workType.toUpperCase(),
            font: settings.fontFamily,
            size: baseFontSizeHalfPoints,
          }),
        ],
      }),
      new Paragraph({
        alignment: AlignmentType.CENTER,
        spacing: { after: 240 },
        children: [
          new TextRun({
            text: `«${titleConfig.topic}»`,
            font: settings.fontFamily,
            size: baseFontSizeHalfPoints,
            bold: true,
          }),
        ],
      }),
    ];

    for (const sub of [titleConfig.direction, titleConfig.educationLevel, titleConfig.profile]) {
      if (sub && sub.trim()) {
        titlePageChildren.push(
          new Paragraph({
            alignment: AlignmentType.CENTER,
            spacing: { after: 40, line: 276 },
            children: [
              new TextRun({
                text: sub.trim(),
                font: settings.fontFamily,
                size: 24,
              }),
            ],
          })
        );
      }
    }

    titlePageChildren.push(new Paragraph({ spacing: { before: 900 } }));

    const sigPairs: [string, string][] = [
      [
        `Студент${titleConfig.studentGroup ? ' гр. ' + titleConfig.studentGroup : ''} _______________________`,
        titleConfig.studentName,
      ],
      [
        `Руководитель${titleConfig.supervisorTitle ? ' (' + titleConfig.supervisorTitle + ')' : ''} ______________`,
        titleConfig.supervisorName,
      ],
    ];
    if (titleConfig.consultantName) {
      sigPairs.push(['Консультант (при наличии) __________________', titleConfig.consultantName]);
    }
    if (titleConfig.normocontrolName) {
      sigPairs.push(['Нормоконтролер (при наличии) _____________', titleConfig.normocontrolName]);
    }

    const noBorder = { style: BorderStyle.NONE, size: 0, color: 'FFFFFF' };
    titlePageChildren.push(
      new Table({
        width: { size: 100, type: WidthType.PERCENTAGE },
        rows: sigPairs.map(
          ([left, right]) =>
            new TableRow({
              children: [
                new TableCell({
                  width: { size: 68, type: WidthType.PERCENTAGE },
                  borders: { top: noBorder, bottom: noBorder, left: noBorder, right: noBorder },
                  children: [
                    new Paragraph({
                      alignment: AlignmentType.LEFT,
                      spacing: { after: 100 },
                      children: [new TextRun({ text: left, font: settings.fontFamily, size: 24 })],
                    }),
                  ],
                }),
                new TableCell({
                  width: { size: 32, type: WidthType.PERCENTAGE },
                  borders: { top: noBorder, bottom: noBorder, left: noBorder, right: noBorder },
                  children: [
                    new Paragraph({
                      alignment: AlignmentType.RIGHT,
                      spacing: { after: 100 },
                      children: [new TextRun({ text: right, font: settings.fontFamily, size: 24 })],
                    }),
                  ],
                }),
              ],
            })
        ),
      }),
      new Paragraph({ spacing: { before: 800 } }),
      new Paragraph({
        alignment: AlignmentType.CENTER,
        children: [
          new TextRun({
            text: `${titleConfig.city} ${titleConfig.year}`,
            font: settings.fontFamily,
            size: 24,
          }),
        ],
      })
    );

    sections.push({
      properties: { page: { margin: margins } },
      children: titlePageChildren,
    });
  }

  // 2. Main Content Section
  const mainChildren: (Paragraph | Table)[] = [];
  let isFirstContentBlock = true;

  const formatTextRuns = (text: string): TextRun[] => {
    let processed = text;
    for (const [key, num] of parseResult.citationMap.entries()) {
      processed = processed.replace(new RegExp(`\\[@${key}\\]`, 'g'), `[${num}]`);
    }

    const runs: TextRun[] = [];
    const parts = processed.split(/(\*\*[^*]+\*\*|\*[^*]+\*)/g);

    for (const part of parts) {
      if (!part) continue;
      if (part.startsWith('**') && part.endsWith('**')) {
        runs.push(
          new TextRun({
            text: part.slice(2, -2),
            font: settings.fontFamily,
            size: baseFontSizeHalfPoints,
            bold: true,
          })
        );
      } else if (part.startsWith('*') && part.endsWith('*')) {
        runs.push(
          new TextRun({
            text: part.slice(1, -1),
            font: settings.fontFamily,
            size: baseFontSizeHalfPoints,
            italics: true,
          })
        );
      } else {
        runs.push(
          new TextRun({
            text: part,
            font: settings.fontFamily,
            size: baseFontSizeHalfPoints,
          })
        );
      }
    }
    return runs;
  };

  for (const block of parseResult.blocks) {
    switch (block.type) {
      case 'heading': {
        const isLevel1 = block.level === 1;
        const shouldBreak = (isLevel1 || block.isStructural) && !isFirstContentBlock;
        isFirstContentBlock = false;
        const headingText = block.isStructural
          ? block.text.toUpperCase()
          : block.number
          ? `${block.number} ${block.text}`
          : block.text;

        mainChildren.push(
          new Paragraph({
            alignment: block.isStructural ? AlignmentType.CENTER : AlignmentType.LEFT,
            pageBreakBefore: shouldBreak,
            spacing: {
              before: isLevel1 || block.isStructural ? 0 : 240,
              after: 180,
              line: lineSpacing,
            },
            indent: block.isStructural ? undefined : { firstLine: indentTwips },
            children: [
              new TextRun({
                text: headingText,
                font: settings.fontFamily,
                size: baseFontSizeHalfPoints,
                bold: true,
              }),
            ],
          })
        );
        break;
      }

      case 'toc': {
        const shouldBreak = !isFirstContentBlock;
        isFirstContentBlock = false;
        mainChildren.push(
          new Paragraph({
            alignment: AlignmentType.CENTER,
            pageBreakBefore: shouldBreak,
            spacing: { before: 0, after: 240, line: lineSpacing },
            children: [
              new TextRun({
                text: 'СОДЕРЖАНИЕ',
                font: settings.fontFamily,
                size: baseFontSizeHalfPoints,
                bold: true,
              }),
            ],
          })
        );

        for (const h of parseResult.headings) {
          const title = h.isStructural
            ? h.text.toUpperCase()
            : h.number
            ? `${h.number} ${h.text}`
            : h.text;
          const indentLeft = h.level === 1 ? 0 : h.level === 2 ? 320 : 640;

          mainChildren.push(
            new Paragraph({
              alignment: AlignmentType.LEFT,
              spacing: { after: 80, line: 276 },
              indent: { left: indentLeft },
              children: [
                new TextRun({
                  text: title,
                  font: settings.fontFamily,
                  size: baseFontSizeHalfPoints,
                }),
              ],
            })
          );
        }
        break;
      }

      case 'paragraph': {
        isFirstContentBlock = false;
        mainChildren.push(
          new Paragraph({
            alignment: AlignmentType.JUSTIFIED,
            spacing: { after: 0, line: lineSpacing },
            indent: { firstLine: indentTwips },
            children: formatTextRuns(block.text),
          })
        );
        break;
      }

      case 'bullet-list':
      case 'numbered-list': {
        isFirstContentBlock = false;
        block.items.forEach((item) => {
          const extraLeft = (item.indentLevel || 0) * 340;
          mainChildren.push(
            new Paragraph({
              alignment: AlignmentType.JUSTIFIED,
              spacing: { after: 0, line: lineSpacing },
              indent: { left: extraLeft, firstLine: indentTwips },
              children: [
                new TextRun({
                  text: `${item.prefix ? item.prefix + ' ' : '- '}`,
                  font: settings.fontFamily,
                  size: baseFontSizeHalfPoints,
                }),
                ...formatTextRuns(item.text),
              ],
            })
          );
        });
        break;
      }

      case 'table': {
        isFirstContentBlock = false;
        // STO 6.2.4: left-aligned without paragraph indent
        mainChildren.push(
          new Paragraph({
            alignment: AlignmentType.LEFT,
            spacing: { before: 200, after: 100, line: lineSpacing },
            children: [
              new TextRun({
                text: `Таблица ${block.tableNumber} – ${block.title}`,
                font: settings.fontFamily,
                size: baseFontSizeHalfPoints,
              }),
            ],
          })
        );

        const numCols = Math.max(block.headers.length, ...block.rows.map((r) => r.length), 1);
        const colWidthPercent = 100 / numCols;
        const tableFontSize = (block.fontSizePt || 12) * 2;
        const tableBorder = { style: BorderStyle.SINGLE, size: 4, color: '000000' };
        const rows: TableRow[] = [];

        if (block.headers.length > 0) {
          rows.push(
            new TableRow({
              tableHeader: true,
              children: block.headers.map((cellText, colIdx) => {
                const conf = block.columnsConfig?.[colIdx];
                return new TableCell({
                  width: { size: conf?.widthPercent || colWidthPercent, type: WidthType.PERCENTAGE },
                  borders: { top: tableBorder, bottom: tableBorder, left: tableBorder, right: tableBorder },
                  children: [
                    new Paragraph({
                      alignment: AlignmentType.CENTER,
                      spacing: { before: 60, after: 60, line: 240 },
                      children: [
                        new TextRun({
                          text: cellText || '-',
                          font: settings.fontFamily,
                          size: tableFontSize,
                          bold: true,
                        }),
                      ],
                    }),
                  ],
                });
              }),
            })
          );
        }

        block.rows.forEach((row) => {
          rows.push(
            new TableRow({
              children: row.map((cellText, colIdx) => {
                const conf = block.columnsConfig?.[colIdx];
                return new TableCell({
                  width: { size: conf?.widthPercent || colWidthPercent, type: WidthType.PERCENTAGE },
                  borders: { top: tableBorder, bottom: tableBorder, left: tableBorder, right: tableBorder },
                  children: [
                    new Paragraph({
                      alignment:
                        conf?.align === 'center'
                          ? AlignmentType.CENTER
                          : conf?.align === 'right'
                          ? AlignmentType.RIGHT
                          : AlignmentType.LEFT,
                      spacing: { before: 40, after: 40, line: 240 },
                      children: [
                        new TextRun({
                          text: cellText || '-',
                          font: settings.fontFamily,
                          size: tableFontSize,
                        }),
                      ],
                    }),
                  ],
                });
              }),
            })
          );
        });

        mainChildren.push(new Table({ rows, width: { size: 100, type: WidthType.PERCENTAGE } }));
        break;
      }

      case 'figure': {
        isFirstContentBlock = false;
        const imageBytes = base64ToUint8Array(block.src);
        if (imageBytes) {
          const imageType = block.src.includes('image/jpeg') || block.src.includes('image/jpg') ? 'jpg' : 'png';
          mainChildren.push(
            new Paragraph({
              alignment: AlignmentType.CENTER,
              spacing: { before: 240, after: 120 },
              children: [
                new ImageRun({
                  data: imageBytes,
                  transformation: { width: 450, height: 260 },
                  type: imageType,
                }),
              ],
            })
          );
        }

        mainChildren.push(
          new Paragraph({
            alignment: AlignmentType.CENTER,
            spacing: { before: 80, after: 240, line: lineSpacing },
            children: [
              new TextRun({
                text: `Рисунок ${block.figureNumber} – ${block.title}`,
                font: settings.fontFamily,
                size: baseFontSizeHalfPoints,
              }),
            ],
          })
        );
        break;
      }

      case 'formula': {
        isFirstContentBlock = false;
        mainChildren.push(
          new Paragraph({
            alignment: AlignmentType.CENTER,
            spacing: { before: 240, after: 240, line: lineSpacing },
            children: [
              new TextRun({
                text: block.latex,
                font: 'Cambria Math',
                size: baseFontSizeHalfPoints,
                italics: true,
              }),
              ...(block.formulaNumber
                ? [
                    new TextRun({
                      text: `    (${block.formulaNumber})`,
                      font: settings.fontFamily,
                      size: baseFontSizeHalfPoints,
                    }),
                  ]
                : []),
            ],
          })
        );
        break;
      }

      case 'appendix': {
        const shouldBreak = !isFirstContentBlock;
        isFirstContentBlock = false;
        mainChildren.push(
          new Paragraph({
            alignment: AlignmentType.CENTER,
            pageBreakBefore: shouldBreak,
            spacing: { before: 0, after: 100, line: lineSpacing },
            children: [
              new TextRun({
                text: `ПРИЛОЖЕНИЕ ${block.letter}`,
                font: settings.fontFamily,
                size: baseFontSizeHalfPoints,
                bold: true,
              }),
            ],
          }),
          new Paragraph({
            alignment: AlignmentType.CENTER,
            spacing: { after: 100, line: lineSpacing },
            children: [
              new TextRun({
                text: `(${block.appendixType})`,
                font: settings.fontFamily,
                size: baseFontSizeHalfPoints,
                italics: true,
              }),
            ],
          }),
          new Paragraph({
            alignment: AlignmentType.CENTER,
            spacing: { after: 240, line: lineSpacing },
            children: [
              new TextRun({
                text: block.title,
                font: settings.fontFamily,
                size: baseFontSizeHalfPoints,
                bold: true,
              }),
            ],
          }),
          new Paragraph({
            alignment: AlignmentType.JUSTIFIED,
            spacing: { after: 120, line: lineSpacing },
            indent: { firstLine: indentTwips },
            children: formatTextRuns(block.content),
          })
        );
        break;
      }

      case 'bibliography': {
        const shouldBreak = !isFirstContentBlock;
        isFirstContentBlock = false;
        mainChildren.push(
          new Paragraph({
            alignment: AlignmentType.CENTER,
            pageBreakBefore: shouldBreak,
            spacing: { before: 0, after: 240, line: lineSpacing },
            children: [
              new TextRun({
                text: 'СПИСОК ИСПОЛЬЗОВАННЫХ ИСТОЧНИКОВ',
                font: settings.fontFamily,
                size: baseFontSizeHalfPoints,
                bold: true,
              }),
            ],
          })
        );

        block.sources.forEach((source, idx) => {
          const bibText = formatStoBibRecord(source);
          mainChildren.push(
            new Paragraph({
              alignment: AlignmentType.JUSTIFIED,
              spacing: { after: 60, line: lineSpacing },
              indent: { firstLine: indentTwips },
              children: [
                new TextRun({
                  // STO 5.9.1: Arabic numeral WITHOUT dot and with paragraph indent
                  text: `${idx + 1} ${bibText}`,
                  font: settings.fontFamily,
                  size: baseFontSizeHalfPoints,
                }),
              ],
            })
          );
        });
        break;
      }
    }
  }

  // Footer with bottom-center Arabic page numbering (STO 4.2.1)
  sections.push({
    properties: {
      page: {
        margin: margins,
      },
    },
    footers: {
      default: new Footer({
        children: [
          new Paragraph({
            alignment: AlignmentType.CENTER,
            children: [
              new TextRun({
                children: [PageNumber.CURRENT],
                font: settings.fontFamily,
                size: 24, // 12pt
              }),
            ],
          }),
        ],
      }),
    },
    children: mainChildren,
  });

  const doc = new Document({ sections });
  return await Packer.toBlob(doc);
}

export function downloadDocx(blob: Blob, filename = 'document_sto_sgau.docx') {
  saveAs(blob, filename);
}
