import {
  AppConfig,
  AppState,
  Client,
  Contract,
  DocumentItem,
  DocumentType,
  LedgerEntry,
  PartialSettlement,
  Plan,
  PortalPermissions,
  ProviderConfig,
  RecurringTask,
  StaffPermissions,
  UserRole,
} from '../types/apex.js';
import { isDocumentVisibleToClient } from './governancePermissions.js';
import { createDefaultAccountantSeed } from './accountants.js';
import {
  createSeededJournalEntries,
  DEFAULT_CHART_OF_ACCOUNTS,
} from './accounting.js';
import { DEFAULT_APEX_LOGO_PATH, DEFAULT_APEX_SLOGAN, DEFAULT_APEX_TITLE } from './brandMedia.js';
import { createSeedNotificationHistory } from './alertReminders.js';
import { createSeedAuditEvents } from './auditAnalytics.js';
import { DEFAULT_PDF_FOOTER } from './pdfFooter.js';
import {
  buildContractDocument,
  createDefaultContractFormData,
} from './contractTemplates.js';
import { createSeededQuotes } from './quotes.js';
import { buildSelfOfficeClientFromProvider, SELF_OFFICE_CLIENT_ID } from './selfOfficeClient.js';
import { isIntercompanyEntry } from './intercompany.js';
import {
  createSampleFiscalXmlFiles,
  parseFiscalXmlContent,
} from './fiscalXml.js';
import { createSeededRadarConsumptionLogs } from './radarNiches.js';
import { buildDefaultDemoCompanyCustomers } from './companyCustomers.js';
import {
  dueDate,
  formatDate,
  iso,
  lastMonths,
  monthLabel,
  monthsBetween,
  offsetIso,
  todayIso,
  uid,
} from './format.js';

export const ROLE_LEVELS: Record<UserRole, number> = {
  comum: 0,
  basico: 0,
  funcionario: 1,
  rh: 1,
  financeiro: 2,
  contador: 3,
  admin: 4,
  auditor: 5,
};

export const ROLE_LABELS: Record<UserRole, string> = {
  comum: 'Básico / Consulta',
  basico: 'Básico / Consulta',
  funcionario: 'Funcionário / Operacional',
  rh: 'Analista de Pessoal / DP',
  financeiro: 'Financeiro / Cobrança',
  contador: 'Contador Responsável',
  admin: 'Administrador',
  auditor: 'Auditor (Master)',
};

export const STAFF_PERMISSION_LIST: Array<[keyof StaffPermissions, string, string]> = [
  ['consultar', 'Consultar', 'Visualizar painel, carteira e saldos'],
  ['editar', 'Lançar Fin.', 'Criar e editar contas a receber e a pagar'],
  ['baixar', 'Baixas/Recibos', 'Registrar quitações, parciais e emitir recibos'],
  ['gerenciarClientes', 'Clientes', 'Cadastrar e editar empresas e tarefas recorrentes'],
  ['escrituracaoFiscal', 'Fiscal/Contábil', 'Notas XML, apuração, agenda de impostos e escrituração'],
  ['gerenciarContratos', 'Contratos', 'Planos, mensalidades e contratos societários'],
  ['gerenciarDocumentos', 'Docs/Guias', 'Área do cliente, documentos e guias fiscais'],
  ['gerenciarRh', 'Pessoal / Folha', 'Admissões, rescisões, colaboradores e holerites'],
  ['gerenciarPortal', 'Portal', 'Aprovar links e permissões do portal do cliente'],
  ['verRelatorios', 'Relatórios', 'Visualizar e exportar relatórios em PDF e CSV'],
  ['verAuditoria', 'Auditoria', 'Consultar trilha de auditoria e rastreabilidade'],
  ['assinarDocumentos', 'Assinar CRC', 'Assinar recibos, contratos e relatórios como contador'],
  ['excluir', 'Excluir', 'Remover títulos, clientes, lançamentos e docs'],
  ['gerenciarUsuarios', 'Usuários', 'Cadastrar usuários e atribuir permissões'],
  ['configurarSistema', 'Configurações', 'Escritório, Drive, impostos padrão e backup'],
];

const BASE_FALSE: StaffPermissions = {
  consultar: false,
  editar: false,
  baixar: false,
  excluir: false,
  gerenciarClientes: false,
  escrituracaoFiscal: false,
  gerenciarContratos: false,
  gerenciarDocumentos: false,
  gerenciarRh: false,
  gerenciarPortal: false,
  verRelatorios: false,
  verAuditoria: false,
  assinarDocumentos: false,
  gerenciarUsuarios: false,
  configurarSistema: false,
};

export const DEFAULT_STAFF_PERMISSIONS: Record<UserRole, StaffPermissions> = {
  comum: {
    ...BASE_FALSE,
    consultar: true,
  },
  basico: {
    ...BASE_FALSE,
    consultar: true,
  },
  funcionario: {
    ...BASE_FALSE,
    consultar: true,
    editar: true,
    baixar: true,
    gerenciarClientes: true,
    escrituracaoFiscal: true,
    gerenciarDocumentos: true,
  },
  rh: {
    ...BASE_FALSE,
    consultar: true,
    gerenciarDocumentos: true,
    gerenciarRh: true,
  },
  financeiro: {
    ...BASE_FALSE,
    consultar: true,
    editar: true,
    baixar: true,
    gerenciarClientes: true,
    gerenciarContratos: true,
    verRelatorios: true,
  },
  contador: {
    ...BASE_FALSE,
    consultar: true,
    editar: true,
    baixar: true,
    gerenciarClientes: true,
    escrituracaoFiscal: true,
    gerenciarContratos: true,
    gerenciarDocumentos: true,
    gerenciarRh: true,
    gerenciarPortal: true,
    verRelatorios: true,
    verAuditoria: true,
    assinarDocumentos: true,
  },
  admin: {
    ...BASE_FALSE,
    consultar: true,
    editar: true,
    baixar: true,
    excluir: true,
    gerenciarClientes: true,
    escrituracaoFiscal: true,
    gerenciarContratos: true,
    gerenciarDocumentos: true,
    gerenciarRh: true,
    gerenciarPortal: true,
    verRelatorios: true,
    verAuditoria: true,
    gerenciarUsuarios: true,
  },
  auditor: {
    consultar: true,
    editar: true,
    baixar: true,
    excluir: true,
    gerenciarClientes: true,
    escrituracaoFiscal: true,
    gerenciarContratos: true,
    gerenciarDocumentos: true,
    gerenciarRh: true,
    gerenciarPortal: true,
    verRelatorios: true,
    verAuditoria: true,
    assinarDocumentos: true,
    gerenciarUsuarios: true,
    configurarSistema: true,
  },
};

export const resolveStaffPermissions = (
  papel: UserRole,
  overrides?: Partial<StaffPermissions>,
): StaffPermissions => {
  const fallback = DEFAULT_STAFF_PERMISSIONS[papel] || DEFAULT_STAFF_PERMISSIONS.basico;
  return {
    ...fallback,
    ...(overrides || {}),
  };
};

export const PAYMENT_METHODS = [
  'Pix',
  'Dinheiro',
  'Cartão de crédito',
  'Cartão de débito',
  'Boleto',
  'Transferência bancária',
  'Cheque',
];

export const PORTAL_PERMISSION_LIST: Array<[keyof PortalPermissions, string]> = [
  ['parc', 'Ver parcelas e vencimentos'],
  ['rec', 'Baixar recibos de quitação'],
  ['doc', 'Baixar documentos da área do cliente'],
  ['gui', 'Ver guias de pagamento'],
  ['up', 'Enviar documentos'],
  ['rh', 'Acessar Departamento Pessoal (admissões, rescisões e folhas)'],
  ['emitRec', 'Emitir recibos próprios na Área do Cliente'],
  ['emitOrc', 'Criar e emitir orçamentos na Área do Cliente'],
  ['entradaSaida', 'Gerenciar Fluxo de Caixa exclusivo da empresa'],
  ['contasPagar', 'Gerenciar Contas a Pagar exclusivas da empresa'],
  ['contasReceber', 'Gerenciar Contas a Receber exclusivas da empresa'],
  ['fornecedores', 'Cadastrar e gerenciar Fornecedores da empresa'],
  ['clientes', 'Cadastrar e gerenciar Clientes da empresa'],
  [
    'assinaturaManualUsuarios',
    'Autorizar assinatura manual individual dos usuários vinculados à empresa',
  ],
];

export const DEFAULT_PERMISSIONS: PortalPermissions = {
  parc: true,
  rec: true,
  doc: true,
  gui: true,
  up: false,
  rh: true,
  emitRec: false,
  emitOrc: false,
  entradaSaida: false,
  contasPagar: false,
  contasReceber: false,
  fornecedores: false,
  clientes: true,
  assinaturaManualUsuarios: false,
};

export const DEFAULT_PROVIDER: ProviderConfig = {
  nome: 'APEX Inteligência Empresarial',
  contador: 'Adenilson de Lima Luna',
  cpf: '885.862.352-53',
  contato: '(68) 99957-0092',
  email: 'adenilsonluna@gmail.com',
  endereco: 'Rua Espírito Santo, nº 761, Bairro Cruzeirão, CEP 69980-000, Cruzeiro do Sul/AC',
  enderecoDetalhado: {
    cep: '69980-000',
    logradouro: 'Rua Espírito Santo',
    numero: '761',
    complemento: '',
    bairro: 'Cruzeirão',
    cidade: 'Cruzeiro do Sul',
    uf: 'AC',
  },
  cidade: 'Cruzeiro do Sul/AC',
  pixTipo: 'CPF',
  pixChave: '88586235253',
  pixNome: 'ADENILSON DE LIMA LUNA',
  brand: {
    logoUrl: DEFAULT_APEX_LOGO_PATH,
    title: DEFAULT_APEX_TITLE,
    slogan: DEFAULT_APEX_SLOGAN,
    sloganCase: 'normal',
    logoScale: 100,
    logoFit: 'contain',
    logoBg: 'dark_emblem',
    removeWhiteBg: true,
    whiteThreshold: 228,
    trimEmptySpace: true,
    adaptDarkInk: true,
  },
  pdfFooter: { ...DEFAULT_PDF_FOOTER },
};

