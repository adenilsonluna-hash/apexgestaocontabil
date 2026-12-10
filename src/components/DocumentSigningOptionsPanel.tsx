import { ChangeEvent, useEffect, useId, useMemo, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  FileSignature,
  PenTool,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  Upload,
} from 'lucide-react';
import { Client, HostedA1CertificateMeta, ProviderConfig } from '../types/apex';
import {
  DocumentSigningSelection,
  matchCompanyA1Certificate,
  readImageFileAsPngDataUrl,
  resolveCompanyManualSignature,
  ResolvedManualSignature,
} from '../utils/documentSignaturePipeline';
import {
  CERTIFICATES_UPDATED_EVENT,
  listHostedA1Certificates,
} from '../utils/pdfSignatureStamp';
import {
  formatCertificateDateBr,
  formatCertificateSituationLabel,
  getCertificateSituationCategory,
  validateA1Certificate,
} from '../utils/certificateValidity';
import { useMatchedSignatureUrl } from '../hooks/useMatchedSignatureUrl';
import { Modal } from './Modal';

export interface DocumentSigningOptionsPanelProps {
  company?: Client | null;
  provider?: ProviderConfig | null;
  value: DocumentSigningSelection;
  onChange: (next: DocumentSigningSelection) => void;
  onQuickSaveManualSignature?: (imageUrl: string) => void;
  onCertificatesLoaded?: (certs: HostedA1CertificateMeta[]) => void;
  title?: string;
  compact?: boolean;
  testIdPrefix?: string;
  onNotify?: (msg: string, isOk?: boolean) => void;
}

