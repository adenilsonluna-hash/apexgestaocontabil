import {
  Client,
  ClientBillSettlement,
  ClientFinancialBill,
  ClientFinancialBillType,
} from '../types/apex';
import { formatDate } from './format';
import { SYNCED_APEX_RECEIVABLE_CLIENT_PAYABLE_PREFIX } from './receivablesSync';
import { getBillSettlements } from './unifiedFinancialEngine';

export type ClientSettlementOrigin = 'contrato_apex' | 'interempresa' | 'empresa';

export interface ClientSettlementAuditRecord {
  id: string;
  billId: string;
  settlementId: string;
  clientId: string;
  tipo: ClientFinancialBillType;
  descricao: string;
  contraparte: string;
  categoria: string;
  valorBaixado: number;
  valorOriginal: number;
  isParcial: boolean;
  dataBaixa: string;
  baixadoEmIso?: string;
  baixadoPor: string;
  formaPagamento: string;
  reciboNumero?: string;
  observacoes?: string;
  origem: ClientSettlementOrigin;
  intercompanyOpId?: string;
  sortTimestamp: number;
  bill: ClientFinancialBill;
  settlement: ClientBillSettlement;
}

export interface ClientSettlementAuditFilter {
  tipo?: 'todos' | ClientFinancialBillType;
  usuario?: string;
  search?: string;
}

export interface ClientSettlementAuditSummary {
  totalCount: number;
  pagarCount: number;
  pagarTotal: number;
  receberCount: number;
  receberTotal: number;
  totalValor: number;
  usuarios: string[];
}

export function formatSettlementTimestampBr(
  baixadoEmIso?: string,
  fallbackDateIso?: string,
): string {
  const rawIso = (baixadoEmIso || '').trim();
  if (rawIso) {
    const parsed = new Date(rawIso);
    if (!Number.isNaN(parsed.getTime())) {
      const dd = String(parsed.getDate()).padStart(2, '0');
      const mm = String(parsed.getMonth() + 1).padStart(2, '0');
      const yyyy = parsed.getFullYear();
      const hh = String(parsed.getHours()).padStart(2, '0');
      const min = String(parsed.getMinutes()).padStart(2, '0');
      return `${dd}/${mm}/${yyyy} às ${hh}:${min}`;
    }
  }
  const fallback = (fallbackDateIso || '').trim();
  if (fallback) {
    return formatDate(fallback);
  }
  return '—';
}

function resolveSettlementOrigin(bill: ClientFinancialBill): ClientSettlementOrigin {
  if (bill.id.startsWith(SYNCED_APEX_RECEIVABLE_CLIENT_PAYABLE_PREFIX)) {
    return 'contrato_apex';
  }
  if (bill.intercompanyOpId || bill.origem === 'interempresa') {
    return 'interempresa';
  }
  return 'empresa';
}

function resolveSortTimestamp(baixadoEmIso?: string, dataBaixa?: string): number {
  if (baixadoEmIso) {
    const ts = Date.parse(baixadoEmIso);
    if (!Number.isNaN(ts)) return ts;
  }
  if (dataBaixa && /^\d{4}-\d{2}-\d{2}$/.test(dataBaixa)) {
    const ts = Date.parse(`${dataBaixa}T12:00:00.000Z`);
    if (!Number.isNaN(ts)) return ts;
  }
  return 0;
}

/**
 * Builds the detailed, strictly company-scoped audit trail of every settled
 * Payable (Conta a Pagar) and Receivable (Conta a Receber) for a client company.
 * Handles both multi-settlement `baixas[]` records and legacy settled bills.
 */