export const DEFAULT_DUE_SOON_DAYS = 3;
export const DEFAULT_PAYABLE_ALERT_DAYS = 3;
export const DEFAULT_RECEIVABLE_ALERT_DAYS = 3;
export const MIN_PAYABLE_ALERT_DAYS = 1;
export const MAX_PAYABLE_ALERT_DAYS = 60;
export const PAYABLE_ALERT_PRESET_DAYS = [3, 5, 10, 15] as const;

export const clampPayableAlertDays = (
  days: unknown,
  fallback = DEFAULT_PAYABLE_ALERT_DAYS,
): number => {
  if (days === '' || days === null || days === undefined) return fallback;
  const parsed = Number(days);
  if (!Number.isFinite(parsed)) return fallback;
  return Math.min(MAX_PAYABLE_ALERT_DAYS, Math.max(MIN_PAYABLE_ALERT_DAYS, Math.round(parsed)));
};

export const clampReceivableAlertDays = (
  days: unknown,
  fallback = DEFAULT_RECEIVABLE_ALERT_DAYS,
): number => clampPayableAlertDays(days, fallback);

export const DEFAULT_CONFIG: AppConfig = {
  padrao: { ...DEFAULT_PERMISSIONS },
  prest: {
    ...DEFAULT_PROVIDER,
    brand: { ...DEFAULT_PROVIDER.brand },
    pdfFooter: { ...DEFAULT_PDF_FOOTER },
  },
  taxToleranceDays: 3,
  payableAlertDays: DEFAULT_PAYABLE_ALERT_DAYS,
  receivableAlertDays: DEFAULT_RECEIVABLE_ALERT_DAYS,
  alertReminders: {
    taxDaysBefore: 5,
    taxToleranceDays: 3,
    receivableDaysBefore: 5,
    payableDaysBefore: DEFAULT_PAYABLE_ALERT_DAYS,
    sendOnDueDate: true,
    sendOverdueFollowup: true,
    overdueFollowupDays: 2,
    quietWeekendDispatch: true,
    customScheduleDays: [7, 3, 1, 0],
    defaultChannels: {
      email: true,
      portal: true,
      whatsapp: false,
    },
  },
};

export const DEFAULT_DOCUMENT_TYPES: DocumentType[] = [
  { id: 'constituicao', nome: 'Contrato de constituição da empresa', cat: 'doc', multi: false, rl: 'Data do documento', rt: 'date' },
  { id: 'altcontratual', nome: 'Alteração contratual', cat: 'doc', multi: true, rl: 'Data da alteração', rt: 'date' },
  { id: 'balanco', nome: 'Balanço', cat: 'doc', multi: true, rl: 'Exercício (ano)', rt: 'text' },
  { id: 'certidoes', nome: 'Certidões', cat: 'doc', multi: true, rl: 'Validade', rt: 'date' },
  { id: 'cnpj', nome: 'Cartão CNPJ', cat: 'doc', multi: false, rl: 'Data de emissão', rt: 'date' },
  { id: 'ie', nome: 'Comprovante de inscrição estadual (I.E.)', cat: 'doc', multi: false, rl: 'Data do documento', rt: 'date' },
  { id: 'im', nome: 'Inscrição municipal', cat: 'doc', multi: false, rl: 'Data do documento', rt: 'date' },
  { id: 'alvmun', nome: 'Alvará municipal', cat: 'doc', multi: false, rl: 'Validade', rt: 'date' },
  { id: 'alvbomb', nome: 'Alvará do Corpo de Bombeiros', cat: 'doc', multi: false, rl: 'Validade', rt: 'date' },
  { id: 'socios', nome: 'Documentos dos sócios (RG/CPF)', cat: 'doc', multi: true, rl: 'Data do documento', rt: 'date' },
  { id: 'endereco', nome: 'Comprovante de endereço', cat: 'doc', multi: false, rl: 'Data do documento', rt: 'date' },
  { id: 'procuracao', nome: 'Procuração', cat: 'doc', multi: true, rl: 'Validade', rt: 'date' },
  { id: 'certdigital', nome: 'Certificado digital', cat: 'doc', multi: false, rl: 'Validade', rt: 'date' },
  { id: 'outros', nome: 'Outros documentos', cat: 'doc', multi: true, rl: 'Data do documento', rt: 'date' },
  { id: 'das', nome: 'DAS', cat: 'guia', multi: true },
  { id: 'darf', nome: 'DARF', cat: 'guia', multi: true },
  { id: 'iptu', nome: 'IPTU', cat: 'guia', multi: true },
];

export const DEFAULT_PLAN_NAMES = ['Essencial', 'Start', 'Crescimento', 'Performance'];

export const roundCurrency = (value: number): number =>
  Math.round((Number(value) || 0) * 100) / 100;

export const sumValues = (items: Array<{ valor?: number | string }>): number =>
  roundCurrency(items.reduce((total, item) => total + Number(item.valor || 0), 0));

export const getEntryRealizedEntries = (entry: LedgerEntry): PartialSettlement[] => {
  if (entry.baixas && entry.baixas.length > 0) {
    return entry.baixas;
  }
  if (entry.pago) {
    return [
      {
        id: entry.id,
        data: entry.pago,
        valor: roundCurrency(entry.valor),
        forma: entry.forma || '',
        rnum: entry.rnum,
        robs: entry.robs,
        rdoc: entry.rdoc,
        baixadoPor: entry.baixadoPor,
        baixadoEmIso: entry.baixadoEmIso,
      },
    ];
  }
  return [];
};

export const getEntryPaidAmount = (entry: LedgerEntry): number => {
  if (entry.baixas && entry.baixas.length > 0) {
    return Math.min(roundCurrency(entry.valor), sumValues(entry.baixas));
  }
  return entry.pago ? roundCurrency(entry.valor) : 0;
};

export const getEntryRemainingAmount = (entry: LedgerEntry): number =>
  Math.max(0, roundCurrency(Number(entry.valor || 0) - getEntryPaidAmount(entry)));

export const applyEntrySettlement = (
  entry: LedgerEntry,
  settlement: PartialSettlement,
): LedgerEntry => {
  const existing = getEntryRealizedEntries(entry);
  const nextBaixas = [...existing, { ...settlement, valor: roundCurrency(settlement.valor) }];
  const paidTotal = Math.min(roundCurrency(entry.valor), sumValues(nextBaixas));
  const remaining = Math.max(0, roundCurrency(Number(entry.valor || 0) - paidTotal));
  const isFull = remaining <= 0;
  const latestDate = [...nextBaixas].map((b) => b.data).sort().pop() || settlement.data;

  return {
    ...entry,
    baixas: nextBaixas,
    pago: isFull ? latestDate : null,
    forma: settlement.forma,
    ...(settlement.rnum ? { rnum: settlement.rnum } : {}),
    ...(settlement.robs ? { robs: settlement.robs } : {}),
    ...(settlement.rdoc ? { rdoc: settlement.rdoc } : {}),
    ...(settlement.baixadoPor ? { baixadoPor: settlement.baixadoPor } : {}),
    ...(settlement.baixadoEmIso ? { baixadoEmIso: settlement.baixadoEmIso } : {}),
  };
};

export const removeEntrySettlement = (entry: LedgerEntry, settlementId: string): LedgerEntry => {
  const existing = getEntryRealizedEntries(entry);
  const nextBaixas = existing.filter((b) => b.id !== settlementId);
  if (nextBaixas.length === 0) {
    return {
      ...entry,
      baixas: undefined,
      pago: null,
      forma: null,
      baixadoPor: undefined,
      baixadoEmIso: undefined,
    };
  }
  const paidTotal = Math.min(roundCurrency(entry.valor), sumValues(nextBaixas));
  const remaining = Math.max(0, roundCurrency(Number(entry.valor || 0) - paidTotal));
  const last = nextBaixas[nextBaixas.length - 1];
  const latestDate = [...nextBaixas].map((b) => b.data).sort().pop() || last.data;

  return {
    ...entry,
    baixas: nextBaixas,
    pago: remaining <= 0 ? latestDate : null,
    forma: last.forma,
    rnum: last.rnum,
    robs: last.robs,
    rdoc: last.rdoc,
    baixadoPor: last.baixadoPor,
    baixadoEmIso: last.baixadoEmIso,
  };
};

export type EntryStatus = 'pago' | 'parcial' | 'vencido' | 'aberto';

export const getEntryStatus = (entry: LedgerEntry, refToday = todayIso()): EntryStatus => {
  const remaining = getEntryRemainingAmount(entry);
  const paid = getEntryPaidAmount(entry);
  if (entry.pago || remaining <= 0) return 'pago';
  if (paid > 0) return 'parcial';
  return entry.venc < refToday ? 'vencido' : 'aberto';
};

export const getClientName = (clients: Client[], clientId?: string | null): string =>
  clients.find((c) => c.id === clientId)?.nome || '—';

