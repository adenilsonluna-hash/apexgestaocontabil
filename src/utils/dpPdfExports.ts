import { jsPDF } from 'jspdf';
import {
  Client,
  HrEmployee,
  HrLeaveRecord,
  HrPayrollBatch,
  HrTerminationRecord,
  HrVacationRecord,
  ProviderConfig,
} from '../types/apex';
import {
  DEFAULT_DP_DOCUMENT_TEMPLATE,
  DpDocumentTemplateId,
} from './dpDocumentTemplates';
import {
  DP_LEAVE_REASONS,
  DP_PAYROLL_BATCH_KIND_LABELS,
} from './dpCalculations';
import { brl, formatDate, monthLabel, todayIso } from './format';
import {
  HR_CONTRACT_LABELS,
  HR_NOTICE_LABELS,
  HR_TERMINATION_REASON_LABELS,
} from './hr';
import { stampPdfFooterOnAllPages } from './pdfFooter';
import { fitPdfText } from './pdfLayout';
import { TAX_REGIME_SHORT_LABELS } from './regimeObligations';

type Rgb = [number, number, number];
const NAVY: Rgb = [11, 31, 64];
const TEAL: Rgb = [15, 118, 110];
const GOLD: Rgb = [212, 164, 55];
const MUTED: Rgb = [71, 85, 105];
const BORDER: Rgb = [203, 213, 225];
const SOFT: Rgb = [248, 250, 252];
const CLASSIC_INK: Rgb = [20, 20, 20];
const CLASSIC_SHADE: Rgb = [226, 229, 234];
const CLASSIC_LINE: Rgb = [45, 45, 45];

const money = (v: number): string => brl(v).replace(/\u00a0/g, ' ');

const numBr = (v: number): string =>
  (Number.isFinite(v) ? v : 0).toLocaleString('pt-BR', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });

const pad4 = (n: number): string => String(Math.max(0, Math.round(n))).padStart(4, '0');

const cleanFile = (raw: string): string =>
  (raw || 'documento')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^\w]+/g, '-')
    .replace(/^-|-$/g, '')
    .toLowerCase();

const compMmYyyy = (competencia: string): string => {
  const [y, m] = (competencia || '').split('-');
  return y && m ? `${m}/${y}` : competencia;
};

const drawModernHeader = (
  doc: jsPDF,
  title: string,
  subtitle: string,
  officeName: string,
  margin: number,
  w: number,
) => {
  doc.setFillColor(...NAVY);
  doc.roundedRect(margin, 12, w, 19, 2.5, 2.5, 'F');
  doc.setFillColor(...TEAL);
  doc.triangle(margin + w - 48, 12, margin + w, 12, margin + w, 31, 'F');
  doc.setFillColor(...GOLD);
  doc.rect(margin, 30, w, 1, 'F');

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(11.5);
  doc.setTextColor(255, 255, 255);
  doc.text(fitPdfText(doc, title, w - 8), margin + 4, 19.5);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8);
  doc.setTextColor(219, 234, 254);
  doc.text(fitPdfText(doc, subtitle, w * 0.62), margin + 4, 26.2);
  doc.text(fitPdfText(doc, officeName, w * 0.34), margin + w - 4, 26.2, { align: 'right' });
};

export interface CompanyPayrollReportOptions {
  template?: DpDocumentTemplateId;
  employees?: HrEmployee[];
  leaves?: HrLeaveRecord[];
  vacations?: HrVacationRecord[];
  terminations?: HrTerminationRecord[];
  operatorName?: string;
}

interface AggregatedEventsSummary {
  vencimentos: Array<{ codigo: string; descricao: string; total: number }>;
  descontos: Array<{ codigo: string; descricao: string; total: number }>;
}

function aggregatePayrollEvents(batch: HrPayrollBatch): AggregatedEventsSummary {
  const vencMap = new Map<string, { codigo: string; descricao: string; total: number }>();
  const descMap = new Map<string, { codigo: string; descricao: string; total: number }>();

  for (const line of batch.linhas) {
    for (const item of line.itens) {
      const code = (item.codigo || '000').trim();
      const desc = (item.descricao || '').trim().toUpperCase();
      if (item.provento > 0) {
        const key = `${code}-${desc}`;
        const cur = vencMap.get(key) || { codigo: code, descricao: desc, total: 0 };
        cur.total = Number((cur.total + item.provento).toFixed(2));
        vencMap.set(key, cur);
      }
      if (item.desconto > 0) {
        const key = `${code}-${desc}`;
        const cur = descMap.get(key) || { codigo: code, descricao: desc, total: 0 };
        cur.total = Number((cur.total + item.desconto).toFixed(2));
        descMap.set(key, cur);
      }
    }
  }

  return {
    vencimentos: [...vencMap.values()].sort((a, b) => a.codigo.localeCompare(b.codigo)),
    descontos: [...descMap.values()].sort((a, b) => a.codigo.localeCompare(b.codigo)),
  };
}

