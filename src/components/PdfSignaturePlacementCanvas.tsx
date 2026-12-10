import {
  KeyboardEvent,
  MouseEvent,
  PointerEvent,
  useEffect,
  useRef,
  useState,
} from 'react';
import {
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Crosshair,
  Grid3X3,
  Move,
  Save,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import * as pdfjsLib from 'pdfjs-dist';
import pdfWorkerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
import type { SignaturePlacement } from '../types/apex';
import {
  applyKeyboardNudge,
  applyResizeHandleDelta,
  arePlacementsEqual,
  computeExactPdfCoordinates,
  DEFAULT_A4_PAGE_DIMS_PT,
  PdfPageDimensionsPt,
} from '../utils/a3PlacementCoords';
import {
  clampSignaturePlacement,
  SIGNATURE_QUICK_POSITIONS,
  SIGNATURE_STAMP_SIZES,
} from '../utils/pdfSignatureStamp';

pdfjsLib.GlobalWorkerOptions.workerSrc = pdfWorkerUrl;

const ZOOM_STEPS = [85, 100, 125, 150] as const;

interface PdfSignaturePlacementCanvasProps {
  pdfBytes: Uint8Array | null;
  placement: SignaturePlacement;
  onChange: (next: SignaturePlacement) => void;
  signerPreviewName: string;
  signerPreviewDoc?: string;
  methodLabel: 'Certificado A1' | 'Token / Cartão A3';
  onPageCountDetected?: (totalPages: number) => void;
  onPageDimensionsDetected?: (dims: PdfPageDimensionsPt) => void;
  /** Currently saved/confirmed placement for this document (null if not yet saved) */
  savedPlacement?: SignaturePlacement | null;
  /** Called when the user explicitly saves the exact PDF coordinates before signing */
  onConfirmSavePlacement?: (confirmed: SignaturePlacement, pageDims: PdfPageDimensionsPt) => void;
  /** Hides advanced numeric X/Y inputs and manual save bar for frictionless 1-click positioning */
  simplified?: boolean;
}

export function PdfSignaturePlacementCanvas({
  pdfBytes,
  placement,
  onChange,
  signerPreviewName,
  signerPreviewDoc,
  methodLabel,
  onPageCountDetected,
  onPageDimensionsDetected,
  savedPlacement = null,
  onConfirmSavePlacement,
  simplified = false,
}: PdfSignaturePlacementCanvasProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const stageRef = useRef<HTMLDivElement>(null);

  const [totalPages, setTotalPages] = useState(1);
  const [pageDims, setPageDims] = useState<PdfPageDimensionsPt>(DEFAULT_A4_PAGE_DIMS_PT);
  const [rendering, setRendering] = useState(false);
  const [renderError, setRenderError] = useState('');

  const [zoomPercent, setZoomPercent] = useState<number>(100);
  const [showGrid, setShowGrid] = useState(!simplified);
  const [hoverPoint, setHoverPoint] = useState<{ x: number; y: number } | null>(null);

  const [dragging, setDragging] = useState(false);
  const [resizing, setResizing] = useState(false);
  const dragOffsetRef = useRef<{ dx: number; dy: number }>({ dx: 0, dy: 0 });
  const resizeStartRef = useRef<{
    pointerX: number;
    pointerY: number;
    basePlacement: SignaturePlacement;
  } | null>(null);

  // Render active PDF page via pdfjs-dist at high-DPI with true page aspect ratio
  useEffect(() => {
    let cancelled = false;
    let loadingTask: pdfjsLib.PDFDocumentLoadingTask | null = null;

    const renderPage = async () => {
      if (!pdfBytes || pdfBytes.length < 32) return;
      setRendering(true);
      setRenderError('');
      try {
        const copy = new Uint8Array(pdfBytes.length);
        copy.set(pdfBytes);
        loadingTask = pdfjsLib.getDocument({ data: copy });
        const pdf = await loadingTask.promise;
        if (cancelled) {
          await loadingTask.destroy();
          return;
        }
        const pagesCount = Math.max(1, pdf.numPages);
        setTotalPages(pagesCount);
        onPageCountDetected?.(pagesCount);

        const safePage = Math.min(pagesCount, Math.max(1, placement.page || pagesCount));
        if (safePage !== placement.page) {
          onChange(clampSignaturePlacement({ ...placement, page: safePage }, pagesCount));
        }

        const page = await pdf.getPage(safePage);
        if (cancelled) {
          await loadingTask.destroy();
          return;
        }

        const baseViewport = page.getViewport({ scale: 1 });
        const detectedDims: PdfPageDimensionsPt = {
          widthPt: Number(baseViewport.width.toFixed(2)),
          heightPt: Number(baseViewport.height.toFixed(2)),
        };
        setPageDims(detectedDims);
        onPageDimensionsDetected?.(detectedDims);

        const dpr = typeof window !== 'undefined' ? Math.min(2, window.devicePixelRatio || 1) : 1;
        const targetCssWidth = 560;
        const scale = (targetCssWidth * dpr) / Math.max(1, baseViewport.width);
        const viewport = page.getViewport({ scale });

        const canvas = canvasRef.current;
        if (canvas) {
          const ctx = canvas.getContext('2d');
          canvas.width = Math.round(viewport.width);
          canvas.height = Math.round(viewport.height);
          if (ctx) {
            await page.render({ canvasContext: ctx, viewport, canvas }).promise;
          }
        }
        await loadingTask.destroy();
      } catch {
        if (!cancelled) {
          setRenderError(
            'Pré-visualização visual indisponível; use as posições rápidas acima para posicionar a assinatura.',
          );
        }
      } finally {
        if (!cancelled) setRendering(false);
      }
    };

    void renderPage();
    return () => {
      cancelled = true;
      if (loadingTask) {
        void loadingTask.destroy().catch(() => {});
      }
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pdfBytes, placement.page]);

  const exactCoords = computeExactPdfCoordinates(placement, pageDims, totalPages);
  const isSaved = Boolean(onConfirmSavePlacement && arePlacementsEqual(placement, savedPlacement));

  const moveStampToClientCoords = (
    clientX: number,
    clientY: number,
    centerOnCursor: boolean,
  ) => {
    const stage = stageRef.current;
    if (!stage) return;
    const rect = stage.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return;

    const rawX = ((clientX - rect.left) / rect.width) * 100;
    const rawY = ((clientY - rect.top) / rect.height) * 100;

    const nextX = centerOnCursor
      ? rawX - placement.widthPercent / 2
      : rawX - dragOffsetRef.current.dx;
    const nextY = centerOnCursor
      ? rawY - placement.heightPercent / 2
      : rawY - dragOffsetRef.current.dy;

    onChange(
      clampSignaturePlacement(
        {
          ...placement,
          xPercent: nextX,
          yPercent: nextY,
        },
        totalPages,
      ),
    );
  };

  const handleStageClick = (e: MouseEvent<HTMLDivElement>) => {
    if (dragging || resizing) return;
    moveStampToClientCoords(e.clientX, e.clientY, true);
  };

  const handleStageMouseMove = (e: MouseEvent<HTMLDivElement>) => {
    const stage = stageRef.current;
    if (!stage) return;
    const rect = stage.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return;
    const x = Math.min(100, Math.max(0, ((e.clientX - rect.left) / rect.width) * 100));
    const y = Math.min(100, Math.max(0, ((e.clientY - rect.top) / rect.height) * 100));
    setHoverPoint({ x, y });
  };

  const handleStampPointerDown = (e: PointerEvent<HTMLDivElement>) => {
    e.stopPropagation();
    const stage = stageRef.current;
    if (!stage) return;
    const rect = stage.getBoundingClientRect();
    const pointerX = ((e.clientX - rect.left) / rect.width) * 100;
    const pointerY = ((e.clientY - rect.top) / rect.height) * 100;
    dragOffsetRef.current = {
      dx: pointerX - placement.xPercent,
      dy: pointerY - placement.yPercent,
    };
    setDragging(true);
    e.currentTarget.setPointerCapture(e.pointerId);
  };

  const handleStampPointerMove = (e: PointerEvent<HTMLDivElement>) => {
    if (!dragging) return;
    e.stopPropagation();
    moveStampToClientCoords(e.clientX, e.clientY, false);
  };

  const handleStampPointerUp = (e: PointerEvent<HTMLDivElement>) => {
    if (!dragging) return;
    e.stopPropagation();
    setDragging(false);
    try {
      e.currentTarget.releasePointerCapture(e.pointerId);
    } catch {
      // ignore if already released
    }
  };

  const handleResizePointerDown = (e: PointerEvent<HTMLDivElement>) => {
    e.stopPropagation();
    const stage = stageRef.current;
    if (!stage) return;
    const rect = stage.getBoundingClientRect();
    resizeStartRef.current = {
      pointerX: ((e.clientX - rect.left) / rect.width) * 100,
      pointerY: ((e.clientY - rect.top) / rect.height) * 100,
      basePlacement: { ...placement },
    };
    setResizing(true);
    e.currentTarget.setPointerCapture(e.pointerId);
  };

  const handleResizePointerMove = (e: PointerEvent<HTMLDivElement>) => {
    if (!resizing || !resizeStartRef.current) return;
    e.stopPropagation();
    const stage = stageRef.current;
    if (!stage) return;
    const rect = stage.getBoundingClientRect();
    const curX = ((e.clientX - rect.left) / rect.width) * 100;
    const curY = ((e.clientY - rect.top) / rect.height) * 100;
    const dx = curX - resizeStartRef.current.pointerX;
    const dy = curY - resizeStartRef.current.pointerY;
    onChange(
      applyResizeHandleDelta(resizeStartRef.current.basePlacement, dx, dy, totalPages),
    );
  };

  const handleResizePointerUp = (e: PointerEvent<HTMLDivElement>) => {
    if (!resizing) return;
    e.stopPropagation();
    setResizing(false);
    resizeStartRef.current = null;
    try {
      e.currentTarget.releasePointerCapture(e.pointerId);
    } catch {
      // ignore if already released
    }
  };

  const handleStampKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    const step = e.shiftKey ? 0.5 : 2;
    const nudged = applyKeyboardNudge(placement, e.key, step, totalPages);
    if (nudged) {
      e.preventDefault();
      onChange(nudged);
    }
  };

  const cycleZoom = (dir: -1 | 1) => {
    const idx = ZOOM_STEPS.indexOf(zoomPercent as (typeof ZOOM_STEPS)[number]);
    const currentIdx = idx === -1 ? 1 : idx;
    const nextIdx = Math.min(ZOOM_STEPS.length - 1, Math.max(0, currentIdx + dir));
    setZoomPercent(ZOOM_STEPS[nextIdx]);
  };

  const isA1 = methodLabel === 'Certificado A1';
  const stageWidthPx = Math.round(((simplified ? 430 : 390) * zoomPercent) / 100);
  const aspectRatioCss = `${Math.round(pageDims.widthPt)} / ${Math.round(pageDims.heightPt)}`;

  const guideX = dragging
    ? placement.xPercent + placement.widthPercent / 2
    : hoverPoint?.x ?? null;
  const guideY = dragging
    ? placement.yPercent + placement.heightPercent / 2
    : hoverPoint?.y ?? null;

  return (
    <div className="space-y-2.5">
      {/* Top Toolbar: Page Navigation + Zoom + Stamp Size */}
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-[#F8FAFD] dark:bg-[#0D192D] px-3 py-2 text-xs">
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            aria-label="Página anterior"
            disabled={placement.page <= 1}
            onClick={() =>
              onChange(
                clampSignaturePlacement({ ...placement, page: placement.page - 1 }, totalPages),
              )
            }
            className="rounded-lg border border-[#E0E4EC] dark:border-[#22314D] bg-white dark:bg-[#111F36] p-1 disabled:opacity-40 cursor-pointer"
          >
            <ChevronLeft className="h-3.5 w-3.5" />
          </button>
          <span className="font-mono-num font-bold px-1 text-[#0B1F40] dark:text-[#F1F3F8]">
            Página {placement.page} de {totalPages}
          </span>
          <button
            type="button"
            aria-label="Próxima página"
            disabled={placement.page >= totalPages}
            onClick={() =>
              onChange(
                clampSignaturePlacement({ ...placement, page: placement.page + 1 }, totalPages),
              )
            }
            className="rounded-lg border border-[#E0E4EC] dark:border-[#22314D] bg-white dark:bg-[#111F36] p-1 disabled:opacity-40 cursor-pointer"
          >
            <ChevronRight className="h-3.5 w-3.5" />
          </button>
          {totalPages > 1 && placement.page !== totalPages && (
            <button
              type="button"
              onClick={() =>
                onChange(clampSignaturePlacement({ ...placement, page: totalPages }, totalPages))
              }
              className="text-[11px] font-bold text-[#8C6A12] dark:text-[#ECC662] hover:underline cursor-pointer ml-1"
            >
              Última pág.
            </button>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          {/* Zoom Controls */}
          <div className="inline-flex items-center rounded-lg border border-[#E0E4EC] dark:border-[#22314D] bg-white dark:bg-[#111F36] overflow-hidden">
            <button
              type="button"
              aria-label="Reduzir zoom do PDF"
              disabled={zoomPercent <= ZOOM_STEPS[0]}
              onClick={() => cycleZoom(-1)}
              className="p-1 hover:bg-[#F1F4FA] dark:hover:bg-[#1A2D4D] disabled:opacity-35 cursor-pointer"
            >
              <ZoomOut className="h-3.5 w-3.5" />
            </button>
            <span className="px-1.5 font-mono-num text-[11px] font-bold text-[#0B1F40] dark:text-[#F1F3F8]">
              {zoomPercent}%
            </span>
            <button
              type="button"
              aria-label="Aumentar zoom do PDF"
              disabled={zoomPercent >= ZOOM_STEPS[ZOOM_STEPS.length - 1]}
              onClick={() => cycleZoom(1)}
              className="p-1 hover:bg-[#F1F4FA] dark:hover:bg-[#1A2D4D] disabled:opacity-35 cursor-pointer"
            >
              <ZoomIn className="h-3.5 w-3.5" />
            </button>
          </div>

          {!simplified && (
            <button
              type="button"
              aria-pressed={showGrid}
              onClick={() => setShowGrid((v) => !v)}
              className={`inline-flex items-center gap-1 rounded-lg px-2 py-1 text-[11px] font-bold cursor-pointer border ${
                showGrid
                  ? 'border-[#0B1F40] bg-[#0B1F40] text-white'
                  : 'border-[#E0E4EC] dark:border-[#22314D] bg-white dark:bg-[#111F36] text-[#4B5A73] dark:text-[#B3BFD3]'
              }`}
            >
              <Grid3X3 className="h-3 w-3" />
              Grade
            </button>
          )}

          <div className="flex items-center gap-1">
            {SIGNATURE_STAMP_SIZES.map((sz) => {
              const active = Math.abs(placement.widthPercent - sz.widthPercent) < 2;
              return (
                <button
                  key={sz.id}
                  type="button"
                  onClick={() =>
                    onChange(
                      clampSignaturePlacement(
                        {
                          ...placement,
                          widthPercent: sz.widthPercent,
                          heightPercent: sz.heightPercent,
                        },
                        totalPages,
                      ),
                    )
                  }
                  className={`rounded-lg px-2 py-0.5 text-[11px] font-bold cursor-pointer ${
                    active
                      ? 'bg-[#0B1F40] dark:bg-[#D4A437] text-white dark:text-[#1A1305]'
                      : 'border border-[#E0E4EC] dark:border-[#22314D] bg-white dark:bg-[#111F36] text-[#4B5A73] dark:text-[#B3BFD3]'
                  }`}
                >
                  {sz.label}
                </button>
              );
            })}
          </div>
        </div>
      </div>

      {/* Quick Position Presets */}
      <div className="flex flex-wrap items-center gap-1.5">
        <span className="inline-flex items-center gap-1 text-[11px] font-bold text-[#4B5A73] dark:text-[#B3BFD3]">
          <Crosshair className="h-3.5 w-3.5 text-[#8C6A12] dark:text-[#ECC662]" /> Posição rápida:
        </span>
        {SIGNATURE_QUICK_POSITIONS.map((pos) => (
          <button
            key={pos.id}
            type="button"
            onClick={() =>
              onChange(
                clampSignaturePlacement(
                  { ...placement, xPercent: pos.xPercent, yPercent: pos.yPercent },
                  totalPages,
                ),
              )
            }
            className="rounded-lg border border-[#E0E4EC] dark:border-[#22314D] bg-white dark:bg-[#111F36] hover:border-[#D4A437] px-2 py-0.5 text-[11px] font-semibold text-[#0B1F40] dark:text-[#DCE6F5] cursor-pointer transition"
          >
            {pos.label}
          </button>
        ))}
      </div>

      {/* Interactive PDF Page Overlay Stage */}
      <div className="rounded-xl border border-[#D4DBE8] dark:border-[#22314D] bg-[#E8EEF6] dark:bg-[#071222] p-3 space-y-2">
        <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-[#4B5A73] dark:text-[#A9B9D1]">
          <span>Clique na página ou arraste o carimbo para posicionar a assinatura</span>
          <span
            data-testid="signature-placement-coords"
            className="font-mono-num font-bold text-[#0B1F40] dark:text-[#F1F3F8]"
          >
            Pág. {exactCoords.page} · X {Math.round(exactCoords.xPercent)}% · Y{' '}
            {Math.round(exactCoords.yPercent)}%
          </span>
        </div>

        <div className="w-full overflow-auto max-h-[520px] flex justify-center py-1">
          <div
            ref={stageRef}
            data-testid="pdf-signature-stage"
            onClick={handleStageClick}
            onMouseMove={handleStageMouseMove}
            onMouseLeave={() => setHoverPoint(null)}
            className="relative shrink-0 bg-white shadow-lg rounded overflow-hidden cursor-crosshair select-none border border-[#CBD4E1]"
            style={{
              width: `${stageWidthPx}px`,
              maxWidth: '100%',
              aspectRatio: aspectRatioCss,
            }}
          >
            <canvas ref={canvasRef} className="w-full h-full block" />

            {/* Optional 3x3 Alignment Grid Overlay */}
            {showGrid && !rendering && (
              <div aria-hidden="true" className="pointer-events-none absolute inset-0">
                <div className="absolute left-1/3 top-0 bottom-0 border-l border-dashed border-[#0B1F40]/20" />
                <div className="absolute left-2/3 top-0 bottom-0 border-l border-dashed border-[#0B1F40]/20" />
                <div className="absolute top-1/3 left-0 right-0 border-t border-dashed border-[#0B1F40]/20" />
                <div className="absolute top-2/3 left-0 right-0 border-t border-dashed border-[#0B1F40]/20" />
              </div>
            )}

            {/* Dynamic Crosshair Guide Lines while hovering or dragging */}
            {guideX !== null && guideY !== null && !rendering && (
              <div aria-hidden="true" className="pointer-events-none absolute inset-0">
                <div
                  className="absolute top-0 bottom-0 border-l border-[#D4A437]/60"
                  style={{ left: `${guideX}%` }}
                />
                <div
                  className="absolute left-0 right-0 border-t border-[#D4A437]/60"
                  style={{ top: `${guideY}%` }}
                />
              </div>
            )}

            {rendering && (
              <div className="absolute inset-0 bg-white/80 flex items-center justify-center text-xs font-bold text-[#0B1F40]">
                Carregando página do PDF...
              </div>
            )}

            {renderError && !rendering && (
              <div className="absolute inset-0 flex items-center justify-center p-6 text-center text-xs text-[#4B5A73]">
                {renderError}
              </div>
            )}

            {/* Interactive Draggable & Resizable Signature Stamp Overlay */}
            <div
              role="region"
              tabIndex={0}
              aria-label={`Posição da assinatura ${methodLabel}. Use as setas do teclado ou arraste para mover.`}
              data-testid="draggable-signature-stamp"
              onKeyDown={handleStampKeyDown}
              onPointerDown={handleStampPointerDown}
              onPointerMove={handleStampPointerMove}
              onPointerUp={handleStampPointerUp}
              onClick={(e) => e.stopPropagation()}
              style={{
                left: `${placement.xPercent}%`,
                top: `${placement.yPercent}%`,
                width: `${placement.widthPercent}%`,
                height: `${placement.heightPercent}%`,
              }}
              className={`absolute rounded border-2 shadow-md px-2 py-1 flex flex-col justify-center cursor-move transition-shadow focus:outline-none focus:ring-2 focus:ring-[#D4A437] ${
                isSaved || simplified
                  ? 'border-[#0B1F40] bg-[#FDF9EC]/95 text-[#0B1F40]'
                  : isA1
                    ? 'border-[#0E7A4F] border-dashed bg-[#EEFAF5]/95 text-[#07261E]'
                    : 'border-[#0B1F40] border-dashed bg-[#EFF4FA]/95 text-[#0B1F40]'
              } ${dragging || resizing ? 'ring-2 ring-[#D4A437] shadow-xl' : ''}`}
            >
              <div className="flex items-center justify-between gap-1 leading-tight">
                <span className="text-[8.5px] font-extrabold uppercase truncate text-[#8C6A12]">
                  {isSaved ? `${methodLabel} · Salvo ✓` : methodLabel}
                </span>
                <Move className="h-2.5 w-2.5 text-[#0B1F40]/70 shrink-0" />
              </div>
              <div className="text-[9.5px] font-extrabold truncate leading-tight text-[#0B1F40]">
                {signerPreviewName || 'Titular da Assinatura'}
              </div>
              <div className="text-[7.5px] font-mono-num text-[#4B5A73] truncate leading-tight">
                {signerPreviewDoc ? `${signerPreviewDoc} · ` : ''}
                Pág. {exactCoords.page}
              </div>

              {/* Bottom-Right Resize Handle */}
              <div
                data-testid="signature-resize-handle"
                title="Arraste para redimensionar o carimbo"
                onPointerDown={handleResizePointerDown}
                onPointerMove={handleResizePointerMove}
                onPointerUp={handleResizePointerUp}
                onClick={(e) => e.stopPropagation()}
                className="absolute -right-1.5 -bottom-1.5 h-3.5 w-3.5 rounded-sm bg-[#0B1F40] border-2 border-[#D4A437] shadow cursor-nwse-resize"
              />
            </div>
          </div>
        </div>
      </div>

      {/* Advanced Coordinate Inputs + Manual Save Bar (shown only when simplified === false) */}
      {!simplified && (
        <div className="rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-white dark:bg-[#111F36] p-3 space-y-2.5">
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-[11px]">
            <label className="block font-bold text-[#4B5A73] dark:text-[#B3BFD3]">
              Eixo X (%)
              <input
                type="number"
                aria-label="Coordenada X em porcentagem"
                min={2}
                max={78}
                step={0.5}
                value={Number(exactCoords.xPercent.toFixed(1))}
                onChange={(e) =>
                  onChange(
                    clampSignaturePlacement(
                      { ...placement, xPercent: Number(e.target.value) },
                      totalPages,
                    ),
                  )
                }
                className="mt-0.5 w-full rounded-lg border border-[#E0E4EC] dark:border-[#22314D] bg-[#F8FAFD] dark:bg-[#0D192D] px-2 py-1 font-mono-num text-xs text-[#0B1F40] dark:text-[#F1F3F8]"
              />
            </label>
            <label className="block font-bold text-[#4B5A73] dark:text-[#B3BFD3]">
              Eixo Y (%)
              <input
                type="number"
                aria-label="Coordenada Y em porcentagem"
                min={2}
                max={92}
                step={0.5}
                value={Number(exactCoords.yPercent.toFixed(1))}
                onChange={(e) =>
                  onChange(
                    clampSignaturePlacement(
                      { ...placement, yPercent: Number(e.target.value) },
                      totalPages,
                    ),
                  )
                }
                className="mt-0.5 w-full rounded-lg border border-[#E0E4EC] dark:border-[#22314D] bg-[#F8FAFD] dark:bg-[#0D192D] px-2 py-1 font-mono-num text-xs text-[#0B1F40] dark:text-[#F1F3F8]"
              />
            </label>
            <div className="rounded-lg bg-[#F8FAFD] dark:bg-[#0D192D] border border-[#E0E4EC] dark:border-[#22314D] px-2.5 py-1.5">
              <div className="text-[10px] font-bold uppercase text-[#4B5A73] dark:text-[#B3BFD3]">
                Ponto PDF (pt)
              </div>
              <div
                data-testid="pdf-point-coordinates"
                className="font-mono-num font-extrabold text-xs text-[#0B1F40] dark:text-[#F1F3F8]"
              >
                X {Math.round(exactCoords.xPt)} · Y {Math.round(exactCoords.yPt)}
              </div>
            </div>
            <div className="rounded-lg bg-[#F8FAFD] dark:bg-[#0D192D] border border-[#E0E4EC] dark:border-[#22314D] px-2.5 py-1.5">
              <div className="text-[10px] font-bold uppercase text-[#4B5A73] dark:text-[#B3BFD3]">
                Área / Dimensão
              </div>
              <div className="font-mono-num font-extrabold text-xs text-[#0B1F40] dark:text-[#F1F3F8]">
                {Math.round(exactCoords.widthPt)}×{Math.round(exactCoords.heightPt)} pt
              </div>
            </div>
          </div>

          {onConfirmSavePlacement && (
            <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-[#E0E4EC] dark:border-[#22314D]">
              <div className="text-[11px] font-semibold">
                {isSaved ? (
                  <span
                    data-testid="a3-coords-saved-badge"
                    className="inline-flex items-center gap-1.5 font-extrabold text-[#0E7A4F] dark:text-[#4CC38A]"
                  >
                    <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
                    Coordenadas salvas para assinatura {methodLabel === 'Certificado A1' ? 'A1' : 'A3'} (Pág. {exactCoords.page} · X {Math.round(exactCoords.xPt)} pt · Y {Math.round(exactCoords.yPt)} pt)
                  </span>
                ) : (
                  <span className="text-[#9A6700] dark:text-[#F4CA64]">
                    Posicione o selo sobre a página do PDF e salve as coordenadas antes de processar a assinatura {methodLabel === 'Certificado A1' ? 'A1' : 'A3'}.
                  </span>
                )}
              </div>

              <button
                type="button"
                data-testid="save-a3-coords-btn"
                onClick={() =>
                  onConfirmSavePlacement(
                    clampSignaturePlacement(placement, totalPages),
                    pageDims,
                  )
                }
                className={`inline-flex items-center gap-1.5 rounded-xl px-3.5 py-1.5 text-xs font-extrabold cursor-pointer transition ${
                  isSaved
                    ? 'border border-[#0E7A4F]/45 bg-[#ECFDF5] dark:bg-[#0D2B22] text-[#0E7A4F] dark:text-[#4CC38A]'
                    : 'bg-[#0B1F40] hover:brightness-110 text-white shadow-xs'
                }`}
              >
                <Save className="h-3.5 w-3.5" />
                {isSaved ? 'Coordenadas salvas ✓' : 'Salvar coordenadas da assinatura'}
              </button>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
