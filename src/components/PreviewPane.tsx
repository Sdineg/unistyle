import React, { useState, useEffect } from 'react';
import katex from 'katex';
import { paginateBlocks, ParseResult } from '../core/parser';
import { TitlePageConfig, DocumentSettings, ParsedBlock } from '../types/document';
import { formatStoBibRecord } from '../core/bibEngine';
import { formatTableCaption } from '../core/tableCaption';
import { formatTocTitle, isExcludedFromToc, normalizeDashes } from '../core/typography';
import { sanitizeHtml } from '../core/sanitizeHtml';
import { apiFetchAssetBlobUrl } from '../api/client';
import { ZoomIn, ZoomOut, Maximize2, Printer } from 'lucide-react';

interface PreviewPaneProps {
  parseResult: ParseResult;
  titleConfig: TitlePageConfig;
  settings: DocumentSettings;
}

function safeText(value: unknown): string {
  if (typeof value === 'string') return value;
  if (value == null) return '';
  return String(value);
}

const MathFormula: React.FC<{ latex: string; displayMode: boolean }> = ({ latex, displayMode }) => {
  const containerRef = React.useRef<HTMLSpanElement>(null);

  useEffect(() => {
    if (!containerRef.current) return;
    try {
      katex.render(latex, containerRef.current, {
        displayMode,
        throwOnError: false,
      });
    } catch {
      if (containerRef.current) {
        containerRef.current.textContent = latex;
      }
    }
  }, [latex, displayMode]);

  return <span ref={containerRef} className={displayMode ? 'my-2 inline-block' : 'inline'} />;
};