// ============================================================================
// FOLHA DE PAGAMENTO — MODELO 1 (PADRÃO CONTÁBIL CLÁSSICO · FIEL AO ANEXO)
// ============================================================================
function buildClassicCompletePayrollPdf(
  batch: HrPayrollBatch,
  client: Client,
  provider: ProviderConfig,
  options: CompanyPayrollReportOptions,
): jsPDF {
  const doc = new jsPDF({ unit: 'mm', format: 'a4', orientation: 'portrait' });
  const pageW = 210;
  const margin = 10;
  const w = pageW - margin * 2; // 190mm
  const empMap = new Map((options.employees || []).map((e) => [e.id, e]));
  const compLeaves = (options.leaves || []).filter((l) => l.cli === client.id);
  const compVacations = (options.vacations || []).filter((v) => v.cli === client.id);
  const compTerms = (options.terminations || []).filter((t) => t.cli === client.id);
  const clientCode = (client.codigo || '001').replace(/^CLI-/i, '');
  const kindTitle =
    batch.tipo === 'mensal'
      ? `FOLHA DE PAGAMENTO : BASE [ ${compMmYyyy(batch.competencia)} ]`
      : `FOLHA DE PAGAMENTO : ${DP_PAYROLL_BATCH_KIND_LABELS[batch.tipo].toUpperCase()} [ ${compMmYyyy(batch.competencia)} ]`;

  let pageNumber = 1;

  const drawClassicPageHeader = (pgNum: number): number => {
    let y = 8;
    // Gray Title Banner
    doc.setFillColor(...CLASSIC_SHADE);
    doc.setDrawColor(...CLASSIC_LINE);
    doc.setLineWidth(0.35);
    doc.rect(margin, y, w, 7.5, 'FD');
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(11);
    doc.setTextColor(...CLASSIC_INK);
    doc.text(fitPdfText(doc, kindTitle, w - 6), pageW / 2, y + 5.3, { align: 'center' });
    y += 7.5;

    // Employer Info Box
    const empBoxH = 16;
    doc.rect(margin, y, w, empBoxH);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(9.2);
    doc.text(fitPdfText(doc, client.nome.toUpperCase(), w - 24), margin + 2.2, y + 4.8);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8.2);
    doc.text(clientCode, margin + w - 2.2, y + 4.8, { align: 'right' });

    doc.setFontSize(8);
    doc.text(`CNPJ : ${client.doc || 'Não informado'}`, margin + 2.2, y + 9.4);
    doc.text(`PÁGINA: ${pgNum}`, margin + w - 2.2, y + 9.4, { align: 'right' });

    doc.text(
      fitPdfText(doc, (client.end || 'Endereço não cadastrado').toUpperCase(), w - 6),
      margin + 2.2,
      y + 13.8,
    );
    return y + empBoxH + 2;
  };

  let y = drawClassicPageHeader(pageNumber);

  // Employee Detail Cards (exact structure of Page 1 attachment)
  batch.linhas.forEach((line) => {
    const emp = empMap.get(line.employeeId);
    const activeLeave = compLeaves.find(
      (l) => l.employeeId === line.employeeId && l.status === 'ativo',
    );
    const vencs = line.itens.filter((i) => i.provento > 0);
    const descs = line.itens.filter((i) => i.desconto > 0);
    const maxRows = Math.max(vencs.length, descs.length, 1);
    const rubricBodyH = Math.max(11, maxRows * 4 + 2);
    const rightBoxH = 5.5 + rubricBodyH + 5.2 + 12;
    const cardH = Math.max(44, 6.5 + rightBoxH + (activeLeave ? 5.5 : 1.5));

    if (y + cardH > 276) {
      doc.addPage();
      pageNumber += 1;
      y = drawClassicPageHeader(pageNumber);
    }

    doc.setDrawColor(...CLASSIC_LINE);
    doc.setLineWidth(0.32);
    doc.rect(margin, y, w, cardH);

    // Top Employee Identity Row
    const mat = (line.matricula || emp?.matricula || '0001').replace(/^MAT-/i, '');
    const ctpsTxt = emp?.ctps
      ? `${emp.ctps}${emp.ctpsSerie ? `-${emp.ctpsSerie}` : ''}${emp.ctpsUf ? `/${emp.ctpsUf}` : ''}`
      : '—';
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8);
    doc.setTextColor(...CLASSIC_INK);
    doc.text(fitPdfText(doc, `${mat}   ${line.nome.toUpperCase()}`, 108), margin + 1.8, y + 4.3);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.5);
    doc.text(`CTPS: ${ctpsTxt}`, margin + 114, y + 4.3);
    doc.text(`CPF: ${line.cpf || '—'}`, margin + w - 1.8, y + 4.3, { align: 'right' });

    // Left Metadata Column (44mm)
    const leftX = margin + 1.8;
    const leftValX = margin + 17.5;
    let ly = y + 8.5;
    const depIrrfCount = emp?.dependentesLista
      ? emp.dependentesLista.filter((d) => d.deducaoIrrf).length
      : emp?.dependentes || 0;
    const depSfCount = emp?.dependentesLista
      ? emp.dependentesLista.filter((d) => d.salarioFamilia).length
      : 0;
    const cargaMensal = emp?.cargaHorariaMensal || 220;
    const cargaSemanal = Number((cargaMensal / 5).toFixed(2));
    const metaRows: Array<[string, string]> = [
      ['Admissão', formatDate(emp?.dataAdmissao || '')],
      ['Função', line.cargo || emp?.cargo || '—'],
      ['C.B.O.', emp?.cbo || '—'],
      ['Sal. Base', money(line.salarioBase)],
      ['Contrato', HR_CONTRACT_LABELS[emp?.tipoContrato || 'clt'] || 'Mensalista'],
      ['Semana', `${cargaSemanal.toFixed(2)} Horas`],
      ['Mês', `${cargaMensal.toFixed(2)} Horas`],
      ['Dep. IRRF', String(depIrrfCount)],
      ['Dep. S.F.', String(depSfCount)],
    ];

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(6.9);
    metaRows.forEach(([k, v]) => {
      doc.text(k, leftX, ly);
      doc.text(':', leftValX - 1.5, ly);
      doc.text(fitPdfText(doc, v, 26), leftValX, ly);
      ly += 3.6;
    });

    // Right VENCIMENTOS / DESCONTOS Structured Box
    const rx = margin + 45;
    const rw = w - 46.5; // 143.5mm
    const halfW = rw / 2;
    let ry = y + 5.8;

    doc.setDrawColor(...CLASSIC_LINE);
    doc.setLineWidth(0.3);
    doc.rect(rx, ry, rw, 5.5 + rubricBodyH + 5.2);
    doc.line(rx + halfW, ry, rx + halfW, ry + 5.5 + rubricBodyH + 5.2);

    // Sub-header VENCIMENTOS | DESCONTOS
    doc.setFillColor(...CLASSIC_SHADE);
    doc.rect(rx + 0.15, ry + 0.15, rw - 0.3, 5.2, 'F');
    doc.line(rx, ry + 5.5, rx + rw, ry + 5.5);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(7.5);
    doc.text('VENCIMENTOS', rx + halfW / 2, ry + 3.9, { align: 'center' });
    doc.text('DESCONTOS', rx + halfW + halfW / 2, ry + 3.9, { align: 'center' });

    // Rubric lines
    let itemY = ry + 9;
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.1);
    for (let i = 0; i < maxRows; i += 1) {
      const vItem = vencs[i];
      if (vItem) {
        doc.text(
          fitPdfText(doc, `${vItem.codigo}-${vItem.descricao}`, halfW - 26),
          rx + 1.5,
          itemY,
        );
        doc.text(fitPdfText(doc, vItem.referencia, 11), rx + halfW - 15, itemY, { align: 'right' });
        doc.text(numBr(vItem.provento), rx + halfW - 1.5, itemY, { align: 'right' });
      }
      const dItem = descs[i];
      if (dItem) {
        doc.text(
          fitPdfText(doc, `${dItem.codigo}-${dItem.descricao}`, halfW - 26),
          rx + halfW + 1.5,
          itemY,
        );
        doc.text(fitPdfText(doc, dItem.referencia, 11), rx + rw - 15, itemY, { align: 'right' });
        doc.text(numBr(dItem.desconto), rx + rw - 1.5, itemY, { align: 'right' });
      }
      itemY += 4;
    }

    // TOTAL VENCIMENTOS | TOTAL DESCONTOS
    const totY = ry + 5.5 + rubricBodyH;
    doc.line(rx, totY, rx + rw, totY);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(7.2);
    doc.text('TOTAL VENCIMENTOS', rx + 1.5, totY + 3.7);
    doc.text(numBr(line.totalProventos), rx + halfW - 1.5, totY + 3.7, { align: 'right' });
    doc.text('TOTAL DESCONTOS', rx + halfW + 1.5, totY + 3.7);
    doc.text(numBr(line.totalDescontos), rx + rw - 1.5, totY + 3.7, { align: 'right' });

    // BASE DE CÁLCULO + LÍQUIDO DO RECIBO
    const baseY = totY + 5.2;
    doc.setFillColor(...CLASSIC_SHADE);
    doc.rect(rx + halfW, baseY, halfW, 5.2, 'FD');
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(7.3);
    doc.text('BASE DE CÁLCULO:', rx + 1.5, baseY + 3.7);
    doc.text('LÍQUIDO DO RECIBO', rx + halfW + 1.5, baseY + 3.7);
    doc.text(numBr(line.valorLiquido), rx + rw - 1.5, baseY + 3.7, { align: 'right' });

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7);
    doc.text(
      `I.N.S.S.  ${money(line.baseInss)}     IRRF-SAL  ${money(line.baseIrrf)}     IRRF-FER  R$ 0,00`,
      rx + 1.5,
      baseY + 8.3,
    );
    doc.text(
      `IRRF-13o  R$ 0,00     F.G.T.S.  ${money(line.baseFgts)}     DEPOS.  ${money(line.valorFgts)}`,
      rx + 1.5,
      baseY + 11.9,
    );

    if (activeLeave) {
      const reasonLbl = DP_LEAVE_REASONS[activeLeave.motivo]?.label || activeLeave.motivo;
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(7);
      doc.text(
        fitPdfText(
          doc,
          `>> ATENCAO !!! Funcionario afastado por: ${reasonLbl}; desde ${formatDate(activeLeave.dataInicio)}${activeLeave.dataPrevisaoRetorno ? ` com retorno previsto p/ ${formatDate(activeLeave.dataPrevisaoRetorno)}` : ''}`,
          w - 4,
        ),
        margin + 2,
        y + cardH - 1.6,
      );
    }

    y += cardH + 2;
  });

  // ============================================================================
  // PAGE 2 — RESUMO DA FOLHA DE PAGAMENTO (EXACT STRUCTURE OF ATTACHMENT PAGE 2)
  // ============================================================================
  doc.addPage();
  pageNumber += 1;
  y = drawClassicPageHeader(pageNumber);

  // Banner: RESUMO DA FOLHA DE PAGAMENTO
  doc.setFillColor(...CLASSIC_SHADE);
  doc.setDrawColor(...CLASSIC_LINE);
  doc.setLineWidth(0.35);
  doc.rect(margin, y, w, 7, 'FD');
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10.5);
  doc.setTextColor(...CLASSIC_INK);
  doc.text('RESUMO DA FOLHA DE PAGAMENTO', pageW / 2, y + 5, { align: 'center' });
  y += 7;

  // 3-Column Summary Section: INSS | IRRF | FGTS & PIS
  const col1W = 64;
  const col2W = 63;
  const col3W = w - col1W - col2W; // 63mm
  const topSumH = 112;

  doc.rect(margin, y, w, topSumH);
  doc.line(margin + col1W, y, margin + col1W, y + topSumH);
  doc.line(margin + col1W + col2W, y, margin + col1W + col2W, y + topSumH);

  // Sub-headers
  doc.setFillColor(...CLASSIC_SHADE);
  doc.rect(margin + 0.15, y + 0.15, w - 0.3, 6, 'F');
  doc.line(margin, y + 6.2, margin + w, y + 6.2);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(6.8);
  doc.text('POSIÇÃO TABELA INSS ( GPS EMPRESA )', margin + col1W / 2, y + 4.2, { align: 'center' });
  doc.text('POSIÇÃO TABELA I.R.R.F.', margin + col1W + col2W / 2, y + 4.2, { align: 'center' });
  doc.text('POSIÇÃO / F.G.T.S. / G.R.R.F.', margin + col1W + col2W + col3W / 2, y + 4.2, {
    align: 'center',
  });

  const inssBuckets = [
    { label: '7.50 %', base: 0, val: 0 },
    { label: '9.00 %', base: 0, val: 0 },
    { label: '12.00 %', base: 0, val: 0 },
    { label: '14.00 %', base: 0, val: 0 },
  ];
  const irrfBuckets = [
    { label: '0.00 %', base: 0, val: 0 },
    { label: '7.50 %', base: 0, val: 0 },
    { label: '15.00 %', base: 0, val: 0 },
    { label: '22.50 %', base: 0, val: 0 },
    { label: '27.50 %', base: 0, val: 0 },
  ];

  batch.linhas.forEach((l) => {
    const b = l.baseInss;
    if (b <= 1621.0) {
      inssBuckets[0].base += b;
      inssBuckets[0].val += l.valorInss;
    } else if (b <= 2902.84) {
      inssBuckets[1].base += b;
      inssBuckets[1].val += l.valorInss;
    } else if (b <= 4354.27) {
      inssBuckets[2].base += b;
      inssBuckets[2].val += l.valorInss;
    } else {
      inssBuckets[3].base += b;
      inssBuckets[3].val += l.valorInss;
    }

    const r = l.baseIrrf;
    if (l.valorIrrf <= 0) {
      irrfBuckets[0].base += r;
    } else if (r <= 2826.65) {
      irrfBuckets[1].base += r;
      irrfBuckets[1].val += l.valorIrrf;
    } else if (r <= 3751.05) {
      irrfBuckets[2].base += r;
      irrfBuckets[2].val += l.valorIrrf;
    } else if (r <= 4664.68) {
      irrfBuckets[3].base += r;
      irrfBuckets[3].val += l.valorIrrf;
    } else {
      irrfBuckets[4].base += r;
      irrfBuckets[4].val += l.valorIrrf;
    }
  });

  // Column 1: INSS
  let c1y = y + 11.5;
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(6.9);
  doc.text('Bases Segurados :', margin + 2, c1y);
  c1y += 4.2;
  inssBuckets.forEach((bk) => {
    doc.text(numBr(bk.base), margin + 24, c1y, { align: 'right' });
    doc.text(bk.label, margin + 36, c1y, { align: 'center' });
    doc.text(numBr(bk.val), margin + col1W - 2, c1y, { align: 'right' });
    c1y += 4;
  });
  doc.line(margin + 2, c1y - 2, margin + col1W - 2, c1y - 2);
  doc.setFont('helvetica', 'bold');
  doc.text('TOTAL', margin + 2, c1y + 1.5);
  doc.text(
    numBr(batch.linhas.reduce((a, b) => a + b.baseInss, 0)),
    margin + 24,
    c1y + 1.5,
    { align: 'right' },
  );
  doc.text(numBr(batch.totalInssSegurados), margin + col1W - 2, c1y + 1.5, { align: 'right' });
  c1y += 7;

  const totalInssBruto = Number(
    (batch.totalInssSegurados + batch.totalInssPatronal + batch.totalRatTerceiros).toFixed(2),
  );
  const totalSalFamilia = Number(
    (
      batch.totalSalarioFamilia ??
      batch.linhas.reduce((a, l) => a + (l.salarioFamiliaValor || 0), 0)
    ).toFixed(2),
  );
  const totalSalMaternidade = Number(
    (
      batch.totalSalarioMaternidade ??
      batch.linhas.reduce((a, l) => a + (l.salarioMaternidadeValor || 0), 0)
    ).toFixed(2),
  );
  const totalInssRecolher = Math.max(
    0,
    Number((totalInssBruto - totalSalFamilia - totalSalMaternidade).toFixed(2)),
  );
  const inssDetailRows: Array<[string, string, boolean?]> = [
    [`Segurados (${pad4(batch.linhas.length)}) :`, numBr(batch.totalInssSegurados)],
    ['Empresa - Funcionários :', numBr(batch.totalInssPatronal)],
    ['RAT Ajustado / Terceiros :', numBr(batch.totalRatTerceiros)],
    ['TOTAL BRUTO :', numBr(totalInssBruto), true],
    ['  Salário Família (-) :', numBr(totalSalFamilia)],
    ['  Sal. Maternidade (-) :', numBr(totalSalMaternidade)],
    ['TOTAL A RECOLHER (=) :', numBr(totalInssRecolher), true],
  ];
  inssDetailRows.forEach(([l, v, b]) => {
    doc.setFont('helvetica', b ? 'bold' : 'normal');
    doc.text(l, margin + 2, c1y);
    doc.text(v, margin + col1W - 2, c1y, { align: 'right' });
    c1y += 4.6;
  });

  // Column 2: IRRF
  const c2x = margin + col1W;
  let c2y = y + 11.5;
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(6.9);
  doc.text('Bases :', c2x + 2, c2y);
  c2y += 4.2;
  irrfBuckets.forEach((bk) => {
    doc.text(numBr(bk.base), c2x + 25, c2y, { align: 'right' });
    doc.text(bk.label, c2x + 37, c2y, { align: 'center' });
    doc.text(numBr(bk.val), c2x + col2W - 2, c2y, { align: 'right' });
    c2y += 4;
  });
  doc.line(c2x + 2, c2y - 2, c2x + col2W - 2, c2y - 2);
  doc.setFont('helvetica', 'bold');
  doc.text('TOTAL', c2x + 2, c2y + 1.5);
  doc.text(
    numBr(batch.linhas.reduce((a, b) => a + b.baseIrrf, 0)),
    c2x + 25,
    c2y + 1.5,
    { align: 'right' },
  );
  doc.text(numBr(batch.totalIrrf), c2x + col2W - 2, c2y + 1.5, { align: 'right' });
  c2y += 8.5;

  const irrfSummaryRows: Array<[string, string, boolean?]> = [
    ['FUNCIONÁRIOS :', '', true],
    ['  Salários :', numBr(batch.tipo === 'mensal' ? batch.totalIrrf : 0)],
    ['  Férias :', numBr(batch.tipo === 'ferias' ? batch.totalIrrf : 0)],
    [
      '  13º Salário :',
      numBr(batch.tipo === 'decimo_terceiro_2' ? batch.totalIrrf : 0),
    ],
    ['SÓCIOS (Pró-Labore) :', numBr(batch.tipo === 'pro_labore' ? batch.totalIrrf : 0)],
    ['TOTAL DARF IRRF (0561) :', numBr(batch.totalIrrf), true],
  ];
  irrfSummaryRows.forEach(([l, v, b]) => {
    doc.setFont('helvetica', b ? 'bold' : 'normal');
    doc.text(l, c2x + 2, c2y);
    if (v) doc.text(v, c2x + col2W - 2, c2y, { align: 'right' });
    c2y += 5;
  });

  // Column 3: FGTS / GRRF / PIS
  const c3x = margin + col1W + col2W;
  let c3y = y + 11.5;
  const totalBaseFgts = batch.linhas.reduce((a, b) => a + b.baseFgts, 0);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(6.9);
  doc.text('FGTS :', c3x + 2, c3y);
  c3y += 4.5;
  const fgtsRows: Array<[string, string, boolean?]> = [
    ['Remuneração Total :', numBr(totalBaseFgts)],
    [
      'Remuneração 13º :',
      numBr(
        batch.tipo === 'decimo_terceiro_1' || batch.tipo === 'decimo_terceiro_2'
          ? totalBaseFgts
          : 0,
      ),
    ],
    ['Valor F.G.T.S. (8%) :', numBr(batch.totalFgts)],
    ['TOTAL A RECOLHER :', numBr(batch.totalFgts), true],
  ];
  fgtsRows.forEach(([l, v, b]) => {
    doc.setFont('helvetica', b ? 'bold' : 'normal');
    doc.text(l, c3x + 2, c3y);
    doc.text(v, c3x + col3W - 2, c3y, { align: 'right' });
    c3y += 4.8;
  });

  c3y += 6;
  doc.setFont('helvetica', 'bold');
  doc.text('GRRF / RESCISÓRIO :', c3x + 2, c3y);
  c3y += 4.5;
  const multaFgtsTotal = compTerms.reduce((a, t) => a + t.multaFgtsValor, 0);
  doc.setFont('helvetica', 'normal');
  doc.text('Multa Rescisória FGTS :', c3x + 2, c3y);
  doc.text(multaFgtsTotal > 0 ? numBr(multaFgtsTotal) : '--------------', c3x + col3W - 2, c3y, {
    align: 'right',
  });
  c3y += 10;

  doc.setFillColor(...CLASSIC_SHADE);
  doc.rect(c3x + 0.15, c3y, col3W - 0.3, 6, 'FD');
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(6.5);
  doc.text('POSIÇÃO P.I.S. S/ FOLHA DE PAGAMENTO', c3x + col3W / 2, c3y + 4, { align: 'center' });
  c3y += 11;
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(6.9);
  doc.text('PIS : Base de Cálculo', c3x + 2, c3y);
  doc.text('--------------', c3x + col3W - 2, c3y, { align: 'right' });
  c3y += 5;
  doc.setFont('helvetica', 'bold');
  doc.text('TOTAL A RECOLHER', c3x + 2, c3y);
  doc.text('--------------', c3x + col3W - 2, c3y, { align: 'right' });

  // Bottom 2-Column Section: POSIÇÃO POR EVENTOS | POSIÇÃO AFASTA./LICENÇAS/RESCISÕES/FÉRIAS
  y += topSumH + 2;
  const botH = 88;
  const leftBotW = 95;
  const rightBotW = w - leftBotW;

  doc.rect(margin, y, w, botH);
  doc.line(margin + leftBotW, y, margin + leftBotW, y + botH);
  doc.setFillColor(...CLASSIC_SHADE);
  doc.rect(margin + 0.15, y + 0.15, w - 0.3, 6, 'F');
  doc.line(margin, y + 6.2, margin + w, y + 6.2);

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(7.2);
  doc.text('POSIÇÃO POR EVENTOS', margin + leftBotW / 2, y + 4.3, { align: 'center' });
  doc.text(
    'POSIÇÃO: AFASTA./LICENÇAS/RESCISÕES/FÉRIAS',
    margin + leftBotW + rightBotW / 2,
    y + 4.3,
    { align: 'center' },
  );

  const agg = aggregatePayrollEvents(batch);
  let ey = y + 10.5;
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(7.1);
  doc.text('VENCIMENTOS', margin + 2.5, ey);
  ey += 4;
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(6.9);
  agg.vencimentos.slice(0, 7).forEach((ev) => {
    doc.text(fitPdfText(doc, `${ev.codigo}  ${ev.descricao}`, leftBotW - 28), margin + 4, ey);
    doc.text(numBr(ev.total), margin + leftBotW - 2.5, ey, { align: 'right' });
    ey += 3.8;
  });

  ey += 1.5;
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(7.1);
  doc.text('DESCONTOS', margin + 2.5, ey);
  ey += 4;
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(6.9);
  agg.descontos.slice(0, 6).forEach((ev) => {
    doc.text(fitPdfText(doc, `${ev.codigo}  ${ev.descricao}`, leftBotW - 28), margin + 4, ey);
    doc.text(numBr(ev.total), margin + leftBotW - 2.5, ey, { align: 'right' });
    ey += 3.8;
  });

  const totalsY = y + botH - 22;
  doc.line(margin + 2.5, totalsY - 2, margin + leftBotW - 2.5, totalsY - 2);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(7);
  doc.text('T O T A I S', margin + 2.5, totalsY + 1.2);
  const totLines: Array<[string, string]> = [
    ['TOTAL DE VENCIMENTOS (+)', numBr(batch.totalProventos)],
    ['TOTAL DE DESCONTOS (-)', numBr(batch.totalDescontos)],
    ['TOTAL LÍQUIDO (=)', numBr(batch.totalLiquido)],
    ['TOTAL GERAL (LÍQ. + FGTS)', numBr(batch.totalLiquido + batch.totalFgts)],
  ];
  let ty = totalsY + 5.2;
  totLines.forEach(([lbl, val]) => {
    doc.setFont('helvetica', lbl.includes('LÍQUIDO') || lbl.includes('GERAL') ? 'bold' : 'normal');
    doc.text(lbl, margin + 5, ty);
    doc.text(val, margin + leftBotW - 2.5, ty, { align: 'right' });
    ty += 4;
  });

  // Right Bottom: Headcount & Leaves/Vacations/Terminations
  const rx = margin + leftBotW;
  let rby = y + 10.5;
  const activeLeaves = compLeaves.filter((l) => l.status === 'ativo');
  const activeVacs = compVacations.filter((v) => v.status === 'em_gozo');
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(6.9);
  if (activeLeaves.length === 0 && activeVacs.length === 0) {
    doc.setTextColor(...MUTED);
    doc.text('Sem afastamentos ou férias em gozo na competência.', rx + 3, rby);
    doc.setTextColor(...CLASSIC_INK);
    rby += 6;
  } else {
    activeLeaves.slice(0, 5).forEach((l) => {
      doc.text(fitPdfText(doc, l.funcionarioNome.toUpperCase(), rightBotW - 32), rx + 3, rby);
      doc.text(
        fitPdfText(doc, DP_LEAVE_REASONS[l.motivo]?.label.toUpperCase() || 'AFASTADO', 28),
        rx + rightBotW - 2.5,
        rby,
        { align: 'right' },
      );
      rby += 4.2;
    });
    activeVacs.slice(0, 3).forEach((v) => {
      doc.text(fitPdfText(doc, v.funcionarioNome.toUpperCase(), rightBotW - 32), rx + 3, rby);
      doc.text('EM FÉRIAS', rx + rightBotW - 2.5, rby, { align: 'right' });
      rby += 4.2;
    });
  }

  const headY = y + botH - 28;
  doc.line(rx + 2.5, headY - 3, rx + rightBotW - 2.5, headY - 3);
  const totalEmps = batch.linhas.length;
  const activeCount = Math.max(0, totalEmps - activeLeaves.length - activeVacs.length);
  const headRows: Array<[string, string]> = [
    ['TOTAL DE FUNCIONÁRIOS', pad4(totalEmps)],
    ['TOTAL DE RESCISÕES', pad4(compTerms.length)],
    ['TOTAL DE FÉRIAS', pad4(activeVacs.length)],
    ['TOTAL DE AFASTA./LICENÇAS', pad4(activeLeaves.length)],
    ['TOTAL FUNCIONÁRIOS ATIVOS', pad4(activeCount)],
  ];
  let hy = headY + 1;
  headRows.forEach(([lbl, val], idx) => {
    doc.setFont('helvetica', idx === headRows.length - 1 ? 'bold' : 'normal');
    doc.text(lbl, rx + 3, hy);
    doc.text(val, rx + rightBotW - 3, hy, { align: 'right' });
    hy += 4.8;
  });

  const operatorStamp = `${(options.operatorName || provider.nome).toUpperCase()}  ${formatDate(todayIso())}`;
  stampPdfFooterOnAllPages(doc, provider, {
    margin,
    pageLabel: 'Página',
    fallbackLeft: `${operatorStamp} · Folha Completa Padrão Contábil · ${client.nome}`,
    borderColor: BORDER,
    textColor: MUTED,
  });

  return doc;
}

