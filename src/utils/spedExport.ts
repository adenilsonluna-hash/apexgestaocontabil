import {
  AppState,
  BalanceBookTerms,
  ChartAccount,
  Client,
  FiscalInvoice,
  JournalEntry,
} from '../types/apex';
import { ResolvedDocumentAccountant } from './accountants';
import {
  calculateAccountingDre,
  calculateBalanceSheet,
  calculateTrialBalance,
  getEffectiveChartAccounts,
  validateJournalEntryLines,
} from './accounting';
import { calculateDmplDlpaReport } from './advancedStatements';
import {
  calculateQuarterlyPresumedTaxes,
  FiscalQuarter,
  QUARTER_END_DAY,
  suggestQuarterlyPresumedInputs,
} from './fiscalCompliance';
import { TAX_REGIME_LABELS } from './regimeObligations';

export type SpedEcdForm = 'G' | 'R'; // G = Livro Diário Geral | R = Resumida
export type SpedEcfTaxMode = 'lucro_presumido' | 'lucro_real' | 'imune_isenta';
export type SpedCheckStatus = 'ok' | 'warning' | 'error';

export interface SpedValidationCheck {
  id: string;
  bloco: string;
  titulo: string;
  status: SpedCheckStatus;
  detalhe: string;
}

export interface SpedValidationReport {
  ano: number;
  checks: SpedValidationCheck[];
  okCount: number;
  warningCount: number;
  errorCount: number;
  scorePct: number;
  readyForExport: boolean;
  entryCountYear: number;
  totalDebitsYear: number;
  totalCreditsYear: number;
}

export interface SpedGeneratedFile {
  kind: 'ECD' | 'ECF';
  filename: string;
  content: string;
  lineCount: number;
  blockCounts: Record<string, number>;
}

const digitsOnly = (v?: string): string => String(v || '').replace(/\D/g, '');

const spedDate = (iso: string): string => {
  const clean = (iso || '').slice(0, 10);
  const [y, m, d] = clean.split('-');
  if (!y || !m || !d) return '01012026';
  return `${d.padStart(2, '0')}${m.padStart(2, '0')}${y.padStart(4, '0')}`;
};

const spedNum = (v: number): string => Math.abs(Number(v) || 0).toFixed(2).replace('.', ',');

const sanitizePipe = (v?: string): string =>
  String(v || '')
    .replace(/\|/g, ' ')
    .replace(/[\r\n]+/g, ' ')
    .trim();

const lineOf = (...fields: Array<string | number>): string =>
  `|${fields.map((f) => sanitizePipe(String(f ?? ''))).join('|')}|`;

const countByRegister = (lines: string[]): Map<string, number> => {
  const counts = new Map<string, number>();
  for (const ln of lines) {
    const reg = ln.split('|')[1] || '';
    if (!reg) continue;
    counts.set(reg, (counts.get(reg) || 0) + 1);
  }
  return counts;
};

const appendBlock9 = (bodyLines: string[]): { lines: string[]; blockCounts: Record<string, number> } => {
  const all = [...bodyLines];
  all.push(lineOf('9001', '0'));

  const regCounts = countByRegister(all);
  // Register 9900 entries: one per existing reg + 9900 itself + 9990 + 9999
  const existingRegs = Array.from(regCounts.keys()).sort();
  const total9900Lines = existingRegs.length + 3; // +9900, +9990, +9999

  const block9Lines: string[] = [lineOf('9001', '0')];
  for (const reg of existingRegs) {
    block9Lines.push(lineOf('9900', reg, regCounts.get(reg) || 0));
  }
  block9Lines.push(lineOf('9900', '9900', total9900Lines));
  block9Lines.push(lineOf('9900', '9990', 1));
  block9Lines.push(lineOf('9900', '9999', 1));

  // 9990 counts all lines in Block 9 (including 9001, all 9900, 9990, and 9999)
  const block9Total = block9Lines.length + 2;
  block9Lines.push(lineOf('9990', block9Total));

  const grandTotal = bodyLines.length + block9Lines.length + 1;
  block9Lines.push(lineOf('9999', grandTotal));

  const finalLines = [...bodyLines, ...block9Lines];

  // Summarize by first character (block)
  const blockCounts: Record<string, number> = {};
  for (const ln of finalLines) {
    const reg = ln.split('|')[1] || '';
    const blk = reg.charAt(0) || '?';
    blockCounts[blk] = (blockCounts[blk] || 0) + 1;
  }

  return { lines: finalLines, blockCounts };
};

