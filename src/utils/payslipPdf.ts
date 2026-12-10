import { jsPDF } from 'jspdf';
import {
  Client,
  HrEmployee,
  HrLeaveRecord,
  HrPayrollBatch,
  ProviderConfig,
} from '../types/apex';
import { resolveOfficeDocumentBrand } from './brandMedia';
import {
  DEFAULT_DP_DOCUMENT_TEMPLATE,
  DpDocumentTemplateId,
  pickPayslipQuote,
} from './dpDocumentTemplates';
import { brl, formatDate, monthLabel, todayIso } from './format';
import { PAYROLL_CALC_KIND_LABELS, PayrollCalculationResult } from './payrollCalc';
import { stampPdfFooterOnAllPages } from './pdfFooter';
import { computeSafeHeaderColumns, fitPdfText } from './pdfLayout';

type Rgb = [number, number, number];
const NAVY: Rgb = [7, 27, 45];
const TEAL: Rgb = [10, 56, 62];
const GOLD: Rgb = [212, 152, 26];
const MUTED: Rgb = [71, 88, 108];
const BORDER: Rgb = [208, 220, 230];
const SOFT: Rgb = [243, 247, 250];
const CLASSIC_INK: Rgb = [20, 20, 20];
const CLASSIC_GRAY: Rgb = [232, 234, 238];
const CLASSIC_LINE: Rgb = [40, 40, 40];

const FULL_MONTHS_PT = [
  'Janeiro',
  'Fevereiro',
  'Março',
  'Abril',
  'Maio',
  'Junho',
  'Julho',
  'Agosto',
  'Setembro',
  'Outubro',
  'Novembro',
  'Dezembro',
];

const money = (v: number): string => brl(v).replace(/\u00a0/g, ' ');

const numBr = (v: number): string =>
  (Number.isFinite(v) ? v : 0).toLocaleString('pt-BR', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });

const fullCompetenceLabel = (competencia: string): string => {
  const [year, month] = (competencia || '').split('-');
  const idx = Number(month) - 1;
  if (year && idx >= 0 && idx < 12) {
    return `${FULL_MONTHS_PT[idx]} de ${year}`;
  }
  return monthLabel(competencia);
};

const extractIrrfPercentLabel = (faixaIrrf?: string): string => {
  if (!faixaIrrf) return '00.00';
  const match = faixaIrrf.match(/(\d+(?:[.,]\d+)?)\s*%/);
  if (!match) return '00.00';
  const n = Number(match[1].replace(',', '.'));
  if (!Number.isFinite(n) || n <= 0) return '00.00';
  return n.toFixed(2).padStart(5, '0');
};

const cleanFile = (raw: string): string =>
  (raw || 'colaborador')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^\w]+/g, '-')
    .replace(/^-|-$/g, '')
    .toLowerCase();

export interface PayslipEmployeeInfo
  extends Pick<HrEmployee, 'nome' | 'cpf' | 'cargo' | 'dataAdmissao' | 'salario'> {
  matricula?: string;
  cbo?: string;
  ctps?: string;
  ctpsSerie?: string;
  ctpsUf?: string;
  departamento?: string;
  dadosBancarios?: HrEmployee['dadosBancarios'];
  afastamentoAviso?: string;
}

export interface GeneratePayslipParams {
  client: Client;
  employee: PayslipEmployeeInfo;
  competencia: string;
  calc: PayrollCalculationResult;
  provider: ProviderConfig;
  template?: DpDocumentTemplateId;
  customMessage?: string;
}