export const getEntryPlanId = (entry: LedgerEntry, contracts: Contract[]): string => {
  if (!entry.mid) return '';
  return contracts.find((m) => m.id === entry.mid)?.pl || '';
};

export type ClientSituation = 'dia' | 'atraso' | 'sem' | 'inativo';

export interface ClientComputedInfo {
  receivables: LedgerEntry[];
  openEntries: LedgerEntry[];
  overdueEntries: LedgerEntry[];
  oldestOverdueDate?: string;
  nextDueDate?: string;
  lastPaidDate?: string;
  ativo: boolean;
  acesso: boolean;
  permissions: PortalPermissions;
  punctuality: number | null;
  sit: ClientSituation;
  aberto: number;
  atraso: number;
  maxOverdueDays: number;
}

const parseIsoCalendarUtcMs = (isoDate: string): number => {
  const match = String(isoDate || '').trim().match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (!match) return new Date(isoDate).getTime();
  return Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3]));
};

export const daysBetween = (earlierIso: string, laterIso: string): number =>
  Math.round((parseIsoCalendarUtcMs(laterIso) - parseIsoCalendarUtcMs(earlierIso)) / 864e5);

export interface DueSoonItem {
  entry: LedgerEntry;
  daysRemaining: number;
  remainingAmount: number;
}

export interface DueSoonSummary {
  items: DueSoonItem[];
  receivableCount: number;
  payableCount: number;
  receivableTotal: number;
  payableTotal: number;
  totalAmount: number;
}

export interface PayableDueSoonInfo {
  isDueSoon: boolean;
  daysRemaining: number;
  remainingAmount: number;
}

export const getPayableDueSoonInfo = (
  entry: LedgerEntry,
  refToday = todayIso(),
  payableDaysAhead = DEFAULT_PAYABLE_ALERT_DAYS,
): PayableDueSoonInfo => {
  const remainingAmount = getEntryRemainingAmount(entry);
  if (entry.tipo !== 'p' || !entry.venc || remainingAmount <= 0) {
    return { isDueSoon: false, daysRemaining: Number.POSITIVE_INFINITY, remainingAmount };
  }
  const daysRemaining = daysBetween(refToday, entry.venc);
  const windowDays = clampPayableAlertDays(payableDaysAhead);
  const isDueSoon =
    Number.isFinite(daysRemaining) && daysRemaining >= 0 && daysRemaining <= windowDays;
  return { isDueSoon, daysRemaining, remainingAmount };
};

export const getReceivableDueSoonInfo = (
  entry: LedgerEntry,
  refToday = todayIso(),
  receivableDaysAhead = DEFAULT_RECEIVABLE_ALERT_DAYS,
): PayableDueSoonInfo => {
  const remainingAmount = getEntryRemainingAmount(entry);
  if (entry.tipo !== 'r' || !entry.venc || remainingAmount <= 0) {
    return { isDueSoon: false, daysRemaining: Number.POSITIVE_INFINITY, remainingAmount };
  }
  const daysRemaining = daysBetween(refToday, entry.venc);
  const windowDays = clampReceivableAlertDays(receivableDaysAhead);
  const isDueSoon =
    Number.isFinite(daysRemaining) && daysRemaining >= 0 && daysRemaining <= windowDays;
  return { isDueSoon, daysRemaining, remainingAmount };
};

export const getDueSoonSummary = (
  entries: LedgerEntry[],
  refToday = todayIso(),
  daysAhead = DEFAULT_DUE_SOON_DAYS,
  payableDaysAhead?: number,
): DueSoonSummary => {
  const recWindow = Math.max(0, Math.round(Number(daysAhead) || 0));
  const payWindow =
    payableDaysAhead !== undefined
      ? clampPayableAlertDays(payableDaysAhead, recWindow)
      : recWindow;

  const items = entries
    .filter((entry) => Boolean(entry.venc))
    .map((entry) => ({
      entry,
      daysRemaining: daysBetween(refToday, entry.venc),
      remainingAmount: getEntryRemainingAmount(entry),
    }))
    .filter((item) => {
      const limit = item.entry.tipo === 'p' ? payWindow : recWindow;
      return (
        Number.isFinite(item.daysRemaining) &&
        item.remainingAmount > 0 &&
        item.daysRemaining >= 0 &&
        item.daysRemaining <= limit
      );
    })
    .sort((a, b) => {
      if (a.daysRemaining !== b.daysRemaining) {
        return a.daysRemaining - b.daysRemaining;
      }
      return b.remainingAmount - a.remainingAmount;
    });

  const receivables = items.filter((item) => item.entry.tipo === 'r');
  const payables = items.filter((item) => item.entry.tipo === 'p');
  const receivableTotal = roundCurrency(
    receivables.reduce((sum, item) => sum + item.remainingAmount, 0),
  );
  const payableTotal = roundCurrency(
    payables.reduce((sum, item) => sum + item.remainingAmount, 0),
  );

  return {
    items,
    receivableCount: receivables.length,
    payableCount: payables.length,
    receivableTotal,
    payableTotal,
    totalAmount: roundCurrency(receivableTotal + payableTotal),
  };
};

export interface ContractExpirationInfo {
  expirationDate: string | null;
  daysRemaining: number | null;
  source: 'vigencia' | 'ultima_parcela' | null;
}

export const getContractExpirationInfo = (
  contract: Contract,
  parcels: LedgerEntry[],
  refToday = todayIso(),
): ContractExpirationInfo => {
  const explicit = contract.fim?.trim();
  const latestParcelDate = parcels
    .map((p) => p.venc)
    .filter(Boolean)
    .sort()
    .pop();

  const expirationDate = explicit || latestParcelDate || null;
  if (!expirationDate) {
    return { expirationDate: null, daysRemaining: null, source: null };
  }
  const daysRemaining = daysBetween(refToday, expirationDate);
  return {
    expirationDate,
    daysRemaining: Number.isFinite(daysRemaining) ? daysRemaining : null,
    source: explicit ? 'vigencia' : 'ultima_parcela',
  };
};

export interface ExpiringContractItem {
  contract: Contract;
  expirationDate: string;
  daysRemaining: number;
  source: 'vigencia' | 'ultima_parcela';
  totalParcels: number;
  openParcels: number;
}

export interface ExpiringContractsSummary {
  items: ExpiringContractItem[];
  expiredCount: number;
  expiringSoonCount: number;
  totalMonthlyValue: number;
}

export const getExpiringContractsSummary = (
  contracts: Contract[],
  entries: LedgerEntry[],
  refToday = todayIso(),
  daysAhead = 30,
): ExpiringContractsSummary => {
  const items: ExpiringContractItem[] = [];

  contracts.forEach((contract) => {
    const parcels = entries.filter((l) => l.mid === contract.id);
    const info = getContractExpirationInfo(contract, parcels, refToday);
    if (!info.expirationDate || info.daysRemaining === null || !info.source) return;
    if (info.daysRemaining > daysAhead) return;

    const openParcels = parcels.filter((p) => getEntryRemainingAmount(p) > 0).length;
    items.push({
      contract,
      expirationDate: info.expirationDate,
      daysRemaining: info.daysRemaining,
      source: info.source,
      totalParcels: parcels.length,
      openParcels,
    });
  });

  items.sort((a, b) => {
    if (a.daysRemaining !== b.daysRemaining) return a.daysRemaining - b.daysRemaining;
    return b.contract.valor - a.contract.valor;
  });

  const expiredCount = items.filter((item) => item.daysRemaining < 0).length;
  const expiringSoonCount = items.filter((item) => item.daysRemaining >= 0).length;
  const totalMonthlyValue = roundCurrency(
    items.reduce((sum, item) => sum + Number(item.contract.valor || 0), 0),
  );

  return {
    items,
    expiredCount,
    expiringSoonCount,
    totalMonthlyValue,
  };
};

export type CashFlowBasis = 'previsto' | 'realizado';

export interface CashFlowPoint {
  month: string;
  label: string;
  receitas: number;
  despesas: number;
  saldo: number;
}

export const buildCashFlowSeries = (
  entries: LedgerEntry[],
  months: string[],
  basis: CashFlowBasis = 'previsto',
  excludeIntercompany = true,
): CashFlowPoint[] => {
  const effectiveEntries = excludeIntercompany
    ? entries.filter((l) => !isIntercompanyEntry(l))
    : entries;
  return months.map((month) => {
    const cleanMonth = month.trim().slice(0, 7);
    const receitas =
      basis === 'previsto'
        ? sumValues(
            effectiveEntries.filter(
              (l) => l.tipo === 'r' && String(l.venc || '').trim().startsWith(cleanMonth),
            ),
          )
        : sumValues(
            effectiveEntries
              .filter((l) => l.tipo === 'r')
              .flatMap((l) =>
                getEntryRealizedEntries(l).filter((b) =>
                  String(b.data || '').trim().startsWith(cleanMonth),
                ),
              ),
          );
    const despesas =
      basis === 'previsto'
        ? sumValues(
            effectiveEntries.filter(
              (l) => l.tipo === 'p' && String(l.venc || '').trim().startsWith(cleanMonth),
            ),
          )
        : sumValues(
            effectiveEntries
              .filter((l) => l.tipo === 'p')
              .flatMap((l) =>
                getEntryRealizedEntries(l).filter((b) =>
                  String(b.data || '').trim().startsWith(cleanMonth),
                ),
              ),
          );

    return {
      month: cleanMonth,
      label: monthLabel(cleanMonth),
      receitas: roundCurrency(receitas),
      despesas: roundCurrency(despesas),
      saldo: roundCurrency(receitas - despesas),
    };
  });
};

