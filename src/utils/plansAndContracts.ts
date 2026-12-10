import {
  Client,
  Contract,
  LedgerEntry,
  Plan,
  PlanAdjustmentIndex,
  PlanBillingCycle,
} from '../types/apex';
import { getClientCode } from './entityCodes';
import {
  getClientName,
  getContractExpirationInfo,
  getEntryRemainingAmount,
  roundCurrency,
  sumValues,
} from './finance';
import { dueDate, formatDate } from './format';
import { formatCsvContent } from './reports';

export const PLAN_BILLING_CYCLE_LABELS: Record<PlanBillingCycle, string> = {
  mensal: 'Mensal',
  trimestral: 'Trimestral',
  semestral: 'Semestral',
  anual: 'Anual',
};

export const PLAN_ADJUSTMENT_INDEX_LABELS: Record<PlanAdjustmentIndex, string> = {
  IPCA: 'IPCA',
  IGPM: 'IGP-M',
  INPC: 'INPC',
  'Salario Minimo': 'Salário Mínimo',
  Fixo: 'Sem reajuste (Fixo)',
};

export interface PlanServicePreview {
  headline: string;
  items: string[];
  extraCount: number;
}

/**
 * Returns a concise, differentiating service preview for a plan card
 * (1 short headline + up to `maxItems` clean bullets) so plans are easy to compare without visual clutter.
 */
export function getPlanServicePreview(plan: Plan, maxItems = 3): PlanServicePreview {
  const cleanBenefits = (plan.beneficios || [])
    .map((b) => String(b || '').trim())
    .filter(Boolean);
  const headline =
    (plan.desc && plan.desc.trim()) ||
    (plan.publicoAlvo && plan.publicoAlvo.trim()) ||
    cleanBenefits[0] ||
    'Plano contábil recorrente';
  const items = cleanBenefits.slice(0, Math.max(1, maxItems));
  const extraCount = Math.max(0, cleanBenefits.length - items.length);
  return { headline, items, extraCount };
}

export interface PerPlanMetrics {
  planId: string;
  contractsCount: number;
  mrr: number;
  mrrSharePct: number;
  minPrice: number | null;
  maxPrice: number | null;
}

export interface PlansOverviewMetrics {
  mrrTotal: number;
  arrProjected: number;
  averageTicket: number;
  activeContractsCount: number;
  suspendedContractsCount: number;
  onTimeContractsCount: number;
  overdueContractsCount: number;
  settledContractsCount: number;
  adimplenciaPct: number;
  activePlansCount: number;
  archivedPlansCount: number;
  totalTiersCount: number;
  topPlanName: string | null;
  expiringSoonCount: number;
  expiredCount: number;
  planMetrics: Record<string, PerPlanMetrics>;
}

/**
 * Computes portfolio-level and per-plan KPIs for the Planos e Contratos workspace.
 */
export function buildPlansOverviewMetrics(
  plans: Plan[],
  contracts: Contract[],
  entries: LedgerEntry[],
  today: string,
): PlansOverviewMetrics {
  const activeContracts = contracts.filter(
    (c) => c.status !== 'suspenso' && c.status !== 'cancelado',
  );
  const suspendedContractsCount = contracts.length - activeContracts.length;

  const mrrTotal = roundCurrency(sumValues(activeContracts));
  const arrProjected = roundCurrency(mrrTotal * 12);
  const averageTicket = activeContracts.length
    ? roundCurrency(mrrTotal / activeContracts.length)
    : 0;

  let onTimeContractsCount = 0;
  let overdueContractsCount = 0;
  let settledContractsCount = 0;
  let expiringSoonCount = 0;
  let expiredCount = 0;

  for (const contract of activeContracts) {
    const parcels = entries.filter((l) => l.mid === contract.id);
    const open = parcels.filter((l) => getEntryRemainingAmount(l) > 0);
    const overdue = open.filter((l) => l.venc < today);

    if (overdue.length > 0) overdueContractsCount += 1;
    else if (open.length > 0) onTimeContractsCount += 1;
    else settledContractsCount += 1;

    const exp = getContractExpirationInfo(contract, parcels, today);
    if (exp.daysRemaining !== null) {
      if (exp.daysRemaining < 0) expiredCount += 1;
      else if (exp.daysRemaining <= 30) expiringSoonCount += 1;
    }
  }

  const adimplenciaPct = activeContracts.length
    ? Math.round(
        ((activeContracts.length - overdueContractsCount) / activeContracts.length) * 100,
      )
    : 100;

  const activePlansCount = plans.filter((p) => p.status !== 'arquivado').length;
  const archivedPlansCount = plans.length - activePlansCount;
  const totalTiersCount = plans.reduce((acc, p) => acc + (p.precos?.length || 0), 0);

  const planMetrics: Record<string, PerPlanMetrics> = {};
  let topPlanName: string | null = null;
  let topPlanMrr = -1;

  for (const plan of plans) {
    const planContracts = activeContracts.filter((c) => c.pl === plan.id);
    const planMrr = roundCurrency(sumValues(planContracts));
    const prices = (plan.precos || [])
      .map((t) => Number(t.valor))
      .filter((v) => Number.isFinite(v) && v > 0);

    planMetrics[plan.id] = {
      planId: plan.id,
      contractsCount: planContracts.length,
      mrr: planMrr,
      mrrSharePct: mrrTotal > 0 ? Math.round((planMrr / mrrTotal) * 100) : 0,
      minPrice: prices.length ? Math.min(...prices) : null,
      maxPrice: prices.length ? Math.max(...prices) : null,
    };

    if (planContracts.length > 0 && planMrr > topPlanMrr) {
      topPlanMrr = planMrr;
      topPlanName = plan.nome;
    }
  }

  return {
    mrrTotal,
    arrProjected,
    averageTicket,
    activeContractsCount: activeContracts.length,
    suspendedContractsCount,
    onTimeContractsCount,
    overdueContractsCount,
    settledContractsCount,
    adimplenciaPct,
    activePlansCount,
    archivedPlansCount,
    totalTiersCount,
    topPlanName,
    expiringSoonCount,
    expiredCount,
    planMetrics,
  };
}

