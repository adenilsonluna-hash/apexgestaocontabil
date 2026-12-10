import { jsPDF } from 'jspdf';
import * as XLSX from 'xlsx';
import {
  AccountGroup,
  AppState,
  ChartAccount,
  Client,
  HrDocCategory,
  HrEmployee,
  HrLaborProcessRecord,
  HrPayrollBatch,
  HrTimeRecord,
  JournalEntry,
  JournalEntryLine,
  PessoalSubView,
  ProviderConfig,
} from '../types/apex';
import { onlyDigits, validateCnpj, validateCpf } from './brDocuments';
import {
  addDaysIso,
  diffDaysIso,
  DP_PAYROLL_BATCH_KIND_LABELS,
  evaluateEmployeeVacationAlert,
  validatePisNis,
} from './dpCalculations';
import { evaluateSalarioFamilia, resolveDpRulesForCompetencia } from './dpRulesEngine';
import { roundCurrency } from './finance';
import { brl, formatDate, monthLabel, todayIso, uid } from './format';
import { HR_CONTRACT_LABELS } from './hr';
import { stampPdfFooterOnAllPages } from './pdfFooter';
import { fitPdfText } from './pdfLayout';

// ============================================================================
// 1. IMPORTADOR DE PONTO ELETRÔNICO (AFD / AEJ — PORTARIA MTP 671/2021)
// ============================================================================
export interface AfdImportIssue {
  employeeName: string;
  data: string;
  tipo: 'batida_impar' | 'he_excessiva' | 'interjornada' | 'funcionario_nao_encontrado';
  mensagem: string;
}

export interface AfdImportResult {
  formatoDetectado: 'AFD (Portaria 671)' | 'AEJ / CSV Estruturado' | 'Texto Livre';
  linhasLidas: number;
  registrosAtualizados: HrTimeRecord[];
  inconsistencias: AfdImportIssue[];
  resumo: string;
}

export const parseAfdOrAejFile = (
  rawContent: string,
  employees: readonly HrEmployee[],
  clientId: string,
  competencia: string,
  actorName: string,
  today = todayIso(),
): AfdImportResult => {
  const lines = String(rawContent || '')
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);

  const companyEmps = employees.filter((e) => e.cli === clientId);
  const byCpf = new Map<string, HrEmployee>();
  const byPis = new Map<string, HrEmployee>();
  for (const e of companyEmps) {
    const cpf = onlyDigits(e.cpf);
    const pis = onlyDigits(e.pis || '');
    if (cpf) byCpf.set(cpf, e);
    if (pis) byPis.set(pis, e);
  }

  const inconsistencias: AfdImportIssue[] = [];
  const punchesByEmpDay = new Map<string, { emp: HrEmployee; date: string; minutes: number[] }>();
  const directSummaries = new Map<string, Partial<HrTimeRecord>>();
  let formatoDetectado: AfdImportResult['formatoDetectado'] = 'Texto Livre';

  const isCsv = lines.some((l) => l.includes(';') || (l.includes(',') && /cpf|horas|he50|faltas/i.test(l)));

  if (isCsv) {
    formatoDetectado = 'AEJ / CSV Estruturado';
    for (let i = 0; i < lines.length; i++) {
      const sep = lines[i].includes(';') ? ';' : ',';
      const cols = lines[i].split(sep).map((c) => c.trim().replace(/^"|"$/g, ''));
      if (i === 0 && /cpf|pis|func|nome/i.test(cols.join(' '))) continue;
      if (cols.length < 2) continue;

      const docDigits = onlyDigits(cols[0]);
      const emp = byCpf.get(docDigits) || byPis.get(docDigits);
      if (!emp) {
        inconsistencias.push({
          employeeName: cols[0],
          data: competencia,
          tipo: 'funcionario_nao_encontrado',
          mensagem: `CPF/PIS "${cols[0]}" não localizado na empresa selecionada.`,
        });
        continue;
      }
      const parseNum = (v?: string) => Number(String(v || '0').replace(',', '.')) || 0;
      const he50 = Math.max(0, parseNum(cols[1]));
      const he100 = Math.max(0, parseNum(cols[2]));
      const noturno = Math.max(0, parseNum(cols[3]));
      const faltas = Math.max(0, parseNum(cols[4]));
      const atrasos = Math.max(0, parseNum(cols[5]));

      if (he50 > 44) {
        inconsistencias.push({
          employeeName: emp.nome,
          data: competencia,
          tipo: 'he_excessiva',
          mensagem: `${he50}h extras 50% no mês — verificar limite legal de 2h/dia (Art. 59 CLT).`,
        });
      }

      directSummaries.set(emp.id, {
        horasExtras50: he50,
        horasExtras100: he100,
        adicionalNoturnoHoras: noturno,
        faltasDias: faltas,
        atrasosMinutos: atrasos,
      });
    }
  } else {
    // AFD Portaria 671/2021 (Tipo 3: NSR(9) + '3' + DDMMAAAA(8) + HHMM(4) + PIS(12)
    // ou Tipo 7: NSR(9) + '7' + AAAA-MM-DDTHH:MM:SS... + CPF(12))
    let afdMatches = 0;
    for (const line of lines) {
      const m3 = line.match(/^(\d{9})3(\d{2})(\d{2})(\d{4})(\d{2})(\d{2})(\d{11,12})/);
      const m7 = line.match(/^(\d{9})7(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2}).*?(\d{11})/);

      let dateIso = '';
      let mins = 0;
      let docDigits = '';
      if (m3) {
        afdMatches += 1;
        dateIso = `${m3[4]}-${m3[3]}-${m3[2]}`;
        mins = Number(m3[5]) * 60 + Number(m3[6]);
        docDigits = m3[7].slice(-11);
      } else if (m7) {
        afdMatches += 1;
        dateIso = `${m7[2]}-${m7[3]}-${m7[4]}`;
        mins = Number(m7[5]) * 60 + Number(m7[6]);
        docDigits = m7[7];
      } else {
        continue;
      }

      if (!dateIso.startsWith(competencia)) continue;
      const emp = byCpf.get(docDigits) || byPis.get(docDigits);
      if (!emp) {
        inconsistencias.push({
          employeeName: docDigits,
          data: dateIso,
          tipo: 'funcionario_nao_encontrado',
          mensagem: `Marcação AFD para documento ${docDigits} sem vínculo ativo nesta empresa.`,
        });
        continue;
      }

      const key = `${emp.id}|${dateIso}`;
      const bucket = punchesByEmpDay.get(key) || { emp, date: dateIso, minutes: [] };
      bucket.minutes.push(mins);
      punchesByEmpDay.set(key, bucket);
    }

    if (afdMatches > 0) {
      formatoDetectado = 'AFD (Portaria 671)';
    }

    // Group daily punches per employee
    const empDays = new Map<string, Array<{ date: string; minutes: number[]; emp: HrEmployee }>>();
    for (const entry of punchesByEmpDay.values()) {
      entry.minutes.sort((a, b) => a - b);
      const list = empDays.get(entry.emp.id) || [];
      list.push(entry);
      empDays.set(entry.emp.id, list);
    }

    for (const [empId, days] of empDays.entries()) {
      days.sort((a, b) => a.date.localeCompare(b.date));
      let he50Total = 0;
      let noturnoTotal = 0;
      let atrasosTotal = 0;
      let prevLastMin: number | null = null;
      let prevDate = '';

      for (const d of days) {
        if (d.minutes.length % 2 !== 0) {
          inconsistencias.push({
            employeeName: d.emp.nome,
            data: d.date,
            tipo: 'batida_impar',
            mensagem: `Marcação ímpar (${d.minutes.length} batida(s)) em ${formatDate(d.date)} — ajustar esquecimento de ponto.`,
          });
        }
        // Check interjornada (11h = 660 min) with previous consecutive day
        if (prevLastMin !== null && diffDaysIso(prevDate, d.date) === 1 && d.minutes.length > 0) {
          const restMins = 1440 - prevLastMin + d.minutes[0];
          if (restMins < 660) {
            inconsistencias.push({
              employeeName: d.emp.nome,
              data: d.date,
              tipo: 'interjornada',
              mensagem: `Intervalo interjornada de ${(restMins / 60).toFixed(1)}h (< 11h Art. 66 CLT) em ${formatDate(d.date)}.`,
            });
          }
        }

        let workedMins = 0;
        for (let i = 0; i + 1 < d.minutes.length; i += 2) {
          const start = d.minutes[i];
          const end = d.minutes[i + 1];
          if (end > start) {
            workedMins += end - start;
            // Night shift overlap: 22:00 (1320) to 24:00 (1440) or 00:00 to 05:00 (300)
            const nightStart = Math.max(start, 1320);
            if (end > nightStart) noturnoTotal += (end - nightStart) / 60;
            const earlyNightEnd = Math.min(end, 300);
            if (earlyNightEnd > start) noturnoTotal += (earlyNightEnd - start) / 60;
          }
        }

        const standardDailyMins =
          d.emp.escalaTrabalho === 'escala_12x36' || d.emp.escalaTrabalho === '12x36' ? 720 : 480;
        if (workedMins > standardDailyMins + 10) {
          const extraHrs = (workedMins - standardDailyMins) / 60;
          he50Total += extraHrs;
          if (extraHrs > 2) {
            inconsistencias.push({
              employeeName: d.emp.nome,
              data: d.date,
              tipo: 'he_excessiva',
              mensagem: `${extraHrs.toFixed(1)}h extras em ${formatDate(d.date)} (> 2h/dia Art. 59 CLT).`,
            });
          }
        } else if (workedMins > 0 && workedMins < standardDailyMins - 10) {
          atrasosTotal += standardDailyMins - workedMins;
        }

        prevLastMin = d.minutes[d.minutes.length - 1] ?? null;
        prevDate = d.date;
      }

      directSummaries.set(empId, {
        horasExtras50: Number(he50Total.toFixed(2)),
        adicionalNoturnoHoras: Number(noturnoTotal.toFixed(2)),
        atrasosMinutos: Math.round(atrasosTotal),
      });
    }
  }

  const registrosAtualizados: HrTimeRecord[] = [];
  for (const [empId, partial] of directSummaries.entries()) {
    const emp = companyEmps.find((e) => e.id === empId);
    if (!emp) continue;
    registrosAtualizados.push({
      id: `tr-${clientId}-${empId}-${competencia}`,
      cli: clientId,
      employeeId: empId,
      competencia,
      horasNormais: emp.cargaHorariaMensal || 220,
      horasExtras50: partial.horasExtras50 || 0,
      horasExtras100: partial.horasExtras100 || 0,
      adicionalNoturnoHoras: partial.adicionalNoturnoHoras || 0,
      sobreavisoHoras: 0,
      faltasDias: partial.faltasDias || 0,
      atrasosMinutos: partial.atrasosMinutos || 0,
      comissoesValor: 0,
      outrosAdicionaisValor: 0,
      adiantamentoValor: 0,
      outrosDescontosValor: 0,
      bancoHorasSaldoAnterior: 0,
      bancoHorasCredito: 0,
      bancoHorasDebito: 0,
      bancoHorasSaldoAtual: 0,
      origemImportacao: formatoDetectado === 'AFD (Portaria 671)' ? 'afd' : 'aej',
      inconsistenciasPonto: inconsistencias
        .filter((inc) => inc.employeeName === emp.nome)
        .map((inc) => inc.mensagem),
      atualizadoEm: today,
      atualizadoPor: actorName,
    });
  }

  return {
    formatoDetectado,
    linhasLidas: lines.length,
    registrosAtualizados,
    inconsistencias,
    resumo: `${registrosAtualizados.length} funcionário(s) apurado(s) via ${formatoDetectado} · ${inconsistencias.length} inconsistência(s) sinalizada(s).`,
  };
};