// ============================================================================
// FOLHA DE PAGAMENTO — MODELO 2 (CORPORATIVO MODERNO APEX · ANALÍTICA + RESUMO)
// ============================================================================
function buildCorporateModernPayrollPdf(
  batch: HrPayrollBatch,
  client: Client,
  provider: ProviderConfig,
  options: CompanyPayrollReportOptions,
): jsPDF {
  const doc = new jsPDF({ unit: 'mm', format: 'a4', orientation: 'landscape' });
  const pageW = 297;
  const margin = 12;
  const w = pageW - margin * 2;
  const empMap = new Map((options.employees || []).map((e) => [e.id, e]));

  drawModernHeader(
    doc,
    'FOLHA ANALÍTICA DE PAGAMENTO E ENCARGOS — MODELO CORPORATIVO',
    `${DP_PAYROLL_BATCH_KIND_LABELS[batch.tipo]} · Competência ${monthLabel(batch.competencia)} · Situação: ${batch.status.toUpperCase()}`,
    provider.nome,
    margin,
    w,
  );

  let y = 35;
  doc.setFillColor(...SOFT);
  doc.setDrawColor(...BORDER);
  doc.roundedRect(margin, y, w, 15, 2, 2, 'FD');
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8.5);
  doc.setTextColor(...NAVY);
  doc.text(
    fitPdfText(
      doc,
      `EMPRESA: ${client.nome} · CNPJ/CPF: ${client.doc || '—'} · Regime: ${TAX_REGIME_SHORT_LABELS[batch.regimeTributario]}`,
      w - 8,
    ),
    margin + 3,
    y + 5.6,
  );
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(7.8);
  doc.setTextColor(...MUTED);
  doc.text(
    `Funcionários: ${batch.linhas.length} · Proventos: ${money(batch.totalProventos)} · Descontos: ${money(batch.totalDescontos)} · Líquido: ${money(batch.totalLiquido)} · FGTS: ${money(batch.totalFgts)} · INSS Total: ${money(batch.totalInssSegurados + batch.totalInssPatronal + batch.totalRatTerceiros)}`,
    margin + 3,
    y + 11.4,
  );

  y += 19;
  const cols = [19, 52, 34, 18, 24, 24, 22, 20, 20, 19, 21]; // sum 273
  const headers = [
    'Matrícula',
    'Colaborador',
    'Cargo',
    'CBO',
    'Salário Base',
    'Proventos',
    'Descontos',
    'INSS',
    'IRRF',
    'FGTS',
    'Líquido',
  ];

  const drawTableHeader = (topY: number) => {
    doc.setFillColor(...NAVY);
    doc.rect(margin, topY, w, 7, 'F');
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(7.3);
    doc.setTextColor(255, 255, 255);
    let x = margin;
    headers.forEach((h, i) => {
      const right = i >= 4;
      doc.text(h, right ? x + cols[i] - 1.4 : x + 1.4, topY + 4.7, {
        align: right ? 'right' : 'left',
      });
      x += cols[i];
    });
  };

  drawTableHeader(y);
  y += 7;

  batch.linhas.forEach((line, idx) => {
    if (y > 176) {
      doc.addPage();
      y = 18;
      drawTableHeader(y);
      y += 7;
    }
    if (idx % 2 === 1) {
      doc.setFillColor(...SOFT);
      doc.rect(margin, y, w, 6.6, 'F');
    }
    const emp = empMap.get(line.employeeId);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.3);
    doc.setTextColor(...NAVY);
    const values = [
      line.matricula || '—',
      line.nome,
      line.cargo,
      emp?.cbo || '—',
      money(line.salarioBase),
      money(line.totalProventos),
      money(line.totalDescontos),
      money(line.valorInss),
      money(line.valorIrrf),
      money(line.valorFgts),
      money(line.valorLiquido),
    ];
    let x = margin;
    values.forEach((val, i) => {
      const right = i >= 4;
      doc.text(fitPdfText(doc, val, cols[i] - 2.6), right ? x + cols[i] - 1.4 : x + 1.4, y + 4.5, {
        align: right ? 'right' : 'left',
      });
      x += cols[i];
    });
    doc.setDrawColor(...BORDER);
    doc.line(margin, y + 6.6, margin + w, y + 6.6);
    y += 6.6;
  });

  // Page 2: Executive Charges & Events Summary
  doc.addPage();
  drawModernHeader(
    doc,
    'RESUMO GERENCIAL DE ENCARGOS, TRIBUTOS E EVENTOS (DCTFWeb · FGTS DIGITAL)',
    `${client.nome} · Competência ${monthLabel(batch.competencia)} · ${TAX_REGIME_SHORT_LABELS[batch.regimeTributario]}`,
    provider.nome,
    margin,
    w,
  );

  const cards = [
    ['Líquido a Pagar', money(batch.totalLiquido)],
    ['FGTS Digital (8%)', money(batch.totalFgts)],
    [
      'INSS Total (DCTFWeb)',
      money(batch.totalInssSegurados + batch.totalInssPatronal + batch.totalRatTerceiros),
    ],
    ['IRRF Folha (0561)', money(batch.totalIrrf)],
    ['Custo Total Empresa', money(batch.custoTotalEmpresa)],
  ];
  const cardW = (w - 16) / 5;
  cards.forEach(([lbl, val], i) => {
    const cx = margin + i * (cardW + 4);
    doc.setFillColor(...SOFT);
    doc.setDrawColor(...BORDER);
    doc.roundedRect(cx, 36, cardW, 18, 2, 2, 'FD');
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.4);
    doc.setTextColor(...MUTED);
    doc.text(lbl, cx + 3, 42);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(10.2);
    doc.setTextColor(...NAVY);
    doc.text(val, cx + 3, 50);
  });

  const agg = aggregatePayrollEvents(batch);
  let sy = 60;
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8.5);
  doc.setTextColor(...NAVY);
  doc.text('Posição Consolidada por Evento / Rubrica', margin, sy);
  sy += 4;
  doc.setFillColor(...NAVY);
  doc.rect(margin, sy, w, 6.5, 'F');
  doc.setTextColor(255, 255, 255);
  doc.setFontSize(7.5);
  doc.text('Tipo', margin + 3, sy + 4.5);
  doc.text('Código', margin + 32, sy + 4.5);
  doc.text('Descrição da Verba', margin + 55, sy + 4.5);
  doc.text('Total Consolidado', margin + w - 3, sy + 4.5, { align: 'right' });
  sy += 6.5;

  const allAgg = [
    ...agg.vencimentos.map((v) => ({ tipo: 'Provento', ...v })),
    ...agg.descontos.map((d) => ({ tipo: 'Desconto', ...d })),
  ];
  allAgg.slice(0, 14).forEach((row, idx) => {
    if (idx % 2 === 1) {
      doc.setFillColor(...SOFT);
      doc.rect(margin, sy, w, 6.2, 'F');
    }
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.5);
    doc.setTextColor(...NAVY);
    doc.text(row.tipo, margin + 3, sy + 4.3);
    doc.text(row.codigo, margin + 32, sy + 4.3);
    doc.text(fitPdfText(doc, row.descricao, 160), margin + 55, sy + 4.3);
    doc.text(money(row.total), margin + w - 3, sy + 4.3, { align: 'right' });
    doc.setDrawColor(...BORDER);
    doc.line(margin, sy + 6.2, margin + w, sy + 6.2);
    sy += 6.2;
  });

  stampPdfFooterOnAllPages(doc, provider, {
    margin,
    pageLabel: 'Página',
    fallbackLeft: `${provider.nome} · Folha Corporativa · ${client.nome} · ${monthLabel(batch.competencia)}`,
    borderColor: BORDER,
    textColor: MUTED,
  });

  return doc;
}