/**
 * Checks whether a ledger installment is an untouched future open installment
 * eligible for contract value/due-day propagation (never alters paid or partially settled rows).
 */
export function isFutureUntouchedInstallment(
  entry: LedgerEntry,
  contractId: string,
  today: string,
): boolean {
  if (entry.mid !== contractId) return false;
  if (entry.pago) return false;
  if (entry.baixas && entry.baixas.length > 0) return false;
  if (getEntryRemainingAmount(entry) <= 0) return false;
  return entry.venc >= today;
}

export interface ContractAdjustmentResult {
  updatedContract: Contract;
  updatedEntries: LedgerEntry[];
  previousValue: number;
  newValue: number;
  updatedInstallmentsCount: number;
}

/**
 * Applies a percentage adjustment (reajuste) to a contract and optionally propagates
 * the new monthly amount to untouched future open installments.
 */
export function applyContractAdjustment(
  contract: Contract,
  allEntries: LedgerEntry[],
  percent: number,
  today: string,
  updateOpenInstallments: boolean,
  nextIndex?: PlanAdjustmentIndex,
): ContractAdjustmentResult {
  const previousValue = roundCurrency(contract.valor);
  const newValue = roundCurrency(previousValue * (1 + percent / 100));

  if (!Number.isFinite(newValue) || newValue <= 0) {
    throw new Error('O percentual de reajuste resulta em um valor inválido.');
  }

  const updatedContract: Contract = {
    ...contract,
    valor: newValue,
    ultimoReajusteEm: today,
    ...(nextIndex ? { reajusteIndice: nextIndex } : {}),
  };

  let updatedInstallmentsCount = 0;
  const updatedEntries = allEntries.map((entry) => {
    if (!updateOpenInstallments) return entry;
    if (!isFutureUntouchedInstallment(entry, contract.id, today)) return entry;
    updatedInstallmentsCount += 1;
    return {
      ...entry,
      valor: newValue,
    };
  });

  return {
    updatedContract,
    updatedEntries,
    previousValue,
    newValue,
    updatedInstallmentsCount,
  };
}

export interface ContractEditPatch {
  pl: string;
  planName: string;
  valor: number;
  dia: number;
  fim?: string;
  formaPagamento?: string;
  reajusteIndice?: PlanAdjustmentIndex;
  observacoes?: string;
  status?: Contract['status'];
}

export interface ContractEditResult {
  updatedContract: Contract;
  updatedEntries: LedgerEntry[];
  updatedInstallmentsCount: number;
}

/**
 * Edits an existing contract and optionally updates untouched future open installments
 * with the new plan label, monthly value, and due day.
 */