// ============================================================================
// 2. INTEGRAÇÃO CONTÁBIL IDEMPOTENTE (FOLHA FECHADA -> LIVRO DIÁRIO)
// ============================================================================
const resolveAccount = (
  accounts: readonly ChartAccount[],
  patterns: RegExp[],
  fallbackCode: string,
  fallbackName: string,
  fallbackGroup: AccountGroup,
): { id: string; codigo: string; nome: string } => {
  for (const rx of patterns) {
    const match = accounts.find((a) => rx.test(`${a.codigo} ${a.nome}`));
    if (match) return { id: match.id, codigo: match.codigo, nome: match.nome };
  }
  const byGroup = accounts.find((a) => a.grupo === fallbackGroup && a.analitica);
  if (byGroup) return { id: byGroup.id, codigo: byGroup.codigo, nome: byGroup.nome };
  return { id: fallbackCode, codigo: fallbackCode, nome: fallbackName };
};

const makeJournalLine = (
  acc: { id: string; codigo: string; nome: string },
  tipo: 'D' | 'C',
  valor: number,
  historicoLinha?: string,
): JournalEntryLine => ({
  id: uid(),
  accountId: acc.id,
  accountCode: acc.codigo,
  accountName: acc.nome,
  tipo,
  valor: roundCurrency(valor),
  historicoLinha,
});

export interface PayrollAccountingResult {
  entries: JournalEntry[];
  alreadyPosted: boolean;
  summary: string;
}

export const buildPayrollAccountingEntries = (
  batch: HrPayrollBatch,
  client: Client,
  chartAccounts: readonly ChartAccount[],
  existingEntries: readonly JournalEntry[],
  actorName: string,
  today = todayIso(),
): PayrollAccountingResult => {
  const originTag = `DP-FOLHA:${batch.id}`;
  const already = existingEntries.some(
    (j) =>
      j.cli === client.id &&
      (j.autoSourceKey?.startsWith(originTag) || j.documentoRef?.includes(originTag)),
  );
  if (already) {
    return {
      entries: [],
      alreadyPosted: true,
      summary: 'Folha já contabilizada anteriormente no Livro Diário desta empresa (proteção anti-duplicidade).',
    };
  }

  const accDespSal = resolveAccount(
    chartAccounts,
    [/sal[aá]ri|folha|ordenad/i, /pessoal/i],
    '4.1.1.01',
    'Despesas com Salários e Ordenados',
    'despesa',
  );
  const accDespEnc = resolveAccount(
    chartAccounts,
    [/encarg|inss|fgts|previd/i],
    '4.1.1.02',
    'Encargos Sociais (INSS / FGTS)',
    'despesa',
  );
  const accSalPagar = resolveAccount(
    chartAccounts,
    [/sal[aá]rios?\s+a\s+pagar|obriga[cç][õo]es\s+trabalh/i],
    '2.1.2.01',
    'Salários e Ordenados a Pagar',
    'passivo',
  );
  const accInssRec = resolveAccount(
    chartAccounts,
    [/inss\s+a\s+recolher|previd/i],
    '2.1.2.02',
    'INSS a Recolher (DCTFWeb)',
    'passivo',
  );
  const accFgtsRec = resolveAccount(
    chartAccounts,
    [/fgts\s+a\s+recolher|fgts/i],
    '2.1.2.03',
    'FGTS Digital a Recolher',
    'passivo',
  );
  const accIrrfRec = resolveAccount(
    chartAccounts,
    [/irrf\s+a\s+recolher|impostos?\s+a\s+recolher/i],
    '2.1.3.01',
    'IRRF sobre Folha a Recolher',
    'passivo',
  );
  const accProvFer = resolveAccount(
    chartAccounts,
    [/provis[aã]o\s+f[eé]rias|f[eé]rias\s+a\s+pagar/i],
    '2.1.2.04',
    'Provisão de Férias e 1/3 Constitucional',
    'passivo',
  );
  const accProv13 = resolveAccount(
    chartAccounts,
    [/provis[aã]o\s+13|13[ºo]\s+sal[aá]rio/i],
    '2.1.2.05',
    'Provisão de 13º Salário',
    'passivo',
  );

  const compLabel = monthLabel(batch.competencia);
  const lastDayOfComp = `${batch.competencia}-${String(
    new Date(Date.UTC(Number(batch.competencia.slice(0, 4)), Number(batch.competencia.slice(5, 7)), 0)).getUTCDate(),
  ).padStart(2, '0')}`;
  const entries: JournalEntry[] = [];

  // 1) Apropriação da Folha de Pagamento (Salários + Deduções)
  const brutoSemBenefPrev = roundCurrency(
    Math.max(0, batch.totalProventos - (batch.totalSalarioFamilia || 0) - (batch.totalSalarioMaternidade || 0)),
  );
  const outrosDescontos = roundCurrency(
    Math.max(0, batch.totalDescontos - batch.totalInssSegurados - batch.totalIrrf),
  );
  if (batch.totalProventos > 0) {
    const lines: JournalEntryLine[] = [];
    if (brutoSemBenefPrev > 0) {
      lines.push(makeJournalLine(accDespSal, 'D', brutoSemBenefPrev, 'Salários e proventos da competência'));
    }
    const dedPrev = roundCurrency((batch.totalSalarioFamilia || 0) + (batch.totalSalarioMaternidade || 0));
    if (dedPrev > 0) {
      // Salário-família e Salário-maternidade são deduzidos do INSS a recolher (débito no passivo de INSS)
      lines.push(makeJournalLine(accInssRec, 'D', dedPrev, 'Dedução previdenciária (Salário-Família / Maternidade)'));
    }
    if (batch.totalLiquido > 0) {
      lines.push(makeJournalLine(accSalPagar, 'C', batch.totalLiquido, 'Salários líquidos a pagar'));
    }
    if (batch.totalInssSegurados > 0) {
      lines.push(makeJournalLine(accInssRec, 'C', batch.totalInssSegurados, 'INSS retido dos segurados'));
    }
    if (batch.totalIrrf > 0) {
      lines.push(makeJournalLine(accIrrfRec, 'C', batch.totalIrrf, 'IRRF retido sobre folha'));
    }
    if (outrosDescontos > 0) {
      lines.push(makeJournalLine(accDespSal, 'C', outrosDescontos, 'Demais descontos e recuperações em folha'));
    }
    const sumDeb = roundCurrency(lines.filter((l) => l.tipo === 'D').reduce((a, l) => a + l.valor, 0));
    const sumCred = roundCurrency(lines.filter((l) => l.tipo === 'C').reduce((a, l) => a + l.valor, 0));
    const diff = roundCurrency(sumDeb - sumCred);
    if (Math.abs(diff) > 0 && Math.abs(diff) <= 0.1) {
      if (diff > 0) lines.push(makeJournalLine(accSalPagar, 'C', diff, 'Ajuste centavos'));
      else lines.push(makeJournalLine(accDespSal, 'D', Math.abs(diff), 'Ajuste centavos'));
    }

    entries.push({
      id: uid(),
      cli: client.id,
      data: lastDayOfComp,
      competencia: batch.competencia,
      historico: `Apropriação ${DP_PAYROLL_BATCH_KIND_LABELS[batch.tipo]} — ${compLabel} (${batch.linhas.length} colab.)`,
      documentoRef: originTag,
      origem: 'folha',
      autoSourceKey: `${originTag}:salarios`,
      processadoPor: actorName,
      criadoEm: today,
      lines,
    });
  }

  // 2) Apropriação de FGTS Mensal
  if (batch.totalFgts > 0) {
    entries.push({
      id: uid(),
      cli: client.id,
      data: lastDayOfComp,
      competencia: batch.competencia,
      historico: `Apropriação FGTS Digital (${compLabel}) — ${client.nome}`,
      documentoRef: originTag,
      origem: 'folha',
      autoSourceKey: `${originTag}:fgts`,
      processadoPor: actorName,
      criadoEm: today,
      lines: [
        makeJournalLine(accDespEnc, 'D', batch.totalFgts, 'Despesa FGTS mensal'),
        makeJournalLine(accFgtsRec, 'C', batch.totalFgts, 'FGTS Digital a recolher'),
      ],
    });
  }

  // 3) Encargos Patronais INSS + RAT + Terceiros
  const patronalTotal = roundCurrency(batch.totalInssPatronal + batch.totalRatTerceiros);
  if (patronalTotal > 0) {
    entries.push({
      id: uid(),
      cli: client.id,
      data: lastDayOfComp,
      competencia: batch.competencia,
      historico: `Apropriação INSS Patronal / RAT / Terceiros (${compLabel})`,
      documentoRef: originTag,
      origem: 'folha',
      autoSourceKey: `${originTag}:patronal`,
      processadoPor: actorName,
      criadoEm: today,
      lines: [
        makeJournalLine(accDespEnc, 'D', patronalTotal, 'Encargos previdenciários patronais'),
        makeJournalLine(accInssRec, 'C', patronalTotal, 'INSS patronal / RAT / Terceiros a recolher'),
      ],
    });
  }

  // 4) Provisões Mensais de Férias + 1/3 e 13º Salário (somente na folha mensal regular)
  if (batch.tipo === 'mensal' && brutoSemBenefPrev > 0) {
    const provFerias = roundCurrency((brutoSemBenefPrev * (4 / 3)) / 12);
    const prov13 = roundCurrency(brutoSemBenefPrev / 12);
    entries.push(
      {
        id: uid(),
        cli: client.id,
        data: lastDayOfComp,
        competencia: batch.competencia,
        historico: `Provisão Mensal de Férias + 1/3 Constitucional (1/12) — ${compLabel}`,
        documentoRef: originTag,
        origem: 'folha',
        autoSourceKey: `${originTag}:prov_ferias`,
        processadoPor: actorName,
        criadoEm: today,
        lines: [
          makeJournalLine(accDespSal, 'D', provFerias, 'Provisão mensal de férias + 1/3'),
          makeJournalLine(accProvFer, 'C', provFerias, 'Férias a pagar (provisão)'),
        ],
      },
      {
        id: uid(),
        cli: client.id,
        data: lastDayOfComp,
        competencia: batch.competencia,
        historico: `Provisão Mensal de 13º Salário (1/12) — ${compLabel}`,
        documentoRef: originTag,
        origem: 'folha',
        autoSourceKey: `${originTag}:prov_13`,
        processadoPor: actorName,
        criadoEm: today,
        lines: [
          makeJournalLine(accDespSal, 'D', prov13, 'Provisão mensal de 13º salário'),
          makeJournalLine(accProv13, 'C', prov13, '13º salário a pagar (provisão)'),
        ],
      },
    );
  }

  return {
    entries,
    alreadyPosted: false,
    summary: `${entries.length} lançamento(s) contábil(is) gerado(s) no Livro Diário de ${client.nome} para ${compLabel}.`,
  };
};

// ============================================================================
// 3. PAGAMENTOS / RELAÇÃO BANCÁRIA & CONCILIAÇÃO
// ============================================================================
export interface BankPaymentExportResult {
  csvContent: string;
  filename: string;
  totalLiquido: number;
  comDadosBancarios: number;
  semDadosBancarios: number;
}

