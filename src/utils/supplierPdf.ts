import { jsPDF } from 'jspdf';
import { Client, ProviderConfig, ReportEmissionContext, Supplier } from '../types/apex';
import { formatStructuredAddress } from './address';
import { brl, formatDate } from './format';
import { computeSafeHeaderColumns, fitPdfText, wrapPdfTextToBox } from './pdfLayout';
import { resolvePdfFooterLines } from './pdfFooter';
import {
  formatEmissionDateTimeBr,
  generateReportValidationCode,
  resolveReportIdentity,
} from './reportIdentity';
import {
  getSupplierCategoryLabel,
  getSupplierRegimeLabel,
  getSupplierRetentionsList,
  SUPPLIER_ACCOUNT_TYPES,
  SUPPLIER_STATUS_META,
  SupplierPayablesSummary,
} from './suppliers';

export interface SupplierPdfResult {
  blob: Blob;
  filename: string;
  validationCode: string;
}

const NAVY: [number, number, number] = [11, 31, 64];
const TEAL: [number, number, number] = [13, 148, 136];
const SLATE_TEXT: [number, number, number] = [30, 41, 59];
const MUTED_TEXT: [number, number, number] = [100, 116, 139];
const BORDER_GRAY: [number, number, number] = [216, 225, 238];
const PANEL_BG: [number, number, number] = [246, 249, 253];

function sanitizeFilenamePart(raw: string): string {
  return String(raw || 'Fornecedor')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-zA-Z0-9_-]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 48);
}

/**
 * Generates an official A4 "Ficha Cadastral de Fornecedor" PDF.
 * Returns a Blob + filename so callers can preview directly in FilePreviewModal
 * (`buildPdfPreviewTarget`) or trigger a download.
 */
