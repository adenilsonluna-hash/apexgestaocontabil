import {
  AppState,
  BookkeepingEntry,
  Client,
  ClientFinancialBill,
  LedgerEntry,
} from '../types/apex';
import {
  daysBetween,
  getEntryPaidAmount,
  getEntryRealizedEntries,
  getEntryRemainingAmount,
  getEntryStatus,
  roundCurrency,
} from './finance';
import { todayIso } from './format';
import { isIntercompanyEntry } from './intercompany';
import { isLedgerEntryOwnedByCompany, isLedgerEntryOwnedByOffice } from './companyScope';
import {
  SYNCED_LEDGER_PORTAL_BILL_PREFIX,
  SYNCED_PAYABLE_BK_PREFIX,
  SYNCED_PORTAL_BILL_LEDGER_PREFIX,
  SYNCED_RECEIVABLE_BK_PREFIX,
} from './receivablesSync';
import { findSelfOfficeClient, isSelfOfficeClient } from './selfOfficeClient';

export type ConsolidationPeriodPreset = 'mes' | 'trimestre' | 'ano' | 'tudo' | 'personalizado';

export interface ApexConsolidationOptions {
  period?: ConsolidationPeriodPreset;
  startDate?: string;
  endDate?: string;
  clientId?: string;
  includeIntercompanyInStatement?: boolean;
  refToday?: string;
}

export type StatementOriginLabel =
  | 'Contratos'
  | 'Financeiro'
  | 'Portal APEX'
  | 'Livro Caixa APEX'
  | 'Operação Interna';

export interface ConsolidatedStatementRow {
  id: string;
  data: string;
  vencimento: string;
  dataPagamento: string | null;
  clientId: string;
  empresaCodigo: string;
  empresaNome: string;
  descricao: string;
  categoria: string;
  tipo: 'receita' | 'despesa';
  status: 'realizado' | 'parcial' | 'aberto' | 'vencido';
  origem: StatementOriginLabel;
  forma: string;
  valorTotal: number;
  valorRealizado: number;
  valorAberto: number;
  operacaoInterna: boolean;
  saldoAcumulado: number;
}

export interface CompanyFinancialPosition {
  clientId: string;
  codigo: string;
  nome: string;
  isSelfOffice: boolean;
  status: Client['st'];
  /** Honorários mensais contratados com o escritório APEX */
  honorariosMensais: number;
  /** Relacionamento com o escritório APEX (valores devidos / pagos ao escritório) */
  recebidoPeloEscritorio: number;
  aReceberEmAberto: number;
  emAtraso: number;
  titulosAbertosCount: number;
  titulosVencidosCount: number;
  /** Financeiro próprio e isolado da empresa (Portal / Livro Caixa individual) */
  entradasProprias: number;
  saidasProprias: number;
  saldoProprio: number;
  contasReceberPropriasAberto: number;
  contasPagarPropriasAberto: number;
}

export interface DelinquentClientSummary {
  clientId: string;
  codigo: string;
  nome: string;
  valorVencido: number;
  titulosCount: number;
  maiorAtrasoDias: number;
}

export interface ApexConsolidatedFinancials {
  refToday: string;
  period: ConsolidationPeriodPreset;
  periodStart: string | null;
  periodEnd: string | null;
  periodLabel: string;
  selfOfficeClient: Client | null;

  /** Contas a Receber da APEX (honorários e serviços de clientes — sem duplicar intercompany) */
  contasAReceber: {
    totalPeriodo: number;
    recebidoPeriodo: number;
    recebidoAcumulado: number;
    emAberto: number;
    vencido: number;
    aVencer: number;
    titulosAbertosCount: number;
    titulosVencidosCount: number;
    intercompanyAberto: number;
    intercompanyRecebidoPeriodo: number;
  };

  /** Contas a Pagar da APEX (todas as despesas e obrigações do escritório vinculadas à APEX) */
  contasAPagar: {
    totalPeriodo: number;
    pagoPeriodo: number;
    pagoAcumulado: number;
    emAberto: number;
    vencido: number;
    aVencer: number;
    titulosAbertosCount: number;
    titulosVencidosCount: number;
  };

