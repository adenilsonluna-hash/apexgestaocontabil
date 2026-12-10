import {
  AppState,
  BookkeepingEntry,
  Client,
  ClientFinancialBill,
  ClientFinancialBillType,
} from '../types/apex';
import { buildCompanyChecklist } from './companyChecklists';
import { todayIso } from './format';

export type ClientPendencyKind =
  | 'solicitacao_contador'
  | 'documento_obrigatorio'
  | 'cadastro'
  | 'pendencia_cliente';

export interface ClientActionablePendency {
  id: string;
  clientId: string;
  kind: ClientPendencyKind;
  kindLabel: string;
  titulo: string;
  detalhe?: string;
  competencia: string;
  prazo?: string;
  solicitadoPor: string;
  isOverdue: boolean;
  docTypeId?: string;
}

export interface ClientCashFlowSummary {
  entradas: number;
  saidas: number;
  saldo: number;
  entradasEfetivadas: number;
  saidasEfetivadas: number;
  saldoEfetivado: number;
  entradasPrevistas: number;
  saidasPrevistas: number;
  saldoPrevisto: number;
  entradasCount: number;
  saidasCount: number;
  previstosCount: number;
  totalCount: number;
}

export interface ClientBillsSummary {
  totalAberto: number;
  totalVencido: number;
  totalQuitado: number;
  qtdAberto: number;
  qtdVencido: number;
  qtdQuitado: number;
  totalCount: number;
}

export const CLIENT_CASH_CATEGORIES = {
  entrada: [
    'Vendas de Produtos',
    'Prestação de Serviços',
    'Recebimento de Clientes',
    'Honorários / Mensalidades',
    'Rendimentos Financeiros',
    'Reembolsos e Estornos',
    'Aporte / Empréstimo',
    'Outras Entradas',
  ],
  saida: [
    'Fornecedores e Mercadorias',
    'Aluguel e Condomínio',
    'Energia, Água e Internet',
    'Folha e Encargos',
    'Impostos e Taxas',
    'Serviços Terceirizados',
    'Sistemas e Assinaturas',
    'Marketing e Comercial',
    'Despesas Administrativas',
    'Tarifas Bancárias e Juros',
    'Outras Saídas',
  ],
} as const;

export const CLIENT_CASH_ACCOUNTS = [
  'Caixa Interno (Espécie)',
  'Banco do Brasil',
  'Itaú Empresas',
  'Bradesco',
  'Santander',
  'Caixa Econômica',
  'Nubank PJ',
  'Banco Inter PJ',
  'Sicredi / Sicoob',
  'Mercado Pago / Stone',
  'Cartão Corporativo',
  'Outra Conta',
] as const;

export const CLIENT_COST_CENTERS = [
  'Operacional',
  'Comercial / Vendas',
  'Administrativo',
  'Financeiro',
  'RH / Pessoal',
  'Fiscal / Tributário',
  'Marketing',
  'TI / Sistemas',
  'Logística / Estoque',
  'Geral',
] as const;

export const CLIENT_RECURRENCE_OPTIONS = [
  { value: 'unico', label: 'Lançamento único' },
  { value: 'semanal', label: 'Semanal' },
  { value: 'mensal', label: 'Mensal' },
  { value: 'anual', label: 'Anual' },
] as const;

export const CLIENT_BILL_CATEGORIES: Record<ClientFinancialBillType, readonly string[]> = {
  pagar: [
    'Fornecedores',
    'Aluguel e Ocupação',
    'Energia, Água e Internet',
    'Impostos e Guias',
    'Folha e Benefícios',
    'Serviços Contratados',
    'Outras Despesas',
  ],
  receber: [
    'Vendas a Prazo',
    'Serviços Prestados',
    'Mensalidades / Contratos',
    'Parcelamentos',
    'Outras Receitas',
  ],
};

/**
 * Returns ONLY pendencies that require direct action from the client
 * (e.g. documents requested by the accountant, missing mandatory documents,
 * incomplete company registration fields, or custom items explicitly set as "aguardando_cliente").
 *
 * Strictly excludes internal office obligations (SPED, PGDAS-D, DCTFWeb, DEFIS, etc.),
 * internal balance sheet preparation, internal document verification tasks, and other companies' items.
 */