// ============================================================================
// FOLHA DE PAGAMENTO — MODELO 3 (SINTÉTICA CONTÁBIL & QUADRO DE CONTABILIZAÇÃO)
// ============================================================================
function buildBankSyntheticPayrollPdf(
  batch: HrPayrollBatch,
  client: Client,
  provider: ProviderConfig,
  options: CompanyPayrollReportOptions,
): jsPDF {
  const doc = new jsPDF({ unit: 'mm', format: 'a4', orientation: 'landscape' });
  const pageW = 297;
  const margin = 10;
  const w = pageW - margin * 2; // 277mm
  const empMap = new Map((options.employees || []).map((e) => [e.id, e]));

  // Compact Accounting Header
  doc.setDrawColor(...CLASSIC_LINE);
  doc.setFillColor(...CLASSIC_SHADE);
  doc.rect(margin, 10, w, 8, 'FD');
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10.5);
  doc.setTextColor(...CLASSIC_INK);
  doc.text(
    `FOLHA SINTÉTICA DE PAGAMENTO, RELAÇÃO BANCÁRIA E CONTABILIZAÇÃO — ${compMmYyyy(batch.competencia)}`,
    pageW / 2,
    15.4,
    { align: 'center' },
  );

  doc.rect(margin, 18, w, 11);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8.2);
  doc.text(`EMPRESA: ${client.nome.toUpperCase()} · CNPJ: ${client.doc || '—'}`, margin + 2.5, 22.8);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(7.6);
  doc.text(
    `Regime: ${TAX_REGIME_SHORT_LABELS[batch.regimeTributario]} · Processamento: ${DP_PAYROLL_BATCH_KIND_LABELS[batch.tipo]} · Emissão: ${formatDate(todayIso())}`,
    margin + 2.5,
    27.2,
  );

  let y = 32;
  const cols = [17, 50, 26, 23, 22, 22, 19, 18, 22, 58]; // sum 277
  const headers = [
    'Matr.',
    'Colaborador',
    'CPF',
    'Sal. Base',
    'Proventos',
    'Descontos',
    'INSS',
    'FGTS',
    'Líquido',
    'Dados Bancários / PIX (Liquidação)',
  ];

  const drawCols = (topY: number) => {
    doc.setFillColor(30, 41, 59);
    doc.rect(margin, topY, w, 6.5, 'F');
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(7);
    doc.setTextColor(255, 255, 255);
    let x = margin;
    headers.forEach((h, i) => {
      const right = i >= 3 && i <= 8;
      doc.text(h, right ? x + cols[i] - 1.4 : x + 1.4, topY + 4.4, {
        align: right ? 'right' : 'left',
      });
      x += cols[i];
    });
  };

  drawCols(y);
  y += 6.5;

  batch.linhas.forEach((line, idx) => {
    if (y > 140) {
      doc.addPage();
      y = 16;
      drawCols(y);
      y += 6.5;
    }
    if (idx % 2 === 1) {
      doc.setFillColor(246, 248, 251);
      doc.rect(margin, y, w, 6.2, 'F');
    }
    const emp = empMap.get(line.employeeId);
    const bankLabel = emp?.dadosBancarios?.pixChave
      ? `PIX: ${emp.dadosBancarios.pixChave}`
      : emp?.dadosBancarios?.banco
        ? `${emp.dadosBancarios.banco} · Ag ${emp.dadosBancarios.agencia || '—'} · Cc ${emp.dadosBancarios.conta || '—'}`
        : 'Pagamento em folha / Quitação no canhoto';

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.1);
    doc.setTextColor(...CLASSIC_INK);
    const vals = [
      line.matricula || '—',
      line.nome,
      line.cpf,
      numBr(line.salarioBase),
      numBr(line.totalProventos),
      numBr(line.totalDescontos),
      numBr(line.valorInss),
      numBr(line.valorFgts),
      numBr(line.valorLiquido),
      bankLabel,
    ];
    let x = margin;
    vals.forEach((v, i) => {
      const right = i >= 3 && i <= 8;
      doc.text(fitPdfText(doc, v, cols[i] - 2.4), right ? x + cols[i] - 1.4 : x + 1.4, y + 4.2, {
        align: right ? 'right' : 'left',
      });
      x += cols[i];
    });
    doc.setDrawColor(...BORDER);
    doc.line(margin, y + 6.2, margin + w, y + 6.2);
    y += 6.2;
  });

  // Accounting & Provisioning Ledger Block (NBC TG / Contabilização Direta)
  y += 5;
  if (y > 148) {
    doc.addPage();
    y = 18;
  }
  const prov13 = Number((batch.totalProventos / 12).toFixed(2));
  const provFerias = Number(((batch.totalProventos * (4 / 3)) / 12).toFixed(2));
  const provFgts = Number(((prov13 + provFerias) * 0.08).toFixed(2));

  doc.setDrawColor(...CLASSIC_LINE);
  doc.setFillColor(...CLASSIC_SHADE);
  doc.rect(margin, y, w, 6.5, 'FD');
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(7.8);
  doc.setTextColor(...CLASSIC_INK);
  doc.text('QUADRO DE ENCARGOS E PARTIDAS CONTÁBEIS / PROVISÕES MENSAIS (NBC TG)', margin + 2.5, y + 4.5);
  y += 6.5;

  const half = w / 2;
  doc.rect(margin, y, w, 34);
  doc.line(margin + half, y, margin + half, y + 34);

  const leftLedger: Array<[string, string]> = [
    ['D - Despesa com Salários e Remunerações', money(batch.totalProventos)],
    ['C - Salários a Pagar (Líquido Bancário)', money(batch.totalLiquido)],
    ['C - INSS a Recolher — Segurados (DCTFWeb)', money(batch.totalInssSegurados)],
    ['C - IRRF Retido na Fonte a Recolher (0561)', money(batch.totalIrrf)],
    [
      'D/C - INSS Patronal + RAT + Terceiros',
      money(batch.totalInssPatronal + batch.totalRatTerceiros),
    ],
  ];
  const rightLedger: Array<[string, string]> = [
    ['D/C - FGTS Digital a Recolher (8%)', money(batch.totalFgts)],
    ['D/C - Provisão Mensal de 13º Salário (1/12)', money(prov13)],
    ['D/C - Provisão Mensal de Férias + 1/3 (1/12)', money(provFerias)],
    ['D/C - FGTS sobre Provisões (8%)', money(provFgts)],
    [
      'Custo Mensal Efetivo (Folha + Encargos + Provisões)',
      money(batch.custoTotalEmpresa + prov13 + provFerias + provFgts),
    ],
  ];

  let ly = y + 5.5;
  leftLedger.forEach(([lbl, val], idx) => {
    doc.setFont('helvetica', idx === 1 ? 'bold' : 'normal');
    doc.setFontSize(7.3);
    doc.text(lbl, margin + 2.5, ly);
    doc.text(val, margin + half - 2.5, ly, { align: 'right' });
    ly += 6;
  });

  let rly = y + 5.5;
  rightLedger.forEach(([lbl, val], idx) => {
    doc.setFont('helvetica', idx === rightLedger.length - 1 ? 'bold' : 'normal');
    doc.setFontSize(7.3);
    doc.text(lbl, margin + half + 2.5, rly);
    doc.text(val, margin + w - 2.5, rly, { align: 'right' });
    rly += 6;
  });

  stampPdfFooterOnAllPages(doc, provider, {
    margin,
    pageLabel: 'Página',
    fallbackLeft: `${provider.nome} · Folha Sintética e Contabilização · ${client.nome} · ${monthLabel(batch.competencia)}`,
    borderColor: BORDER,
    textColor: MUTED,
  });

  return doc;
}