export function applyContractEdit(
  contract: Contract,
  allEntries: LedgerEntry[],
  patch: ContractEditPatch,
  today: string,
  syncFutureInstallments: boolean,
): ContractEditResult {
  const cleanValor = roundCurrency(patch.valor);
  const cleanDia = Math.max(1, Math.min(31, Math.round(patch.dia)));
  const nextDesc = `Mensalidade – Plano ${patch.planName}`;

  const updatedContract: Contract = {
    ...contract,
    pl: patch.pl,
    desc: nextDesc,
    valor: cleanValor,
    dia: cleanDia,
    fim: patch.fim?.trim() || undefined,
    formaPagamento: patch.formaPagamento || undefined,
    reajusteIndice: patch.reajusteIndice || undefined,
    observacoes: patch.observacoes?.trim() || undefined,
    status: patch.status || 'ativo',
  };

  let updatedInstallmentsCount = 0;
  const updatedEntries = allEntries.map((entry) => {
    if (!syncFutureInstallments) return entry;
    if (!isFutureUntouchedInstallment(entry, contract.id, today)) return entry;
    const [yStr, mStr] = entry.venc.split('-');
    const year = Number(yStr);
    const monthIdx = Number(mStr) - 1;
    const nextVenc =
      Number.isFinite(year) && Number.isFinite(monthIdx) && monthIdx >= 0 && monthIdx <= 11
        ? dueDate(year, monthIdx, cleanDia)
        : entry.venc;
    const suffixMatch = entry.desc.match(/(\s+[–-]\s+\d{2}\/\d{4})$/);
    const nextEntryDesc = suffixMatch ? `${nextDesc}${suffixMatch[1]}` : entry.desc;

    updatedInstallmentsCount += 1;
    return {
      ...entry,
      desc: nextEntryDesc,
      valor: cleanValor,
      venc: nextVenc,
    };
  });

  return {
    updatedContract,
    updatedEntries,
    updatedInstallmentsCount,
  };
}

/**
 * Duplicates a Plan with fresh unique IDs for the plan and all pricing tiers.
 */
export function duplicatePlanItem(
  plan: Plan,
  newPlanId: string,
  createTierId: () => string,
): Plan {
  return {
    ...plan,
    id: newPlanId,
    nome: `${plan.nome} (Cópia)`,
    destaque: false,
    status: 'ativo',
    beneficios: plan.beneficios ? [...plan.beneficios] : [],
    precos: (plan.precos || []).map((tier) => ({
      ...tier,
      id: createTierId(),
    })),
  };
}

/**
 * Exports filtered contracts into a clean CSV report (Excel-ready with BOM).
 */
export function buildContractsCsv(
  contracts: Contract[],
  clients: Client[],
  plans: Plan[],
  entries: LedgerEntry[],
  today: string,
): string {
  const headers = [
    'Código Contrato',
    'Código Cliente',
    'Cliente',
    'Plano',
    'Valor Mensal (R$)',
    'Dia Vencimento',
    'Forma Pagamento',
    'Índice Reajuste',
    'Parcelas Pagas',
    'Total Parcelas',
    'Situação',
    'Próximo Vencimento',
    'Expira em',
    'Assinatura Digital',
  ];

  const rows: Array<Array<string | number>> = contracts.map((m) => {
    const parcels = entries.filter((l) => l.mid === m.id);
    const open = parcels
      .filter((l) => getEntryRemainingAmount(l) > 0)
      .sort((a, b) => a.venc.localeCompare(b.venc));
    const paidCount = parcels.length - open.length;
    const overdueCount = open.filter((l) => l.venc < today).length;
    const plan = plans.find((p) => p.id === m.pl);
    const exp = getContractExpirationInfo(m, parcels, today);

    const statusLabel =
      m.status === 'cancelado'
        ? 'Cancelado'
        : m.status === 'suspenso'
          ? 'Suspenso'
          : m.status === 'pendente'
            ? 'Pendente'
            : exp.expirationDate && exp.expirationDate < today
              ? 'Vencido'
              : overdueCount > 0
                ? `${overdueCount} parcela(s) em atraso`
                : open.length > 0
                  ? 'Ativo · Em dia'
                  : 'Ativo · Quitado';

    const sigLabel =
      m.assinaturaDigital?.status === 'assinado'
        ? `Assinado (${m.assinaturaDigital.protocolo})`
        : m.assinaturaDigital?.status === 'pendente_assinatura'
          ? `Solicitada (${m.assinaturaDigital.protocolo})`
          : 'Pendente';

    return [
      m.codigo || '—',
      getClientCode(clients, m.cli) || '—',
      getClientName(clients, m.cli),
      plan?.nome || '—',
      roundCurrency(m.valor).toFixed(2).replace('.', ','),
      m.dia,
      m.formaPagamento || '—',
      m.reajusteIndice ? PLAN_ADJUSTMENT_INDEX_LABELS[m.reajusteIndice] : '—',
      paidCount,
      parcels.length,
      statusLabel,
      open[0] ? formatDate(open[0].venc) : 'Quitado',
      exp.expirationDate ? formatDate(exp.expirationDate) : '—',
      sigLabel,
    ];
  });

  return formatCsvContent(headers, rows);
}