const AuthenticatedImage: React.FC<{ src: string; alt: string }> = ({ src, alt }) => {
  const [resolvedSrc, setResolvedSrc] = useState<string>('');
  const [hasError, setHasError] = useState(false);

  useEffect(() => {
    let active = true;
    let objectUrl: string | null = null;

    setHasError(false);
    setResolvedSrc('');

    if (src.startsWith('asset://')) {
      const assetId = src.slice('asset://'.length).trim();
      apiFetchAssetBlobUrl(assetId)
        .then((url) => {
          if (!active) {
            URL.revokeObjectURL(url);
            return;
          }
          objectUrl = url;
          setResolvedSrc(url);
        })
        .catch(() => {
          if (active) {
            setResolvedSrc('');
            setHasError(true);
          }
        });
    } else {
      setResolvedSrc(src);
    }

    return () => {
      active = false;
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [src]);

  if (hasError) {
    return (
      <div className="px-4 py-8 text-xs text-rose-700 border border-dashed border-rose-300 rounded bg-rose-50">
        Не удалось загрузить изображение{alt ? ` (${alt})` : ''}
      </div>
    );
  }

  if (!resolvedSrc) {
    return (
      <div className="px-4 py-8 text-xs text-slate-500 border border-dashed border-slate-300 rounded bg-slate-50">
        Загрузка изображения ({alt})...
      </div>
    );
  }

  return (
    <img
      src={resolvedSrc}
      alt={alt}
      className="max-h-[300px] object-contain rounded"
      onError={() => setHasError(true)}
    />
  );
};

const FormattedInlineText: React.FC<{ text: string; citationMap: Map<string, number> }> = ({
  text,
  citationMap,
}) => {
  const replaced = text.replace(/\[@([^\]]+)\]/g, (full, key: string) => {
    const num = citationMap.get(key);
    return num !== undefined ? `[${num}]` : full;
  });

  const parts = replaced.split(/((?<!\\)\$(?!\s)(?:[^$\n])+?(?<!\s)\$(?!\d))/g);

  return (
    <>
      {parts.map((part, idx) => {
        if (part.startsWith('$') && part.endsWith('$') && part.length > 2) {
          return <MathFormula key={idx} latex={part.slice(1, -1)} displayMode={false} />;
        }

        const subParts = part.split(/(\*\*[^*]+\*\*|\*[^*]+\*)/g);
        return (
          <span key={idx}>
            {subParts.map((sub, sIdx) => {
              if (sub.startsWith('**') && sub.endsWith('**')) {
                return (
                  <strong key={sIdx} className="font-bold">
                    {normalizeDashes(sub.slice(2, -2))}
                  </strong>
                );
              }
              if (sub.startsWith('*') && sub.endsWith('*')) {
                return (
                  <em key={sIdx} className="italic">
                    {normalizeDashes(sub.slice(1, -1))}
                  </em>
                );
              }
              return <span key={sIdx}>{normalizeDashes(sub)}</span>;
            })}
          </span>
        );
      })}
    </>
  );
};

export const PreviewPane: React.FC<PreviewPaneProps> = ({
  parseResult,
  titleConfig,
}) => {
  const [zoomLevel, setZoomLevel] = useState<number>(80);
  const paginated = paginateBlocks(parseResult.blocks, titleConfig.enabled);
  const headingPageMap = paginated.headingPages;
  const blockPageMap = new Map<string, number>();
  let bibliographyPageNo: number | undefined;
  paginated.pages.forEach((pageBlocks, pIdx) => {
    const pNo = titleConfig.enabled ? pIdx + 2 : pIdx + 1;
    for (const blk of pageBlocks) {
      if (blk.type === 'bibliography') {
        bibliographyPageNo = pNo;
      } else if ('id' in blk && blk.id) {
        blockPageMap.set(blk.id, pNo);
      }
    }
  });

  const tocIndex = parseResult.blocks.findIndex((b) => b.type === 'toc');
  const tocEntries: { title: string; level: number; page?: number }[] = [];
  const startIdx = tocIndex >= 0 ? tocIndex + 1 : 0;
  for (let idx = startIdx; idx < parseResult.blocks.length; idx++) {
    const blk = parseResult.blocks[idx];
    if (blk.type === 'heading') {
      if (isExcludedFromToc(blk.text)) continue;
      const title = blk.isStructural
        ? formatTocTitle(blk.text, true)
        : blk.number
        ? `${blk.number} ${normalizeDashes(formatTocTitle(blk.text, false))}`
        : normalizeDashes(formatTocTitle(blk.text, false));
      tocEntries.push({
        title,
        level: Math.min(Math.max(blk.level, 1), 3),
        page: headingPageMap.get(blk.id),
      });
    } else if (blk.type === 'bibliography' && !blk.headingAlreadyRendered) {
      tocEntries.push({
        title: 'Список использованных источников',
        level: 1,
        page: bibliographyPageNo,
      });
    } else if (blk.type === 'appendix') {
      tocEntries.push({
        title: normalizeDashes(
          blk.title ? `Приложение ${blk.letter}. ${blk.title}` : `Приложение ${blk.letter}`
        ),
        level: 1,
        page: blockPageMap.get(blk.id),
      });
    }
  }

  const pages: { id: string; pageNumber: number; blocks: ParsedBlock[]; isTitlePage?: boolean }[] = [];

  if (titleConfig.enabled) {
    pages.push({
      id: 'title_page',
      pageNumber: 1,
      blocks: [],
      isTitlePage: true,
    });
  }

  const contentStartPage = titleConfig.enabled ? 2 : 1;
  const contentPages =
    paginated.pages.length > 0
      ? paginated.pages
      : titleConfig.enabled
      ? []
      : [[] as ParsedBlock[]];

  contentPages.forEach((pageBlocks, idx) => {
    const pageNumber = contentStartPage + idx;
    pages.push({
      id: `page_${pageNumber}`,
      pageNumber,
      blocks: pageBlocks,
    });
  });

  return (
    <div className="flex-1 flex flex-col h-full bg-desk overflow-hidden relative select-text">
      {/* Top Preview Toolbar */}
      <div className="no-print h-11 border-b border-line bg-surface/95 px-4 flex items-center justify-between shrink-0 z-20">
        <div className="flex items-center gap-2 text-xs text-muted">
          <span className="font-bold text-ink">Предпросмотр А4</span>
          <span>•</span>
          <span>{pages.length} стр.</span>
          <span className="hidden sm:inline">•</span>
          <span className="hidden sm:inline font-mono text-[11px]">
            Поля 30/15/20/20 мм • Номер снизу по центру
          </span>
          <span className="hidden lg:inline">•</span>
          <span className="hidden lg:inline text-[10px] text-muted/80">
            разбивка ориентировочная
          </span>
        </div>

        <div className="flex items-center gap-2">
          <div className="flex items-center bg-subtle rounded-lg p-0.5 border border-line">
            <button
              type="button"
              onClick={() => setZoomLevel((z) => Math.max(50, z - 10))}
              className="p-1 text-muted hover:text-ink rounded hover:bg-surface transition-colors"
              title="Уменьшить"
            >
              <ZoomOut className="w-3.5 h-3.5" />
            </button>
            <span className="text-xs font-mono font-semibold text-ink px-2 min-w-[44px] text-center">
              {zoomLevel}%
            </span>
            <button
              type="button"
              onClick={() => setZoomLevel((z) => Math.min(140, z + 10))}
              className="p-1 text-muted hover:text-ink rounded hover:bg-surface transition-colors"
              title="Увеличить"
            >
              <ZoomIn className="w-3.5 h-3.5" />
            </button>
          </div>

          <button
            type="button"
            onClick={() => setZoomLevel(80)}
            className="p-1.5 text-muted hover:text-ink hover:bg-subtle rounded-lg transition-colors border border-line bg-surface"
            title="Сбросить масштаб"
          >
            <Maximize2 className="w-3.5 h-3.5" />
          </button>

          <button
            type="button"
            onClick={() => window.print()}
            className="px-2.5 py-1 text-xs font-semibold bg-surface hover:bg-subtle text-ink rounded-lg transition-colors flex items-center gap-1.5 border border-line"
          >
            <Printer className="w-3.5 h-3.5 text-brand-600" />
            <span className="hidden sm:inline">Печать</span>
          </button>
        </div>
      </div>

      {/* Pages Desk Viewport */}
      <div className="flex-1 overflow-y-auto p-6 md:p-10 flex flex-col items-center gap-8 bg-desk scroll-smooth">
        {pages.map((page) => (
          <div
            key={page.id}
            id={page.id}
            style={{
              transform: `scale(${zoomLevel / 100})`,
              transformOrigin: 'top center',
              width: '210mm',
              minHeight: '297mm',
              marginBottom: `${Math.round((zoomLevel / 100 - 1) * 297 * 3.7795)}px`,
            }}
            className="bg-white text-black shadow-page relative font-gost shrink-0 transition-transform duration-100 ease-out flex flex-col justify-between"
          >
            {/* Top Margin: 20mm */}
            <div className="pt-[20mm]" />

            {/* Page Body: Left 30mm, Right 15mm */}
            <div className="flex-1 pl-[30mm] pr-[15mm] py-1 text-[14pt] leading-[1.5] text-justify text-black">
              {page.isTitlePage ? (
                titleConfig.useUploadedDocx && titleConfig.uploadedHtmlPreview ? (
                  <div
                    className="uploaded-docx-preview h-full flex flex-col justify-between"
                    dangerouslySetInnerHTML={{
                      __html: sanitizeHtml(safeText(titleConfig.uploadedHtmlPreview)),
                    }}
                  />
                ) : (
                  /* Samara University Appendix A Title Page (STO 02068410-004-2018) */
                  <div className="h-full flex flex-col justify-between text-center py-2 select-none">
                    <div className="space-y-1.5">
                      <div className="text-[11pt] uppercase leading-tight">
                        {safeText(titleConfig.ministry)}
                      </div>
                      <div className="text-[11pt] leading-tight whitespace-pre-line">
                        {safeText(titleConfig.university)}
                      </div>
                      <div className="pt-3 space-y-0.5 text-[12pt] leading-snug">
                        {titleConfig.institute && <div>{safeText(titleConfig.institute)}</div>}
                        {titleConfig.faculty && <div>{safeText(titleConfig.faculty)}</div>}
                        {titleConfig.department && <div>{safeText(titleConfig.department)}</div>}
                      </div>
                    </div>

                    <div className="my-12 space-y-3">
                      <div className="text-[14pt] uppercase tracking-wide">
                        {safeText(titleConfig.workType)}
                      </div>
                      <div className="text-[14pt] font-bold max-w-lg mx-auto leading-snug">
                        «{safeText(titleConfig.topic)}»
                      </div>
                      <div className="pt-2 space-y-0.5 text-[12pt] leading-snug">
                        {titleConfig.direction && <div>{safeText(titleConfig.direction)}</div>}
                        {titleConfig.educationLevel && <div>{safeText(titleConfig.educationLevel)}</div>}
                        {titleConfig.profile && <div>{safeText(titleConfig.profile)}</div>}
                      </div>
                    </div>

                    <div className="text-[12pt] space-y-2.5 my-6 text-left">
                      <div className="flex justify-between items-baseline gap-2">
                        <span>
                          Студент
                          {titleConfig.studentGroup
                            ? ` гр. ${safeText(titleConfig.studentGroup)}`
                            : ''}{' '}
                          ______________________
                        </span>
                        <span className="shrink-0">{safeText(titleConfig.studentName)}</span>
                      </div>
                      <div className="flex justify-between items-baseline gap-2">
                        <span>
                          Руководитель
                          {titleConfig.supervisorTitle
                            ? ` (${safeText(titleConfig.supervisorTitle)})`
                            : ''}{' '}
                          _____________
                        </span>
                        <span className="shrink-0">{safeText(titleConfig.supervisorName)}</span>
                      </div>
                      {titleConfig.consultantName && (
                        <div className="flex justify-between items-baseline gap-2">
                          <span>Консультант (при наличии) __________________</span>
                          <span className="shrink-0">{safeText(titleConfig.consultantName)}</span>
                        </div>
                      )}
                      {titleConfig.normocontrolName && (
                        <div className="flex justify-between items-baseline gap-2">
                          <span>Нормоконтролер (при наличии) _____________</span>
                          <span className="shrink-0">{safeText(titleConfig.normocontrolName)}</span>
                        </div>
                      )}
                    </div>

                    <div className="text-[12pt] pt-6">
                      {safeText(titleConfig.city)} {safeText(titleConfig.year)}
                    </div>
                  </div>
                )
              ) : (
                <div className="leading-[1.5]">
                  {page.blocks.map((block, bIdx) => {
                    switch (block.type) {
                      case 'heading': {
                        const isH1 = block.level === 1;
                        return (
                          <div
                            key={bIdx}
                            className={`font-bold text-black ${
                              block.isStructural
                                ? 'text-center uppercase text-[14pt] mb-3'
                                : isH1
                                ? 'text-left text-[14pt] indent-[1.25cm] mb-3'
                                : 'text-left text-[14pt] indent-[1.25cm] mt-3 mb-2'
                            }`}
                          >
                            {block.isStructural
                              ? formatTocTitle(block.text, true)
                              : block.number
                              ? `${block.number} ${normalizeDashes(formatTocTitle(block.text, false))}`
                              : normalizeDashes(formatTocTitle(block.text, false))}
                          </div>
                        );
                      }

                      case 'toc': {
                        return (
                          <div key={bIdx} className="mb-4">
                            <div className="text-center font-bold uppercase text-[14pt] mb-4">
                              СОДЕРЖАНИЕ
                            </div>
                            <div className="space-y-1 text-[14pt] leading-[1.3]">
                              {tocEntries.map((entry, hIdx) => {
                                const indentClass =
                                  entry.level === 1
                                    ? 'font-normal'
                                    : entry.level === 2
                                    ? 'pl-6 font-normal'
                                    : 'pl-12 font-normal text-[13pt]';

                                return (
                                  <div
                                    key={hIdx}
                                    className={`flex items-baseline justify-between ${indentClass}`}
                                  >
                                    <span className="pr-2 bg-white relative z-10">{entry.title}</span>
                                    <span className="flex-1 border-b border-dotted border-slate-500 mx-1 mb-1"></span>
                                    <span className="pl-2 text-[14pt]">
                                      {entry.page ?? hIdx + (titleConfig.enabled ? 2 : 1)}
                                    </span>
                                  </div>
                                );
                              })}
                            </div>
                          </div>
                        );
                      }

                      case 'paragraph': {
                        return (
                          <p
                            key={bIdx}
                            className="indent-[1.25cm] leading-[1.5] text-[14pt] text-justify text-black m-0"
                          >
                            <FormattedInlineText
                              text={block.text}
                              citationMap={parseResult.citationMap}
                            />
                          </p>
                        );
                      }

                      case 'bullet-list':
                      case 'numbered-list': {
                        return (
                          <div key={bIdx}>
                            {block.items.map((item, itemIdx) => {
                              const extraLeftCm = (item.indentLevel || 0) * 0.6;
                              return (
                                <p
                                  key={itemIdx}
                                  style={{ paddingLeft: `${extraLeftCm}cm` }}
                                  className="indent-[1.25cm] text-justify text-[14pt] leading-[1.5] m-0"
                                >
                                  <span>{normalizeDashes(item.prefix || '–')} </span>
                                  <FormattedInlineText
                                    text={item.text}
                                    citationMap={parseResult.citationMap}
                                  />
                                </p>
                              );
                            })}
                          </div>
                        );
                      }

                      case 'table': {
                        return (
                          <div key={bIdx} className="my-5">
                            {/* STO 6.2.4: left-aligned without paragraph indent */}
                            <div className="text-left text-[14pt] mb-1.5 font-normal text-black">
                              {normalizeDashes(formatTableCaption(block))}
                            </div>
                            <div className="overflow-x-auto">
                              <table
                                style={{ fontSize: `${block.fontSizePt || 12}pt` }}
                                className="w-full border-collapse border border-black text-left font-gost leading-tight"
                              >
                                {block.headers.length > 0 && (
                                  <thead>
                                    <tr>
                                      {block.headers.map((h, cIdx) => {
                                        const conf = block.columnsConfig?.[cIdx];
                                        return (
                                          <th
                                            key={cIdx}
                                            style={{
                                              width: conf?.widthPercent ? `${conf.widthPercent}%` : undefined,
                                            }}
                                            className="border border-black px-2.5 py-1.5 font-bold text-center"
                                          >
                                            {normalizeDashes(h || '-')}
                                          </th>
                                        );
                                      })}
                                    </tr>
                                  </thead>
                                )}
                                <tbody>
                                  {block.rows.map((row, rIdx) => (
                                    <tr key={rIdx}>
                                      {row.map((cell, cIdx) => {
                                        const conf = block.columnsConfig?.[cIdx];
                                        return (
                                          <td
                                            key={cIdx}
                                            style={{ textAlign: conf?.align || 'left' }}
                                            className="border border-black px-2.5 py-1"
                                          >
                                            {normalizeDashes(cell || '-')}
                                          </td>
                                        );
                                      })}
                                    </tr>
                                  ))}
                                </tbody>
                              </table>
                            </div>
                          </div>
                        );
                      }

                      case 'figure': {
                        return (
                          <div key={bIdx} className="my-5 flex flex-col items-center select-none">
                            <div className="max-w-[92%] max-h-[340px] overflow-hidden flex items-center justify-center p-1">
                              <AuthenticatedImage src={block.src} alt={block.title} />
                            </div>
                            <div className="mt-2 text-center text-[14pt] font-normal text-black">
                              {normalizeDashes(`Рисунок ${block.figureNumber} – ${block.title}`)}
                            </div>
                          </div>
                        );
                      }

                      case 'formula': {
                        return (
                          <div key={bIdx} className="my-4 flex items-center justify-between px-4">
                            <div className="w-10" />
                            <div className="flex-1 text-center">
                              <MathFormula latex={block.latex} displayMode={true} />
                            </div>
                            {block.isNumbered && block.formulaNumber ? (
                              <div className="w-10 text-right text-[14pt] font-normal select-none">
                                ({block.formulaNumber})
                              </div>
                            ) : (
                              <div className="w-10" />
                            )}
                          </div>
                        );
                      }

                      case 'appendix': {
                        return (
                          <div key={bIdx} className="mb-3">
                            <div className="text-center font-bold uppercase text-[14pt] mb-1">
                              ПРИЛОЖЕНИЕ {block.letter}
                            </div>
                            <div className="text-center italic text-[14pt] mb-1">
                              ({block.appendixType})
                            </div>
                            {block.title && (
                              <div className="text-center font-bold text-[14pt] mb-3">
                                {normalizeDashes(block.title)}
                              </div>
                            )}
                            <div className="indent-[1.25cm] text-justify text-[14pt] leading-[1.5] whitespace-pre-line">
                              <FormattedInlineText
                                text={block.content}
                                citationMap={parseResult.citationMap}
                              />
                            </div>
                          </div>
                        );
                      }

                      case 'bibliography': {
                        return (
                          <div key={bIdx}>
                            {!block.headingAlreadyRendered && (
                              <div className="text-center font-bold uppercase text-[14pt] mb-3">
                                СПИСОК ИСПОЛЬЗОВАННЫХ ИСТОЧНИКОВ
                              </div>
                            )}
                            <div className="text-[14pt] leading-[1.5]">
                              {block.sources.map((src, srcIdx) => (
                                <div key={src.id} className="indent-[1.25cm] text-justify m-0">
                                  {/* STO 5.9.1: Arabic number WITHOUT dot */}
                                  {normalizeDashes(`${srcIdx + 1} ${formatStoBibRecord(src)}`)}
                                </div>
                              ))}
                            </div>
                          </div>
                        );
                      }

                      default:
                        return null;
                    }
                  })}
                </div>
              )}
            </div>

            {/* Bottom Margin 20mm with centered Arabic page number (STO 4.2.1, unnumbered on Title Page) */}
            <div className="pb-[12mm] pt-[4mm] flex justify-center text-[12pt] text-black select-none">
              {!page.isTitlePage ? <span>{page.pageNumber}</span> : <span>&nbsp;</span>}
            </div>
          </div>
        ))}
      </div>
    </div>
  );
};