// ============================================================================
// MODELO 1 — PADRÃO CONTÁBIL CLÁSSICO (2 VIAS POR FOLHA A4 · FIEL AO ANEXO)
// ============================================================================
function drawClassicTwoViaPayslipPage(doc: jsPDF, params: GeneratePayslipParams): void {
  const { client, employee, competencia, calc } = params;
  const pageW = 210;
  const margin = 9;
  const w = pageW - margin * 2; // 192mm
  const refFull = fullCompetenceLabel(competencia);
  const compCode = (client.codigo || '001').replace(/^CLI-/i, '');
  const matCode = (employee.matricula || '0001').replace(/^MAT-/i, '');
  const quote =
    params.customMessage ||
    pickPayslipQuote(`${employee.cpf || employee.nome}-${competencia}`);
  const irrfPct = extractIrrfPercentLabel(calc.faixaIrrf);

  const drawSingleVia = (topY: number, viaLabel: string) => {
    const titleH = 6.5;
    const empHeaderH = 13.5;
    const workerHeaderH = 9.5;
    const tblHeaderH = 6;
    const tblBodyH = 54;
    const totalsH = 12;
    const basesH = 9;
    const boxTotalH = titleH + empHeaderH + workerHeaderH + tblHeaderH + tblBodyH + totalsH + basesH;

    // Outer frame
    doc.setDrawColor(...CLASSIC_LINE);
    doc.setLineWidth(0.35);
    doc.rect(margin, topY, w, boxTotalH);

    // 1. Title Bar
    let y = topY;
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(11.5);
    doc.setTextColor(...CLASSIC_INK);
    doc.text('RECIBO DE PAGAMENTO', pageW / 2, y + 4.7, { align: 'center' });
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(6.2);
    doc.setTextColor(100, 100, 100);
    doc.text(viaLabel, margin + w - 2, y + 4.5, { align: 'right' });
    y += titleH;
    doc.line(margin, y, margin + w, y);

    // 2. Employer Band
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8.2);
    doc.setTextColor(...CLASSIC_INK);
    doc.text(
      fitPdfText(doc, `${compCode}-${client.nome.toUpperCase()}`, w - 6),
      margin + 2.2,
      y + 4.1,
    );
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.6);
    doc.text(
      fitPdfText(doc, (client.end || 'Endereço não cadastrado').toUpperCase(), w - 6),
      margin + 2.2,
      y + 8.1,
    );
    doc.text(
      fitPdfText(doc, `CNPJ : ${client.doc || 'Não informado'}`, w * 0.56),
      margin + 2.2,
      y + 12.1,
    );
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.8);
    doc.text(`Ref.: ${refFull}`, margin + w - 2.2, y + 12.1, { align: 'right' });
    y += empHeaderH;
    doc.line(margin, y, margin + w, y);

    // 3. Employee Band
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8.2);
    doc.text(
      fitPdfText(doc, `${matCode}-${employee.nome.toUpperCase()}`, w - 48),
      margin + 2.2,
      y + 4,
    );
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.5);
    doc.text(
      `C.B.O.: ${employee.cbo || '—'}`,
      margin + w - 2.2,
      y + 4,
      { align: 'right' },
    );
    doc.text(
      fitPdfText(doc, `FUNÇÃO : ${(employee.cargo || '—').toUpperCase()}`, 82),
      margin + 2.2,
      y + 8.1,
    );
    doc.text(
      `ADMISSÃO : ${formatDate(employee.dataAdmissao)}`,
      margin + 90,
      y + 8.1,
    );
    doc.text(
      `CPF: ${employee.cpf || '—'}`,
      margin + w - 2.2,
      y + 8.1,
      { align: 'right' },
    );
    y += workerHeaderH;
    doc.line(margin, y, margin + w, y);

    // 4. Rubric Table Header + Vertical Columns
    // Columns: Cod (14) | HISTÓRICO (101) | REF. (18) | VENCIMENTOS (29.5) | DESCONTOS (29.5) = 192
    const cols = [14, 101, 18, 29.5, 29.5];
    const colXs = [
      margin,
      margin + cols[0],
      margin + cols[0] + cols[1],
      margin + cols[0] + cols[1] + cols[2],
      margin + cols[0] + cols[1] + cols[2] + cols[3],
    ];

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.8);
    doc.text('Cod', colXs[0] + cols[0] / 2, y + 4.2, { align: 'center' });
    doc.text('H I S T Ó R I C O', colXs[1] + cols[1] / 2, y + 4.2, { align: 'center' });
    doc.text('REF.', colXs[2] + cols[2] / 2, y + 4.2, { align: 'center' });
    doc.text('VENCIMENTOS', colXs[3] + cols[3] / 2, y + 4.2, { align: 'center' });
    doc.text('DESCONTOS', colXs[4] + cols[4] / 2, y + 4.2, { align: 'center' });

    const tblStartY = y;
    y += tblHeaderH;
    doc.line(margin, y, margin + w, y);

    // Vertical rules spanning header + body
    const tblEndY = y + tblBodyH;
    for (let i = 1; i < colXs.length; i += 1) {
      doc.line(colXs[i], tblStartY, colXs[i], tblEndY);
    }

    // Rubric rows
    let ry = y + 3.8;
    const maxItems = Math.min(calc.itens.length, 12);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.7);
    doc.setTextColor(...CLASSIC_INK);
    for (let i = 0; i < maxItems; i += 1) {
      const item = calc.itens[i];
      doc.text(fitPdfText(doc, item.codigo || '', cols[0] - 2), colXs[0] + 1.8, ry);
      doc.text(
        fitPdfText(doc, (item.descricao || '').toUpperCase(), cols[1] - 3),
        colXs[1] + 1.8,
        ry,
      );
      doc.text(
        fitPdfText(doc, item.referencia || '', cols[2] - 2),
        colXs[2] + cols[2] - 1.8,
        ry,
        { align: 'right' },
      );
      if (item.provento > 0) {
        doc.text(numBr(item.provento), colXs[3] + cols[3] - 1.8, ry, { align: 'right' });
      }
      if (item.desconto > 0) {
        doc.text(numBr(item.desconto), colXs[4] + cols[4] - 1.8, ry, { align: 'right' });
      }
      ry += 4.3;
    }

    // 5. Totals & Message Band
    y = tblEndY;
    doc.line(margin, y, margin + w, y);
    const rightTotalsX = colXs[3];
    doc.line(rightTotalsX, y, rightTotalsX, y + totalsH);
    doc.line(colXs[4], y, colXs[4], y + totalsH);
    doc.line(rightTotalsX, y + 6, margin + w, y + 6);

    // Shaded net cell
    doc.setFillColor(...CLASSIC_GRAY);
    doc.rect(rightTotalsX + 0.2, y + 6.2, cols[3] + cols[4] - 0.4, 5.6, 'F');

    // Left message + leave notice
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.2);
    doc.setTextColor(...CLASSIC_INK);
    const quoteLines = doc.splitTextToSize(quote, rightTotalsX - margin - 4);
    doc.text(quoteLines.slice(0, 2), margin + 1.8, y + 3.6);
    if (employee.afastamentoAviso) {
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(6.9);
      doc.text(
        fitPdfText(doc, employee.afastamentoAviso, rightTotalsX - margin - 4),
        margin + 1.8,
        y + 10.6,
      );
    }

    // Right totals values
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.8);
    doc.text(numBr(calc.totalProventos), colXs[3] + cols[3] - 1.8, y + 4.2, { align: 'right' });
    doc.text(numBr(calc.totalDescontos), colXs[4] + cols[4] - 1.8, y + 4.2, { align: 'right' });

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(7.8);
    doc.text('TOTAL LÍQUIDO ==>', colXs[3] + 1.4, y + 10.2);
    doc.text(numBr(calc.valorLiquido), colXs[4] + cols[4] - 1.8, y + 10.2, { align: 'right' });

    // 6. 6-Column Calculation Bases Strip
    y += totalsH;
    doc.line(margin, y, margin + w, y);
    const baseCols = [37, 36, 36, 29, 34, 20]; // sum = 192
    const baseData: Array<[string, string]> = [
      ['Salário Base', numBr(employee.salario)],
      ['Base I.N.S.S.', numBr(calc.baseInss)],
      ['Base F.G.T.S.', numBr(calc.baseFgts)],
      ['Vl. F.G.T.S.', numBr(calc.valorFgts)],
      ['Base I.R.R.F.', numBr(calc.baseIrrf)],
      ['%', irrfPct],
    ];
    let bx = margin;
    baseData.forEach(([lbl, val], idx) => {
      if (idx > 0) doc.line(bx, y, bx, y + basesH);
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(7.1);
      doc.setTextColor(...CLASSIC_INK);
      doc.text(lbl, bx + baseCols[idx] / 2, y + 3.4, { align: 'center' });
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(7.8);
      doc.text(val, bx + baseCols[idx] - 1.8, y + 7.7, { align: 'right' });
      bx += baseCols[idx];
    });

    // 7. Legal Receipt Declaration & Signature
    const signY = topY + boxTotalH + 4.2;
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.6);
    doc.setTextColor(...CLASSIC_INK);
    doc.text('DECLARO QUE RECEBI OS VENCIMENTOS ACIMA DESCRITOS', pageW / 2, signY, {
      align: 'center',
    });
    doc.setLineWidth(0.3);
    doc.line(margin, signY + 7.2, margin + 102, signY + 7.2);
    doc.text(',  ____ / ____ / ________', margin + 104, signY + 7.2);
  };

  // Via 1 (Empregador) + Cut Guide + Via 2 (Empregado)
  drawSingleVia(8, '1ª VIA — EMPREGADOR');

  doc.setDrawColor(160, 160, 160);
  doc.setLineWidth(0.2);
  doc.setLineDashPattern([2, 2], 0);
  doc.line(margin, 141.5, pageW - margin, 141.5);
  doc.setLineDashPattern([], 0);

  drawSingleVia(145.5, '2ª VIA — EMPREGADO');
}

