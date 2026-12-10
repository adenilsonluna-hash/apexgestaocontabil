import {
  AppState,
  BookkeepingEntry,
  Client,
  ClientBillSettlement,
  ClientFinancialBill,
  ClientFinancialBillType,
} from '../types/apex';
import { onlyDigits } from './brDocuments';
import { roundCurrency } from './finance';
import { todayIso, uid } from './format';
import { isSelfOfficeClient } from './selfOfficeClient';

export type UnifiedBillStatus = 'aberto' | 'parcial' | 'vencido' | 'quitado' | 'cancelado';
export type CashFlowGranularity = 'diario' | 'semanal' | 'mensal';

export interface CompanyFinancialFilters {
  startDate?: string;
  endDate?: string;
  month?: string; // YYYY-MM
  status?: 'todos' | UnifiedBillStatus;
  contraparte?: string;
  categoria?: string;
  granularity?: CashFlowGranularity;
}

export interface CashFlowProjectionBucket {
  key: string;
  label: string;
  entradasPrevistas: number;
  saidasPrevistas: number;
  entradasRealizadas: number;
  saidasRealizadas: number;
  saldoRealizadoPeriodo: number;
  saldoPrevistoPeriodo: number;
  saldoRealizadoAcumulado: number;
  saldoPrevistoAcumulado: number;
}

export interface UnifiedFinancialMovement {
  id: string;
  clientId: string;
  date: string;
  kind: 'realizado' | 'previsto';
  direction: 'entrada' | 'saida';
  source: 'caixa' | 'conta_receber' | 'conta_pagar';
  descricao: string;
  contraparte?: string;
  categoria: string;
  valor: number;
  forma?: string;
  billId?: string;
  intercompanyOpId?: string;
  statusLabel: string;
  baixadoPor?: string;
}

export interface CompanyFinancialSnapshot {
  clientId: string;
  periodStart: string;
  periodEnd: string;
  // 7 Core Cash Flow metrics (Previsto x Realizado — ZERO double-counting)
  saldoInicial: number;
  entradasPrevistas: number;
  saidasPrevistas: number;
  entradasRealizadas: number;
  saidasRealizadas: number;
  saldoPrevisto: number;
  saldoRealizado: number;
  // 12 Client Financial Dashboard indicators
  totalContasPagar: number;
  totalContasReceber: number;
  totalPago: number;
  totalRecebido: number;
  contasVencidas: number;
  contasAVencer: number;
  contasPagarVencidas: number;
  contasReceberVencidas: number;
  qtdContasPagarAbertas: number;
  qtdContasReceberAbertas: number;
  qtdVencidas: number;
  qtdAVencer: number;
  qtdParciais: number;
  qtdQuitadas: number;
  qtdIntercompany: number;
  projections: CashFlowProjectionBucket[];
  history: UnifiedFinancialMovement[];
  filteredBills: ClientFinancialBill[];
  filteredCashEntries: BookkeepingEntry[];
}

export interface IntercompanyOperationSummary {
  opId: string;
  receivableBill?: ClientFinancialBill;
  payableBill?: ClientFinancialBill;
  creditorName: string;
  debtorName: string;
  descricao: string;
  vencimento: string;
  valorReceber: number;
  valorPagar: number;
  valorRecebido: number;
  valorPago: number;
  status: 'sincronizado' | 'divergente' | 'orfao';
  detail?: string;
}

export interface FinancialAuditIssue {
  id: string;
  severity: 'alta' | 'media';
  kind:
    | 'duplicidade_conta'
    | 'duplicidade_caixa'
    | 'divergencia_interempresa'
    | 'vinculo_orfao'
    | 'saldo_inconsistente';
  clientId?: string;
  clientName?: string;
  description: string;
  relatedId?: string;
}

export interface MasterCompanyOverviewRow {
  clientId: string;
  clientName: string;
  doc: string;
  isSelfOffice: boolean;
  totalReceberAberto: number;
  totalPagarAberto: number;
  totalRecebido: number;
  totalPago: number;
  entradasRealizadas: number;
  saidasRealizadas: number;
  saldoRealizado: number;
  saldoPrevisto: number;
  vencidas: number;
  intercompanyCount: number;
}

export interface MasterFinancialAuditReport {
  companies: MasterCompanyOverviewRow[];
  intercompanyOperations: IntercompanyOperationSummary[];
  issues: FinancialAuditIssue[];
  totalsAllCompanies: {
    receberAberto: number;
    pagarAberto: number;
    saldoRealizado: number;
    saldoPrevisto: number;
    intercompanyOps: number;
  };
}