export const buildPayrollBankPaymentExport = (
  batch: HrPayrollBatch,
  client: Client,
  employees: readonly HrEmployee[],
): BankPaymentExportResult => {
  const empMap = new Map(employees.map((e) => [e.id, e]));
  let comDadosBancarios = 0;
  let semDadosBancarios = 0;

  const header = [
    'Empresa',
    'CNPJ',
    'Competencia',
    'Matricula',
    'Colaborador',
    'CPF',
    'Banco',
    'Agencia',
    'Conta',
    'TipoConta',
    'ChavePIX',
    'ValorLiquido',
    'StatusPagamento',
  ];

  const rows = batch.linhas.map((l) => {
    const emp = empMap.get(l.employeeId);
    const db = emp?.dadosBancarios;
    const hasBank = Boolean(db?.pixChave || (db?.banco && db?.conta));
    if (hasBank) comDadosBancarios += 1;
    else semDadosBancarios += 1;

    return [
      client.nome,
      client.doc || '',
      batch.competencia,
      l.matricula || '',
      l.nome,
      l.cpf,
      db?.banco || '',
      db?.agencia || '',
      db?.conta || '',
      db?.tipoConta || '',
      db?.pixChave || '',
      l.valorLiquido.toFixed(2).replace('.', ','),
      batch.pagamentoStatus || 'calculada',
    ]
      .map((cell) => `"${String(cell).replace(/"/g, '""')}"`)
      .join(';');
  });

  const slug = client.nome.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
  return {
    csvContent: `\uFEFF${header.join(';')}\n${rows.join('\n')}`,
    filename: `relacao-bancaria-folha-${slug}-${batch.competencia}.csv`,
    totalLiquido: batch.totalLiquido,
    comDadosBancarios,
    semDadosBancarios,
  };
};

// ============================================================================
// 4. OBRIGAÇÕES ESPECIAIS (COTAS APRENDIZ, PCD E RECLAMATÓRIAS S-2500/S-2501)
// ============================================================================
export interface CompanySpecialObligationsSummary {
  totalAtivos: number;
  baseCalculoAprendiz: number;
  cotaAprendizMin: number;
  cotaAprendizMax: number;
  aprendizesAtuais: number;
  aprendizEmConformidade: boolean;
  cotaPcdPercent: number;
  cotaPcdMin: number;
  pcdAtuais: number;
  pcdEmConformidade: boolean;
  processosAbertos: number;
  processosPendentesEsocial: number;
}

export const evaluateCompanySpecialObligations = (
  client: Client,
  employees: readonly HrEmployee[],
  processes: readonly HrLaborProcessRecord[],
): CompanySpecialObligationsSummary => {
  const active = employees.filter(
    (e) =>
      e.cli === client.id &&
      (e.status === 'ativo' || e.status === 'ferias' || e.status === 'afastado'),
  );
  const totalAtivos = active.length;
  const aprendizesAtuais = active.filter((e) => e.tipoContrato === 'aprendiz').length;
  const pcdAtuais = active.filter((e) => e.pcd).length;

  // Art. 429 CLT: ME/EPP (Simples) são facultadas, demais empresas >= 7 empregados em funções demandantes: 5% a 15%
  const isMeEppExempt = client.regime === 'simples_nacional' || client.regime === 'mei';
  const baseCalculoAprendiz = active.filter(
    (e) => e.tipoContrato !== 'aprendiz' && e.tipoContrato !== 'estagio' && e.tipoContrato !== 'pj',
  ).length;
  const cotaAprendizMin =
    !isMeEppExempt && baseCalculoAprendiz >= 7 ? Math.ceil(baseCalculoAprendiz * 0.05) : 0;
  const cotaAprendizMax =
    !isMeEppExempt && baseCalculoAprendiz >= 7 ? Math.floor(baseCalculoAprendiz * 0.15) : 0;

  // Lei 8.213/91 Art. 93: empresas com >= 100 empregados
  const cotaPcdPercent =
    totalAtivos >= 1001
      ? 5
      : totalAtivos >= 501
        ? 4
        : totalAtivos >= 201
          ? 3
          : totalAtivos >= 100
            ? 2
            : 0;
  const cotaPcdMin = cotaPcdPercent > 0 ? Math.ceil((totalAtivos * cotaPcdPercent) / 100) : 0;

  const compProcs = processes.filter((p) => p.cli === client.id);
  const processosAbertos = compProcs.filter(
    (p) => p.status !== 'liquidado' && p.status !== 'arquivado',
  ).length;
  const processosPendentesEsocial = compProcs.filter(
    (p) =>
      p.status !== 'liquidado' &&
      p.status !== 'arquivado' &&
      (!p.protocoloS2500 || (p.valorCondenacaoOuAcordo > 0 && !p.protocoloS2501)),
  ).length;

  return {
    totalAtivos,
    baseCalculoAprendiz,
    cotaAprendizMin,
    cotaAprendizMax,
    aprendizesAtuais,
    aprendizEmConformidade: aprendizesAtuais >= cotaAprendizMin,
    cotaPcdPercent,
    cotaPcdMin,
    pcdAtuais,
    pcdEmConformidade: pcdAtuais >= cotaPcdMin,
    processosAbertos,
    processosPendentesEsocial,
  };
};

// ============================================================================
// 5. CALENDÁRIO TRABALHISTA INTELIGENTE
// ============================================================================
export interface DpCalendarEvent {
  id: string;
  data: string;
  titulo: string;
  categoria: 'Folha' | 'eSocial' | 'Guias' | 'Férias' | 'Contratos' | 'SST' | 'CCT';
  empresaNome: string;
  clientId: string;
  urgencia: 'vencido' | 'hoje' | 'breve' | 'normal';
  detalhe: string;
}

export const buildDpSmartCalendar = (
  state: AppState,
  clientId: string | undefined,
  competencia: string,
  today = todayIso(),
): DpCalendarEvent[] => {
  const clients = clientId
    ? (state.c || []).filter((c) => c.id === clientId)
    : state.c || [];
  const clientMap = new Map((state.c || []).map((c) => [c.id, c.nome]));
  const events: DpCalendarEvent[] = [];

  const classify = (iso: string): DpCalendarEvent['urgencia'] => {
    const d = diffDaysIso(today, iso);
    if (d < 0) return 'vencido';
    if (d === 0) return 'hoje';
    if (d <= 7) return 'breve';
    return 'normal';
  };

  // Next month key legal dates for competencia
  const [yStr, mStr] = competencia.split('-');
  let ny = Number(yStr) || 2026;
  let nm = (Number(mStr) || 1) + 1;
  if (nm > 12) {
    nm = 1;
    ny += 1;
  }
  const nextYm = `${ny}-${String(nm).padStart(2, '0')}`;
  const labelComp = monthLabel(competencia);

  if (clients.length > 0) {
    const scopeName = clients.length === 1 ? clients[0].nome : `Carteira (${clients.length} empresas)`;
    const scopeCid = clients.length === 1 ? clients[0].id : '';
    events.push(
      {
        id: `cal-sal-${competencia}`,
        data: `${nextYm}-06`,
        titulo: `Pagamento Salário Mensal (5º Dia Útil) — ${labelComp}`,
        categoria: 'Folha',
        empresaNome: scopeName,
        clientId: scopeCid,
        urgencia: classify(`${nextYm}-06`),
        detalhe: 'Art. 459 §1º CLT — conferir aprovação e relação bancária.',
      },
      {
        id: `cal-esoc-${competencia}`,
        data: `${nextYm}-15`,
        titulo: `Fechamento Periódico eSocial (S-1200 / S-1210 / S-1299) — ${labelComp}`,
        categoria: 'eSocial',
        empresaNome: scopeName,
        clientId: scopeCid,
        urgencia: classify(`${nextYm}-15`),
        detalhe: 'Prazo oficial de transmissão de remunerações e eventos SST (S-2220/S-2240).',
      },
      {
        id: `cal-fgts-${competencia}`,
        data: `${nextYm}-20`,
        titulo: `Vencimento FGTS Digital (GFD) + DCTFWeb (INSS/IRRF) — ${labelComp}`,
        categoria: 'Guias',
        empresaNome: scopeName,
        clientId: scopeCid,
        urgencia: classify(`${nextYm}-20`),
        detalhe: 'Lei 14.438/2022 e IN RFB DCTFWeb — emitir guias oficiais e enviar ao cliente.',
      },
    );
  }

  // Experience contract expirations & vacation deadlines
  const emps = (state.hrEmployees || []).filter(
    (e) => (!clientId || e.cli === clientId) && e.status !== 'desligado',
  );
  for (const emp of emps) {
    const cname = clientMap.get(emp.cli) || 'Empresa';
    const expDate = emp.dataFimExperiencia2 || emp.dataFimExperiencia1;
    if (expDate) {
      const days = diffDaysIso(today, expDate);
      if (days >= -15 && days <= 30) {
        events.push({
          id: `cal-exp-${emp.id}`,
          data: expDate,
          titulo: `Término Contrato de Experiência — ${emp.nome}`,
          categoria: 'Contratos',
          empresaNome: cname,
          clientId: emp.cli,
          urgencia: classify(expDate),
          detalhe: emp.dataFimExperiencia2
            ? 'Fim da prorrogação (2º período).'
            : 'Fim do 1º período — decidir prorrogação ou encerramento.',
        });
      }
    }

    const vacAlert = evaluateEmployeeVacationAlert(emp, state.hrVacations || [], today);
    if (vacAlert && (vacAlert.situacao === 'vencida' || vacAlert.situacao === 'proxima')) {
      events.push({
        id: `cal-vac-${emp.id}`,
        data: vacAlert.limiteConcessivo,
        titulo: `Limite Concessivo de Férias — ${emp.nome}`,
        categoria: 'Férias',
        empresaNome: cname,
        clientId: emp.cli,
        urgencia: classify(vacAlert.limiteConcessivo),
        detalhe:
          vacAlert.situacao === 'vencida'
            ? 'ATENÇÃO: férias vencidas — risco de pagamento em dobro (Art. 137 CLT).'
            : `Vence em ${vacAlert.diasAteLimite} dia(s).`,
      });
    }
  }

  // SST expirations (ASO, PGR, PCMSO, LTCAT)
  for (const sst of state.hrSstRecords || []) {
    if (clientId && sst.cli !== clientId) continue;
    if (!sst.dataValidade) continue;
    const days = diffDaysIso(today, sst.dataValidade);
    if (days <= 45) {
      events.push({
        id: `cal-sst-${sst.id}`,
        data: sst.dataValidade,
        titulo: `Validade SST (${sst.tipo.toUpperCase()}) — ${sst.funcionarioNome || sst.titulo}`,
        categoria: 'SST',
        empresaNome: clientMap.get(sst.cli) || 'Empresa',
        clientId: sst.cli,
        urgencia: classify(sst.dataValidade),
        detalhe: `Documento ${sst.titulo} — providenciar renovação com clínica/médico do trabalho.`,
      });
    }
  }

  // CCT expirations
  for (const cct of state.hrUnionsCct || []) {
    if (clientId && cct.cli !== clientId) continue;
    if (!cct.vigenciaFim) continue;
    const days = diffDaysIso(today, cct.vigenciaFim);
    if (days <= 60) {
      events.push({
        id: `cal-cct-${cct.id}`,
        data: cct.vigenciaFim,
        titulo: `Vigência CCT — ${cct.sindicatoNome}`,
        categoria: 'CCT',
        empresaNome: clientMap.get(cct.cli) || 'Empresa',
        clientId: cct.cli,
        urgencia: classify(cct.vigenciaFim),
        detalhe: `Data-base ${cct.dataBaseMes} — acompanhar nova Convenção Coletiva.`,
      });
    }
  }

  return events.sort((a, b) => a.data.localeCompare(b.data));
};

