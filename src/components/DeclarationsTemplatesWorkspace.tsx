import { useMemo, useState } from 'react';
import { jsPDF } from 'jspdf';
import { Copy, Download, Eye, FileText } from 'lucide-react';
import type { AppState, HostedA1CertificateMeta } from '../types/apex';
import { formatDate, todayIso } from '../utils/format';
import {
  ACCOUNTING_DECLARATION_TEMPLATES,
  AccountingDeclarationId,
  buildDeclarationText,
} from '../utils/solutionsHub';
import {
  applyDocumentFinalizationSignatures,
  DocumentSigningSelection,
} from '../utils/documentSignaturePipeline';
import { useSigningUser } from '../contexts/SigningUserContext';
import { resolveDocumentManualSignature } from '../utils/userManualSignature';
import { buildPdfPreviewTarget } from '../utils/confirmDelete';
import { triggerDownload } from '../utils/storage';
import { buildClientEntityRecords } from '../utils/voiceFormEngine';
import type { VoiceAppliedResult, VoiceFormContext } from '../types/voiceForm';
import { DocumentSigningOptionsPanel } from './DocumentSigningOptionsPanel';
import { PreviewTarget } from './FilePreviewModal';
import { VoiceFormButton } from './VoiceFormButton';

interface DeclarationsTemplatesWorkspaceProps {
  state: AppState;
  activeClientId?: string;
  onPreviewFile?: (target: PreviewTarget) => void;
  onNotify: (msg: string, isOk?: boolean) => void;
}

