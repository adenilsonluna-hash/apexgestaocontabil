import { ChangeEvent, FormEvent, useEffect, useState } from 'react';
import {
  CheckCircle2,
  Clock,
  Download,
  FileCheck2,
  Globe,
  KeyRound,
  MapPin,
  RefreshCw,
  ShieldCheck,
  Sparkles,
  Upload,
  Usb,
} from 'lucide-react';
import {
  AppState,
  Client,
  DigitalSignatureAuditRecord,
  HostedA1CertificateMeta,
  SignaturePlacement,
  SignedDocumentLogItem,
} from '../types/apex';
import { formatCpfOrCnpj } from '../utils/brDocuments';
import {
  computeContractSignatureHash,
  fetchSignerNetworkMeta,
  formatSignatureTimestampBr,
  generateSignatureProtocol,
  generateSignatureToken,
  SignerNetworkMeta,
} from '../utils/digitalSignature';
import { generateDigitalSignatureAuditPdf } from '../utils/digitalSignaturePdf';
import { uid } from '../utils/format';
import {
  arePlacementsEqual,
  computeExactPdfCoordinates,
  DEFAULT_A4_PAGE_DIMS_PT,
  formatSavedPlacementSummary,
  PdfPageDimensionsPt,
} from '../utils/a3PlacementCoords';
import {
  validateA1Certificate,
  validateA3Certificate,
} from '../utils/certificateValidity';
import {
  clampSignaturePlacement,
  createDemoHostedA1Certificate,
  listHostedA1Certificates,
  LocalA3BridgeProbe,
  probeLocalA3Agent,
  recordA3CertificateAuditLog,
  SIGNATURE_STAMP_SIZES,
  signPdfWithHostedA1Api,
  uploadHostedA1Certificate,
  validateHostedA1CertificateApi,
} from '../utils/pdfSignatureStamp';
import { triggerDownload } from '../utils/storage';
import { CertificateValidityAlert } from './CertificateValidityAlert';
import { Modal } from './Modal';
import { PdfSignaturePlacementCanvas } from './PdfSignaturePlacementCanvas';

export interface DocumentSignerTarget {
  sourceDocId?: string;
  documentName: string;
  contractRef?: string;
  contractTitle?: string;
  clientId?: string;
  clientName?: string;
  client?: Client;
  pdfBytes?: Uint8Array | null;
  resolvePdfBytes?: () => Promise<Uint8Array>;
  existingSignature?: DigitalSignatureAuditRecord;
}

export interface DocumentSignatureCompletionPayload {
  method: 'a1' | 'a3';
  signedPdfBlob: Blob;
  signedFileName: string;
  auditPdfBlob: Blob;
  auditFileName: string;
  auditRecord: DigitalSignatureAuditRecord;
  logItem: SignedDocumentLogItem;
}

interface DocumentSignerModalProps {
  open: boolean;
  state: AppState;
  target: DocumentSignerTarget | null;
  initialMode?: 'a1' | 'a3';
  onClose: () => void;
  onCompleted: (result: DocumentSignatureCompletionPayload) => Promise<void> | void;
  onSaveA3Placement?: (placement: SignaturePlacement) => void;
  onNotify: (msg: string, isOk?: boolean) => void;
}

const buildSignedFilename = (originalName: string, method: 'a1' | 'a3'): string => {
  const clean = (originalName || 'documento.pdf').replace(/\.pdf$/i, '');
  const suffix = method === 'a1' ? 'Assinado-A1' : 'Assinado-A3';
  if (clean.endsWith(suffix)) return `${clean}.pdf`;
  return `${clean}-${suffix}.pdf`;
};