// ============================================================================
// 6. AUDITOR TRABALHISTA INTELIGENTE (CONFERÊNCIA PREVENTIVA)
// ============================================================================
export interface DpAuditFinding {
  id: string;
  severidade: 'alta' | 'media' | 'baixa';
  categoria:
    | 'Salário-Família'
    | 'Folha e Encargos'
    | 'Cadastro e Contratos'
    | 'Férias'
    | 'SST / LGPD'
    | 'eSocial e Guias'
    | 'CCT e Cotas';
  clientId: string;
  empresaNome: string;
  titulo: string;
  diagnostico: string;
  baseLegal: string;
  sugestao: string;
  targetTab: PessoalSubView;
}

export const runDpComplianceAudit = (
  state: AppState,
  clientId?: string,
  competencia = todayIso().slice(0, 7),
  today = todayIso(),
): DpAuditFinding[] => {
  const findings: DpAuditFinding[] = [];
  const rules = resolveDpRulesForCompetencia(competencia);
  const clients = clientId
    ? (state.c || []).filter((c) => c.id === clientId)
    : state.c || [];

  for (const client of clients) {
    if (!client.doc || (!validateCnpj(client.doc) && !validateCpf(client.doc))) {
      findings.push({
        id: `aud-doc-${client.id}`,
        severidade: 'alta',
        categoria: 'Cadastro e Contratos',
        clientId: client.id,
        empresaNome: client.nome,
        titulo: 'CNPJ/CPF da empresa empregadora inválido ou ausente',
        diagnostico: `Cadastro de "${client.nome}" sem documento válido impede transmissão S-1000/S-1200.`,
        baseLegal: 'Manual eSocial S-1.3 (Evento S-1000)',
        sugestao: 'Atualize o CNPJ da empresa no módulo Clientes.',
        targetTab: 'funcionarios',
      });
    }

    const emps = (state.hrEmployees || []).filter(
      (e) => e.cli === client.id && e.status !== 'desligado',
    );
    const activeCct = (state.hrUnionsCct || []).find(
      (u) => u.cli === client.id && u.ativa && u.conferidoPelaEquipe,
    );
    const pendingCct = (state.hrUnionsCct || []).find(
      (u) => u.cli === client.id && u.ativa && !u.conferidoPelaEquipe,
    );
    if (pendingCct) {
      findings.push({
        id: `aud-cct-pend-${pendingCct.id}`,
        severidade: 'media',
        categoria: 'CCT e Cotas',
        clientId: client.id,
        empresaNome: client.nome,
        titulo: `CCT "${pendingCct.sindicatoNome}" aguardando conferência técnica`,
        diagnostico: 'Regras sindicais cadastradas não foram validadas pela equipe antes da aplicação em folha.',
        baseLegal: 'Art. 611-A CLT',
        sugestao: 'Abra Admissões e Contratos → Sindicatos/CCT e marque como conferida.',
        targetTab: 'admissoes_contratos',
      });
    }

    const compBatches = (state.hrPayrollBatches || []).filter(
      (b) => b.cli === client.id && b.competencia === competencia,
    );
    const mainBatch = compBatches.find((b) => b.tipo === 'mensal') || compBatches[0];

    for (const emp of emps) {
      // 1. CPF / PIS / CBO
      if (!validateCpf(emp.cpf)) {
        findings.push({
          id: `aud-cpf-${emp.id}`,
          severidade: 'alta',
          categoria: 'Cadastro e Contratos',
          clientId: client.id,
          empresaNome: client.nome,
          titulo: `CPF inválido no cadastro de ${emp.nome}`,
          diagnostico: `CPF "${emp.cpf || 'vazio'}" falhou na validação oficial.`,
          baseLegal: 'eSocial S-2200 / Qualificação Cadastral',
          sugestao: 'Corrija o CPF na ficha do funcionário.',
          targetTab: 'funcionarios',
        });
      }
      if (emp.tipoContrato === 'clt' && emp.pis && !validatePisNis(emp.pis)) {
        findings.push({
          id: `aud-pis-${emp.id}`,
          severidade: 'media',
          categoria: 'Cadastro e Contratos',
          clientId: client.id,
          empresaNome: client.nome,
          titulo: `PIS/NIS com dígito verificador inválido — ${emp.nome}`,
          diagnostico: `Número informado (${emp.pis}) apresenta divergência de dígito.`,
          baseLegal: 'eSocial S-2200 / FGTS Digital',
          sugestao: 'Valide o PIS/NIS junto à Qualificação Cadastral.',
          targetTab: 'funcionarios',
        });
      }
      if (emp.tipoContrato !== 'pj' && !emp.cbo) {
        findings.push({
          id: `aud-cbo-${emp.id}`,
          severidade: 'media',
          categoria: 'Cadastro e Contratos',
          clientId: client.id,
          empresaNome: client.nome,
          titulo: `CBO ausente no contrato de ${emp.nome}`,
          diagnostico: 'Cargo sem CBO bloqueia admissão S-2200 e escrituração correta.',
          baseLegal: 'eSocial S-2200 / Portaria MTE',
          sugestao: 'Informe o código CBO no cadastro do funcionário.',
          targetTab: 'funcionarios',
        });
      }

      // 2. Salário abaixo do mínimo vigente ou piso CCT
      if (
        emp.tipoContrato === 'clt' &&
        emp.salario > 0 &&
        emp.salario < rules.salarioMinimo
      ) {
        findings.push({
          id: `aud-sm-${emp.id}`,
          severidade: 'alta',
          categoria: 'Folha e Encargos',
          clientId: client.id,
          empresaNome: client.nome,
          titulo: `Salário abaixo do Mínimo ${competencia.slice(0, 4)} — ${emp.nome}`,
          diagnostico: `Salário cadastrado (${brl(emp.salario)}) inferior ao mínimo vigente (${brl(rules.salarioMinimo)}).`,
          baseLegal: `Art. 7º IV CF · ${rules.referenciaNormativa}`,
          sugestao: 'Reajuste o salário base do colaborador antes de fechar a folha.',
          targetTab: 'funcionarios',
        });
      }
      const empCct =
        (emp.cctId ? (state.hrUnionsCct || []).find((u) => u.id === emp.cctId) : undefined) ||
        activeCct;
      if (empCct && empCct.pisoSalarial > 0 && emp.tipoContrato === 'clt' && emp.salario < empCct.pisoSalarial) {
        findings.push({
          id: `aud-piso-${emp.id}`,
          severidade: 'alta',
          categoria: 'CCT e Cotas',
          clientId: client.id,
          empresaNome: client.nome,
          titulo: `Salário abaixo do piso da CCT — ${emp.nome}`,
          diagnostico: `Salário ${brl(emp.salario)} menor que o piso sindical ${brl(empCct.pisoSalarial)} (${empCct.sindicatoNome}).`,
          baseLegal: 'Art. 611 CLT · Convenção Coletiva Vigente',
          sugestao: 'Ajuste o salário contratual ou lance diferença salarial em folha.',
          targetTab: 'admissoes_contratos',
        });
      }

      // 3. Salário-Família: auditoria completa de elegibilidade, documentação e folha
      const sfEval = evaluateSalarioFamilia({
        tipoContrato: emp.tipoContrato,
        dependentesLista: emp.dependentesLista,
        remuneracaoMensal: emp.salario,
        competencia,
      });
      if (sfEval.alertas.length > 0) {
        findings.push({
          id: `aud-sf-alert-${emp.id}`,
          severidade: 'media',
          categoria: 'Salário-Família',
          clientId: client.id,
          empresaNome: client.nome,
          titulo: `Conferência de Salário-Família — ${emp.nome}`,
          diagnostico: sfEval.alertas[0],
          baseLegal: 'Lei 8.213/91 Arts. 65-70 · Decreto 3.048/99 Art. 84',
          sugestao: 'Verifique dependentes, certidão de nascimento, vacinação (<7a) ou escola (7–14a).',
          targetTab: 'funcionarios',
        });
      }
      if (sfEval.valorCalculado > 0 && mainBatch) {
        const line = mainBatch.linhas.find((l) => l.employeeId === emp.id);
        if (line && (line.salarioFamiliaValor || 0) <= 0) {
          findings.push({
            id: `aud-sf-miss-${emp.id}`,
            severidade: 'alta',
            categoria: 'Salário-Família',
            clientId: client.id,
            empresaNome: client.nome,
            titulo: `Salário-Família elegível não lançado na folha — ${emp.nome}`,
            diagnostico: `${sfEval.cotasElegiveis} cota(s) (${brl(sfEval.valorCalculado)}) apuradas para ${competencia}, mas folha atual está com R$ 0,00.`,
            baseLegal: 'Portaria MPS/MF nº 13/2026 · Lei 8.213/91',
            sugestao: 'Recalcule a folha da competência para incluir o Salário-Família e deduzir no INSS/DCTFWeb.',
            targetTab: 'folha',
          });
        }
      }

      // 4. Férias vencidas ou próximas
      const vacAlert = evaluateEmployeeVacationAlert(emp, state.hrVacations || [], today);
      if (vacAlert && vacAlert.situacao === 'vencida') {
        findings.push({
          id: `aud-vac-${emp.id}`,
          severidade: 'alta',
          categoria: 'Férias',
          clientId: client.id,
          empresaNome: client.nome,
          titulo: `Férias vencidas (risco de dobra) — ${emp.nome}`,
          diagnostico: `Limite concessivo expirou em ${formatDate(vacAlert.limiteConcessivo)}.`,
          baseLegal: 'Art. 134 e Art. 137 CLT',
          sugestao: 'Programe férias imediatamente na aba Férias e 13º (marcando dobra se aplicável).',
          targetTab: 'ferias_decimo',
        });
      }

      // 5. Contrato de experiência vencendo em <= 10 dias
      const expEnd = emp.dataFimExperiencia2 || emp.dataFimExperiencia1;
      if (expEnd) {
        const daysLeft = diffDaysIso(today, expEnd);
        if (daysLeft >= -3 && daysLeft <= 10) {
          findings.push({
            id: `aud-exp-${emp.id}`,
            severidade: 'media',
            categoria: 'Cadastro e Contratos',
            clientId: client.id,
            empresaNome: client.nome,
            titulo: `Contrato de experiência próximo do término — ${emp.nome}`,
            diagnostico: `Término previsto em ${formatDate(expEnd)} (${daysLeft < 0 ? 'vencido' : `em ${daysLeft} dia(s)`}).`,
            baseLegal: 'Art. 445 parágrafo único CLT (limite 90 dias)',
            sugestao: 'Confirme prorrogação, efetivação ou encerramento no prazo.',
            targetTab: 'admissoes_contratos',
          });
        }
      }

      // 6. ASO vencido ou ausente
      const empAsos = (state.hrSstRecords || []).filter(
        (s) => s.cli === client.id && s.employeeId === emp.id && (s.tipo === 'aso' || s.tipo.startsWith('aso_')),
      );
      if (empAsos.length === 0 && emp.tipoContrato !== 'pj') {
        findings.push({
          id: `aud-aso-miss-${emp.id}`,
          severidade: 'media',
          categoria: 'SST / LGPD',
          clientId: client.id,
          empresaNome: client.nome,
          titulo: `ASO ocupacional não registrado — ${emp.nome}`,
          diagnostico: 'Não consta registro de ASO admissional/periódico para envio do evento S-2220.',
          baseLegal: 'NR-7 (PCMSO) · eSocial S-2220',
          sugestao: 'Registre o ASO emitido pela clínica ocupacional na aba SST e Benefícios.',
          targetTab: 'sst_beneficios',
        });
      } else {
        const latestAso = empAsos.sort((a, b) => (b.dataValidade || '').localeCompare(a.dataValidade || ''))[0];
        if (latestAso?.dataValidade && latestAso.dataValidade < today) {
          findings.push({
            id: `aud-aso-exp-${emp.id}`,
            severidade: 'alta',
            categoria: 'SST / LGPD',
            clientId: client.id,
            empresaNome: client.nome,
            titulo: `ASO vencido — ${emp.nome}`,
            diagnostico: `Último ASO venceu em ${formatDate(latestAso.dataValidade)}.`,
            baseLegal: 'NR-7 · Art. 168 CLT',
            sugestao: 'Agende exame periódico junto à clínica de medicina do trabalho.',
            targetTab: 'sst_beneficios',
          });
        }
      }
    }

    // 7. Folha fechada ainda não contabilizada
    for (const batch of compBatches) {
      if (batch.status === 'fechada' && !batch.contabilizadoEm) {
        findings.push({
          id: `aud-contab-${batch.id}`,
          severidade: 'baixa',
          categoria: 'Folha e Encargos',
          clientId: client.id,
          empresaNome: client.nome,
          titulo: `Folha fechada (${monthLabel(batch.competencia)}) aguardando contabilização`,
          diagnostico: `Lote ${DP_PAYROLL_BATCH_KIND_LABELS[batch.tipo]} fechado mas ainda sem lançamentos no Livro Diário.`,
          baseLegal: 'NBC TG · Regime de Competência',
          sugestao: 'Clique em "Contabilizar Folha" na aba Folha de Pagamento.',
          targetTab: 'folha',
        });
      }
    }

    // 8. eSocial rejeitado ou com erro de validação
    const badEsocial = (state.hrEsocialEvents || []).filter(
      (ev) => ev.cli === client.id && (ev.status === 'erro_validacao' || ev.status === 'rejeitado_governo'),
    );
    if (badEsocial.length > 0) {
      findings.push({
        id: `aud-esoc-${client.id}`,
        severidade: 'alta',
        categoria: 'eSocial e Guias',
        clientId: client.id,
        empresaNome: client.nome,
        titulo: `${badEsocial.length} evento(s) eSocial com erro ou rejeição`,
        diagnostico: `Eventos afetados: ${badEsocial.slice(0, 3).map((e) => e.codigoEvento).join(', ')}.`,
        baseLegal: 'Layout eSocial S-1.3',
        sugestao: 'Revise as mensagens de validação na aba eSocial e retransmita.',
        targetTab: 'esocial',
      });
    }

    // 9. Guias vencidas
    const overdueGuides = (state.hrCharges || []).filter(
      (g) => g.cli === client.id && g.status !== 'paga' && g.vencimento < today,
    );
    if (overdueGuides.length > 0) {
      findings.push({
        id: `aud-guia-${client.id}`,
        severidade: 'alta',
        categoria: 'eSocial e Guias',
        clientId: client.id,
        empresaNome: client.nome,
        titulo: `${overdueGuides.length} guia(s) trabalhista(s) vencida(s)`,
        diagnostico: `Valor acumulado: ${brl(overdueGuides.reduce((a, g) => a + g.valor, 0))}.`,
        baseLegal: 'FGTS Digital · DCTFWeb',
        sugestao: 'Regularize guias vencidas na aba Encargos e Obrigações.',
        targetTab: 'encargos',
      });
    }

    // 10. Cotas Aprendiz / PCD e Reclamatórias
    const special = evaluateCompanySpecialObligations(
      client,
      state.hrEmployees || [],
      state.hrLaborProcesses || [],
    );
    if (!special.aprendizEmConformidade) {
      findings.push({
        id: `aud-apr-${client.id}`,
        severidade: 'media',
        categoria: 'CCT e Cotas',
        clientId: client.id,
        empresaNome: client.nome,
        titulo: `Cota de Jovem Aprendiz abaixo do mínimo legal`,
        diagnostico: `Atual: ${special.aprendizesAtuais} aprendiz(es) · Mínimo legal estimado: ${special.cotaAprendizMin} (5% de ${special.baseCalculoAprendiz}).`,
        baseLegal: 'Art. 429 CLT',
        sugestao: 'Oriente o cliente sobre contratação de aprendizes para evitar autuação do MTE.',
        targetTab: 'encargos',
      });
    }
    if (!special.pcdEmConformidade) {
      findings.push({
        id: `aud-pcd-${client.id}`,
        severidade: 'media',
        categoria: 'CCT e Cotas',
        clientId: client.id,
        empresaNome: client.nome,
        titulo: `Cota PCD abaixo do mínimo legal (${special.cotaPcdPercent}%)`,
        diagnostico: `Atual: ${special.pcdAtuais} PCD · Mínimo legal: ${special.cotaPcdMin}.`,
        baseLegal: 'Lei 8.213/91 Art. 93',
        sugestao: 'Acompanhe vagas afirmativas PCD na aba Encargos e Obrigações.',
        targetTab: 'encargos',
      });
    }
  }

  const order = { alta: 0, media: 1, baixa: 2 };
  return findings.sort((a, b) => order[a.severidade] - order[b.severidade]);
};