  /** Saldos Centralizados & Resultado Consolidado do Escritório */
  caixa: {
    saldoDisponivel: number;
    saldoProjetado: number;
    entradasPeriodo: number;
    saidasPeriodo: number;
    resultadoPeriodo: number;
    margemPeriodoPct: number;
    resultadoAcumulado: number;
    entradasLivroCaixaExtrasPeriodo: number;
    saidasLivroCaixaExtrasPeriodo: number;
    entradasLivroCaixaExtrasAcumulado: number;
    saidasLivroCaixaExtrasAcumulado: number;
    deduplicatedBookkeepingCount: number;
  };

  /** Inadimplência dos Clientes */
  inadimplencia: {
    total: number;
    titulosCount: number;
    clientesCount: number;
    taxaPct: number;
    rankingClientes: DelinquentClientSummary[];
  };

  /** Posição individual de cada empresa (visão administrativa APEX sem misturar dados) */
  porEmpresa: CompanyFinancialPosition[];

  /** Extrato detalhado unificado (filtrável por cliente e período) */
  extrato: ConsolidatedStatementRow[];
}

function normalizeText(raw?: string): string {
  return String(raw || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim();
}

function shiftMonthStartIso(today: string, deltaMonths: number): string {
  const [y, m] = today.slice(0, 7).split('-').map(Number);
  const d = new Date(y, m - 1 + deltaMonths, 1);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-01`;
}

function lastDayOfMonthIso(ym: string): string {
  const [y, m] = ym.split('-').map(Number);
  const d = new Date(y, m, 0);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

export function resolveConsolidationPeriodBounds(
  period: ConsolidationPeriodPreset,
  refToday: string,
  customStart?: string,
  customEnd?: string,
): { start: string | null; end: string | null; label: string } {
  const ym = refToday.slice(0, 7);
  const year = refToday.slice(0, 4);

  if (period === 'mes') {
    return {
      start: `${ym}-01`,
      end: lastDayOfMonthIso(ym),
      label: `Mês atual (${ym.split('-').reverse().join('/')})`,
    };
  }
  if (period === 'trimestre') {
    return {
      start: shiftMonthStartIso(refToday, -2),
      end: lastDayOfMonthIso(ym),
      label: 'Últimos 3 meses',
    };
  }
  if (period === 'ano') {
    return {
      start: `${year}-01-01`,
      end: `${year}-12-31`,
      label: `Ano ${year}`,
    };
  }
  if (period === 'personalizado') {
    const s = customStart?.trim() || null;
    const e = customEnd?.trim() || null;
    return {
      start: s,
      end: e,
      label: s && e ? `${s.split('-').reverse().join('/')} a ${e.split('-').reverse().join('/')}` : 'Período personalizado',
    };
  }
  return {
    start: null,
    end: null,
    label: 'Todo o período',
  };
}

function isDateInRange(iso: string | undefined | null, start: string | null, end: string | null): boolean {
  if (!iso) return !start && !end;
  const clean = String(iso).slice(0, 10);
  if (start && clean < start) return false;
  if (end && clean > end) return false;
  return true;
}

/**
 * Deduplicates manual APEX `bookkeepingEntries` against realized `state.l` entries
 * so realized cash inflows/outflows are never counted twice across modules.
 */
function filterNonDuplicatedApexBookkeeping(
  apexBookkeeping: BookkeepingEntry[],
  officeLedger: LedgerEntry[],
  apexManualBills: ClientFinancialBill[],
): { unmatched: BookkeepingEntry[]; deduplicatedCount: number } {
  type RealizedToken = {
    direction: 'entrada' | 'saida';
    date: string;
    cents: number;
    docRef: string;
    ledgerId: string;
    used: boolean;
  };

  const billCashEntryIds = new Set<string>(
    apexManualBills.map((b) => b.cashEntryId).filter((id): id is string => Boolean(id)),
  );

  const tokens: RealizedToken[] = [];
  for (const l of officeLedger) {
    const direction: 'entrada' | 'saida' = l.tipo === 'r' ? 'entrada' : 'saida';
    const docRef = normalizeText(l.rnum || l.documentoRef || '');
    for (const r of getEntryRealizedEntries(l)) {
      const cents = Math.round((Number(r.valor) || 0) * 100);
      if (cents <= 0) continue;
      tokens.push({
        direction,
        date: String(r.data || '').slice(0, 10),
        cents,
        docRef,
        ledgerId: l.id,
        used: false,
      });
    }
  }

  const unmatched: BookkeepingEntry[] = [];
  let deduplicatedCount = 0;

  for (const bk of apexBookkeeping) {
    if (bk.status === 'previsto') continue;
    // Always skip auto-synced entries (`bk-rec-*`, `bk-pay-*`) because they already represent `state.l`
    if (
      bk.id.startsWith(SYNCED_RECEIVABLE_BK_PREFIX) ||
      bk.id.startsWith(SYNCED_PAYABLE_BK_PREFIX)
    ) {
      deduplicatedCount += 1;
      continue;
    }
    // Skip cash entries created directly by settling a manual APEX Portal bill that is mirrored in `state.l` (`pb-led-*`)
    if (billCashEntryIds.has(bk.id)) {
      deduplicatedCount += 1;
      continue;
    }

    const cents = Math.round((Number(bk.valor) || 0) * 100);
    if (cents <= 0) continue;
    const bkDate = String(bk.data || '').slice(0, 10);
    const bkRef = normalizeText(bk.documentoRef || '');

    const matchIdx = tokens.findIndex((tok) => {
      if (tok.used) return false;
      if (tok.direction !== bk.tipo) return false;
      if (bkRef && tok.docRef && bkRef === tok.docRef && tok.cents === cents) return true;
      if (bkRef && bkRef === normalizeText(`fin-${tok.ledgerId.slice(-4)}`) && tok.cents === cents) {
        return true;
      }
      return tok.date === bkDate && tok.cents === cents;
    });

    if (matchIdx >= 0) {
      tokens[matchIdx].used = true;
      deduplicatedCount += 1;
    } else {
      unmatched.push(bk);
    }
  }

  return { unmatched, deduplicatedCount };
}

function classifyLedgerOrigin(entry: LedgerEntry, isInternal: boolean): StatementOriginLabel {
  if (isInternal) return 'Operação Interna';
  if (entry.id.startsWith(SYNCED_PORTAL_BILL_LEDGER_PREFIX)) return 'Portal APEX';
  if (entry.mid) return 'Contratos';
  return 'Financeiro';
}

/**
 * Authoritative, single-source-of-truth financial consolidation engine for
 * APEX Inteligência Empresarial Ltda.
 *
 * Unifies:
 * - Contas a Receber of ALL clients paying APEX (`state.l` tipo `'r'`, contracts, Portal APEX)
 * - Contas a Pagar of APEX office (`state.l` tipo `'p'` linked to APEX or unowned, Portal APEX)
 * - Non-duplicated manual Livro Caixa entries of APEX (`bookkeepingEntries` for APEX)
 *
 * Guarantees:
 * - Zero double-counting across modules or intercompany `APEX ↔ Escritório` pairs
 * - Strict company separation (external clients' own `bookkeepingEntries` / `clientFinancialBills`
 *   NEVER inflate APEX's consolidated office balances; they appear only under each company's
 *   individual position in `porEmpresa`).
 */
export function buildApexConsolidatedFinancials(
  state: AppState,
  options: ApexConsolidationOptions = {},
): ApexConsolidatedFinancials {
  const refToday = options.refToday || todayIso();
  const period = options.period || 'mes';
  const { start: periodStart, end: periodEnd, label: periodLabel } =
    resolveConsolidationPeriodBounds(period, refToday, options.startDate, options.endDate);
  const filterClientId = String(options.clientId || '').trim();

  const clients = state.c || [];
  const clientsById = new Map<string, Client>(clients.map((c) => [c.id, c]));
  const selfOfficeClient = findSelfOfficeClient(clients) || null;
  const selfId = selfOfficeClient?.id || '';

  const allLedger = state.l || [];
  const allBookkeeping = state.bookkeepingEntries || [];
  const allPortalBills = state.clientFinancialBills || [];
  const allContracts = state.m || [];

  // Office ledger entries relevant to APEX consolidation:
  // Strictly APEX-owned entries ONLY (external clients' payables and client-owned receivables NEVER enter here).
  const officeLedgerNonIntercompany = allLedger.filter((entry) => {
    if (isIntercompanyEntry(entry, clients)) return false;
    return isLedgerEntryOwnedByOffice(entry, clients);
  });

  const intercompanyReceivables = allLedger.filter(
    (entry) =>
      entry.tipo === 'r' &&
      isLedgerEntryOwnedByOffice(entry, clients) &&
      isIntercompanyEntry(entry, clients),
  );

  // Deduplicate manual APEX Livro Caixa entries against realized office ledger entries
  const apexBookkeeping = selfId ? allBookkeeping.filter((b) => b.cli === selfId) : [];
  const apexManualBills = selfId
    ? allPortalBills.filter(
        (b) => b.cli === selfId && !b.id.startsWith(SYNCED_LEDGER_PORTAL_BILL_PREFIX),
      )
    : [];
  const { unmatched: extraApexBookkeeping, deduplicatedCount } =
    filterNonDuplicatedApexBookkeeping(
      apexBookkeeping,
      officeLedgerNonIntercompany,
      apexManualBills,
    );

  // Aggregate Contas a Receber & Contas a Pagar
  let recTotalPeriodo = 0;
  let recRecebidoPeriodo = 0;
  let recRecebidoAcumulado = 0;
  let recEmAberto = 0;
  let recVencido = 0;
  let recAVencer = 0;
  let recAbertosCount = 0;
  let recVencidosCount = 0;

  let payTotalPeriodo = 0;
  let payPagoPeriodo = 0;
  let payPagoAcumulado = 0;
  let payEmAberto = 0;
  let payVencido = 0;
  let payAVencer = 0;
  let payAbertosCount = 0;
  let payVencidosCount = 0;

  const overdueByClient = new Map<
    string,
    { codigo: string; nome: string; valorVencido: number; titulosCount: number; maiorAtrasoDias: number }
  >();

  for (const entry of officeLedgerNonIntercompany) {
    const val = roundCurrency(entry.valor);
    const remaining = getEntryRemainingAmount(entry);
    const realized = getEntryRealizedEntries(entry);
    const inPeriodByDue = isDateInRange(entry.venc, periodStart, periodEnd);

    if (entry.tipo === 'r') {
      if (inPeriodByDue) {
        recTotalPeriodo = roundCurrency(recTotalPeriodo + val);
      }
      for (const r of realized) {
        const rv = roundCurrency(r.valor);
        recRecebidoAcumulado = roundCurrency(recRecebidoAcumulado + rv);
        if (isDateInRange(r.data, periodStart, periodEnd)) {
          recRecebidoPeriodo = roundCurrency(recRecebidoPeriodo + rv);
        }
      }
      if (remaining > 0) {
        recEmAberto = roundCurrency(recEmAberto + remaining);
        recAbertosCount += 1;
        if (entry.venc && entry.venc < refToday) {
          recVencido = roundCurrency(recVencido + remaining);
          recVencidosCount += 1;
          const cid = entry.cli || '__avulso__';
          const cliObj = entry.cli ? clientsById.get(entry.cli) : undefined;
          const prev = overdueByClient.get(cid) || {
            codigo: cliObj?.codigo || 'AVULSO',
            nome: cliObj?.nome || entry.avulsoPagador?.nome || 'Cliente Avulso',
            valorVencido: 0,
            titulosCount: 0,
            maiorAtrasoDias: 0,
          };
          overdueByClient.set(cid, {
            ...prev,
            valorVencido: roundCurrency(prev.valorVencido + remaining),
            titulosCount: prev.titulosCount + 1,
            maiorAtrasoDias: Math.max(prev.maiorAtrasoDias, daysBetween(entry.venc, refToday)),
          });
        } else {
          recAVencer = roundCurrency(recAVencer + remaining);
        }
      }
    } else {
      if (inPeriodByDue) {
        payTotalPeriodo = roundCurrency(payTotalPeriodo + val);
      }
      for (const r of realized) {
        const rv = roundCurrency(r.valor);
        payPagoAcumulado = roundCurrency(payPagoAcumulado + rv);
        if (isDateInRange(r.data, periodStart, periodEnd)) {
          payPagoPeriodo = roundCurrency(payPagoPeriodo + rv);
        }
      }
      if (remaining > 0) {
        payEmAberto = roundCurrency(payEmAberto + remaining);
        payAbertosCount += 1;
        if (entry.venc && entry.venc < refToday) {
          payVencido = roundCurrency(payVencido + remaining);
          payVencidosCount += 1;
        } else {
          payAVencer = roundCurrency(payAVencer + remaining);
        }
      }
    }
  }

  // Intercompany metrics (reported transparently, never inflating consolidated totals)
  let intercompanyAberto = 0;
  let intercompanyRecebidoPeriodo = 0;
  for (const entry of intercompanyReceivables) {
    const rem = getEntryRemainingAmount(entry);
    if (rem > 0) intercompanyAberto = roundCurrency(intercompanyAberto + rem);
    for (const r of getEntryRealizedEntries(entry)) {
      if (isDateInRange(r.data, periodStart, periodEnd)) {
        intercompanyRecebidoPeriodo = roundCurrency(intercompanyRecebidoPeriodo + r.valor);
      }
    }
  }

  // Include non-duplicated manual APEX Livro Caixa inflows/outflows
  let extraBkInAcumulado = 0;
  let extraBkOutAcumulado = 0;
  let extraBkInPeriodo = 0;
  let extraBkOutPeriodo = 0;

  for (const bk of extraApexBookkeeping) {
    const val = roundCurrency(bk.valor);
    const inPeriod = isDateInRange(bk.data, periodStart, periodEnd);
    if (bk.tipo === 'entrada') {
      extraBkInAcumulado = roundCurrency(extraBkInAcumulado + val);
      if (inPeriod) extraBkInPeriodo = roundCurrency(extraBkInPeriodo + val);
    } else {
      extraBkOutAcumulado = roundCurrency(extraBkOutAcumulado + val);
      if (inPeriod) extraBkOutPeriodo = roundCurrency(extraBkOutPeriodo + val);
    }
  }

  const recebidoAcumuladoTotal = roundCurrency(recRecebidoAcumulado + extraBkInAcumulado);
  const pagoAcumuladoTotal = roundCurrency(payPagoAcumulado + extraBkOutAcumulado);
  const saldoDisponivel = roundCurrency(recebidoAcumuladoTotal - pagoAcumuladoTotal);
  const saldoProjetado = roundCurrency(saldoDisponivel + recEmAberto - payEmAberto);

  const entradasPeriodo = roundCurrency(recRecebidoPeriodo + extraBkInPeriodo);
  const saidasPeriodo = roundCurrency(payPagoPeriodo + extraBkOutPeriodo);
  const resultadoPeriodo = roundCurrency(entradasPeriodo - saidasPeriodo);
  const margemPeriodoPct =
    entradasPeriodo > 0
      ? Math.round((resultadoPeriodo / entradasPeriodo) * 1000) / 10
      : 0;

  const delinquencyBase = roundCurrency(entradasPeriodo + recEmAberto);
  const inadimplenciaTaxaPct =
    delinquencyBase > 0
      ? Math.min(100, Math.round((recVencido / delinquencyBase) * 1000) / 10)
      : 0;

  const rankingClientes: DelinquentClientSummary[] = Array.from(overdueByClient.entries())
    .map(([clientId, data]) => ({ clientId, ...data }))
    .sort((a, b) => b.valorVencido - a.valorVencido);

  // Per-company individual position (Admin view — zero mixing of external companies)
  const porEmpresa: CompanyFinancialPosition[] = clients
    .map((client) => {
      const selfOffice = isSelfOfficeClient(client);
      const clientContracts = allContracts.filter(
        (m) =>
          m.cli === client.id &&
          m.status !== 'cancelado' &&
          m.status !== 'suspenso' &&
          (!m.fim || m.fim >= refToday),
      );
      const honorariosMensais = roundCurrency(
        clientContracts.reduce((sum, m) => sum + Number(m.valor || 0), 0),
      );

      // Relationship with APEX office (receivables billed BY APEX to this client — never client's own receivables)
      const clientOfficeRecs = allLedger.filter(
        (l) => l.tipo === 'r' && isLedgerEntryOwnedByOffice(l, clients) && l.cli === client.id,
      );
      let recebidoPeloEscritorio = 0;
      let aReceberEmAberto = 0;
      let emAtraso = 0;
      let titulosAbertosCount = 0;
      let titulosVencidosCount = 0;

      for (const rec of clientOfficeRecs) {
        const rem = getEntryRemainingAmount(rec);
        for (const r of getEntryRealizedEntries(rec)) {
          if (isDateInRange(r.data, periodStart, periodEnd)) {
            recebidoPeloEscritorio = roundCurrency(recebidoPeloEscritorio + r.valor);
          }
        }
        if (rem > 0) {
          aReceberEmAberto = roundCurrency(aReceberEmAberto + rem);
          titulosAbertosCount += 1;
          if (rec.venc && rec.venc < refToday) {
            emAtraso = roundCurrency(emAtraso + rem);
            titulosVencidosCount += 1;
          }
        }
      }

      // Company's own individual financial movements (strictly isolated to `client.id`)
      let entradasProprias = 0;
      let saidasProprias = 0;
      let contasReceberPropriasAberto = 0;
      let contasPagarPropriasAberto = 0;

      if (selfOffice) {
        // For APEX itself, its own financial position IS the consolidated office cash + open bills
        entradasProprias = entradasPeriodo;
        saidasProprias = saidasPeriodo;
        contasReceberPropriasAberto = recEmAberto;
        contasPagarPropriasAberto = payEmAberto;
      } else {
        const ownBk = allBookkeeping.filter(
          (b) => b.cli === client.id && b.status !== 'previsto',
        );
        for (const b of ownBk) {
          if (!isDateInRange(b.data, periodStart, periodEnd)) continue;
          const v = roundCurrency(b.valor);
          if (b.tipo === 'entrada') entradasProprias = roundCurrency(entradasProprias + v);
          else saidasProprias = roundCurrency(saidasProprias + v);
        }
        const ownBills = allPortalBills.filter(
          (b) => b.cli === client.id && !b.canceladoEm && !b.pagoEm,
        );
        for (const b of ownBills) {
          const paidAmt = b.baixas?.length
            ? b.baixas.reduce((acc, s) => acc + Number(s.valor || 0), 0)
            : Number(b.valorPago || 0);
          const v = roundCurrency(Math.max(0, Number(b.valor || 0) - paidAmt));
          if (v <= 0) continue;
          if (b.tipo === 'receber') {
            contasReceberPropriasAberto = roundCurrency(contasReceberPropriasAberto + v);
          } else {
            contasPagarPropriasAberto = roundCurrency(contasPagarPropriasAberto + v);
          }
        }
        // Also include this external company's own Contas a Pagar and Contas a Receber from state.l
        const ownLedgerEntries = allLedger.filter((l) =>
          isLedgerEntryOwnedByCompany(l, clients, client.id),
        );
        for (const l of ownLedgerEntries) {
          const rem = getEntryRemainingAmount(l);
          if (rem > 0) {
            if (l.tipo === 'r') {
              contasReceberPropriasAberto = roundCurrency(contasReceberPropriasAberto + rem);
            } else {
              contasPagarPropriasAberto = roundCurrency(contasPagarPropriasAberto + rem);
            }
          }
          for (const r of getEntryRealizedEntries(l)) {
            if (!isDateInRange(r.data, periodStart, periodEnd)) continue;
            const rv = roundCurrency(r.valor);
            if (l.tipo === 'r') {
              entradasProprias = roundCurrency(entradasProprias + rv);
            } else {
              saidasProprias = roundCurrency(saidasProprias + rv);
            }
          }
        }
      }

      return {
        clientId: client.id,
        codigo: client.codigo || '',
        nome: client.nome,
        isSelfOffice: selfOffice,
        status: client.st,
        honorariosMensais,
        recebidoPeloEscritorio,
        aReceberEmAberto,
        emAtraso,
        titulosAbertosCount,
        titulosVencidosCount,
        entradasProprias,
        saidasProprias,
        saldoProprio: roundCurrency(entradasProprias - saidasProprias),
        contasReceberPropriasAberto,
        contasPagarPropriasAberto,
      };
    })
    .sort((a, b) => {
      if (a.isSelfOffice !== b.isSelfOffice) return a.isSelfOffice ? -1 : 1;
      if (b.emAtraso !== a.emAtraso) return b.emAtraso - a.emAtraso;
      return b.honorariosMensais - a.honorariosMensais || a.nome.localeCompare(b.nome);
    });

  // Detailed Statement (Extrato Detalhado por Cliente e por Período)
  const rawStatementRows: Array<Omit<ConsolidatedStatementRow, 'saldoAcumulado'>> = [];

  const statementLedgerSource = options.includeIntercompanyInStatement
    ? allLedger.filter((entry) => isLedgerEntryOwnedByOffice(entry, clients))
    : officeLedgerNonIntercompany;

  for (const entry of statementLedgerSource) {
    const isInternal = isIntercompanyEntry(entry, clients);
    const cliObj = entry.cli ? clientsById.get(entry.cli) : undefined;
    const effectiveClientId = entry.cli || (entry.tipo === 'p' ? selfId : '');

    if (filterClientId && effectiveClientId !== filterClientId) continue;

    const realized = getEntryRealizedEntries(entry);
    const paidAmount = getEntryPaidAmount(entry);
    const remaining = getEntryRemainingAmount(entry);
    const latestPaidDate =
      realized.length > 0 ? [...realized].map((r) => r.data).sort().pop() || null : entry.pago || null;
    const effectiveDate = latestPaidDate || entry.venc;

    const matchesPeriod =
      isDateInRange(entry.venc, periodStart, periodEnd) ||
      (latestPaidDate ? isDateInRange(latestPaidDate, periodStart, periodEnd) : false);
    if (!matchesPeriod) continue;

    const st = getEntryStatus(entry, refToday);
    const mappedStatus: ConsolidatedStatementRow['status'] =
      st === 'pago'
        ? 'realizado'
        : st === 'parcial'
          ? 'parcial'
          : st === 'vencido'
            ? 'vencido'
            : 'aberto';

    const empresaNome =
      entry.tipo === 'r'
        ? entry.avulsoPagador?.nome || cliObj?.nome || 'Cliente Avulso'
        : entry.forn || cliObj?.nome || selfOfficeClient?.nome || 'APEX Escritório';

    rawStatementRows.push({
      id: entry.id,
      data: effectiveDate,
      vencimento: entry.venc,
      dataPagamento: latestPaidDate,
      clientId: effectiveClientId,
      empresaCodigo: cliObj?.codigo || (entry.tipo === 'p' ? selfOfficeClient?.codigo || '' : 'AVULSO'),
      empresaNome,
      descricao: entry.desc,
      categoria: entry.categoria || (entry.tipo === 'r' ? 'Honorários Contábeis' : 'Despesa do Escritório'),
      tipo: entry.tipo === 'r' ? 'receita' : 'despesa',
      status: mappedStatus,
      origem: classifyLedgerOrigin(entry, isInternal),
      forma: entry.forma || realized[realized.length - 1]?.forma || 'Pix',
      valorTotal: roundCurrency(entry.valor),
      valorRealizado: roundCurrency(paidAmount),
      valorAberto: roundCurrency(remaining),
      operacaoInterna: isInternal,
    });
  }

  // Include non-duplicated manual APEX Livro Caixa rows when not filtering to an external client
  if (!filterClientId || filterClientId === selfId) {
    for (const bk of extraApexBookkeeping) {
      if (!isDateInRange(bk.data, periodStart, periodEnd)) continue;
      const val = roundCurrency(bk.valor);
      rawStatementRows.push({
        id: bk.id,
        data: bk.data,
        vencimento: bk.data,
        dataPagamento: bk.data,
        clientId: selfId,
        empresaCodigo: selfOfficeClient?.codigo || 'APEX',
        empresaNome: bk.contraparte || selfOfficeClient?.nome || 'APEX Escritório',
        descricao: bk.descricao,
        categoria: bk.categoria || (bk.tipo === 'entrada' ? 'Receita Direta APEX' : 'Despesa Direta APEX'),
        tipo: bk.tipo === 'entrada' ? 'receita' : 'despesa',
        status: 'realizado',
        origem: 'Livro Caixa APEX',
        forma: bk.forma || 'Pix',
        valorTotal: val,
        valorRealizado: val,
        valorAberto: 0,
        operacaoInterna: false,
      });
    }
  }

  // Sort chronologically to compute running balance accurately, then return newest-first for UI display
  rawStatementRows.sort((a, b) => a.data.localeCompare(b.data) || a.id.localeCompare(b.id));
  let running = 0;
  const withRunning: ConsolidatedStatementRow[] = rawStatementRows.map((row) => {
    if (!row.operacaoInterna && row.valorRealizado > 0) {
      running = roundCurrency(
        running + (row.tipo === 'receita' ? row.valorRealizado : -row.valorRealizado),
      );
    }
    return {
      ...row,
      saldoAcumulado: running,
    };
  });
  withRunning.reverse();

  return {
    refToday,
    period,
    periodStart,
    periodEnd,
    periodLabel,
    selfOfficeClient,
    contasAReceber: {
      totalPeriodo: recTotalPeriodo,
      recebidoPeriodo: recRecebidoPeriodo,
      recebidoAcumulado: recRecebidoAcumulado,
      emAberto: recEmAberto,
      vencido: recVencido,
      aVencer: recAVencer,
      titulosAbertosCount: recAbertosCount,
      titulosVencidosCount: recVencidosCount,
      intercompanyAberto,
      intercompanyRecebidoPeriodo,
    },
    contasAPagar: {
      totalPeriodo: payTotalPeriodo,
      pagoPeriodo: payPagoPeriodo,
      pagoAcumulado: payPagoAcumulado,
      emAberto: payEmAberto,
      vencido: payVencido,
      aVencer: payAVencer,
      titulosAbertosCount: payAbertosCount,
      titulosVencidosCount: payVencidosCount,
    },
    caixa: {
      saldoDisponivel,
      saldoProjetado,
      entradasPeriodo,
      saidasPeriodo,
      resultadoPeriodo,
      margemPeriodoPct,
      resultadoAcumulado: saldoDisponivel,
      entradasLivroCaixaExtrasPeriodo: extraBkInPeriodo,
      saidasLivroCaixaExtrasPeriodo: extraBkOutPeriodo,
      entradasLivroCaixaExtrasAcumulado: extraBkInAcumulado,
      saidasLivroCaixaExtrasAcumulado: extraBkOutAcumulado,
      deduplicatedBookkeepingCount: deduplicatedCount,
    },
    inadimplencia: {
      total: recVencido,
      titulosCount: recVencidosCount,
      clientesCount: rankingClientes.length,
      taxaPct: inadimplenciaTaxaPct,
      rankingClientes,
    },
    porEmpresa,
    extrato: withRunning,
  };
}

/**
 * Generates an Excel-friendly UTF-8 BOM CSV export of the consolidated APEX statement.
 */
export function buildConsolidatedStatementCsv(
  rows: ConsolidatedStatementRow[],
  summary: ApexConsolidatedFinancials,
): string {
  const esc = (v: string | number | null | undefined) => {
    const s = String(v ?? '');
    if (s.includes(';') || s.includes('"') || s.includes('\n')) {
      return `"${s.replace(/"/g, '""')}"`;
    }
    return s;
  };
  const num = (v: number) => roundCurrency(v).toFixed(2).replace('.', ',');

  const lines: string[] = [
    'EXTRATO FINANCEIRO CONSOLIDADO - APEX INTELIGENCIA EMPRESARIAL LTDA',
    `Periodo;${esc(summary.periodLabel)};Data base;${summary.refToday}`,
    `Saldo Disponivel;${num(summary.caixa.saldoDisponivel)};Saldo Projetado;${num(summary.caixa.saldoProjetado)}`,
    `Contas a Receber Aberto;${num(summary.contasAReceber.emAberto)};Contas a Pagar Aberto;${num(summary.contasAPagar.emAberto)}`,
    `Entradas Periodo;${num(summary.caixa.entradasPeriodo)};Saidas Periodo;${num(summary.caixa.saidasPeriodo)};Resultado;${num(summary.caixa.resultadoPeriodo)}`,
    `Inadimplencia;${num(summary.inadimplencia.total)};Taxa (%);${summary.inadimplencia.taxaPct.toFixed(1).replace('.', ',')}%`,
    '',
    [
      'Data',
      'Vencimento',
      'Pagamento',
      'Codigo',
      'Empresa / Contraparte',
      'Descricao',
      'Categoria',
      'Tipo',
      'Status',
      'Origem',
      'Forma',
      'Valor Total (R$)',
      'Valor Realizado (R$)',
      'Valor em Aberto (R$)',
      'Saldo Acumulado (R$)',
    ].join(';'),
  ];

  for (const r of rows) {
    lines.push(
      [
        esc(r.data),
        esc(r.vencimento),
        esc(r.dataPagamento || ''),
        esc(r.empresaCodigo),
        esc(r.empresaNome),
        esc(r.descricao),
        esc(r.categoria),
        r.tipo === 'receita' ? 'Receita' : 'Despesa',
        esc(r.status),
        esc(r.origem),
        esc(r.forma),
        num(r.valorTotal),
        num(r.valorRealizado),
        num(r.valorAberto),
        num(r.saldoAcumulado),
      ].join(';'),
    );
  }

  return `\uFEFF${lines.join('\n')}`;
}