export function generateSupplierSheetPdf(opts: {
  supplier: Supplier;
  companyName: string;
  provider: ProviderConfig;
  client?: Client | null;
  context?: ReportEmissionContext;
  actorName?: string;
  payables?: SupplierPayablesSummary;
  generatedAtIso?: string;
}): SupplierPdfResult {
  const { supplier, companyName, provider, payables } = opts;
  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
  const pageW = doc.internal.pageSize.getWidth();
  const pageH = doc.internal.pageSize.getHeight();
  const margin = 15;
  const usableW = pageW - margin * 2;
  const issuedDate = opts.generatedAtIso || new Date().toISOString().slice(0, 10);
  const identity = resolveReportIdentity({
    context: opts.context || (opts.client ? 'area_cliente' : 'escritorio_interno'),
    provider,
    client: opts.client,
  });
  const headerCompanyName = opts.client ? identity.razaoSocial : companyName || identity.razaoSocial;
  const headerSubline = opts.client
    ? [
        identity.cnpj ? `CNPJ/CPF: ${identity.cnpj}` : '',
        identity.telefone,
        identity.email,
      ]
        .filter(Boolean)
        .join(' · ') || formatStructuredAddress(opts.client.enderecoDetalhado, opts.client.end)
    : `Empresa vinculada: ${companyName}`;
  const validationCode = generateReportValidationCode([
    'fornecedor',
    supplier.codigo || supplier.id,
    identity.companyId,
    issuedDate,
  ]);

  // Top accent bar
  doc.setFillColor(...NAVY);
  doc.rect(0, 0, pageW, 28, 'F');
  doc.setFillColor(...TEAL);
  doc.rect(0, 28, pageW, 1.5, 'F');

  const cols = computeSafeHeaderColumns(pageW, margin, 0.34, 6);

  doc.setTextColor(255, 255, 255);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(13);
  doc.text(fitPdfText(doc, 'FICHA CADASTRAL DE FORNECEDOR', cols.leftMaxW), cols.leftX, 12.5);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.5);
  doc.setTextColor(203, 213, 225);
  doc.text(
    fitPdfText(doc, headerCompanyName, cols.leftMaxW),
    cols.leftX,
    18.5,
  );
  doc.text(
    fitPdfText(doc, headerSubline, cols.leftMaxW),
    cols.leftX,
    23.5,
  );

  // Right header metadata
  doc.setTextColor(255, 255, 255);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(11);
  doc.text(fitPdfText(doc, supplier.codigo || 'FOR-0000', cols.rightMaxW), cols.rightX, 12.5, {
    align: 'right',
  });
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.5);
  doc.setTextColor(203, 213, 225);
  const statusLabel = SUPPLIER_STATUS_META[supplier.status]?.label || supplier.status;
  doc.text(fitPdfText(doc, `Situação: ${statusLabel}`, cols.rightMaxW), cols.rightX, 18.5, {
    align: 'right',
  });
  doc.text(
    fitPdfText(doc, `Emitido em ${formatDate(issuedDate)} · ${validationCode}`, cols.rightMaxW),
    cols.rightX,
    23.5,
    { align: 'right' },
  );

  const emissionDateTime = formatEmissionDateTimeBr();

  let y = 37;

  const ensureSpace = (neededMm: number) => {
    if (y + neededMm > pageH - 22) {
      doc.addPage();
      y = 18;
    }
  };

  const drawSectionTitle = (title: string) => {
    ensureSpace(14);
    doc.setFillColor(...PANEL_BG);
    doc.setDrawColor(...BORDER_GRAY);
    doc.roundedRect(margin, y, usableW, 7.5, 1.5, 1.5, 'FD');
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(9);
    doc.setTextColor(...NAVY);
    doc.text(title.toUpperCase(), margin + 3, y + 5);
    y += 10.5;
  };

  const drawFieldRow = (fields: Array<{ label: string; value: string; weight?: number }>) => {
    ensureSpace(12);
    const totalWeight = fields.reduce((acc, f) => acc + (f.weight || 1), 0);
    let cursorX = margin;
    let maxRowH = 9.5;

    for (const field of fields) {
      const colW = (usableW * (field.weight || 1)) / totalWeight;
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(7.2);
      doc.setTextColor(...MUTED_TEXT);
      doc.text(fitPdfText(doc, field.label.toUpperCase(), colW - 3), cursorX, y);

      doc.setFont('helvetica', 'normal');
      doc.setFontSize(9);
      doc.setTextColor(...SLATE_TEXT);
      const lines = wrapPdfTextToBox(doc, field.value || '—', colW - 3, 2);
      lines.forEach((line, idx) => {
        doc.text(line, cursorX, y + 4.3 + idx * 4.2);
      });
      maxRowH = Math.max(maxRowH, 5.5 + Math.max(1, lines.length) * 4.2);
      cursorX += colW;
    }

    doc.setDrawColor(236, 241, 247);
    doc.line(margin, y + maxRowH - 1.2, pageW - margin, y + maxRowH - 1.2);
    y += maxRowH + 1.2;
  };

  // 1. Identificação & Enquadramento Fiscal
  drawSectionTitle('1. Identificação e Dados Fiscais');
  drawFieldRow([
    { label: 'Razão Social / Nome Completo', value: supplier.razaoSocial, weight: 2 },
    { label: 'Nome Fantasia', value: supplier.nomeFantasia || '—', weight: 1.2 },
  ]);
  drawFieldRow([
    {
      label: supplier.tipoPessoa === 'pf' ? 'CPF' : 'CNPJ',
      value: supplier.documento || 'Não informado',
    },
    { label: 'Tipo de Pessoa', value: supplier.tipoPessoa === 'pf' ? 'Pessoa Física (PF)' : 'Pessoa Jurídica (PJ)' },
    { label: 'Categoria', value: getSupplierCategoryLabel(supplier.categoria) },
  ]);
  drawFieldRow([
    { label: 'Inscrição Estadual (IE)', value: supplier.dadosFiscais?.inscricaoEstadual || '—' },
    { label: 'Inscrição Municipal (IM)', value: supplier.dadosFiscais?.inscricaoMunicipal || '—' },
    { label: 'Regime Tributário', value: getSupplierRegimeLabel(supplier.dadosFiscais?.regimeTributario) },
  ]);
  const retentions = getSupplierRetentionsList(supplier);
  drawFieldRow([
    { label: 'CNAE Principal', value: supplier.dadosFiscais?.cnaePrincipal || '—' },
    {
      label: 'Retenções Usuais',
      value: retentions.length > 0 ? retentions.join(', ') : 'Sem retenção padrão',
    },
    {
      label: 'Conta Contábil / Centro Custo',
      value:
        [supplier.dadosFiscais?.contaContabilSugerida, supplier.dadosFiscais?.centroCustoPadrao]
          .filter(Boolean)
          .join(' · ') || '—',
    },
  ]);

  // 2. Contato e Localização
  drawSectionTitle('2. Contato e Endereço');
  drawFieldRow([
    { label: 'Contato Principal', value: supplier.contatoNome || '—' },
    { label: 'Cargo / Setor', value: supplier.contatoCargo || '—' },
    { label: 'Telefone / WhatsApp', value: [supplier.telefone, supplier.whatsapp].filter(Boolean).join(' · ') || '—' },
  ]);
  drawFieldRow([
    { label: 'E-mail Principal', value: supplier.email || '—' },
    { label: 'E-mail Financeiro', value: supplier.emailFinanceiro || '—' },
    { label: 'Website', value: supplier.site || '—' },
  ]);
  drawFieldRow([
    {
      label: 'Endereço Completo',
      value: supplier.endereco || 'Não informado',
      weight: 3,
    },
  ]);

  // 3. Dados Bancários, PIX e Condições Comerciais
  drawSectionTitle('3. Dados Bancários, PIX e Condições Comerciais');
  const bank = supplier.dadosBancarios;
  const accountTypeLabel =
    SUPPLIER_ACCOUNT_TYPES.find((t) => t.value === bank?.tipoConta)?.label || '—';
  drawFieldRow([
    { label: 'Banco', value: bank?.banco || '—' },
    { label: 'Agência', value: bank?.agencia || '—' },
    { label: 'Conta', value: bank?.conta || '—' },
    { label: 'Tipo de Conta', value: accountTypeLabel },
  ]);
  drawFieldRow([
    { label: 'Titular da Conta', value: bank?.titular || supplier.razaoSocial, weight: 1.5 },
    {
      label: 'Chave PIX',
      value: bank?.pixChave
        ? `${bank.pixTipo ? `[${bank.pixTipo.toUpperCase()}] ` : ''}${bank.pixChave}`
        : 'Não informada',
      weight: 1.5,
    },
  ]);
  drawFieldRow([
    { label: 'Forma de Pagamento Padrão', value: bank?.formaPagamentoPadrao || '—' },
    { label: 'Prazo Padrão', value: bank?.prazoPadrao || '—' },
    {
      label: 'Limite de Crédito',
      value: bank?.limiteCredito && bank.limiteCredito > 0 ? brl(bank.limiteCredito) : '—',
    },
  ]);
  if (supplier.condicoesComerciais) {
    drawFieldRow([
      { label: 'Condições Comerciais', value: supplier.condicoesComerciais, weight: 3 },
    ]);
  }

  // 4. Resumo Financeiro em Contas a Pagar
  if (payables) {
    drawSectionTitle('4. Posição Financeira (Contas a Pagar)');
    drawFieldRow([
      { label: 'Títulos Vinculados', value: `${payables.totalCount} lançamento(s)` },
      { label: 'Em Aberto', value: `${payables.openCount} · ${brl(payables.openAmount)}` },
      { label: 'Liquidados', value: `${payables.paidCount} · ${brl(payables.paidAmount)}` },
      { label: 'Volume Total', value: brl(payables.totalAmount) },
    ]);
  }

  // 5. Observações & Governança
  if (supplier.observacoes) {
    drawSectionTitle('Observações Internas / Notas');
    ensureSpace(16);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8.8);
    doc.setTextColor(...SLATE_TEXT);
    const obsLines = wrapPdfTextToBox(doc, supplier.observacoes, usableW, 6);
    obsLines.forEach((line) => {
      doc.text(line, margin, y);
      y += 4.3;
    });
    y += 3;
  }

  // Footer on all pages with dynamic company identification
  const footer = resolvePdfFooterLines(provider, identity.footerCompanyLine);
  const footerLine1 = opts.client ? `${identity.footerCompanyLine} · Validação ${validationCode}` : footer.line1;
  const footerLine2 = opts.client
    ? [identity.footerContactLine, `Emitido em ${emissionDateTime}`, opts.actorName ? `Resp.: ${opts.actorName}` : '']
        .filter(Boolean)
        .join(' · ')
    : [footer.line2, `Emitido em ${emissionDateTime}`, `Validação ${validationCode}`].filter(Boolean).join(' · ');
  const pageCount = doc.getNumberOfPages();
  for (let p = 1; p <= pageCount; p += 1) {
    doc.setPage(p);
    doc.setDrawColor(...BORDER_GRAY);
    doc.line(margin, pageH - 14.5, pageW - margin, pageH - 14.5);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.4);
    doc.setTextColor(...MUTED_TEXT);
    if (footerLine1) {
      doc.text(fitPdfText(doc, footerLine1, usableW - 28), margin, pageH - 9.8);
    }
    if (footerLine2) {
      doc.setFontSize(6.7);
      doc.text(fitPdfText(doc, footerLine2, usableW), margin, pageH - 5.8);
    }
    if (footer.showPageNumber) {
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(7.4);
      doc.text(`Página ${p} de ${pageCount}`, pageW - margin, pageH - 9.8, { align: 'right' });
    }
  }

  const blob = doc.output('blob');
  const safeName = sanitizeFilenamePart(supplier.razaoSocial);
  const filename = `Ficha_Fornecedor_${supplier.codigo || 'FOR'}_${safeName}.pdf`;
  return { blob, filename, validationCode };
}
