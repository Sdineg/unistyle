import React, { useState, useEffect } from 'react';
import katex from 'katex';
import { ParseResult } from '../core/parser';
import { TitlePageConfig, DocumentSettings, ParsedBlock } from '../types/document';
import { formatGostBibRecord } from '../core/bibEngine';
import { ZoomIn, ZoomOut, Maximize2, Printer, Check, Copy } from 'lucide-react';

interface PreviewPaneProps {
  parseResult: ParseResult;
  titleConfig: TitlePageConfig;
  settings: DocumentSettings;
}

// LaTeX renderer component
const MathFormula: React.FC<{ latex: string; displayMode: boolean }> = ({ latex, displayMode }) => {
  const containerRef = React.useRef<HTMLSpanElement>(null);

  useEffect(() => {
    if (!containerRef.current) return;
    try {
      katex.render(latex, containerRef.current, {
        displayMode,
        throwOnError: false,
      });
    } catch (e) {
      if (containerRef.current) {
        containerRef.current.textContent = latex;
      }
    }
  }, [latex, displayMode]);

  return <span ref={containerRef} className={displayMode ? 'my-2 inline-block' : 'inline'} />;
};

// Paragraph text renderer with inline LaTeX ($...$) and bold/italic/citations
const FormattedInlineText: React.FC<{ text: string; citationMap: Map<string, number> }> = ({
  text,
  citationMap,
}) => {
  // Replace [@key] with [num]
  let replaced = text;
  for (const [key, num] of citationMap.entries()) {
    replaced = replaced.replace(new RegExp(`\\[@${key}\\]`, 'g'), `[${num}]`);
  }

  // Split by inline math $...$
  const parts = replaced.split(/(\$[^$]+\$)/g);

  return (
    <>
      {parts.map((part, idx) => {
        if (part.startsWith('$') && part.endsWith('$') && part.length > 2) {
          return <MathFormula key={idx} latex={part.slice(1, -1)} displayMode={false} />;
        }

        // Parse bold and italics
        const subParts = part.split(/(\*\*[^*]+\*\*|\*[^*]+\*)/g);
        return (
          <span key={idx}>
            {subParts.map((sub, sIdx) => {
              if (sub.startsWith('**') && sub.endsWith('**')) {
                return <strong key={sIdx} className="font-bold">{sub.slice(2, -2)}</strong>;
              }
              if (sub.startsWith('*') && sub.endsWith('*')) {
                return <em key={sIdx} className="italic">{sub.slice(1, -1)}</em>;
              }
              return <span key={sIdx}>{sub}</span>;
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
  settings,
}) => {
  const [zoomLevel, setZoomLevel] = useState<number>(85); // 85% default fits nicely on desktop
  const [currentPage, setCurrentPage] = useState<number>(1);

  // Group blocks into realistic pages
  // Each Level 1 heading, Structural heading, Appendix, or Title page starts a new page
  const pages: { id: string; pageNumber: number; blocks: ParsedBlock[]; isTitlePage?: boolean }[] = [];

  let pageCounter = 1;

  // 1. Title Page (Page 1)
  if (titleConfig.enabled) {
    pages.push({
      id: 'title_page',
      pageNumber: pageCounter,
      blocks: [],
      isTitlePage: true,
    });
    pageCounter++;
  }

  // 2. Main content pages
  let currentBlocks: ParsedBlock[] = [];

  parseResult.blocks.forEach((block) => {
    const isNewPageTrigger =
      block.type === 'toc' ||
      block.type === 'appendix' ||
      block.type === 'bibliography' ||
      (block.type === 'heading' && (block.level === 1 || block.isStructural));

    if (isNewPageTrigger && currentBlocks.length > 0) {
      pages.push({
        id: `page_${pageCounter}`,
        pageNumber: pageCounter,
        blocks: [...currentBlocks],
      });
      pageCounter++;
      currentBlocks = [];
    }

    currentBlocks.push(block);
  });

  if (currentBlocks.length > 0 || pages.length === 0) {
    pages.push({
      id: `page_${pageCounter}`,
      pageNumber: pageCounter,
      blocks: [...currentBlocks],
    });
  }

  const handlePrint = () => {
    window.print();
  };

  return (
    <div className="flex-1 flex flex-col h-full bg-slate-950 overflow-hidden relative select-text">
      {/* Top Preview Toolbar */}
      <div className="h-12 border-b border-slate-800 bg-slate-900/90 px-4 flex items-center justify-between shrink-0 z-20">
        <div className="flex items-center gap-2 text-xs text-slate-300">
          <span className="font-semibold text-white">Макет документа (A4)</span>
          <span className="text-slate-500">•</span>
          <span className="text-slate-400">
            {pages.length} {pages.length === 1 ? 'страница' : pages.length < 5 ? 'страницы' : 'страниц'}
          </span>
          <span className="text-slate-500">•</span>
          <span className="text-slate-400 font-mono text-[11px]">
            Поля: 30 / 15 / 20 / 20 мм
          </span>
        </div>

        {/* Zoom & Print Controls */}
        <div className="flex items-center gap-2">
          <div className="flex items-center bg-slate-800 rounded-lg p-0.5 border border-slate-700/80">
            <button
              type="button"
              onClick={() => setZoomLevel((z) => Math.max(50, z - 10))}
              className="p-1 text-slate-300 hover:text-white rounded hover:bg-slate-700 transition-colors"
              title="Уменьшить"
            >
              <ZoomOut className="w-3.5 h-3.5" />
            </button>
            <span className="text-xs font-mono font-medium text-slate-200 px-2 min-w-[44px] text-center">
              {zoomLevel}%
            </span>
            <button
              type="button"
              onClick={() => setZoomLevel((z) => Math.min(150, z + 10))}
              className="p-1 text-slate-300 hover:text-white rounded hover:bg-slate-700 transition-colors"
              title="Увеличить"
            >
              <ZoomIn className="w-3.5 h-3.5" />
            </button>
          </div>

          <button
            type="button"
            onClick={() => setZoomLevel(85)}
            className="p-1.5 text-slate-300 hover:text-white hover:bg-slate-800 rounded-lg transition-colors border border-slate-700/80"
            title="Сбросить масштаб"
          >
            <Maximize2 className="w-3.5 h-3.5" />
          </button>

          <button
            type="button"
            onClick={handlePrint}
            className="px-2.5 py-1 text-xs font-medium bg-slate-800 hover:bg-slate-700 text-slate-200 rounded-lg transition-colors flex items-center gap-1.5 border border-slate-700/80"
            title="Печать или экспорт в PDF"
          >
            <Printer className="w-3.5 h-3.5 text-brand-400" />
            <span className="hidden sm:inline">Печать / PDF</span>
          </button>
        </div>
      </div>

      {/* Pages Viewport */}
      <div className="flex-1 overflow-y-auto p-6 md:p-10 flex flex-col items-center gap-8 bg-slate-950/90 scroll-smooth">
        {pages.map((page) => (
          <div
            key={page.id}
            id={page.id}
            style={{
              transform: `scale(${zoomLevel / 100})`,
              transformOrigin: 'top center',
              width: '210mm',
              minHeight: '297mm',
              marginBottom: `${((zoomLevel / 100 - 1) * 297 * 3.78) / 2}px`,
            }}
            className="bg-white text-black shadow-page relative font-gost shrink-0 transition-transform duration-100 ease-out flex flex-col justify-between"
          >
            {/* Header with Page Number according to GOST (unnumbered on title page) */}
            <div className="pt-[20mm] px-[15mm] flex justify-end text-[12pt] text-slate-800 font-normal select-none">
              {!page.isTitlePage && (
                <span>{page.pageNumber}</span>
              )}
            </div>

            {/* Page Body with ГОСТ Margins: Left 30mm, Right 15mm, Top 20mm, Bottom 20mm */}
            <div className="flex-1 pl-[30mm] pr-[15mm] py-2 text-[14pt] leading-[1.5] text-justify text-slate-900">
              {page.isTitlePage ? (
                /* Title Page Layout */
                titleConfig.useUploadedDocx && titleConfig.uploadedHtmlPreview ? (
                  <div
                    className="uploaded-docx-preview h-full flex flex-col justify-between"
                    dangerouslySetInnerHTML={{ __html: titleConfig.uploadedHtmlPreview }}
                  />
                ) : (
                  <div className="h-full flex flex-col justify-between text-center py-4 select-none">
                    {/* Top: Ministry & University */}
                    <div className="space-y-3">
                      <div className="text-[11pt] font-bold uppercase leading-tight">
                        {titleConfig.ministry}
                      </div>
                      <div className="text-[11pt] font-bold uppercase leading-tight whitespace-pre-line">
                        {titleConfig.university}
                      </div>
                      <div className="text-[12pt] pt-2">
                        {titleConfig.faculty}
                      </div>
                      <div className="text-[12pt]">
                        {titleConfig.department}
                      </div>
                    </div>

                    {/* Middle: Work Type, Discipline & Topic */}
                    <div className="my-16 space-y-4">
                      <div className="text-[20pt] font-bold uppercase tracking-wide">
                        {titleConfig.workType}
                      </div>
                      {titleConfig.discipline && (
                        <div className="text-[13pt] italic">
                          {titleConfig.discipline}
                        </div>
                      )}
                      <div className="text-[14pt] font-bold pt-4 max-w-md mx-auto leading-snug">
                        на тему: «{titleConfig.topic}»
                      </div>
                    </div>

                    {/* Signatures block (right-aligned) */}
                    <div className="flex justify-end pr-4 text-left text-[12pt] space-y-4 my-8">
                      <div className="space-y-3">
                        <div>
                          <div className="font-bold">Выполнил:</div>
                          <div>студент гр. {titleConfig.studentGroup}</div>
                          <div>{titleConfig.studentName}</div>
                        </div>
                        <div>
                          <div className="font-bold">Научный руководитель:</div>
                          <div>{titleConfig.supervisorTitle}</div>
                          <div>{titleConfig.supervisorName}</div>
                        </div>
                      </div>
                    </div>

                    {/* Bottom: City and Year */}
                    <div className="text-[13pt] font-normal pt-8">
                      {titleConfig.city} – {titleConfig.year}
                    </div>
                  </div>
                )
              ) : (
                /* Regular Page Content */
                <div className="space-y-3">
                  {page.blocks.map((block, bIdx) => {
                    switch (block.type) {
                      case 'heading': {
                        const isH1 = block.level === 1 || block.isStructural;
                        const isH2 = block.level === 2;
                        const isH3 = block.level === 3;

                        return (
                          <div
                            key={bIdx}
                            className={`font-bold text-slate-900 ${
                              block.isStructural
                                ? 'text-center uppercase text-[14pt] mt-6 mb-4'
                                : isH1
                                ? 'text-left text-[14pt] indent-[1.25cm] mt-6 mb-3'
                                : isH2
                                ? 'text-left text-[14pt] indent-[1.25cm] mt-5 mb-2.5'
                                : 'text-left text-[14pt] indent-[1.25cm] mt-4 mb-2'
                            }`}
                          >
                            {block.isStructural
                              ? block.text.toUpperCase()
                              : block.number
                              ? `${block.number} ${block.text}`
                              : block.text}
                          </div>
                        );
                      }

                      case 'toc': {
                        return (
                          <div key={bIdx} className="mb-6">
                            <div className="text-center font-bold uppercase text-[14pt] mb-6">
                              СОДЕРЖАНИЕ
                            </div>
                            <div className="space-y-1.5 text-[14pt]">
                              {parseResult.headings.map((h, hIdx) => {
                                const title = h.isStructural
                                  ? h.text.toUpperCase()
                                  : h.number
                                  ? `${h.number} ${h.text}`
                                  : h.text;

                                const indentClass =
                                  h.level === 1
                                    ? 'font-bold'
                                    : h.level === 2
                                    ? 'pl-6 font-normal'
                                    : 'pl-12 font-normal text-[13pt]';

                                return (
                                  <div
                                    key={hIdx}
                                    className={`flex items-baseline justify-between ${indentClass}`}
                                  >
                                    <span className="pr-2 bg-white relative z-10">{title}</span>
                                    <span className="flex-1 border-b border-dotted border-slate-500 mx-1 mb-1"></span>
                                    <span className="pl-2 font-mono text-[12pt] text-slate-800">
                                      {hIdx + (titleConfig.enabled ? 2 : 1)}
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
                            className="indent-[1.25cm] leading-[1.5] text-[14pt] text-justify text-slate-900"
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
                          <div key={bIdx} className="space-y-1 my-2">
                            {block.items.map((item, itemIdx) => (
                              <div
                                key={itemIdx}
                                className="pl-[1.25cm] flex items-start text-justify text-[14pt] leading-[1.5]"
                              >
                                <span className="mr-2 shrink-0 select-none">
                                  {item.prefix || '—'}
                                </span>
                                <div>
                                  <FormattedInlineText
                                    text={item.text}
                                    citationMap={parseResult.citationMap}
                                  />
                                </div>
                              </div>
                            ))}
                          </div>
                        );
                      }

                      case 'table': {
                        return (
                          <div key={bIdx} className="my-6">
                            {/* Table Title above table */}
                            <div className="text-left text-[14pt] indent-[1.25cm] mb-1.5 font-normal text-slate-900">
                              Таблица {block.tableNumber} – {block.title}
                            </div>
                            <div className="overflow-x-auto">
                              <table
                                style={{ fontSize: `${block.fontSizePt || 12}pt` }}
                                className="w-full border-collapse border border-slate-900 text-left font-gost leading-tight"
                              >
                                {block.headers.length > 0 && (
                                  <thead>
                                    <tr className="bg-slate-50">
                                      {block.headers.map((h, cIdx) => {
                                        const conf = block.columnsConfig?.[cIdx];
                                        return (
                                          <th
                                            key={cIdx}
                                            style={{
                                              width: conf?.widthPercent
                                                ? `${conf.widthPercent}%`
                                                : undefined,
                                              textAlign: conf?.align || 'left',
                                            }}
                                            className="border border-slate-900 px-3 py-2 font-bold"
                                          >
                                            {h}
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
                                            style={{
                                              textAlign: conf?.align || 'left',
                                            }}
                                            className="border border-slate-900 px-3 py-1.5"
                                          >
                                            {cell || '—'}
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
                          <div key={bIdx} className="my-6 flex flex-col items-center select-none">
                            <div className="max-w-[90%] max-h-[350px] overflow-hidden flex items-center justify-center p-1">
                              <img
                                src={block.src}
                                alt={block.title}
                                className="max-h-[300px] object-contain rounded"
                              />
                            </div>
                            {/* Figure caption below image */}
                            <div className="mt-2 text-center text-[14pt] font-normal text-slate-900">
                              Рисунок {block.figureNumber} – {block.title}
                            </div>
                          </div>
                        );
                      }

                      case 'formula': {
                        return (
                          <div key={bIdx} className="my-4 flex items-center justify-between px-8">
                            <div className="flex-1 text-center">
                              <MathFormula latex={block.latex} displayMode={true} />
                            </div>
                            {block.isNumbered && block.formulaNumber && (
                              <div className="text-[14pt] font-normal pl-4 select-none">
                                ({block.formulaNumber})
                              </div>
                            )}
                          </div>
                        );
                      }

                      case 'appendix': {
                        return (
                          <div key={bIdx} className="my-6 space-y-3">
                            <div className="text-center font-bold uppercase text-[14pt]">
                              ПРИЛОЖЕНИЕ {block.letter}
                            </div>
                            <div className="text-center italic text-[14pt]">
                              ({block.appendixType})
                            </div>
                            {block.title && (
                              <div className="text-center font-bold text-[14pt]">
                                {block.title}
                              </div>
                            )}
                            <div className="indent-[1.25cm] text-justify text-[14pt] leading-[1.5] mt-4 whitespace-pre-line">
                              {block.content}
                            </div>
                          </div>
                        );
                      }

                      case 'bibliography': {
                        return (
                          <div key={bIdx} className="my-6 space-y-3">
                            <div className="text-center font-bold uppercase text-[14pt] mb-4">
                              СПИСОК ИСПОЛЬЗОВАННЫХ ИСТОЧНИКОВ
                            </div>
                            <div className="space-y-2 text-[14pt] leading-[1.5]">
                              {block.sources.map((src, srcIdx) => (
                                <div key={src.id} className="indent-[1.25cm] text-justify">
                                  {srcIdx + 1}. {formatGostBibRecord(src)}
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

            {/* Bottom Margin Spacer: 20mm */}
            <div className="pb-[20mm]" />
          </div>
        ))}
      </div>
    </div>
  );
};