// ============================================================================
// 7. BIBLIOTECA COMPLETA DE DOCUMENTOS TRABALHISTAS (PDF + WORD EDITÁVEL)
// ============================================================================
export interface DpDocumentLibraryTemplate {
  id: string;
  categoria: HrDocCategory;
  titulo: string;
  baseLegal: string;
  descricaoCurta: string;
  corpoPadrao: string;
}

export const DP_DOC_CATEGORY_LABELS: Record<HrDocCategory, string> = {
  admissao: 'Admissão e Contratos',
  contrato: 'Durante o Contrato',
  rescisao: 'Rescisão e Desligamento',
  declaracao: 'Declarações e Comprovantes',
  sst: 'SST / EPI / Treinamentos',
};

export const DP_DOCUMENT_LIBRARY_TEMPLATES: DpDocumentLibraryTemplate[] = [
  // ADMISSÃO
  {
    id: 'tpl-contrato-experiencia',
    categoria: 'admissao',
    titulo: 'Contrato Individual de Trabalho a Título de Experiência',
    baseLegal: 'Art. 443 §2º "c" e Art. 445 parágrafo único CLT',
    descricaoCurta: 'Contrato formal de experiência (45 + 45 dias) com cláusula de prorrogação.',
    corpoPadrao: `Pelo presente instrumento particular de Contrato de Trabalho a Título de Experiência, de um lado {{EMPRESA_NOME}}, pessoa jurídica de direito privado inscrita no CNPJ sob o nº {{EMPRESA_DOC}}, com sede em {{EMPRESA_END}}, doravante denominada EMPREGADORA, e de outro lado {{FUNC_NOME}}, portador(a) do CPF nº {{FUNC_CPF}}, residente em {{FUNC_END}}, doravante denominado(a) EMPREGADO(A), têm entre si justo e contratado o seguinte:

CLÁUSULA 1ª — FUNÇÃO E SALÁRIO: O(A) EMPREGADO(A) exercerá a função de {{FUNC_CARGO}} (CBO {{FUNC_CBO}}), percebendo a remuneração mensal bruta de {{FUNC_SALARIO}}, com admissão em {{FUNC_ADMISSAO}}.

CLÁUSULA 2ª — JORNADA DE TRABALHO: O(A) EMPREGADO(A) cumprirá a carga horária de {{FUNC_JORNADA}}, conforme escala estabelecida pela EMPREGADORA, observados os intervalos legais.

CLÁUSULA 3ª — PRAZO DE EXPERIÊNCIA: O presente contrato vigorará pelo prazo inicial de 45 (quarenta e cinco) dias, podendo ser prorrogado uma única vez por igual período, totalizando no máximo 90 (noventa) dias, nos termos do Art. 445 da CLT.

CLÁUSULA 4ª — SIGILO E NORMAS INTERNAS: O(A) EMPREGADO(A) compromete-se a observar o regulamento interno, normas de segurança do trabalho (NRs) e confidencialidade sobre dados e informações da empresa (LGPD — Lei 13.709/2018).`,
  },
  {
    id: 'tpl-contrato-indeterminado',
    categoria: 'admissao',
    titulo: 'Contrato de Trabalho por Prazo Indeterminado (CLT)',
    baseLegal: 'Arts. 442 e 444 CLT',
    descricaoCurta: 'Contrato CLT padrão por prazo indeterminado pronto para assinatura.',
    corpoPadrao: `Pelo presente Contrato Individual de Trabalho por Prazo Indeterminado, {{EMPRESA_NOME}} (CNPJ {{EMPRESA_DOC}}), estabelecida em {{EMPRESA_END}}, admite {{FUNC_NOME}} (CPF {{FUNC_CPF}}), a partir de {{FUNC_ADMISSAO}}, para exercer o cargo de {{FUNC_CARGO}} (CBO {{FUNC_CBO}}), mediante salário mensal de {{FUNC_SALARIO}} e jornada {{FUNC_JORNADA}}.

O(A) EMPREGADO(A) autoriza os descontos legais (INSS, IRRF, Vale-Transporte quando optante) e compromete-se a zelar pelos bens, equipamentos e confidencialidade dos dados tratados no exercício de suas funções.`,
  },
  {
    id: 'tpl-ficha-registro',
    categoria: 'admissao',
    titulo: 'Ficha de Registro de Empregado (Portaria MTP 671/2021)',
    baseLegal: 'Art. 41 CLT · Portaria MTP nº 671/2021',
    descricaoCurta: 'Espelho cadastral completo com dados pessoais, contrato, CBO, salário e dependentes.',
    corpoPadrao: `FICHA DE REGISTRO DE EMPREGADO — REGISTRO ELETRÔNICO (eSocial S-2200)

EMPREGADOR: {{EMPRESA_NOME}} | CNPJ: {{EMPRESA_DOC}} | Endereço: {{EMPRESA_END}}
MATRÍCULA: {{FUNC_MATRICULA}} | NOME: {{FUNC_NOME}}
CPF: {{FUNC_CPF}} | PIS/NIS: {{FUNC_PIS}} | NASCIMENTO: {{FUNC_NASC}}
CARGO: {{FUNC_CARGO}} | CBO: {{FUNC_CBO}} | CONTRATO: {{FUNC_CONTRATO}}
ADMISSÃO: {{FUNC_ADMISSAO}} | SALÁRIO BASE: {{FUNC_SALARIO}} | JORNADA: {{FUNC_JORNADA}}
ENDEREÇO: {{FUNC_END}}

Declaro que as informações cadastrais acima conferem com os documentos originais apresentados na admissão.`,
  },
  {
    id: 'tpl-termo-vt',
    categoria: 'admissao',
    titulo: 'Declaração de Opção / Renúncia de Vale-Transporte',
    baseLegal: 'Lei nº 7.418/1985 · Decreto nº 10.854/2021',
    descricaoCurta: 'Termo obrigatório de solicitação ou renúncia do Vale-Transporte.',
    corpoPadrao: `Eu, {{FUNC_NOME}}, CPF {{FUNC_CPF}}, empregado(a) da empresa {{EMPRESA_NOME}} (CNPJ {{EMPRESA_DOC}}), no cargo de {{FUNC_CARGO}}, declaro para os devidos fins da Lei nº 7.418/1985 que:

(  ) OPTO pelo recebimento do Vale-Transporte para deslocamento residência-trabalho-residência, autorizando o desconto mensal de até 6% (seis por cento) sobre meu salário básico, conforme legislação vigente.
(  ) NÃO OPTO pelo recebimento do Vale-Transporte por utilizar meio de transporte próprio ou não necessitar de transporte coletivo público.

Comprometo-me a informar formalmente ao Departamento Pessoal qualquer alteração de endereço ou necessidade de transporte.`,
  },
  {
    id: 'tpl-termo-salario-familia',
    categoria: 'admissao',
    titulo: 'Termo de Responsabilidade — Salário-Família (INSS)',
    baseLegal: 'Lei nº 8.213/91 Arts. 65-70 · Decreto nº 3.048/99 Art. 84',
    descricaoCurta: 'Termo obrigatório para concessão e manutenção da cota de Salário-Família.',
    corpoPadrao: `TERMO DE RESPONSABILIDADE PARA CONCESSÃO DE SALÁRIO-FAMÍLIA

Eu, {{FUNC_NOME}}, CPF {{FUNC_CPF}}, funcionário(a) de {{EMPRESA_NOME}} (CNPJ {{EMPRESA_DOC}}), assumo total responsabilidade pela veracidade das certidões de nascimento apresentadas para fins de recebimento do benefício de Salário-Família.

Comprometo-me a apresentar anualmente a caderneta de vacinação dos filhos menores de 7 anos (em novembro) e semestralmente o comprovante de frequência escolar dos filhos de 7 a 14 anos (em maio e novembro), bem como comunicar imediatamente qualquer fato que implique cessação do direito.`,
  },
  {
    id: 'tpl-termo-confidencialidade-lgpd',
    categoria: 'admissao',
    titulo: 'Termo de Confidencialidade, Sigilo e Proteção de Dados (LGPD)',
    baseLegal: 'Lei nº 13.709/2018 (LGPD) · Art. 482 "g" CLT',
    descricaoCurta: 'Compromisso de sigilo profissional e tratamento adequado de dados pessoais.',
    corpoPadrao: `Pelo presente termo, {{FUNC_NOME}} (CPF {{FUNC_CPF}}), colaborador(a) de {{EMPRESA_NOME}} (CNPJ {{EMPRESA_DOC}}), declara ciência da política de privacidade e segurança da informação da empresa, obrigando-se a manter sigilo absoluto sobre dados pessoais de clientes, colegas, estratégias comerciais, senhas e documentos acessados em razão do cargo de {{FUNC_CARGO}}, sob pena das sanções disciplinares e legais previstas na CLT e na LGPD.`,
  },
  // DURANTE O CONTRATO
  {
    id: 'tpl-aditivo-contratual',
    categoria: 'contrato',
    titulo: 'Termo Aditivo ao Contrato de Trabalho (Cargo / Salário / Jornada)',
    baseLegal: 'Art. 468 CLT · eSocial S-2206',
    descricaoCurta: 'Formaliza promoções, reajustes salariais ou alteração consensual de jornada.',
    corpoPadrao: `TERMO ADITIVO AO CONTRATO INDIVIDUAL DE TRABALHO

{{EMPRESA_NOME}} (CNPJ {{EMPRESA_DOC}}) e {{FUNC_NOME}} (CPF {{FUNC_CPF}}), de comum acordo e em conformidade com o Art. 468 da CLT, resolvem aditar o contrato de trabalho firmado em {{FUNC_ADMISSAO}}, passando a vigorar a partir de {{DATA_HOJE}} as seguintes condições:

- Cargo/Função: {{FUNC_CARGO}} (CBO {{FUNC_CBO}})
- Nova Remuneração Mensal: {{FUNC_SALARIO}}
- Jornada de Trabalho: {{FUNC_JORNADA}}

Permanecem inalteradas todas as demais cláusulas do contrato original.`,
  },
  {
    id: 'tpl-acordo-banco-horas',
    categoria: 'contrato',
    titulo: 'Acordo Individual de Banco de Horas e Compensação',
    baseLegal: 'Art. 59 §5º e §6º CLT (Reforma Trabalhista)',
    descricaoCurta: 'Acordo escrito de compensação semestral de horas extras (até 6 meses).',
    corpoPadrao: `ACORDO INDIVIDUAL DE COMPENSAÇÃO DE JORNADA — BANCO DE HORAS

As partes {{EMPRESA_NOME}} (CNPJ {{EMPRESA_DOC}}) e {{FUNC_NOME}} (CPF {{FUNC_CPF}}), com fundamento no Art. 59 §5º da CLT, instituem o sistema de Banco de Horas com compensação no prazo máximo de 6 (seis) meses. As horas excedentes registradas no controle de ponto serão compensadas mediante folgas ou redução de jornada, pagando-se como horas extras eventuais saldos positivos não compensados no fechamento do período ou na rescisão.`,
  },
  {
    id: 'tpl-aviso-ferias',
    categoria: 'contrato',
    titulo: 'Aviso Prévio de Concessão de Férias (30 Dias de Antecedência)',
    baseLegal: 'Art. 135 CLT',
    descricaoCurta: 'Comunicação formal obrigatória entregue ao empregado 30 dias antes do gozo.',
    corpoPadrao: `AVISO DE CONCESSÃO DE FÉRIAS (ART. 135 DA CLT)

Prezado(a) {{FUNC_NOME}} (CPF {{FUNC_CPF}} · Matrícula {{FUNC_MATRICULA}}),
Comunicamos, com a antecedência mínima legal de 30 (trinta) dias, que suas férias referentes ao período aquisitivo em curso serão concedidas pela empresa {{EMPRESA_NOME}} (CNPJ {{EMPRESA_DOC}}) conforme programação acordada junto ao Departamento Pessoal.

O pagamento da remuneração das férias acrescida de 1/3 constitucional será efetuado até 2 (dois) dias antes do início do respectivo período de gozo (Art. 145 CLT).`,
  },
  {
    id: 'tpl-advertencia',
    categoria: 'contrato',
    titulo: 'Carta de Advertência Disciplinar',
    baseLegal: 'Poder Diretivo do Empregador · Art. 2º e Art. 482 CLT',
    descricaoCurta: 'Registro formal de advertência por descumprimento de normas ou faltas injustificadas.',
    corpoPadrao: `ADVERTÊNCIA DISCIPLINAR

Ao(À) Sr.(a) {{FUNC_NOME}} — CPF: {{FUNC_CPF}} — Cargo: {{FUNC_CARGO}}
Empregadora: {{EMPRESA_NOME}} (CNPJ {{EMPRESA_DOC}})

Fica V. Sa. formalmente ADVERTIDO(A) em razão de descumprimento das normas internas / deveres contratuais ocorrido em {{DATA_HOJE}} (descrever ocorrência objetiva abaixo):
[Descrever fato específico, data e horário]

Esclarecemos que a reincidência poderá ensejar medidas disciplinares mais severas, inclusive suspensão ou rescisão por justa causa, nos termos do Art. 482 da CLT.`,
  },
  {
    id: 'tpl-suspensao',
    categoria: 'contrato',
    titulo: 'Comunicado de Suspensão Disciplinar',
    baseLegal: 'Art. 474 CLT',
    descricaoCurta: 'Notificação escrita de suspensão disciplinar (máximo 30 dias).',
    corpoPadrao: `COMUNICADO DE SUSPENSÃO DISCIPLINAR

Ao(À) Sr.(a) {{FUNC_NOME}} (CPF {{FUNC_CPF}} · {{FUNC_CARGO}}),
A empresa {{EMPRESA_NOME}} (CNPJ {{EMPRESA_DOC}}) comunica a aplicação de SUSPENSÃO DISCIPLINAR por ____ dia(s), a contar de {{DATA_HOJE}}, sem percepção de remuneração e com reflexo no DSR, em decorrência de:
[Descrever ocorrência e eventual reincidência]

O retorno regular às atividades deverá ocorrer em ____/____/________.`,
  },
  // RESCISÃO
  {
    id: 'tpl-aviso-previo-empregador',
    categoria: 'rescisao',
    titulo: 'Comunicação de Dispensa / Aviso Prévio do Empregador',
    baseLegal: 'Art. 487 CLT · Lei nº 12.506/2011',
    descricaoCurta: 'Aviso prévio trabalhado ou indenizado emitido pela empresa empregadora.',
    corpoPadrao: `AVISO PRÉVIO DO EMPREGADOR

Ilmo(a). Sr.(a) {{FUNC_NOME}} (CPF {{FUNC_CPF}} · Matrícula {{FUNC_MATRICULA}}),
Pelo presente, {{EMPRESA_NOME}} (CNPJ {{EMPRESA_DOC}}) comunica que não mais utilizará os seus serviços a partir de {{DATA_HOJE}}, dando-lhe o Aviso Prévio legal na modalidade:
(  ) Trabalhado — com redução de 2 horas diárias ou 7 dias corridos (Art. 488 CLT).
(  ) Indenizado — dispensado o cumprimento, com pagamento das verbas rescisórias em até 10 dias corridos (Art. 477 §6º CLT).

Solicitamos comparecimento para realização do Exame Médico Demissional (ASO) e assinatura do TRCT.`,
  },
  {
    id: 'tpl-pedido-demissao',
    categoria: 'rescisao',
    titulo: 'Carta de Pedido de Demissão do Empregado',
    baseLegal: 'Art. 487 §2º CLT',
    descricaoCurta: 'Modelo formal para pedido de desligamento voluntário pelo trabalhador.',
    corpoPadrao: `PEDIDO DE DEMISSÃO

À {{EMPRESA_NOME}} (CNPJ {{EMPRESA_DOC}}),
Eu, {{FUNC_NOME}}, CPF {{FUNC_CPF}}, ocupante do cargo de {{FUNC_CARGO}}, venho, por livre e espontânea vontade, apresentar meu PEDIDO DE DEMISSÃO do quadro de funcionários a partir de {{DATA_HOJE}}.

Quanto ao aviso prévio de 30 (trinta) dias:
(  ) Cumprirei o aviso prévio trabalhado.
(  ) Solicito dispensa do cumprimento do aviso prévio, ciente de que a empresa poderá efetuar o desconto legal correspondente caso não haja dispensa expressa.`,
  },
  {
    id: 'tpl-acordo-484a',
    categoria: 'rescisao',
    titulo: 'Termo de Rescisão por Acordo Mútuo (Art. 484-A CLT)',
    baseLegal: 'Art. 484-A CLT (Lei nº 13.467/2017)',
    descricaoCurta: 'Formaliza consenso de distrato trabalhista (metade do aviso, multa 20% FGTS, saque 80%).',
    corpoPadrao: `TERMO DE DISTRATO / ACORDO DE EXTINÇÃO DO CONTRATO DE TRABALHO (ART. 484-A CLT)

{{EMPRESA_NOME}} (CNPJ {{EMPRESA_DOC}}) e {{FUNC_NOME}} (CPF {{FUNC_CPF}}) declaram que, por mútuo acordo e sem qualquer vício de consentimento, extinguem o contrato de trabalho na forma do Art. 484-A da CLT, cientes de que serão devidos:
1. Metade do aviso prévio, se indenizado;
2. Metade da indenização sobre o saldo do FGTS (20%);
3. Integralidade das demais verbas trabalhistas;
4. Movimentação de até 80% do saldo da conta vinculada do FGTS, sem direito ao benefício do Seguro-Desemprego.`,
  },
  {
    id: 'tpl-termo-quitacao-devolucao',
    categoria: 'rescisao',
    titulo: 'Termo de Devolução de Equipamentos, Crachá e Acessos',
    baseLegal: 'Norma Interna / LGPD / Art. 462 CLT',
    descricaoCurta: 'Checklist de devolução de notebook, celular, chaves, EPIs e revogação de acessos.',
    corpoPadrao: `TERMO DE DEVOLUÇÃO DE BENS E MATERIAIS DA EMPRESA

Eu, {{FUNC_NOME}} (CPF {{FUNC_CPF}}), declaro que devolvi à empresa {{EMPRESA_NOME}} (CNPJ {{EMPRESA_DOC}}), em {{DATA_HOJE}}, todos os bens, equipamentos, uniformes, EPIs, chaves, crachás e dispositivos sob minha guarda durante o contrato de trabalho:

[  ] Crachá / Chaves   [  ] Uniformes / EPIs   [  ] Notebook / Celular corporativo   [  ] Acessos e e-mail revogados

Observações sobre o estado de conservação: ________________________________________________`,
  },
  // DECLARAÇÕES
  {
    id: 'tpl-declaracao-vinculo',
    categoria: 'declaracao',
    titulo: 'Declaração de Vínculo Empregatício e Renda',
    baseLegal: 'Finalidade Bancária / Cadastral',
    descricaoCurta: 'Comprova vínculo ativo, cargo, admissão e salário para bancos ou instituições.',
    corpoPadrao: `DECLARAÇÃO DE VÍNCULO EMPREGATÍCIO

Declaramos para os devidos fins que {{FUNC_NOME}}, inscrito(a) no CPF sob o nº {{FUNC_CPF}}, é funcionário(a) registrado(a) desta empresa {{EMPRESA_NOME}} (CNPJ {{EMPRESA_DOC}}) desde {{FUNC_ADMISSAO}}, exercendo atualmente a função de {{FUNC_CARGO}} (CBO {{FUNC_CBO}}), sob regime {{FUNC_CONTRATO}}, com remuneração mensal bruta de {{FUNC_SALARIO}}.

Por ser expressão da verdade, firmamos a presente declaração.`,
  },
  {
    id: 'tpl-carta-referencia',
    categoria: 'declaracao',
    titulo: 'Carta de Referência Profissional',
    baseLegal: 'Prática de Recursos Humanos',
    descricaoCurta: 'Atestado de desempenho e conduta ética emitido no desligamento.',
    corpoPadrao: `CARTA DE REFERÊNCIA

Declaramos que {{FUNC_NOME}} (CPF {{FUNC_CPF}}) integrou o quadro de colaboradores da empresa {{EMPRESA_NOME}} (CNPJ {{EMPRESA_DOC}}) desde {{FUNC_ADMISSAO}}, no cargo de {{FUNC_CARGO}}, desempenhando suas atividades com responsabilidade, ética e comprometimento, nada constando que desabone sua conduta profissional.`,
  },
  {
    id: 'tpl-comprovante-rendimentos',
    categoria: 'declaracao',
    titulo: 'Carta de Entrega — Comprovante de Rendimentos (IRPF)',
    baseLegal: 'IN RFB · eSocial S-1210 / DIRF',
    descricaoCurta: 'Protocolo formal de entrega do Informe de Rendimentos anual ao trabalhador.',
    corpoPadrao: `PROTOCOLO DE ENTREGA DE INFORME DE RENDIMENTOS ANUAL

Recebi da empresa {{EMPRESA_NOME}} (CNPJ {{EMPRESA_DOC}}), sob assessoria contábil de {{ESCRITORIO_NOME}}, o Comprovante de Rendimentos Pagos e de Imposto sobre a Renda Retido na Fonte referente ao ano-calendário em curso, em nome de {{FUNC_NOME}} (CPF {{FUNC_CPF}}).`,
  },
  // SST
  {
    id: 'tpl-ficha-epi',
    categoria: 'sst',
    titulo: 'Ficha de Controle e Entrega de EPIs (NR-6)',
    baseLegal: 'NR-6 (Portaria MTP) · Art. 166 CLT',
    descricaoCurta: 'Termo de entrega de Equipamentos de Proteção Individual com campo de CA.',
    corpoPadrao: `FICHA DE CONTROLE E RECEBIMENTO DE EQUIPAMENTOS DE PROTEÇÃO INDIVIDUAL (EPI — NR-6)

Empregador: {{EMPRESA_NOME}} (CNPJ {{EMPRESA_DOC}})
Colaborador: {{FUNC_NOME}} | CPF: {{FUNC_CPF}} | Cargo: {{FUNC_CARGO}}

Declaro ter recebido gratuitamente os EPIs abaixo listados, adequados ao risco da minha atividade, bem como treinamento quanto ao uso correto, guarda e conservação, obrigando-me a utilizá-los durante toda a jornada de trabalho:

1. EPI: _____________________________ | Nº CA: ___________ | Qtd: ___ | Data: {{DATA_HOJE}}
2. EPI: _____________________________ | Nº CA: ___________ | Qtd: ___ | Data: {{DATA_HOJE}}
3. EPI: _____________________________ | Nº CA: ___________ | Qtd: ___ | Data: {{DATA_HOJE}}`,
  },
  {
    id: 'tpl-ordem-servico-nr1',
    categoria: 'sst',
    titulo: 'Ordem de Serviço de Segurança e Saúde no Trabalho (NR-1)',
    baseLegal: 'NR-1 (GRO / PGR) · Art. 157 CLT',
    descricaoCurta: 'Ciência obrigatória sobre riscos ocupacionais, medidas preventivas e procedimentos.',
    corpoPadrao: `ORDEM DE SERVIÇO DE SEGURANÇA DO TRABALHO — NR-1

Empresa: {{EMPRESA_NOME}} (CNPJ {{EMPRESA_DOC}})
Trabalhador: {{FUNC_NOME}} (CPF {{FUNC_CPF}}) | Função: {{FUNC_CARGO}} (CBO {{FUNC_CBO}})

Em cumprimento ao Art. 157 da CLT e à NR-1, o(a) colaborador(a) declara ciência dos riscos ocupacionais inerentes à função (conforme PGR/PCMSO vigentes), dos EPIs obrigatórios, das normas de prevenção de acidentes e do dever de comunicar imediatamente qualquer condição insegura ou acidente de trabalho para emissão da CAT (S-2210).`,
  },
  {
    id: 'tpl-encaminhamento-aso',
    categoria: 'sst',
    titulo: 'Guia de Encaminhamento para Exame Médico Ocupacional (ASO)',
    baseLegal: 'NR-7 (PCMSO) · eSocial S-2220',
    descricaoCurta: 'Solicitação formal à clínica ocupacional para realização de ASO (nunca substitui o laudo médico).',
    corpoPadrao: `ENCAMINHAMENTO PARA EXAME MÉDICO OCUPACIONAL (PCMSO / NR-7)

À Clínica de Medicina do Trabalho Credenciada,
Encaminhamos o(a) colaborador(a) {{FUNC_NOME}}, CPF {{FUNC_CPF}}, nascido(a) em {{FUNC_NASC}}, para realização de exame médico ocupacional pela empresa {{EMPRESA_NOME}} (CNPJ {{EMPRESA_DOC}}).

Função: {{FUNC_CARGO}} (CBO {{FUNC_CBO}})
Tipo de Exame: (  ) Admissional   (  ) Periódico   (  ) Retorno ao Trabalho   (  ) Mudança de Risco   (  ) Demissional

NOTA: O ASO somente possui validade quando emitido e assinado por Médico do Trabalho com CRM ativo.`,
  },
];