// =============================================================================
// 1. PRÉ-VALIDADOR SPED ECD & ECF (CHECKLIST PVA RFB)
// =============================================================================

export const validateSpedCompliance = (options: {
  state: AppState;
  client: Client;
  accountant: ResolvedDocumentAccountant;
  ano: number;
  terms?: BalanceBookTerms;
}): SpedValidationReport => {
  const { state, client, accountant, ano, terms } = options;
  const startDate = `${ano}-01-01`;
  const endDate = `${ano}-12-31`;

  const chart = getEffectiveChartAccounts(state.chartAccounts, client.id);
  const yearEntries = (state.journalEntries || []).filter(
    (e) => e.cli === client.id && e.data >= startDate && e.data <= endDate,
  );

  const checks: SpedValidationCheck[] = [];

  // 1. CNPJ & Razão Social (Reg. 0000)
  const cnpjDigits = digitsOnly(client.doc);
  checks.push({
    id: 'cnpj',
    bloco: 'Bloco 0 (0000)',
    titulo: 'CNPJ e Razão Social da Escrituração',
    status: cnpjDigits.length === 14 && client.nome.trim().length >= 3 ? 'ok' : 'error',
    detalhe:
      cnpjDigits.length === 14
        ? `${client.nome} · CNPJ ${client.doc} validado (14 dígitos).`
        : `CNPJ inválido ou incompleto ("${client.doc || 'vazio'}") — obrigatório 14 dígitos para o PVA SPED.`,
  });

  // 2. Responsável Técnico / Signatário Contador (Reg. J930 / 0930)
  const crcOk = Boolean(accountant.crc && !accountant.crc.toLowerCase().includes('não informado'));
  const cpfContDigits = digitsOnly(accountant.cpf);
  checks.push({
    id: 'signatario',
    bloco: 'Bloco J / 0 (J930 / 0930)',
    titulo: 'Contador Signatário (Nome, CRC e CPF)',
    status: crcOk && cpfContDigits.length === 11 ? 'ok' : crcOk ? 'warning' : 'error',
    detalhe:
      crcOk && cpfContDigits.length === 11
        ? `${accountant.nome} · ${accountant.crc} · CPF válido.`
        : !crcOk
          ? 'CRC do contador responsável não configurado na Equipe / Configurações.'
          : `${accountant.nome} (${accountant.crc}) — recomenda-se informar CPF de 11 dígitos para o registro J930.`,
  });

  // 3. Plano de Contas Estruturado (Reg. I050 / J050)
  const analyticCount = chart.filter((a) => a.analitica).length;
  const syntheticCount = chart.filter((a) => !a.analitica).length;
  checks.push({
    id: 'plano_contas',
    bloco: 'Bloco I / J (I050 / J050)',
    titulo: 'Plano de Contas Sintético e Analítico',
    status: analyticCount >= 5 && syntheticCount >= 3 ? 'ok' : 'error',
    detalhe: `${chart.length} contas mapeadas (${syntheticCount} sintéticas e ${analyticCount} analíticas).`,
  });

  // 4. Partidas Dobradas Equilibradas no Exercício (Reg. I200 / I250)
  let unbalancedCount = 0;
  let totalDebitsYear = 0;
  let totalCreditsYear = 0;
  for (const e of yearEntries) {
    const val = validateJournalEntryLines(e.lines);
    if (!val.valid) unbalancedCount += 1;
    totalDebitsYear = Math.round((totalDebitsYear + val.totalDebitos) * 100) / 100;
    totalCreditsYear = Math.round((totalCreditsYear + val.totalCreditos) * 100) / 100;
  }
  checks.push({
    id: 'partidas',
    bloco: 'Bloco I (I200 / I250)',
    titulo: 'Integridade das Partidas Dobradas no Ano',
    status:
      unbalancedCount > 0
        ? 'error'
        : yearEntries.length === 0
          ? 'warning'
          : 'ok',
    detalhe:
      unbalancedCount > 0
        ? `${unbalancedCount} lançamento(s) desequilibrado(s) em ${ano} — corrija antes de gerar o SPED.`
        : yearEntries.length === 0
          ? `Nenhum lançamento contábil registrado no ano-calendário ${ano}.`
          : `${yearEntries.length} lançamento(s) equilibrado(s) · Σ Débitos = Σ Créditos = R$ ${totalDebitsYear.toLocaleString('pt-BR', { minimumFractionDigits: 2 })}.`,
  });

  // 5. Equação Patrimonial do Balanço (Reg. J100 / P100)
  const bs = calculateBalanceSheet(chart, state.journalEntries || [], client.id, endDate);
  const bsDiff = Math.round(Math.abs(bs.totalAtivo - bs.totalPassivoEPl) * 100) / 100;
  checks.push({
    id: 'balanco',
    bloco: 'Bloco J / P (J100 / P100)',
    titulo: 'Equação Patrimonial (Ativo = Passivo + PL)',
    status: bs.balanced ? 'ok' : 'error',
    detalhe: bs.balanced
      ? `Balanço em 31/12/${ano} fechado: Ativo R$ ${bs.totalAtivo.toLocaleString('pt-BR', { minimumFractionDigits: 2 })} = Passivo + PL.`
      : `Diferença patrimonial de R$ ${bsDiff.toLocaleString('pt-BR', { minimumFractionDigits: 2 })} detectada em 31/12/${ano}.`,
  });

  // 6. Encerramento do Exercício (ARE) e Trava Contábil
  const hasAre = yearEntries.some((e) => e.origem === 'encerramento');
  const lockDate = state.accountingLockDateByClient?.[client.id] || '';
  checks.push({
    id: 'are_trava',
    bloco: 'Bloco I / J (I200 Tipo E)',
    titulo: 'Encerramento do Exercício (ARE) e Trava',
    status: hasAre ? 'ok' : 'warning',
    detalhe: hasAre
      ? `Lançamento de encerramento (ARE) localizado em ${ano}${lockDate ? ` · Trava ativa até ${lockDate}` : ''}.`
      : `Ainda não há lançamento de encerramento (ARE) em ${ano}. Execute o ARE na aba "Encerramento (ARE) & Trava" antes da entrega definitiva.`,
  });

  // 7. Termos de Abertura / Encerramento e Notas Explicativas (Reg. I030 / J800 / J900)
  const hasNotes = Boolean(state.explanatoryNotesByClient?.[client.id]);
  const hasTerms = Boolean(terms?.livroNumero);
  checks.push({
    id: 'termos_notas',
    bloco: 'Bloco I / J (I030 / J800 / J900)',
    titulo: 'Termos do Livro e Notas Explicativas',
    status: hasTerms && hasNotes ? 'ok' : 'warning',
    detalhe:
      hasTerms && hasNotes
        ? `Livro nº ${terms?.livroNumero} e Notas Explicativas configurados para anexação no Bloco J.`
        : 'Termos padrão serão aplicados automaticamente; recomenda-se revisar Notas Explicativas na aba Demonstrações Contábeis.',
  });

  // 8. Enquadramento de Regime Tributário (Obrigatoriedade ECD / ECF)
  const regime = client.regime || 'simples_nacional';
  const isDispensed = regime === 'mei' || regime === 'simples_nacional';
  checks.push({
    id: 'regime_enquadramento',
    bloco: 'Obrigatoriedade Legal RFB',
    titulo: 'Enquadramento Tributário para ECD / ECF',
    status: isDispensed ? 'warning' : 'ok',
    detalhe: isDispensed
      ? `Empresa enquadrada no ${TAX_REGIME_LABELS[regime]} — dispensada da ECF e da ECD (salvo entrega facultativa ou aporte de investidor-anjo / LC 123).`
      : `Empresa enquadrada no ${TAX_REGIME_LABELS[regime]} — sujeita à entrega anual da ECF e ECD (conforme IN RFB vigente).`,
  });

  const okCount = checks.filter((c) => c.status === 'ok').length;
  const warningCount = checks.filter((c) => c.status === 'warning').length;
  const errorCount = checks.filter((c) => c.status === 'error').length;
  const scorePct = Math.round(((okCount + warningCount * 0.5) / checks.length) * 100);

  return {
    ano,
    checks,
    okCount,
    warningCount,
    errorCount,
    scorePct,
    readyForExport: errorCount === 0,
    entryCountYear: yearEntries.length,
    totalDebitsYear,
    totalCreditsYear,
  };
};