export interface ForecastCashFlowPoint {
  month: string;
  label: string;
  entradas: number;
  saidas: number;
  saldo: number;
  receitasLancadas: number;
  receitasRecorrentes: number;
}

export const buildForecastCashFlowSeries = (
  entries: LedgerEntry[],
  contracts: Contract[],
  months: string[],
  includeRecurringContracts = true,
  excludeIntercompany = true,
): ForecastCashFlowPoint[] => {
  const effectiveEntries = excludeIntercompany
    ? entries.filter((l) => !isIntercompanyEntry(l))
    : entries;
  const effectiveContracts = excludeIntercompany
    ? contracts.filter((c) => c.cli !== SELF_OFFICE_CLIENT_ID)
    : contracts;
  return months.map((month) => {
    const cleanMonth = month.trim().slice(0, 7);
    const receitasLancadas = sumValues(
      effectiveEntries.filter(
        (l) => l.tipo === 'r' && String(l.venc || '').trim().startsWith(cleanMonth),
      ),
    );
    const saidas = sumValues(
      effectiveEntries.filter(
        (l) => l.tipo === 'p' && String(l.venc || '').trim().startsWith(cleanMonth),
      ),
    );

    const receitasRecorrentes = includeRecurringContracts
      ? roundCurrency(
          effectiveContracts.reduce((acc, contract) => {
            const val = Number(contract.valor || 0);
            if (val <= 0) return acc;
            const endMonth = contract.fim ? String(contract.fim).trim().slice(0, 7) : '';
            if (endMonth && endMonth < cleanMonth) return acc;
            const alreadyScheduled = effectiveEntries.some(
              (l) =>
                l.tipo === 'r' &&
                l.mid === contract.id &&
                String(l.venc || '').trim().startsWith(cleanMonth),
            );
            if (alreadyScheduled) return acc;
            return acc + val;
          }, 0),
        )
      : 0;

    const entradas = roundCurrency(receitasLancadas + receitasRecorrentes);
    const cleanSaidas = roundCurrency(saidas);

    return {
      month: cleanMonth,
      label: monthLabel(cleanMonth),
      entradas,
      saidas: cleanSaidas,
      saldo: roundCurrency(entradas - cleanSaidas),
      receitasLancadas: roundCurrency(receitasLancadas),
      receitasRecorrentes,
    };
  });
};

export interface MonthDeltaMetric {
  pct: number | null;
  direction: 'up' | 'down' | 'flat';
  formattedPct: string;
  label: string;
  hasBase: boolean;
}

export interface DashboardMonthHighlights {
  currentMonth: string;
  previousMonth: string;
  currentMonthLabel: string;
  previousMonthLabel: string;
  entradasAtual: number;
  entradasAnterior: number;
  entradasPrevistoAtual: number;
  entradasDelta: MonthDeltaMetric;
  saidasAtual: number;
  saidasAnterior: number;
  saidasPrevistoAtual: number;
  saidasDelta: MonthDeltaMetric;
  saldoAtual: number;
  saldoAnterior: number;
  saldoPrevistoAtual: number;
  saldoDelta: MonthDeltaMetric;
}

export const getPreviousYearMonth = (ym: string): string => {
  const [yStr, mStr] = ym.slice(0, 7).split('-');
  const d = new Date(Number(yStr), Number(mStr) - 2, 1);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
};

export const calcMonthDelta = (current: number, previous: number): MonthDeltaMetric => {
  const cur = roundCurrency(current);
  const prev = roundCurrency(previous);
  if (prev === 0 && cur === 0) {
    return {
      pct: 0,
      direction: 'flat',
      formattedPct: '0,0%',
      label: '0,0% vs mês anterior',
      hasBase: true,
    };
  }
  if (prev === 0) {
    return {
      pct: null,
      direction: cur > 0 ? 'up' : 'down',
      formattedPct: cur > 0 ? 'Novo (+)' : 'Novo (−)',
      label: 'Sem base no mês anterior',
      hasBase: false,
    };
  }
  const pct = Math.round(((cur - prev) / Math.abs(prev)) * 1000) / 10;
  const direction: MonthDeltaMetric['direction'] =
    pct > 0 ? 'up' : pct < 0 ? 'down' : 'flat';
  const formattedPct = `${pct > 0 ? '+' : ''}${pct.toFixed(1).replace('.', ',')}%`;
  return {
    pct,
    direction,
    formattedPct,
    label: `${formattedPct} vs mês anterior`,
    hasBase: true,
  };
};

export const buildDashboardMonthHighlights = (
  entries: LedgerEntry[],
  refToday = todayIso(),
  excludeIntercompany = true,
): DashboardMonthHighlights => {
  const effectiveEntries = excludeIntercompany
    ? entries.filter((l) => !isIntercompanyEntry(l))
    : entries;
  const currentMonth = refToday.slice(0, 7);
  const previousMonth = getPreviousYearMonth(currentMonth);

  const sumRealized = (tipo: 'r' | 'p', month: string) =>
    sumValues(
      effectiveEntries
        .filter((l) => l.tipo === tipo)
        .flatMap((l) =>
          getEntryRealizedEntries(l).filter((b) =>
            String(b.data || '').trim().startsWith(month),
          ),
        ),
    );

  const sumDue = (tipo: 'r' | 'p', month: string) =>
    sumValues(
      effectiveEntries.filter(
        (l) => l.tipo === tipo && String(l.venc || '').trim().startsWith(month),
      ),
    );

  const entradasAtual = sumRealized('r', currentMonth);
  const entradasAnterior = sumRealized('r', previousMonth);
  const entradasPrevistoAtual = sumDue('r', currentMonth);

  const saidasAtual = sumRealized('p', currentMonth);
  const saidasAnterior = sumRealized('p', previousMonth);
  const saidasPrevistoAtual = sumDue('p', currentMonth);

  const saldoAtual = roundCurrency(entradasAtual - saidasAtual);
  const saldoAnterior = roundCurrency(entradasAnterior - saidasAnterior);
  const saldoPrevistoAtual = roundCurrency(entradasPrevistoAtual - saidasPrevistoAtual);

  return {
    currentMonth,
    previousMonth,
    currentMonthLabel: monthLabel(currentMonth),
    previousMonthLabel: monthLabel(previousMonth),
    entradasAtual,
    entradasAnterior,
    entradasPrevistoAtual,
    entradasDelta: calcMonthDelta(entradasAtual, entradasAnterior),
    saidasAtual,
    saidasAnterior,
    saidasPrevistoAtual,
    saidasDelta: calcMonthDelta(saidasAtual, saidasAnterior),
    saldoAtual,
    saldoAnterior,
    saldoPrevistoAtual,
    saldoDelta: calcMonthDelta(saldoAtual, saldoAnterior),
  };
};

export const getClientInfo = (
  client: Client,
  entries: LedgerEntry[],
  refToday = todayIso(),
): ClientComputedInfo => {
  const receivables = entries.filter((l) => l.tipo === 'r' && l.cli === client.id);
  const openEntries = receivables.filter((l) => getEntryRemainingAmount(l) > 0);
  const overdueEntries = openEntries.filter((l) => l.venc < refToday);
  const paidEntries = receivables.filter((l) => getEntryRemainingAmount(l) <= 0);

  const oldestOverdueDate = overdueEntries.map((l) => l.venc).sort()[0];
  const nextDueDate = openEntries
    .filter((l) => l.venc >= refToday)
    .map((l) => l.venc)
    .sort()[0];
  const lastPaidDate = receivables
    .flatMap((l) => getEntryRealizedEntries(l).map((b) => b.data))
    .sort()
    .pop();

  const ativo = client.st !== 'inativo';
  const pt = client.pt;
  const acesso = ativo && Boolean(pt?.on);
  const permissions: PortalPermissions = pt?.p
    ? { ...DEFAULT_PERMISSIONS, ...pt.p }
    : { ...DEFAULT_PERMISSIONS, up: false };

  const punctuality = paidEntries.length
    ? Math.round(
        (paidEntries.filter((l) => (l.pago as string) <= l.venc).length / paidEntries.length) * 100,
      )
    : null;

  const sit: ClientSituation = !ativo
    ? 'inativo'
    : overdueEntries.length
      ? 'atraso'
      : receivables.length
        ? 'dia'
        : 'sem';

  return {
    receivables,
    openEntries,
    overdueEntries,
    oldestOverdueDate,
    nextDueDate,
    lastPaidDate,
    ativo,
    acesso,
    permissions,
    punctuality,
    sit,
    aberto: sumValues(openEntries.map((l) => ({ valor: getEntryRemainingAmount(l) }))),
    atraso: sumValues(overdueEntries.map((l) => ({ valor: getEntryRemainingAmount(l) }))),
    maxOverdueDays: oldestOverdueDate ? daysBetween(oldestOverdueDate, refToday) : 0,
  };
};

export const getDocCategory = (d: Pick<DocumentItem, 'cat' | 'tipo'>): 'doc' | 'guia' | 'recibo' =>
  d.cat || (d.tipo === 'recibo' ? 'recibo' : 'doc');

export const getDocDirection = (d: Pick<DocumentItem, 'dir' | 'tipo'>): 'r' | 'e' =>
  d.dir || (d.tipo === 'recibo' ? 'e' : 'r');