export function DeclarationsTemplatesWorkspace({
  state,
  activeClientId,
  onPreviewFile,
  onNotify,
}: DeclarationsTemplatesWorkspaceProps) {
  const {
    currentUser: signingUser,
    isInternalOfficeUser,
    onRecordDocumentSigningAudit,
  } = useSigningUser();
  const [templateId, setTemplateId] = useState<AccountingDeclarationId>('faturamento_12m');
  const [selectedClientId, setSelectedClientId] = useState<string>(activeClientId || state.c?.[0]?.id || '');
  const [partnerName, setPartnerName] = useState('');
  const [partnerCpf, setPartnerCpf] = useState('');
  const [periodLabel, setPeriodLabel] = useState('últimos 12 (doze) meses');
  const [totalRevenue12m, setTotalRevenue12m] = useState<string>('480000');
  const [monthlyIncomeValue, setMonthlyIncomeValue] = useState<string>('8500');
  const [extraNotes, setExtraNotes] = useState('');
  const [busyPdf, setBusyPdf] = useState(false);
  const [hostedCerts, setHostedCerts] = useState<HostedA1CertificateMeta[]>([]);
  const [signingSelection, setSigningSelection] = useState<DocumentSigningSelection>({
    useManualSignature: false,
    useDigitalCertificate: false,
    certificateId: '',
  });

  const activeClients = useMemo(
    () => (state.c || []).filter((c) => c.st !== 'inativo'),
    [state.c],
  );

  const selectedClient = useMemo(
    () => activeClients.find((c) => c.id === selectedClientId),
    [activeClients, selectedClientId],
  );

  const primaryAccountant = useMemo(
    () => (state.accountants || []).find((a) => a.padrao) || state.accountants?.[0],
    [state.accountants],
  );

  const selectedTemplate =
    ACCOUNTING_DECLARATION_TEMPLATES.find((t) => t.id === templateId) ||
    ACCOUNTING_DECLARATION_TEMPLATES[0];

  const issueDateBr = formatDate(todayIso());

  const provider = state.config?.prest;

  const documentPreview = useMemo(
    () =>
      buildDeclarationText({
        templateId,
        officeName: provider?.nome || 'APEX Contabilidade',
        officeCnpj: provider?.cpf,
        officeCity: provider?.cidade || selectedClient?.enderecoDetalhado?.cidade,
        accountantName: primaryAccountant?.nome || provider?.contador || 'Contador Responsável',
        accountantCrc: primaryAccountant?.crc || 'CRC Ativo',
        client: selectedClient,
        partnerName: partnerName || undefined,
        partnerCpf,
        periodLabel,
        totalRevenue12m: Number(totalRevenue12m) || 0,
        monthlyIncomeValue: Number(monthlyIncomeValue) || 0,
        extraNotes,
        issueDateBr,
      }),
    [
      templateId,
      provider,
      primaryAccountant,
      selectedClient,
      partnerName,
      partnerCpf,
      periodLabel,
      totalRevenue12m,
      monthlyIncomeValue,
      extraNotes,
      issueDateBr,
    ],
  );

  const voiceContext: VoiceFormContext = useMemo(
    () => ({
      moduleId: 'declaracao',
      moduleTitle: 'Declarações e Modelos Contábeis',
      operationLabel: `Preencher ${selectedTemplate.titulo}`,
      purpose: 'Preencher modelo de declaração contábil oficial em PDF.',
      todayIso: todayIso(),
      fields: [
        {
          key: 'templateId',
          label: 'Modelo da declaração',
          type: 'select',
          options: ACCOUNTING_DECLARATION_TEMPLATES.map((t) => ({
            value: t.id,
            label: t.titulo,
            aliases: [t.categoria],
          })),
        },
        {
          key: 'selectedClientId',
          label: 'Empresa cliente',
          type: 'entity_ref',
          entityGroup: 'clients',
        },
        { key: 'partnerName', label: 'Sócio / Responsável', type: 'text' },
        { key: 'partnerCpf', label: 'CPF do Sócio', type: 'cpf_cnpj' },
        { key: 'periodLabel', label: 'Período de referência', type: 'text' },
        { key: 'totalRevenue12m', label: 'Faturamento acumulado (12 meses)', type: 'currency' },
        { key: 'monthlyIncomeValue', label: 'Rendimento mensal (R$)', type: 'currency' },
        { key: 'extraNotes', label: 'Observações complementares', type: 'textarea', allowClear: true },
      ],
      currentValues: {
        templateId,
        selectedClientId,
        partnerName,
        partnerCpf,
        periodLabel,
        totalRevenue12m,
        monthlyIncomeValue,
        extraNotes,
      },
      entities: {
        clients: buildClientEntityRecords(activeClients),
      },
    }),
    [
      selectedTemplate.titulo,
      templateId,
      selectedClientId,
      partnerName,
      partnerCpf,
      periodLabel,
      totalRevenue12m,
      monthlyIncomeValue,
      extraNotes,
      activeClients,
    ],
  );

  const handleApplyVoiceValues = (applied: VoiceAppliedResult) => {
    const v = applied.nextValues;
    if (applied.appliedKeys.includes('templateId') && typeof v.templateId === 'string') {
      setTemplateId(v.templateId as AccountingDeclarationId);
    }
    if (applied.appliedKeys.includes('selectedClientId') && typeof v.selectedClientId === 'string') {
      setSelectedClientId(v.selectedClientId);
    }
    if (applied.appliedKeys.includes('partnerName')) setPartnerName(String(v.partnerName ?? ''));
    if (applied.appliedKeys.includes('partnerCpf')) setPartnerCpf(String(v.partnerCpf ?? ''));
    if (applied.appliedKeys.includes('periodLabel')) setPeriodLabel(String(v.periodLabel ?? ''));
    if (applied.appliedKeys.includes('totalRevenue12m')) setTotalRevenue12m(String(v.totalRevenue12m ?? ''));
    if (applied.appliedKeys.includes('monthlyIncomeValue')) {
      setMonthlyIncomeValue(String(v.monthlyIncomeValue ?? ''));
    }
    if (applied.appliedKeys.includes('extraNotes')) setExtraNotes(String(v.extraNotes ?? ''));
  };

  const handleCopyText = async () => {
    const full = `${documentPreview.title}\n\n${documentPreview.body}`;
    try {
      await navigator.clipboard.writeText(full);
      onNotify('Texto da declaração copiado para a área de transferência.', true);
    } catch {
      onNotify('Não foi possível copiar automaticamente. Selecione o texto no painel.', false);
    }
  };

  const handleDownloadPdf = async (preview = false) => {
    setBusyPdf(true);
    try {
      const pdf = new jsPDF({ unit: 'mm', format: 'a4' });
      const marginX = 22;
      const contentW = 166;
      const officeName = provider?.nome || 'APEX Contabilidade';

      // Top institutional bar
      pdf.setFillColor(11, 31, 64);
      pdf.rect(0, 0, 210, 18, 'F');
      pdf.setTextColor(255, 255, 255);
      pdf.setFont('helvetica', 'bold');
      pdf.setFontSize(12);
      pdf.text(officeName.toUpperCase(), marginX, 10.5);
      pdf.setFont('helvetica', 'normal');
      pdf.setFontSize(8.5);
      pdf.text(
        [provider?.cpf ? `CNPJ/CPF ${provider.cpf}` : '', provider?.email || '']
          .filter(Boolean)
          .join('  ·  '),
        marginX,
        15,
      );

      // Title
      pdf.setTextColor(11, 31, 64);
      pdf.setFont('helvetica', 'bold');
      pdf.setFontSize(13.5);
      pdf.text(documentPreview.title, 105, 34, { align: 'center' });

      pdf.setDrawColor(212, 164, 55);
      pdf.setLineWidth(0.6);
      pdf.line(marginX, 38, marginX + contentW, 38);

      // Body paragraphs with generous, centered signature zone
      pdf.setTextColor(30, 41, 59);
      pdf.setFont('helvetica', 'normal');
      pdf.setFontSize(10.5);
      const wrapped = pdf.splitTextToSize(documentPreview.body, contentW);
      let y = 48;
      let signatureLineY: number | null = null;
      let signaturePage = 1;
      let dateBeforeSigY: number | null = null;
      let inSignatureBlock = false;

      for (const rawLine of wrapped) {
        const line = String(rawLine);
        const isUnderscoreRule = /^_{8,}/.test(line.trim());

        if (isUnderscoreRule) {
          inSignatureBlock = true;
          // Generous 19mm clearance between date and signature line for centered manual signatures
          if (y > 246) {
            pdf.addPage();
            y = 32;
          }
          if (dateBeforeSigY === null) {
            dateBeforeSigY = y - 4;
          }
          y += 17;
          pdf.setDrawColor(11, 31, 64);
          pdf.setLineWidth(0.38);
          pdf.line(105 - 44, y, 105 + 44, y);
          signatureLineY = y;
          signaturePage = pdf.getNumberOfPages();
          y += 5.5;
          continue;
        }

        if (y > 270) {
          pdf.addPage();
          y = 24;
        }

        if (inSignatureBlock) {
          pdf.setFont('helvetica', 'bold');
          pdf.setFontSize(9.5);
          pdf.setTextColor(11, 31, 64);
          pdf.text(line.trim(), 105, y, { align: 'center' });
          pdf.setFont('helvetica', 'normal');
          pdf.setFontSize(9);
          pdf.setTextColor(71, 85, 105);
          y += 4.8;
        } else {
          // Track potential city/date line right before the signature rule
          if (line.trim()) {
            dateBeforeSigY = y;
          }
          pdf.text(line, marginX, y);
          y += 5.8;
        }
      }

      // Footer
      pdf.setFontSize(8);
      pdf.setTextColor(100, 116, 139);
      pdf.text(
        `Documento emitido via ${officeName} em ${issueDateBr}`,
        105,
        286,
        { align: 'center' },
      );

      const safeSlug = (selectedClient?.nome || 'documento')
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .replace(/[^a-zA-Z0-9]+/g, '-')
        .toLowerCase()
        .slice(0, 32);
      const rawFilename = `${templateId}-${safeSlug}.pdf`;
      let finalBlob: Blob = pdf.output('blob');
      let finalFilename = rawFilename;
      const signSummary: string[] = [];

      const manualPlacement =
        signatureLineY !== null
          ? {
              page: signaturePage,
              xPercent: Number((((105 - 38) / 210) * 100).toFixed(2)),
              yPercent: Number((((Math.max(signatureLineY - 17, (dateBeforeSigY ?? signatureLineY - 17) + 2)) / 297) * 100).toFixed(2)),
              widthPercent: Number(((76 / 210) * 100).toFixed(2)),
              heightPercent: Number(((16.2 / 297) * 100).toFixed(2)),
            }
          : undefined;

      if (signingSelection.useManualSignature || signingSelection.useDigitalCertificate) {
        const resolved = resolveDocumentManualSignature({
          currentUser: signingUser,
          company: selectedClient,
          provider,
          isInternalOfficeUser,
          preferredScope: signingSelection.manualSignatureScope,
        });
        const resolvedManual = resolved.active;
        const selectedCert =
          hostedCerts.find((c) => c.id === signingSelection.certificateId) ||
          hostedCerts[0] ||
          null;
        const signed = await applyDocumentFinalizationSignatures({
          pdfBlob: finalBlob,
          filename: rawFilename,
          useManualSignature: signingSelection.useManualSignature,
          manualSignature: resolvedManual,
          manualPlacement,
          useDigitalCertificate: signingSelection.useDigitalCertificate,
          certificateId: signingSelection.certificateId || selectedCert?.id,
          selectedCertificate: selectedCert,
          signerName:
            resolvedManual?.signerName ||
            selectedClient?.assinaturaManualNome ||
            selectedClient?.nome ||
            primaryAccountant?.nome ||
            provider?.contador ||
            officeName,
          signerDoc: resolvedManual?.signerDoc || selectedClient?.doc || provider?.cpf,
          location: provider?.cidade || 'Brasil',
        });
        finalBlob = signed.blob;
        finalFilename = signed.filename;
        if (signed.signedManually && resolvedManual) {
          signSummary.push(
            resolvedManual.source === 'user'
              ? `assinatura manual individual (${resolvedManual.signerName})`
              : 'assinatura manual',
          );
          onRecordDocumentSigningAudit?.({
            documentLabel: `Declaração "${selectedTemplate.titulo}"`,
            signatureSource: resolvedManual.source,
            signerName: resolvedManual.signerName,
            companyId: selectedClient?.id,
            companyName: selectedClient?.nome || officeName,
          });
        }
        if (signed.signedDigitally) signSummary.push('certificado digital');
        if (signed.digitalWarning) {
          onNotify(signed.digitalWarning, true);
        }
      }

      if (preview && onPreviewFile) {
        onPreviewFile(buildPdfPreviewTarget({ name: finalFilename, blob: finalBlob }));
        onNotify(`Visualização PDF de "${selectedTemplate.titulo}" aberta.`, true);
      } else {
        await triggerDownload(finalFilename, finalBlob);
        onNotify(
          signSummary.length
            ? `PDF "${selectedTemplate.titulo}" finalizado com ${signSummary.join(' + ')}.`
            : `PDF "${selectedTemplate.titulo}" gerado e baixado com sucesso.`,
          true,
        );
      }
    } catch {
      onNotify('Não foi possível gerar o PDF da declaração.', false);
    } finally {
      setBusyPdf(false);
    }
  };

  return (
    <div className="grid grid-cols-1 xl:grid-cols-12 gap-4 items-start">
      {/* Left: Template Selector + Form */}
      <div className="xl:col-span-5 rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-white dark:bg-[#111F36] p-4 space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div>
            <h3 className="text-sm font-extrabold text-[#0B1F40] dark:text-[#F1F3F8]">
              Declarações e Modelos Contábeis
            </h3>
            <p className="text-xs text-[#5A6A85] dark:text-[#9AA8C0]">
              Escolha o documento, preencha os campos ou fale para preencher e gere o PDF.
            </p>
          </div>
          <VoiceFormButton
            context={voiceContext}
            onApplyValues={handleApplyVoiceValues}
            sessionKey={`decl-${templateId}`}
            compact
            onNotify={onNotify}
            exampleHint='Ex.: "Faça uma declaração de faturamento de 12 meses para a Empresa Modelo no valor de 600 mil reais, sócio Carlos Silva"'
          />
        </div>

        <div className="space-y-1.5" role="radiogroup" aria-label="Modelos de declarações contábeis">
          {ACCOUNTING_DECLARATION_TEMPLATES.map((tpl) => {
            const active = tpl.id === templateId;
            return (
              <button
                key={tpl.id}
                type="button"
                onClick={() => setTemplateId(tpl.id)}
                className={`w-full text-left rounded-lg border px-3 py-2.5 transition cursor-pointer ${
                  active
                    ? 'border-[#0B1F40] dark:border-[#D4A437] bg-[#F4F7FC] dark:bg-[#0D1C34]'
                    : 'border-[#E6EAF2] dark:border-[#1E2E4A] hover:border-[#B6C3D9] dark:hover:border-[#344B70]'
                }`}
              >
                <div className="text-[11px] font-semibold text-[#5A6A85] dark:text-[#9AA8C0]">
                  {tpl.categoria}
                </div>
                <div className="text-xs font-bold text-[#0B1F40] dark:text-[#F1F3F8] mt-0.5">
                  {tpl.titulo}
                </div>
              </button>
            );
          })}
        </div>

        <div className="pt-3 border-t border-[#E8EDF5] dark:border-[#1E2E4A] space-y-3">
          <div>
            <label
              htmlFor="decl-client-select"
              className="block text-xs font-semibold text-[#4B5A73] dark:text-[#B3BFD3] mb-1"
            >
              Empresa cliente
            </label>
            <select
              id="decl-client-select"
              value={selectedClientId}
              onChange={(e) => setSelectedClientId(e.target.value)}
              className="w-full rounded-lg border border-[#D4DCE8] dark:border-[#2A3D5E] bg-[#F8FAFD] dark:bg-[#0C182B] px-3 py-2 text-xs text-[#0B1F40] dark:text-[#F1F3F8]"
            >
              <option value="">Preenchimento genérico</option>
              {activeClients.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.nome} {c.doc ? `— ${c.doc}` : ''}
                </option>
              ))}
            </select>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label
                htmlFor="decl-partner-name"
                className="block text-xs font-semibold text-[#4B5A73] dark:text-[#B3BFD3] mb-1"
              >
                Sócio / Responsável
              </label>
              <input
                id="decl-partner-name"
                type="text"
                value={partnerName}
                onChange={(e) => setPartnerName(e.target.value)}
                placeholder="Nome do sócio / administrador"
                className="w-full rounded-lg border border-[#D4DCE8] dark:border-[#2A3D5E] bg-[#F8FAFD] dark:bg-[#0C182B] px-3 py-2 text-xs text-[#0B1F40] dark:text-[#F1F3F8]"
              />
            </div>

            <div>
              <label
                htmlFor="decl-partner-cpf"
                className="block text-xs font-semibold text-[#4B5A73] dark:text-[#B3BFD3] mb-1"
              >
                CPF do Sócio
              </label>
              <input
                id="decl-partner-cpf"
                type="text"
                value={partnerCpf}
                onChange={(e) => setPartnerCpf(e.target.value)}
                placeholder="000.000.000-00"
                className="w-full rounded-lg border border-[#D4DCE8] dark:border-[#2A3D5E] bg-[#F8FAFD] dark:bg-[#0C182B] px-3 py-2 text-xs font-mono-num text-[#0B1F40] dark:text-[#F1F3F8]"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label
                htmlFor="decl-period"
                className="block text-xs font-semibold text-[#4B5A73] dark:text-[#B3BFD3] mb-1"
              >
                Período / Exercício
              </label>
              <input
                id="decl-period"
                type="text"
                value={periodLabel}
                onChange={(e) => setPeriodLabel(e.target.value)}
                placeholder="Ex.: 11/2025 a 10/2026"
                className="w-full rounded-lg border border-[#D4DCE8] dark:border-[#2A3D5E] bg-[#F8FAFD] dark:bg-[#0C182B] px-3 py-2 text-xs text-[#0B1F40] dark:text-[#F1F3F8]"
              />
            </div>

            {templateId === 'faturamento_12m' && (
              <div>
                <label
                  htmlFor="decl-revenue-12m"
                  className="block text-xs font-semibold text-[#4B5A73] dark:text-[#B3BFD3] mb-1"
                >
                  Faturamento bruto 12m (R$)
                </label>
                <input
                  id="decl-revenue-12m"
                  type="number"
                  min={0}
                  step="0.01"
                  value={totalRevenue12m}
                  onChange={(e) => setTotalRevenue12m(e.target.value)}
                  className="w-full rounded-lg border border-[#D4DCE8] dark:border-[#2A3D5E] bg-[#F8FAFD] dark:bg-[#0C182B] px-3 py-2 text-xs font-mono-num tabular-nums text-[#0B1F40] dark:text-[#F1F3F8]"
                />
              </div>
            )}

            {templateId === 'rendimentos_socio' && (
              <div>
                <label
                  htmlFor="decl-monthly-income"
                  className="block text-xs font-semibold text-[#4B5A73] dark:text-[#B3BFD3] mb-1"
                >
                  Rendimento mensal (R$)
                </label>
                <input
                  id="decl-monthly-income"
                  type="number"
                  min={0}
                  step="0.01"
                  value={monthlyIncomeValue}
                  onChange={(e) => setMonthlyIncomeValue(e.target.value)}
                  className="w-full rounded-lg border border-[#D4DCE8] dark:border-[#2A3D5E] bg-[#F8FAFD] dark:bg-[#0C182B] px-3 py-2 text-xs font-mono-num tabular-nums text-[#0B1F40] dark:text-[#F1F3F8]"
                />
              </div>
            )}
          </div>

          <div>
            <label
              htmlFor="decl-extra-notes"
              className="block text-xs font-semibold text-[#4B5A73] dark:text-[#B3BFD3] mb-1"
            >
              {templateId === 'termo_entrega_docs'
                ? 'Relação de documentos entregues'
                : 'Observações complementares (opcional)'}
            </label>
            <textarea
              id="decl-extra-notes"
              rows={2}
              value={extraNotes}
              onChange={(e) => setExtraNotes(e.target.value)}
              placeholder="Detalhes adicionais, finalidade ou lista de documentos..."
              className="w-full rounded-lg border border-[#D4DCE8] dark:border-[#2A3D5E] bg-[#F8FAFD] dark:bg-[#0C182B] px-3 py-2 text-xs text-[#0B1F40] dark:text-[#F1F3F8]"
            />
          </div>
        </div>
      </div>

      {/* Right: Live Paper Preview + Export */}
      <div className="xl:col-span-7 rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-white dark:bg-[#111F36] p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-[#E8EDF5] dark:border-[#1E2E4A]">
          <div>
            <div className="text-[11px] font-semibold text-[#5A6A85] dark:text-[#9AA8C0]">
              Assinatura sugerida: {selectedTemplate.assinaturaSugerida}
            </div>
            <h4 className="text-sm font-extrabold text-[#0B1F40] dark:text-[#F1F3F8] flex items-center gap-1.5 mt-0.5">
              <FileText className="h-4 w-4 text-[#8C6A12] dark:text-[#D4A437]" />
              <span>Prévia do Documento Oficial</span>
            </h4>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={handleCopyText}
              className="inline-flex items-center gap-1.5 rounded-lg border border-[#D4DCE8] dark:border-[#2A3D5E] bg-white dark:bg-[#0C182B] px-3 py-1.5 text-xs font-bold text-[#0B1F40] dark:text-[#F1F3F8] hover:border-[#0B1F40] cursor-pointer whitespace-nowrap"
            >
              <Copy className="h-3.5 w-3.5" />
              <span>Copiar texto</span>
            </button>

            {onPreviewFile && (
              <button
                type="button"
                disabled={busyPdf}
                data-testid="declaration-preview-pdf-btn"
                onClick={() => void handleDownloadPdf(true)}
                className="inline-flex items-center gap-1.5 rounded-lg border border-[#0284C7]/40 bg-[#F0F9FF] dark:bg-[#0284C7]/15 text-[#0369A1] dark:text-[#7DD3FC] px-3 py-1.5 text-xs font-bold hover:brightness-95 transition cursor-pointer whitespace-nowrap disabled:opacity-60"
              >
                <Eye className="h-3.5 w-3.5" />
                <span>Visualizar PDF</span>
              </button>
            )}

            <button
              type="button"
              disabled={busyPdf}
              data-testid="declaration-download-pdf-btn"
              onClick={() => void handleDownloadPdf(false)}
              className="inline-flex items-center gap-1.5 rounded-lg bg-[#0B1F40] hover:bg-[#132E5C] dark:bg-[#D4A437] dark:hover:bg-[#E0B347] text-white dark:text-[#1A1305] px-3.5 py-1.5 text-xs font-bold transition cursor-pointer whitespace-nowrap disabled:opacity-60"
            >
              <Download className="h-3.5 w-3.5" />
              <span>{busyPdf ? 'Assinando e gerando...' : 'Baixar PDF'}</span>
            </button>
          </div>
        </div>

        <DocumentSigningOptionsPanel
          company={selectedClient}
          provider={provider}
          value={signingSelection}
          onChange={setSigningSelection}
          onCertificatesLoaded={setHostedCerts}
          title="Assinatura ao finalizar o documento"
          compact
          testIdPrefix="declaration-signing"
          onNotify={onNotify}
        />

        <div className="rounded-lg border border-[#E6EAF2] dark:border-[#22314D] bg-[#FAFBFD] dark:bg-[#0B1628] p-6 space-y-4">
          <div className="text-center pb-3 border-b border-[#DCE3EE] dark:border-[#22314D]">
            <div className="text-xs font-bold text-[#5A6A85] dark:text-[#9AA8C0]">
              {provider?.nome || 'APEX Contabilidade'}
            </div>
            <div className="text-sm font-extrabold text-[#0B1F40] dark:text-[#F1F3F8] mt-1 tracking-tight">
              {documentPreview.title}
            </div>
          </div>

          <pre className="whitespace-pre-wrap font-sans text-xs leading-relaxed text-[#1E293B] dark:text-[#DCE5F4]">
            {documentPreview.body}
          </pre>
        </div>
      </div>
    </div>
  );
}