export function generateCompanyPayrollReportPdf(
  batch: HrPayrollBatch,
  client: Client,
  provider: ProviderConfig,
  options: CompanyPayrollReportOptions = {},
): { blob: Blob; filename: string } {
  const template = options.template || DEFAULT_DP_DOCUMENT_TEMPLATE;
  let doc: jsPDF;
  let suffix = 'classico';

  if (template === 'corporativo_moderno') {
    doc = buildCorporateModernPayrollPdf(batch, client, provider, options);
    suffix = 'moderno';
  } else if (template === 'bancario_sintetico') {
    doc = buildBankSyntheticPayrollPdf(batch, client, provider, options);
    suffix = 'sintetico';
  } else {
    doc = buildClassicCompletePayrollPdf(batch, client, provider, options);
    suffix = 'classico';
  }

  return {
    blob: doc.output('blob'),
    filename: `folha-pagamento-${suffix}-${cleanFile(client.nome)}-${batch.competencia}.pdf`,
  };
}

// ============================================================================
// RECIBO DE FÉRIAS E ABONO PECUNIÁRIO (3 MODELOS CONTÁBEIS)
// ============================================================================
export function generateVacationReceiptPdf(
  vacation: HrVacationRecord,
  employee: HrEmployee,
  client: Client,
  provider: ProviderConfig,
  template: DpDocumentTemplateId = DEFAULT_DP_DOCUMENT_TEMPLATE,
): { blob: Blob; filename: string } {
  const doc = new jsPDF({ unit: 'mm', format: 'a4' });
  const pageW = 210;
  const margin = template === 'corporativo_moderno' ? 14 : 11;
  const w = pageW - margin * 2;
  const isClassic = template === 'classico_contabil';
  const isBank = template === 'bancario_sintetico';

  const rows: Array<[string, string, string, string]> = [
    ['001', 'Férias Gozadas (Art. 130 CLT)', `${vacation.diasGozo}d`, money(vacation.valorFerias)],
    ['002', '1/3 Constitucional sobre Férias (Art. 7º XVII CF)', '1/3', money(vacation.tercoConstitucional)],
    ...(vacation.valorDobra && vacation.valorDobra > 0
      ? [['006', 'Dobra de Férias Vencidas (Art. 137 CLT — Isenta)', 'Dobro', money(vacation.valorDobra)] as [string, string, string, string]]
      : []),
    ...(vacation.valorAbono > 0
      ? [
          ['003', 'Abono Pecuniário (Art. 143 CLT)', `${vacation.abonoPecuniarioDias}d`, money(vacation.valorAbono)] as [string, string, string, string],
          ['004', '1/3 Constitucional sobre Abono Pecuniário', '1/3', money(vacation.tercoAbono)] as [string, string, string, string],
        ]
      : []),
    ...(vacation.valorAdiantamento13 > 0
      ? [['005', 'Adiantamento 1ª Parcela 13º Salário', '50%', money(vacation.valorAdiantamento13)] as [string, string, string, string]]
      : []),
  ];
  const descRows: Array<[string, string, string, string]> = [
    ['501', 'I.N.S.S. sobre Férias', 'Tab.', money(vacation.valorInss)],
    ['502', 'I.R.R.F. sobre Férias', 'Tab.', money(vacation.valorIrrf)],
  ];

  let y = 12;
  if (isClassic) {
    doc.setDrawColor(...CLASSIC_LINE);
    doc.setFillColor(...CLASSIC_SHADE);
    doc.rect(margin, y, w, 9, 'FD');
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(11);
    doc.setTextColor(...CLASSIC_INK);
    doc.text('AVISO E RECIBO DE PAGAMENTO DE FÉRIAS (CLT ART. 135 / 145)', pageW / 2, y + 6, {
      align: 'center',
    });
    y += 9;
    doc.rect(margin, y, w, 26);
    doc.setFontSize(8.2);
    doc.text(`EMPREGADOR: ${client.nome.toUpperCase()}`, margin + 2.5, y + 5.2);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.8);
    doc.text(`CNPJ: ${client.doc || '—'} · Endereço: ${client.end || '—'}`, margin + 2.5, y + 10);
    doc.line(margin, y + 12.5, margin + w, y + 12.5);
    doc.setFont('helvetica', 'bold');
    doc.text(
      `EMPREGADO: ${employee.matricula ? `${employee.matricula}-` : ''}${employee.nome.toUpperCase()}`,
      margin + 2.5,
      y + 17.4,
    );
    doc.setFont('helvetica', 'normal');
    doc.text(
      `CPF: ${employee.cpf} · CBO: ${employee.cbo || '—'} · Função: ${employee.cargo} · Admissão: ${formatDate(employee.dataAdmissao)}`,
      margin + 2.5,
      y + 22.4,
    );
    y += 28;
    doc.rect(margin, y, w, 11);
    doc.setFont('helvetica', 'bold');
    doc.text(
      `Período Aquisitivo: ${formatDate(vacation.inicioAquisitivo)} a ${formatDate(vacation.fimAquisitivo)}   |   Período de Gozo: ${formatDate(vacation.inicioGozo)} a ${formatDate(vacation.fimGozo)} (${vacation.diasGozo} dias)`,
      margin + 2.5,
      y + 4.8,
    );
    doc.setFont('helvetica', 'normal');
    doc.text(
      `Abono Pecuniário: ${vacation.abonoPecuniarioDias} dia(s) · Adiantamento 13º: ${vacation.adiantar13 ? 'Sim' : 'Não'} · Pagamento até 2 dias antes do início (Art. 145 CLT)`,
      margin + 2.5,
      y + 9.2,
    );
    y += 14;
  } else {
    drawModernHeader(
      doc,
      isBank
        ? 'RECIBO DE FÉRIAS — MODELO BANCÁRIO COM QUITAÇÃO'
        : 'RECIBO DE FÉRIAS E ABONO PECUNIÁRIO (CLT)',
      `Período Aquisitivo: ${formatDate(vacation.inicioAquisitivo)} a ${formatDate(vacation.fimAquisitivo)}`,
      provider.nome,
      margin,
      w,
    );
    y = 36;
    doc.setFillColor(...SOFT);
    doc.setDrawColor(...BORDER);
    doc.roundedRect(margin, y, w, 28, 2.5, 2.5, 'FD');
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8.5);
    doc.setTextColor(...NAVY);
    doc.text(`EMPREGADOR: ${client.nome} (${client.doc || '—'})`, margin + 3.5, y + 6);
    doc.text(`COLABORADOR: ${employee.nome} · CPF: ${employee.cpf}`, margin + 3.5, y + 12.5);
    doc.setFont('helvetica', 'normal');
    doc.setTextColor(...MUTED);
    doc.text(
      `Cargo: ${employee.cargo} · Admissão: ${formatDate(employee.dataAdmissao)} · Gozo: ${formatDate(vacation.inicioGozo)} a ${formatDate(vacation.fimGozo)} (${vacation.diasGozo} dias)`,
      margin + 3.5,
      y + 19,
    );
    doc.text(
      `Abono Pecuniário: ${vacation.abonoPecuniarioDias} dia(s) · 1ª Parcela 13º: ${vacation.adiantar13 ? 'Sim' : 'Não'}`,
      margin + 3.5,
      y + 24.5,
    );
    y += 33;
  }

  // Table
  doc.setFillColor(...(isClassic ? CLASSIC_SHADE : NAVY));
  doc.rect(margin, y, w, 7, isClassic ? 'FD' : 'F');
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8);
  doc.setTextColor(...(isClassic ? CLASSIC_INK : ([255, 255, 255] as Rgb)));
  doc.text('Cód.', margin + 2.5, y + 4.8);
  doc.text('Discriminação das Verbas de Férias', margin + 16, y + 4.8);
  doc.text('Ref.', margin + w - 72, y + 4.8, { align: 'right' });
  doc.text('Vencimentos', margin + w - 38, y + 4.8, { align: 'right' });
  doc.text('Descontos', margin + w - 3, y + 4.8, { align: 'right' });
  y += 7;

  const combined = [
    ...rows.map(([c, d, r, v]) => ({ c, d, r, prov: v, dsc: '—' })),
    ...descRows.map(([c, d, r, v]) => ({ c, d, r, prov: '—', dsc: v })),
  ];
  combined.forEach((item, idx) => {
    if (!isClassic && idx % 2 === 1) {
      doc.setFillColor(...SOFT);
      doc.rect(margin, y, w, 7, 'F');
    }
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8);
    doc.setTextColor(...(isClassic ? CLASSIC_INK : NAVY));
    doc.text(item.c, margin + 2.5, y + 4.8);
    doc.text(fitPdfText(doc, item.d, w - 95), margin + 16, y + 4.8);
    doc.text(item.r, margin + w - 72, y + 4.8, { align: 'right' });
    doc.text(item.prov, margin + w - 38, y + 4.8, { align: 'right' });
    doc.text(item.dsc, margin + w - 3, y + 4.8, { align: 'right' });
    doc.setDrawColor(...(isClassic ? CLASSIC_LINE : BORDER));
    doc.line(margin, y + 7, margin + w, y + 7);
    y += 7;
  });

  y += 5;
  if (isClassic) {
    doc.setFillColor(...CLASSIC_SHADE);
    doc.setDrawColor(...CLASSIC_LINE);
    doc.rect(margin, y, w, 12, 'FD');
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(9.5);
    doc.setTextColor(...CLASSIC_INK);
    doc.text('TOTAL LÍQUIDO DE FÉRIAS A RECEBER ==>', margin + 3.5, y + 7.5);
    doc.text(money(vacation.valorLiquido), margin + w - 3.5, y + 7.5, { align: 'right' });
  } else {
    doc.setFillColor(...NAVY);
    doc.roundedRect(margin, y, w, 13, 2.5, 2.5, 'F');
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8.5);
    doc.setTextColor(...GOLD);
    doc.text('VALOR LÍQUIDO DE FÉRIAS A RECEBER', margin + 4, y + 5.3);
    doc.setFontSize(12);
    doc.setTextColor(255, 255, 255);
    doc.text(money(vacation.valorLiquido), margin + w - 4, y + 9.2, { align: 'right' });
  }

  if (isBank) {
    y += 18;
    doc.setFillColor(...SOFT);
    doc.setDrawColor(...BORDER);
    doc.roundedRect(margin, y, w, 14, 2, 2, 'FD');
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(7.8);
    doc.setTextColor(...NAVY);
    doc.text('LIQUIDAÇÃO BANCÁRIA / CANHOTO DE RECEBIMENTO DE FÉRIAS', margin + 3, y + 5);
    doc.setFont('helvetica', 'normal');
    doc.setTextColor(...MUTED);
    const bankTxt = employee.dadosBancarios?.pixChave
      ? `Chave PIX: ${employee.dadosBancarios.pixChave}`
      : employee.dadosBancarios?.banco
        ? `Banco: ${employee.dadosBancarios.banco} · Ag. ${employee.dadosBancarios.agencia || '—'} · Conta ${employee.dadosBancarios.conta || '—'}`
        : 'Crédito bancário ou pagamento em recibo até 2 dias antes do início do gozo (Art. 145 CLT).';
    doc.text(bankTxt, margin + 3, y + 10.5);
  }

  y += 28;
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(7.8);
  doc.setTextColor(...MUTED);
  doc.text(
    'Recebi a importância líquida acima discriminada, dando plena e geral quitação das férias correspondentes ao período aquisitivo indicado.',
    margin,
    y - 10,
  );
  doc.setDrawColor(...NAVY);
  doc.line(margin, y, margin + 75, y);
  doc.line(margin + 95, y, margin + w, y);
  doc.text(`Local e Data: ____/____/________ (Emissão ${formatDate(todayIso())})`, margin, y + 5);
  doc.text(`Assinatura: ${employee.nome}`, margin + 95, y + 5);

  stampPdfFooterOnAllPages(doc, provider, {
    margin,
    pageLabel: 'Página',
    fallbackLeft: `${provider.nome} · Departamento Pessoal · Recibo de Férias`,
    borderColor: BORDER,
    textColor: MUTED,
  });

  const suffix = isClassic ? 'classico' : isBank ? 'bancario' : 'moderno';
  return {
    blob: doc.output('blob'),
    filename: `recibo-ferias-${suffix}-${cleanFile(employee.nome)}-${vacation.inicioGozo}.pdf`,
  };
}