export const getValidityInfo = (
  docType: DocumentType | undefined,
  refValue: string | undefined,
  refToday = todayIso(),
): { tone: 'v' | 'a' | 'p'; label: string } | null => {
  if (!docType || !/validade/i.test(docType.rl || '') || !refValue) return null;
  const diff = daysBetween(refToday, refValue);
  if (diff < 0) return { tone: 'v', label: 'Vencido' };
  if (diff <= 30) return { tone: 'a', label: `Vence em ${diff} dia(s)` };
  return { tone: 'p', label: `Válido até ${formatDate(refValue)}` };
};

export const generateContractInstallments = (
  contract: Contract,
  startYear: number,
  startZeroMonth: number,
  count: number,
  isSeed = false,
): LedgerEntry[] => {
  const result: LedgerEntry[] = [];
  for (let i = 0; i < count; i++) {
    const absMonth = startZeroMonth + i;
    const year = startYear + Math.floor(absMonth / 12);
    const month = ((absMonth % 12) + 12) % 12;
    result.push({
      id: uid(),
      tipo: 'r',
      desc: `${contract.desc} – ${String(month + 1).padStart(2, '0')}/${year}`,
      valor: contract.valor,
      venc: dueDate(year, month, contract.dia),
      pago: null,
      cli: contract.cli,
      mid: contract.id,
      ...(isSeed ? { modelo: true } : {}),
    });
  }
  return result;
};

export interface PortalSnapshot {
  nome: string;
  sit: ClientSituation;
  aberto: number;
  atraso: number;
  nextDueDate: string;
  generatedAt: string;
  perm: PortalPermissions;
  installments: Array<{
    venc: string;
    desc: string;
    valor: number;
    pago: string;
    paidAmount: number;
    remainingAmount: number;
  }>;
  documents: DocumentItem[];
  docTypes: DocumentType[];
}

export const buildClientPortalSnapshot = (
  client: Client,
  perm: PortalPermissions,
  state: AppState,
  refToday = todayIso(),
): PortalSnapshot => {
  const i = getClientInfo(client, state.l, refToday);
  const recentPaid = i.receivables
    .filter((l) => getEntryRemainingAmount(l) <= 0)
    .sort((a, b) => b.venc.localeCompare(a.venc))
    .slice(0, 8);

  const installments = perm.parc
    ? [...i.openEntries, ...recentPaid].map((l) => ({
        venc: l.venc,
        desc: l.desc,
        valor: l.valor,
        pago: l.pago || '',
        paidAmount: getEntryPaidAmount(l),
        remainingAmount: getEntryRemainingAmount(l),
      }))
    : [];

  const documents = (state.d || []).filter((d) => {
    if (!isDocumentVisibleToClient(d, client.id)) return false;
    const cat = getDocCategory(d);
    if (cat === 'recibo') return perm.rec;
    if (cat === 'guia') return perm.gui;
    return perm.doc;
  });

  return {
    nome: client.nome,
    sit: i.sit,
    aberto: i.aberto,
    atraso: i.atraso,
    nextDueDate: i.nextDueDate || '',
    generatedAt: refToday,
    perm,
    installments,
    documents,
    docTypes: (state.tp || []).filter((t) => t.cat === 'doc'),
  };
};

export interface MonthlyReportRow {
  month: string;
  prevReceber: number;
  recebido: number;
  prevPagar: number;
  pago: number;
}

export const buildReportData = (
  entries: LedgerEntry[],
  contracts: Contract[],
  period: string,
  customStart: string,
  customEnd: string,
  filters: { pessoa?: string; plano?: string; forma?: string },
  refToday = todayIso(),
) => {
  const useCustom = period === 'custom' && customStart && customEnd && customStart <= customEnd;
  let months: string[];
  let lo: string;
  let hi: string;

  const lastDayOfMonth = (ym: string): string => {
    const [yStr, mStr] = ym.split('-');
    const last = new Date(Number(yStr), Number(mStr), 0).getDate();
    return `${ym}-${String(last).padStart(2, '0')}`;
  };

  if (useCustom) {
    lo = customStart;
    hi = customEnd;
    months = monthsBetween(lo, hi);
  } else if (period === 'todos') {
    const set = new Set<string>();
    entries.forEach((l) => {
      set.add(l.venc.slice(0, 7));
      getEntryRealizedEntries(l).forEach((b) => set.add(b.data.slice(0, 7)));
    });
    months = [...set].sort();
    if (!months.length) months = [refToday.slice(0, 7)];
    lo = `${months[0]}-01`;
    hi = lastDayOfMonth(months[months.length - 1]);
  } else {
    const n = period === 'custom' ? 6 : Number(period) || 6;
    months = lastMonths(n, new Date(`${refToday}T12:00:00`));
    lo = `${months[0]}-01`;
    hi = lastDayOfMonth(months[months.length - 1]);
  }

  const filtered = entries.filter((l) => {
    // Eliminate intercompany APEX ↔ Escritório pairs in consolidated view (when no specific person filter is applied)
    if (!filters.pessoa && isIntercompanyEntry(l)) return false;
    if (filters.pessoa) {
      const kind = filters.pessoa.slice(0, 1);
      const val = filters.pessoa.slice(2);
      if (kind === 'c' && l.cli !== val) return false;
      if (kind === 'f' && !(l.tipo === 'p' && (l.forn || '') === val)) return false;
    }
    if (filters.plano) {
      const pid = getEntryPlanId(l, contracts);
      if (l.tipo !== 'r') return false;
      if (filters.plano === '-' ? Boolean(pid) : pid !== filters.plano) return false;
    }
    if (filters.forma) {
      const hasMethod =
        (l.forma || '') === filters.forma ||
        getEntryRealizedEntries(l).some((b) => b.forma === filters.forma);
      if (!hasMethod) return false;
    }
    return true;
  });

  const inDueRange = (l: LedgerEntry) => l.venc >= lo && l.venc <= hi;
  const inPaidRange = (l: LedgerEntry) =>
    getEntryRealizedEntries(l).some(
      (b) =>
        b.data >= lo &&
        b.data <= hi &&
        (!filters.forma || b.forma === filters.forma),
    );

  const sumRealizedForMonth = (tipo: 'r' | 'p', month: string) =>
    sumValues(
      filtered
        .filter((l) => l.tipo === tipo)
        .flatMap((l) =>
          getEntryRealizedEntries(l).filter(
            (b) =>
              b.data >= lo &&
              b.data <= hi &&
              b.data.startsWith(month) &&
              (!filters.forma || b.forma === filters.forma),
          ),
        ),
    );

  const rows: MonthlyReportRow[] = months.map((m) => ({
    month: m,
    prevReceber: sumValues(filtered.filter((l) => l.tipo === 'r' && inDueRange(l) && l.venc.startsWith(m))),
    recebido: sumRealizedForMonth('r', m),
    prevPagar: sumValues(filtered.filter((l) => l.tipo === 'p' && inDueRange(l) && l.venc.startsWith(m))),
    pago: sumRealizedForMonth('p', m),
  }));

  return { months, lo, hi, filtered, rows, useCustom, inDueRange, inPaidRange };
};

export const buildWhatsAppUrl = (phone: string | undefined, message: string): string | null => {
  const digits = String(phone || '').replace(/\D/g, '');
  if (!digits) return null;
  const full = digits.length <= 11 ? `55${digits}` : digits;
  return `https://wa.me/${full}?text=${encodeURIComponent(message)}`;
};