// =============================================================================
// 2. GERADOR ESTRUTURADO SPED ECD (.TXT — LEIAUTE 9.00 RFB)
// =============================================================================

export const generateSpedEcdTxt = (options: {
  state: AppState;
  client: Client;
  accountant: ResolvedDocumentAccountant;
  ano: number;
  forma?: SpedEcdForm;
  terms?: BalanceBookTerms;
}): SpedGeneratedFile => {
  const { state, client, accountant, ano, forma = 'G', terms } = options;
  const startDate = `${ano}-01-01`;
  const endDate = `${ano}-12-31`;
  const dtIni = spedDate(startDate);
  const dtFin = spedDate(endDate);
  const cnpj = digitsOnly(client.doc).padEnd(14, '0').slice(0, 14);
  const uf = (client.enderecoDetalhado?.uf || 'AC').toUpperCase().slice(0, 2);
  const numLivro = Number(terms?.livroNumero || 1);

  const chart = getEffectiveChartAccounts(state.chartAccounts, client.id);
  const allClientEntries = (state.journalEntries || []).filter((e) => e.cli === client.id);
  const yearEntries = allClientEntries
    .filter((e) => e.data >= startDate && e.data <= endDate)
    .sort((a, b) => a.data.localeCompare(b.data) || (a.numero || '').localeCompare(b.numero || ''));

  const tb = calculateTrialBalance(chart, allClientEntries, client.id, {
    startDate,
    endDate,
    includeZeroRows: false,
  });
  const bs = calculateBalanceSheet(chart, allClientEntries, client.id, endDate);
  const dre = calculateAccountingDre(
    chart,
    allClientEntries.filter((e) => e.origem !== 'encerramento'),
    client.id,
    { startDate, endDate },
  );
  const dmpl = calculateDmplDlpaReport(chart, allClientEntries, client.id, { startDate, endDate });

  // BLOCO 0 — Abertura e Identificação
  const block0: string[] = [
    lineOf('0000', 'LECD', dtIni, dtFin, client.nome, cnpj, uf, '', '', '', '0', '0', '1', '', '0', '0', '', '', 'N', 'N', ''),
    lineOf('0001', '0'),
    lineOf('0007', '00', ''),
  ];
  block0.push(lineOf('0990', block0.length + 1));

  // BLOCO I — Lançamentos Contábeis
  const blockI: string[] = [
    lineOf('I001', '0'),
    lineOf('I010', forma, '9.00'),
    lineOf(
      'I030',
      'TERMO DE ABERTURA',
      numLivro,
      'LIVRO DIARIO GERAL',
      0,
      client.nome,
      terms?.nire || '',
      cnpj,
      '',
      '',
      client.enderecoDetalhado?.cidade || 'Rio Branco',
      dtFin,
    ),
  ];

  // I050 — Plano de Contas
  const groupToCodNat = (g: ChartAccount['grupo']): string => {
    if (g === 'ativo') return '01';
    if (g === 'passivo') return '02';
    if (g === 'pl') return '03';
    return '04'; // Contas de Resultado
  };

  for (const acc of chart) {
    const level = acc.codigo.split('.').length;
    blockI.push(
      lineOf(
        'I050',
        dtIni,
        groupToCodNat(acc.grupo),
        acc.analitica ? 'A' : 'S',
        level,
        acc.codigo,
        acc.paiCodigo || '',
        acc.nome,
      ),
    );
  }

  // I150 + I155 — Saldos Periódicos do Exercício
  blockI.push(lineOf('I150', dtIni, dtFin));
  for (const row of tb.rows) {
    if (!row.analitica) continue;
    const indIni = row.saldoAnterior >= 0 ? (row.natureza === 'devedora' ? 'D' : 'C') : row.natureza === 'devedora' ? 'C' : 'D';
    const indFin = row.saldoDevedor >= row.saldoCredor ? 'D' : 'C';
    const salFin = Math.max(row.saldoDevedor, row.saldoCredor);
    blockI.push(
      lineOf(
        'I155',
        row.codigo,
        '',
        spedNum(row.saldoAnterior),
        indIni,
        spedNum(row.debitos),
        spedNum(row.creditos),
        spedNum(salFin),
        indFin,
      ),
    );
  }

  // I200 + I250 — Lançamentos Contábeis do Ano
  for (const entry of yearEntries) {
    const val = validateJournalEntryLines(entry.lines);
    const indLcto = entry.origem === 'encerramento' ? 'E' : 'N';
    blockI.push(
      lineOf('I200', entry.numero || entry.id.slice(0, 8), spedDate(entry.data), spedNum(val.totalDebitos), indLcto, ''),
    );
    for (const ln of entry.lines) {
      blockI.push(
        lineOf(
          'I250',
          ln.accountCode,
          '',
          spedNum(ln.valor),
          ln.tipo,
          entry.documentoRef || '',
          '',
          entry.historico,
          '',
        ),
      );
    }
  }
  blockI.push(lineOf('I990', blockI.length + 1));

  // BLOCO J — Demonstrações Contábeis (Balanço J100, DRE J150, DMPL J210, Termo J900, Signatários J930)
  const blockJ: string[] = [
    lineOf('J001', '0'),
    lineOf('J005', dtIni, dtFin, '1', `Demonstracoes Contabeis Exercicio ${ano}`),
  ];

  // J100 — Balanço Patrimonial
  const pushJ100 = (codigo: string, nivel: number, indGrp: '1' | '2', desc: string, val: number, dc: 'D' | 'C') => {
    blockJ.push(lineOf('J100', codigo, 'A', nivel, indGrp, '', desc, spedNum(0), dc, spedNum(val), dc, ''));
  };
  for (const r of [...bs.ativoCirculante, ...bs.ativoNaoCirculante]) {
    pushJ100(r.codigo, r.codigo.split('.').length, '1', r.nome, r.valor, r.valor >= 0 ? 'D' : 'C');
  }
  for (const r of [...bs.passivoCirculante, ...bs.passivoNaoCirculante, ...bs.patrimonioLiquido]) {
    pushJ100(r.codigo, r.codigo.split('.').length, '2', r.nome, r.valor, r.valor >= 0 ? 'C' : 'D');
  }

  // J150 — DRE
  const dreSummaryRows: Array<[string, string, number, 'D' | 'C']> = [
    ['3.1', 'Receita Bruta de Vendas e Servicos', dre.receitaBruta, 'C'],
    ['3.2', 'Deducoes da Receita Bruta', dre.deducoes, 'D'],
    ['3.0', 'Receita Operacional Liquida', dre.receitaLiquida, dre.receitaLiquida >= 0 ? 'C' : 'D'],
    ['4.1', 'Custos das Operacoes (CMV/CSP)', dre.custos, 'D'],
    ['4.0', 'Lucro Bruto', dre.lucroBruto, dre.lucroBruto >= 0 ? 'C' : 'D'],
    ['5.0', 'Despesas Operacionais', dre.despesasOperacionais, 'D'],
    ['5.4', 'Provisao IRPJ e CSLL', dre.provisaoIrCsll, 'D'],
    ['6.0', 'Resultado Liquido do Exercicio', dre.lucroLiquido, dre.lucroLiquido >= 0 ? 'C' : 'D'],
  ];
  for (const [cod, desc, val, dc] of dreSummaryRows) {
    blockJ.push(lineOf('J150', cod, 'T', 1, '', desc, spedNum(val), dc, 'R', ''));
  }

  // J210 — DMPL / DLPA
  blockJ.push(
    lineOf('J210', '1', '2.3', 'Patrimonio Liquido Total (DMPL)', spedNum(dmpl.plInicial), dmpl.plInicial >= 0 ? 'C' : 'D', spedNum(dmpl.plFinal), dmpl.plFinal >= 0 ? 'C' : 'D'),
  );

  // J900 — Termo de Encerramento & J930 — Signatários
  blockJ.push(lineOf('J900', 'TERMO DE ENCERRAMENTO', numLivro, 'LIVRO DIARIO GERAL', client.nome, 0, dtIni, dtFin));
  blockJ.push(
    lineOf(
      'J930',
      accountant.nome,
      digitsOnly(accountant.cpf).padEnd(11, '0').slice(0, 11),
      'Contador',
      '900',
      accountant.crc,
      accountant.email,
      digitsOnly(accountant.telefone),
      uf,
      '',
      '',
      'N',
    ),
  );
  blockJ.push(lineOf('J990', blockJ.length + 1));

  const body = [...block0, ...blockI, ...blockJ];
  const { lines, blockCounts } = appendBlock9(body);

  const safeName = client.nome
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 32);
  return {
    kind: 'ECD',
    filename: `SPED-ECD-${safeName}-${ano}.txt`,
    content: lines.join('\r\n') + '\r\n',
    lineCount: lines.length,
    blockCounts,
  };
};