// ============================================================================
// MODELO 2 — CORPORATIVO MODERNO APEX (1 VIA EXECUTIVA · DIGITAL / ART. 464 CLT)
// ============================================================================
function drawCorporateModernPayslipPage(doc: jsPDF, params: GeneratePayslipParams): void {
  const { client, employee, competencia, calc, provider } = params;
  const pageW = 210;
  const margin = 14;
  const w = pageW - margin * 2;
  const today = todayIso();
  const irrfPct = extractIrrfPercentLabel(calc.faixaIrrf);

  // Header
  doc.setFillColor(...NAVY);
  doc.roundedRect(margin, 12, w, 20, 2.8, 2.8, 'F');
  doc.setFillColor(...TEAL);
  doc.triangle(margin + w - 54, 12, margin + w, 12, margin + w, 32, 'F');
  doc.setFillColor(...GOLD);
  doc.rect(margin, 31.2, w, 1.1, 'F');

  const headerCols = computeSafeHeaderColumns(pageW, margin + 4, 0.38, 6);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(12);
  doc.setTextColor(255, 255, 255);
  doc.text(fitPdfText(doc, 'RECIBO DE PAGAMENTO DE SALÁRIO (HOLERITE)', w - 8), margin + 4, 20);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.2);
  doc.setTextColor(214, 228, 238);
  doc.text(
    fitPdfText(
      doc,
      `${PAYROLL_CALC_KIND_LABELS[calc.kind]} · Competência: ${fullCompetenceLabel(competencia)}`,
      headerCols.leftMaxW,
    ),
    headerCols.leftX,
    27,
  );
  const officeBrand = resolveOfficeDocumentBrand(provider);
  doc.text(
    fitPdfText(
      doc,
      `${provider.nome}${officeBrand.slogan ? ` · ${officeBrand.slogan}` : ''}`,
      headerCols.rightMaxW,
    ),
    headerCols.rightX,
    27,
    { align: 'right' },
  );

  // Employer & Employee Box
  let y = 36;
  doc.setDrawColor(...BORDER);
  doc.setFillColor(...SOFT);
  doc.roundedRect(margin, y, w, 31, 3, 3, 'FD');

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8.2);
  doc.setTextColor(...NAVY);
  doc.text(
    fitPdfText(doc, `EMPREGADOR: ${client.nome}${client.codigo ? ` (${client.codigo})` : ''}`, w - 6),
    margin + 3.5,
    y + 5.6,
  );
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(7.8);
  doc.setTextColor(...MUTED);
  doc.text(fitPdfText(doc, `CNPJ/CPF: ${client.doc || 'Não informado'}`, 64), margin + 3.5, y + 10.6);
  if (client.end) {
    doc.text(fitPdfText(doc, `Endereço: ${client.end}`, w - 74), pageW - margin - 3.5, y + 10.6, {
      align: 'right',
    });
  }

  doc.setDrawColor(...BORDER);
  doc.line(margin + 3.5, y + 13.8, margin + w - 3.5, y + 13.8);

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8.3);
  doc.setTextColor(...NAVY);
  doc.text(
    fitPdfText(
      doc,
      `COLABORADOR: ${employee.matricula ? `${employee.matricula} · ` : ''}${employee.nome}`,
      w - 46,
    ),
    margin + 3.5,
    y + 19,
  );
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(7.8);
  doc.setTextColor(...MUTED);
  doc.text(
    `Admissão: ${formatDate(employee.dataAdmissao)}`,
    pageW - margin - 3.5,
    y + 19,
    { align: 'right' },
  );
  doc.text(
    fitPdfText(
      doc,
      `CPF: ${employee.cpf || '—'} · CBO: ${employee.cbo || '—'} · Cargo: ${employee.cargo || '—'}`,
      w - 7,
    ),
    margin + 3.5,
    y + 24,
  );

  const bankLine = employee.dadosBancarios?.pixChave
    ? `Crédito PIX: ${employee.dadosBancarios.pixChave}`
    : employee.dadosBancarios?.banco
      ? `Banco: ${employee.dadosBancarios.banco} Ag. ${employee.dadosBancarios.agencia || '—'} Conta ${employee.dadosBancarios.conta || '—'}`
      : 'Pagamento conforme Art. 464 CLT (comprovante bancário ou quitação assinada)';
  doc.text(fitPdfText(doc, bankLine, w - 7), margin + 3.5, y + 28.6);

  // Items table
  y = 71;
  const cols = [18, 86, 20, 29, 29];
  doc.setFillColor(...NAVY);
  doc.roundedRect(margin, y, w, 7.4, 2, 2, 'F');
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8);
  doc.setTextColor(255, 255, 255);
  const headers = ['Cód.', 'Descrição da Verba (eSocial)', 'Ref.', 'Vencimentos', 'Descontos'];
  let x = margin;
  headers.forEach((h, idx) => {
    const alignRight = idx >= 3;
    doc.text(h, alignRight ? x + cols[idx] - 2 : x + 2, y + 5, {
      align: alignRight ? 'right' : 'left',
    });
    x += cols[idx];
  });
  y += 7.4;

  calc.itens.forEach((item, idx) => {
    if (idx % 2 === 1) {
      doc.setFillColor(...SOFT);
      doc.rect(margin, y, w, 7, 'F');
    }
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8.1);
    doc.setTextColor(...NAVY);
    let cx = margin;
    doc.text(fitPdfText(doc, item.codigo, cols[0] - 3), cx + 2, y + 4.8);
    cx += cols[0];
    doc.text(fitPdfText(doc, item.descricao, cols[1] - 4), cx + 2, y + 4.8);
    cx += cols[1];
    doc.text(fitPdfText(doc, item.referencia, cols[2] - 3), cx + 2, y + 4.8);
    cx += cols[2];
    doc.text(item.provento > 0 ? money(item.provento) : '', cx + cols[3] - 2, y + 4.8, {
      align: 'right',
    });
    cx += cols[3];
    doc.text(item.desconto > 0 ? money(item.desconto) : '', cx + cols[4] - 2, y + 4.8, {
      align: 'right',
    });
    doc.setDrawColor(...BORDER);
    doc.line(margin, y + 7, margin + w, y + 7);
    y += 7;
  });

  if (employee.afastamentoAviso) {
    y += 3;
    doc.setFillColor(254, 243, 199);
    doc.setDrawColor(217, 119, 6);
    doc.roundedRect(margin, y, w, 8, 2, 2, 'FD');
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(7.8);
    doc.setTextColor(146, 64, 14);
    doc.text(fitPdfText(doc, employee.afastamentoAviso, w - 6), margin + 3, y + 5.2);
    y += 9;
  }

  // Totals box
  y += 4;
  doc.setFillColor(...SOFT);
  doc.setDrawColor(...BORDER);
  doc.roundedRect(margin, y, w, 17, 2.8, 2.8, 'FD');

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8.5);
  doc.setTextColor(...NAVY);
  doc.text('Total de Vencimentos:', margin + 4, y + 6.4);
  doc.text(money(calc.totalProventos), margin + 78, y + 6.4, { align: 'right' });

  doc.text('Total de Descontos:', margin + 4, y + 12.6);
  doc.text(money(calc.totalDescontos), margin + 78, y + 12.6, { align: 'right' });

  doc.setFillColor(...NAVY);
  doc.roundedRect(margin + 94, y + 2.2, w - 98, 12.6, 2.4, 2.4, 'F');
  doc.setTextColor(...GOLD);
  doc.setFontSize(7.6);
  doc.text('VALOR LÍQUIDO A RECEBER', margin + 98, y + 6.4);
  doc.setTextColor(255, 255, 255);
  doc.setFontSize(11.8);
  doc.text(fitPdfText(doc, money(calc.valorLiquido), w - 106), margin + w - 7, y + 11.8, {
    align: 'right',
  });

  // 6-Column Statutory Calculation Bases
  y += 21;
  doc.setFillColor(255, 255, 255);
  doc.setDrawColor(...BORDER);
  doc.roundedRect(margin, y, w, 14, 2.8, 2.8, 'FD');
  const baseCols = [33, 33, 33, 31, 34, 18]; // sum 182
  const bases: Array<[string, string]> = [
    ['Salário Base', money(employee.salario)],
    ['Base Cálc. INSS', money(calc.baseInss)],
    ['Base Cálc. FGTS', money(calc.baseFgts)],
    ['FGTS do Mês (8%)', money(calc.valorFgts)],
    ['Base Cálc. IRRF', money(calc.baseIrrf)],
    ['Faixa %', `${irrfPct}%`],
  ];
  let bx = margin;
  bases.forEach(([lbl, val], idx) => {
    if (idx > 0) doc.line(bx, y + 1, bx, y + 13);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(6.9);
    doc.setTextColor(...MUTED);
    doc.text(fitPdfText(doc, lbl, baseCols[idx] - 3), bx + 2.2, y + 5);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8);
    doc.setTextColor(...NAVY);
    doc.text(fitPdfText(doc, val, baseCols[idx] - 3), bx + 2.2, y + 10.6);
    bx += baseCols[idx];
  });

  // Legal Note & Signature Block
  y += 22;
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8);
  doc.setTextColor(...MUTED);
  doc.text(
    'Declaro ter recebido a importância líquida discriminada neste recibo de pagamento (Art. 464 da CLT e Lei 8.036/90).',
    margin,
    y,
  );
  y += 15;
  doc.setDrawColor(...NAVY);
  doc.line(margin, y, margin + 70, y);
  doc.line(margin + 90, y, margin + w, y);
  doc.setFontSize(7.6);
  doc.text(`Data: ${formatDate(today)}`, margin, y + 4.8);
  doc.text(fitPdfText(doc, `Assinatura: ${employee.nome}`, w - 90), margin + 90, y + 4.8);
}