export const createSeededState = (): AppState => {
  const plans: Plan[] = DEFAULT_PLAN_NAMES.map((nome) => {
    if (nome === 'Essencial') {
      return {
        id: 'plano-essencial',
        nome,
        publicoAlvo: 'MEI e prestadores sem equipe',
        desc: 'Contabilidade básica sem funcionários',
        periodicidade: 'mensal',
        reajusteIndice: 'IPCA',
        status: 'ativo',
        beneficios: [
          'Contabilidade básica mensal (sem folha)',
          'Apuração de guias (DAS) e declaração anual',
          'Atendimento fiscal e cadastral pelo portal',
        ],
        precos: [
          { id: 'p-ess-1', r: 'MEI Serviços', valor: 299 },
          { id: 'p-ess-2', r: 'MEI Comércio', valor: 349 },
        ],
      };
    }
    if (nome === 'Start') {
      return {
        id: 'plano-start',
        nome,
        publicoAlvo: 'Pequenas empresas do Simples',
        desc: 'Contabilidade básica com funcionários',
        periodicidade: 'mensal',
        reajusteIndice: 'IPCA',
        destaque: true,
        status: 'ativo',
        beneficios: [
          'Contabilidade e escrita fiscal mensal (PGDAS-D)',
          'Folha de até 3 funcionários, pró-labore e eSocial',
          'Guias (DAS, FGTS, INSS) e Portal do Cliente',
        ],
        precos: [
          { id: 'p-start-1', r: 'Simples Nacional', valor: 650 },
          { id: 'p-start-2', r: 'Simples + Comércio', valor: 790 },
        ],
      };
    }
    if (nome === 'Crescimento') {
      return {
        id: 'plano-crescimento',
        nome,
        publicoAlvo: 'Empresas em expansão',
        desc: 'Contabilidade consultiva, DRE e folha ampliada',
        periodicidade: 'mensal',
        reajusteIndice: 'IGPM',
        status: 'ativo',
        beneficios: [
          'Tudo do Start + DRE e Balancete trimestral',
          'Folha de até 10 funcionários e rotina trabalhista',
          'Revisão tributária e reunião de indicadores',
        ],
        precos: [
          { id: 'p-cresc-1', r: 'Simples Nacional', valor: 1190 },
          { id: 'p-cresc-2', r: 'Lucro Presumido', valor: 1490 },
        ],
      };
    }
    return {
      id: `plano-${nome.toLowerCase()}`,
      nome,
      publicoAlvo: 'Lucro Presumido / Real e BPO',
      desc: 'Gestão completa, BPO financeiro e folha ilimitada',
      periodicidade: 'mensal',
      reajusteIndice: 'IGPM',
      status: 'ativo',
      beneficios: [
        'BPO financeiro semanal (contas a pagar e receber)',
        'DRE gerencial mensal e fluxo de caixa projetado',
        'Folha ilimitada e contador dedicado prioritário',
      ],
      precos: [
        { id: 'p-full-1', r: 'Lucro Presumido', valor: 2290 },
        { id: 'p-full-2', r: 'Lucro Real', valor: 3490 },
      ],
    };
  });

  const client: Client = {
    id: 'modelo-c1',
    nome: 'Empresa Modelo Ltda (exemplo)',
    doc: '12.345.678/0001-90',
    regime: 'simples_nacional',
    cnae: '6201-5/01',
    tel: '(68) 99999-0000',
    email: 'contato@empresamodelo.com.br',
    end: 'Av. 25 de Agosto, nº 3224, Bairro Centro, CEP 69980-000, Cruzeiro do Sul/AC',
    enderecoDetalhado: {
      cep: '69980-000',
      logradouro: 'Av. 25 de Agosto',
      numero: '3224',
      complemento: '',
      bairro: 'Centro',
      cidade: 'Cruzeiro do Sul',
      uf: 'AC',
    },
    obs: 'Cliente de exemplo. Responsável: Maria Silva. Pode editar ou excluir.',
    st: 'ativo',
    pt: { on: true, token: 'ptk-modelo-1', p: { parc: true, rec: true, doc: true, gui: true, up: true, rh: true, radar: true } },
    radarConfig: {
      enabled: true,
      curationMode: 'nicho',
      preferredNiches: ['tecnologia', 'contabilidade'],
      selectedUrls: [],
      selectedItems: [],
      excludedUrls: [],
    },
    modelo: true,
  };

  const contract: Contract = {
    id: 'modelo-m1',
    codigo: 'CTR-0001',
    cli: 'modelo-c1',
    pl: 'plano-start',
    desc: 'Mensalidade – Plano Start (exemplo)',
    valor: 650,
    dia: 10,
    formaPagamento: 'Pix',
    reajusteIndice: 'IPCA',
    criadoEm: offsetIso(-365),
    renovacoes: [
      {
        id: 'ren-modelo-1',
        data: offsetIso(-30),
        mesesAdicionados: 12,
        vigenciaAnterior: offsetIso(-15),
        novaVigencia: offsetIso(350),
        valorMensal: 650,
        responsavel: 'Adenilson de Lima Luna (USR-0001)',
        observacao: 'Renovação anual automática com manutenção do plano Start.',
        tipo: 'renovacao',
      },
    ],
    modelo: true,
  };

  const prevMonth = new Date(new Date().getFullYear(), new Date().getMonth() - 1, 1);
  const contractInstallments = generateContractInstallments(
    contract,
    prevMonth.getFullYear(),
    prevMonth.getMonth(),
    3,
    true,
  ).map((entry, idx) =>
    idx === 0 ? { ...entry, pago: entry.venc, forma: 'Pix', rnum: `0001/${todayIso().slice(0, 4)}` } : entry,
  );

  const entries: LedgerEntry[] = [
    {
      id: 'modelo-r1',
      tipo: 'r',
      desc: 'Mensalidade contábil – exemplo',
      valor: 1500,
      venc: offsetIso(10),
      pago: null,
      cli: 'modelo-c1',
      categoria: 'Honorários Contábeis',
      forma: 'Pix',
      modelo: true,
    },
    {
      id: 'modelo-p1',
      tipo: 'p',
      desc: 'Aluguel do escritório – exemplo',
      valor: 2200,
      venc: offsetIso(5),
      pago: null,
      forn: 'Imobiliária Central (exemplo)',
      categoria: 'Aluguel e Condomínio',
      forma: 'Boleto',
      modelo: true,
    },
    ...contractInstallments,
  ];

  const apexSelfClient: Client = buildSelfOfficeClientFromProvider(DEFAULT_PROVIDER);

  const seededContractDoc = {
    id: 'modelo-doc-ctr-1',
    cli: 'modelo-c1',
    contractId: 'modelo-m1',
    nome: 'Contrato_Prestacao_Servicos_Plano_Start_CTR-0001.pdf',
    aid: '',
    url: '',
    tam: 184320,
    cat: 'doc' as const,
    tp: 'ctr',
    dir: 'e' as const,
    ref: 'CTR-0001',
    desc: 'Via contratual assinada do Plano Start (exemplo).',
    data: offsetIso(-30),
    vis: true,
  };

  return {
    c: [apexSelfClient, client],
    l: entries,
    m: [contract],
    d: [seededContractDoc],
    pl: plans,
    tp: DEFAULT_DOCUMENT_TYPES.map((t) => ({ ...t })),
    rn: 1,
    modelo: 1,
    plSeed: 1,
    tpSeed: 1,
    t: Date.now(),
    config: {
      padrao: { ...DEFAULT_PERMISSIONS },
      prest: { ...DEFAULT_PROVIDER },
      payableAlertDays: DEFAULT_PAYABLE_ALERT_DAYS,
      receivableAlertDays: DEFAULT_RECEIVABLE_ALERT_DAYS,
    },
    portalRequests: [
      {
        id: 'req-modelo-1',
        nome: 'Maria Silva',
        doc: '111.222.333-44',
        tel: '(68) 99999-0000',
        email: 'contato@empresamodelo.com.br',
        empresa: 'Empresa Modelo Ltda (exemplo)',
        empresaDoc: '12.345.678/0001-90',
        criado: todayIso(),
        status: 'aprovado',
        cli: 'modelo-c1',
        portalToken: 'ptk-modelo-1',
        perm: { parc: true, rec: true, doc: true, gui: true, up: true, rh: true },
        por: 'Administrador',
        em: todayIso(),
      },
    ],
    clientUploads: [],
    hrEmployees: [
      {
        id: 'modelo-emp-1',
        cli: 'modelo-c1',
        nome: 'Ana Paula Souza',
        cpf: '222.333.444-55',
        cargo: 'Assistente Administrativo',
        departamento: 'Administrativo',
        tipoContrato: 'clt',
        dataAdmissao: offsetIso(-120),
        salario: 2450,
        jornada: '44h semanais — Seg a Sex 08h às 18h',
        valeTransporte: true,
        valeAlimentacao: true,
        status: 'ativo',
        documentos: [],
        origem: 'escritorio',
        criadoEm: offsetIso(-120),
        modelo: true,
      },
    ],
    hrRequests: [],
    hrPayrolls: [],
    bookkeepingEntries: [
      {
        id: 'apex-bk-1',
        cli: SELF_OFFICE_CLIENT_ID,
        data: todayIso(),
        tipo: 'entrada',
        status: 'efetivado',
        categoria: 'Receita de Planos',
        centroCusto: 'Comercial / Vendas',
        contraparte: 'Carteira de Clientes Mensais',
        conta: 'Itaú Empresas',
        descricao: 'Recebimento de mensalidades do escritório',
        documentoRef: 'REC 0001',
        forma: 'Pix',
        recorrencia: 'mensal',
        valor: 4850,
        origem: 'escritorio',
        modelo: true,
      },
      {
        id: 'apex-bk-2',
        cli: SELF_OFFICE_CLIENT_ID,
        data: offsetIso(-2),
        tipo: 'saida',
        status: 'efetivado',
        categoria: 'Sistemas e Infraestrutura',
        centroCusto: 'TI / Sistemas',
        contraparte: 'Fornecedor de Software Contábil',
        conta: 'Itaú Empresas',
        descricao: 'Assinatura de software contábil e certificado digital',
        documentoRef: 'NF 312',
        forma: 'Boleto',
        recorrencia: 'mensal',
        valor: 790,
        origem: 'escritorio',
        modelo: true,
      },
      {
        id: 'apex-bk-3',
        cli: SELF_OFFICE_CLIENT_ID,
        data: `${prevMonth.getFullYear()}-${String(prevMonth.getMonth() + 1).padStart(2, '0')}-14`,
        tipo: 'entrada',
        status: 'efetivado',
        categoria: 'Receita de Planos',
        centroCusto: 'Comercial / Vendas',
        contraparte: 'Carteira de Clientes Mensais',
        conta: 'Itaú Empresas',
        descricao: 'Recebimento de mensalidades do escritório (mês anterior)',
        documentoRef: 'REC 0098',
        forma: 'Pix',
        recorrencia: 'mensal',
        valor: 4200,
        origem: 'escritorio',
        modelo: true,
      },
      {
        id: 'apex-bk-4',
        cli: SELF_OFFICE_CLIENT_ID,
        data: `${prevMonth.getFullYear()}-${String(prevMonth.getMonth() + 1).padStart(2, '0')}-19`,
        tipo: 'saida',
        status: 'efetivado',
        categoria: 'Sistemas e Infraestrutura',
        centroCusto: 'TI / Sistemas',
        contraparte: 'Fornecedor de Software Contábil',
        conta: 'Itaú Empresas',
        descricao: 'Assinatura de software contábil e serviços em nuvem (mês anterior)',
        documentoRef: 'NF 289',
        forma: 'Boleto',
        recorrencia: 'mensal',
        valor: 920,
        origem: 'escritorio',
        modelo: true,
      },
      {
        id: 'modelo-bk-1',
        cli: 'modelo-c1',
        data: todayIso(),
        tipo: 'entrada',
        categoria: 'Vendas / Serviços',
        descricao: 'Prestação de serviços comerciais (exemplo)',
        documentoRef: 'NF-e 1042',
        forma: 'Pix',
        valor: 8400,
        origem: 'escritorio',
        modelo: true,
      },
      {
        id: 'modelo-bk-2',
        cli: 'modelo-c1',
        data: todayIso(),
        tipo: 'saida',
        categoria: 'Fornecedores / Mercadorias',
        descricao: 'Compra de insumos operacionais (exemplo)',
        documentoRef: 'NF 881',
        forma: 'Boleto',
        valor: 2150,
        origem: 'escritorio',
        modelo: true,
      },
      {
        id: 'modelo-bk-3',
        cli: 'modelo-c1',
        data: offsetIso(-3),
        tipo: 'saida',
        categoria: 'Despesas Operacionais',
        descricao: 'Energia elétrica e internet comercial (exemplo)',
        forma: 'Transferência bancária',
        valor: 680,
        origem: 'escritorio',
        modelo: true,
      },
      {
        id: 'modelo-bk-4',
        cli: 'modelo-c1',
        data: `${prevMonth.getFullYear()}-${String(prevMonth.getMonth() + 1).padStart(2, '0')}-18`,
        tipo: 'entrada',
        categoria: 'Vendas / Serviços',
        descricao: 'Faturamento mensal consolidado (exemplo)',
        documentoRef: 'NF-e 0998',
        forma: 'Pix',
        valor: 7200,
        origem: 'escritorio',
        modelo: true,
      },
      {
        id: 'modelo-bk-5',
        cli: 'modelo-c1',
        data: `${prevMonth.getFullYear()}-${String(prevMonth.getMonth() + 1).padStart(2, '0')}-22`,
        tipo: 'saida',
        categoria: 'Fornecedores / Mercadorias',
        descricao: 'Reposição de estoque mensal (exemplo)',
        forma: 'Boleto',
        valor: 3100,
        origem: 'escritorio',
        modelo: true,
      },
      {
        id: 'modelo-bk-6',
        cli: 'modelo-c1',
        data: `${new Date(prevMonth.getFullYear(), prevMonth.getMonth() - 1, 1).getFullYear()}-${String(
          new Date(prevMonth.getFullYear(), prevMonth.getMonth() - 1, 1).getMonth() + 1,
        ).padStart(2, '0')}-15`,
        tipo: 'entrada',
        categoria: 'Vendas / Serviços',
        descricao: 'Serviços recorrentes prestados (exemplo)',
        forma: 'Transferência bancária',
        valor: 6500,
        origem: 'escritorio',
        modelo: true,
      },
      {
        id: 'modelo-bk-7',
        cli: 'modelo-c1',
        data: `${new Date(prevMonth.getFullYear(), prevMonth.getMonth() - 1, 1).getFullYear()}-${String(
          new Date(prevMonth.getFullYear(), prevMonth.getMonth() - 1, 1).getMonth() + 1,
        ).padStart(2, '0')}-24`,
        tipo: 'saida',
        categoria: 'Aluguel e Utilidades',
        descricao: 'Custos fixos operacionais (exemplo)',
        forma: 'Boleto',
        valor: 2400,
        origem: 'escritorio',
        modelo: true,
      },
    ],
    docRequests: [
      {
        id: 'modelo-docreq-1',
        cli: 'modelo-c1',
        titulo: 'Extrato bancário mensal consolidado',
        tipoId: 'outros',
        prazo: offsetIso(7),
        observacao: 'Enviar PDF do extrato para fechamento contábil mensal.',
        status: 'pendente',
        criadoEm: todayIso(),
      },
    ],
    taxReminders: [
      {
        id: 'modelo-tax-das',
        cli: 'modelo-c1',
        codigo: 'DAS',
        nome: 'DAS — Simples Nacional',
        diaVencimento: 20,
        antecedenciaDias: 5,
        valorEstimado: 890,
        ativo: true,
        competenciasPagas: [],
        observacao: 'Apuração mensal do Simples Nacional (PGDAS-D)',
        modelo: true,
      },
      {
        id: 'modelo-tax-pis',
        cli: 'modelo-c1',
        codigo: 'PIS/COFINS',
        nome: 'PIS / COFINS (DARF)',
        diaVencimento: 25,
        antecedenciaDias: 10,
        valorEstimado: 640,
        ativo: true,
        competenciasPagas: [],
        observacao: 'Contribuições mensais PIS/PASEP e COFINS',
        modelo: true,
      },
      {
        id: 'modelo-tax-fgts',
        cli: 'modelo-c1',
        codigo: 'FGTS',
        nome: 'FGTS Digital',
        diaVencimento: 20,
        antecedenciaDias: 5,
        valorEstimado: 420,
        ativo: true,
        competenciasPagas: [],
        observacao: 'Guia mensal de recolhimento do FGTS',
        modelo: true,
      },
      {
        id: 'modelo-tax-iss',
        cli: 'modelo-c1',
        codigo: 'ISS',
        nome: 'ISS Municipal',
        diaVencimento: 10,
        antecedenciaDias: 5,
        valorEstimado: 310,
        ativo: true,
        competenciasPagas: [todayIso().slice(0, 7)],
        observacao: 'Imposto Sobre Serviços municipal mensal',
        modelo: true,
      },
    ],
    recurringTasks: (() => {
      const todayDay = Math.min(28, Math.max(1, Number(todayIso().slice(8, 10)) + 2));
      const seededTasks: RecurringTask[] = [
        {
          id: 'modelo-rt-folha',
          cli: 'modelo-c1',
          titulo: 'Fechamento mensal de folha',
          categoria: 'folha',
          descricao: 'Conferência de ponto, eventos, encargos (INSS/FGTS) e envio dos holerites.',
          frequencia: 'mensal',
          diaVencimento: todayDay,
          antecedenciaDias: 5,
          responsavel: DEFAULT_PROVIDER.contador,
          ativo: true,
          concluidos: [],
          criadoEm: todayIso(),
          modelo: true,
        },
        {
          id: 'modelo-rt-extratos',
          cli: '__all__',
          titulo: 'Conciliação mensal de extratos e notas',
          categoria: 'contabil',
          descricao: 'Recebimento e conciliação bancária de todas as empresas ativas.',
          frequencia: 'mensal',
          diaVencimento: 5,
          antecedenciaDias: 3,
          responsavel: DEFAULT_PROVIDER.contador,
          ativo: true,
          concluidos: [],
          criadoEm: todayIso(),
          modelo: true,
        },
      ];
      return seededTasks;
    })(),
    clientMessages: [
      {
        id: 'modelo-chat-1',
        cli: 'modelo-c1',
        senderRole: 'contador',
        senderName: 'Adenilson de Lima Luna',
        topic: 'solicitacao',
        refLabel: 'Solicitação: Extrato bancário mensal consolidado',
        text: 'Bom dia! Por gentileza, enviar o extrato bancário consolidado em PDF para fechamento contábil do mês.',
        createdAt: Date.now() - 86400000,
        modelo: true,
      },
      {
        id: 'modelo-chat-2',
        cli: 'modelo-c1',
        senderRole: 'cliente',
        senderName: 'Empresa Modelo Ltda (exemplo)',
        topic: 'solicitacao',
        refLabel: 'Solicitação: Extrato bancário mensal consolidado',
        text: 'Olá! Já solicitamos ao financeiro e anexaremos pelo portal até amanhã.',
        createdAt: Date.now() - 43200000,
        modelo: true,
      },
    ],
    audit: createSeedAuditEvents(),
    team: [
      {
        id: 'contador-padrao-1',
        nome: DEFAULT_PROVIDER.contador,
        docTipo: 'cpf',
        documento: DEFAULT_PROVIDER.cpf,
        user: DEFAULT_PROVIDER.cpf.replace(/\D/g, '') || 'adenilson',
        email: DEFAULT_PROVIDER.email,
        telefone: DEFAULT_PROVIDER.contato,
        cargo: 'Contador Responsável Técnico',
        papel: 'auditor',
        ativo: true,
        isAccountant: true,
        crc: 'CRC/AC 001245/O-9',
        accountantDefault: true,
        permissions: { ...DEFAULT_STAFF_PERMISSIONS.auditor },
        ultimoAcesso: Date.now(),
        criadoEm: todayIso(),
      },
    ],
    accountants: [createDefaultAccountantSeed(DEFAULT_PROVIDER)],
    generatedContracts: (() => {
      const seedAccountant = createDefaultAccountantSeed(DEFAULT_PROVIDER);
      const resolvedSeedAccountant = {
        id: seedAccountant.id,
        nome: seedAccountant.nome,
        crc: seedAccountant.crc,
        cpf: seedAccountant.cpf,
        cargo: seedAccountant.cargo || 'Contador Responsável',
        email: seedAccountant.email || DEFAULT_PROVIDER.email,
        telefone: seedAccountant.telefone || DEFAULT_PROVIDER.contato,
      };
      const seedForm = createDefaultContractFormData(
        'prestacao_servicos_contabeis',
        client,
        resolvedSeedAccountant,
        DEFAULT_PROVIDER,
      );
      const numero = `CT-${todayIso().slice(0, 4)}-001-PSC`;
      const built = buildContractDocument(
        seedForm,
        resolvedSeedAccountant,
        DEFAULT_PROVIDER,
        numero,
      );
      return [
        {
          id: 'modelo-gct-1',
          numero,
          template: 'prestacao_servicos_contabeis' as const,
          titulo: built.legalTitle,
          clientId: client.id,
          clientName: client.nome,
          accountantId: seedAccountant.id,
          accountantName: seedAccountant.nome,
          accountantCrc: seedAccountant.crc,
          accountantCpf: seedAccountant.cpf,
          status: 'aguardando_assinatura' as const,
          createdAt: todayIso(),
          formData: seedForm,
          renderedText: built.fullText,
        },
      ];
    })(),
    quotes: createSeededQuotes(client, todayIso()),
    clientIssuedReceipts: [],
    clientFeedbacks: [],
    supportTickets: [],
    notificationHistory: createSeedNotificationHistory([client], todayIso()),
    chartAccounts: DEFAULT_CHART_OF_ACCOUNTS.map((acc) => ({ ...acc })),
    journalEntries: [
      {
        id: 'apex-je-1',
        cli: SELF_OFFICE_CLIENT_ID,
        data: todayIso(),
        numero: 'LC-0001',
        historico: 'Receita de mensalidades de planos — Escritório próprio',
        documentoRef: 'REC 0001',
        lines: [
          {
            id: 'apex-je-1-d',
            accountId: 'acc-1.1.01.02',
            accountCode: '1.1.01.02',
            accountName: 'Bancos Conta Movimento',
            tipo: 'D',
            valor: 4850,
          },
          {
            id: 'apex-je-1-c',
            accountId: 'acc-3.1.01.01',
            accountCode: '3.1.01.01',
            accountName: 'Receita de Prestação de Serviços',
            tipo: 'C',
            valor: 4850,
          },
        ],
        origem: 'manual',
        criadoEm: todayIso(),
        modelo: true,
      },
      {
        id: 'apex-je-2',
        cli: SELF_OFFICE_CLIENT_ID,
        data: offsetIso(-2),
        numero: 'LC-0002',
        historico: 'Licenciamento de sistemas contábeis e infraestrutura digital',
        documentoRef: 'NF 312',
        lines: [
          {
            id: 'apex-je-2-d',
            accountId: 'acc-5.2.01.04',
            accountCode: '5.2.01.04',
            accountName: 'Material de Escritório, Softwares e Sistemas',
            tipo: 'D',
            valor: 790,
          },
          {
            id: 'apex-je-2-c',
            accountId: 'acc-1.1.01.02',
            accountCode: '1.1.01.02',
            accountName: 'Bancos Conta Movimento',
            tipo: 'C',
            valor: 790,
          },
        ],
        origem: 'manual',
        criadoEm: todayIso(),
        modelo: true,
      },
      ...createSeededJournalEntries('modelo-c1'),
    ],
    fiscalInvoices: createSampleFiscalXmlFiles(client.nome, client.doc, todayIso())
      .map((sample) =>
        parseFiscalXmlContent(sample.content, {
          clientId: 'modelo-c1',
          clientDoc: client.doc,
          filename: sample.filename,
          today: todayIso(),
        }),
      )
      .filter((inv): inv is NonNullable<typeof inv> => Boolean(inv))
      .map((inv) => ({ ...inv, modelo: true })),
    importedOfxFitIds: [],
    radarNicheTagsByUrl: {},
    radarConsumptionLogs: createSeededRadarConsumptionLogs([apexSelfClient, client], todayIso()),
    suppliers: [
      {
        id: 'modelo-sup-1',
        codigo: 'FOR-0001',
        cli: SELF_OFFICE_CLIENT_ID,
        visivelPortal: false,
        tipoPessoa: 'pj',
        razaoSocial: 'Imobiliária Central (exemplo)',
        nomeFantasia: 'Imobiliária Central',
        documento: '14.555.666/0001-77',
        categoria: 'imoveis',
        status: 'ativo',
        contatoNome: 'Roberto Almeida',
        contatoCargo: 'Gestor de Locações',
        telefone: '(68) 3322-4100',
        whatsapp: '(68) 99912-4100',
        email: 'locacao@imobiliariacentral.com.br',
        emailFinanceiro: 'cobranca@imobiliariacentral.com.br',
        endereco: 'Av. Coronel Mâncio Lima, nº 410, Centro, CEP 69980-000, Cruzeiro do Sul/AC',
        enderecoDetalhado: {
          cep: '69980-000',
          logradouro: 'Av. Coronel Mâncio Lima',
          numero: '410',
          complemento: 'Sala 201',
          bairro: 'Centro',
          cidade: 'Cruzeiro do Sul',
          uf: 'AC',
        },
        dadosBancarios: {
          banco: 'Banco do Brasil (001)',
          agencia: '0418-9',
          conta: '22341-0',
          tipoConta: 'corrente',
          titular: 'Imobiliária Central Ltda',
          pixTipo: 'cnpj',
          pixChave: '14.555.666/0001-77',
          formaPagamentoPadrao: 'Boleto',
          prazoPadrao: 'Mensal (dia fixo)',
          diaVencimentoPadrao: 10,
        },
        dadosFiscais: {
          inscricaoMunicipal: 'IM-004128',
          regimeTributario: 'lucro_presumido',
          cnaePrincipal: '68.21-8-02 — Corretagem no aluguel de imóveis',
          retencaoIrrf: true,
          contaContabilSugerida: '5.2.01.01 — Aluguéis e Condomínios',
          centroCustoPadrao: 'Administrativo',
        },
        condicoesComerciais: 'Reajuste anual pelo IGPM. Envio do boleto até o dia 02.',
        origem: 'escritorio',
        criadoEm: offsetIso(-45),
        atualizadoEm: offsetIso(-10),
        criadoPor: 'Administrador',
        modelo: true,
      },
      {
        id: 'modelo-sup-2',
        codigo: 'FOR-0002',
        cli: 'modelo-c1',
        visivelPortal: true,
        tipoPessoa: 'pj',
        razaoSocial: 'Distribuidora Amazônica de Insumos Ltda (exemplo)',
        nomeFantasia: 'Amazônica Suprimentos',
        documento: '28.777.888/0001-44',
        categoria: 'mercadorias',
        status: 'ativo',
        contatoNome: 'Fernanda Costa',
        contatoCargo: 'Executiva Comercial',
        telefone: '(68) 3224-8890',
        whatsapp: '(68) 99988-2211',
        email: 'vendas@amazonicasuprimentos.com.br',
        emailFinanceiro: 'financeiro@amazonicasuprimentos.com.br',
        site: 'https://amazonicasuprimentos.com.br',
        endereco: 'Rodovia AC-405, Km 4, Distrito Industrial, CEP 69980-000, Cruzeiro do Sul/AC',
        enderecoDetalhado: {
          cep: '69980-000',
          logradouro: 'Rodovia AC-405',
          numero: 'Km 4',
          complemento: 'Galpão B',
          bairro: 'Distrito Industrial',
          cidade: 'Cruzeiro do Sul',
          uf: 'AC',
        },
        dadosBancarios: {
          banco: 'Itaú Unibanco (341)',
          agencia: '3912',
          conta: '88410-5',
          tipoConta: 'corrente',
          titular: 'Distribuidora Amazônica de Insumos Ltda',
          pixTipo: 'cnpj',
          pixChave: '28.777.888/0001-44',
          formaPagamentoPadrao: 'Pix',
          prazoPadrao: '30 dias',
          limiteCredito: 35000,
        },
        dadosFiscais: {
          inscricaoEstadual: '01.045.882/001-90',
          regimeTributario: 'lucro_real',
          cnaePrincipal: '46.91-5-00 — Comércio atacadista de mercadorias em geral',
          contaContabilSugerida: '1.1.04.01 — Estoque de Mercadorias',
          centroCustoPadrao: 'Compras / Operação',
        },
        condicoesComerciais: 'Desconto de 3% para pagamento via PIX antecipado.',
        origem: 'escritorio',
        criadoEm: offsetIso(-25),
        atualizadoEm: offsetIso(-5),
        criadoPor: 'Administrador',
        modelo: true,
      },
      {
        id: 'modelo-sup-3',
        codigo: 'FOR-0003',
        cli: 'modelo-c1',
        visivelPortal: true,
        tipoPessoa: 'pj',
        razaoSocial: 'Nuvem Fiscal & Sistemas Integrados S/A (exemplo)',
        nomeFantasia: 'Nuvem Sistemas',
        documento: '39.111.222/0001-19',
        categoria: 'tecnologia',
        status: 'homologacao',
        contatoNome: 'Lucas Ferreira',
        contatoCargo: 'Sucesso do Cliente',
        telefone: '(11) 4004-9120',
        email: 'contas@nuvemsistemas.com.br',
        dadosBancarios: {
          banco: 'Banco Inter (077)',
          agencia: '0001',
          conta: '9041288-2',
          tipoConta: 'pagamento',
          pixTipo: 'email',
          pixChave: 'financeiro@nuvemsistemas.com.br',
          formaPagamentoPadrao: 'Pix',
          prazoPadrao: 'Mensal (dia fixo)',
          diaVencimentoPadrao: 15,
        },
        dadosFiscais: {
          inscricaoMunicipal: '4498120-1',
          regimeTributario: 'lucro_presumido',
          retencaoIss: true,
          retencaoCsrf: true,
          contaContabilSugerida: '5.2.01.04 — Softwares e Sistemas',
          centroCustoPadrao: 'Tecnologia / TI',
        },
        origem: 'escritorio',
        criadoEm: offsetIso(-12),
        atualizadoEm: offsetIso(-3),
        criadoPor: 'Administrador',
        modelo: true,
      },
    ],
    companyCustomers: buildDefaultDemoCompanyCustomers('modelo-c1', todayIso()),
  };
};
