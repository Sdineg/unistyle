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
import { computeHeadingPageMap, ParseResult } from './parser';
import { TitlePageConfig, DocumentSettings } from '../types/document';
import { formatStoBibRecord } from './bibEngine';
import { formatTableCaption } from './tableCaption';

interface PreparedDocxImage {
  data: Uint8Array;
  type: 'png' | 'jpg';
  width: number;
  height: number;
}

function safeText(value: unknown): string {
  if (typeof value === 'string') return value;
  if (value == null) return '';
  return String(value);
}

function formatLatexFallback(latex: string): string {
  const map: Record<string, string> = {
    '\\cdot': '·',
    '\\times': '×',
    '\\le': '≤',
    '\\ge': '≥',
    '\\neq': '≠',
    '\\approx': '≈',
    '\\sum': '∑',
    '\\int': '∫',
    '\\alpha': 'α',
    '\\beta': 'β',
    '\\gamma': 'γ',
    '\\sigma': 'σ',
    '\\mu': 'μ',
    '\\pi': 'π',
    '\\omega': 'ω',
    '\\lambda': 'λ',
    '\\Delta': 'Δ',
    '\\rho': 'ρ',
    '\\pm': '±',
    '\\infty': '∞',
    '\\left': '',
    '\\right': '',
  };
  let out = latex;
  for (const [k, v] of Object.entries(map)) {
    out = out.split(k).join(v);
  }
  return out.replace(/\\frac\{([^{}]+)\}\{([^{}]+)\}/g, '($1)/($2)').replace(/\\sqrt\{([^{}]+)\}/g, '√($1)');
}

function base64ToBytes(base64: string): Uint8Array | null {
  try {
    const binaryString = atob(base64);
    const bytes = new Uint8Array(binaryString.length);
    for (let i = 0; i < binaryString.length; i++) {
      bytes[i] = binaryString.charCodeAt(i);
    }
    return bytes;
  } catch {
    return null;
  }
}

function decodeUtf8SvgPayload(payload: string): string | null {
  try {
    return decodeURIComponent(payload);
  } catch {
    // Some producers leave `%` unescaped in SVG text; fall back to the raw payload.
    return payload || null;
  }
}

function loadImageElement(src: string): Promise<HTMLImageElement> {
  return new Promise<HTMLImageElement>((resolve, reject) => {
    const el = new Image();
    el.onload = () => resolve(el);
    el.onerror = () => reject(new Error('Image decode failed'));
    el.src = src;
  });
}

async function rasterizeSvgToPng(svgText: string): Promise<PreparedDocxImage | null> {
  if (
    typeof Image === 'undefined' ||
    typeof document === 'undefined' ||
    typeof URL === 'undefined' ||
    typeof URL.createObjectURL !== 'function'
  ) {
    return null;
  }

  const blob = new Blob([svgText], { type: 'image/svg+xml;charset=utf-8' });
  const objUrl = URL.createObjectURL(blob);
  try {
    const img = await loadImageElement(objUrl);
    const natW = Math.max(1, img.naturalWidth || 450);
    const natH = Math.max(1, img.naturalHeight || 260);
    const scale = Math.min(1, 480 / natW, 300 / natH);
    const width = Math.max(24, Math.round(natW * scale));
    const height = Math.max(24, Math.round(natH * scale));

    const canvas = document.createElement('canvas');
    canvas.width = natW;
    canvas.height = natH;
    const ctx = canvas.getContext('2d');
    if (!ctx) return null;
    ctx.drawImage(img, 0, 0, natW, natH);

    const pngBlob = await new Promise<Blob | null>((resolve) =>
      canvas.toBlob(resolve, 'image/png')
    );
    if (!pngBlob) return null;

    return {
      data: new Uint8Array(await pngBlob.arrayBuffer()),
      type: 'png',
      width,
      height,
    };
  } catch {
    return null;
  } finally {
    URL.revokeObjectURL(objUrl);
  }
}