export function DocumentSigningOptionsPanel({
  company,
  provider,
  value,
  onChange,
  onQuickSaveManualSignature,
  onCertificatesLoaded,
  title = 'Assinatura ao finalizar o documento',
  compact = false,
  testIdPrefix = 'doc-signing',
  onNotify,
}: DocumentSigningOptionsPanelProps) {
  const quickUploadId = useId();
  const [certs, setCerts] = useState<HostedA1CertificateMeta[]>([]);
  const [loadingCerts, setLoadingCerts] = useState(false);
  const [localSignatureUrl, setLocalSignatureUrl] = useState<string | undefined>(undefined);
  const [uploadingQuick, setUploadingQuick] = useState(false);

  const manualSignature: ResolvedManualSignature | null = useMemo(() => {
    if (localSignatureUrl) {
      return {
        imageUrl: localSignatureUrl,
        signerName:
          company?.assinaturaManualNome ||
          company?.nome ||
          provider?.assinaturaManualNome ||
          provider?.contador ||
          provider?.nome ||
          'Responsável',
        signerDoc: company?.doc || provider?.cpf,
        source: company ? 'company' : 'office',
      };
    }
    return resolveCompanyManualSignature(company, provider);
  }, [company, provider, localSignatureUrl]);

  const matchedManualSignatureUrl = useMatchedSignatureUrl(
    manualSignature?.imageUrl,
    [255, 255, 255],
  );

  const loadCertificates = async () => {
    setLoadingCerts(true);
    try {
      const list = await listHostedA1Certificates();
      setCerts(list);
      onCertificatesLoaded?.(list);
    } catch {
      setCerts([]);
      onCertificatesLoaded?.([]);
    } finally {
      setLoadingCerts(false);
    }
  };

  useEffect(() => {
    void loadCertificates();
    const onUpdated = () => void loadCertificates();
    window.addEventListener(CERTIFICATES_UPDATED_EVENT, onUpdated);
    return () => window.removeEventListener(CERTIFICATES_UPDATED_EVENT, onUpdated);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const matchedCert = useMemo(
    () =>
      matchCompanyA1Certificate(certs, {
        id: company?.id,
        nome: company?.nome || provider?.nome,
        doc: company?.doc || provider?.cpf,
      }),
    [certs, company?.id, company?.nome, company?.doc, provider?.nome, provider?.cpf],
  );

  // Auto-select matched certificate when certificates arrive or active company changes
  useEffect(() => {
    if (!certs.length) return;
    const exists = certs.some((c) => c.id === value.certificateId);
    if ((!exists || matchedCert.matchReason === 'company' || matchedCert.matchReason === 'document') && matchedCert.certificate) {
      if (value.certificateId !== matchedCert.certificate.id) {
        onChange({ ...value, certificateId: matchedCert.certificate.id });
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [certs, matchedCert.certificate?.id]);

  const selectedCert = useMemo(
    () => certs.find((c) => c.id === value.certificateId) || matchedCert.certificate,
    [certs, value.certificateId, matchedCert.certificate],
  );

  const selectedCertValidity = useMemo(
    () => (selectedCert ? validateA1Certificate(selectedCert) : null),
    [selectedCert],
  );
  const selectedSituation = selectedCertValidity
    ? getCertificateSituationCategory(selectedCertValidity)
    : null;

  const handleQuickUpload = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    if (!file.type.startsWith('image/')) {
      onNotify?.('Selecione uma imagem PNG, JPG ou WebP da assinatura.');
      return;
    }
    setUploadingQuick(true);
    try {
      const pngDataUrl = await readImageFileAsPngDataUrl(file);
      setLocalSignatureUrl(pngDataUrl);
      onQuickSaveManualSignature?.(pngDataUrl);
      onChange({ ...value, useManualSignature: true });
      onNotify?.('Assinatura manual carregada e pronta para aplicação no PDF.', true);
    } catch (err) {
      onNotify?.(
        err instanceof Error ? err.message : 'Não foi possível ler a imagem da assinatura.',
      );
    } finally {
      setUploadingQuick(false);
    }
  };

  return (
    <div
      data-testid={`${testIdPrefix}-panel`}
      className={`rounded-xl border border-[#DCE5F2] dark:border-[#22314D] bg-[#FAFBFD] dark:bg-[#0D1A2E] ${
        compact ? 'p-3 space-y-2.5' : 'p-3.5 space-y-3'
      }`}
    >
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          <FileSignature className="h-4 w-4 text-[#8C6A12] dark:text-[#D4A437] shrink-0" />
          <span className="text-xs font-extrabold text-[#0B1F40] dark:text-[#F1F3F8] truncate">
            {title}
          </span>
        </div>
        <button
          type="button"
          onClick={() => void loadCertificates()}
          title="Atualizar certificados digitais cadastrados"
          className="inline-flex items-center gap-1 rounded-md border border-[#E0E4EC] dark:border-[#22314D] bg-white dark:bg-[#111F36] px-2 py-1 text-[10px] font-bold text-[#4B5A73] dark:text-[#B3BFD3] hover:text-[#0B1F40] dark:hover:text-white cursor-pointer"
        >
          <RefreshCw className={`h-3 w-3 ${loadingCerts ? 'animate-spin' : ''}`} />
          <span className="hidden sm:inline">Atualizar</span>
        </button>
      </div>

      <div className="grid grid-cols-1 gap-2">
        {/* Option 1: Manual signature checkbox */}
        <div
          className={`rounded-lg border px-3 py-2.5 transition ${
            value.useManualSignature
              ? 'border-[#0B1F40] dark:border-[#D4A437] bg-white dark:bg-[#111F36]'
              : 'border-[#E0E4EC] dark:border-[#22314D] bg-white/70 dark:bg-[#111F36]/60'
          }`}
        >
          <label className="flex items-start gap-2.5 cursor-pointer select-none">
            <input
              type="checkbox"
              data-testid={`${testIdPrefix}-checkbox-manual`}
              checked={value.useManualSignature}
              onChange={(e) =>
                onChange({ ...value, useManualSignature: e.target.checked })
              }
              className="mt-0.5 h-4 w-4 rounded accent-[#0B1F40] dark:accent-[#D4A437] cursor-pointer shrink-0"
            />
            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-1.5 text-xs font-bold text-[#0B1F40] dark:text-[#F1F3F8]">
                <PenTool className="h-3.5 w-3.5 text-[#8C6A12] dark:text-[#D4A437] shrink-0" />
                <span>Assinar com assinatura manual (imagem da empresa)</span>
              </div>
              <p className="text-[11px] text-[#4B5A73] dark:text-[#9EB0CC] mt-0.5">
                {manualSignature
                  ? `Imagem pronta (${manualSignature.source === 'company' ? 'cadastro da empresa' : 'cadastro do escritório'}) — ${manualSignature.signerName}.`
                  : 'Nenhuma imagem cadastrada ainda para esta empresa. Você pode subir agora ou no cadastro da empresa.'}
              </p>
            </div>
          </label>

          {value.useManualSignature && (
            <div className="mt-2.5 pl-6 flex flex-wrap items-center justify-between gap-2">
              {manualSignature ? (
                <div className="flex items-center gap-3 rounded-lg bg-white px-3 py-2 shadow-[inset_0_0_0_1px_rgba(226,232,240,0.8)]">
                  <div className="flex flex-col items-center justify-center min-w-[110px]">
                    <img
                      src={matchedManualSignatureUrl || manualSignature.imageUrl}
                      alt="Assinatura manual"
                      className="h-9 max-w-[130px] object-contain mx-auto border-0 shadow-none bg-transparent mix-blend-multiply"
                    />
                    <div className="w-full border-t border-[#334155]/50 mt-0.5" />
                  </div>
                  <span className="text-[10px] font-bold text-[#0E7A4F] inline-flex items-center gap-1">
                    <CheckCircle2 className="h-3 w-3 shrink-0" />
                    Centralizada e sem borda no PDF
                  </span>
                </div>
              ) : (
                <span className="text-[11px] font-semibold text-[#B45309] dark:text-[#FBBF24]">
                  Suba a imagem da assinatura abaixo para estampar no documento:
                </span>
              )}

              <label
                htmlFor={quickUploadId}
                className={`inline-flex items-center gap-1.5 rounded-lg border border-[#CBD5E1] dark:border-[#2A3E61] bg-[#F8FAFD] dark:bg-[#0D1A2E] px-2.5 py-1 text-[11px] font-bold text-[#0B1F40] dark:text-[#F1F3F8] hover:border-[#0B1F40] dark:hover:border-[#D4A437] ${
                  uploadingQuick ? 'opacity-50 pointer-events-none' : 'cursor-pointer'
                }`}
              >
                <Upload className="h-3 w-3" />
                <span>
                  {uploadingQuick
                    ? 'Enviando...'
                    : manualSignature
                      ? 'Trocar imagem'
                      : 'Subir assinatura agora'}
                </span>
                <input
                  id={quickUploadId}
                  type="file"
                  accept="image/png,image/jpeg,image/webp"
                  onChange={handleQuickUpload}
                  className="sr-only"
                />
              </label>
            </div>
          )}
        </div>

        {/* Option 2: Automatic Digital Certificate A1 checkbox */}
        <div
          className={`rounded-lg border px-3 py-2.5 transition ${
            value.useDigitalCertificate
              ? selectedCertValidity && !selectedCertValidity.canSign
                ? 'border-[#D64545] bg-[#FEF2F2]/70 dark:bg-[#2A1318]'
                : 'border-[#0E7A4F] dark:border-[#34D399] bg-white dark:bg-[#111F36]'
              : 'border-[#E0E4EC] dark:border-[#22314D] bg-white/70 dark:bg-[#111F36]/60'
          }`}
        >
          <label className="flex items-start gap-2.5 cursor-pointer select-none">
            <input
              type="checkbox"
              data-testid={`${testIdPrefix}-checkbox-digital`}
              checked={value.useDigitalCertificate}
              onChange={(e) =>
                onChange({ ...value, useDigitalCertificate: e.target.checked })
              }
              className="mt-0.5 h-4 w-4 rounded accent-[#0E7A4F] cursor-pointer shrink-0"
            />
            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-1.5 text-xs font-bold text-[#0B1F40] dark:text-[#F1F3F8]">
                <ShieldCheck className="h-3.5 w-3.5 text-[#0E7A4F] dark:text-[#34D399] shrink-0" />
                <span>Assinar automaticamente com Certificado Digital A1</span>
              </div>
              <p className="text-[11px] text-[#4B5A73] dark:text-[#9EB0CC] mt-0.5">
                {loadingCerts
                  ? 'Consultando certificado digital A1 salvo...'
                  : selectedCert && selectedCertValidity
                    ? `${selectedCert.subjectCn || selectedCert.label} · ${selectedCert.issuerCn} · Validade ${formatCertificateDateBr(selectedCert.validToIso)} · ${formatCertificateSituationLabel(selectedCertValidity)}`
                    : 'Utiliza diretamente o certificado A1 salvo no sistema, sem novo upload ou senha.'}
              </p>
            </div>
          </label>

          {value.useDigitalCertificate && (
            <div className="mt-2.5 pl-6 space-y-2">
              {certs.length > 0 ? (
                <div className="space-y-1.5">
                  <label className="block text-[11px] font-bold text-[#4B5A73] dark:text-[#B3BFD3]">
                    Certificado Digital A1 pronto para assinatura automática
                    <select
                      data-testid={`${testIdPrefix}-cert-select`}
                      value={selectedCert?.id || ''}
                      onChange={(e) =>
                        onChange({ ...value, certificateId: e.target.value })
                      }
                      className="mt-1 w-full rounded-lg border border-[#E0E4EC] dark:border-[#22314D] bg-[#F4F6FA] dark:bg-[#0A1424] px-2.5 py-1.5 text-xs font-semibold text-[#0B1F40] dark:text-[#F1F3F8]"
                    >
                      {certs.map((cert) => {
                        const rep = validateA1Certificate(cert);
                        return (
                          <option key={cert.id} value={cert.id}>
                            {cert.label || cert.subjectCn}
                            {cert.documentNumber ? ` (${cert.documentNumber})` : ''}
                            {cert.isDefault ? ' — Padrão' : ''}
                            {` [${formatCertificateSituationLabel(rep)}]`}
                          </option>
                        );
                      })}
                    </select>
                  </label>

                  {(matchedCert.matchReason === 'company' || matchedCert.matchReason === 'document') && (
                    <div className="text-[10px] font-bold text-[#0E7A4F] dark:text-[#34D399]">
                      Certificado vinculado automaticamente à empresa (sem necessidade de nova configuração).
                    </div>
                  )}

                  {selectedCertValidity && !selectedCertValidity.canSign && (
                    <div
                      role="alert"
                      className="rounded-lg border border-[#D64545]/50 bg-[#FEF2F2] dark:bg-[#2B1216] px-2.5 py-2 text-[11px] font-semibold text-[#B03A2E] dark:text-[#FCA5A5] flex items-start gap-1.5"
                    >
                      <ShieldAlert className="h-3.5 w-3.5 shrink-0 mt-0.5" />
                      <span>
                        {selectedCertValidity.message} Substitua o certificado em{' '}
                        <strong>Central de Soluções → Assinatura Digital</strong>.
                      </span>
                    </div>
                  )}

                  {selectedCertValidity && selectedSituation === 'proximo_vencimento' && (
                    <div className="rounded-lg border border-[#D4A437]/50 bg-[#FFFBEB] dark:bg-[#261D0B] px-2.5 py-1.5 text-[11px] font-semibold text-[#9A6700] dark:text-[#F4CA64] flex items-start gap-1.5">
                      <AlertTriangle className="h-3.5 w-3.5 shrink-0 mt-0.5" />
                      <span>{selectedCertValidity.message}</span>
                    </div>
                  )}
                </div>
              ) : (
                <div className="rounded-lg border border-[#F59E0B]/35 bg-[#FFFBEB] dark:bg-[#292111] px-2.5 py-2 text-[11px] text-[#92400E] dark:text-[#FCD34D]">
                  Nenhum certificado <strong>A1 (.pfx / .p12)</strong> configurado ainda. Cadastre uma única vez em{' '}
                  <strong>Central de Soluções → Assinatura Digital</strong> (ou{' '}
                  <strong>Configurações → Certificados A1 / A3</strong>) para habilitar assinaturas automáticas em todo o sistema.
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

interface DocumentFinalizeSignModalProps {
  open: boolean;
  onClose: () => void;
  documentTitle: string;
  documentSubtitle?: string;
  actionLabel: string;
  busy?: boolean;
  company?: Client | null;
  provider?: ProviderConfig | null;
  selection: DocumentSigningSelection;
  onSelectionChange: (next: DocumentSigningSelection) => void;
  onQuickSaveManualSignature?: (imageUrl: string) => void;
  onCertificatesLoaded?: (certs: HostedA1CertificateMeta[]) => void;
  onConfirm: () => void;
  onNotify?: (msg: string, isOk?: boolean) => void;
}

export function DocumentFinalizeSignModal({
  open,
  onClose,
  documentTitle,
  documentSubtitle,
  actionLabel,
  busy = false,
  company,
  provider,
  selection,
  onSelectionChange,
  onQuickSaveManualSignature,
  onCertificatesLoaded,
  onConfirm,
  onNotify,
}: DocumentFinalizeSignModalProps) {
  return (
    <Modal
      open={open}
      onClose={onClose}
      title={`Finalizar e Assinar — ${documentTitle}`}
      maxWidthClass="max-w-lg"
    >
      <div className="space-y-4">
        {documentSubtitle && (
          <p className="text-xs text-[#4B5A73] dark:text-[#B3BFD3] leading-relaxed">
            {documentSubtitle}
          </p>
        )}

        <DocumentSigningOptionsPanel
          company={company}
          provider={provider}
          value={selection}
          onChange={onSelectionChange}
          onQuickSaveManualSignature={onQuickSaveManualSignature}
          onCertificatesLoaded={onCertificatesLoaded}
          testIdPrefix="finalize-sign-modal"
          onNotify={onNotify}
        />

        <div className="flex justify-end gap-2 pt-2 border-t border-[#E0E4EC] dark:border-[#22314D]">
          <button
            type="button"
            disabled={busy}
            onClick={onClose}
            className="rounded-xl border border-[#E0E4EC] dark:border-[#22314D] px-4 py-2 text-xs font-bold text-[#4B5A73] dark:text-[#B3BFD3] cursor-pointer disabled:opacity-50"
          >
            Cancelar
          </button>
          <button
            type="button"
            disabled={busy}
            data-testid="finalize-sign-confirm-btn"
            onClick={onConfirm}
            className="inline-flex items-center gap-1.5 rounded-xl bg-[#0B1F40] dark:bg-[#D4A437] text-white dark:text-[#1A1305] px-5 py-2 text-xs font-bold hover:brightness-110 transition cursor-pointer disabled:opacity-60"
          >
            <FileSignature className="h-3.5 w-3.5" />
            <span>{busy ? 'Assinando e gerando PDF...' : actionLabel}</span>
          </button>
        </div>
      </div>
    </Modal>
  );
}
