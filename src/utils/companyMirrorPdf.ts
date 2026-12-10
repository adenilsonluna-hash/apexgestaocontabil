import { jsPDF } from 'jspdf';
import { APEX_LOGO_LIGHT } from '../assets/apexLogos';
import { ProviderConfig } from '../types/apex';
import { ResolvedDocumentAccountant } from './accountants';
import { loadImageAsPngForPdf, resolveOfficeDocumentBrand } from './brandMedia';
import { buildClientFinancialBreakdown, CompanyMirror } from './companyMirror';
import { CashFlowPoint, roundCurrency } from './finance';
import { brl, formatDate, formatReference } from './format';
import { HR_CONTRACT_LABELS, HR_EMPLOYEE_STATUS_LABELS } from './hr';
import { stampPdfFooterOnAllPages } from './pdfFooter';
import {
  computeContainedLogoRect,
  fitPdfText,
  fitPdfTextWithShrink,
} from './pdfLayout';

export async function generateCompanyMirrorPdf(
  mirror: CompanyMirror,
  provider: ProviderConfig,
  refToday: string,
  accountant?: ResolvedDocumentAccountant,
): Promise<{ blob: Blob; filename: string }> {
  const accNome = accountant?.nome || provider.contador;
  const accCrc = accountant?.crc || '';
  const accCpf = accountant?.cpf || provider.cpf;
  const doc = new jsPDF({ unit: 'mm', format: 'a4' });
  const officeBrand = resolveOfficeDocumentBrand(provider);
  const logo = await loadImageAsPngForPdf(officeBrand.logoUrl, APEX_LOGO_LIGHT, {
    ...officeBrand,
    adaptDarkInk: false,
  });
  const pageWidth = 210;
  const pageHeight = 297;
  const margin = 14;
  const contentWidth = pageWidth - margin * 2;
  const money = (v: number) => brl(v).replace(/\u00a0/g, ' ');

  const NAVY: [number, number, number] = [7, 27, 45];
  const TEAL: [number, number, number] = [10, 56, 62];
  const GOLD: [number, number, number] = [212, 152, 26];
  const MUTED: [number, number, number] = [71, 88, 108];
  const BORDER: [number, number, number] = [216, 226, 234];
  const GREEN: [number, number, number] = [14, 122, 92];
  const RED: [number, number, number] = [176, 58, 46];
  const SOFT_BG: [number, number, number] = [243, 247, 250];

  // Header band
  doc.setFillColor(...NAVY);
  doc.rect(0, 0, pageWidth, 34, 'F');
  doc.setFillColor(...TEAL);
  doc.triangle(pageWidth - 66, 0, pageWidth, 0, pageWidth, 34, 'F');
  doc.setFillColor(...GOLD);
  doc.rect(0, 34, pageWidth, 1.5, 'F');

  let logoRightEdge = margin;
  if (logo) {
    const logoFrameW = 36;
    const logoFrameH = 24;
    const logoFrameY = (34 - logoFrameH) / 2;
    const fittedLogo = computeContainedLogoRect(
      logo.w,
      logo.h,
      margin + 1.5,
      logoFrameY + 1.5,
      logoFrameW - 3,
      logoFrameH - 3,
      false,
    );
    doc.setFillColor(255, 255, 255);
    doc.roundedRect(margin, logoFrameY, logoFrameW, logoFrameH, 2.8, 2.8, 'F');
    doc.addImage(logo.d, 'PNG', fittedLogo.x, fittedLogo.y, fittedLogo.w, fittedLogo.h);
    logoRightEdge = margin + logoFrameW + 6;
  }

  const rightHeaderMaxW = Math.max(84, pageWidth - margin - logoRightEdge);
  doc.setFont('helvetica', 'bold');
  const titleFitted = fitPdfTextWithShrink(doc, 'ESPELHO RESUMIDO DA EMPRESA', rightHeaderMaxW, 13.5, 9.5);
  doc.setFontSize(titleFitted.fontSize);
  doc.setTextColor(255, 255, 255);
  doc.text(titleFitted.text, pageWidth - margin, 13.5, { align: 'right' });

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.5);
  doc.setTextColor(...GOLD);
  doc.text(
    fitPdfText(
      doc,
      `${provider.nome}${officeBrand.slogan ? ` · ${officeBrand.slogan}` : ''} · Emitido em ${formatDate(refToday)} · Período: ${mirror.periodLabel}`,
      rightHeaderMaxW,
    ),
    pageWidth - margin,
    20.5,
    { align: 'right' },
  );
  doc.setFontSize(7.8);
  doc.setTextColor(214, 228, 238);
  doc.text(
    fitPdfText(doc, `Resp. Técnico: ${accNome}${accCrc ? ` · ${accCrc}` : ''}`, rightHeaderMaxW),
    pageWidth - margin,
    26.8,
    { align: 'right' },
  );

  let y = 43;

  const ensureSpace = (needed: number) => {
    if (y + needed > pageHeight - 16) {
      doc.addPage();
      y = 16;
    }
  };

  const drawSectionTitle = (title: string) => {
    ensureSpace(14);
    doc.setFillColor(...TEAL);
    doc.roundedRect(margin, y, 2.5, 5.5, 1, 1, 'F');
    doc.setFont('helvetica', 'bold');
    const fitted = fitPdfTextWithShrink(doc, title.toUpperCase(), contentWidth - 6, 10.6, 8.5);
    doc.setFontSize(fitted.fontSize);
    doc.setTextColor(...NAVY);
    doc.text(fitted.text, margin + 5, y + 4.3);
    y += 8.5;
  };

  // Client Identification card
  doc.setFillColor(...SOFT_BG);
  doc.setDrawColor(...BORDER);
  doc.roundedRect(margin, y, contentWidth, 24.5, 3, 3, 'FD');

  doc.setFont('helvetica', 'bold');
  const clientNameFitted = fitPdfTextWithShrink(doc, mirror.client.nome, contentWidth - 8, 11.8, 9);
  doc.setFontSize(clientNameFitted.fontSize);
  doc.setTextColor(...NAVY);
  doc.text(clientNameFitted.text, margin + 4, y + 7.5);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.2);
  doc.setTextColor(...MUTED);
  const idLine = [
    mirror.client.doc ? `CNPJ/CPF: ${mirror.client.doc}` : 'Sem CNPJ/CPF',
    mirror.client.tel ? `Tel: ${mirror.client.tel}` : null,
    mirror.client.email ? `E-mail: ${mirror.client.email}` : null,
  ]
    .filter(Boolean)
    .join('   ·   ');
  doc.text(fitPdfText(doc, idLine, contentWidth - 8), margin + 4, y + 13.6);

  const officeLine = `Contratos ativos: ${mirror.activeContractsCount} (MRR ${money(mirror.mrrContratos)}) · Honorários em aberto: ${money(mirror.abertoEscritorio)} · Em atraso: ${money(mirror.atrasoEscritorio)}`;
  doc.text(fitPdfText(doc, officeLine, contentWidth - 8), margin + 4, y + 19.6);
  y += 30;

  // 1. Financial Result (Escrituração)
  drawSectionTitle(`1. Resultado Financeiro da Empresa (${mirror.periodLabel})`);
  const cardW = (contentWidth - 6) / 3;
  const kpis: Array<{ label: string; value: string; color: [number, number, number] }> = [
    { label: 'RECEITA (ENTRADAS)', value: money(mirror.receita), color: GREEN },
    { label: 'DESPESAS (SAÍDAS)', value: money(mirror.despesas), color: RED },
    {
      label: 'LUCRO LÍQUIDO',
      value: money(mirror.lucro),
      color: mirror.lucro >= 0 ? GREEN : RED,
    },
  ];
  kpis.forEach((k, idx) => {
    const x = margin + idx * (cardW + 3);
    doc.setFillColor(255, 255, 255);
    doc.setDrawColor(...BORDER);
    doc.roundedRect(x, y, cardW, 18.5, 2.8, 2.8, 'FD');
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(7.4);
    doc.setTextColor(...MUTED);
    doc.text(fitPdfText(doc, k.label, cardW - 7), x + 3.5, y + 6);
    doc.setFontSize(11.5);
    doc.setTextColor(...k.color);
    doc.text(fitPdfText(doc, k.value, cardW - 7), x + 3.5, y + 13.5);
  });
  y += 23;

  // 2. Guias a Vencer & Vencidas
  drawSectionTitle('2. Guias Fiscais — A Vencer e Vencidas');
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9);
  doc.setTextColor(...RED);
  doc.text(
    `Guias vencidas: ${mirror.guidesVencidas.length} (${money(mirror.guidesVencidasTotal)})`,
    margin,
    y + 4,
  );
  doc.setTextColor(...NAVY);
  doc.text(
    `Guias a vencer: ${mirror.guidesAVencer.length} (${money(mirror.guidesAVencerTotal)})`,
    margin + 68,
    y + 4,
  );
  doc.setTextColor(...GREEN);
  doc.text(
    `Pagas: ${mirror.guidesPagasCount} (${money(mirror.guidesPagasTotal)})`,
    margin + 136,
    y + 4,
  );
  y += 8;

  const combinedGuides = [
    ...mirror.guidesVencidas.map((g) => ({ g, situacao: 'VENCIDA' as const })),
    ...mirror.guidesAVencer.map((g) => ({ g, situacao: 'A VENCER' as const })),
  ];
  if (combinedGuides.length > 0) {
    combinedGuides.slice(0, 12).forEach(({ g, situacao }) => {
      ensureSpace(7);
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(8.4);
      doc.setTextColor(...(situacao === 'VENCIDA' ? RED : NAVY));
      doc.text(fitPdfText(doc, `[${situacao}] ${g.nome}`, 90), margin + 2, y + 3.5);
      doc.setTextColor(...MUTED);
      doc.text(
        fitPdfText(doc, `Comp: ${formatReference(g.ref)} · Venc: ${formatDate(g.venc)}`, 54),
        margin + 94,
        y + 3.5,
      );
      doc.setFont('helvetica', 'bold');
      doc.setTextColor(...NAVY);
      doc.text(g.valor ? money(g.valor) : '—', pageWidth - margin - 2, y + 3.5, { align: 'right' });
      y += 5.8;
    });
    y += 4;
  } else {
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8.5);
    doc.setTextColor(...MUTED);
    doc.text('Nenhuma guia pendente ou vencida no momento.', margin, y + 3.5);
    y += 8;
  }

  // 3. Solicitação de Documentos & Documentos Recebidos
  drawSectionTitle('3. Documentos Solicitados e Recebidos');
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.5);
  doc.setTextColor(...NAVY);
  doc.text(
    `Solicitações em aberto: ${mirror.pendingDocRequestsCount}  ·  Tipos pendentes do dossiê: ${mirror.missingDocTypes.length}  ·  Documentos recebidos: ${mirror.receivedDocs.length} (+${mirror.pendingPortalUploads.length} no portal)`,
    margin,
    y + 4,
  );
  y += 7.5;

  if (mirror.explicitDocRequests.length > 0) {
    mirror.explicitDocRequests.slice(0, 8).forEach((req) => {
      ensureSpace(6);
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(8);
      doc.setTextColor(...(req.status === 'pendente' ? RED : GREEN));
      doc.text(req.status === 'pendente' ? '[SOLICITADO]' : '[RECEBIDO]', margin + 2, y + 3.5);
      doc.setFont('helvetica', 'normal');
      doc.setTextColor(...NAVY);
      doc.text(
        fitPdfText(
          doc,
          `${req.titulo}${req.prazo ? ` (Prazo: ${formatDate(req.prazo)})` : ''}`,
          contentWidth - 30,
        ),
        margin + 27,
        y + 3.5,
      );
      y += 5.5;
    });
    y += 2;
  }

  if (mirror.receivedDocs.length > 0) {
    mirror.receivedDocs.slice(0, 8).forEach((d) => {
      ensureSpace(6);
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(8);
      doc.setTextColor(...MUTED);
      doc.text(`• Entregue em ${formatDate(d.data)}:`, margin + 2, y + 3.5);
      doc.setTextColor(...NAVY);
      doc.text(fitPdfText(doc, d.nome, contentWidth - 43), margin + 40, y + 3.5);
      y += 5.2;
    });
  }
  y += 5;

  // 4. Funcionários e Salários por Nome
  drawSectionTitle('4. Funcionários e Salários por Nome');
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8.6);
  doc.setTextColor(...NAVY);
  doc.text(
    fitPdfText(
      doc,
      `Total de funcionários: ${mirror.employeesCount} (${mirror.activeEmployeesCount} ativo(s), ${mirror.onboardingCount} em admissão, ${mirror.terminatingCount} em rescisão)`,
      contentWidth - 52,
    ),
    margin,
    y + 4,
  );
  doc.setTextColor(...GREEN);
  doc.text(`Folha ativa: ${money(mirror.activePayrollTotal)}`, pageWidth - margin, y + 4, {
    align: 'right',
  });
  y += 8;

  if (mirror.employeesByName.length > 0) {
    ensureSpace(12);
    doc.setFillColor(...SOFT_BG);
    doc.rect(margin, y, contentWidth, 6.5, 'F');
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8);
    doc.setTextColor(...MUTED);
    doc.text('NOME DO FUNCIONÁRIO', margin + 2, y + 4.5);
    doc.text('CARGO / REGIME', margin + 68, y + 4.5);
    doc.text('SITUAÇÃO', margin + 128, y + 4.5);
    doc.text('SALÁRIO', pageWidth - margin - 2, y + 4.5, { align: 'right' });
    y += 7;

    mirror.employeesByName.forEach((emp) => {
      ensureSpace(7);
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(8.4);
      doc.setTextColor(...NAVY);
      doc.text(fitPdfText(doc, emp.nome, 62), margin + 2, y + 4.2);
      doc.setFont('helvetica', 'normal');
      doc.setTextColor(...MUTED);
      doc.text(
        fitPdfText(doc, `${emp.cargo} (${HR_CONTRACT_LABELS[emp.tipoContrato]})`, 56),
        margin + 68,
        y + 4.2,
      );
      doc.text(fitPdfText(doc, HR_EMPLOYEE_STATUS_LABELS[emp.status], 26), margin + 128, y + 4.2);
      doc.setFont('helvetica', 'bold');
      doc.setTextColor(...NAVY);
      doc.text(money(emp.salario), pageWidth - margin - 2, y + 4.2, { align: 'right' });
      doc.setDrawColor(...BORDER);
      doc.line(margin, y + 5.8, pageWidth - margin, y + 5.8);
      y += 6.2;
    });
  } else {
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8.5);
    doc.setTextColor(...MUTED);
    doc.text('Nenhum funcionário cadastrado para esta empresa.', margin, y + 4);
  }

  ensureSpace(14);
  y += 6;
  doc.setDrawColor(...BORDER);
  doc.line(margin, y, pageWidth - margin, y);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8);
  doc.setTextColor(...NAVY);
  doc.text(
    `Responsável técnico: ${accNome}${accCrc ? ` · ${accCrc}` : ''}${accCpf ? ` · CPF ${accCpf}` : ''}`,
    margin,
    y + 5,
  );

  stampPdfFooterOnAllPages(doc, provider, {
    margin,
    pageLabel: 'Página',
    fallbackLeft: `${provider.nome} · Resp. Técnico: ${accNome}${accCrc ? ` · ${accCrc}` : ''}${accCpf ? ` · CPF ${accCpf}` : ''}`,
    borderColor: BORDER,
    textColor: MUTED,
  });

  const cleanClient = mirror.client.nome
    .normalize('NFD')
    .replace(/[^\w]+/g, '-')
    .replace(/^-|-$/g, '');
  const filename = `Espelho-${cleanClient || 'Empresa'}-${refToday}.pdf`;
  return { blob: doc.output('blob'), filename };
}

