import { useEffect, useState } from 'react';
import {
  CheckCircle2,
  Download,
  Eye,
  FileSignature,
  FileText,
  ReceiptText,
  ShieldCheck,
  UserCheck,
} from 'lucide-react';
import {
  AppState,
  HostedA1CertificateMeta,
  SignaturePlacement,
} from '../types/apex';
import {
  DocumentSigningSelection,
} from '../utils/documentSignaturePipeline';
import { useSigningUser } from '../contexts/SigningUserContext';
import { resolveDocumentManualSignature } from '../utils/userManualSignature';
import { brl, formatDate } from '../utils/format';
import { blobToUint8Array } from '../utils/pdfSignatureStamp';
import { persistA3PlacementInState } from '../utils/a3PlacementCoords';
import { formatSettlementTimestampBr } from '../utils/clientSettlementAudit';
import {
  finalizeSettlementReceiptWithSignatures,
  generateSettlementReceiptPdf,
  SettlementReceiptContext,
} from '../utils/settlementReceipt';
import { isSelfOfficeClient } from '../utils/selfOfficeClient';
import { triggerDownload } from '../utils/storage';
import {
  DocumentSignatureCompletionPayload,
  DocumentSignerModal,
  DocumentSignerTarget,
} from './DocumentSignerModal';
import { DocumentSigningOptionsPanel } from './DocumentSigningOptionsPanel';
import { PdfCanvasViewer, PreviewTarget } from './FilePreviewModal';
import { Modal } from './Modal';

export interface SettlementReceiptModalProps {
  open: boolean;
  state: AppState;
  context: SettlementReceiptContext | null;
  justSettled?: boolean;
  autoShowInlinePdf?: boolean;
  initialSelection?: DocumentSigningSelection;
  onClose: () => void;
  onUpdateState?: (updater: (prev: AppState) => AppState, auditAction?: string) => void;
  onPreviewFile?: (target: PreviewTarget) => void;
  onNotify: (msg: string, isOk?: boolean) => void;
}