export const getClientActionablePendencies = (
  state: AppState,
  client: Client,
  refToday = todayIso(),
): ClientActionablePendency[] => {
  if (!client?.id) return [];

  const currentMonth = refToday.slice(0, 7);
  const accountantName =
    client.responsavelContabil || state.config.prest.contador || 'Contador Responsável';
  const items: ClientActionablePendency[] = [];
  const requestedDocTypeIds = new Set<string>();

  // 1. Explicit document requests sent by the accountant to this client
  (state.docRequests || [])
    .filter((req) => req.cli === client.id && req.status === 'pendente')
    .forEach((req) => {
      if (req.tipoId) requestedDocTypeIds.add(req.tipoId);
      const prazo = req.prazo || undefined;
      items.push({
        id: `req-${req.id}`,
        clientId: client.id,
        kind: 'solicitacao_contador',
        kindLabel: 'Solicitado pelo contador',
        titulo: req.titulo,
        detalhe: req.observacao?.trim() || 'Documento solicitado pelo escritório para conferência.',
        competencia: (req.criadoEm || refToday).slice(0, 7) || currentMonth,
        prazo,
        solicitadoPor: accountantName,
        isOverdue: Boolean(prazo && prazo < refToday),
        docTypeId: req.tipoId || 'outros',
      });
    });

  // 2. Client-actionable rows from the company checklist (strictly aguardando_cliente + compartilhado)
  const checklistRows = buildCompanyChecklist(state, client, refToday);
  const docPrefix = `auto-doc-${client.id}-`;

  checklistRows.forEach((row) => {
    if (row.clientId !== client.id) return;
    if (row.visibilidade !== 'compartilhado') return;
    if (row.status !== 'aguardando_cliente') return;
    // Skip docreq rows already added directly above with full metadata
    if (row.id.startsWith('auto-docreq-')) return;
    // Never leak office obligations, internal balance sheet tasks, or internal office review tasks
    if (
      row.id.startsWith('auto-obrig-') ||
      row.id.startsWith('auto-balanco-') ||
      row.id.startsWith('auto-upload-') ||
      row.id.startsWith('auto-docconf-') ||
      row.id.startsWith('auto-guia-') ||
      row.id.startsWith('auto-hr-')
    ) {
      return;
    }

    if (row.id.startsWith(docPrefix)) {
      const docTypeId = row.id.slice(docPrefix.length);
      if (requestedDocTypeIds.has(docTypeId)) return;
      items.push({
        id: row.id,
        clientId: client.id,
        kind: 'documento_obrigatorio',
        kindLabel: 'Documento pendente',
        titulo: row.descricao.replace(/^Documento obrigatório faltante:\s*/i, ''),
        detalhe: 'Envie este documento pelo portal para manter o dossiê da empresa completo.',
        competencia: row.competencia || currentMonth,
        prazo: row.prazo,
        solicitadoPor: row.responsavel || accountantName,
        isOverdue: Boolean(row.prazo && row.prazo < refToday),
        docTypeId: docTypeId || 'outros',
      });
      return;
    }

    if (row.id.startsWith(`auto-cad-${client.id}`)) {
      items.push({
        id: row.id,
        clientId: client.id,
        kind: 'cadastro',
        kindLabel: 'Cadastro da empresa',
        titulo: row.descricao,
        detalhe: 'Informe os dados pendentes ao escritório ou confira na aba Minha Empresa.',
        competencia: row.competencia || currentMonth,
        prazo: row.prazo,
        solicitadoPor: row.responsavel || accountantName,
        isOverdue: Boolean(row.prazo && row.prazo < refToday),
      });
      return;
    }

    // Custom manual checklist item explicitly marked as aguardando_cliente
    if (!row.isAutoGenerated) {
      items.push({
        id: row.id,
        clientId: client.id,
        kind: 'pendencia_cliente',
        kindLabel: 'Solicitado pelo contador',
        titulo: row.descricao,
        detalhe: row.observacao?.trim() || 'Pendência atribuída ao cliente pelo escritório.',
        competencia: row.competencia || currentMonth,
        prazo: row.prazo,
        solicitadoPor: row.responsavel || accountantName,
        isOverdue: Boolean(row.prazo && row.prazo < refToday),
        docTypeId: row.area === 'documentos' ? 'outros' : undefined,
      });
    }
  });

  const kindRank: Record<ClientPendencyKind, number> = {
    solicitacao_contador: 0,
    pendencia_cliente: 1,
    documento_obrigatorio: 2,
    cadastro: 3,
  };

  return items.sort((a, b) => {
    if (a.isOverdue !== b.isOverdue) return a.isOverdue ? -1 : 1;
    const kDiff = kindRank[a.kind] - kindRank[b.kind];
    if (kDiff !== 0) return kDiff;
    return (a.prazo || '9999-12-31').localeCompare(b.prazo || '9999-12-31');
  });
};

export interface ClientCashEntryExtraFilters {
  status?: 'todos' | 'efetivado' | 'previsto';
  conta?: string;
  search?: string;
}

/**
 * Strictly isolates cash flow entries (Entradas e Saídas) to a single company.
 */
export const filterClientCashEntries = (
  entries: BookkeepingEntry[] | undefined,
  clientId: string,
  monthPrefix?: string,
  tipo?: 'entrada' | 'saida' | 'todos',
  extra?: ClientCashEntryExtraFilters,
): BookkeepingEntry[] => {
  if (!clientId) return [];
  const normalizedSearch = (extra?.search || '').trim().toLowerCase();
  return (entries || [])
    .filter((entry) => {
      if (entry.cli !== clientId) return false;
      if (monthPrefix && !entry.data.startsWith(monthPrefix)) return false;
      if (tipo && tipo !== 'todos' && entry.tipo !== tipo) return false;
      const entryStatus = entry.status || 'efetivado';
      if (extra?.status && extra.status !== 'todos' && entryStatus !== extra.status) {
        return false;
      }
      if (extra?.conta && extra.conta !== 'todas' && (entry.conta || '') !== extra.conta) {
        return false;
      }
      if (normalizedSearch) {
        const haystack = [
          entry.descricao,
          entry.categoria,
          entry.contraparte,
          entry.contraparteDoc,
          entry.documentoRef,
          entry.conta,
          entry.centroCusto,
          entry.forma,
          entry.tags,
          entry.observacoes,
        ]
          .filter(Boolean)
          .join(' ')
          .toLowerCase();
        if (!haystack.includes(normalizedSearch)) return false;
      }
      return true;
    })
    .sort((a, b) => b.data.localeCompare(a.data));
};

