import {
  Document,
  Packer,
  Paragraph,
  TextRun,
  Table,
  TableRow,
  TableCell,
  TableBorders,
  TableOfContents,
  WidthType,
  AlignmentType,
  BorderStyle,
  VerticalAlignTable,
  LeaderType,
  Math as DocxMath,
  convertMillimetersToTwip,
  Footer,
  PageNumber,
  ImageRun,
} from 'docx';
import { saveAs } from 'file-saver';
import { estimateTableRowLines, paginateBlocks, ParseResult } from './parser';
import { TitlePageConfig, DocumentSettings } from '../types/document';
import { formatStoBibRecord } from './bibEngine';
import { formatTableCaption } from './tableCaption';
import { latexToDocxMath } from './latexToOmml';
import {
  formatFormulaExplanation,
  formatTocTitle,
  isExcludedFromToc,
  normalizeDashes,
} from './typography';
import { buildTitleRenderModel } from './titlePageParser';

function splitTableRowsForDocx(
  rows: string[][],
  colCount: number,
  maxLines = 28.5
): string[][][] {
  if (!rows.length) return [[]];
  const chunks: string[][][] = [];
  let currentChunk: string[][] = [];
  let usedLines = 0;

  for (const row of rows) {
    const rowLines = estimateTableRowLines(row, colCount);
    if (currentChunk.length > 0 && usedLines + rowLines > maxLines) {
      chunks.push(currentChunk);
      currentChunk = [row];
      usedLines = rowLines;
    } else {
      currentChunk.push(row);
      usedLines += rowLines;
    }
  }

  if (currentChunk.length > 0) {
    chunks.push(currentChunk);
  }
  return chunks;
}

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
    const titleModel = buildTitleRenderModel(titleConfig);
    const titlePageChildren: (Paragraph | Table)[] = [
      new Paragraph({
        alignment: AlignmentType.CENTER,
        spacing: { after: 80, line: 276 },
        indent: { firstLine: 0 },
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
        indent: { firstLine: 0 },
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
      ...(titleModel.institute
        ? [
            new Paragraph({
              alignment: AlignmentType.CENTER,
              spacing: { after: 40, line: 276 },
              indent: { firstLine: 0 },
              children: [
                new TextRun({
                  text: titleModel.institute,
                  font: settings.fontFamily,
                  size: 24,
                }),
              ],
            }),
          ]
        : []),
      ...(titleModel.faculty
        ? [
            new Paragraph({
              alignment: AlignmentType.CENTER,
              spacing: { after: 40, line: 276 },
              indent: { firstLine: 0 },
              children: [
                new TextRun({
                  text: titleModel.faculty,
                  font: settings.fontFamily,
                  size: 24,
                }),
              ],
            }),
          ]
        : []),
      ...(titleModel.needsFacultySpacer
        ? [
            new Paragraph({
              alignment: AlignmentType.CENTER,
              spacing: { after: 40, line: 276 },
              indent: { firstLine: 0 },
              children: [
                new TextRun({
                  text: ' ',
                  font: settings.fontFamily,
                  size: 24,
                }),
              ],
            }),
          ]
        : []),
      ...(titleModel.department
        ? [
            new Paragraph({
              alignment: AlignmentType.CENTER,
              spacing: { after: 120, line: 276 },
              indent: { firstLine: 0 },
              children: [
                new TextRun({
                  text: titleModel.department,
                  font: settings.fontFamily,
                  size: 24,
                }),
              ],
            }),
          ]
        : []),
      new Paragraph({ spacing: { before: 700 }, indent: { firstLine: 0 } }),
      new Paragraph({
        alignment: AlignmentType.CENTER,
        spacing: { after: 240 },
        indent: { firstLine: 0 },
        children: [
          new TextRun({
            text: titleModel.workType,
            font: settings.fontFamily,
            size: baseFontSizeHalfPoints,
          }),
        ],
      }),
      new Paragraph({
        alignment: AlignmentType.CENTER,
        spacing: { after: 240 },
        indent: { firstLine: 0 },
        children: [
          new TextRun({
            text: titleModel.topicText,
            font: settings.fontFamily,
            size: baseFontSizeHalfPoints,
            bold: true,
          }),
        ],
      }),
    ];

    for (const sub of titleModel.subtitleLines) {
      titlePageChildren.push(
        new Paragraph({
          alignment: AlignmentType.CENTER,
          spacing: { after: 40, line: 276 },
          indent: { firstLine: 0 },
          children: [
            new TextRun({
              text: sub,
              font: settings.fontFamily,
              size: 24,
            }),
          ],
        })
      );
    }

    titlePageChildren.push(new Paragraph({ spacing: { before: 900 }, indent: { firstLine: 0 } }));

    const noBorder = { style: BorderStyle.NONE, size: 0, color: 'FFFFFF' };
    titlePageChildren.push(
      new Table({
        width: { size: 100, type: WidthType.PERCENTAGE },
        rows: titleModel.sigRows.map(
          ({ left, right }) =>
            new TableRow({
              children: [
                new TableCell({
                  width: { size: 68, type: WidthType.PERCENTAGE },
                  borders: { top: noBorder, bottom: noBorder, left: noBorder, right: noBorder },
                  children: [
                    new Paragraph({
                      alignment: AlignmentType.LEFT,
                      spacing: { after: 100 },
                      indent: { firstLine: 0 },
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
                      indent: { firstLine: 0 },
                      children: [new TextRun({ text: right, font: settings.fontFamily, size: 24 })],
                    }),
                  ],
                }),
              ],
            })
        ),
      }),
      new Paragraph({ spacing: { before: 800 }, indent: { firstLine: 0 } }),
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

  const paginated = paginateBlocks(parseResult.blocks, titleConfig.enabled);
  const headingPageMap = paginated.headingPages;
  const blockPageMap = new Map<string, number>();
  let bibliographyPageNo: number | undefined;
  paginated.pages.forEach((pageBlocks, pIdx) => {
    const pageNo = titleConfig.enabled ? pIdx + 2 : pIdx + 1;
    for (const blk of pageBlocks) {
      if (blk.type === 'bibliography') {
        bibliographyPageNo = pageNo;
      } else if ('id' in blk && blk.id) {
        blockPageMap.set(blk.id, pageNo);
      }
    }
  });

  // 2. Main Content Section
  const mainChildren: (Paragraph | Table | TableOfContents)[] = [];
  let isFirstContentBlock = true;
  const tocIndex = parseResult.blocks.findIndex((b) => b.type === 'toc');

  const formatTextRuns = (text: string): (TextRun | DocxMath)[] => {
    const processed = text.replace(/\[@([^\]]+)\]/g, (full, key: string) => {
      const num = parseResult.citationMap.get(key);
      return num !== undefined ? `[${num}]` : full;
    });

    const runs: (TextRun | DocxMath)[] = [];
    const mathParts = processed.split(/((?<!\\)\$(?!\s)(?:[^$\n])+?(?<!\s)\$(?!\d))/g);

    for (const mPart of mathParts) {
      if (!mPart) continue;
      if (mPart.startsWith('$') && mPart.endsWith('$') && mPart.length > 2) {
        runs.push(latexToDocxMath(mPart.slice(1, -1).trim()));
        continue;
      }

      const parts = mPart.split(/(\*\*[^*]+\*\*|\*[^*]+\*)/g);
      for (const part of parts) {
        if (!part) continue;
        if (part.startsWith('**') && part.endsWith('**')) {
          runs.push(
            new TextRun({
              text: normalizeDashes(part.slice(2, -2)),
              font: settings.fontFamily,
              size: baseFontSizeHalfPoints,
              bold: true,
            })
          );
        } else if (part.startsWith('*') && part.endsWith('*')) {
          runs.push(
            new TextRun({
              text: normalizeDashes(part.slice(1, -1)),
              font: settings.fontFamily,
              size: baseFontSizeHalfPoints,
              italics: true,
            })
          );
        } else {
          runs.push(
            new TextRun({
              text: normalizeDashes(part),
              font: settings.fontFamily,
              size: baseFontSizeHalfPoints,
            })
          );
        }
      }
    }
    return runs;
  };

  for (let blockIdx = 0; blockIdx < parseResult.blocks.length; blockIdx++) {
    const block = parseResult.blocks[blockIdx];
    switch (block.type) {
      case 'heading': {
        const isLevel1 = block.level === 1;
        const shouldBreak = (isLevel1 || block.isStructural) && !isFirstContentBlock;
        isFirstContentBlock = false;
        const excludedFromToc =
          isExcludedFromToc(block.text) || (tocIndex >= 0 && blockIdx < tocIndex);

        if (block.isStructural) {
          const title = formatTocTitle(block.text, true);
          mainChildren.push(
            new Paragraph({
              style: excludedFromToc ? 'STOStructuralNoTOC' : 'STOStructuralHeading',
              alignment: AlignmentType.CENTER,
              pageBreakBefore: shouldBreak,
              spacing: {
                before: 0,
                after: 240,
                line: lineSpacing,
              },
              indent: { firstLine: 0 },
              keepNext: true,
              children: [
                new TextRun({
                  text: title,
                  font: settings.fontFamily,
                  size: baseFontSizeHalfPoints,
                  bold: true,
                }),
              ],
            })
          );
        } else {
          const level = Math.min(Math.max(block.level, 1), 3);
          const styleId =
            excludedFromToc
              ? 'Normal'
              : level === 1
              ? 'Heading1'
              : level === 2
              ? 'Heading2'
              : 'Heading3';
          const normalizedTitle = normalizeDashes(formatTocTitle(block.text, false));
          const headingText = block.number ? `${block.number} ${normalizedTitle}` : normalizedTitle;

          mainChildren.push(
            new Paragraph({
              style: styleId,
              alignment: AlignmentType.LEFT,
              pageBreakBefore: shouldBreak,
              spacing: {
                before: isLevel1 ? 0 : level === 2 ? 240 : 200,
                after: level === 3 ? 140 : 180,
                line: lineSpacing,
              },
              indent: { firstLine: indentTwips },
              keepNext: true,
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
        }
        break;
      }

      case 'toc': {
        const shouldBreak = !isFirstContentBlock;
        isFirstContentBlock = false;
        mainChildren.push(
          new Paragraph({
            style: 'STOStructuralNoTOC',
            alignment: AlignmentType.CENTER,
            pageBreakBefore: shouldBreak,
            spacing: { before: 0, after: 240, line: lineSpacing },
            indent: { firstLine: 0 },
            keepNext: true,
            children: [
              new TextRun({
                text: 'Содержание',
                font: settings.fontFamily,
                size: baseFontSizeHalfPoints,
                bold: true,
              }),
            ],
          })
        );

        const cachedEntries: { title: string; level: number; page?: number }[] = [];
        const startIdx = tocIndex >= 0 ? tocIndex + 1 : 0;
        for (let idx = startIdx; idx < parseResult.blocks.length; idx++) {
          const candidate = parseResult.blocks[idx];
          if (candidate.type === 'heading') {
            if (isExcludedFromToc(candidate.text)) continue;
            const title = candidate.isStructural
              ? formatTocTitle(candidate.text, true)
              : candidate.number
              ? `${candidate.number} ${normalizeDashes(formatTocTitle(candidate.text, false))}`
              : normalizeDashes(formatTocTitle(candidate.text, false));
            cachedEntries.push({
              title,
              level: Math.min(Math.max(candidate.level, 1), 3),
              page: headingPageMap.get(candidate.id),
            });
          } else if (candidate.type === 'bibliography' && !candidate.headingAlreadyRendered) {
            cachedEntries.push({
              title: 'Список использованных источников',
              level: 1,
              page: bibliographyPageNo,
            });
          } else if (candidate.type === 'appendix') {
            cachedEntries.push({
              title: normalizeDashes(
                candidate.title
                  ? `Приложение ${candidate.letter}. ${candidate.title}`
                  : `Приложение ${candidate.letter}`
              ),
              level: 1,
              page: blockPageMap.get(candidate.id),
            });
          }
        }

        mainChildren.push(
          new TableOfContents('Содержание', {
            hyperlink: true,
            headingStyleRange: '1-3',
            useAppliedParagraphOutlineLevel: true,
            hideTabAndPageNumbersInWebView: true,
            tabLeader: LeaderType.DOT,
            beginDirty: true,
            cachedEntries,
          })
        );
        break;
      }

      case 'paragraph': {
        isFirstContentBlock = false;
        const isExplanation = !!block.isFormulaExplanation;
        const paraText = isExplanation
          ? formatFormulaExplanation(block.text)
          : block.text;
        mainChildren.push(
          new Paragraph({
            style: isExplanation ? 'STOFormulaExplanation' : 'Normal',
            alignment: AlignmentType.JUSTIFIED,
            spacing: { after: 0, line: lineSpacing },
            indent: { firstLine: isExplanation ? 0 : indentTwips },
            children: formatTextRuns(paraText),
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
              style: 'STOListItem',
              alignment: AlignmentType.JUSTIFIED,
              spacing: { after: 0, line: lineSpacing },
              indent: { left: extraLeft, firstLine: indentTwips },
              children: [
                new TextRun({
                  text: `${item.prefix ? normalizeDashes(item.prefix) + ' ' : '– '}`,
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
        const numCols = Math.max(block.headers.length, ...block.rows.map((r) => r.length), 1);
        const colWidthPercent = 100 / numCols;
        const tableFontSize = (block.fontSizePt || 12) * 2;
        const tableBorder = { style: BorderStyle.SINGLE, size: 4, color: '000000' };
        const rowChunks = splitTableRowsForDocx(block.rows, numCols);

        rowChunks.forEach((chunkRows, chunkIdx) => {
          const isContinuation = chunkIdx > 0;
          // STO 6.2.4: left-aligned without paragraph indent ("Таблица N – ..." or "Продолжение таблицы N")
          mainChildren.push(
            new Paragraph({
              style: 'STOTableCaption',
              alignment: AlignmentType.LEFT,
              spacing: { before: isContinuation ? 0 : 200, after: 100, line: lineSpacing },
              indent: { firstLine: 0 },
              keepNext: true,
              pageBreakBefore: isContinuation,
              children: [
                new TextRun({
                  text: normalizeDashes(
                    formatTableCaption(
                      isContinuation ? { ...block, isContinuation: true } : block
                    )
                  ),
                  font: settings.fontFamily,
                  size: baseFontSizeHalfPoints,
                }),
              ],
            })
          );

          const rows: TableRow[] = [];

          if (block.headers.length > 0) {
            rows.push(
              new TableRow({
                tableHeader: true,
                cantSplit: true,
                children: block.headers.map((cellText, colIdx) => {
                  const conf = block.columnsConfig?.[colIdx];
                  return new TableCell({
                    width: { size: conf?.widthPercent || colWidthPercent, type: WidthType.PERCENTAGE },
                    borders: { top: tableBorder, bottom: tableBorder, left: tableBorder, right: tableBorder },
                    children: [
                      new Paragraph({
                        style: 'STOTableText',
                        alignment: AlignmentType.CENTER,
                        spacing: { before: 60, after: 60, line: 240 },
                        indent: { firstLine: 0 },
                        children: [
                          new TextRun({
                            text: normalizeDashes(cellText || '-'),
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

          chunkRows.forEach((row) => {
            rows.push(
              new TableRow({
                cantSplit: true,
                children: row.map((cellText, colIdx) => {
                  const conf = block.columnsConfig?.[colIdx];
                  return new TableCell({
                    width: { size: conf?.widthPercent || colWidthPercent, type: WidthType.PERCENTAGE },
                    borders: { top: tableBorder, bottom: tableBorder, left: tableBorder, right: tableBorder },
                    children: [
                      new Paragraph({
                        style: 'STOTableText',
                        alignment:
                          conf?.align === 'center'
                            ? AlignmentType.CENTER
                            : conf?.align === 'right'
                            ? AlignmentType.RIGHT
                            : AlignmentType.LEFT,
                        spacing: { before: 40, after: 40, line: 240 },
                        indent: { firstLine: 0 },
                        children: [
                          new TextRun({
                            text: normalizeDashes(cellText || '-'),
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
        });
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
              indent: { firstLine: 0 },
              keepNext: true,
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
            style: 'STOFigureCaption',
            alignment: AlignmentType.CENTER,
            spacing: { before: 80, after: 240, line: lineSpacing },
            indent: { firstLine: 0 },
            children: [
              new TextRun({
                text: normalizeDashes(`Рисунок ${block.figureNumber} – ${block.title}`),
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
        const formulaMath = latexToDocxMath(block.latex);
        if (block.formulaNumber) {
          const noBorders = {
            top: { style: BorderStyle.NONE, size: 0, color: 'FFFFFF' },
            bottom: { style: BorderStyle.NONE, size: 0, color: 'FFFFFF' },
            left: { style: BorderStyle.NONE, size: 0, color: 'FFFFFF' },
            right: { style: BorderStyle.NONE, size: 0, color: 'FFFFFF' },
          };
          mainChildren.push(
            new Table({
              width: { size: 100, type: WidthType.PERCENTAGE },
              borders: TableBorders.NONE,
              rows: [
                new TableRow({
                  children: [
                    new TableCell({
                      width: { size: 12, type: WidthType.PERCENTAGE },
                      borders: noBorders,
                      verticalAlign: VerticalAlignTable.CENTER,
                      children: [new Paragraph({ indent: { firstLine: 0 }, children: [] })],
                    }),
                    new TableCell({
                      width: { size: 76, type: WidthType.PERCENTAGE },
                      borders: noBorders,
                      verticalAlign: VerticalAlignTable.CENTER,
                      children: [
                        new Paragraph({
                          style: 'STOFormula',
                          alignment: AlignmentType.CENTER,
                          spacing: { before: 120, after: 120, line: lineSpacing },
                          indent: { firstLine: 0 },
                          children: [formulaMath],
                        }),
                      ],
                    }),
                    new TableCell({
                      width: { size: 12, type: WidthType.PERCENTAGE },
                      borders: noBorders,
                      verticalAlign: VerticalAlignTable.CENTER,
                      children: [
                        new Paragraph({
                          alignment: AlignmentType.RIGHT,
                          spacing: { before: 120, after: 120, line: lineSpacing },
                          indent: { firstLine: 0 },
                          children: [
                            new TextRun({
                              text: `(${block.formulaNumber})`,
                              font: settings.fontFamily,
                              size: baseFontSizeHalfPoints,
                            }),
                          ],
                        }),
                      ],
                    }),
                  ],
                }),
              ],
            })
          );
        } else {
          mainChildren.push(
            new Paragraph({
              style: 'STOFormula',
              alignment: AlignmentType.CENTER,
              spacing: { before: 180, after: 180, line: lineSpacing },
              indent: { firstLine: 0 },
              children: [formulaMath],
            })
          );
        }
        break;
      }

      case 'appendix': {
        const shouldBreak = !isFirstContentBlock;
        isFirstContentBlock = false;
        mainChildren.push(
          new Paragraph({
            style: 'STOStructuralHeading',
            alignment: AlignmentType.CENTER,
            pageBreakBefore: shouldBreak,
            spacing: { before: 0, after: 100, line: lineSpacing },
            indent: { firstLine: 0 },
            keepNext: true,
            children: [
              new TextRun({
                text: `Приложение ${block.letter}`,
                font: settings.fontFamily,
                size: baseFontSizeHalfPoints,
                bold: true,
              }),
            ],
          }),
          new Paragraph({
            alignment: AlignmentType.CENTER,
            spacing: { after: 100, line: lineSpacing },
            indent: { firstLine: 0 },
            keepNext: true,
            children: [
              new TextRun({
                text: `(${block.appendixType})`,
                font: settings.fontFamily,
                size: baseFontSizeHalfPoints,
                italics: true,
              }),
            ],
          })
        );
        if (block.title) {
          mainChildren.push(
            new Paragraph({
              alignment: AlignmentType.CENTER,
              spacing: { after: 240, line: lineSpacing },
              indent: { firstLine: 0 },
              keepNext: true,
              children: [
                new TextRun({
                  text: normalizeDashes(block.title),
                  font: settings.fontFamily,
                  size: baseFontSizeHalfPoints,
                  bold: true,
                }),
              ],
            })
          );
        }
        const contentLines = block.content
          .split('\n')
          .map((l) => l.trim())
          .filter(Boolean);
        for (const lineText of contentLines.length > 0 ? contentLines : [block.content]) {
          if (!lineText) continue;
          mainChildren.push(
            new Paragraph({
              style: 'Normal',
              alignment: AlignmentType.JUSTIFIED,
              spacing: { after: 0, line: lineSpacing },
              indent: { firstLine: indentTwips },
              children: formatTextRuns(lineText),
            })
          );
        }
        break;
      }

      case 'bibliography': {
        const shouldBreak = !isFirstContentBlock && !block.headingAlreadyRendered;
        isFirstContentBlock = false;
        if (!block.headingAlreadyRendered) {
          mainChildren.push(
            new Paragraph({
              style: 'STOStructuralHeading',
              alignment: AlignmentType.CENTER,
              pageBreakBefore: shouldBreak,
              spacing: { before: 0, after: 240, line: lineSpacing },
              indent: { firstLine: 0 },
              keepNext: true,
              children: [
                new TextRun({
                  text: 'Список использованных источников',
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
              style: 'STOBibliographyItem',
              alignment: AlignmentType.JUSTIFIED,
              spacing: { after: 0, line: lineSpacing },
              indent: { firstLine: indentTwips },
              children: [
                new TextRun({
                  // STO 5.9.1: Arabic numeral WITHOUT dot and with paragraph indent
                  text: normalizeDashes(`${idx + 1} ${bibText}`),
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

  const rightTabPosTwips = convertMillimetersToTwip(165);
  const doc = new Document({
    features: {
      updateFields: true,
    },
    styles: {
      default: {
        document: {
          run: {
            font: settings.fontFamily,
            size: baseFontSizeHalfPoints,
            color: '000000',
          },
          paragraph: {
            spacing: { line: lineSpacing, after: 0 },
          },
        },
      },
      paragraphStyles: [
        {
          id: 'Normal',
          name: 'Normal',
          quickFormat: true,
          paragraph: {
            alignment: AlignmentType.JUSTIFIED,
            spacing: { after: 0, line: lineSpacing },
            indent: { firstLine: indentTwips },
          },
          run: {
            font: settings.fontFamily,
            size: baseFontSizeHalfPoints,
            color: '000000',
          },
        },
        {
          id: 'Heading1',
          name: 'heading 1',
          basedOn: 'Normal',
          next: 'Normal',
          quickFormat: true,
          paragraph: {
            alignment: AlignmentType.LEFT,
            spacing: { before: 0, after: 180, line: lineSpacing },
            indent: { firstLine: indentTwips },
            keepNext: true,
            outlineLevel: 0,
          },
          run: {
            font: settings.fontFamily,
            size: baseFontSizeHalfPoints,
            bold: true,
            color: '000000',
          },
        },
        {
          id: 'Heading2',
          name: 'heading 2',
          basedOn: 'Normal',
          next: 'Normal',
          quickFormat: true,
          paragraph: {
            alignment: AlignmentType.LEFT,
            spacing: { before: 240, after: 180, line: lineSpacing },
            indent: { firstLine: indentTwips },
            keepNext: true,
            outlineLevel: 1,
          },
          run: {
            font: settings.fontFamily,
            size: baseFontSizeHalfPoints,
            bold: true,
            color: '000000',
          },
        },
        {
          id: 'Heading3',
          name: 'heading 3',
          basedOn: 'Normal',
          next: 'Normal',
          quickFormat: true,
          paragraph: {
            alignment: AlignmentType.LEFT,
            spacing: { before: 200, after: 140, line: lineSpacing },
            indent: { firstLine: indentTwips },
            keepNext: true,
            outlineLevel: 2,
          },
          run: {
            font: settings.fontFamily,
            size: baseFontSizeHalfPoints,
            bold: true,
            color: '000000',
          },
        },
        {
          id: 'STOStructuralHeading',
          name: 'STO Structural Heading',
          basedOn: 'Normal',
          next: 'Normal',
          quickFormat: true,
          paragraph: {
            alignment: AlignmentType.CENTER,
            spacing: { before: 0, after: 240, line: lineSpacing },
            indent: { firstLine: 0 },
            keepNext: true,
            outlineLevel: 0,
          },
          run: {
            font: settings.fontFamily,
            size: baseFontSizeHalfPoints,
            bold: true,
            allCaps: true,
            color: '000000',
          },
        },
        {
          id: 'STOStructuralNoTOC',
          name: 'STO Structural NoTOC',
          basedOn: 'Normal',
          next: 'Normal',
          paragraph: {
            alignment: AlignmentType.CENTER,
            spacing: { before: 0, after: 240, line: lineSpacing },
            indent: { firstLine: 0 },
            keepNext: true,
          },
          run: {
            font: settings.fontFamily,
            size: baseFontSizeHalfPoints,
            bold: true,
            allCaps: true,
            color: '000000',
          },
        },
        {
          id: 'STOListItem',
          name: 'STO List Item',
          basedOn: 'Normal',
          next: 'STOListItem',
          paragraph: {
            alignment: AlignmentType.JUSTIFIED,
            spacing: { after: 0, line: lineSpacing },
            indent: { firstLine: indentTwips },
          },
          run: {
            font: settings.fontFamily,
            size: baseFontSizeHalfPoints,
            color: '000000',
          },
        },
        {
          id: 'STOTableCaption',
          name: 'STO Table Caption',
          basedOn: 'Normal',
          next: 'Normal',
          paragraph: {
            alignment: AlignmentType.LEFT,
            spacing: { before: 200, after: 100, line: lineSpacing },
            indent: { firstLine: 0 },
            keepNext: true,
          },
          run: {
            font: settings.fontFamily,
            size: baseFontSizeHalfPoints,
            color: '000000',
          },
        },
        {
          id: 'STOFigureCaption',
          name: 'STO Figure Caption',
          basedOn: 'Normal',
          next: 'Normal',
          paragraph: {
            alignment: AlignmentType.CENTER,
            spacing: { before: 80, after: 240, line: lineSpacing },
            indent: { firstLine: 0 },
          },
          run: {
            font: settings.fontFamily,
            size: baseFontSizeHalfPoints,
            color: '000000',
          },
        },
        {
          id: 'STOTableText',
          name: 'STO Table Text',
          basedOn: 'Normal',
          next: 'STOTableText',
          paragraph: {
            alignment: AlignmentType.LEFT,
            spacing: { before: 40, after: 40, line: 240 },
            indent: { firstLine: 0 },
          },
          run: {
            font: settings.fontFamily,
            size: 24,
            color: '000000',
          },
        },
        {
          id: 'STOFormula',
          name: 'STO Formula',
          basedOn: 'Normal',
          next: 'Normal',
          paragraph: {
            alignment: AlignmentType.CENTER,
            spacing: { before: 180, after: 180, line: lineSpacing },
            indent: { firstLine: 0 },
          },
          run: {
            font: settings.fontFamily,
            size: baseFontSizeHalfPoints,
            color: '000000',
          },
        },
        {
          id: 'STOFormulaExplanation',
          name: 'STO Formula Explanation',
          basedOn: 'Normal',
          next: 'Normal',
          paragraph: {
            alignment: AlignmentType.JUSTIFIED,
            spacing: { after: 0, line: lineSpacing },
            indent: { firstLine: 0 },
          },
          run: {
            font: settings.fontFamily,
            size: baseFontSizeHalfPoints,
            color: '000000',
          },
        },
        {
          id: 'STOBibliographyItem',
          name: 'STO Bibliography Item',
          basedOn: 'Normal',
          next: 'STOBibliographyItem',
          paragraph: {
            alignment: AlignmentType.JUSTIFIED,
            spacing: { after: 0, line: lineSpacing },
            indent: { firstLine: indentTwips },
          },
          run: {
            font: settings.fontFamily,
            size: baseFontSizeHalfPoints,
            color: '000000',
          },
        },
        {
          id: 'TOC1',
          name: 'toc 1',
          basedOn: 'Normal',
          next: 'Normal',
          paragraph: {
            alignment: AlignmentType.LEFT,
            spacing: { after: 60, line: 276 },
            indent: { firstLine: 0, left: 0 },
            rightTabStop: rightTabPosTwips,
          },
          run: {
            font: settings.fontFamily,
            size: baseFontSizeHalfPoints,
            color: '000000',
          },
        },
        {
          id: 'TOC2',
          name: 'toc 2',
          basedOn: 'Normal',
          next: 'Normal',
          paragraph: {
            alignment: AlignmentType.LEFT,
            spacing: { after: 60, line: 276 },
            indent: { firstLine: 0, left: 320 },
            rightTabStop: rightTabPosTwips,
          },
          run: {
            font: settings.fontFamily,
            size: baseFontSizeHalfPoints,
            color: '000000',
          },
        },
        {
          id: 'TOC3',
          name: 'toc 3',
          basedOn: 'Normal',
          next: 'Normal',
          paragraph: {
            alignment: AlignmentType.LEFT,
            spacing: { after: 60, line: 276 },
            indent: { firstLine: 0, left: 640 },
            rightTabStop: rightTabPosTwips,
          },
          run: {
            font: settings.fontFamily,
            size: baseFontSizeHalfPoints,
            color: '000000',
          },
        },
      ],
    },
    sections,
  });
  return await Packer.toBlob(doc);
}

export function downloadDocx(blob: Blob, filename = 'document_sto_sgau.docx') {
  saveAs(blob, filename);
}