// ============================================================================
// MODELO 3 — BANCÁRIO / ENVELOPADO (2 VIAS + CANHOTO DESTACÁVEL LATERAL)
// ============================================================================
function drawBankEnvelopeTwoViaPayslipPage(doc: jsPDF, params: GeneratePayslipParams): void {
  const { client, employee, competencia, calc } = params;
  const pageW = 210;
  const margin = 8;
  const totalW = pageW - margin * 2; // 194mm
  const stubW = 46; // right detachable receipt stub
  const gap = 3;
  const mainW = totalW - stubW - gap; // 145mm
  const stubX = margin + mainW + gap;
  const refFull = fullCompetenceLabel(competencia);
  const irrfPct = extractIrrfPercentLabel(calc.faixaIrrf);

  const drawViaWithStub = (topY: number, viaTag: string) => {
    const boxH = 123;

    // LEFT MAIN PAYSLIP ENVELOPE
    doc.setDrawColor(50, 65, 85);
    doc.setLineWidth(0.35);
    doc.roundedRect(margin, topY, mainW, boxH, 1.5, 1.5);

    // Header strip
    doc.setFillColor(236, 242, 248);
    doc.rect(margin + 0.2, topY + 0.2, mainW - 0.4, 8, 'F');
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8.8);
    doc.setTextColor(...NAVY);
    doc.text('DEMONSTRATIVO DE PAGAMENTO DE SALÁRIO', margin + 2.5, topY + 5.2);
    doc.setFontSize(7.2);
    doc.text(`${viaTag} · ${refFull}`, margin + mainW - 2.5, topY + 5.2, { align: 'right' });

    let y = topY + 8.2;
    doc.line(margin, y, margin + mainW, y);

    // Employer & Worker compact info
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(7.6);
    doc.setTextColor(...NAVY);
    doc.text(fitPdfText(doc, client.nome.toUpperCase(), mainW - 46), margin + 2.5, y + 4);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.2);
    doc.setTextColor(...MUTED);
    doc.text(`CNPJ: ${client.doc || '—'}`, margin + mainW - 2.5, y + 4, { align: 'right' });
    doc.text(fitPdfText(doc, client.end || '—', mainW - 5), margin + 2.5, y + 7.8);

    y += 9.8;
    doc.line(margin, y, margin + mainW, y);

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(7.7);
    doc.setTextColor(...NAVY);
    doc.text(
      fitPdfText(doc, `${employee.matricula || '0001'} - ${employee.nome.toUpperCase()}`, mainW - 42),
      margin + 2.5,
      y + 4,
    );
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.1);
    doc.setTextColor(...MUTED);
    doc.text(`CPF: ${employee.cpf || '—'}`, margin + mainW - 2.5, y + 4, { align: 'right' });
    doc.text(
      fitPdfText(
        doc,
        `Função: ${employee.cargo || '—'} · CBO: ${employee.cbo || '—'} · Adm.: ${formatDate(employee.dataAdmissao)}`,
        mainW - 5,
      ),
      margin + 2.5,
      y + 7.8,
    );

    y += 9.8;
    doc.line(margin, y, margin + mainW, y);

    // Rubric table (145mm = 11 + 68 + 14 + 26 + 26)
    const cols = [11, 68, 14, 26, 26];
    const xs = [
      margin,
      margin + cols[0],
      margin + cols[0] + cols[1],
      margin + cols[0] + cols[1] + cols[2],
      margin + cols[0] + cols[1] + cols[2] + cols[3],
    ];
    doc.setFillColor(245, 247, 250);
    doc.rect(margin + 0.2, y + 0.2, mainW - 0.4, 5.6, 'F');
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(6.9);
    doc.setTextColor(...NAVY);
    doc.text('Cód', xs[0] + 1.5, y + 3.9);
    doc.text('Evento / Rubrica', xs[1] + 1.5, y + 3.9);
    doc.text('Ref.', xs[2] + cols[2] - 1.5, y + 3.9, { align: 'right' });
    doc.text('Vencimentos', xs[3] + cols[3] - 1.5, y + 3.9, { align: 'right' });
    doc.text('Descontos', xs[4] + cols[4] - 1.5, y + 3.9, { align: 'right' });

    const bodyStart = y + 5.8;
    const bodyH = 60;
    doc.line(margin, bodyStart, margin + mainW, bodyStart);
    for (let i = 1; i < xs.length; i += 1) {
      doc.line(xs[i], y, xs[i], bodyStart + bodyH);
    }

    let ry = bodyStart + 3.8;
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.1);
    doc.setTextColor(...CLASSIC_INK);
    calc.itens.slice(0, 12).forEach((item) => {
      doc.text(fitPdfText(doc, item.codigo, cols[0] - 2), xs[0] + 1.2, ry);
      doc.text(fitPdfText(doc, item.descricao, cols[1] - 2.5), xs[1] + 1.2, ry);
      doc.text(fitPdfText(doc, item.referencia, cols[2] - 2), xs[2] + cols[2] - 1.2, ry, {
        align: 'right',
      });
      if (item.provento > 0) {
        doc.text(numBr(item.provento), xs[3] + cols[3] - 1.2, ry, { align: 'right' });
      }
      if (item.desconto > 0) {
        doc.text(numBr(item.desconto), xs[4] + cols[4] - 1.2, ry, { align: 'right' });
      }
      ry += 4.6;
    });

    // Totals + Bank info row
    y = bodyStart + bodyH;
    doc.line(margin, y, margin + mainW, y);
    const totH = 12;
    doc.line(xs[3], y, xs[3], y + totH);
    doc.line(xs[4], y, xs[4], y + totH);
    doc.line(xs[3], y + 5.8, margin + mainW, y + 5.8);
    doc.setFillColor(236, 242, 248);
    doc.rect(xs[3] + 0.2, y + 6, cols[3] + cols[4] - 0.4, 5.8, 'F');

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(6.8);
    doc.setTextColor(...MUTED);
    const bankTxt = employee.dadosBancarios?.pixChave
      ? `Crédito PIX: ${employee.dadosBancarios.pixChave}`
      : employee.dadosBancarios?.banco
        ? `Banco: ${employee.dadosBancarios.banco} · Ag ${employee.dadosBancarios.agencia || '—'} · Cc ${employee.dadosBancarios.conta || '—'}`
        : 'Crédito em conta / Quitação mediante assinatura no canhoto lateral.';
    doc.text(fitPdfText(doc, bankTxt, xs[3] - margin - 3), margin + 2, y + 4.2);
    if (employee.afastamentoAviso) {
      doc.setFont('helvetica', 'bold');
      doc.text(fitPdfText(doc, employee.afastamentoAviso, xs[3] - margin - 3), margin + 2, y + 9.2);
    }

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.4);
    doc.setTextColor(...CLASSIC_INK);
    doc.text(numBr(calc.totalProventos), xs[3] + cols[3] - 1.2, y + 4.1, { align: 'right' });
    doc.text(numBr(calc.totalDescontos), xs[4] + cols[4] - 1.2, y + 4.1, { align: 'right' });
    doc.setFont('helvetica', 'bold');
    doc.text('LÍQUIDO', xs[3] + 1.5, y + 10);
    doc.text(numBr(calc.valorLiquido), xs[4] + cols[4] - 1.2, y + 10, { align: 'right' });

    // Bottom 6 Bases Strip
    y += totH;
    doc.line(margin, y, margin + mainW, y);
    const bH = topY + boxH - y;
    const bCols = [26, 26, 26, 24, 27, 16]; // sum 145
    const bVals: Array<[string, string]> = [
      ['Sal. Base', numBr(employee.salario)],
      ['Base INSS', numBr(calc.baseInss)],
      ['Base FGTS', numBr(calc.baseFgts)],
      ['FGTS Mês', numBr(calc.valorFgts)],
      ['Base IRRF', numBr(calc.baseIrrf)],
      ['%', irrfPct],
    ];
    let bx = margin;
    bVals.forEach(([l, v], idx) => {
      if (idx > 0) doc.line(bx, y, bx, y + bH);
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(6.2);
      doc.setTextColor(...MUTED);
      doc.text(l, bx + bCols[idx] / 2, y + 3.2, { align: 'center' });
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(7.1);
      doc.setTextColor(...NAVY);
      doc.text(v, bx + bCols[idx] - 1.4, y + bH - 2, { align: 'right' });
      bx += bCols[idx];
    });

    // VERTICAL PERFORATION LINE
    doc.setDrawColor(140, 150, 165);
    doc.setLineWidth(0.25);
    doc.setLineDashPattern([1.5, 1.5], 0);
    doc.line(margin + mainW + gap / 2, topY, margin + mainW + gap / 2, topY + boxH);
    doc.setLineDashPattern([], 0);

    // RIGHT DETACHABLE CANHOTO DE QUITAÇÃO
    doc.setDrawColor(50, 65, 85);
    doc.setLineWidth(0.35);
    doc.roundedRect(stubX, topY, stubW, boxH, 1.5, 1.5);
    doc.setFillColor(...NAVY);
    doc.rect(stubX + 0.2, topY + 0.2, stubW - 0.4, 10, 'F');
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(7.2);
    doc.setTextColor(255, 255, 255);
    doc.text('CANHOTO DE QUITAÇÃO', stubX + stubW / 2, topY + 4.4, { align: 'center' });
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(6.2);
    doc.text('ART. 464 CLT · DESTACAR', stubX + stubW / 2, topY + 8.2, { align: 'center' });

    let sy = topY + 15;
    const writeStubField = (label: string, val: string, boldVal = false) => {
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(6.2);
      doc.setTextColor(...MUTED);
      doc.text(label, stubX + 2.2, sy);
      doc.setFont('helvetica', boldVal ? 'bold' : 'normal');
      doc.setFontSize(7.3);
      doc.setTextColor(...NAVY);
      const lines = doc.splitTextToSize(val || '—', stubW - 4.4);
      doc.text(lines.slice(0, 2), stubX + 2.2, sy + 3.6);
      sy += lines.length > 1 ? 11.2 : 8.5;
    };

    writeStubField('Competência:', refFull, true);
    writeStubField('Empresa:', client.nome);
    writeStubField('Colaborador:', employee.nome, true);
    writeStubField('CPF / Matrícula:', `${employee.cpf || '—'} · ${employee.matricula || '—'}`);
    writeStubField('Valor Líquido Recebido:', money(calc.valorLiquido), true);

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(6.3);
    doc.setTextColor(...MUTED);
    const declLines = doc.splitTextToSize(
      'Declaro ter recebido o valor líquido discriminado no demonstrativo ao lado.',
      stubW - 4.4,
    );
    doc.text(declLines, stubX + 2.2, sy + 2);

    const sigBaseY = topY + boxH - 18;
    doc.setDrawColor(...NAVY);
    doc.line(stubX + 3, sigBaseY, stubX + stubW - 3, sigBaseY);
    doc.setFontSize(6.2);
    doc.text('Data: ____/____/________', stubX + stubW / 2, sigBaseY + 3.8, { align: 'center' });

    doc.line(stubX + 3, sigBaseY + 11.5, stubX + stubW - 3, sigBaseY + 11.5);
    doc.text('Assinatura do Empregado', stubX + stubW / 2, sigBaseY + 15, { align: 'center' });
  };

  drawViaWithStub(9, '1ª VIA');

  doc.setDrawColor(160, 160, 160);
  doc.setLineWidth(0.2);
  doc.setLineDashPattern([2, 2], 0);
  doc.line(margin, 138, pageW - margin, 138);
  doc.setLineDashPattern([], 0);

  drawViaWithStub(143, '2ª VIA');
}