export function buildClientSettlementAuditRecords(
  bills: ClientFinancialBill[] | undefined,
  clientId: string,
  opts?: { tipo?: ClientFinancialBillType },
): ClientSettlementAuditRecord[] {
  if (!clientId || !Array.isArray(bills) || bills.length === 0) return [];

  const records: ClientSettlementAuditRecord[] = [];

  for (const bill of bills) {
    if (bill.cli !== clientId || bill.canceladoEm) continue;
    if (opts?.tipo && bill.tipo !== opts.tipo) continue;

    const settlements = getBillSettlements(bill);
    if (settlements.length === 0) continue;

    const origem = resolveSettlementOrigin(bill);
    const contraparte =
      bill.contraparte?.trim() ||
      (bill.tipo === 'pagar' ? 'Fornecedor / Beneficiário' : 'Cliente / Pagador');

    for (const settlement of settlements) {
      if (!(settlement.valor > 0)) continue;
      const baixadoPor =
        (settlement.baixadoPor || bill.baixadoPor || '').trim() ||
        'Usuário não identificado';
      const baixadoEmIso = settlement.baixadoEmIso || bill.baixadoEmIso;
      const dataBaixa = settlement.data || bill.pagoEm || '';
      const formaPagamento =
        (settlement.forma || bill.formaPagamento || '').trim() || 'Não informada';
      const reciboNumero =
        (settlement.reciboNumero || bill.reciboNumero || '').trim() || undefined;
      const observacoes =
        (settlement.obs || bill.observacoes || '').trim() || undefined;

      records.push({
        id: `${bill.id}::${settlement.id}`,
        billId: bill.id,
        settlementId: settlement.id,
        clientId: bill.cli,
        tipo: bill.tipo,
        descricao: bill.descricao,
        contraparte,
        categoria: bill.categoria || 'Geral',
        valorBaixado: Number(settlement.valor.toFixed(2)),
        valorOriginal: Number(bill.valor.toFixed(2)),
        isParcial: settlement.valor < bill.valor - 0.009,
        dataBaixa,
        baixadoEmIso,
        baixadoPor,
        formaPagamento,
        reciboNumero,
        observacoes,
        origem,
        intercompanyOpId: bill.intercompanyOpId,
        sortTimestamp: resolveSortTimestamp(baixadoEmIso, dataBaixa),
        bill,
        settlement,
      });
    }
  }

  return records.sort((a, b) => {
    if (b.sortTimestamp !== a.sortTimestamp) return b.sortTimestamp - a.sortTimestamp;
    return b.dataBaixa.localeCompare(a.dataBaixa);
  });
}

export function filterClientSettlementAuditRecords(
  records: ClientSettlementAuditRecord[],
  filter: ClientSettlementAuditFilter,
): ClientSettlementAuditRecord[] {
  const tipo = filter.tipo || 'todos';
  const usuario = (filter.usuario || '').trim().toLowerCase();
  const q = (filter.search || '').trim().toLowerCase();

  return records.filter((rec) => {
    if (tipo !== 'todos' && rec.tipo !== tipo) return false;
    if (usuario && usuario !== 'todos' && rec.baixadoPor.toLowerCase() !== usuario) {
      return false;
    }
    if (q) {
      const hay = [
        rec.descricao,
        rec.contraparte,
        rec.baixadoPor,
        rec.formaPagamento,
        rec.reciboNumero || '',
        rec.categoria,
        rec.intercompanyOpId || '',
      ]
        .join(' ')
        .toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });
}

export function summarizeClientSettlementAudit(
  records: ClientSettlementAuditRecord[],
): ClientSettlementAuditSummary {
  let pagarCount = 0;
  let pagarTotal = 0;
  let receberCount = 0;
  let receberTotal = 0;
  const userSet = new Set<string>();

  for (const rec of records) {
    if (rec.tipo === 'pagar') {
      pagarCount += 1;
      pagarTotal += rec.valorBaixado;
    } else {
      receberCount += 1;
      receberTotal += rec.valorBaixado;
    }
    if (rec.baixadoPor) {
      userSet.add(rec.baixadoPor);
    }
  }

  return {
    totalCount: records.length,
    pagarCount,
    pagarTotal: Number(pagarTotal.toFixed(2)),
    receberCount,
    receberTotal: Number(receberTotal.toFixed(2)),
    totalValor: Number((pagarTotal + receberTotal).toFixed(2)),
    usuarios: Array.from(userSet).sort((a, b) => a.localeCompare(b, 'pt-BR')),
  };
}

/**
 * Resolves the best non-empty display name for the user who performed a settlement
 * in the Client Area / Portal, preferring the authenticated user label over the company name.
 */
export function resolvePortalSettlementActor(
  actorName?: string,
  client?: Pick<Client, 'nome'> | null,
): string {
  const clean = (actorName || '').trim();
  if (clean) return clean;
  const companyName = (client?.nome || '').trim();
  if (companyName) return `${companyName} (Portal)`;
  return 'Usuário Autenticado';
}