const normalizeTextKey = (raw?: string): string =>
  String(raw || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();

export const getBillSettlements = (bill: ClientFinancialBill): ClientBillSettlement[] => {
  if (bill.baixas && bill.baixas.length > 0) {
    return bill.baixas;
  }
  if (bill.pagoEm && !bill.canceladoEm) {
    return [
      {
        id: `legacy-${bill.id}`,
        data: bill.pagoEm,
        valor: roundCurrency(Number(bill.valor) || 0),
        forma: bill.formaPagamento,
        cashEntryId: bill.cashEntryId,
        baixadoPor: bill.baixadoPor,
        baixadoEmIso: bill.baixadoEmIso,
        reciboNumero: bill.reciboNumero,
      },
    ];
  }
  return [];
};

export const getBillPaidAmount = (bill: ClientFinancialBill): number => {
  if (bill.canceladoEm) return 0;
  if (bill.baixas && bill.baixas.length > 0) {
    return roundCurrency(
      bill.baixas.reduce((sum, item) => sum + (Number(item.valor) || 0), 0),
    );
  }
  if (typeof bill.valorPago === 'number' && Number.isFinite(bill.valorPago) && bill.valorPago > 0) {
    return roundCurrency(Math.min(Number(bill.valor) || 0, bill.valorPago));
  }
  if (bill.pagoEm) {
    return roundCurrency(Number(bill.valor) || 0);
  }
  return 0;
};

export const getBillRemainingAmount = (bill: ClientFinancialBill): number => {
  if (bill.canceladoEm) return 0;
  const total = roundCurrency(Number(bill.valor) || 0);
  const paid = getBillPaidAmount(bill);
  return roundCurrency(Math.max(0, total - paid));
};

export const getBillStatus = (
  bill: ClientFinancialBill,
  refToday = todayIso(),
): UnifiedBillStatus => {
  if (bill.canceladoEm) return 'cancelado';
  const remaining = getBillRemainingAmount(bill);
  const paid = getBillPaidAmount(bill);
  if (remaining <= 0.005) return 'quitado';
  if (paid > 0.005) return 'parcial';
  if (bill.vencimento && bill.vencimento < refToday) return 'vencido';
  return 'aberto';
};

/**
 * Resolves a registered counterpart company inside APEX ONLY when there is an
 * unambiguous match (explicit ID, exact CNPJ/CPF digits, or unique exact company name).
 * Returns null for external customers/suppliers not registered as companies in APEX.
 */
export const resolveRegisteredCounterpartCompany = (
  clients: readonly Client[],
  issuerClientId: string,
  lookup: {
    contraparteEmpresaId?: string;
    contraparteDoc?: string;
    contraparteNome?: string;
  },
): Client | null => {
  const candidates = clients.filter((c) => c.id !== issuerClientId && c.st !== 'inativo');

  if (lookup.contraparteEmpresaId) {
    const byId = candidates.find((c) => c.id === lookup.contraparteEmpresaId);
    if (byId) return byId;
  }

  const docDigits = onlyDigits(lookup.contraparteDoc);
  if (docDigits.length === 11 || docDigits.length === 14) {
    const byDoc = candidates.filter((c) => onlyDigits(c.doc) === docDigits);
    if (byDoc.length === 1) return byDoc[0];
  }

  const nameKey = normalizeTextKey(lookup.contraparteNome);
  if (nameKey.length >= 3) {
    const byName = candidates.filter((c) => normalizeTextKey(c.nome) === nameKey);
    if (byName.length === 1) return byName[0];
  }

  return null;
};

export const generateIntercompanyOpId = (
  existingBills: readonly ClientFinancialBill[],
  refDate = todayIso(),
): string => {
  const ym = (refDate || todayIso()).slice(0, 7).replace('-', '');
  const prefix = `IC-${ym}-`;
  let maxSeq = 0;
  for (const bill of existingBills) {
    if (bill.intercompanyOpId?.startsWith(prefix)) {
      const seq = Number.parseInt(bill.intercompanyOpId.slice(prefix.length), 10);
      if (Number.isFinite(seq) && seq > maxSeq) maxSeq = seq;
    }
  }
  return `${prefix}${String(maxSeq + 1).padStart(3, '0')}`;
};

export interface CreateUnifiedBillInput {
  cli: string;
  tipo: ClientFinancialBillType;
  descricao: string;
  valor: number;
  vencimento: string;
  categoria: string;
  contraparte?: string;
  contraparteDoc?: string;
  contraparteClienteId?: string;
  contraparteFornecedorId?: string;
  contraparteEmpresaId?: string;
  formaPagamento?: string;
  documentoRef?: string;
  observacoes?: string;
  criadoPor?: string;
  refToday?: string;
}

export interface CreateUnifiedBillResult {
  ok: true;
  primaryBill: ClientFinancialBill;
  mirroredBill: ClientFinancialBill | null;
  counterpartCompany: Client | null;
  nextBills: ClientFinancialBill[];
}

/**
 * Registers a Conta a Receber or Conta a Pagar for a company and, whenever the
 * counterpart is unambiguously another registered company in APEX, automatically
 * creates the mirrored counterpart obligation (AR <-> AP) sharing a single
 * intercompanyOpId and bidirectional link. Prevents duplicate identical bills.
 */
export const createBillWithIntercompanySync = (
  state: Pick<AppState, 'c' | 'clientFinancialBills'>,
  input: CreateUnifiedBillInput,
): CreateUnifiedBillResult | { ok: false; error: string } => {
  const today = input.refToday || todayIso();
  const existingBills = state.clientFinancialBills || [];
  const issuerCompany = state.c.find((c) => c.id === input.cli);
  if (!issuerCompany) {
    return { ok: false, error: 'Empresa emissora não encontrada no cadastro.' };
  }

  const descricao = input.descricao.trim();
  const valor = roundCurrency(Number(input.valor));
  if (!descricao) {
    return { ok: false, error: 'Informe a descrição da conta.' };
  }
  if (!Number.isFinite(valor) || valor <= 0) {
    return { ok: false, error: 'Informe um valor válido maior que zero.' };
  }
  if (!input.vencimento) {
    return { ok: false, error: 'Informe a data de vencimento.' };
  }

  const counterpartCompany = resolveRegisteredCounterpartCompany(state.c, input.cli, {
    contraparteEmpresaId: input.contraparteEmpresaId,
    contraparteDoc: input.contraparteDoc,
    contraparteNome: input.contraparte,
  });

  const resolvedCounterpartName = (
    counterpartCompany?.nome ||
    input.contraparte ||
    ''
  ).trim();
  const resolvedCounterpartDoc = (
    counterpartCompany?.doc ||
    input.contraparteDoc ||
    ''
  ).trim();

  // Duplicate guard: reject identical non-cancelled open bill with same key fields
  const duplicate = existingBills.find(
    (b) =>
      !b.canceladoEm &&
      b.cli === input.cli &&
      b.tipo === input.tipo &&
      b.vencimento === input.vencimento &&
      Math.abs(roundCurrency(b.valor) - valor) < 0.01 &&
      normalizeTextKey(b.descricao) === normalizeTextKey(descricao) &&
      normalizeTextKey(b.contraparte) === normalizeTextKey(resolvedCounterpartName) &&
      (input.documentoRef?.trim()
        ? normalizeTextKey(b.documentoRef) === normalizeTextKey(input.documentoRef)
        : !b.documentoRef),
  );
  if (duplicate) {
    return {
      ok: false,
      error:
        'Já existe um lançamento idêntico (mesma empresa, descrição, contraparte, valor e vencimento). Altere o número do documento se for uma nova cobrança.',
    };
  }

  const primaryId = uid();
  const mirroredId = counterpartCompany ? uid() : undefined;
  const intercompanyOpId = counterpartCompany
    ? generateIntercompanyOpId(existingBills, today)
    : undefined;

  const primaryBill: ClientFinancialBill = {
    id: primaryId,
    cli: input.cli,
    tipo: input.tipo,
    descricao,
    contraparte: resolvedCounterpartName || undefined,
    contraparteDoc: resolvedCounterpartDoc || undefined,
    contraparteClienteId: input.contraparteClienteId || undefined,
    contraparteFornecedorId: input.contraparteFornecedorId || undefined,
    contraparteEmpresaId: counterpartCompany?.id,
    intercompanyOpId,
    linkedBillId: mirroredId,
    categoria: input.categoria,
    valor,
    valorPago: 0,
    baixas: [],
    vencimento: input.vencimento,
    pagoEm: null,
    formaPagamento: input.formaPagamento || 'Pix',
    documentoRef: input.documentoRef?.trim() || undefined,
    observacoes: input.observacoes?.trim() || undefined,
    origem: 'empresa',
    criadoPor: input.criadoPor || issuerCompany.nome,
    atualizadoEm: today,
  };

  let mirroredBill: ClientFinancialBill | null = null;
  if (counterpartCompany && mirroredId && intercompanyOpId) {
    const mirrorTipo: ClientFinancialBillType = input.tipo === 'receber' ? 'pagar' : 'receber';
    mirroredBill = {
      id: mirroredId,
      cli: counterpartCompany.id,
      tipo: mirrorTipo,
      descricao,
      contraparte: issuerCompany.nome,
      contraparteDoc: issuerCompany.doc || undefined,
      contraparteEmpresaId: issuerCompany.id,
      intercompanyOpId,
      linkedBillId: primaryId,
      categoria: mirrorTipo === 'pagar' ? 'Fornecedores' : 'Serviços Prestados',
      valor,
      valorPago: 0,
      baixas: [],
      vencimento: input.vencimento,
      pagoEm: null,
      formaPagamento: input.formaPagamento || 'Pix',
      documentoRef: input.documentoRef?.trim() || intercompanyOpId,
      observacoes: `Integrado automaticamente com ${issuerCompany.nome} (${intercompanyOpId})`,
      origem: 'interempresa',
      criadoPor: `Integração APEX (${issuerCompany.nome})`,
      atualizadoEm: today,
    };
  }

  const nextBills = mirroredBill
    ? [primaryBill, mirroredBill, ...existingBills]
    : [primaryBill, ...existingBills];

  return {
    ok: true,
    primaryBill,
    mirroredBill,
    counterpartCompany,
    nextBills,
  };
};

export interface UpdateUnifiedBillInput {
  billId: string;
  descricao: string;
  valor: number;
  vencimento: string;
  categoria: string;
  contraparte?: string;
  contraparteDoc?: string;
  formaPagamento?: string;
  documentoRef?: string;
  observacoes?: string;
  refToday?: string;
}

/**
 * Updates an existing bill's editable details and synchronizes shared fields
 * (description, amount, due date, payment method, doc ref) onto any linked
 * intercompany counterpart without losing settlement history.
 */
export const updateBillWithIntercompanySync = (
  state: Pick<AppState, 'clientFinancialBills'>,
  input: UpdateUnifiedBillInput,
):
  | {
      ok: true;
      updatedBill: ClientFinancialBill;
      updatedCounterpartBill: ClientFinancialBill | null;
      nextBills: ClientFinancialBill[];
    }
  | { ok: false; error: string } => {
  const today = input.refToday || todayIso();
  const bills = state.clientFinancialBills || [];
  const target = bills.find((b) => b.id === input.billId);
  if (!target) {
    return { ok: false, error: 'Conta não encontrada para edição.' };
  }
  const descricao = input.descricao.trim();
  const valor = roundCurrency(Number(input.valor));
  if (!descricao) {
    return { ok: false, error: 'Informe a descrição da conta.' };
  }
  if (!Number.isFinite(valor) || valor <= 0) {
    return { ok: false, error: 'Informe um valor válido maior que zero.' };
  }
  if (!input.vencimento) {
    return { ok: false, error: 'Informe a data de vencimento.' };
  }
  const paid = getBillPaidAmount(target);
  if (paid > valor + 0.009) {
    return {
      ok: false,
      error: `O novo valor não pode ser menor que o valor já baixado (${paid.toFixed(2)}).`,
    };
  }

  const isNowFull = paid > 0 && paid >= valor - 0.005;
  const lastDate = getBillSettlements(target).map((s) => s.data).sort().pop() || null;

  const updatedBill: ClientFinancialBill = {
    ...target,
    descricao,
    valor,
    vencimento: input.vencimento,
    categoria: input.categoria || target.categoria,
    contraparte: input.contraparte !== undefined ? input.contraparte.trim() || undefined : target.contraparte,
    contraparteDoc:
      input.contraparteDoc !== undefined ? input.contraparteDoc.trim() || undefined : target.contraparteDoc,
    formaPagamento: input.formaPagamento || target.formaPagamento,
    documentoRef: input.documentoRef !== undefined ? input.documentoRef.trim() || undefined : target.documentoRef,
    observacoes: input.observacoes !== undefined ? input.observacoes.trim() || undefined : target.observacoes,
    pagoEm: isNowFull ? lastDate || target.pagoEm || today : null,
    atualizadoEm: today,
  };

  let updatedCounterpartBill: ClientFinancialBill | null = null;
  const nextBills = bills.map((b) => {
    if (b.id === updatedBill.id) return updatedBill;
    if (
      (target.linkedBillId && b.id === target.linkedBillId) ||
      (target.intercompanyOpId && b.intercompanyOpId === target.intercompanyOpId && b.id !== target.id)
    ) {
      const cpPaid = getBillPaidAmount(b);
      const cpFull = cpPaid > 0 && cpPaid >= valor - 0.005;
      const cpLastDate = getBillSettlements(b).map((s) => s.data).sort().pop() || null;
      updatedCounterpartBill = {
        ...b,
        descricao,
        valor,
        vencimento: input.vencimento,
        formaPagamento: input.formaPagamento || b.formaPagamento,
        documentoRef:
          input.documentoRef !== undefined ? input.documentoRef.trim() || b.intercompanyOpId : b.documentoRef,
        pagoEm: cpFull ? cpLastDate || b.pagoEm || today : null,
        atualizadoEm: today,
      };
      return updatedCounterpartBill;
    }
    return b;
  });

  return {
    ok: true,
    updatedBill,
    updatedCounterpartBill,
    nextBills,
  };
};

export interface SettleBillInput {
  billId: string;
  amount: number;
  settledDate: string;
  forma?: string;
  obs?: string;
  syncCashFlow?: boolean;
  reciboNumero?: string;
  reciboId?: string;
  baixadoPor?: string;
  baixadoEmIso?: string;
  refToday?: string;
}

export interface SettleBillResult {
  ok: true;
  updatedBill: ClientFinancialBill;
  updatedCounterpartBill: ClientFinancialBill | null;
  createdSettlement: ClientBillSettlement;
  createdCashEntries: BookkeepingEntry[];
  nextBills: ClientFinancialBill[];
  nextBookkeepingEntries: BookkeepingEntry[];
}

const buildRealizedCashEntryForSettlement = (
  bill: ClientFinancialBill,
  settlement: ClientBillSettlement,
  entryId: string,
): BookkeepingEntry => ({
  id: entryId,
  cli: bill.cli,
  data: settlement.data,
  competencia: settlement.data.slice(0, 7),
  status: 'efetivado',
  tipo: bill.tipo === 'receber' ? 'entrada' : 'saida',
  categoria:
    bill.categoria ||
    (bill.tipo === 'receber' ? 'Recebimento de Clientes' : 'Fornecedores e Mercadorias'),
  descricao: bill.contraparte
    ? `${bill.descricao} (${bill.contraparte})`
    : bill.descricao,
  contraparte: bill.contraparte,
  contraparteDoc: bill.contraparteDoc,
  documentoRef: settlement.reciboNumero || bill.documentoRef || bill.intercompanyOpId,
  forma: settlement.forma || bill.formaPagamento || 'Pix',
  valor: roundCurrency(settlement.valor),
  origem: 'empresa',
  billId: bill.id,
  settlementId: settlement.id,
  intercompanyOpId: bill.intercompanyOpId,
  baixadoPor: settlement.baixadoPor || bill.baixadoPor,
  baixadoEmIso: settlement.baixadoEmIso || bill.baixadoEmIso,
  observacoes:
    settlement.obs?.trim() ||
    `Liquidação ${
      roundCurrency(settlement.valor) < roundCurrency(bill.valor) ? 'parcial' : 'total'
    } de ${bill.tipo === 'receber' ? 'Contas a Receber' : 'Contas a Pagar'}${
      bill.intercompanyOpId ? ` · ${bill.intercompanyOpId}` : ''
    }${settlement.baixadoPor ? ` · Baixado por: ${settlement.baixadoPor}` : ''}`,
});

/**
 * Settles a bill (full OR partial), records ONLY the actually settled amount in
 * the Realized Cash Flow on the effective settlement date, updates remaining open
 * balance, and automatically synchronizes any linked intercompany counterpart bill
 * and its Realized Cash Flow!
 */
export const settleBillWithSync = (
  state: Pick<AppState, 'clientFinancialBills' | 'bookkeepingEntries'>,
  input: SettleBillInput,
): SettleBillResult | { ok: false; error: string } => {
  const today = input.refToday || todayIso();
  const bills = state.clientFinancialBills || [];
  const entries = state.bookkeepingEntries || [];

  const target = bills.find((b) => b.id === input.billId);
  if (!target) {
    return { ok: false, error: 'Conta não encontrada.' };
  }
  if (target.canceladoEm) {
    return { ok: false, error: 'Não é possível baixar uma conta cancelada.' };
  }
  if (!input.settledDate) {
    return { ok: false, error: 'Informe a data efetiva da movimentação.' };
  }

  const remaining = getBillRemainingAmount(target);
  if (remaining <= 0.005) {
    return { ok: false, error: 'Esta conta já está totalmente quitada.' };
  }

  const amount = roundCurrency(Number(input.amount));
  if (!Number.isFinite(amount) || amount <= 0) {
    return { ok: false, error: 'Informe um valor de baixa válido maior que zero.' };
  }
  if (amount > remaining + 0.01) {
    return {
      ok: false,
      error: `O valor informado (${amount.toFixed(2)}) excede o saldo em aberto (${remaining.toFixed(2)}).`,
    };
  }

  const effectiveAmount = roundCurrency(Math.min(amount, remaining));
  const shouldSyncCash = input.syncCashFlow !== false;
  const settlementId = uid();
  const primaryCashId = shouldSyncCash ? uid() : undefined;
  const settledBy = input.baixadoPor?.trim() || undefined;
  const settledAtIso = input.baixadoEmIso || new Date().toISOString();

  const primarySettlement: ClientBillSettlement = {
    id: settlementId,
    data: input.settledDate,
    valor: effectiveAmount,
    forma: input.forma || target.formaPagamento || 'Pix',
    obs: input.obs?.trim() || undefined,
    cashEntryId: primaryCashId,
    ...(settledBy ? { baixadoPor: settledBy } : {}),
    baixadoEmIso: settledAtIso,
    ...(input.reciboNumero ? { reciboNumero: input.reciboNumero } : {}),
  };

  const existingPrimaryBaixas = getBillSettlements(target);
  const nextPrimaryBaixas = [...existingPrimaryBaixas, primarySettlement];
  const nextPrimaryPaid = roundCurrency(
    nextPrimaryBaixas.reduce((acc, s) => acc + (Number(s.valor) || 0), 0),
  );
  const primaryFullyPaid = nextPrimaryPaid >= roundCurrency(target.valor) - 0.005;

  const updatedBill: ClientFinancialBill = {
    ...target,
    baixas: nextPrimaryBaixas,
    valorPago: nextPrimaryPaid,
    pagoEm: primaryFullyPaid ? input.settledDate : null,
    ...(settledBy ? { baixadoPor: settledBy } : {}),
    baixadoEmIso: settledAtIso,
    formaPagamento: input.forma || target.formaPagamento,
    atualizadoEm: today,
    cashEntryId: primaryCashId || target.cashEntryId,
    ...(input.reciboNumero ? { reciboNumero: input.reciboNumero } : {}),
    ...(input.reciboId ? { reciboId: input.reciboId } : {}),
  };

  const createdCashEntries: BookkeepingEntry[] = [];
  if (shouldSyncCash && primaryCashId) {
    createdCashEntries.push(
      buildRealizedCashEntryForSettlement(updatedBill, primarySettlement, primaryCashId),
    );
  }

  // Bilateral Intercompany Synchronization (Empresa B pays -> Empresa A receives, and vice versa)
  let updatedCounterpartBill: ClientFinancialBill | null = null;
  const counterpart =
    target.linkedBillId
      ? bills.find((b) => b.id === target.linkedBillId && !b.canceladoEm)
      : target.intercompanyOpId
        ? bills.find(
            (b) =>
              b.id !== target.id &&
              b.intercompanyOpId === target.intercompanyOpId &&
              !b.canceladoEm,
          )
        : undefined;

  if (counterpart) {
    const counterpartRemaining = getBillRemainingAmount(counterpart);
    const syncedAmount = roundCurrency(Math.min(effectiveAmount, counterpartRemaining));
    if (syncedAmount > 0.005) {
      // Avoid creating a manual cash entry when counterpart is an APEX ledger mirror (`led-pb-*`),
      // because APEX's Livro Caixa is authoritatively synced via `syncFinancialIntegration` (`bk-rec-*`).
      const shouldSyncCounterpartCash =
        shouldSyncCash && !counterpart.id.startsWith('led-pb-');
      const mirrorCashId = shouldSyncCounterpartCash ? uid() : undefined;
      const mirrorSettlement: ClientBillSettlement = {
        id: `ic-set-${settlementId}`,
        data: input.settledDate,
        valor: syncedAmount,
        forma: input.forma || counterpart.formaPagamento || 'Pix',
        obs: `Sincronizado automaticamente via operação interempresas ${
          counterpart.intercompanyOpId || ''
        }`.trim(),
        cashEntryId: mirrorCashId,
        syncedFromIntercompany: true,
        ...(settledBy ? { baixadoPor: settledBy } : {}),
        baixadoEmIso: settledAtIso,
        ...(input.reciboNumero ? { reciboNumero: input.reciboNumero } : {}),
      };
      const nextMirrorBaixas = [...getBillSettlements(counterpart), mirrorSettlement];
      const nextMirrorPaid = roundCurrency(
        nextMirrorBaixas.reduce((acc, s) => acc + (Number(s.valor) || 0), 0),
      );
      const mirrorFullyPaid = nextMirrorPaid >= roundCurrency(counterpart.valor) - 0.005;

      updatedCounterpartBill = {
        ...counterpart,
        baixas: nextMirrorBaixas,
        valorPago: nextMirrorPaid,
        pagoEm: mirrorFullyPaid ? input.settledDate : null,
        ...(settledBy ? { baixadoPor: settledBy } : {}),
        baixadoEmIso: settledAtIso,
        formaPagamento: input.forma || counterpart.formaPagamento,
        atualizadoEm: today,
        cashEntryId: mirrorCashId || counterpart.cashEntryId,
        ...(input.reciboNumero ? { reciboNumero: input.reciboNumero } : {}),
      };

      if (shouldSyncCounterpartCash && mirrorCashId) {
        createdCashEntries.push(
          buildRealizedCashEntryForSettlement(
            updatedCounterpartBill,
            mirrorSettlement,
            mirrorCashId,
          ),
        );
      }
    }
  }

  const nextBills = bills.map((b) => {
    if (b.id === updatedBill.id) return updatedBill;
    if (updatedCounterpartBill && b.id === updatedCounterpartBill.id) {
      return updatedCounterpartBill;
    }
    return b;
  });

  const nextBookkeepingEntries = [...createdCashEntries, ...entries];

  return {
    ok: true,
    updatedBill,
    updatedCounterpartBill,
    createdSettlement: primarySettlement,
    createdCashEntries,
    nextBills,
    nextBookkeepingEntries,
  };
};

/**
 * Reverses a specific partial/full settlement (or all settlements when settlementId
 * is omitted), removes its corresponding Realized Cash Flow entries, restores open
 * balance, and synchronizes the reversal on any linked intercompany counterpart.
 */
export const reverseBillSettlementWithSync = (
  state: Pick<AppState, 'clientFinancialBills' | 'bookkeepingEntries'>,
  opts: {
    billId: string;
    settlementId?: string;
    refToday?: string;
  },
):
  | {
      ok: true;
      updatedBill: ClientFinancialBill;
      updatedCounterpartBill: ClientFinancialBill | null;
      removedCashEntryIds: string[];
      nextBills: ClientFinancialBill[];
      nextBookkeepingEntries: BookkeepingEntry[];
    }
  | { ok: false; error: string } => {
  const today = opts.refToday || todayIso();
  const bills = state.clientFinancialBills || [];
  const entries = state.bookkeepingEntries || [];

  const target = bills.find((b) => b.id === opts.billId);
  if (!target) {
    return { ok: false, error: 'Conta não encontrada para estorno.' };
  }

  const currentBaixas = getBillSettlements(target);
  if (currentBaixas.length === 0) {
    return { ok: false, error: 'Esta conta não possui baixas registradas para estornar.' };
  }

  const removedSettlements = opts.settlementId
    ? currentBaixas.filter((s) => s.id === opts.settlementId)
    : currentBaixas;

  if (removedSettlements.length === 0) {
    return { ok: false, error: 'Liquidação informada não encontrada nesta conta.' };
  }

  const remainingPrimaryBaixas = opts.settlementId
    ? currentBaixas.filter((s) => s.id !== opts.settlementId)
    : [];

  const nextPrimaryPaid = roundCurrency(
    remainingPrimaryBaixas.reduce((acc, s) => acc + (Number(s.valor) || 0), 0),
  );
  const primaryFullyPaid = nextPrimaryPaid >= roundCurrency(target.valor) - 0.005;

  const removedCashIds = new Set<string>();
  const removedSettlementIds = new Set<string>();
  removedSettlements.forEach((s) => {
    removedSettlementIds.add(s.id);
    if (s.cashEntryId) removedCashIds.add(s.cashEntryId);
  });
  if (!opts.settlementId && target.cashEntryId) {
    removedCashIds.add(target.cashEntryId);
  }

  const updatedBill: ClientFinancialBill = {
    ...target,
    baixas: remainingPrimaryBaixas,
    valorPago: nextPrimaryPaid,
    pagoEm: primaryFullyPaid ? remainingPrimaryBaixas[remainingPrimaryBaixas.length - 1]?.data || null : null,
    cashEntryId: remainingPrimaryBaixas[remainingPrimaryBaixas.length - 1]?.cashEntryId,
    atualizadoEm: today,
  };

  // Synchronize reversal on intercompany counterpart
  let updatedCounterpartBill: ClientFinancialBill | null = null;
  const counterpart = target.linkedBillId
    ? bills.find((b) => b.id === target.linkedBillId)
    : target.intercompanyOpId
      ? bills.find((b) => b.id !== target.id && b.intercompanyOpId === target.intercompanyOpId)
      : undefined;

  if (counterpart) {
    const mirrorBaixas = getBillSettlements(counterpart);
    const mirrorRemoved = opts.settlementId
      ? mirrorBaixas.filter(
          (s) =>
            s.id === `ic-set-${opts.settlementId}` ||
            `ic-set-${s.id}` === opts.settlementId,
        )
      : mirrorBaixas;

    // Fallback: if single settlement matched by date+amount
    const effectiveMirrorRemoved =
      mirrorRemoved.length > 0
        ? mirrorRemoved
        : opts.settlementId && removedSettlements[0]
          ? mirrorBaixas.filter(
              (s) =>
                s.data === removedSettlements[0].data &&
                Math.abs(roundCurrency(s.valor) - roundCurrency(removedSettlements[0].valor)) < 0.01,
            ).slice(-1)
          : [];

    const mirrorRemovedIds = new Set(effectiveMirrorRemoved.map((s) => s.id));
    effectiveMirrorRemoved.forEach((s) => {
      removedSettlementIds.add(s.id);
      if (s.cashEntryId) removedCashIds.add(s.cashEntryId);
    });
    if (!opts.settlementId && counterpart.cashEntryId) {
      removedCashIds.add(counterpart.cashEntryId);
    }

    const nextMirrorBaixas = mirrorBaixas.filter((s) => !mirrorRemovedIds.has(s.id));
    const nextMirrorPaid = roundCurrency(
      nextMirrorBaixas.reduce((acc, s) => acc + (Number(s.valor) || 0), 0),
    );
    const mirrorFullyPaid = nextMirrorPaid >= roundCurrency(counterpart.valor) - 0.005;

    updatedCounterpartBill = {
      ...counterpart,
      baixas: nextMirrorBaixas,
      valorPago: nextMirrorPaid,
      pagoEm: mirrorFullyPaid
        ? nextMirrorBaixas[nextMirrorBaixas.length - 1]?.data || null
        : null,
      cashEntryId: nextMirrorBaixas[nextMirrorBaixas.length - 1]?.cashEntryId,
      atualizadoEm: today,
    };
  }

  const nextBills = bills.map((b) => {
    if (b.id === updatedBill.id) return updatedBill;
    if (updatedCounterpartBill && b.id === updatedCounterpartBill.id) {
      return updatedCounterpartBill;
    }
    return b;
  });

  const nextBookkeepingEntries = entries.filter((entry) => {
    if (removedCashIds.has(entry.id)) return false;
    if (entry.settlementId && removedSettlementIds.has(entry.settlementId)) return false;
    return true;
  });

  return {
    ok: true,
    updatedBill,
    updatedCounterpartBill,
    removedCashEntryIds: Array.from(removedCashIds),
    nextBills,
    nextBookkeepingEntries,
  };
};

/**
 * Cancels a bill (preserving history via soft cancellation), reverses any settled
 * cash entries automatically, and propagates cancellation to any linked intercompany
 * counterpart so AP and AR stay 100% consistent.
 */
export const cancelBillWithSync = (
  state: Pick<AppState, 'clientFinancialBills' | 'bookkeepingEntries'>,
  opts: {
    billId: string;
    reason?: string;
    refToday?: string;
  },
):
  | {
      ok: true;
      cancelledBill: ClientFinancialBill;
      cancelledCounterpartBill: ClientFinancialBill | null;
      nextBills: ClientFinancialBill[];
      nextBookkeepingEntries: BookkeepingEntry[];
    }
  | { ok: false; error: string } => {
  const today = opts.refToday || todayIso();
  let workingBills = state.clientFinancialBills || [];
  let workingEntries = state.bookkeepingEntries || [];

  const target = workingBills.find((b) => b.id === opts.billId);
  if (!target) {
    return { ok: false, error: 'Conta não encontrada para cancelamento.' };
  }
  if (target.canceladoEm) {
    return { ok: false, error: 'Esta conta já foi cancelada.' };
  }

  // First reverse any settled amounts so cash flow realized balances remain 100% accurate
  if (getBillPaidAmount(target) > 0.005) {
    const rev = reverseBillSettlementWithSync(
      { clientFinancialBills: workingBills, bookkeepingEntries: workingEntries },
      { billId: target.id, refToday: today },
    );
    if (rev.ok) {
      workingBills = rev.nextBills;
      workingEntries = rev.nextBookkeepingEntries;
    }
  }

  const reason = (opts.reason || 'Cancelamento operacional').trim();
  let cancelledBill!: ClientFinancialBill;
  let cancelledCounterpartBill: ClientFinancialBill | null = null;
  let cancelledCounterpartId: string | null = null;

  const nextBills = workingBills.map((b) => {
    if (b.id === target.id) {
      cancelledBill = {
        ...b,
        canceladoEm: today,
        motivoCancelamento: reason,
        pagoEm: null,
        valorPago: 0,
        baixas: [],
        atualizadoEm: today,
      };
      return cancelledBill;
    }
    if (
      (target.linkedBillId && b.id === target.linkedBillId) ||
      (target.intercompanyOpId && b.intercompanyOpId === target.intercompanyOpId && b.id !== target.id)
    ) {
      cancelledCounterpartId = b.id;
      cancelledCounterpartBill = {
        ...b,
        canceladoEm: today,
        motivoCancelamento: `Cancelado via sincronização interempresas: ${reason}`,
        pagoEm: null,
        valorPago: 0,
        baixas: [],
        atualizadoEm: today,
      };
      return cancelledCounterpartBill;
    }
    return b;
  });

  // Also purge any stray realized cash entries tied to cancelled bills
  const cancelledIds = new Set<string>([
    target.id,
    ...(cancelledCounterpartId ? [cancelledCounterpartId] : []),
  ]);
  const nextBookkeepingEntries = workingEntries.filter(
    (entry) => !(entry.billId && cancelledIds.has(entry.billId)),
  );

  return {
    ok: true,
    cancelledBill,
    cancelledCounterpartBill,
    nextBills,
    nextBookkeepingEntries,
  };
};

const getWeekBucketKey = (isoDate: string): { key: string; label: string } => {
  const [y, m, d] = isoDate.split('-').map(Number);
  if (!y || !m || !d) return { key: isoDate, label: isoDate };
  const date = new Date(Date.UTC(y, m - 1, d));
  const day = date.getUTCDay();
  const diffToMonday = day === 0 ? -6 : 1 - day;
  date.setUTCDate(date.getUTCDate() + diffToMonday);
  const startIso = date.toISOString().slice(0, 10);
  const endDate = new Date(date);
  endDate.setUTCDate(endDate.getUTCDate() + 6);
  const label = `${startIso.slice(8, 10)}/${startIso.slice(5, 7)} – ${endDate
    .toISOString()
    .slice(8, 10)}/${endDate.toISOString().slice(5, 7)}`;
  return { key: startIso, label };
};

const getProjectionBucket = (
  isoDate: string,
  granularity: CashFlowGranularity,
): { key: string; label: string } => {
  if (granularity === 'diario') {
    return {
      key: isoDate,
      label: `${isoDate.slice(8, 10)}/${isoDate.slice(5, 7)}`,
    };
  }
  if (granularity === 'semanal') {
    return getWeekBucketKey(isoDate);
  }
  const ym = isoDate.slice(0, 7);
  const [y, m] = ym.split('-');
  return { key: ym, label: `${m}/${y}` };
};

/**
 * Builds the complete, strictly isolated, zero-double-counting Financial & Cash Flow
 * snapshot for a single company (`clientId`), separating Forecasted (Previsto) vs
 * Realized (Realizado) and supporting daily, weekly, and monthly projections.
 */
export const buildCompanyFinancialSnapshot = (
  state: Pick<AppState, 'bookkeepingEntries' | 'clientFinancialBills'>,
  clientId: string,
  filters: CompanyFinancialFilters = {},
  refToday = todayIso(),
): CompanyFinancialSnapshot => {
  const granularity: CashFlowGranularity = filters.granularity || 'mensal';

  let periodStart = filters.startDate || '';
  let periodEnd = filters.endDate || '';
  if (filters.month && /^\d{4}-\d{2}$/.test(filters.month)) {
    periodStart = `${filters.month}-01`;
    const [y, m] = filters.month.split('-').map(Number);
    const lastDay = new Date(Date.UTC(y, m, 0)).getUTCDate();
    periodEnd = `${filters.month}-${String(lastDay).padStart(2, '0')}`;
  }

  const inPeriod = (date?: string | null): boolean => {
    if (!date) return false;
    if (periodStart && date < periodStart) return false;
    if (periodEnd && date > periodEnd) return false;
    return true;
  };

  const normalizedParty = normalizeTextKey(filters.contraparte);
  const normalizedCat = normalizeTextKey(filters.categoria);

  const matchesTextFilters = (contraparte?: string, categoria?: string): boolean => {
    if (normalizedParty && !normalizeTextKey(contraparte).includes(normalizedParty)) {
      return false;
    }
    if (normalizedCat && normalizedCat !== 'todas' && normalizeTextKey(categoria) !== normalizedCat) {
      return false;
    }
    return true;
  };

  // Strictly isolate to THIS company ONLY
  const companyCashEntries = (state.bookkeepingEntries || []).filter((e) => e.cli === clientId);
  const companyBills = (state.clientFinancialBills || []).filter((b) => b.cli === clientId);

  // 1. Saldo Inicial = sum of ALL realized entries strictly BEFORE periodStart
  let saldoInicial = 0;
  if (periodStart) {
    for (const entry of companyCashEntries) {
      if ((entry.status || 'efetivado') === 'previsto') continue;
      if (entry.data < periodStart) {
        const val = roundCurrency(Number(entry.valor) || 0);
        saldoInicial += entry.tipo === 'entrada' ? val : -val;
      }
    }
    saldoInicial = roundCurrency(saldoInicial);
  }

  // 2. Realized Cash Flow entries inside selected period
  const filteredCashEntries = companyCashEntries
    .filter((entry) => {
      if (periodStart || periodEnd) {
        if (!inPeriod(entry.data)) return false;
      }
      if (!matchesTextFilters(entry.contraparte || entry.descricao, entry.categoria)) {
        return false;
      }
      return true;
    })
    .sort((a, b) => b.data.localeCompare(a.data));

  let entradasRealizadas = 0;
  let saidasRealizadas = 0;
  let manualEntradasPrevistas = 0;
  let manualSaidasPrevistas = 0;

  const bucketMap = new Map<string, CashFlowProjectionBucket>();
  const ensureBucket = (date: string) => {
    const { key, label } = getProjectionBucket(date, granularity);
    let bucket = bucketMap.get(key);
    if (!bucket) {
      bucket = {
        key,
        label,
        entradasPrevistas: 0,
        saidasPrevistas: 0,
        entradasRealizadas: 0,
        saidasRealizadas: 0,
        saldoRealizadoPeriodo: 0,
        saldoPrevistoPeriodo: 0,
        saldoRealizadoAcumulado: 0,
        saldoPrevistoAcumulado: 0,
      };
      bucketMap.set(key, bucket);
    }
    return bucket;
  };

  const history: UnifiedFinancialMovement[] = [];

  for (const entry of filteredCashEntries) {
    const val = roundCurrency(Number(entry.valor) || 0);
    const isPrevisto = entry.status === 'previsto';
    const bucket = ensureBucket(entry.data);

    if (isPrevisto) {
      // Only include manual planned cash entries that are NOT already linked to a bill
      if (!entry.billId) {
        if (entry.tipo === 'entrada') {
          manualEntradasPrevistas += val;
          bucket.entradasPrevistas = roundCurrency(bucket.entradasPrevistas + val);
        } else {
          manualSaidasPrevistas += val;
          bucket.saidasPrevistas = roundCurrency(bucket.saidasPrevistas + val);
        }
        history.push({
          id: `cash-${entry.id}`,
          clientId,
          date: entry.data,
          kind: 'previsto',
          direction: entry.tipo,
          source: 'caixa',
          descricao: entry.descricao,
          contraparte: entry.contraparte,
          categoria: entry.categoria,
          valor: val,
          forma: entry.forma,
          intercompanyOpId: entry.intercompanyOpId,
          statusLabel: 'Previsto no Caixa',
        });
      }
    } else {
      if (entry.tipo === 'entrada') {
        entradasRealizadas += val;
        bucket.entradasRealizadas = roundCurrency(bucket.entradasRealizadas + val);
      } else {
        saidasRealizadas += val;
        bucket.saidasRealizadas = roundCurrency(bucket.saidasRealizadas + val);
      }
      history.push({
        id: `cash-${entry.id}`,
        clientId,
        date: entry.data,
        kind: 'realizado',
        direction: entry.tipo,
        source: 'caixa',
        descricao: entry.descricao,
        contraparte: entry.contraparte,
        categoria: entry.categoria,
        valor: val,
        forma: entry.forma,
        billId: entry.billId,
        intercompanyOpId: entry.intercompanyOpId,
        statusLabel: 'Realizado',
        baixadoPor: entry.baixadoPor,
      });
    }
  }

  // 3. Contas a Pagar & Contas a Receber -> Open/Remaining balances feed Forecast (Previsto) ONLY
  const filteredBills = companyBills
    .filter((bill) => {
      const status = getBillStatus(bill, refToday);
      if (filters.status && filters.status !== 'todos' && status !== filters.status) {
        return false;
      }
      if (!matchesTextFilters(bill.contraparte || bill.descricao, bill.categoria)) {
        return false;
      }
      if (periodStart || periodEnd) {
        const settlements = getBillSettlements(bill);
        const hasSettlementInPeriod = settlements.some((s) => inPeriod(s.data));
        if (!inPeriod(bill.vencimento) && !hasSettlementInPeriod) {
          return false;
        }
      }
      return true;
    })
    .sort((a, b) => a.vencimento.localeCompare(b.vencimento));

  let totalContasPagar = 0;
  let totalContasReceber = 0;
  let totalPago = 0;
  let totalRecebido = 0;
  let contasVencidas = 0;
  let contasAVencer = 0;
  let contasPagarVencidas = 0;
  let contasReceberVencidas = 0;
  let qtdContasPagarAbertas = 0;
  let qtdContasReceberAbertas = 0;
  let qtdVencidas = 0;
  let qtdAVencer = 0;
  let qtdParciais = 0;
  let qtdQuitadas = 0;
  let qtdIntercompany = 0;
  let billsEntradasPrevistas = 0;
  let billsSaidasPrevistas = 0;

  for (const bill of filteredBills) {
    if (bill.intercompanyOpId) qtdIntercompany += 1;
    const status = getBillStatus(bill, refToday);
    if (status === 'cancelado') continue;

    const remaining = getBillRemainingAmount(bill);
    const paid = getBillPaidAmount(bill);

    if (bill.tipo === 'pagar') {
      totalContasPagar += remaining;
      totalPago += paid;
      if (remaining > 0.005) qtdContasPagarAbertas += 1;
    } else {
      totalContasReceber += remaining;
      totalRecebido += paid;
      if (remaining > 0.005) qtdContasReceberAbertas += 1;
    }

    if (status === 'quitado') {
      qtdQuitadas += 1;
    } else {
      if (status === 'parcial') qtdParciais += 1;
      if (bill.vencimento < refToday) {
        contasVencidas += remaining;
        qtdVencidas += 1;
        if (bill.tipo === 'pagar') contasPagarVencidas += remaining;
        else contasReceberVencidas += remaining;
      } else {
        contasAVencer += remaining;
        qtdAVencer += 1;
      }
    }

    // Feed ONLY remaining unpaid amount into Forecasted Cash Flow (on due date), avoiding ANY double-counting
    if (remaining > 0.005 && (!(periodStart || periodEnd) || inPeriod(bill.vencimento))) {
      const bucket = ensureBucket(bill.vencimento);
      if (bill.tipo === 'receber') {
        billsEntradasPrevistas += remaining;
        bucket.entradasPrevistas = roundCurrency(bucket.entradasPrevistas + remaining);
      } else {
        billsSaidasPrevistas += remaining;
        bucket.saidasPrevistas = roundCurrency(bucket.saidasPrevistas + remaining);
      }

      history.push({
        id: `bill-open-${bill.id}`,
        clientId,
        date: bill.vencimento,
        kind: 'previsto',
        direction: bill.tipo === 'receber' ? 'entrada' : 'saida',
        source: bill.tipo === 'receber' ? 'conta_receber' : 'conta_pagar',
        descricao: bill.descricao,
        contraparte: bill.contraparte,
        categoria: bill.categoria,
        valor: remaining,
        forma: bill.formaPagamento,
        billId: bill.id,
        intercompanyOpId: bill.intercompanyOpId,
        statusLabel:
          status === 'parcial'
            ? 'Saldo Restante (Parcial)'
            : status === 'vencido'
              ? 'Previsto (Vencido)'
              : 'Previsto (Em aberto)',
      });
    }
  }

  entradasRealizadas = roundCurrency(entradasRealizadas);
  saidasRealizadas = roundCurrency(saidasRealizadas);
  const entradasPrevistas = roundCurrency(billsEntradasPrevistas + manualEntradasPrevistas);
  const saidasPrevistas = roundCurrency(billsSaidasPrevistas + manualSaidasPrevistas);

  const saldoRealizado = roundCurrency(saldoInicial + entradasRealizadas - saidasRealizadas);
  const saldoPrevisto = roundCurrency(saldoRealizado + entradasPrevistas - saidasPrevistas);

  // Build ordered projections with cumulative balances
  const sortedBuckets = Array.from(bucketMap.values()).sort((a, b) =>
    a.key.localeCompare(b.key),
  );
  let accRealizado = saldoInicial;
  let accPrevisto = saldoInicial;
  const projections = sortedBuckets.map((b) => {
    const saldoRealizadoPeriodo = roundCurrency(b.entradasRealizadas - b.saidasRealizadas);
    const saldoPrevistoPeriodo = roundCurrency(
      saldoRealizadoPeriodo + b.entradasPrevistas - b.saidasPrevistas,
    );
    accRealizado = roundCurrency(accRealizado + saldoRealizadoPeriodo);
    accPrevisto = roundCurrency(accPrevisto + saldoPrevistoPeriodo);
    return {
      ...b,
      saldoRealizadoPeriodo,
      saldoPrevistoPeriodo,
      saldoRealizadoAcumulado: accRealizado,
      saldoPrevistoAcumulado: accPrevisto,
    };
  });

  history.sort((a, b) => b.date.localeCompare(a.date));

  return {
    clientId,
    periodStart,
    periodEnd,
    saldoInicial,
    entradasPrevistas,
    saidasPrevistas,
    entradasRealizadas,
    saidasRealizadas,
    saldoPrevisto,
    saldoRealizado,
    totalContasPagar: roundCurrency(totalContasPagar),
    totalContasReceber: roundCurrency(totalContasReceber),
    totalPago: roundCurrency(totalPago),
    totalRecebido: roundCurrency(totalRecebido),
    contasVencidas: roundCurrency(contasVencidas),
    contasAVencer: roundCurrency(contasAVencer),
    contasPagarVencidas: roundCurrency(contasPagarVencidas),
    contasReceberVencidas: roundCurrency(contasReceberVencidas),
    qtdContasPagarAbertas,
    qtdContasReceberAbertas,
    qtdVencidas,
    qtdAVencer,
    qtdParciais,
    qtdQuitadas,
    qtdIntercompany,
    projections,
    history,
    filteredBills,
    filteredCashEntries,
  };
};

/**
 * Builds the Auditor Master consolidated & per-company audit report:
 * - Individualized metrics for every registered company (keeping APEX separate from clients)
 * - Bilateral intercompany AP/AR operation tracking
 * - Automated duplicate & inconsistency detection
 */
export const buildMasterFinancialAudit = (
  state: Pick<AppState, 'c' | 'bookkeepingEntries' | 'clientFinancialBills'>,
  refToday = todayIso(),
): MasterFinancialAuditReport => {
  const clients = state.c || [];
  const bills = state.clientFinancialBills || [];
  const entries = state.bookkeepingEntries || [];
  const clientsById = new Map(clients.map((c) => [c.id, c]));

  const companies: MasterCompanyOverviewRow[] = clients.map((company) => {
    const snap = buildCompanyFinancialSnapshot(state, company.id, {}, refToday);
    return {
      clientId: company.id,
      clientName: company.nome,
      doc: company.doc || '',
      isSelfOffice: isSelfOfficeClient(company),
      totalReceberAberto: snap.totalContasReceber,
      totalPagarAberto: snap.totalContasPagar,
      totalRecebido: snap.totalRecebido,
      totalPago: snap.totalPago,
      entradasRealizadas: snap.entradasRealizadas,
      saidasRealizadas: snap.saidasRealizadas,
      saldoRealizado: snap.saldoRealizado,
      saldoPrevisto: snap.saldoPrevisto,
      vencidas: snap.contasVencidas,
      intercompanyCount: snap.qtdIntercompany,
    };
  });

  // Group bilateral intercompany operations
  const opGroups = new Map<string, ClientFinancialBill[]>();
  for (const bill of bills) {
    if (!bill.intercompanyOpId) continue;
    const list = opGroups.get(bill.intercompanyOpId) || [];
    list.push(bill);
    opGroups.set(bill.intercompanyOpId, list);
  }

  const issues: FinancialAuditIssue[] = [];
  const intercompanyOperations: IntercompanyOperationSummary[] = [];

  opGroups.forEach((group, opId) => {
    const rec = group.find((b) => b.tipo === 'receber');
    const pay = group.find((b) => b.tipo === 'pagar');
    const creditorName = rec
      ? clientsById.get(rec.cli)?.nome || rec.cli
      : pay?.contraparte || 'Não identificado';
    const debtorName = pay
      ? clientsById.get(pay.cli)?.nome || pay.cli
      : rec?.contraparte || 'Não identificado';

    const valorReceber = rec ? roundCurrency(rec.valor) : 0;
    const valorPagar = pay ? roundCurrency(pay.valor) : 0;
    const valorRecebido = rec ? getBillPaidAmount(rec) : 0;
    const valorPago = pay ? getBillPaidAmount(pay) : 0;

    let status: 'sincronizado' | 'divergente' | 'orfao' = 'sincronizado';
    let detail: string | undefined;

    if (!rec || !pay) {
      status = 'orfao';
      detail = 'Falta a contrapartida espelhada (Contas a Pagar ou Contas a Receber).';
      issues.push({
        id: `ic-orphan-${opId}`,
        severity: 'alta',
        kind: 'vinculo_orfao',
        description: `Operação interempresas ${opId} sem contrapartida correspondente.`,
        relatedId: opId,
      });
    } else if (
      Boolean(rec.canceladoEm) !== Boolean(pay.canceladoEm) ||
      Math.abs(valorReceber - valorPagar) >= 0.01 ||
      Math.abs(valorRecebido - valorPago) >= 0.01
    ) {
      status = 'divergente';
      detail = 'Divergência de valor, baixa ou situação entre empresa credora e devedora.';
      issues.push({
        id: `ic-diff-${opId}`,
        severity: 'alta',
        kind: 'divergencia_interempresa',
        description: `Operação ${opId} (${creditorName} ↔ ${debtorName}) apresenta diferença entre AR e AP.`,
        relatedId: opId,
      });
    }

    intercompanyOperations.push({
      opId,
      receivableBill: rec,
      payableBill: pay,
      creditorName,
      debtorName,
      descricao: rec?.descricao || pay?.descricao || opId,
      vencimento: rec?.vencimento || pay?.vencimento || '',
      valorReceber,
      valorPagar,
      valorRecebido,
      valorPago,
      status,
      detail,
    });
  });

  // Duplicate bill detection
  const billFingerprints = new Map<string, ClientFinancialBill>();
  for (const bill of bills) {
    if (bill.canceladoEm) continue;
    if (!clientsById.has(bill.cli)) {
      issues.push({
        id: `orphan-bill-${bill.id}`,
        severity: 'media',
        kind: 'vinculo_orfao',
        clientId: bill.cli,
        description: `Conta "${bill.descricao}" vinculada a empresa inexistente (${bill.cli}).`,
        relatedId: bill.id,
      });
    }
    const fp = [
      bill.cli,
      bill.tipo,
      normalizeTextKey(bill.descricao),
      normalizeTextKey(bill.contraparte),
      bill.vencimento,
      roundCurrency(bill.valor).toFixed(2),
      normalizeTextKey(bill.documentoRef),
    ].join('|');
    const prev = billFingerprints.get(fp);
    if (prev && prev.id !== bill.id) {
      issues.push({
        id: `dup-bill-${bill.id}`,
        severity: 'media',
        kind: 'duplicidade_conta',
        clientId: bill.cli,
        clientName: clientsById.get(bill.cli)?.nome,
        description: `Possível duplicidade em Contas a ${
          bill.tipo === 'receber' ? 'Receber' : 'Pagar'
        }: "${bill.descricao}" (${bill.vencimento}).`,
        relatedId: bill.id,
      });
    } else {
      billFingerprints.set(fp, bill);
    }
  }

  // Duplicate cash entry detection for the same settlementId
  const settlementCashSeen = new Set<string>();
  for (const entry of entries) {
    if (!entry.settlementId) continue;
    const key = `${entry.cli}|${entry.settlementId}`;
    if (settlementCashSeen.has(key)) {
      issues.push({
        id: `dup-cash-${entry.id}`,
        severity: 'alta',
        kind: 'duplicidade_caixa',
        clientId: entry.cli,
        clientName: clientsById.get(entry.cli)?.nome,
        description: `Lançamento duplicado no Fluxo de Caixa para a baixa ${entry.settlementId} (${entry.descricao}).`,
        relatedId: entry.id,
      });
    } else {
      settlementCashSeen.add(key);
    }
  }

  const totalsAllCompanies = companies.reduce(
    (acc, row) => ({
      receberAberto: roundCurrency(acc.receberAberto + row.totalReceberAberto),
      pagarAberto: roundCurrency(acc.pagarAberto + row.totalPagarAberto),
      saldoRealizado: roundCurrency(acc.saldoRealizado + row.saldoRealizado),
      saldoPrevisto: roundCurrency(acc.saldoPrevisto + row.saldoPrevisto),
      intercompanyOps: intercompanyOperations.length,
    }),
    {
      receberAberto: 0,
      pagarAberto: 0,
      saldoRealizado: 0,
      saldoPrevisto: 0,
      intercompanyOps: intercompanyOperations.length,
    },
  );

  return {
    companies,
    intercompanyOperations,
    issues,
    totalsAllCompanies,
  };
};
