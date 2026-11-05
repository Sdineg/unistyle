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
  Header,
  Footer,
  PageNumber,
  ImageRun,
} from 'docx';
import { saveAs } from 'file-saver';
import { ParseResult } from './parser';
import { TitlePageConfig, DocumentSettings } from '../types/document';
import { formatGostBibRecord } from './bibEngine';

// Helper to convert base64 image data to Uint8Array
function base64ToUint8Array(base64String: string): Uint8Array | null {
  try {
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

export async function generateDocxDocument(
  parseResult: ParseResult,
  titleConfig: TitlePageConfig,
  settings: DocumentSettings
): Promise<Blob> {
  const sections = [];

  // Margins in twips (1 mm = ~56.7 twips)
  const margins = {
    top: convertMillimetersToTwip(settings.marginsMm.top),
    bottom: convertMillimetersToTwip(settings.marginsMm.bottom),
    left: convertMillimetersToTwip(settings.marginsMm.left),
    right: convertMillimetersToTwip(settings.marginsMm.right),
  };

  const lineSpacing = 360; // 1.5 spacing
  const indentTwips = convertMillimetersToTwip(settings.paragraphIndentCm);
  const baseFontSizeHalfPoints = settings.fontSizePt * 2; // 28 half-points = 14pt

  // 1. Title Page Section
  if (titleConfig.enabled) {
    const titlePageChildren: (Paragraph | Table)[] = [];

    // Ministry & University
    titlePageChildren.push(
      new Paragraph({
        alignment: AlignmentType.CENTER,
        spacing: { after: 120, line: 240 },
        children: [
          new TextRun({
            text: titleConfig.ministry,
            font: settings.fontFamily,
            size: 20, // 10pt
            bold: true,
          }),
        ],
      }),
      new Paragraph({
        alignment: AlignmentType.CENTER,
        spacing: { after: 200, line: 240 },
        children: [
          new TextRun({
            text: titleConfig.university,
            font: settings.fontFamily,
            size: 22, // 11pt
            bold: true,
          }),
        ],
      }),
      new Paragraph({
        alignment: AlignmentType.CENTER,
        spacing: { after: 120, line: 240 },
        children: [
          new TextRun({
            text: `${titleConfig.faculty}\n${titleConfig.department}`,
            font: settings.fontFamily,
            size: 24, // 12pt
          }),
        ],
      }),
      // Spacer
      new Paragraph({ spacing: { before: 800 } }),
      // Work Type
      new Paragraph({
        alignment: AlignmentType.CENTER,
        spacing: { before: 400, after: 120 },
        children: [
          new TextRun({
            text: titleConfig.workType,
            font: settings.fontFamily,
            size: 36, // 18pt
            bold: true,
          }),
        ],
      })
    );

    if (titleConfig.discipline) {
      titlePageChildren.push(
        new Paragraph({
          alignment: AlignmentType.CENTER,
          spacing: { after: 240 },
          children: [
            new TextRun({
              text: titleConfig.discipline,
              font: settings.fontFamily,
              size: 26,
            }),
          ],
        })
      );
    }

    // Topic
    titlePageChildren.push(
      new Paragraph({
        alignment: AlignmentType.CENTER,
        spacing: { before: 240, after: 800 },
        children: [
          new TextRun({
            text: `на тему: «${titleConfig.topic}»`,
            font: settings.fontFamily,
            size: 28, // 14pt
            bold: true,
          }),
        ],
      }),
      // Spacer before signatures
      new Paragraph({ spacing: { before: 1200 } }),
      // Signatures block (right-aligned)
      new Paragraph({
        alignment: AlignmentType.RIGHT,
        spacing: { after: 120, line: 280 },
        children: [
          new TextRun({
            text: `Выполнил:\nстудент гр. ${titleConfig.studentGroup}\n${titleConfig.studentName}`,
            font: settings.fontFamily,
            size: 26,
          }),
        ],
      }),
      new Paragraph({
        alignment: AlignmentType.RIGHT,
        spacing: { before: 240, after: 1200, line: 280 },
        children: [
          new TextRun({
            text: `Научный руководитель:\n${titleConfig.supervisorTitle}\n${titleConfig.supervisorName}`,
            font: settings.fontFamily,
            size: 26,
          }),
        ],
      }),
      // City and Year at bottom
      new Paragraph({
        alignment: AlignmentType.CENTER,
        spacing: { before: 800 },
        children: [
          new TextRun({
            text: `${titleConfig.city} – ${titleConfig.year}`,
            font: settings.fontFamily,
            size: 26,
          }),
        ],
      })
    );

    sections.push({
      properties: {
        page: {
          margin: margins,
        },
      },
      children: titlePageChildren,
    });
  }

  // 2. Main Content Section
  const mainChildren: (Paragraph | Table)[] = [];

  // Helper for text formatting (bold, italic, citations)
  const formatTextRuns = (text: string): TextRun[] => {
    // Replace [@citeKey] with [1] based on citationMap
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
        const headingText = block.isStructural
          ? block.text.toUpperCase()
          : block.number
          ? `${block.number} ${block.text}`
          : block.text;

        mainChildren.push(
          new Paragraph({
            alignment: block.isStructural ? AlignmentType.CENTER : AlignmentType.LEFT,
            pageBreakBefore: isLevel1 || block.isStructural,
            spacing: {
              before: isLevel1 ? 0 : 360,
              after: 240,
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
        // Table of contents title
        mainChildren.push(
          new Paragraph({
            alignment: AlignmentType.CENTER,
            pageBreakBefore: true,
            spacing: { before: 0, after: 360, line: lineSpacing },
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

        // Generate TOC items from parsed headings
        for (const h of parseResult.headings) {
          const title = h.isStructural
            ? h.text.toUpperCase()
            : h.number
            ? `${h.number} ${h.text}`
            : h.text;

          const indentLevel = h.level === 1 ? 0 : h.level === 2 ? 300 : 600;

          mainChildren.push(
            new Paragraph({
              alignment: AlignmentType.LEFT,
              spacing: { after: 120, line: 240 },
              indent: { left: indentLevel },
              children: [
                new TextRun({
                  text: title,
                  font: settings.fontFamily,
                  size: baseFontSizeHalfPoints,
                  bold: h.level === 1,
                }),
              ],
            })
          );
        }
        break;
      }

      case 'paragraph': {
        mainChildren.push(
          new Paragraph({
            alignment: AlignmentType.JUSTIFIED,
            spacing: { after: 180, line: lineSpacing },
            indent: { firstLine: indentTwips },
            children: formatTextRuns(block.text),
          })
        );
        break;
      }

      case 'bullet-list':
      case 'numbered-list': {
        block.items.forEach((item) => {
          mainChildren.push(
            new Paragraph({
              alignment: AlignmentType.JUSTIFIED,
              spacing: { after: 120, line: lineSpacing },
              indent: { left: indentTwips + 200, hanging: 200 },
              children: [
                new TextRun({
                  text: `${item.prefix ? item.prefix + ' ' : '— '}`,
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
        // Table Title above table
        mainChildren.push(
          new Paragraph({
            alignment: AlignmentType.LEFT,
            spacing: { before: 360, after: 120, line: lineSpacing },
            indent: { firstLine: indentTwips },
            children: [
              new TextRun({
                text: `Таблица ${block.tableNumber} – ${block.title}`,
                font: settings.fontFamily,
                size: baseFontSizeHalfPoints,
              }),
            ],
          })
        );

        // Table Rows
        const numCols = Math.max(block.headers.length, ...block.rows.map((r) => r.length), 1);
        const colWidthPercent = 100 / numCols;
        const tableFontSize = (block.fontSizePt || 12) * 2;

        const tableBorder = {
          style: BorderStyle.SINGLE,
          size: 4,
          color: '000000',
        };

        const rows: TableRow[] = [];

        // Header row
        if (block.headers.length > 0) {
          rows.push(
            new TableRow({
              tableHeader: true,
              children: block.headers.map((cellText, colIdx) => {
                const conf = block.columnsConfig?.[colIdx];
                return new TableCell({
                  width: {
                    size: conf?.widthPercent || colWidthPercent,
                    type: WidthType.PERCENTAGE,
                  },
                  borders: {
                    top: tableBorder,
                    bottom: tableBorder,
                    left: tableBorder,
                    right: tableBorder,
                  },
                  children: [
                    new Paragraph({
                      alignment:
                        conf?.align === 'center'
                          ? AlignmentType.CENTER
                          : conf?.align === 'right'
                          ? AlignmentType.RIGHT
                          : AlignmentType.LEFT,
                      spacing: { before: 60, after: 60, line: 240 },
                      children: [
                        new TextRun({
                          text: cellText,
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

        // Data rows
        block.rows.forEach((row) => {
          rows.push(
            new TableRow({
              children: row.map((cellText, colIdx) => {
                const conf = block.columnsConfig?.[colIdx];
                return new TableCell({
                  width: {
                    size: conf?.widthPercent || colWidthPercent,
                    type: WidthType.PERCENTAGE,
                  },
                  borders: {
                    top: tableBorder,
                    bottom: tableBorder,
                    left: tableBorder,
                    right: tableBorder,
                  },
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
                          text: cellText || '—',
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

        mainChildren.push(
          new Table({
            rows,
            width: { size: 100, type: WidthType.PERCENTAGE },
          })
        );
        break;
      }

      case 'figure': {
        const imageBytes = base64ToUint8Array(block.src);

        if (imageBytes) {
          const imageType = block.src.includes('image/jpeg') || block.src.includes('image/jpg') ? 'jpg' : 'png';
          mainChildren.push(
            new Paragraph({
              alignment: AlignmentType.CENTER,
              spacing: { before: 360, after: 120 },
              children: [
                new ImageRun({
                  data: imageBytes,
                  transformation: {
                    width: 450,
                    height: 280,
                  },
                  type: imageType,
                }),
              ],
            })
          );
        }

        // Figure Caption below figure
        mainChildren.push(
          new Paragraph({
            alignment: AlignmentType.CENTER,
            spacing: { before: 120, after: 360, line: lineSpacing },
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
        mainChildren.push(
          new Paragraph({
            alignment: AlignmentType.CENTER,
            spacing: { before: 240, after: 240, line: lineSpacing },
            children: [
              new TextRun({
                text: block.latex,
                font: 'Cambria Math',
                size: baseFontSizeHalfPoints + 2,
                italics: true,
              }),
              ...(block.formulaNumber
                ? [
                    new TextRun({
                      text: `\t(${block.formulaNumber})`,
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
        mainChildren.push(
          new Paragraph({
            alignment: AlignmentType.CENTER,
            pageBreakBefore: true,
            spacing: { before: 0, after: 120, line: lineSpacing },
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
            spacing: { after: 120, line: lineSpacing },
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
            spacing: { after: 360, line: lineSpacing },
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
            spacing: { after: 180, line: lineSpacing },
            indent: { firstLine: indentTwips },
            children: formatTextRuns(block.content),
          })
        );
        break;
      }

      case 'bibliography': {
        mainChildren.push(
          new Paragraph({
            alignment: AlignmentType.CENTER,
            pageBreakBefore: true,
            spacing: { before: 0, after: 360, line: lineSpacing },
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
          const bibText = formatGostBibRecord(source);
          mainChildren.push(
            new Paragraph({
              alignment: AlignmentType.JUSTIFIED,
              spacing: { after: 120, line: lineSpacing },
              indent: { firstLine: indentTwips },
              children: [
                new TextRun({
                  text: `${idx + 1}. ${bibText}`,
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

  // Header / Footer with Page numbering (GOST style)
  sections.push({
    properties: {
      page: {
        margin: margins,
      },
    },
    headers: {
      default: new Header({
        children: [
          new Paragraph({
            alignment: AlignmentType.RIGHT,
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

  const doc = new Document({
    sections,
  });

  return await Packer.toBlob(doc);
}

export function downloadDocx(blob: Blob, filename = 'document.docx') {
  saveAs(blob, filename);
}