// ============================================================================
// TRCT — TERMO DE RESCISÃO DO CONTRATO DE TRABALHO (3 MODELOS CONTÁBEIS)
// ============================================================================
export function generateTrctPdf(
  termination: HrTerminationRecord,
  client: Client,
  provider: ProviderConfig,
  template: DpDocumentTemplateId = DEFAULT_DP_DOCUMENT_TEMPLATE,
): { blob: Blob; filename: string } {
  const doc = new jsPDF({ unit: 'mm', format: 'a4' });
  const pageW = 210;
  const margin = template === 'corporativo_moderno' ? 14 : 10;
  const w = pageW - margin * 2;
  const isClassic = template === 'classico_contabil';
  const isBank = template === 'bancario_sintetico';

  const rows: Array<[string, string, string, string]> = [
    ['50', 'Saldo de Salário', money(termination.saldoSalario), '—'],
    ...(termination.avisoPrevioIndenizado > 0
      ? [
          ['69', 'Aviso-Prévio Indenizado (Lei 12.506/11)', money(termination.avisoPrevioIndenizado), '—'] as [string, string, string, string],
        ]
      : []),
    ...(termination.indenizacaoArt479 && termination.indenizacaoArt479 > 0
      ? [
          ['71', 'Indenização Art. 479 CLT (Contrato a Prazo)', money(termination.indenizacaoArt479), '—'] as [string, string, string, string],
        ]
      : []),
    ['63', '13º Salário Proporcional', money(termination.decimoTerceiroProporcional), '—'],
    ...(termination.feriasVencidasComTerco > 0
      ? [
          ['66', 'Férias Vencidas + 1/3 Constitucional', money(termination.feriasVencidasComTerco), '—'] as [string, string, string, string],
        ]
      : []),
    ['65', 'Férias Proporcionais + 1/3 Constitucional', money(termination.feriasProporcionaisComTerco), '—'],
    ...(termination.descontoAvisoPrevio > 0
      ? [
          ['103', 'Aviso-Prévio Indenizado pelo Empregado', '—', money(termination.descontoAvisoPrevio)] as [string, string, string, string],
        ]
      : []),
    ...(termination.descontoArt480 && termination.descontoArt480 > 0
      ? [
          ['104', 'Indenização Art. 480 CLT (Empregado)', '—', money(termination.descontoArt480)] as [string, string, string, string],
        ]
      : []),
    ['112.1', 'Previdência Social (INSS)', '—', money(termination.valorInss)],
    ['114.1', 'IRRF sobre Verbas Rescisórias', '—', money(termination.valorIrrf)],
    ...(termination.outrosDescontos > 0
      ? [['115', 'Outros Descontos', '—', money(termination.outrosDescontos)] as [string, string, string, string]]
      : []),
  ];

  let y = 10;
  if (isClassic) {
    doc.setDrawColor(...CLASSIC_LINE);
    doc.setFillColor(...CLASSIC_SHADE);
    doc.rect(margin, y, w, 9, 'FD');
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(10.5);
    doc.setTextColor(...CLASSIC_INK);
    doc.text('TERMO DE RESCISÃO DO CONTRATO DE TRABALHO (PORTARIA MTE 1.057/2012)', pageW / 2, y + 6, {
      align: 'center',
    });
    y += 9;

    // Official numbered blocks (01-27)
    doc.setFillColor(242, 244, 247);
    doc.rect(margin, y, w, 5.5, 'FD');
    doc.setFontSize(7.4);
    doc.text('IDENTIFICAÇÃO DO EMPREGADOR', margin + 2, y + 3.9);
    y += 5.5;
    doc.rect(margin, y, w, 12);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.3);
    doc.text(`01 CNPJ/CEI: ${client.doc || '—'}`, margin + 2, y + 4.5);
    doc.text(`02 Razão Social: ${client.nome.toUpperCase()}`, margin + 54, y + 4.5);
    doc.text(fitPdfText(doc, `03 Endereço: ${client.end || '—'}`, w - 4), margin + 2, y + 9.5);
    y += 12;

    doc.setFillColor(242, 244, 247);
    doc.rect(margin, y, w, 5.5, 'FD');
    doc.setFont('helvetica', 'bold');
    doc.text('IDENTIFICAÇÃO DO TRABALHADOR E CONTRATO', margin + 2, y + 3.9);
    y += 5.5;
    doc.rect(margin, y, w, 18);
    doc.setFont('helvetica', 'normal');
    doc.text(`11 Nome: ${termination.funcionarioNome.toUpperCase()}`, margin + 2, y + 4.5);
    doc.text(`18 CPF: ${termination.funcionarioCpf}`, margin + 125, y + 4.5);
    doc.text(
      `22 Causa do Afastamento: ${HR_TERMINATION_REASON_LABELS[termination.motivo]}`,
      margin + 2,
      y + 9.8,
    );
    doc.text(`24 Admissão: ${formatDate(termination.dataAdmissao)}`, margin + 125, y + 9.8);
    doc.text(
      `25 Aviso Prévio: ${HR_NOTICE_LABELS[termination.avisoPrevio]} (${termination.diasAvisoPrevio}d) · 26 Afastamento: ${formatDate(termination.dataDesligamento)}`,
      margin + 2,
      y + 15,
    );
    y += 20;
  } else {
    drawModernHeader(
      doc,
      isBank
        ? 'TRCT — RESCISÃO CONTRATUAL E LIQUIDAÇÃO BANCÁRIA (ART. 477 CLT)'
        : 'TERMO DE RESCISÃO DO CONTRATO DE TRABALHO (TRCT)',
      `Motivo: ${HR_TERMINATION_REASON_LABELS[termination.motivo]} · ${HR_NOTICE_LABELS[termination.avisoPrevio]}`,
      provider.nome,
      margin,
      w,
    );
    y = 36;
    doc.setFillColor(...SOFT);
    doc.setDrawColor(...BORDER);
    doc.roundedRect(margin, y, w, 30, 2.5, 2.5, 'FD');
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8.4);
    doc.setTextColor(...NAVY);
    doc.text(`EMPREGADOR: ${client.nome} · CNPJ/CPF: ${client.doc || '—'}`, margin + 3.5, y + 6);
    doc.text(`TRABALHADOR: ${termination.funcionarioNome} · CPF: ${termination.funcionarioCpf}`, margin + 3.5, y + 12.5);
    doc.setFont('helvetica', 'normal');
    doc.setTextColor(...MUTED);
    doc.text(
      `Cargo: ${termination.cargo} · Admissão: ${formatDate(termination.dataAdmissao)} · Desligamento: ${formatDate(termination.dataDesligamento)}`,
      margin + 3.5,
      y + 19,
    );
    doc.text(
      `Aviso-Prévio: ${termination.diasAvisoPrevio} dia(s) · Prazo Legal Pagamento (Art. 477 CLT): ${formatDate(termination.prazoPagamento)}`,
      margin + 3.5,
      y + 25,
    );
    y += 35;
  }

  doc.setFillColor(...(isClassic ? CLASSIC_SHADE : NAVY));
  doc.rect(margin, y, w, 7, isClassic ? 'FD' : 'F');
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8);
  doc.setTextColor(...(isClassic ? CLASSIC_INK : ([255, 255, 255] as Rgb)));
  doc.text('Campo', margin + 2.5, y + 4.8);
  doc.text('Discriminação das Verbas Rescisórias', margin + 18, y + 4.8);
  doc.text('Proventos', margin + w - 42, y + 4.8, { align: 'right' });
  doc.text('Descontos', margin + w - 3, y + 4.8, { align: 'right' });
  y += 7;

  rows.forEach(([campo, desc, prov, dsc], idx) => {
    if (!isClassic && idx % 2 === 1) {
      doc.setFillColor(...SOFT);
      doc.rect(margin, y, w, 7, 'F');
    }
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8);
    doc.setTextColor(...(isClassic ? CLASSIC_INK : NAVY));
    doc.text(campo, margin + 2.5, y + 4.8);
    doc.text(desc, margin + 18, y + 4.8);
    doc.text(prov, margin + w - 42, y + 4.8, { align: 'right' });
    doc.text(dsc, margin + w - 3, y + 4.8, { align: 'right' });
    doc.setDrawColor(...(isClassic ? CLASSIC_LINE : BORDER));
    doc.line(margin, y + 7, margin + w, y + 7);
    y += 7;
  });

  y += 5;
  doc.setFillColor(...SOFT);
  doc.setDrawColor(...(isClassic ? CLASSIC_LINE : BORDER));
  doc.rect(margin, y, w, 12, 'FD');
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(7.9);
  doc.setTextColor(...(isClassic ? CLASSIC_INK : NAVY));
  doc.text(
    `99 Total Bruto: ${money(termination.totalProventos)}   |   115 Total Deduções: ${money(termination.totalDescontos)}   |   Multa FGTS (${termination.multaFgtsPercent}%): ${money(termination.multaFgtsValor)}`,
    margin + 3,
    y + 7.4,
  );

  y += 15;
  if (isClassic) {
    doc.setFillColor(...CLASSIC_SHADE);
    doc.setDrawColor(...CLASSIC_LINE);
    doc.rect(margin, y, w, 12, 'FD');
    doc.setFontSize(9.5);
    doc.text('116 VALOR RESCISÓRIO LÍQUIDO ==>', margin + 3.5, y + 7.6);
    doc.text(money(termination.valorLiquidoTrct), margin + w - 3.5, y + 7.6, { align: 'right' });
  } else {
    doc.setFillColor(...NAVY);
    doc.roundedRect(margin, y, w, 13, 2.5, 2.5, 'F');
    doc.setTextColor(...GOLD);
    doc.setFontSize(8);
    doc.text('VALOR LÍQUIDO RESCISÓRIO (TRCT — CAMPO 116)', margin + 4, y + 5.2);
    doc.setTextColor(255, 255, 255);
    doc.setFontSize(12);
    doc.text(money(termination.valorLiquidoTrct), margin + w - 4, y + 9.2, { align: 'right' });
  }

  if (isBank) {
    y += 17;
    doc.setFillColor(...SOFT);
    doc.setDrawColor(...BORDER);
    doc.roundedRect(margin, y, w, 14, 2, 2, 'FD');
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(7.8);
    doc.setTextColor(...NAVY);
    doc.text('PRAZO LEGAL DE LIQUIDAÇÃO E GUIA FGTS DIGITAL RESCISÓRIO', margin + 3, y + 5);
    doc.setFont('helvetica', 'normal');
    doc.setTextColor(...MUTED);
    doc.text(
      `Prazo máximo Art. 477 §6º CLT: ${formatDate(termination.prazoPagamento)} · Multa Rescisória FGTS (${termination.multaFgtsPercent}%): ${money(termination.multaFgtsValor)}`,
      margin + 3,
      y + 10.5,
    );
  }

  y += 28;
  doc.setDrawColor(...NAVY);
  doc.line(margin, y, margin + 75, y);
  doc.line(margin + 95, y, margin + w, y);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(7.8);
  doc.setTextColor(...MUTED);
  doc.text(`150 Empregador: ${client.nome}`, margin, y + 5);
  doc.text(`151 Trabalhador: ${termination.funcionarioNome}`, margin + 95, y + 5);

  stampPdfFooterOnAllPages(doc, provider, {
    margin,
    pageLabel: 'Página',
    fallbackLeft: `${provider.nome} · Departamento Pessoal · TRCT`,
    borderColor: BORDER,
    textColor: MUTED,
  });

  const suffix = isClassic ? 'classico' : isBank ? 'bancario' : 'moderno';
  return {
    blob: doc.output('blob'),
    filename: `trct-${suffix}-${cleanFile(termination.funcionarioNome)}-${termination.dataDesligamento}.pdf`,
  };
}