export const renderDpDocumentTemplate = (
  tpl: DpDocumentLibraryTemplate,
  client: Client,
  employee: HrEmployee | undefined,
  provider: ProviderConfig,
  today = todayIso(),
): string => {
  const vars: Record<string, string> = {
    '{{EMPRESA_NOME}}': client.nome,
    '{{EMPRESA_DOC}}': client.doc || 'Não informado',
    '{{EMPRESA_END}}': client.end || 'Endereço conforme cadastro',
    '{{ESCRITORIO_NOME}}': provider.nome || 'APEX Inteligência Empresarial Ltda.',
    '{{DATA_HOJE}}': formatDate(today),
    '{{FUNC_NOME}}': employee?.nome || '[Selecionar Funcionário]',
    '{{FUNC_CPF}}': employee?.cpf || '___.___.___-__',
    '{{FUNC_PIS}}': employee?.pis || 'Não informado',
    '{{FUNC_NASC}}': employee?.dataNascimento ? formatDate(employee.dataNascimento) : 'Não informada',
    '{{FUNC_END}}': employee?.endereco || 'Endereço conforme ficha cadastral',
    '{{FUNC_MATRICULA}}': employee?.matricula || '—',
    '{{FUNC_CARGO}}': employee?.cargo || '—',
    '{{FUNC_CBO}}': employee?.cbo || '—',
    '{{FUNC_CONTRATO}}': employee ? HR_CONTRACT_LABELS[employee.tipoContrato] : 'CLT',
    '{{FUNC_ADMISSAO}}': employee?.dataAdmissao ? formatDate(employee.dataAdmissao) : '—',
    '{{FUNC_SALARIO}}': employee ? brl(employee.salario) : 'R$ 0,00',
    '{{FUNC_JORNADA}}': employee?.jornada || `${employee?.cargaHorariaMensal || 220}h mensais`,
  };

  let out = tpl.corpoPadrao;
  for (const [k, v] of Object.entries(vars)) {
    out = out.split(k).join(v);
  }
  return out;
};