function renderPayslipPageByTemplate(
  doc: jsPDF,
  params: GeneratePayslipParams,
  template: DpDocumentTemplateId,
): void {
  if (template === 'corporativo_moderno') {
    drawCorporateModernPayslipPage(doc, params);
  } else if (template === 'bancario_sintetico') {
    drawBankEnvelopeTwoViaPayslipPage(doc, params);
  } else {
    drawClassicTwoViaPayslipPage(doc, params);
  }
}

export function generatePayslipPdf(params: GeneratePayslipParams): {
  blob: Blob;
  filename: string;
} {
  const template = params.template || DEFAULT_DP_DOCUMENT_TEMPLATE;
  const doc = new jsPDF({ unit: 'mm', format: 'a4' });

  renderPayslipPageByTemplate(doc, params, template);

  stampPdfFooterOnAllPages(doc, params.provider, {
    margin: template === 'corporativo_moderno' ? 14 : 9,
    pageLabel: 'Página',
    fallbackLeft: `${params.provider.nome} · Departamento Pessoal · Competência ${monthLabel(params.competencia)}`,
    borderColor: BORDER,
    textColor: MUTED,
  });

  const blob = doc.output('blob');
  const suffix =
    template === 'corporativo_moderno'
      ? 'moderno'
      : template === 'bancario_sintetico'
        ? 'bancario'
        : 'classico';
  const filename = `holerite-${suffix}-${cleanFile(params.employee.nome)}-${params.competencia}.pdf`;
  return { blob, filename };
}