// =============================================================================
// 3. GERADOR ESTRUTURADO SPED ECF (.TXT — LEIAUTE 0010 RFB / BLOCO P PRESUMIDO)
// =============================================================================

export const generateSpedEcfTxt = (options: {
  state: AppState;
  client: Client;
  accountant: ResolvedDocumentAccountant;
  ano: number;
  taxMode?: SpedEcfTaxMode;
}): SpedGeneratedFile => {
  const { state, client, accountant, ano, taxMode = 'lucro_presumido' } = options;
  const startDate = `${ano}-01-01`;
  const endDate = `${ano}-12-31`;
  const dtIni = spedDate(startDate);
  const dtFin = spedDate(endDate);
  const cnpj = digitsOnly(client.doc).padEnd(14, '0').slice(0, 14);
  const uf = (client.enderecoDetalhado?.uf || 'AC').toUpperCase().slice(0, 2);

  const chart = getEffectiveChartAccounts(state.chartAccounts, client.id);
  const allClientEntries = (state.journalEntries || []).filter((e) => e.cli === client.id);
  const tb = calculateTrialBalance(chart, allClientEntries, client.id, {
    startDate,
    endDate,
    includeZeroRows: false,
  });
  const bs = calculateBalanceSheet(chart, allClientEntries, client.id, endDate);
  const dre = calculateAccountingDre(
    chart,
    allClientEntries.filter((e) => e.origem !== 'encerramento'),
    client.id,
    { startDate, endDate },
  );

  // Forma de tributação no 0010: 5 = Lucro Presumido | 1 = Lucro Real | 8 = Imune/Isenta
  const formaTrib = taxMode === 'lucro_real' ? '1' : taxMode === 'imune_isenta' ? '8' : '5';

  // BLOCO 0 — Abertura e Parâmetros
  const block0: string[] = [
    lineOf('0000', 'LECF', '0010', cnpj, client.nome, '0', '0', '', '0', '', dtIni, dtFin, 'N', '', '0', ''),
    lineOf('0001', '0'),
    lineOf('0010', '', 'N', 'N', '1', formaTrib, 'T', '01', 'PPPP', 'C', '', '', '', '', '', ''),
    lineOf('0020', '1', '', 'N', 'N', 'N', 'N', 'N', 'N', 'N', 'N', 'N', 'N', 'N', 'N', 'N', 'N', 'N', 'N', 'N', 'N', 'N', 'N', 'N', 'N', 'N', 'N', 'N', 'N', 'N', 'N', 'N', 'N'),
    lineOf('0030', '2062', digitsOnly(client.cnae) || '6201501', client.end || '', '', '', '', uf, '', '', digitsOnly(client.tel), client.email || ''),
    lineOf(
      '0930',
      accountant.nome,
      digitsOnly(accountant.cpf).padEnd(11, '0').slice(0, 11),
      '900',
      accountant.crc,
      accountant.email,
      digitsOnly(accountant.telefone),
    ),
  ];
  block0.push(lineOf('0990', block0.length + 1));

  // BLOCO J — Plano de Contas
  const blockJ: string[] = [lineOf('J001', '0')];
  for (const acc of chart) {
    const codNat = acc.grupo === 'ativo' ? '01' : acc.grupo === 'passivo' ? '02' : acc.grupo === 'pl' ? '03' : '04';
    blockJ.push(
      lineOf(
        'J050',
        dtIni,
        codNat,
        acc.analitica ? 'A' : 'S',
        acc.codigo.split('.').length,
        acc.codigo,
        acc.paiCodigo || '',
        acc.nome,
      ),
    );
  }
  blockJ.push(lineOf('J990', blockJ.length + 1));

  // BLOCO K — Saldos das Contas Contábeis (K155 Patrimoniais & K355 Resultado)
  const blockK: string[] = [lineOf('K001', '0'), lineOf('K030', dtIni, dtFin, 'A00')];
  for (const row of tb.rows) {
    if (!row.analitica) continue;
    const isResult = row.grupo === 'receita' || row.grupo === 'custo' || row.grupo === 'despesa';
    const salFin = Math.max(row.saldoDevedor, row.saldoCredor);
    const indFin = row.saldoDevedor >= row.saldoCredor ? 'D' : 'C';
    if (isResult) {
      blockK.push(lineOf('K355', row.codigo, '', spedNum(salFin), indFin));
    } else {
      const indIni = row.saldoAnterior >= 0 ? (row.natureza === 'devedora' ? 'D' : 'C') : row.natureza === 'devedora' ? 'C' : 'D';
      blockK.push(
        lineOf('K155', row.codigo, '', spedNum(row.saldoAnterior), indIni, spedNum(row.debitos), spedNum(row.creditos), spedNum(salFin), indFin),
      );
    }
  }
  blockK.push(lineOf('K990', blockK.length + 1));

  // BLOCO P — Lucro Presumido (Apuração Trimestral T01–T04)
  const blockP: string[] = [lineOf('P001', taxMode === 'lucro_presumido' ? '0' : '1')];
  if (taxMode === 'lucro_presumido') {
    const invoices: FiscalInvoice[] = state.fiscalInvoices || [];
    for (const q of [1, 2, 3, 4] as FiscalQuarter[]) {
      const qStartMonth = String((q - 1) * 3 + 1).padStart(2, '0');
      const qIni = spedDate(`${ano}-${qStartMonth}-01`);
      const qFin = spedDate(`${ano}-${QUARTER_END_DAY[q]}`);
      const qInputs = suggestQuarterlyPresumedInputs({
        clientId: client.id,
        ano,
        trimestre: q,
        fiscalInvoices: invoices,
      });
      const qRes = calculateQuarterlyPresumedTaxes(qInputs);

      blockP.push(lineOf('P030', qIni, qFin, `T0${q}`));
      if (q === 4) {
        blockP.push(lineOf('P100', '1', 'ATIVO TOTAL', 'S', '1', '', '1', spedNum(0), 'D', spedNum(bs.totalAtivo), 'D'));
        blockP.push(lineOf('P100', '2', 'PASSIVO E PATRIMONIO LIQUIDO', 'S', '1', '', '2', spedNum(0), 'C', spedNum(bs.totalPassivoEPl), 'C'));
        blockP.push(lineOf('P150', '3.01', 'RECEITA LIQUIDA', 'S', '1', '', 'R', spedNum(dre.receitaLiquida)));
        blockP.push(lineOf('P150', '6.01', 'RESULTADO LIQUIDO', 'S', '1', '', 'R', spedNum(dre.lucroLiquido)));
      }
      blockP.push(lineOf('P200', '1', 'BASE DE CALCULO DO IRPJ PRESUMIDO', spedNum(qRes.basePresumidaIrpj)));
      blockP.push(lineOf('P300', '1', 'IRPJ BASICO (15%)', spedNum(qRes.irpjBasico15)));
      blockP.push(lineOf('P300', '2', 'ADICIONAL DE IRPJ (10%)', spedNum(qRes.adicionalIrpj10)));
      blockP.push(lineOf('P300', '15', 'IRPJ A PAGAR (DARF 2089)', spedNum(qRes.irpjARecolher)));
      blockP.push(lineOf('P400', '1', 'BASE DE CALCULO DA CSLL PRESUMIDA', spedNum(qRes.basePresumidaCsll)));
      blockP.push(lineOf('P500', '1', 'CSLL APURADA (9%)', spedNum(qRes.csllApurada9)));
      blockP.push(lineOf('P500', '12', 'CSLL A PAGAR (DARF 2372)', spedNum(qRes.csllARecolher)));
    }
  }
  blockP.push(lineOf('P990', blockP.length + 1));

  const body = [...block0, ...blockJ, ...blockK, ...blockP];
  const { lines, blockCounts } = appendBlock9(body);

  const safeName = client.nome
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 32);
  return {
    kind: 'ECF',
    filename: `SPED-ECF-${safeName}-${ano}.txt`,
    content: lines.join('\r\n') + '\r\n',
    lineCount: lines.length,
    blockCounts,
  };
};