export const exportDpDocumentPdf = (params: {
  titulo: string;
  baseLegal: string;
  conteudo: string;
  client: Client;
  employee?: HrEmployee;
  provider: ProviderConfig;
}): { blob: Blob; filename: string } => {
  const doc = new jsPDF({ unit: 'mm', format: 'a4' });
  const margin = 16;
  const w = 210 - margin * 2;

  doc.setFillColor(11, 31, 64);
  doc.roundedRect(margin, 14, w, 18, 2, 2, 'F');
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(11);
  doc.setTextColor(255, 255, 255);
  doc.text(fitPdfText(doc, params.titulo.toUpperCase(), w - 8), margin + 4, 21.5);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8);
  doc.setTextColor(219, 234, 254);
  doc.text(fitPdfText(doc, `${params.client.nome} · ${params.baseLegal}`, w - 8), margin + 4, 28);

  let y = 40;
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9.5);
  doc.setTextColor(15, 23, 42);
  const paragraphs = params.conteudo.split('\n');
  for (const p of paragraphs) {
    if (!p.trim()) {
      y += 4;
      continue;
    }
    const wrapped = doc.splitTextToSize(p, w) as string[];
    for (const line of wrapped) {
      if (y > 258) {
        doc.addPage();
        y = 20;
      }
      doc.text(line, margin, y);
      y += 5;
    }
  }

  y = Math.min(255, Math.max(y + 18, 210));
  doc.setDrawColor(100, 116, 139);
  doc.line(margin, y, margin + 74, y);
  doc.line(margin + w - 74, y, margin + w, y);
  doc.setFontSize(8);
  doc.setTextColor(71, 85, 105);
  doc.text(fitPdfText(doc, params.client.nome, 74), margin, y + 5);
  doc.text(fitPdfText(doc, params.employee?.nome || 'Colaborador(a)', 74), margin + w - 74, y + 5);
  doc.text(`Local e Data: ________________________, ${formatDate(todayIso())}`, margin, y + 14);

  stampPdfFooterOnAllPages(doc, params.provider, {
    margin,
    pageLabel: 'Página',
    fallbackLeft: `${params.provider.nome} · Departamento Pessoal · ${params.client.nome}`,
  });

  const slug = params.titulo.toLowerCase().replace(/[^a-z0-9]+/g, '-').slice(0, 42);
  return {
    blob: doc.output('blob'),
    filename: `dp-doc-${slug}-${todayIso()}.pdf`,
  };
};