export function SettlementReceiptModal({
  open,
  state,
  context,
  justSettled = false,
  autoShowInlinePdf = false,
  initialSelection,
  onClose,
  onUpdateState,
  onPreviewFile,
  onNotify,
}: SettlementReceiptModalProps) {
  const {
    currentUser: signingUser,
    isInternalOfficeUser,
    onRecordDocumentSigningAudit,
  } = useSigningUser();
  const [hostedCerts, setHostedCerts] = useState<HostedA1CertificateMeta[]>([]);
  const [selection, setSelection] = useState<DocumentSigningSelection>({
    useManualSignature: false,
    useDigitalCertificate: false,
    certificateId: '',
  });
  const [busyMode, setBusyMode] = useState<'preview' | 'download' | 'signer' | null>(null);
  const [signerTarget, setSignerTarget] = useState<DocumentSignerTarget | null>(null);
  const [lastSignedPdf, setLastSignedPdf] = useState<{
    blob: Blob;
    filename: string;
    label: string;
  } | null>(null);
  const [inlinePdfPreview, setInlinePdfPreview] = useState<{
    blob: Blob;
    filename: string;
  } | null>(null);
  const [inlinePdfLoading, setInlinePdfLoading] = useState(false);
  const [inlinePdfError, setInlinePdfError] = useState<string | null>(null);

  useEffect(() => {
    if (!open || !context) return;
    setLastSignedPdf(null);
    if (initialSelection) {
      setSelection(initialSelection);
    } else {
      const resolved = resolveDocumentManualSignature({
        currentUser: signingUser,
        company: context.issuerCompany || undefined,
        provider: state.config.prest,
        isInternalOfficeUser,
      });
      setSelection({
        useManualSignature: Boolean(resolved.active),
        manualSignatureScope: resolved.effectiveScope,
        useDigitalCertificate: false,
        certificateId: '',
      });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, context?.receiptNumber, context?.description]);

  useEffect(() => {
    if (!open || !context || !autoShowInlinePdf) {
      setInlinePdfPreview(null);
      setInlinePdfLoading(false);
      setInlinePdfError(null);
      return;
    }

    let cancelled = false;
    setInlinePdfLoading(true);
    setInlinePdfError(null);

    generateSettlementReceiptPdf(state, context)
      .then((res) => {
        if (cancelled) return;
        setInlinePdfPreview({ blob: res.blob, filename: res.filename });
      })
      .catch(() => {
        if (!cancelled) {
          setInlinePdfPreview(null);
          setInlinePdfError('Não foi possível renderizar a prévia do PDF.');
        }
      })
      .finally(() => {
        if (!cancelled) setInlinePdfLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [
    open,
    autoShowInlinePdf,
    context?.receiptNumber,
    context?.description,
    context?.amount,
    context?.date,
    context?.settledBy,
    state,
    context,
  ]);

  if (!context) return null;

  const company = context.issuerCompany || undefined;
  const isPayment = context.direction === 'pagamento';
  const issuerLabel =
    company && !isSelfOfficeClient(company)
      ? company.nome
      : state.config.prest.nome || 'APEX Inteligência Empresarial';

  const handleQuickSaveManualSignature = (imageUrl: string) => {
    if (!onUpdateState) return;
    if (company && !isSelfOfficeClient(company)) {
      onUpdateState(
        (prev) => ({
          ...prev,
          c: prev.c.map((c) =>
            c.id === company.id ? { ...c, assinaturaManualUrl: imageUrl } : c,
          ),
        }),
        `Cadastrou assinatura manual para ${company.nome}`,
      );
      return;
    }
    onUpdateState(
      (prev) => ({
        ...prev,
        config: {
          ...prev.config,
          prest: { ...prev.config.prest, assinaturaManualUrl: imageUrl },
        },
      }),
      'Cadastrou assinatura manual do escritório',
    );
  };

  const handleRunReceiptAction = async (mode: 'preview' | 'download') => {
    setBusyMode(mode);
    try {
      const finalized = await finalizeSettlementReceiptWithSignatures({
        state,
        ctx: context,
        selection,
        hostedCerts,
        signingUser,
        isInternalOfficeUser,
      });

      const signParts: string[] = [];
      if (finalized.signedManually) {
        signParts.push(
          finalized.manualSignatureSource === 'user' && finalized.manualSignerName
            ? `assinatura manual individual (${finalized.manualSignerName})`
            : 'assinatura manual',
        );
        if (finalized.manualSignatureSource && onRecordDocumentSigningAudit) {
          onRecordDocumentSigningAudit({
            documentLabel: `Recibo nº ${context.receiptNumber}`,
            signatureSource: finalized.manualSignatureSource,
            signerName: finalized.manualSignerName,
            companyId: company?.id,
            companyName: company?.nome || issuerLabel,
          });
        }
      }
      if (finalized.signedDigitally) signParts.push('certificado digital A1');
      if (finalized.digitalWarning) {
        onNotify(finalized.digitalWarning, true);
      }

      if (signParts.length > 0) {
        setLastSignedPdf({
          blob: finalized.blob,
          filename: finalized.filename,
          label: signParts.join(' + '),
        });
      }

      if (mode === 'preview' && onPreviewFile) {
        onPreviewFile({
          mode: 'preview',
          name: finalized.filename,
          url: '',
          blob: finalized.blob,
        });
      } else {
        await triggerDownload(finalized.filename, finalized.blob);
        onNotify(
          signParts.length
            ? `Recibo ${context.receiptNumber} baixado com ${signParts.join(' + ')}.`
            : `Recibo ${context.receiptNumber} baixado em PDF.`,
          true,
        );
      }
    } catch {
      onNotify('Não foi possível gerar o PDF do recibo.');
    } finally {
      setBusyMode(null);
    }
  };

  const handleOpenAdvancedSigner = async () => {
    setBusyMode('signer');
    try {
      const basePdf = await generateSettlementReceiptPdf(state, context);
      const bytes = await blobToUint8Array(basePdf.blob);
      setSignerTarget({
        documentName: basePdf.filename,
        contractRef: `REC-${context.receiptNumber}`,
        contractTitle: `${isPayment ? 'Recibo de Pagamento' : 'Recibo'} nº ${context.receiptNumber} — ${context.description}`,
        clientId: company?.id,
        clientName: company?.nome || issuerLabel,
        client: company,
        pdfBytes: bytes,
      });
    } catch {
      onNotify('Não foi possível preparar o recibo para assinatura avançada.');
    } finally {
      setBusyMode(null);
    }
  };

  const handleAdvancedSigned = async (result: DocumentSignatureCompletionPayload) => {
    setLastSignedPdf({
      blob: result.signedPdfBlob,
      filename: result.signedFileName,
      label: `Certificado Digital ${result.method.toUpperCase()} (${result.auditRecord.protocolo})`,
    });
    if (onUpdateState) {
      onUpdateState(
        (prev) => ({
          ...prev,
          signedDocuments: [result.logItem, ...(prev.signedDocuments || [])],
        }),
        `Assinou recibo ${context.receiptNumber} via ${result.method.toUpperCase()} (${result.auditRecord.protocolo})`,
      );
    }
    setSignerTarget(null);
    onNotify(
      `Recibo ${context.receiptNumber} assinado digitalmente (${result.method.toUpperCase()}). Você já pode visualizar ou baixar o PDF assinado.`,
      true,
    );
  };

  return (
    <>
      <Modal
        open={open}
        title={
          justSettled
            ? `Baixa confirmada — Recibo nº ${context.receiptNumber}`
            : `${isPayment ? 'Recibo de Pagamento' : 'Recibo'} nº ${context.receiptNumber}`
        }
        onClose={onClose}
        maxWidthClass={autoShowInlinePdf ? 'max-w-3xl' : 'max-w-xl'}
      >
        <div data-testid="settlement-receipt-modal" className="space-y-4">
          {justSettled && (
            <div className="flex items-start gap-2.5 rounded-xl border border-emerald-200 dark:border-emerald-500/30 bg-emerald-50/80 dark:bg-emerald-500/10 px-3.5 py-2.5 text-xs text-emerald-900 dark:text-emerald-200">
              <CheckCircle2 className="h-4 w-4 text-emerald-600 dark:text-emerald-400 shrink-0 mt-0.5" aria-hidden="true" />
              <div>
                <span className="font-bold">Baixa registrada com sucesso.</span>{' '}
                Você pode visualizar, assinar e baixar o recibo agora mesmo ou a qualquer momento na lista de contas.
              </div>
            </div>
          )}

          {/* Structured Receipt Summary (flat surface, tabular figures, zero nested cards) */}
          <div className="rounded-xl border border-slate-200 dark:border-[#22314D] bg-slate-50/80 dark:bg-[#0A1424] p-4 space-y-2.5 text-xs">
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <div className="text-[11px] font-bold uppercase tracking-wider text-teal-700 dark:text-teal-300">
                  {isPayment ? 'Recibo de Pagamento' : 'Recibo de Recebimento'} · Nº {context.receiptNumber}
                </div>
                <div className="mt-0.5 text-sm font-extrabold text-slate-900 dark:text-white truncate">
                  {context.description}
                </div>
              </div>
              <div className="text-right shrink-0">
                <div className="text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                  Valor baixado
                </div>
                <div
                  data-testid="settlement-receipt-amount"
                  className="text-base font-extrabold font-mono-num tabular-nums text-emerald-700 dark:text-emerald-400"
                >
                  {brl(context.amount)}
                </div>
              </div>
            </div>

            <div className="pt-2 border-t border-slate-200/80 dark:border-[#1E304F] grid grid-cols-1 sm:grid-cols-2 gap-x-4 gap-y-1 text-slate-600 dark:text-slate-300">
              <div>
                <span className="text-slate-500 dark:text-slate-400">
                  {isPayment ? 'Empresa pagadora: ' : 'Emissor: '}
                </span>
                <strong className="text-slate-900 dark:text-white">{issuerLabel}</strong>
              </div>
              <div>
                <span className="text-slate-500 dark:text-slate-400">
                  {isPayment ? 'Beneficiário: ' : 'Pagador: '}
                </span>
                <strong className="text-slate-900 dark:text-white">{context.counterpartyName}</strong>
              </div>
              <div className="font-mono-num tabular-nums">
                <span className="text-slate-500 dark:text-slate-400">Data da baixa: </span>
                <strong className="text-slate-900 dark:text-white">{formatDate(context.date)}</strong>
              </div>
              <div>
                <span className="text-slate-500 dark:text-slate-400">Forma: </span>
                <strong className="text-slate-900 dark:text-white">{context.forma}</strong>
              </div>
              {context.settledBy && (
                <div
                  className="sm:col-span-2 mt-1 pt-2 border-t border-slate-200/80 dark:border-[#1E304F] flex flex-wrap items-center justify-between gap-2"
                  data-testid="settlement-receipt-settled-by"
                >
                  <span className="inline-flex items-center gap-1.5 text-slate-600 dark:text-slate-300">
                    <UserCheck className="h-3.5 w-3.5 text-[#0E7A54] dark:text-[#34D399] shrink-0" aria-hidden="true" />
                    <span>Baixado por:</span>
                    <strong className="text-[#0B1F3A] dark:text-white">{context.settledBy}</strong>
                  </span>
                  <span className="font-mono-num text-[11px] text-slate-500 dark:text-slate-400">
                    Registro: {formatSettlementTimestampBr(context.settledAtIso, context.date)}
                  </span>
                </div>
              )}
            </div>

            {context.remainingAfter > 0 && (
              <div className="pt-1.5 text-[11px] font-semibold font-mono-num text-amber-700 dark:text-amber-300">
                Baixa parcial · Valor original {brl(context.originalAmount)} · Saldo restante {brl(context.remainingAfter)}
              </div>
            )}
          </div>

          {/* Inline PDF Receipt Preview (rendered via PDF.js canvas — works in iframes & all browsers without auto-download) */}
          {autoShowInlinePdf && (
            <div
              data-testid="settlement-receipt-inline-pdf"
              className="rounded-xl border border-slate-200 dark:border-[#22314D] bg-white dark:bg-[#081224] overflow-hidden"
            >
              <div className="px-3.5 py-2 border-b border-slate-200/80 dark:border-[#1E304F] bg-slate-50 dark:bg-[#0B182E] flex items-center justify-between gap-2 text-xs">
                <span className="inline-flex items-center gap-1.5 font-bold text-[#0B1F3A] dark:text-slate-100">
                  <FileText className="h-3.5 w-3.5 text-[#C89B3C]" aria-hidden="true" />
                  Recibo em PDF — Nº {context.receiptNumber}
                </span>
                {inlinePdfPreview?.filename && (
                  <span className="text-[11px] font-mono text-slate-500 dark:text-slate-400 truncate max-w-[260px]">
                    {inlinePdfPreview.filename}
                  </span>
                )}
              </div>
              {inlinePdfLoading ? (
                <div className="h-[240px] flex items-center justify-center text-xs text-slate-500 dark:text-slate-400">
                  Gerando recibo em PDF...
                </div>
              ) : inlinePdfPreview && !inlinePdfError ? (
                <div className="p-2">
                  <PdfCanvasViewer
                    blob={inlinePdfPreview.blob}
                    zoom={1}
                    maxHeightClass="max-h-[300px] min-h-[220px]"
                    onError={setInlinePdfError}
                  />
                </div>
              ) : (
                <div className="h-[120px] flex items-center justify-center text-xs text-slate-500 dark:text-slate-400 px-4 text-center">
                  {inlinePdfError ||
                    'Use os botões abaixo para visualizar em tela cheia ou baixar o recibo em PDF.'}
                </div>
              )}
            </div>
          )}

          {/* Signature Options Panel (Manual signature image + Automatic A1 Certificate) */}
          <DocumentSigningOptionsPanel
            company={company}
            provider={state.config.prest}
            value={selection}
            onChange={setSelection}
            onQuickSaveManualSignature={onUpdateState ? handleQuickSaveManualSignature : undefined}
            onCertificatesLoaded={setHostedCerts}
            title="Assinar recibo (Manual ou Certificado Digital A1)"
            compact
            testIdPrefix="settlement-receipt-sign"
            onNotify={onNotify}
          />

          {lastSignedPdf && (
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-teal-200 dark:border-teal-500/35 bg-teal-50/70 dark:bg-teal-500/10 px-3.5 py-2.5 text-xs">
              <div className="flex items-center gap-2 min-w-0 text-teal-900 dark:text-teal-200">
                <ShieldCheck className="h-4 w-4 text-teal-600 dark:text-teal-400 shrink-0" aria-hidden="true" />
                <span className="truncate font-semibold">
                  Assinado: {lastSignedPdf.label}
                </span>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                {onPreviewFile && (
                  <button
                    type="button"
                    onClick={() =>
                      onPreviewFile({
                        mode: 'preview',
                        name: lastSignedPdf.filename,
                        url: '',
                        blob: lastSignedPdf.blob,
                      })
                    }
                    className="font-bold text-teal-800 dark:text-teal-200 hover:underline cursor-pointer whitespace-nowrap"
                  >
                    Visualizar assinado
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => void triggerDownload(lastSignedPdf.filename, lastSignedPdf.blob)}
                  className="font-bold text-teal-800 dark:text-teal-200 hover:underline cursor-pointer whitespace-nowrap"
                >
                  Baixar assinado
                </button>
              </div>
            </div>
          )}

          {/* Action Buttons: Visualizar | Assinar A1/A3 | Baixar PDF | Concluir */}
          <div className="flex flex-wrap items-center justify-between gap-2 pt-3 border-t border-slate-200 dark:border-[#22314D]">
            <button
              type="button"
              disabled={busyMode !== null}
              data-testid="settlement-receipt-advanced-sign-btn"
              onClick={() => void handleOpenAdvancedSigner()}
              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 dark:border-[#2A3E61] bg-white dark:bg-[#111F36] px-3 py-2 text-xs font-bold text-slate-800 dark:text-slate-100 hover:bg-slate-50 dark:hover:bg-[#172845] transition cursor-pointer whitespace-nowrap disabled:opacity-50"
            >
              <FileSignature className="h-3.5 w-3.5 text-teal-600 dark:text-teal-400" aria-hidden="true" />
              <span>{busyMode === 'signer' ? 'Preparando...' : 'Assinar A1 / A3'}</span>
            </button>

            <div className="flex flex-wrap items-center gap-2">
              {onPreviewFile && (
                <button
                  type="button"
                  disabled={busyMode !== null}
                  data-testid="settlement-receipt-preview-btn"
                  onClick={() => void handleRunReceiptAction('preview')}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-teal-600/30 dark:border-teal-400/35 bg-teal-50 dark:bg-teal-500/15 px-3.5 py-2 text-xs font-bold text-teal-800 dark:text-teal-200 hover:bg-teal-100 dark:hover:bg-teal-500/25 transition cursor-pointer whitespace-nowrap disabled:opacity-50"
                >
                  <Eye className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>{busyMode === 'preview' ? 'Gerando...' : 'Visualizar recibo'}</span>
                </button>
              )}

              <button
                type="button"
                disabled={busyMode !== null}
                data-testid="settlement-receipt-download-btn"
                onClick={() => void handleRunReceiptAction('download')}
                className="inline-flex items-center gap-1.5 rounded-xl bg-slate-900 dark:bg-[#D4A437] text-white dark:text-[#1A1305] px-4 py-2 text-xs font-extrabold hover:brightness-110 transition cursor-pointer whitespace-nowrap disabled:opacity-50"
              >
                <Download className="h-3.5 w-3.5" aria-hidden="true" />
                <span>{busyMode === 'download' ? 'Gerando PDF...' : 'Baixar PDF'}</span>
              </button>

              <button
                type="button"
                data-testid="settlement-receipt-close-btn"
                onClick={onClose}
                className="rounded-xl border border-slate-200 dark:border-[#22314D] px-3.5 py-2 text-xs font-bold text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white cursor-pointer whitespace-nowrap"
              >
                Concluir
              </button>
            </div>
          </div>
        </div>
      </Modal>

      <DocumentSignerModal
        open={Boolean(signerTarget)}
        state={state}
        target={signerTarget}
        onClose={() => setSignerTarget(null)}
        onCompleted={handleAdvancedSigned}
        onSaveA3Placement={
          onUpdateState
            ? (placement: SignaturePlacement) =>
                onUpdateState(
                  (prev) => persistA3PlacementInState(prev, placement),
                  'Salvou posição padrão de assinatura A3 em recibos',
                )
            : undefined
        }
        onNotify={onNotify}
      />
    </>
  );
}

export interface SettlementConfirmationBannerProps {
  direction: 'recebimento' | 'pagamento';
  companyName: string;
  description: string;
  counterpartyName: string;
  amount: number;
  date: string;
  forma: string;
  remainingAfter?: number;
  willGenerateReceipt: boolean;
  signingLabel?: string;
  onBack: () => void;
  onConfirm: () => void;
}

export function SettlementConfirmationStep({
  direction,
  companyName,
  description,
  counterpartyName,
  amount,
  date,
  forma,
  remainingAfter = 0,
  willGenerateReceipt,
  signingLabel,
  onBack,
  onConfirm,
}: SettlementConfirmationBannerProps) {
  const isPayment = direction === 'pagamento';
  return (
    <div data-testid="settlement-confirm-step" className="space-y-4">
      <div className="rounded-xl border border-amber-300/80 dark:border-amber-500/40 bg-amber-50/80 dark:bg-amber-500/10 p-4 space-y-2">
        <div className="flex items-start gap-2.5">
          <ReceiptText className="h-5 w-5 text-amber-700 dark:text-amber-300 shrink-0 mt-0.5" aria-hidden="true" />
          <div className="space-y-1">
            <h4
              data-testid="settlement-confirm-question"
              className="text-sm font-extrabold text-slate-900 dark:text-white"
            >
              Deseja confirmar a baixa desta conta?
            </h4>
            <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
              Confira os dados abaixo antes de efetivar {isPayment ? 'o pagamento' : 'o recebimento'}. Nenhuma conta é baixada sem sua confirmação explícita.
            </p>
          </div>
        </div>
      </div>

      <dl className="divide-y divide-slate-100 dark:divide-[#1E304F] rounded-xl border border-slate-200 dark:border-[#22314D] bg-white dark:bg-[#0A1424] px-4 py-1 text-xs">
        <div className="py-2 flex items-center justify-between gap-3">
          <dt className="text-slate-500 dark:text-slate-400">Empresa</dt>
          <dd className="font-bold text-slate-900 dark:text-white text-right">{companyName}</dd>
        </div>
        <div className="py-2 flex items-center justify-between gap-3">
          <dt className="text-slate-500 dark:text-slate-400">Descrição</dt>
          <dd className="font-bold text-slate-900 dark:text-white text-right">{description}</dd>
        </div>
        <div className="py-2 flex items-center justify-between gap-3">
          <dt className="text-slate-500 dark:text-slate-400">
            {isPayment ? 'Fornecedor / Beneficiário' : 'Cliente / Pagador'}
          </dt>
          <dd className="font-semibold text-slate-800 dark:text-slate-200 text-right">
            {counterpartyName}
          </dd>
        </div>
        <div className="py-2 flex items-center justify-between gap-3">
          <dt className="text-slate-500 dark:text-slate-400">Valor da baixa</dt>
          <dd className="font-extrabold font-mono-num tabular-nums text-sm text-emerald-700 dark:text-emerald-400 whitespace-nowrap">
            {brl(amount)}
            {remainingAfter > 0 && (
              <span className="ml-1.5 text-[11px] font-semibold text-amber-700 dark:text-amber-300">
                (restará {brl(remainingAfter)})
              </span>
            )}
          </dd>
        </div>
        <div className="py-2 flex items-center justify-between gap-3">
          <dt className="text-slate-500 dark:text-slate-400">Data e forma</dt>
          <dd className="font-mono-num tabular-nums font-semibold text-slate-800 dark:text-slate-200 whitespace-nowrap">
            {formatDate(date)} · {forma}
          </dd>
        </div>
        <div className="py-2 flex items-center justify-between gap-3">
          <dt className="text-slate-500 dark:text-slate-400">Recibo</dt>
          <dd className="font-semibold text-teal-700 dark:text-teal-300 text-right">
            {willGenerateReceipt
              ? signingLabel
                ? `Gerar recibo (${signingLabel})`
                : 'Gerar recibo para visualizar e assinar'
              : 'Somente baixar (recibo disponível depois na linha)'}
          </dd>
        </div>
      </dl>

      <div className="flex justify-end gap-2 pt-2">
        <button
          type="button"
          data-testid="settlement-confirm-back-btn"
          onClick={onBack}
          className="px-4 py-2 text-xs font-bold rounded-xl border border-slate-200 dark:border-[#22314D] bg-slate-100 dark:bg-[#17263F] text-slate-800 dark:text-slate-100 cursor-pointer whitespace-nowrap"
        >
          Voltar
        </button>
        <button
          type="button"
          data-testid="settlement-confirm-submit-btn"
          onClick={onConfirm}
          className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-extrabold rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white transition cursor-pointer whitespace-nowrap"
        >
          <CheckCircle2 className="h-4 w-4" aria-hidden="true" />
          <span>Sim, confirmar baixa</span>
        </button>
      </div>
    </div>
  );
}