/**
 * Generates a complete company payslip booklet PDF (1 A4 page per employee, following the selected standard template).
 */
export function generateCompanyPayslipsBatchPdf(params: {
  batch: HrPayrollBatch;
  client: Client;
  employees: HrEmployee[];
  leaves?: HrLeaveRecord[];
  provider: ProviderConfig;
  template?: DpDocumentTemplateId;
}): { blob: Blob; filename: string } {
  const { batch, client, employees, leaves = [], provider } = params;
  const template = params.template || DEFAULT_DP_DOCUMENT_TEMPLATE;
  const doc = new jsPDF({ unit: 'mm', format: 'a4' });
  const empMap = new Map(employees.map((e) => [e.id, e]));
  const today = todayIso();
  const kindMap = batch.tipo === 'adiantamento' ? 'mensal' : batch.tipo;

  if (batch.linhas.length === 0) {
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(11);
    doc.text('Nenhum funcionário elegível encontrado nesta folha.', 14, 24);
  } else {
    batch.linhas.forEach((line, idx) => {
      if (idx > 0) doc.addPage();
      const emp = empMap.get(line.employeeId);
      const activeLeave = leaves.find(
        (l) => l.employeeId === line.employeeId && l.status === 'ativo',
      );
      const afastamentoAviso = activeLeave
        ? `Funcionário(a) encontra-se em afastamento desde ${formatDate(activeLeave.dataInicio)}${activeLeave.dataPrevisaoRetorno ? ` (prev. retorno ${formatDate(activeLeave.dataPrevisaoRetorno)})` : ''}.`
        : undefined;

      renderPayslipPageByTemplate(
        doc,
        {
          client,
          employee: {
            nome: line.nome,
            cpf: line.cpf,
            cargo: line.cargo,
            dataAdmissao: emp?.dataAdmissao || today,
            salario: line.salarioBase,
            matricula: line.matricula || emp?.matricula,
            cbo: emp?.cbo,
            ctps: emp?.ctps,
            ctpsSerie: emp?.ctpsSerie,
            ctpsUf: emp?.ctpsUf,
            departamento: emp?.departamento,
            dadosBancarios: emp?.dadosBancarios,
            afastamentoAviso,
          },
          competencia: batch.competencia,
          calc: {
            kind: kindMap,
            competencia: batch.competencia,
            vigenciaId: batch.vigenciaId || batch.vigenciaAplicada || 'vig-2026-01',
            itens: line.itens,
            totalProventos: line.totalProventos,
            totalDescontos: line.totalDescontos,
            valorLiquido: line.valorLiquido,
            baseInss: line.baseInss,
            valorInss: line.valorInss,
            baseIrrf: line.baseIrrf,
            valorIrrf: line.valorIrrf,
            faixaIrrf: line.faixaIrrf,
            baseFgts: line.baseFgts,
            valorFgts: line.valorFgts,
            salarioFamiliaCotas: line.salarioFamiliaCotas || 0,
            salarioFamiliaValor: line.salarioFamiliaValor || 0,
            memoriaCalculo: line.memoriaCalculo || [],
          },
          provider,
          template,
        },
        template,
      );
    });
  }

  stampPdfFooterOnAllPages(doc, provider, {
    margin: template === 'corporativo_moderno' ? 14 : 9,
    pageLabel: 'Página',
    fallbackLeft: `${provider.nome} · Holerites ${client.nome} · ${monthLabel(batch.competencia)}`,
    borderColor: BORDER,
    textColor: MUTED,
  });

  const suffix =
    template === 'corporativo_moderno'
      ? 'moderno'
      : template === 'bancario_sintetico'
        ? 'bancario'
        : 'classico';
  return {
    blob: doc.output('blob'),
    filename: `holerites-lote-${suffix}-${cleanFile(client.nome)}-${batch.competencia}.pdf`,
  };
}