export const exportDpDocumentWordDoc = (params: {
  titulo: string;
  baseLegal: string;
  conteudo: string;
  client: Client;
  employee?: HrEmployee;
  provider: ProviderConfig;
}): { blob: Blob; filename: string } => {
  const esc = (s: string) =>
    s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  const htmlBody = params.conteudo
    .split('\n')
    .map((line) => (line.trim() ? `<p style="margin:0 0 8pt 0;line-height:1.45;">${esc(line)}</p>` : '<p style="margin:0 0 6pt 0;">&nbsp;</p>'))
    .join('');

  const html = `<!DOCTYPE html>
<html xmlns:o="urn:schemas-microsoft-com:office:office" xmlns:w="urn:schemas-microsoft-com:office:word" lang="pt-BR">
<head><meta charset="utf-8"><title>${esc(params.titulo)}</title></head>
<body style="font-family:Calibri,Arial,sans-serif;font-size:11pt;color:#0f172a;margin:2cm;">
  <h2 style="margin:0 0 4pt 0;color:#0b1f40;">${esc(params.titulo)}</h2>
  <p style="margin:0 0 14pt 0;font-size:9pt;color:#475569;border-bottom:1pt solid #cbd5e1;padding-bottom:6pt;">
    <strong>Empregador:</strong> ${esc(params.client.nome)} (${esc(params.client.doc || '—')}) &nbsp;|&nbsp; <strong>Base Legal:</strong> ${esc(params.baseLegal)}
  </p>
  ${htmlBody}
  <table style="width:100%;margin-top:36pt;border-collapse:collapse;">
    <tr>
      <td style="width:45%;border-top:1pt solid #334155;padding-top:4pt;font-size:9.5pt;">${esc(params.client.nome)}</td>
      <td style="width:10%;"></td>
      <td style="width:45%;border-top:1pt solid #334155;padding-top:4pt;font-size:9.5pt;">${esc(params.employee?.nome || 'Colaborador(a)')}</td>
    </tr>
  </table>
  <p style="margin-top:18pt;font-size:8.5pt;color:#64748b;">Gerado por ${esc(params.provider.nome)} em ${formatDate(todayIso())}.</p>
</body></html>`;

  const slug = params.titulo.toLowerCase().replace(/[^a-z0-9]+/g, '-').slice(0, 42);
  return {
    blob: new Blob(['\uFEFF', html], { type: 'application/msword;charset=utf-8' }),
    filename: `dp-doc-${slug}-${todayIso()}.doc`,
  };
};

// ============================================================================
// 8. RELATÓRIOS GERENCIAIS (EXCEL .XLSX + PDF EXECUTIVO)
// ============================================================================
export const exportDpManagementReportExcel = (
  state: AppState,
  clientId: string | undefined,
  competencia: string,
): { blob: Blob; filename: string } => {
  const wb = XLSX.utils.book_new();
  const clients = clientId
    ? (state.c || []).filter((c) => c.id === clientId)
    : state.c || [];
  const clientMap = new Map((state.c || []).map((c) => [c.id, c.nome]));

  const empRows = (state.hrEmployees || [])
    .filter((e) => !clientId || e.cli === clientId)
    .map((e) => ({
      Empresa: clientMap.get(e.cli) || '',
      Matricula: e.matricula || '',
      Nome: e.nome,
      CPF: e.cpf,
      Cargo: e.cargo,
      CBO: e.cbo || '',
      Contrato: HR_CONTRACT_LABELS[e.tipoContrato],
      Admissao: e.dataAdmissao,
      SalarioBase: e.salario,
      Status: e.status,
      Dependentes: e.dependentesLista?.length ?? e.dependentes ?? 0,
    }));
  XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(empRows.length ? empRows : [{ Info: 'Sem registros' }]), 'Funcionarios');

  const payrollRows = (state.hrPayrollBatches || [])
    .filter((b) => (!clientId || b.cli === clientId) && b.competencia === competencia)
    .flatMap((b) =>
      b.linhas.map((l) => ({
        Empresa: clientMap.get(b.cli) || '',
        Competencia: b.competencia,
        TipoFolha: DP_PAYROLL_BATCH_KIND_LABELS[b.tipo],
        Status: b.status,
        Colaborador: l.nome,
        CPF: l.cpf,
        SalarioBase: l.salarioBase,
        Proventos: l.totalProventos,
        SalarioFamilia: l.salarioFamiliaValor || 0,
        SalarioMaternidade: l.salarioMaternidadeValor || 0,
        Descontos: l.totalDescontos,
        INSS: l.valorInss,
        IRRF: l.valorIrrf,
        FGTS: l.valorFgts,
        Liquido: l.valorLiquido,
        INSSPatronal: l.inssPatronal,
        RATTerceiros: roundCurrency(l.ratValor + l.terceirosValor),
      })),
    );
  XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(payrollRows.length ? payrollRows : [{ Info: 'Sem folhas na competencia' }]), 'Folha');

  const guidesRows = (state.hrCharges || [])
    .filter((g) => !clientId || g.cli === clientId)
    .map((g) => ({
      Empresa: clientMap.get(g.cli) || '',
      Competencia: g.competencia,
      Guia: g.titulo,
      Orgao: g.orgao,
      Valor: g.valor,
      Vencimento: g.vencimento,
      Status: g.status,
    }));
  XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(guidesRows.length ? guidesRows : [{ Info: 'Sem guias' }]), 'Encargos');

  const auditRows = runDpComplianceAudit(state, clientId, competencia).map((f) => ({
    Severidade: f.severidade.toUpperCase(),
    Empresa: f.empresaNome,
    Categoria: f.categoria,
    Titulo: f.titulo,
    Diagnostico: f.diagnostico,
    BaseLegal: f.baseLegal,
    Sugestao: f.sugestao,
  }));
  XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(auditRows.length ? auditRows : [{ Info: 'Sem pendencias' }]), 'Auditoria');

  const out = XLSX.write(wb, { bookType: 'xlsx', type: 'array' });
  const label = clients.length === 1 ? clients[0].nome.toLowerCase().replace(/[^a-z0-9]+/g, '-') : 'carteira-apex';
  return {
    blob: new Blob([out], {
      type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    }),
    filename: `relatorio-gerencial-dp-${label}-${competencia}.xlsx`,
  };
};

export const exportDpManagementReportPdf = (
  state: AppState,
  clientId: string | undefined,
  competencia: string,
  provider: ProviderConfig,
): { blob: Blob; filename: string } => {
  const doc = new jsPDF({ unit: 'mm', format: 'a4', orientation: 'landscape' });
  const margin = 12;
  const w = 297 - margin * 2;
  const clients = clientId
    ? (state.c || []).filter((c) => c.id === clientId)
    : state.c || [];
  const scopeLabel = clients.length === 1 ? clients[0].nome : `Carteira Consolidada (${clients.length} empresas)`;

  doc.setFillColor(11, 31, 64);
  doc.roundedRect(margin, 12, w, 18, 2, 2, 'F');
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(12);
  doc.setTextColor(255, 255, 255);
  doc.text('RELATÓRIO GERENCIAL DE DEPARTAMENTO PESSOAL — APEX CONTÁBIL', margin + 4, 20);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.5);
  doc.setTextColor(219, 234, 254);
  doc.text(`${scopeLabel} · Competência ${monthLabel(competencia)} · Emissão ${formatDate(todayIso())}`, margin + 4, 26.5);

  const batches = (state.hrPayrollBatches || []).filter(
    (b) => (!clientId || b.cli === clientId) && b.competencia === competencia,
  );
  const emps = (state.hrEmployees || []).filter((e) => !clientId || e.cli === clientId);
  const activeEmps = emps.filter((e) => e.status !== 'desligado');
  const totalBruto = roundCurrency(batches.reduce((a, b) => a + b.totalProventos, 0));
  const totalLiq = roundCurrency(batches.reduce((a, b) => a + b.totalLiquido, 0));
  const totalFgts = roundCurrency(batches.reduce((a, b) => a + b.totalFgts, 0));
  const totalCusto = roundCurrency(batches.reduce((a, b) => a + b.custoTotalEmpresa, 0));
  const findings = runDpComplianceAudit(state, clientId, competencia);

  let y = 36;
  const kpis = [
    ['Colaboradores Ativos', String(activeEmps.length)],
    ['Folha Bruta (Comp.)', brl(totalBruto)],
    ['Líquido a Pagar', brl(totalLiq)],
    ['FGTS Digital', brl(totalFgts)],
    ['Custo Total Empresa', brl(totalCusto)],
    ['Alertas Auditoria', String(findings.length)],
  ];
  const kw = (w - 15) / 6;
  kpis.forEach(([lbl, val], i) => {
    const x = margin + i * (kw + 3);
    doc.setFillColor(248, 250, 252);
    doc.setDrawColor(203, 213, 225);
    doc.roundedRect(x, y, kw, 17, 1.5, 1.5, 'FD');
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.5);
    doc.setTextColor(71, 85, 105);
    doc.text(lbl, x + 3, y + 6);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(10);
    doc.setTextColor(11, 31, 64);
    doc.text(val, x + 3, y + 13.5);
  });

  y += 24;
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9.5);
  doc.setTextColor(11, 31, 64);
  doc.text('Principais Pontos de Auditoria Trabalhista Preventiva', margin, y);
  y += 5;

  doc.setFillColor(11, 31, 64);
  doc.rect(margin, y, w, 7, 'F');
  doc.setTextColor(255, 255, 255);
  doc.setFontSize(7.5);
  doc.text('Sev.', margin + 2, y + 4.8);
  doc.text('Empresa', margin + 18, y + 4.8);
  doc.text('Categoria', margin + 72, y + 4.8);
  doc.text('Diagnóstico e Recomendação', margin + 112, y + 4.8);
  y += 7;

  if (findings.length === 0) {
    doc.setFont('helvetica', 'normal');
    doc.setTextColor(15, 118, 110);
    doc.text('Nenhuma inconsistência trabalhista encontrada para o escopo e competência selecionados.', margin + 3, y + 6);
  } else {
    findings.slice(0, 14).forEach((f, idx) => {
      if (y > 184) {
        doc.addPage();
        y = 18;
      }
      if (idx % 2 === 1) {
        doc.setFillColor(248, 250, 252);
        doc.rect(margin, y, w, 7, 'F');
      }
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(7.2);
      doc.setTextColor(f.severidade === 'alta' ? 185 : 15, f.severidade === 'alta' ? 28 : 23, f.severidade === 'alta' ? 28 : 42);
      doc.text(f.severidade.toUpperCase(), margin + 2, y + 4.7);
      doc.setFont('helvetica', 'normal');
      doc.setTextColor(15, 23, 42);
      doc.text(fitPdfText(doc, f.empresaNome, 50), margin + 18, y + 4.7);
      doc.text(fitPdfText(doc, f.categoria, 36), margin + 72, y + 4.7);
      doc.text(fitPdfText(doc, `${f.titulo} — ${f.sugestao}`, w - 115), margin + 112, y + 4.7);
      doc.setDrawColor(226, 232, 240);
      doc.line(margin, y + 7, margin + w, y + 7);
      y += 7;
    });
  }

  stampPdfFooterOnAllPages(doc, provider, {
    margin,
    pageLabel: 'Página',
    fallbackLeft: `${provider.nome} · Relatório Gerencial de Departamento Pessoal`,
  });

  const label = clients.length === 1 ? clients[0].nome.toLowerCase().replace(/[^a-z0-9]+/g, '-') : 'carteira-apex';
  return {
    blob: doc.output('blob'),
    filename: `relatorio-gerencial-dp-${label}-${competencia}.pdf`,
  };
};