export const summarizeClientCashFlow = (
  entries: BookkeepingEntry[],
): ClientCashFlowSummary => {
  let entradas = 0;
  let saidas = 0;
  let entradasEfetivadas = 0;
  let saidasEfetivadas = 0;
  let entradasPrevistas = 0;
  let saidasPrevistas = 0;
  let entradasCount = 0;
  let saidasCount = 0;
  let previstosCount = 0;

  entries.forEach((entry) => {
    const val = Number(entry.valor) || 0;
    const isPrevisto = entry.status === 'previsto';
    if (isPrevisto) previstosCount += 1;

    if (entry.tipo === 'entrada') {
      entradas += val;
      entradasCount += 1;
      if (isPrevisto) entradasPrevistas += val;
      else entradasEfetivadas += val;
    } else {
      saidas += val;
      saidasCount += 1;
      if (isPrevisto) saidasPrevistas += val;
      else saidasEfetivadas += val;
    }
  });

  return {
    entradas,
    saidas,
    saldo: entradas - saidas,
    entradasEfetivadas,
    saidasEfetivadas,
    saldoEfetivado: entradasEfetivadas - saidasEfetivadas,
    entradasPrevistas,
    saidasPrevistas,
    saldoPrevisto: entradasPrevistas - saidasPrevistas,
    entradasCount,
    saidasCount,
    previstosCount,
    totalCount: entries.length,
  };
};

/**
 * Strictly isolates Contas a Pagar / Contas a Receber bills to a single company.
 */
export const filterClientBills = (
  bills: ClientFinancialBill[] | undefined,
  clientId: string,
  tipo?: ClientFinancialBillType,
  statusFilter?: 'todos' | 'aberto' | 'vencido' | 'quitado',
  refToday = todayIso(),
): ClientFinancialBill[] => {
  if (!clientId) return [];
  return (bills || [])
    .filter((bill) => {
      if (bill.cli !== clientId) return false;
      if (tipo && bill.tipo !== tipo) return false;
      const isPaid = Boolean(bill.pagoEm);
      const isOverdue = !isPaid && bill.vencimento < refToday;
      if (statusFilter === 'aberto') return !isPaid;
      if (statusFilter === 'vencido') return isOverdue;
      if (statusFilter === 'quitado') return isPaid;
      return true;
    })
    .sort((a, b) => {
      const aPaid = Boolean(a.pagoEm);
      const bPaid = Boolean(b.pagoEm);
      if (aPaid !== bPaid) return aPaid ? 1 : -1;
      return a.vencimento.localeCompare(b.vencimento);
    });
};

export const summarizeClientBills = (
  bills: ClientFinancialBill[],
  refToday = todayIso(),
): ClientBillsSummary => {
  let totalAberto = 0;
  let totalVencido = 0;
  let totalQuitado = 0;
  let qtdAberto = 0;
  let qtdVencido = 0;
  let qtdQuitado = 0;

  bills.forEach((bill) => {
    const val = Number(bill.valor) || 0;
    if (bill.pagoEm) {
      totalQuitado += val;
      qtdQuitado += 1;
    } else {
      totalAberto += val;
      qtdAberto += 1;
      if (bill.vencimento < refToday) {
        totalVencido += val;
        qtdVencido += 1;
      }
    }
  });

  return {
    totalAberto,
    totalVencido,
    totalQuitado,
    qtdAberto,
    qtdVencido,
    qtdQuitado,
    totalCount: bills.length,
  };
};

export const buildCashEntryFromSettledBill = (
  bill: ClientFinancialBill,
  settledDate: string,
  newEntryId: string,
): BookkeepingEntry => ({
  id: newEntryId,
  cli: bill.cli,
  data: settledDate,
  tipo: bill.tipo === 'receber' ? 'entrada' : 'saida',
  categoria: bill.categoria || (bill.tipo === 'receber' ? 'Recebimento de Clientes' : 'Fornecedores e Mercadorias'),
  descricao: bill.contraparte
    ? `${bill.descricao} (${bill.contraparte})`
    : bill.descricao,
  documentoRef: bill.documentoRef,
  forma: bill.formaPagamento || 'Pix',
  valor: Number(bill.valor) || 0,
  origem: 'empresa',
  observacoes: `Baixa automática de ${bill.tipo === 'receber' ? 'Contas a Receber' : 'Contas a Pagar'}`,
});