export async function generateClientFinancialSummaryPdf(
  mirror: CompanyMirror,
  monthlySeries: CashFlowPoint[],
  provider: ProviderConfig,
  refToday: string,
  accountant?: ResolvedDocumentAccountant,
): Promise<{ blob: Blob; filename: string }> {
  const accNome = accountant?.nome || provider.contador;
  const accCrc = accountant?.crc || '';
  const accCpf = accountant?.cpf || provider.cpf;
  const doc = new jsPDF({ unit: 'mm', format: 'a4' });
  const officeBrand = resolveOfficeDocumentBrand(provider);
  const logo = await loadImageAsPngForPdf(officeBrand.logoUrl, APEX_LOGO_LIGHT, {
    ...officeBrand,
    adaptDarkInk: false,
  });
  const pageWidth = 210;
  const pageHeight = 297;
  const margin = 14;
  const contentWidth = pageWidth - margin * 2;
  const money = (v: number) => brl(v).replace(/\u00a0/g, ' ');
  const breakdown = buildClientFinancialBreakdown(mirror.bookkeepingSummary);

  const NAVY: [number, number, number] = [7, 27, 45];
  const TEAL: [number, number, number] = [10, 56, 62];
  const GOLD: [number, number, number] = [212, 152, 26];
  const MUTED: [number, number, number] = [71, 88, 108];
  const BORDER: [number, number, number] = [216, 226, 234];
  const GREEN: [number, number, number] = [14, 122, 92];
  const RED: [number, number, number] = [176, 58, 46];
  const SOFT_BG: [number, number, number] = [243, 247, 250];

  // Header band
  doc.setFillColor(...NAVY);
  doc.rect(0, 0, pageWidth, 34, 'F');
  doc.setFillColor(...TEAL);
  doc.triangle(pageWidth - 66, 0, pageWidth, 0, pageWidth, 34, 'F');
  doc.setFillColor(...GOLD);
  doc.rect(0, 34, pageWidth, 1.5, 'F');

  let logoRightEdge = margin;
  if (logo) {
    const logoFrameW = 36;
    const logoFrameH = 24;
    const logoFrameY = (34 - logoFrameH) / 2;
    const fittedLogo = computeContainedLogoRect(
      logo.w,
      logo.h,
      margin + 1.5,
      logoFrameY + 1.5,
      logoFrameW - 3,
      logoFrameH - 3,
      false,
    );
    doc.setFillColor(255, 255, 255);
    doc.roundedRect(margin, logoFrameY, logoFrameW, logoFrameH, 2.8, 2.8, 'F');
    doc.addImage(logo.d, 'PNG', fittedLogo.x, fittedLogo.y, fittedLogo.w, fittedLogo.h);
    logoRightEdge = margin + logoFrameW + 6;
  }

  const rightHeaderMaxW = Math.max(84, pageWidth - margin - logoRightEdge);
  doc.setFont('helvetica', 'bold');
  const titleFitted = fitPdfTextWithShrink(doc, 'RESUMO FINANCEIRO DO CLIENTE', rightHeaderMaxW, 13.5, 9.5);
  doc.setFontSize(titleFitted.fontSize);
  doc.setTextColor(255, 255, 255);
  doc.text(titleFitted.text, pageWidth - margin, 13.5, { align: 'right' });

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.5);
  doc.setTextColor(...GOLD);
  doc.text(
    fitPdfText(
      doc,
      `${provider.nome}${officeBrand.slogan ? ` · ${officeBrand.slogan}` : ''} · Emitido em ${formatDate(refToday)} · Período: ${mirror.periodLabel}`,
      rightHeaderMaxW,
    ),
    pageWidth - margin,
    20.5,
    { align: 'right' },
  );
  doc.setFontSize(7.8);
  doc.setTextColor(214, 228, 238);
  doc.text(
    fitPdfText(doc, `Resp. Técnico: ${accNome}${accCrc ? ` · ${accCrc}` : ''}`, rightHeaderMaxW),
    pageWidth - margin,
    26.8,
    { align: 'right' },
  );

  let y = 43;

  const ensureSpace = (needed: number) => {
    if (y + needed > pageHeight - 19) {
      doc.addPage();
      y = 16;
    }
  };

  const drawSectionTitle = (title: string) => {
    ensureSpace(14);
    doc.setFillColor(...TEAL);
    doc.roundedRect(margin, y, 2.5, 5.5, 1, 1, 'F');
    doc.setFont('helvetica', 'bold');
    const fitted = fitPdfTextWithShrink(doc, title.toUpperCase(), contentWidth - 6, 10.4, 8.4);
    doc.setFontSize(fitted.fontSize);
    doc.setTextColor(...NAVY);
    doc.text(fitted.text, margin + 5, y + 4.3);
    y += 8.5;
  };

  // Client identification block
  doc.setFillColor(...SOFT_BG);
  doc.setDrawColor(...BORDER);
  doc.roundedRect(margin, y, contentWidth, 23.5, 3, 3, 'FD');

  doc.setFont('helvetica', 'bold');
  const clientNameFitted = fitPdfTextWithShrink(doc, mirror.client.nome, contentWidth - 8, 11.8, 9);
  doc.setFontSize(clientNameFitted.fontSize);
  doc.setTextColor(...NAVY);
  doc.text(clientNameFitted.text, margin + 4, y + 7.5);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.2);
  doc.setTextColor(...MUTED);
  const idLine = [
    mirror.client.doc ? `CNPJ/CPF: ${mirror.client.doc}` : 'Sem CNPJ/CPF',
    mirror.client.tel ? `Tel: ${mirror.client.tel}` : null,
    mirror.client.email ? `E-mail: ${mirror.client.email}` : null,
  ]
    .filter(Boolean)
    .join('   ·   ');
  doc.text(fitPdfText(doc, idLine, contentWidth - 8), margin + 4, y + 13.5);
  doc.text(
    fitPdfText(
      doc,
      `Base: Escrituração diária · Contratos ativos: ${mirror.activeContractsCount} (MRR ${money(mirror.mrrContratos)}) · Folha ativa: ${money(mirror.activePayrollTotal)}`,
      contentWidth - 8,
    ),
    margin + 4,
    y + 19.3,
  );
  y += 29;

  // 1. KPIs (Receita, Despesas, Lucro exibidos)
  drawSectionTitle(`1. Receita, Despesas e Lucro (${mirror.periodLabel})`);
  const cardW = (contentWidth - 6) / 3;
  const kpis: Array<{
    label: string;
    value: string;
    sub: string;
    color: [number, number, number];
  }> = [
    {
      label: 'RECEITA DO CLIENTE',
      value: money(mirror.receita),
      sub: `${breakdown.entradasCount} entrada(s) em ${mirror.periodLabel}`,
      color: GREEN,
    },
    {
      label: 'DESPESAS DO CLIENTE',
      value: money(mirror.despesas),
      sub: `${breakdown.saidasCount} saída(s) em ${mirror.periodLabel}`,
      color: RED,
    },
    {
      label: 'LUCRO LÍQUIDO',
      value: money(mirror.lucro),
      sub: `Margem: ${breakdown.margemLucroPct.toFixed(1).replace('.', ',')}%`,
      color: mirror.lucro >= 0 ? GREEN : RED,
    },
  ];
  kpis.forEach((k, idx) => {
    const x = margin + idx * (cardW + 3);
    doc.setFillColor(255, 255, 255);
    doc.setDrawColor(...BORDER);
    doc.roundedRect(x, y, cardW, 21.5, 2.8, 2.8, 'FD');
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(7.4);
    doc.setTextColor(...MUTED);
    doc.text(fitPdfText(doc, k.label, cardW - 7), x + 3.5, y + 5.8);
    doc.setFontSize(11.5);
    doc.setTextColor(...k.color);
    doc.text(fitPdfText(doc, k.value, cardW - 7), x + 3.5, y + 13.2);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.1);
    doc.setTextColor(...MUTED);
    doc.text(fitPdfText(doc, k.sub, cardW - 7), x + 3.5, y + 18.2);
  });
  y += 27;

  // 2. Evolução Mensal (mesma série do gráfico Recharts)
  drawSectionTitle(`2. Comparativo Mensal — Receitas x Despesas (${monthlySeries.length} meses)`);
  if (monthlySeries.length > 0) {
    ensureSpace(14);
    doc.setFillColor(...SOFT_BG);
    doc.rect(margin, y, contentWidth, 6.5, 'F');
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8);
    doc.setTextColor(...MUTED);
    doc.text('COMPETÊNCIA', margin + 2, y + 4.5);
    doc.text('RECEITAS (ENTRADAS)', margin + 88, y + 4.5, { align: 'right' });
    doc.text('DESPESAS (SAÍDAS)', margin + 136, y + 4.5, { align: 'right' });
    doc.text('RESULTADO LÍQUIDO', pageWidth - margin - 2, y + 4.5, { align: 'right' });
    y += 7;

    monthlySeries.forEach((row) => {
      ensureSpace(6.5);
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(8.3);
      doc.setTextColor(...NAVY);
      doc.text(row.label, margin + 2, y + 4);
      doc.setFont('helvetica', 'normal');
      doc.setTextColor(...GREEN);
      doc.text(money(row.receitas), margin + 88, y + 4, { align: 'right' });
      doc.setTextColor(...RED);
      doc.text(money(row.despesas), margin + 136, y + 4, { align: 'right' });
      doc.setFont('helvetica', 'bold');
      doc.setTextColor(...(row.saldo >= 0 ? GREEN : RED));
      doc.text(money(row.saldo), pageWidth - margin - 2, y + 4, { align: 'right' });
      doc.setDrawColor(...BORDER);
      doc.line(margin, y + 5.6, pageWidth - margin, y + 5.6);
      y += 6;
    });

    const totalRecSeries = roundCurrency(monthlySeries.reduce((acc, r) => acc + r.receitas, 0));
    const totalDespSeries = roundCurrency(monthlySeries.reduce((acc, r) => acc + r.despesas, 0));
    const totalSaldoSeries = roundCurrency(totalRecSeries - totalDespSeries);
    ensureSpace(8);
    doc.setFillColor(...SOFT_BG);
    doc.rect(margin, y, contentWidth, 6.5, 'F');
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8.3);
    doc.setTextColor(...NAVY);
    doc.text(`TOTAL (${monthlySeries.length} MESES)`, margin + 2, y + 4.4);
    doc.setTextColor(...GREEN);
    doc.text(money(totalRecSeries), margin + 88, y + 4.4, { align: 'right' });
    doc.setTextColor(...RED);
    doc.text(money(totalDespSeries), margin + 136, y + 4.4, { align: 'right' });
    doc.setTextColor(...(totalSaldoSeries >= 0 ? GREEN : RED));
    doc.text(money(totalSaldoSeries), pageWidth - margin - 2, y + 4.4, { align: 'right' });
    y += 11;
  }

  // 3. Composição por Categoria
  drawSectionTitle(`3. Composição por Categoria (${mirror.periodLabel})`);
  const renderCategoryGroup = (
    heading: string,
    items: typeof breakdown.entradasPorCategoria,
    accent: [number, number, number],
    emptyMsg: string,
  ) => {
    ensureSpace(12);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8.8);
    doc.setTextColor(...accent);
    doc.text(heading, margin, y + 3.8);
    y += 5.5;

    if (items.length === 0) {
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(8.2);
      doc.setTextColor(...MUTED);
      doc.text(emptyMsg, margin + 2, y + 3.5);
      y += 7;
      return;
    }

    items.forEach((cat) => {
      ensureSpace(6);
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(8.2);
      doc.setTextColor(...NAVY);
      doc.text(fitPdfText(doc, `${cat.categoria} (${cat.count} lanc.)`, 112), margin + 2, y + 3.8);
      doc.setTextColor(...MUTED);
      doc.text(`${cat.percentual.toFixed(1).replace('.', ',')}%`, margin + 132, y + 3.8, {
        align: 'right',
      });
      doc.setFont('helvetica', 'bold');
      doc.setTextColor(...accent);
      doc.text(money(cat.total), pageWidth - margin - 2, y + 3.8, { align: 'right' });
      doc.setDrawColor(...BORDER);
      doc.line(margin, y + 5.2, pageWidth - margin, y + 5.2);
      y += 5.6;
    });
    y += 3;
  };

  renderCategoryGroup(
    'Entradas por categoria',
    breakdown.entradasPorCategoria,
    GREEN,
    'Nenhuma entrada registrada no período selecionado.',
  );
  renderCategoryGroup(
    'Saídas por categoria',
    breakdown.saidasPorCategoria,
    RED,
    'Nenhuma saída registrada no período selecionado.',
  );

  // 4. Detalhamento dos lançamentos da escrituração no período
  drawSectionTitle(`4. Lançamentos do Período (${mirror.bookkeepingSummary.filtered.length})`);
  if (mirror.bookkeepingSummary.filtered.length > 0) {
    ensureSpace(12);
    doc.setFillColor(...SOFT_BG);
    doc.rect(margin, y, contentWidth, 6.5, 'F');
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(7.8);
    doc.setTextColor(...MUTED);
    doc.text('DATA', margin + 2, y + 4.4);
    doc.text('TIPO', margin + 24, y + 4.4);
    doc.text('CATEGORIA', margin + 45, y + 4.4);
    doc.text('DESCRIÇÃO', margin + 88, y + 4.4);
    doc.text('VALOR', pageWidth - margin - 2, y + 4.4, { align: 'right' });
    y += 7;

    mirror.bookkeepingSummary.filtered.forEach((entry) => {
      ensureSpace(6.5);
      const isEntrada = entry.tipo === 'entrada';
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(8);
      doc.setTextColor(...MUTED);
      doc.text(formatDate(entry.data), margin + 2, y + 4);
      doc.setFont('helvetica', 'bold');
      doc.setTextColor(...(isEntrada ? GREEN : RED));
      doc.text(isEntrada ? 'Entrada' : 'Saída', margin + 24, y + 4);
      doc.setFont('helvetica', 'normal');
      doc.setTextColor(...NAVY);
      doc.text(fitPdfText(doc, entry.categoria || '—', 40), margin + 45, y + 4);
      doc.text(fitPdfText(doc, entry.descricao || '—', 64), margin + 88, y + 4);
      doc.setFont('helvetica', 'bold');
      doc.setTextColor(...(isEntrada ? GREEN : RED));
      doc.text(
        `${isEntrada ? '+' : '-'} ${money(entry.valor)}`,
        pageWidth - margin - 2,
        y + 4,
        { align: 'right' },
      );
      doc.setDrawColor(...BORDER);
      doc.line(margin, y + 5.4, pageWidth - margin, y + 5.4);
      y += 5.8;
    });
  } else {
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8.5);
    doc.setTextColor(...MUTED);
    doc.text('Nenhum lançamento na escrituração para o período selecionado.', margin, y + 4);
  }

  ensureSpace(14);
  y += 6;
  doc.setDrawColor(...BORDER);
  doc.line(margin, y, pageWidth - margin, y);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8);
  doc.setTextColor(...NAVY);
  doc.text(
    `Responsável técnico: ${accNome}${accCrc ? ` · ${accCrc}` : ''}${accCpf ? ` · CPF ${accCpf}` : ''}`,
    margin,
    y + 5,
  );

  stampPdfFooterOnAllPages(doc, provider, {
    margin,
    pageLabel: 'Página',
    fallbackLeft: `${provider.nome} · Resp. Técnico: ${accNome}${accCrc ? ` · ${accCrc}` : ''}${accCpf ? ` · CPF ${accCpf}` : ''}`,
    borderColor: BORDER,
    textColor: MUTED,
  });

  const cleanClient = mirror.client.nome
    .normalize('NFD')
    .replace(/[^\w]+/g, '-')
    .replace(/^-|-$/g, '');
  const filename = `Resumo-Financeiro-${cleanClient || 'Cliente'}-${refToday}.pdf`;
  return { blob: doc.output('blob'), filename };
}