async function prepareImageForDocx(dataUrl: string): Promise<PreparedDocxImage | null> {
  // Matches both `data:image/png;base64,...` and `data:image/svg+xml;utf8,...`
  // (including `;charset=utf-8,` payloads).
  const match = dataUrl.trim().match(/^data:image\/([^;,]+)((?:;[^,]*)*),(.*)$/is);
  if (!match) return null;

  const subtype = match[1].toLowerCase();
  const params = match[2] || '';
  const payload = match[3] || '';
  const isBase64 = /;\s*base64\b/i.test(params);

  if (subtype.includes('svg')) {
    let svgText: string | null = null;
    if (isBase64) {
      const bytes = base64ToBytes(payload);
      if (!bytes) return null;
      try {
        svgText = new TextDecoder().decode(bytes);
      } catch {
        svgText = null;
      }
    } else {
      svgText = decodeUtf8SvgPayload(payload);
    }
    if (!svgText || !svgText.trim()) return null;
    return rasterizeSvgToPng(svgText);
  }

  if (!isBase64) return null;

  const baseType: 'png' | 'jpg' | 'webp' | null =
    subtype === 'webp'
      ? 'webp'
      : subtype === 'jpeg' || subtype === 'jpg'
      ? 'jpg'
      : subtype === 'png'
      ? 'png'
      : null;
  if (!baseType) return null;

  const rawBytes = base64ToBytes(payload);
  if (!rawBytes) return null;

  if (
    typeof Image === 'undefined' ||
    typeof document === 'undefined' ||
    typeof URL === 'undefined' ||
    typeof URL.createObjectURL !== 'function'
  ) {
    if (baseType === 'webp') return null;
    return { data: rawBytes, type: baseType, width: 450, height: 260 };
  }

  const mime = baseType === 'jpg' ? 'image/jpeg' : baseType === 'webp' ? 'image/webp' : 'image/png';
  const objUrl = URL.createObjectURL(new Blob([rawBytes as unknown as BlobPart], { type: mime }));
  try {
    const img = await loadImageElement(objUrl);

    const natW = Math.max(1, img.naturalWidth || 450);
    const natH = Math.max(1, img.naturalHeight || 260);
    const scale = Math.min(1, 480 / natW, 300 / natH);
    const width = Math.max(24, Math.round(natW * scale));
    const height = Math.max(24, Math.round(natH * scale));

    if (baseType === 'webp') {
      const canvas = document.createElement('canvas');
      canvas.width = natW;
      canvas.height = natH;
      const ctx = canvas.getContext('2d');
      if (!ctx) return null;
      ctx.drawImage(img, 0, 0, natW, natH);
      const pngBlob = await new Promise<Blob | null>((res) => canvas.toBlob(res, 'image/png'));
      if (!pngBlob) return null;
      const pngBytes = new Uint8Array(await pngBlob.arrayBuffer());
      return { data: pngBytes, type: 'png', width, height };
    }

    return { data: rawBytes, type: baseType, width, height };
  } catch {
    return null;
  } finally {
    URL.revokeObjectURL(objUrl);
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
            text: safeText(titleConfig.ministry),
            font: settings.fontFamily,
            size: 22, // 11pt
          }),
        ],
      }),
      new Paragraph({
        alignment: AlignmentType.CENTER,
        spacing: { after: 140, line: 276 },
        children: safeText(titleConfig.university).split('\n').map(
          (uLine, uIdx) =>
            new TextRun({
              text: uLine,
              font: settings.fontFamily,
              size: 22,
              break: uIdx > 0 ? 1 : undefined,
            })
        ),
      }),
      ...(safeText(titleConfig.institute)
        ? [
            new Paragraph({
              alignment: AlignmentType.CENTER,
              spacing: { after: 40, line: 276 },
              children: [
                new TextRun({
                  text: safeText(titleConfig.institute),
                  font: settings.fontFamily,
                  size: 24,
                }),
              ],
            }),
          ]
        : []),
      ...(safeText(titleConfig.faculty)
        ? [
            new Paragraph({
              alignment: AlignmentType.CENTER,
              spacing: { after: 40, line: 276 },
              children: [
                new TextRun({
                  text: safeText(titleConfig.faculty),
                  font: settings.fontFamily,
                  size: 24,
                }),
              ],
            }),
          ]
        : []),
      ...(safeText(titleConfig.department)
        ? [
            new Paragraph({
              alignment: AlignmentType.CENTER,
              spacing: { after: 120, line: 276 },
              children: [
                new TextRun({
                  text: safeText(titleConfig.department),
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
            text: safeText(titleConfig.workType).toUpperCase(),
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
            text: `«${safeText(titleConfig.topic)}»`,
            font: settings.fontFamily,
            size: baseFontSizeHalfPoints,
            bold: true,
          }),
        ],
      }),
    ];

    for (const sub of [
      safeText(titleConfig.direction),
      safeText(titleConfig.educationLevel),
      safeText(titleConfig.profile),
    ]) {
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
        `Студент${
          safeText(titleConfig.studentGroup)
            ? ' гр. ' + safeText(titleConfig.studentGroup)
            : ''
        } _______________________`,
        safeText(titleConfig.studentName),
      ],
      [
        `Руководитель${
          safeText(titleConfig.supervisorTitle)
            ? ' (' + safeText(titleConfig.supervisorTitle) + ')'
            : ''
        } ______________`,
        safeText(titleConfig.supervisorName),
      ],
    ];
    if (safeText(titleConfig.consultantName)) {
      sigPairs.push([
        'Консультант (при наличии) __________________',
        safeText(titleConfig.consultantName),
      ]);
    }
    if (safeText(titleConfig.normocontrolName)) {
      sigPairs.push([
        'Нормоконтролер (при наличии) _____________',
        safeText(titleConfig.normocontrolName),
      ]);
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
            text: `${safeText(titleConfig.city)} ${safeText(titleConfig.year)}`,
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

  // Pre-resolve and measure raster figures cleanly before building paragraphs
  const preparedFigures = new Map<string, PreparedDocxImage>();
  await Promise.all(
    parseResult.blocks.map(async (blk) => {
      if (blk.type === 'figure') {
        const prepared = await prepareImageForDocx(blk.src);
        if (prepared) preparedFigures.set(blk.id, prepared);
      }
    })
  );

  const headingPageMap = computeHeadingPageMap(parseResult.blocks, titleConfig.enabled);

  // 2. Main Content Section
  const mainChildren: (Paragraph | Table)[] = [];
  let isFirstContentBlock = true;

  const formatTextRuns = (text: string): TextRun[] => {
    const processed = text.replace(/\[@([^\]]+)\]/g, (full, key: string) => {
      const num = parseResult.citationMap.get(key);
      return num !== undefined ? `[${num}]` : full;
    });

    const runs: TextRun[] = [];
    const mathParts = processed.split(/((?<!\\)\$(?!\s)(?:[^$\n])+?(?<!\s)\$(?!\d))/g);

    for (const mPart of mathParts) {
      if (!mPart) continue;
      if (mPart.startsWith('$') && mPart.endsWith('$') && mPart.length > 2) {
        runs.push(
          new TextRun({
            text: formatLatexFallback(mPart.slice(1, -1).trim()),
            font: 'Cambria Math',
            size: baseFontSizeHalfPoints,
            italics: true,
          })
        );
        continue;
      }

      const parts = mPart.split(/(\*\*[^*]+\*\*|\*[^*]+\*)/g);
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
          const pageNo = headingPageMap.get(h.id);

          mainChildren.push(
            new Paragraph({
              alignment: AlignmentType.LEFT,
              spacing: { after: 80, line: 276 },
              indent: { left: indentLeft },
              children: [
                new TextRun({
                  text: pageNo ? `${title}  ..........  ${pageNo}` : title,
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
                text: formatTableCaption(block),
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
        const prepared = preparedFigures.get(block.id);
        if (prepared) {
          mainChildren.push(
            new Paragraph({
              alignment: AlignmentType.CENTER,
              spacing: { before: 240, after: 120 },
              children: [
                new ImageRun({
                  data: prepared.data,
                  transformation: { width: prepared.width, height: prepared.height },
                  type: prepared.type,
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
                text: formatLatexFallback(block.latex),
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
        const shouldBreak = !isFirstContentBlock && !block.headingAlreadyRendered;
        isFirstContentBlock = false;
        if (!block.headingAlreadyRendered) {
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
        }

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