export function DocumentSignerModal({
  open,
  state,
  target,
  initialMode = 'a1',
  onClose,
  onCompleted,
  onSaveA3Placement,
  onNotify,
}: DocumentSignerModalProps) {
  const [mode, setMode] = useState<'a1' | 'a3'>(initialMode);
  const [pdfBytes, setPdfBytes] = useState<Uint8Array | null>(null);
  const [loadingPdf, setLoadingPdf] = useState(false);
  const [totalPages, setTotalPages] = useState(1);

  // Hosted A1 state
  const [a1Certs, setA1Certs] = useState<HostedA1CertificateMeta[]>([]);
  const [selectedA1Id, setSelectedA1Id] = useState<string>('');
  const [loadingA1, setLoadingA1] = useState(false);
  const [showA1PlacementPicker, setShowA1PlacementPicker] = useState(false);

  // Inline quick-host A1 if none hosted yet
  const [quickPfxFile, setQuickPfxFile] = useState<File | null>(null);
  const [quickPfxPass, setQuickPfxPass] = useState('');
  const [quickHosting, setQuickHosting] = useState(false);

  // A3 state
  const savedA3 = state.config.a3Preferences;
  const [a3Provider, setA3Provider] = useState<'token_usb_pkcs11' | 'assinador_serpro' | 'gov_br_externo'>(
    savedA3?.defaultProvider || 'token_usb_pkcs11',
  );
  const [a3TokenLabel, setA3TokenLabel] = useState(
    savedA3?.defaultTokenLabel || 'Token USB / Cartão Inteligente ICP-Brasil A3',
  );
  const [a3SignerName, setA3SignerName] = useState(
    savedA3?.defaultSignerName || state.config.prest.contador || '',
  );
  const [a3SignerDoc, setA3SignerDoc] = useState(
    savedA3?.defaultSignerDoc || state.config.prest.cpf || '',
  );
  const [a3ValidTo, setA3ValidTo] = useState(savedA3?.defaultValidTo || '');
  const [a3Probe, setA3Probe] = useState<LocalA3BridgeProbe | null>(null);
  const [probingA3, setProbingA3] = useState(false);
  const [externalSignedFile, setExternalSignedFile] = useState<File | null>(null);

  // Shared placement + saved A3 coordinates + network metadata
  const defaultStamp =
    SIGNATURE_STAMP_SIZES.find((s) => s.id === (savedA3?.defaultStampSize || 'padrao')) ||
    SIGNATURE_STAMP_SIZES[1];
  const initialPlacement: SignaturePlacement = savedA3?.savedPlacement
    ? { ...savedA3.savedPlacement }
    : {
        page: 1,
        xPercent: 57,
        yPercent: 83,
        widthPercent: defaultStamp.widthPercent,
        heightPercent: defaultStamp.heightPercent,
      };
  const [placement, setPlacement] = useState<SignaturePlacement>(initialPlacement);
  const [savedA3Placement, setSavedA3Placement] = useState<SignaturePlacement | null>(null);
  const [pageDims, setPageDims] = useState<PdfPageDimensionsPt>(DEFAULT_A4_PAGE_DIMS_PT);
  const [netMeta, setNetMeta] = useState<SignerNetworkMeta | null>(null);
  const [signing, setSigning] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');

  const loadHostedCerts = async () => {
    setLoadingA1(true);
    try {
      const list = await listHostedA1Certificates();
      setA1Certs(list);
      const def = list.find((c) => c.isDefault) || list[0];
      setSelectedA1Id(def?.id || '');
    } finally {
      setLoadingA1(false);
    }
  };

  useEffect(() => {
    if (!open || !target) return;
    setMode(initialMode);
    setErrorMsg('');
    setShowA1PlacementPicker(false);
    setExternalSignedFile(null);
    setSavedA3Placement(null);
    setPlacement(
      savedA3?.savedPlacement
        ? { ...savedA3.savedPlacement }
        : {
            page: 1,
            xPercent: 57,
            yPercent: 83,
            widthPercent: defaultStamp.widthPercent,
            heightPercent: defaultStamp.heightPercent,
          },
    );
    setA3SignerName(
      savedA3?.defaultSignerName ||
        target.existingSignature?.signatarioNome ||
        state.config.prest.contador ||
        '',
    );
    setA3SignerDoc(
      savedA3?.defaultSignerDoc ||
        target.existingSignature?.signatarioDoc ||
        state.config.prest.cpf ||
        '',
    );

    void loadHostedCerts();
    void fetchSignerNetworkMeta().then(setNetMeta);

    let cancelled = false;
    const resolveDoc = async () => {
      setLoadingPdf(true);
      try {
        let bytes: Uint8Array | null = target.pdfBytes || null;
        if (!bytes && target.resolvePdfBytes) {
          bytes = await target.resolvePdfBytes();
        }
        if (!cancelled) {
          setPdfBytes(bytes);
        }
      } catch {
        if (!cancelled) {
          setErrorMsg('Não foi possível carregar o PDF do documento para assinatura.');
        }
      } finally {
        if (!cancelled) setLoadingPdf(false);
      }
    };
    void resolveDoc();

    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    open,
    target?.sourceDocId,
    target?.documentName,
    target?.contractRef,
    target?.clientId,
    initialMode,
  ]);

  const countExistingProtocols = () =>
    (state.generatedContracts || []).filter((c) => Boolean(c.assinaturaDigital?.protocolo)).length +
    (state.m || []).filter((c) => Boolean(c.assinaturaDigital?.protocolo)).length +
    (state.signedDocuments || []).length;

  const activeA1 = a1Certs.find((c) => c.id === selectedA1Id) || a1Certs[0] || null;
  const certAlertDays = state.config.certificateAlertDays;
  const a1Validity = validateA1Certificate(activeA1, new Date(), certAlertDays);
  const a3Validity = validateA3Certificate(
    {
      signerName: a3SignerName,
      signerDoc: a3SignerDoc,
      tokenLabel: a3TokenLabel,
      provider: a3Provider,
      validFromIso: a3Probe?.certificateValidFromIso || savedA3?.defaultValidFrom,
      validToIso: a3Probe?.certificateValidToIso || a3ValidTo,
      revoked: a3Probe?.certificateRevoked,
      invalidReason: a3Probe?.certificateInvalidReason,
    },
    new Date(),
    certAlertDays,
  );

  const handleQuickHostA1 = async (e: FormEvent) => {
    e.preventDefault();
    if (!quickPfxFile || !quickPfxPass) {
      setErrorMsg('Selecione o arquivo .pfx/.p12 e informe a senha para hospedar o A1.');
      return;
    }
    setQuickHosting(true);
    setErrorMsg('');
    try {
      const hosted = await uploadHostedA1Certificate({
        file: quickPfxFile,
        password: quickPfxPass,
      });
      setQuickPfxFile(null);
      setQuickPfxPass('');
      await loadHostedCerts();
      setSelectedA1Id(hosted.id);
      onNotify(`Certificado A1 "${hosted.label}" hospedado! Agora clique em Assinar automaticamente.`, true);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Senha inválida ou arquivo A1 corrompido.');
    } finally {
      setQuickHosting(false);
    }
  };

  const handleQuickDemoA1 = async () => {
    setQuickHosting(true);
    setErrorMsg('');
    try {
      const hosted = await createDemoHostedA1Certificate({
        holderName: state.config.prest.contador || state.config.prest.nome || 'CONTADOR RESPONSAVEL',
        documentDigits: (state.config.prest.cpf || '').replace(/\D/g, ''),
      });
      await loadHostedCerts();
      setSelectedA1Id(hosted.id);
      onNotify(`Certificado A1 de homologação hospedado e pronto para assinatura automática.`, true);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Erro ao carregar A1 de homologação.');
    } finally {
      setQuickHosting(false);
    }
  };

  const handleSignWithA1Auto = async () => {
    if (!target || !pdfBytes) {
      setErrorMsg('Documento PDF ainda não está pronto para assinatura.');
      return;
    }
    if (!activeA1) {
      setErrorMsg('Hospede um certificado A1 (.pfx/.p12) antes de acionar a assinatura automática.');
      return;
    }

    const serverCheck = await validateHostedA1CertificateApi(activeA1.id);
    if (!serverCheck.canSign) {
      setErrorMsg(serverCheck.message);
      onNotify(serverCheck.message, false);
      return;
    }

    setSigning(true);
    setErrorMsg('');
    try {
      const protocolo =
        target.existingSignature?.protocolo ||
        generateSignatureProtocol(countExistingProtocols());
      const token = target.existingSignature?.token || generateSignatureToken();

      const resolvedPlacement = showA1PlacementPicker
        ? clampSignaturePlacement(placement, totalPages)
        : clampSignaturePlacement(
            {
              page: totalPages,
              xPercent: 57,
              yPercent: 83,
              widthPercent: 38,
              heightPercent: 10.5,
            },
            totalPages,
          );

      const apiRes = await signPdfWithHostedA1Api({
        certId: activeA1.id,
        pdfBytes,
        protocol: protocolo,
        placement: resolvedPlacement,
        reason: `Assinatura digital A1 — ${target.contractTitle || target.documentName}`,
        location: state.config.prest.cidade || 'Brasil',
        actorName: state.config.prest.contador || state.config.prest.nome || 'Escritório',
        companyId: target.clientId,
        companyName: target.clientName,
        documentName: target.documentName,
      });

      const signedFileName = buildSignedFilename(target.documentName, 'a1');
      const signedDocId = uid();
      const auditDocId = uid();
      const signerDisplayName =
        apiRes.certificate.subjectCn.split(':')[0].trim() || apiRes.certificate.label;

      const auditRecord: DigitalSignatureAuditRecord = {
        protocolo,
        status: 'assinado',
        metodo: 'a1',
        token,
        solicitadoEmIso: target.existingSignature?.solicitadoEmIso || apiRes.signedAtIso,
        solicitadoPor:
          target.existingSignature?.solicitadoPor || state.config.prest.contador || 'Administrador',
        signatarioNome: signerDisplayName,
        signatarioDoc: apiRes.certificate.documentNumber,
        signatarioEmail: target.existingSignature?.signatarioEmail || state.config.prest.email,
        assinadoEmIso: apiRes.signedAtIso,
        signatarioIp: apiRes.signerIp,
        userAgent: netMeta?.userAgent || navigator.userAgent.slice(0, 320),
        hashSha256: apiRes.pdfSha256Hex,
        certificadoId: apiRes.certificate.id,
        certificadoCn: apiRes.certificate.subjectCn,
        certificadoEmissor: apiRes.certificate.issuerCn,
        certificadoSerial: apiRes.certificate.serialNumber,
        certificadoValidadeAte: apiRes.certificate.validToIso,
        cmsSignatureBase64: apiRes.cmsSignatureBase64,
        placement: apiRes.placement,
        signedDocId,
        signedDocName: signedFileName,
        auditDocId,
        auditDocName: `Auditoria-Assinatura-${protocolo}.pdf`,
        consentimentoAceito: true,
      };

      const { blob: auditPdfBlob, filename: auditFileName } =
        await generateDigitalSignatureAuditPdf({
          provider: state.config.prest,
          contractRef: target.contractRef || target.documentName,
          contractTitle: target.contractTitle || target.documentName,
          clientName: target.clientName || state.config.prest.nome,
          clientDoc: target.client?.doc,
          record: auditRecord,
        });

      auditRecord.auditDocName = auditFileName;

      const logItem: SignedDocumentLogItem = {
        id: uid(),
        protocolo,
        clientId: target.clientId,
        clientName: target.clientName || state.config.prest.nome,
        sourceDocId: target.sourceDocId,
        sourceDocName: target.documentName,
        signedDocId,
        signedDocName: signedFileName,
        auditDocId,
        auditDocName: auditFileName,
        metodo: 'a1',
        signatarioNome: signerDisplayName,
        signatarioDoc: apiRes.certificate.documentNumber,
        certificadoCn: apiRes.certificate.subjectCn,
        certificadoEmissor: apiRes.certificate.issuerCn,
        certificadoSerial: apiRes.certificate.serialNumber,
        assinadoEmIso: apiRes.signedAtIso,
        signatarioIp: apiRes.signerIp,
        hashSha256: apiRes.pdfSha256Hex,
        cmsSignatureBase64: apiRes.cmsSignatureBase64,
        placement: apiRes.placement,
      };

      await onCompleted({
        method: 'a1',
        signedPdfBlob: apiRes.signedPdfBlob,
        signedFileName,
        auditPdfBlob,
        auditFileName,
        auditRecord,
        logItem,
      });
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : 'Não foi possível concluir a assinatura automática A1.',
      );
    } finally {
      setSigning(false);
    }
  };

  const isA3PlacementSaved = arePlacementsEqual(placement, savedA3Placement);

  const handleConfirmSaveA3Placement = (
    confirmed: SignaturePlacement,
    dims: PdfPageDimensionsPt,
  ) => {
    const clamped = clampSignaturePlacement(confirmed, totalPages);
    setPlacement(clamped);
    setSavedA3Placement(clamped);
    setPageDims(dims);
    setErrorMsg('');
    onSaveA3Placement?.(clamped);
    const exact = computeExactPdfCoordinates(clamped, dims, totalPages);
    onNotify(
      `Coordenadas da assinatura A3 salvas: ${formatSavedPlacementSummary(exact)}.`,
      true,
    );
  };

  const handleSignWithA3 = async (e: FormEvent) => {
    e.preventDefault();
    if (!target || !pdfBytes) {
      setErrorMsg('Documento PDF não carregado.');
      return;
    }
    const freshA3Check = validateA3Certificate({
      signerName: a3SignerName,
      signerDoc: a3SignerDoc,
      tokenLabel: a3TokenLabel,
      provider: a3Provider,
      validFromIso: a3Probe?.certificateValidFromIso || savedA3?.defaultValidFrom,
      validToIso: a3Probe?.certificateValidToIso || a3ValidTo,
      revoked: a3Probe?.certificateRevoked,
      invalidReason: a3Probe?.certificateInvalidReason,
    });
    if (!freshA3Check.canSign) {
      setErrorMsg(freshA3Check.message);
      onNotify(freshA3Check.message, false);
      return;
    }
    if (!a3SignerName.trim()) {
      setErrorMsg('Informe o nome do titular do Token / Cartão A3.');
      return;
    }
    if (!externalSignedFile) {
      setErrorMsg(
        'Para preservar a validade jurídica do certificado A3 (token/cartão físico), exporte o PDF, assine no Assinador Serpro, Gov.br ou driver do token e anexe o arquivo assinado antes de concluir.',
      );
      return;
    }

    setSigning(true);
    setErrorMsg('');
    try {
      const meta = await fetchSignerNetworkMeta();
      const protocolo =
        target.existingSignature?.protocolo ||
        generateSignatureProtocol(countExistingProtocols(), meta.serverTimestampIso);
      const token = target.existingSignature?.token || generateSignatureToken();

      const finalPdfBytes = new Uint8Array(await externalSignedFile.arrayBuffer());
      const resolvedPlacement = clampSignaturePlacement(savedA3Placement || placement, totalPages);

      const hashSha256 = await computeContractSignatureHash({
        protocolo,
        contractRef: target.contractRef || target.documentName,
        clientId: target.clientId || 'escritorio',
        signerName: a3SignerName.trim(),
        signerDoc: a3SignerDoc.trim() || undefined,
        signerEmail: target.existingSignature?.signatarioEmail || state.config.prest.email,
        signerIp: meta.ip,
        signedAtIso: meta.serverTimestampIso,
      });

      const signedFileName = buildSignedFilename(target.documentName, 'a3');
      const signedDocId = uid();
      const auditDocId = uid();
      const signedPdfBlob = new Blob([finalPdfBytes.buffer as ArrayBuffer], {
        type: 'application/pdf',
      });

      const issuerLabel =
        a3Provider === 'assinador_serpro'
          ? 'Assinador Serpro (Token A3)'
          : a3Provider === 'gov_br_externo'
            ? 'Gov.br / Assinador Externo A3'
            : a3TokenLabel.trim() || 'Token USB / Cartão A3';

      const auditRecord: DigitalSignatureAuditRecord = {
        protocolo,
        status: 'assinado',
        metodo: 'a3',
        token,
        solicitadoEmIso: target.existingSignature?.solicitadoEmIso || meta.serverTimestampIso,
        solicitadoPor:
          target.existingSignature?.solicitadoPor || state.config.prest.contador || 'Administrador',
        signatarioNome: a3SignerName.trim(),
        signatarioDoc: a3SignerDoc.trim() || undefined,
        signatarioEmail: target.existingSignature?.signatarioEmail || state.config.prest.email,
        assinadoEmIso: meta.serverTimestampIso,
        signatarioIp: meta.ip,
        userAgent: meta.userAgent,
        hashSha256,
        certificadoCn: `${a3SignerName.trim()}${a3SignerDoc.trim() ? `:${a3SignerDoc.replace(/\D/g, '')}` : ''}`,
        certificadoEmissor: issuerLabel,
        placement: resolvedPlacement,
        signedDocId,
        signedDocName: signedFileName,
        auditDocId,
        auditDocName: `Auditoria-Assinatura-${protocolo}.pdf`,
        consentimentoAceito: true,
      };

      const { blob: auditPdfBlob, filename: auditFileName } =
        await generateDigitalSignatureAuditPdf({
          provider: state.config.prest,
          contractRef: target.contractRef || target.documentName,
          contractTitle: target.contractTitle || target.documentName,
          clientName: target.clientName || state.config.prest.nome,
          clientDoc: target.client?.doc,
          record: auditRecord,
        });
      auditRecord.auditDocName = auditFileName;

      const logItem: SignedDocumentLogItem = {
        id: uid(),
        protocolo,
        clientId: target.clientId,
        clientName: target.clientName || state.config.prest.nome,
        sourceDocId: target.sourceDocId,
        sourceDocName: target.documentName,
        signedDocId,
        signedDocName: signedFileName,
        auditDocId,
        auditDocName: auditFileName,
        metodo: 'a3',
        signatarioNome: a3SignerName.trim(),
        signatarioDoc: a3SignerDoc.trim() || undefined,
        certificadoCn: auditRecord.certificadoCn,
        certificadoEmissor: issuerLabel,
        assinadoEmIso: meta.serverTimestampIso,
        signatarioIp: meta.ip,
        hashSha256,
        placement: resolvedPlacement,
      };

      await recordA3CertificateAuditLog({
        action: 'importacao_a3',
        certLabel: a3TokenLabel.trim() || 'Token / Cartão A3',
        companyId: target.clientId,
        companyName: target.clientName,
        documentName: signedFileName,
        protocol: protocolo,
        detail: `PDF assinado no dispositivo físico A3 (${a3SignerName.trim()}) importado e registrado com protocolo.`,
        actorName: state.config.prest.contador || state.config.prest.nome || 'Escritório',
      });

      await onCompleted({
        method: 'a3',
        signedPdfBlob,
        signedFileName,
        auditPdfBlob,
        auditFileName,
        auditRecord,
        logItem,
      });
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : 'Não foi possível concluir a assinatura com Token A3.',
      );
    } finally {
      setSigning(false);
    }
  };

  const handleExportForExternalA3 = async () => {
    if (!pdfBytes || !target) return;
    const outName = target.documentName.endsWith('.pdf')
      ? target.documentName
      : `${target.documentName}.pdf`;
    await triggerDownload(
      outName,
      new Blob([pdfBytes.buffer as ArrayBuffer], { type: 'application/pdf' }),
    );
    await recordA3CertificateAuditLog({
      action: 'preparo_a3',
      certLabel: a3TokenLabel.trim() || 'Token / Cartão A3',
      companyId: target.clientId,
      companyName: target.clientName,
      documentName: outName,
      detail: `PDF exportado para assinatura física com Token / Cartão A3 (${a3SignerName.trim() || state.config.prest.contador || 'Titular A3'}).`,
      actorName: state.config.prest.contador || state.config.prest.nome || 'Escritório',
    });
    onNotify('PDF exportado para assinatura física no Token A3 / Assinador Serpro / Gov.br.', true);
  };

  return (
    <Modal
      open={open && Boolean(target)}
      title={`Assinar documento — ${target?.documentName || ''}`}
      onClose={onClose}
      maxWidthClass={mode === 'a3' || showA1PlacementPicker ? 'max-w-5xl' : 'max-w-3xl'}
    >
      <div className="space-y-4">
        {/* Mode Selector: A1 Automatic vs Token A3 with Placement */}
        <div
          role="tablist"
          aria-label="Tipo de certificado digital"
          className="grid grid-cols-1 sm:grid-cols-2 gap-2.5"
        >
          <button
            type="button"
            role="tab"
            aria-selected={mode === 'a1'}
            onClick={() => {
              setMode('a1');
              setErrorMsg('');
            }}
            className={`rounded-xl border p-3 text-left transition cursor-pointer ${
              mode === 'a1'
                ? 'border-[#0E7A5C] bg-[#ECF9F4] dark:bg-[#092420] shadow-xs'
                : 'border-[#D4E2EA] dark:border-[#1E3B4C] bg-white dark:bg-[#0B1A28] hover:border-[#0E7A5C]/50'
            }`}
          >
            <div className="flex items-center justify-between gap-2">
              <span className="inline-flex items-center gap-1.5 text-xs font-extrabold text-[#071B2D] dark:text-white">
                <KeyRound className="h-4 w-4 text-[#0E7A5C] dark:text-[#2DD4BF]" />
                Certificado A1 (Automático)
              </span>
              {activeA1 && (
                <span className="rounded bg-[#0E7A5C] text-white px-1.5 py-0.5 text-[10px] font-bold">
                  1 clique
                </span>
              )}
            </div>
            <p className="mt-1 text-[11px] text-[#475A6E] dark:text-[#A9C0D1]">
              Usa o arquivo .pfx/.p12 hospedado sem pedir senha novamente. Assinatura criptográfica PKCS#7/CMS + carimbo no PDF.
            </p>
          </button>

          <button
            type="button"
            role="tab"
            aria-selected={mode === 'a3'}
            onClick={() => {
              setMode('a3');
              setErrorMsg('');
            }}
            className={`rounded-xl border p-3 text-left transition cursor-pointer ${
              mode === 'a3'
                ? 'border-[#0B4A6B] bg-[#EDF6FB] dark:bg-[#091F30] shadow-xs'
                : 'border-[#D4E2EA] dark:border-[#1E3B4C] bg-white dark:bg-[#0B1A28] hover:border-[#0B4A6B]/50'
            }`}
          >
            <div className="flex items-center justify-between gap-2">
              <span className="inline-flex items-center gap-1.5 text-xs font-extrabold text-[#071B2D] dark:text-white">
                <Usb className="h-4 w-4 text-[#0B4A6B] dark:text-[#58C4DC]" />
                Token / Cartão A3 (Escolher local)
              </span>
              <span className="rounded bg-[#0B4A6B] text-white px-1.5 py-0.5 text-[10px] font-bold">
                Visual no PDF
              </span>
            </div>
            <p className="mt-1 text-[11px] text-[#475A6E] dark:text-[#A9C0D1]">
              Abre a página do PDF para escolher visualmente o local da assinatura, configurar o Token A3 / PIN ou integrar com Serpro/Gov.br.
            </p>
          </button>
        </div>

        {/* Live Audit Info Strip */}
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[#DCE7EE] dark:border-[#1B3647] bg-[#F6FAFC] dark:bg-[#091622] px-3 py-2 text-[11px] text-[#475A6E] dark:text-[#A9C0D1]">
          <span className="inline-flex items-center gap-1.5 font-semibold text-[#071B2D] dark:text-[#E8F4F8]">
            <FileCheck2 className="h-3.5 w-3.5 text-[#0E7A5C] dark:text-[#2DD4BF]" />
            {target?.clientName ? `Cliente: ${target.clientName}` : 'Documento do escritório'}
          </span>
          <div className="flex flex-wrap items-center gap-3 font-mono-num">
            <span className="inline-flex items-center gap-1">
              <Globe className="h-3 w-3" /> IP: {netMeta?.ip || '127.0.0.1'}
            </span>
            <span className="inline-flex items-center gap-1">
              <Clock className="h-3 w-3" /> {formatSignatureTimestampBr(netMeta?.serverTimestampIso)}
            </span>
          </div>
        </div>

        {loadingPdf && (
          <div className="rounded-xl border border-[#D4E2EA] dark:border-[#1E3B4C] p-6 text-center text-xs font-bold text-[#475A6E] dark:text-[#A9C0D1]">
            Carregando PDF para assinatura digital...
          </div>
        )}

        {/* ==================== MODE A1: AUTOMATIC ==================== */}
        {!loadingPdf && mode === 'a1' && (
          <div className="space-y-3.5">
            {loadingA1 ? (
              <div className="text-xs text-[#475A6E] dark:text-[#A9C0D1]">
                Consultando cofre de certificados A1...
              </div>
            ) : activeA1 ? (
              <>
                <div className="rounded-xl border border-[#0E7A5C]/40 bg-[#F2FBF8] dark:bg-[#09211E] p-3.5 space-y-2">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="inline-flex items-center gap-1.5 text-xs font-extrabold text-[#0E7A5C] dark:text-[#5EEAD4]">
                      <ShieldCheck className="h-4 w-4" />
                      Certificado A1 hospedado pronto para assinatura automática
                    </div>
                    {a1Certs.length > 1 && (
                      <select
                        aria-label="Selecionar certificado A1 hospedado"
                        value={selectedA1Id}
                        onChange={(e) => setSelectedA1Id(e.target.value)}
                        className="rounded-lg border border-[#0E7A5C]/40 bg-white dark:bg-[#0D1E2E] px-2 py-1 text-xs font-bold"
                      >
                        {a1Certs.map((c) => (
                          <option key={c.id} value={c.id}>
                            {c.label}
                          </option>
                        ))}
                      </select>
                    )}
                  </div>
                  <div className="text-xs text-[#071B2D] dark:text-white font-bold">
                    {activeA1.subjectCn}
                  </div>
                  <div className="text-[11px] text-[#475A6E] dark:text-[#A9C0D1] font-mono-num">
                    Emissor: {activeA1.issuerCn} · Série: {activeA1.serialNumber.slice(0, 16)}
                  </div>
                  <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                    <span className="text-[11px] font-semibold text-[#0E7A5C] dark:text-[#5EEAD4]">
                      Senha já armazenada com criptografia — nenhuma senha será solicitada agora.
                    </span>
                    <button
                      type="button"
                      onClick={() => setShowA1PlacementPicker((v) => !v)}
                      className="inline-flex items-center gap-1 text-xs font-bold text-[#0B4A6B] dark:text-[#66CBE0] hover:underline cursor-pointer"
                    >
                      <MapPin className="h-3.5 w-3.5" />
                      {showA1PlacementPicker ? 'Usar posição automática (rodapé)' : 'Escolher posição no PDF (opcional)'}
                    </button>
                  </div>
                </div>

                <CertificateValidityAlert report={a1Validity} />

                {showA1PlacementPicker && (
                  <PdfSignaturePlacementCanvas
                    pdfBytes={pdfBytes}
                    placement={placement}
                    onChange={setPlacement}
                    signerPreviewName={activeA1.subjectCn.split(':')[0].trim() || activeA1.label}
                    signerPreviewDoc={activeA1.documentNumber}
                    methodLabel="Certificado A1"
                    onPageCountDetected={setTotalPages}
                  />
                )}

                {errorMsg && (
                  <div role="alert" className="text-xs font-bold text-[#B03A2E] dark:text-[#F07B6E]">
                    {errorMsg}
                  </div>
                )}

                <div className="flex justify-end gap-2 pt-1">
                  <button
                    type="button"
                    onClick={onClose}
                    disabled={signing}
                    className="rounded-xl border border-[#D4E2EA] dark:border-[#1E3B4C] px-4 py-2 text-sm font-bold cursor-pointer"
                  >
                    Cancelar
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleSignWithA1Auto()}
                    disabled={signing || !pdfBytes || !a1Validity.canSign}
                    className="inline-flex items-center gap-1.5 rounded-xl bg-gradient-to-r from-[#082A44] via-[#0B4F5A] to-[#0E7A5C] text-white px-5 py-2 text-sm font-bold cursor-pointer shadow-sm disabled:opacity-50 disabled:cursor-not-allowed"
                  >
                    <CheckCircle2 className="h-4 w-4" />
                    {signing ? 'Assinando automaticamente...' : 'Assinar automaticamente (A1)'}
                  </button>
                </div>
              </>
            ) : (
              /* Inline Quick Host A1 when none hosted yet */
              <form
                onSubmit={handleQuickHostA1}
                className="rounded-xl border border-dashed border-[#0E7A5C]/45 bg-[#F4FBF8] dark:bg-[#09201E] p-4 space-y-3"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <div className="text-xs font-extrabold text-[#071B2D] dark:text-white">
                      Hospede seu Certificado A1 uma única vez para ativar a assinatura automática
                    </div>
                    <p className="text-[11px] text-[#475A6E] dark:text-[#A9C0D1]">
                      Após validar o arquivo .pfx/.p12 e a senha abaixo, todas as próximas assinaturas serão feitas automaticamente com 1 clique.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => void handleQuickDemoA1()}
                    disabled={quickHosting}
                    className="inline-flex items-center gap-1 rounded-lg border border-[#0E7A5C]/40 bg-white dark:bg-[#0D1E2E] px-2.5 py-1 text-[11px] font-bold text-[#0E7A5C] dark:text-[#5EEAD4] cursor-pointer"
                  >
                    <Sparkles className="h-3 w-3" />
                    Carregar A1 de homologação
                  </button>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <label className="block text-xs font-bold text-[#475A6E] dark:text-[#A9C0D1]">
                    Arquivo A1 (.pfx / .p12) *
                    <input
                      type="file"
                      accept=".pfx,.p12,application/x-pkcs12"
                      onChange={(e: ChangeEvent<HTMLInputElement>) =>
                        setQuickPfxFile(e.target.files?.[0] || null)
                      }
                      className="mt-1 block w-full rounded-xl border border-[#D4E2EA] dark:border-[#1E3B4C] bg-white dark:bg-[#0D1E2E] px-2.5 py-1.5 text-xs font-normal"
                    />
                  </label>
                  <label className="block text-xs font-bold text-[#475A6E] dark:text-[#A9C0D1]">
                    Senha do A1 (só nesta hospedagem) *
                    <input
                      type="password"
                      value={quickPfxPass}
                      onChange={(e) => setQuickPfxPass(e.target.value)}
                      placeholder="Digite a senha do certificado"
                      autoComplete="new-password"
                      className="mt-1 w-full rounded-xl border border-[#D4E2EA] dark:border-[#1E3B4C] bg-white dark:bg-[#0D1E2E] px-3 py-2 text-xs font-normal"
                    />
                  </label>
                </div>

                {errorMsg && (
                  <div role="alert" className="text-xs font-bold text-[#B03A2E] dark:text-[#F07B6E]">
                    {errorMsg}
                  </div>
                )}

                <div className="flex justify-end gap-2">
                  <button
                    type="button"
                    onClick={onClose}
                    className="rounded-xl border border-[#D4E2EA] dark:border-[#1E3B4C] px-4 py-2 text-xs font-bold cursor-pointer"
                  >
                    Cancelar
                  </button>
                  <button
                    type="submit"
                    disabled={quickHosting}
                    className="inline-flex items-center gap-1.5 rounded-xl apex-btn-primary px-4 py-2 text-xs font-bold cursor-pointer"
                  >
                    <Upload className="h-3.5 w-3.5" />
                    {quickHosting ? 'Validando A1...' : 'Validar e hospedar A1'}
                  </button>
                </div>
              </form>
            )}
          </div>
        )}

        {/* ==================== MODE A3: TOKEN + VISUAL PLACEMENT ==================== */}
        {!loadingPdf && mode === 'a3' && (
          <form onSubmit={handleSignWithA3} className="space-y-3.5">
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
              {/* Interactive PDF Page Preview to Choose & Save Signature Location */}
              <div className="lg:col-span-7">
                <PdfSignaturePlacementCanvas
                  pdfBytes={pdfBytes}
                  placement={placement}
                  onChange={setPlacement}
                  signerPreviewName={a3SignerName || 'Titular do Token A3'}
                  signerPreviewDoc={a3SignerDoc}
                  methodLabel="Token / Cartão A3"
                  onPageCountDetected={setTotalPages}
                  onPageDimensionsDetected={setPageDims}
                  savedPlacement={savedA3Placement}
                  onConfirmSavePlacement={handleConfirmSaveA3Placement}
                />
              </div>

              {/* Token A3 Hardware / Bridge Controls */}
              <div className="lg:col-span-5 rounded-xl border border-[#D4E2EA] dark:border-[#1E3B4C] bg-[#F7FBFC] dark:bg-[#0A1825] p-3.5 space-y-3">
                {/* Step 1 Status: Saved Coordinates Confirmation */}
                <div
                  data-testid="a3-placement-status-card"
                  className={`rounded-xl border px-3 py-2.5 text-xs space-y-1 ${
                    isA3PlacementSaved
                      ? 'border-[#0E7A5C]/40 bg-[#ECFDF5] dark:bg-[#0A2721] text-[#0B5A47] dark:text-[#5EEAD4]'
                      : 'border-[#C9951A]/45 bg-[#FFFBEB] dark:bg-[#241D0C] text-[#7A590C] dark:text-[#F4CA64]'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2 font-extrabold">
                    <span className="inline-flex items-center gap-1.5">
                      <MapPin className="h-3.5 w-3.5 shrink-0" />
                      {isA3PlacementSaved
                        ? 'Local da assinatura salvo ✓'
                        : 'Passo 1: Salve o local no PDF'}
                    </span>
                    {!isA3PlacementSaved && (
                      <button
                        type="button"
                        onClick={() => handleConfirmSaveA3Placement(placement, pageDims)}
                        className="text-[11px] font-extrabold underline cursor-pointer shrink-0"
                      >
                        Salvar agora
                      </button>
                    )}
                  </div>
                  <div className="text-[11px] font-mono-num">
                    {isA3PlacementSaved && savedA3Placement
                      ? formatSavedPlacementSummary(
                          computeExactPdfCoordinates(savedA3Placement, pageDims, totalPages),
                        )
                      : 'Clique ou arraste o carimbo sobre o PDF ao lado e salve as coordenadas antes de assinar.'}
                  </div>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="inline-flex items-center gap-1.5 text-xs font-extrabold text-[#071B2D] dark:text-white">
                    <Usb className="h-4 w-4 text-[#0B4A6B] dark:text-[#58C4DC]" />
                    Credenciais do Token / Cartão A3
                  </span>
                <button
                  type="button"
                  onClick={async () => {
                    setProbingA3(true);
                    try {
                      setA3Probe(await probeLocalA3Agent());
                    } finally {
                      setProbingA3(false);
                    }
                  }}
                  disabled={probingA3}
                  className="inline-flex items-center gap-1 text-[11px] font-bold text-[#0B4A6B] dark:text-[#66CBE0] hover:underline cursor-pointer"
                >
                  <RefreshCw className={`h-3 w-3 ${probingA3 ? 'animate-spin' : ''}`} />
                  {probingA3 ? 'Detectando...' : 'Detectar Token A3'}
                </button>
              </div>

              {a3Probe && (
                <div
                  className={`rounded-lg border px-2.5 py-2 text-[11px] ${
                    a3Probe.detected
                      ? 'border-[#0E7A5C]/40 bg-[#ECF9F4] text-[#0E7A5C]'
                      : 'border-[#C9951A]/40 bg-[#FDF8EA] dark:bg-[#231D0D] text-[#7A590C] dark:text-[#F4CA64]'
                  }`}
                >
                  {a3Probe.message}
                </div>
              )}

              <div className="space-y-2.5">
                <label className="block text-xs font-bold text-[#475A6E] dark:text-[#A9C0D1]">
                  Canal do Token A3
                  <select
                    value={a3Provider}
                    onChange={(e) =>
                      setA3Provider(
                        e.target.value as 'token_usb_pkcs11' | 'assinador_serpro' | 'gov_br_externo',
                      )
                    }
                    className="mt-1 w-full rounded-xl border border-[#D4E2EA] dark:border-[#1E3B4C] bg-white dark:bg-[#0D1E2E] px-3 py-2 text-xs font-normal"
                  >
                    <option value="token_usb_pkcs11">Token USB / Cartão Inteligente A3 (PKCS#11)</option>
                    <option value="assinador_serpro">Assinador Serpro Desktop (A3)</option>
                    <option value="gov_br_externo">Gov.br / Assinador Externo (Exportar & Importar)</option>
                  </select>
                </label>

                <label className="block text-xs font-bold text-[#475A6E] dark:text-[#A9C0D1]">
                  Dispositivo / Leitora A3
                  <input
                    type="text"
                    value={a3TokenLabel}
                    onChange={(e) => setA3TokenLabel(e.target.value)}
                    placeholder="Ex.: Token SafeNet 5110 A3"
                    className="mt-1 w-full rounded-xl border border-[#D4E2EA] dark:border-[#1E3B4C] bg-white dark:bg-[#0D1E2E] px-3 py-2 text-xs font-normal"
                  />
                </label>

                <label className="block text-xs font-bold text-[#475A6E] dark:text-[#A9C0D1]">
                  Titular do Certificado A3 *
                  <input
                    type="text"
                    required
                    value={a3SignerName}
                    onChange={(e) => setA3SignerName(e.target.value)}
                    placeholder="Nome completo do titular"
                    className="mt-1 w-full rounded-xl border border-[#D4E2EA] dark:border-[#1E3B4C] bg-white dark:bg-[#0D1E2E] px-3 py-2 text-xs font-normal"
                  />
                </label>

                <label className="block text-xs font-bold text-[#475A6E] dark:text-[#A9C0D1]">
                  CPF ou CNPJ do Titular A3
                  <input
                    type="text"
                    value={a3SignerDoc}
                    onChange={(e) => setA3SignerDoc(formatCpfOrCnpj(e.target.value))}
                    placeholder="000.000.000-00"
                    className="mt-1 w-full rounded-xl border border-[#D4E2EA] dark:border-[#1E3B4C] bg-white dark:bg-[#0D1E2E] px-3 py-2 text-xs font-normal font-mono-num"
                  />
                </label>

                <label className="block text-xs font-bold text-[#475A6E] dark:text-[#A9C0D1]">
                  Validade do Certificado A3 (verificada antes de assinar)
                  <input
                    type="date"
                    aria-label="Validade do Certificado A3"
                    value={a3ValidTo}
                    onChange={(e) => setA3ValidTo(e.target.value)}
                    className="mt-1 w-full rounded-xl border border-[#D4E2EA] dark:border-[#1E3B4C] bg-white dark:bg-[#0D1E2E] px-3 py-2 text-xs font-normal font-mono-num"
                  />
                </label>

                <CertificateValidityAlert report={a3Validity} compact />

                <div className="rounded-xl border border-[#D4E2EA] dark:border-[#1E3B4C] bg-white dark:bg-[#0D1E2E] p-3 space-y-2.5">
                  <div className="text-[11px] leading-relaxed text-[#475A6E] dark:text-[#A9C0D1]">
                    O certificado A3 exige autenticação física no token, cartão ou aplicativo homologado a cada assinatura. Para manter a validade jurídica ICP-Brasil, o sistema não simula assinaturas A3.
                  </div>
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-xs font-bold text-[#071B2D] dark:text-white">
                      1. Baixe o PDF e assine no dispositivo A3
                    </span>
                    <button
                      type="button"
                      onClick={() => void handleExportForExternalA3()}
                      className="inline-flex items-center gap-1 rounded-lg border border-[#0B4A6B]/40 px-2.5 py-1 text-xs font-bold text-[#0B4A6B] dark:text-[#66CBE0] cursor-pointer"
                    >
                      <Download className="h-3.5 w-3.5" />
                      Exportar PDF p/ Token A3
                    </button>
                  </div>
                  <label className="block text-[11px] font-bold text-[#071B2D] dark:text-white">
                    2. Anexe o PDF já assinado pelo Token A3 / Serpro / Gov.br *
                    <input
                      type="file"
                      accept=".pdf,application/pdf"
                      onChange={(e) => setExternalSignedFile(e.target.files?.[0] || null)}
                      className="mt-1 block w-full text-xs font-normal"
                    />
                  </label>
                </div>
                </div>

                {errorMsg && (
                  <div role="alert" className="text-xs font-bold text-[#B03A2E] dark:text-[#F07B6E]">
                    {errorMsg}
                  </div>
                )}

                <div className="flex flex-wrap justify-end gap-2 pt-2 border-t border-[#D4E2EA] dark:border-[#1E3B4C]">
                  <button
                    type="button"
                    onClick={onClose}
                    disabled={signing}
                    className="rounded-xl border border-[#D4E2EA] dark:border-[#1E3B4C] px-3.5 py-2 text-xs font-bold cursor-pointer"
                  >
                    Cancelar
                  </button>
                  <button
                    type="submit"
                    data-testid="a3-sign-submit-btn"
                    disabled={signing || !pdfBytes || !externalSignedFile || !a3Validity.canSign}
                    className="inline-flex items-center gap-1.5 rounded-xl bg-gradient-to-r from-[#08243E] via-[#0B4A6B] to-[#0E6D7A] text-white px-4 py-2 text-xs font-bold cursor-pointer shadow-sm disabled:opacity-45 disabled:cursor-not-allowed"
                  >
                    <CheckCircle2 className="h-4 w-4" />
                    {signing
                      ? 'Registrando PDF assinado...'
                      : !a3Validity.canSign
                        ? 'Certificado A3 vencido ou inválido'
                        : !externalSignedFile
                          ? 'Anexe o PDF assinado pelo Token A3'
                          : 'Registrar PDF Assinado (A3)'}
                  </button>
                </div>
              </div>
            </div>
          </form>
        )}
      </div>
    </Modal>
  );
}
