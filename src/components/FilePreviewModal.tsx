import { useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  Copy,
  Download,
  ExternalLink,
  FileWarning,
  Info,
  Loader2,
  Printer,
  Share2,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import * as pdfjsLib from 'pdfjs-dist';
import pdfWorkerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
import { AppState } from '../types/apex';
import { normalizePreviewTarget } from '../utils/confirmDelete';
import {
  RecoveredBlobResource,
  resolveOrRecoverDocument,
} from '../utils/documentRecovery';
import { FileKind, getFileKind } from '../utils/format';
import { triggerDownload } from '../utils/storage';
import { Modal } from './Modal';

pdfjsLib.GlobalWorkerOptions.workerSrc = pdfWorkerUrl;

export interface PreviewTarget {
  mode: 'preview' | 'forward';
  name: string;
  url: string;
  aid?: string;
  blob?: Blob;
  docId?: string;
  driveWebViewLink?: string;
  phone?: string;
  customText?: string;
  /** Optional institutional report/document metadata displayed above preview */
  meta?: {
    companyName?: string;
    periodLabel?: string;
    validationCode?: string;
    emittedBy?: string;
  };
}

interface FilePreviewModalProps {
  target: PreviewTarget | null;
  state?: AppState;
  onClose: () => void;
  onNotify: (msg: string, isOk?: boolean) => void;
}

export interface PdfCanvasViewerProps {
  blob: Blob;
  zoom: number;
  maxHeightClass?: string;
  onPageCountChange?: (count: number) => void;
  onError: (msg: string) => void;
}

export function PdfCanvasViewer({
  blob,
  zoom,
  maxHeightClass = 'max-h-[68vh] min-h-[320px]',
  onPageCountChange,
  onError,
}: PdfCanvasViewerProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const [pdfDoc, setPdfDoc] = useState<pdfjsLib.PDFDocumentProxy | null>(null);
  const [rendering, setRendering] = useState(true);
  const [hasRenderedOnce, setHasRenderedOnce] = useState(false);

  // 1. Parse the PDF once per Blob so zooming is instant without re-parsing
  useEffect(() => {
    let cancelled = false;
    let loadingTask: pdfjsLib.PDFDocumentLoadingTask | null = null;
    setPdfDoc(null);
    setHasRenderedOnce(false);
    setRendering(true);

    const loadDoc = async () => {
      try {
        const arrayBuffer = await blob.arrayBuffer();
        if (cancelled) return;

        loadingTask = pdfjsLib.getDocument({
          data: new Uint8Array(arrayBuffer),
        });
        const doc = await loadingTask.promise;
        if (cancelled) {
          void loadingTask.destroy();
          return;
        }
        onPageCountChange?.(doc.numPages);
        setPdfDoc(doc);
      } catch (err) {
        if (!cancelled) {
          const msg =
            err instanceof Error && err.name === 'RenderingCancelledException'
              ? null
              : 'Não foi possível renderizar a pré-visualização deste PDF. Use o botão Baixar acima para abrir o arquivo.';
          if (msg) onError(msg);
          setRendering(false);
        }
      }
    };

    loadDoc();

    return () => {
      cancelled = true;
      if (loadingTask) {
        void loadingTask.destroy();
      }
    };
  }, [blob, onPageCountChange, onError]);

  // 2. Render pages onto HiDPI canvases whenever pdfDoc or zoom changes
  useEffect(() => {
    if (!pdfDoc) return;
    let cancelled = false;
    const renderTasks: Array<{ cancel: () => void }> = [];

    const renderPages = async () => {
      setRendering(true);
      try {
        const container = containerRef.current;
        if (!container) return;

        const totalPages = pdfDoc.numPages;
        const dpr = Math.min(window.devicePixelRatio || 1, 2);
        const containerWidth = Math.max(container.clientWidth - 32, 320);

        const fragment = document.createDocumentFragment();

        for (let pageNum = 1; pageNum <= totalPages; pageNum++) {
          if (cancelled) return;
          const page = await pdfDoc.getPage(pageNum);
          if (cancelled) return;

          const unscaledViewport = page.getViewport({ scale: 1 });
          const fitScale = Math.min(containerWidth / unscaledViewport.width, 1.5);
          const effectiveScale = Math.max(0.5, fitScale * zoom);
          const viewport = page.getViewport({ scale: effectiveScale });

          const wrapper = document.createElement('div');
          wrapper.className = 'flex flex-col items-center gap-1.5';

          const canvas = document.createElement('canvas');
          canvas.setAttribute('data-testid', 'pdf-canvas-page');
          canvas.setAttribute('aria-label', `Página ${pageNum} de ${totalPages}`);
          canvas.width = Math.floor(viewport.width * dpr);
          canvas.height = Math.floor(viewport.height * dpr);
          canvas.style.width = `${Math.floor(viewport.width)}px`;
          canvas.style.height = `${Math.floor(viewport.height)}px`;
          canvas.className =
            'bg-white shadow-sm rounded border border-[#D8E0EC] dark:border-[#22314D] block';

          const ctx = canvas.getContext('2d');
          if (!ctx) continue;
          ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

          wrapper.appendChild(canvas);

          if (totalPages > 1) {
            const caption = document.createElement('span');
            caption.className = 'text-[11px] font-mono-num text-[#4B5A73] dark:text-[#B3BFD3]';
            caption.textContent = `Página ${pageNum} de ${totalPages}`;
            wrapper.appendChild(caption);
          }

          fragment.appendChild(wrapper);

          const task = page.render({ canvasContext: ctx, viewport, canvas });
          renderTasks.push(task);
          await task.promise;
        }

        if (!cancelled) {
          container.innerHTML = '';
          container.appendChild(fragment);
          setHasRenderedOnce(true);
        }
      } catch (err) {
        if (!cancelled) {
          const msg =
            err instanceof Error && err.name === 'RenderingCancelledException'
              ? null
              : 'Não foi possível renderizar a pré-visualização deste PDF. Use o botão Baixar acima para abrir o arquivo.';
          if (msg) onError(msg);
        }
      } finally {
        if (!cancelled) setRendering(false);
      }
    };

    renderPages();

    return () => {
      cancelled = true;
      renderTasks.forEach((t) => {
        try {
          t.cancel();
        } catch {
          // Ignore cancel errors
        }
      });
    };
  }, [pdfDoc, zoom, onError]);

  return (
    <div
      data-testid="pdf-viewer-container"
      data-rendering={rendering ? 'true' : 'false'}
      aria-busy={rendering}
      className={`relative rounded-lg border border-[#E0E4EC] dark:border-[#22314D] bg-[#EEF2F7] dark:bg-[#0A1424] ${maxHeightClass} overflow-auto`}
    >
      {rendering && !hasRenderedOnce && (
        <div className="absolute inset-0 z-10 flex flex-col items-center justify-center gap-2 bg-[#EEF2F7]/90 dark:bg-[#0A1424]/90 text-xs font-semibold text-[#4B5A73] dark:text-[#B3BFD3]">
          <Loader2 className="h-5 w-5 animate-spin text-[#0B1F40] dark:text-[#D4A437]" />
          <span>Renderizando visualização do PDF...</span>
        </div>
      )}
      <div ref={containerRef} className="p-4 flex flex-col items-center gap-4" />
    </div>
  );
}

export function FilePreviewModal({ target, state, onClose, onNotify }: FilePreviewModalProps) {
  const [resource, setResource] = useState<RecoveredBlobResource | null>(null);
  const [loading, setLoading] = useState(false);
  const [previewError, setPreviewError] = useState<string | null>(null);
  const [textPreview, setTextPreview] = useState<string | null>(null);
  const [pdfPageCount, setPdfPageCount] = useState<number>(0);
  const [pdfZoom, setPdfZoom] = useState<number>(1);
  const printFrameRef = useRef<HTMLIFrameElement | null>(null);
  const stateRef = useRef<AppState | undefined>(state);
  stateRef.current = state;

  useEffect(() => {
    return () => {
      if (printFrameRef.current) {
        printFrameRef.current.remove();
        printFrameRef.current = null;
      }
    };
  }, []);

  useEffect(() => {
    let active = true;
    let createdResource: RecoveredBlobResource | null = null;

    setResource(null);
    setTextPreview(null);
    setPreviewError(null);
    setPdfPageCount(0);
    setPdfZoom(1);

    if (!target) {
      setLoading(false);
      return;
    }

    const load = async () => {
      setLoading(true);
      try {
        const safeTarget = normalizePreviewTarget(target);
        const resolved = await resolveOrRecoverDocument(stateRef.current, safeTarget);
        if (!active) {
          if (resolved?.revoke) URL.revokeObjectURL(resolved.objectUrl);
          return;
        }

        if (!resolved) {
          setLoading(false);
          setPreviewError(
            'O arquivo original não está mais disponível no cache local deste navegador. Reenvie o arquivo ou abra a cópia sincronizada no Google Drive, se disponível.',
          );
          return;
        }

        createdResource = resolved;
        setResource(resolved);

        const detectedKind: FileKind = getFileKind(
          resolved.effectiveName || target.name,
          resolved.mimeType,
        );
        if (target.mode === 'preview' && detectedKind === 'txt') {
          try {
            const txt = await resolved.blob.text();
            if (active) setTextPreview(txt.slice(0, 200000));
          } catch {
            if (active) {
              setPreviewError('Não foi possível ler o conteúdo textual deste arquivo.');
            }
          }
        }
      } catch {
        if (active) {
          setPreviewError(
            'Não foi possível carregar este documento para pré-visualização. Tente novamente ou use o botão Baixar.',
          );
        }
      } finally {
        if (active) setLoading(false);
      }
    };

    load();
    return () => {
      active = false;
      if (createdResource?.revoke) {
        URL.revokeObjectURL(createdResource.objectUrl);
      }
    };
  }, [target]);

  if (!target) return null;

  const effectiveName = resource?.effectiveName || target.name;
  const driveLink = resource?.driveWebViewLink || target.driveWebViewLink || '';
  const hasUsableFallbackUrl =
    Boolean(target.url) && !target.url.startsWith('blob:') && target.url !== '#';
  const resolvedUrl = resource?.objectUrl || (hasUsableFallbackUrl ? target.url : '') || driveLink;
  const kind = getFileKind(effectiveName, resource?.mimeType);

  const absLink = (() => {
    try {
      return new URL(resolvedUrl || target.url, window.location.href).href;
    } catch {
      return resolvedUrl || target.url;
    }
  })();

  const digits = String(target.phone || '').replace(/\D/g, '');
  const waNum = digits ? (digits.length <= 11 ? `55${digits}` : digits) : '';
  const waMessage = target.customText
    ? `${target.customText}: ${absLink}`
    : `Olá! Segue o documento "${effectiveName}": ${absLink}`;

  const handleDownload = async () => {
    try {
      if (resource?.blob) {
        await triggerDownload(effectiveName, resource.blob);
        onNotify(`Arquivo baixado (${effectiveName}).`, true);
        return;
      }
      if (!hasUsableFallbackUrl) {
        onNotify('Arquivo indisponível no cache local. Reenvie o documento para baixar.');
        return;
      }
      await triggerDownload(effectiveName, target.url);
      onNotify(`Arquivo baixado (${effectiveName}).`, true);
    } catch (err) {
      onNotify(
        err instanceof Error ? err.message : 'Não foi possível baixar o arquivo.',
      );
    }
  };

  const handlePrint = () => {
    try {
      if (kind === 'pdf' && resource?.objectUrl) {
        if (printFrameRef.current) {
          printFrameRef.current.remove();
          printFrameRef.current = null;
        }
        const iframe = document.createElement('iframe');
        iframe.style.position = 'fixed';
        iframe.style.right = '0';
        iframe.style.bottom = '0';
        iframe.style.width = '0';
        iframe.style.height = '0';
        iframe.style.border = '0';
        iframe.src = resource.objectUrl;
        iframe.onload = () => {
          try {
            iframe.contentWindow?.focus();
            iframe.contentWindow?.print();
          } catch {
            onNotify('Use o botão Baixar para abrir e imprimir o PDF no visualizador do sistema.');
          }
        };
        document.body.appendChild(iframe);
        printFrameRef.current = iframe;
        return;
      }
      window.print();
    } catch {
      onNotify('Use o botão Baixar para abrir e imprimir o PDF no visualizador do sistema.');
    }
  };

  const handleCopyLink = async () => {
    try {
      await navigator.clipboard.writeText(absLink);
      onNotify('Link copiado.', true);
    } catch {
      onNotify('Selecione o link no campo e copie manualmente.');
    }
  };

  const handleShareFile = async () => {
    try {
      const blob = resource?.blob || (resolvedUrl ? await (await fetch(resolvedUrl)).blob() : null);
      if (blob && typeof navigator !== 'undefined' && typeof navigator.canShare === 'function') {
        const file = new File([blob], effectiveName, { type: blob.type || 'application/pdf' });
        if (navigator.canShare({ files: [file] })) {
          await navigator.share({ files: [file], title: effectiveName });
          onNotify('Documento compartilhado com sucesso.', true);
          return;
        }
      }
      const summary = [
        effectiveName,
        target.meta?.companyName ? `Empresa: ${target.meta.companyName}` : '',
        target.meta?.periodLabel ? `Período: ${target.meta.periodLabel}` : '',
        target.meta?.validationCode ? `Validação: ${target.meta.validationCode}` : '',
      ]
        .filter(Boolean)
        .join(' · ');
      if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(summary);
        onNotify('Resumo do documento copiado para compartilhamento. Use Baixar para anexar o PDF.', true);
        return;
      }
      onNotify('Use o botão Baixar para enviar o arquivo por WhatsApp ou e-mail.');
    } catch {
      onNotify('Não foi possível compartilhar diretamente. Use Baixar para anexar o arquivo.');
    }
  };

  if (target.mode === 'forward') {
    return (
      <Modal open title={`Encaminhar – ${target.name}`} onClose={onClose} maxWidthClass="max-w-lg">
        <p className="text-sm text-[#4B5A73] dark:text-[#B3BFD3] mb-4">
          Escolha como enviar este documento
          {waNum ? ' (o WhatsApp abre com o telefone cadastrado do cliente)' : ''}.
        </p>

        <div className="flex flex-wrap gap-2 mb-4">
          <a
            href={`https://wa.me/${waNum}?text=${encodeURIComponent(waMessage)}`}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-2 rounded-xl bg-[#0B1F40] dark:bg-[#D4A437] text-white dark:text-[#1A1305] px-4 py-2 text-sm font-bold hover:brightness-110 whitespace-nowrap"
          >
            Enviar pelo WhatsApp
          </a>
          <button
            type="button"
            onClick={handleCopyLink}
            className="inline-flex items-center gap-1.5 rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-[#F1F3F9] dark:bg-[#17263F] px-3.5 py-2 text-sm font-bold cursor-pointer whitespace-nowrap"
          >
            <Copy className="h-4 w-4" />
            Copiar link
          </button>
          {typeof navigator !== 'undefined' && typeof navigator.canShare === 'function' && (
            <button
              type="button"
              onClick={handleShareFile}
              className="inline-flex items-center gap-1.5 rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-[#F1F3F9] dark:bg-[#17263F] px-3.5 py-2 text-sm font-bold cursor-pointer whitespace-nowrap"
            >
              <Share2 className="h-4 w-4" />
              Compartilhar arquivo
            </button>
          )}
        </div>

        <label className="block text-xs font-bold text-[#4B5A73] dark:text-[#B3BFD3]">
          Link do arquivo
          <input
            readOnly
            value={absLink}
            onFocus={(e) => e.currentTarget.select()}
            className="mt-1.5 w-full rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-[#F4F6FA] dark:bg-[#0A1424] px-3 py-2 text-sm text-[#0B1F40] dark:text-[#F1F3F8]"
          />
        </label>
        <p className="mt-3 text-xs text-[#4B5A73] dark:text-[#B3BFD3]">
          Para enviar o arquivo diretamente no WhatsApp pelo computador, clique em Baixar e anexe o
          arquivo na conversa.
        </p>
      </Modal>
    );
  }

  return (
    <Modal open title={target.name} onClose={onClose} maxWidthClass="max-w-4xl">
      <div className="flex flex-wrap items-center justify-between gap-2 mb-4">
        <div className="flex items-center gap-2 text-xs text-[#4B5A73] dark:text-[#B3BFD3]">
          {kind === 'pdf' && resource && !previewError && (
            <>
              <div
                role="group"
                aria-label="Controles de zoom do PDF"
                className="inline-flex items-center rounded-lg border border-[#E0E4EC] dark:border-[#22314D] bg-[#F4F6FA] dark:bg-[#0A1424] p-0.5"
              >
                <button
                  type="button"
                  aria-label="Reduzir zoom"
                  onClick={() => setPdfZoom((z) => Math.max(0.6, Math.round((z - 0.15) * 100) / 100))}
                  className="p-1.5 rounded-md hover:bg-white dark:hover:bg-[#17263F] cursor-pointer"
                >
                  <ZoomOut className="h-3.5 w-3.5" />
                </button>
                <span className="px-2 font-mono-num font-bold text-[#0B1F40] dark:text-[#F1F3F8]">
                  {Math.round(pdfZoom * 100)}%
                </span>
                <button
                  type="button"
                  aria-label="Aumentar zoom"
                  onClick={() => setPdfZoom((z) => Math.min(2, Math.round((z + 0.15) * 100) / 100))}
                  className="p-1.5 rounded-md hover:bg-white dark:hover:bg-[#17263F] cursor-pointer"
                >
                  <ZoomIn className="h-3.5 w-3.5" />
                </button>
              </div>
              {pdfPageCount > 0 && (
                <span className="font-mono-num">
                  {pdfPageCount} {pdfPageCount === 1 ? 'página' : 'páginas'}
                </span>
              )}
            </>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {driveLink && (
            <a
              href={driveLink}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1.5 rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-white dark:bg-[#111F36] text-[#0B1F40] dark:text-[#F1F3F8] px-3 py-2 text-sm font-bold hover:bg-[#F1F3F9] dark:hover:bg-[#17263F] cursor-pointer whitespace-nowrap"
            >
              <ExternalLink className="h-4 w-4 text-[#0E7A54] dark:text-[#34D399]" />
              Abrir no Drive
            </a>
          )}
          {kind === 'pdf' && resource && (
            <button
              type="button"
              data-testid="file-preview-print-btn"
              onClick={handlePrint}
              className="inline-flex items-center gap-1.5 rounded-xl bg-[#0B1F40] dark:bg-[#D4A437] text-white dark:text-[#1A1305] px-3.5 py-2 text-sm font-bold hover:brightness-110 cursor-pointer whitespace-nowrap"
            >
              <Printer className="h-4 w-4" />
              Imprimir PDF
            </button>
          )}
          <button
            type="button"
            data-testid="file-preview-share-btn"
            onClick={handleShareFile}
            disabled={!resource?.blob && !hasUsableFallbackUrl}
            className="inline-flex items-center gap-1.5 rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-white dark:bg-[#111F36] text-[#0B1F40] dark:text-[#F1F3F8] px-3.5 py-2 text-sm font-bold hover:bg-[#F1F3F9] dark:hover:bg-[#17263F] cursor-pointer whitespace-nowrap disabled:opacity-50"
          >
            <Share2 className="h-4 w-4" />
            Compartilhar
          </button>
          <button
            type="button"
            data-testid="file-preview-download-btn"
            onClick={handleDownload}
            disabled={!resource?.blob && !hasUsableFallbackUrl}
            className="inline-flex items-center gap-1.5 rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-[#F1F3F9] dark:bg-[#17263F] px-3.5 py-2 text-sm font-bold cursor-pointer whitespace-nowrap disabled:opacity-50"
          >
            <Download className="h-4 w-4" />
            Baixar
          </button>
        </div>
      </div>

      {target.meta && (target.meta.companyName || target.meta.periodLabel || target.meta.validationCode) && (
        <div
          data-testid="file-preview-meta-strip"
          className="mb-3 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-[#4B5A73] dark:text-[#B3BFD3] border-b border-[#E0E4EC] dark:border-[#22314D] pb-2.5"
        >
          {target.meta.companyName && (
            <span className="font-bold text-[#0B1F40] dark:text-[#F1F3F8]">
              {target.meta.companyName}
            </span>
          )}
          {target.meta.periodLabel && (
            <>
              <span aria-hidden="true">·</span>
              <span>Período: {target.meta.periodLabel}</span>
            </>
          )}
          {target.meta.emittedBy && (
            <>
              <span aria-hidden="true">·</span>
              <span>Resp.: {target.meta.emittedBy}</span>
            </>
          )}
          {target.meta.validationCode && (
            <>
              <span aria-hidden="true">·</span>
              <span className="font-mono-num">Cód.: {target.meta.validationCode}</span>
            </>
          )}
        </div>
      )}

      {!loading && resource?.recoveredNotice && (
        <div
          role="status"
          data-testid="file-preview-recovered-notice"
          className="mb-3 flex items-start gap-2 rounded-xl border border-[#D4A437]/45 bg-[#FEFCE8] dark:bg-[#231F12] px-3.5 py-2.5 text-xs text-[#7A590C] dark:text-[#FDE68A]"
        >
          <Info className="h-4 w-4 shrink-0 mt-0.5" aria-hidden="true" />
          <span>{resource.recoveredNotice}</span>
        </div>
      )}

      {loading && (
        <div className="py-16 flex flex-col items-center justify-center gap-2.5 text-sm text-[#4B5A73] dark:text-[#B3BFD3]">
          <Loader2 className="h-6 w-6 animate-spin text-[#0B1F40] dark:text-[#D4A437]" />
          <span>Carregando visualização do documento...</span>
        </div>
      )}

      {!loading && previewError && (
        <div
          role="alert"
          className="rounded-xl border border-[#B03A2E]/30 dark:border-[#F07B6E]/35 bg-[#FDF2F2] dark:bg-[#2A1619] p-6 text-center space-y-2"
        >
          <AlertTriangle className="h-6 w-6 mx-auto text-[#B03A2E] dark:text-[#F07B6E]" />
          <p className="text-sm font-bold text-[#0B1F40] dark:text-[#F1F3F8]">
            Falha ao pré-visualizar o documento
          </p>
          <p className="text-xs text-[#4B5A73] dark:text-[#B3BFD3] max-w-md mx-auto">
            {previewError}
          </p>
        </div>
      )}

      {!loading && !previewError && resource && kind === 'img' && (
        <img
          src={resource.objectUrl}
          alt={target.name}
          referrerPolicy="no-referrer"
          onError={() =>
            setPreviewError('Não foi possível exibir esta imagem. Use o botão Baixar acima.')
          }
          className="max-h-[68vh] max-w-full mx-auto block rounded-lg border border-[#E0E4EC] dark:border-[#22314D]"
        />
      )}

      {!loading && !previewError && resource && kind === 'pdf' && (
        <PdfCanvasViewer
          blob={resource.blob}
          zoom={pdfZoom}
          onPageCountChange={setPdfPageCount}
          onError={setPreviewError}
        />
      )}

      {!loading && !previewError && resource && kind === 'vid' && (
        <video
          src={resource.objectUrl}
          controls
          onError={() =>
            setPreviewError('Não foi possível reproduzir este vídeo. Use o botão Baixar acima.')
          }
          className="max-h-[68vh] max-w-full mx-auto block rounded-lg"
        />
      )}

      {!loading && !previewError && resource && kind === 'txt' && (
        <pre className="whitespace-pre-wrap break-words max-h-[68vh] overflow-auto rounded-lg border border-[#E0E4EC] dark:border-[#22314D] bg-[#F4F6FA] dark:bg-[#0A1424] p-4 text-xs font-mono-num text-[#0B1F40] dark:text-[#F1F3F8]">
          {textPreview ?? 'Carregando…'}
        </pre>
      )}

      {!loading && !previewError && resource && kind === 'other' && (
        <div className="py-10 text-center space-y-2 text-sm text-[#4B5A73] dark:text-[#B3BFD3]">
          <FileWarning className="h-6 w-6 mx-auto text-[#8C6A12] dark:text-[#D4A437]" />
          <p>Este tipo de arquivo não possui pré-visualização direta. Use o botão Baixar acima.</p>
        </div>
      )}
    </Modal>
  );
}
