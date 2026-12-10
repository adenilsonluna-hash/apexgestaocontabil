import {
  AppState,
  AuditLogItem,
  Client,
  ClientUploadItem,
  CompanyBalanceRecord,
  Contract,
  DocumentItem,
  FiscalInvoice,
  GeneratedContractRecord,
  HrEmployee,
  HrMonthlyPayroll,
  HrRequest,
  InformationVisibility,
  JournalEntry,
  LedgerEntry,
  RecurringTask,
  ReviewConferenceStatus,
  TaxObligationReminder,
} from '../types/apex';
import { getDocCategory, roundCurrency, sumValues } from './finance';
import { todayIso } from './format';
import {
  buildCompanyChecklist,
  getClientBalanceRecord,
  ResolvedChecklistRow,
} from './companyChecklists';
import {
  resolveDocumentConferenceStatus,
  resolveDocumentVisibility,
} from './governancePermissions';

export interface XrayProvenanceItem {
  id: string;
  titulo: string;
  categoria: string;
  origem: 'cliente' | 'escritorio';
  visibilidade: InformationVisibility;
  conferencia: ReviewConferenceStatus;
  cadastradoPor: string;
  atualizadoEm: string;
}

export interface CompanyXraySnapshot {
  client: Client;
  refDate: string;
  currentYear: string;
  fedByClient: XrayProvenanceItem[];
  registeredByOffice: XrayProvenanceItem[];
  documents: DocumentItem[];
  pendingClientUploads: ClientUploadItem[];
  contracts: Contract[];
  generatedContracts: GeneratedContractRecord[];
  receivables: LedgerEntry[];
  financialTotals: {
    mrr: number;
    emAberto: number;
    emAtraso: number;
    recebidoAno: number;
  };
  accounting: {
    journalEntries: JournalEntry[];
    bookkeepingCount: number;
    lockDate?: string;
    balance: CompanyBalanceRecord;
  };
  fiscal: {
    invoices: FiscalInvoice[];
    totalVolume: number;
    guides: DocumentItem[];
    taxReminders: TaxObligationReminder[];
  };
  hr: {
    employees: HrEmployee[];
    requests: HrRequest[];
    payrolls: HrMonthlyPayroll[];
    activePayrollTotal: number;
  };
  obligations: {
    recurringTasks: RecurringTask[];
    checklist: ResolvedChecklistRow[];
    openCount: number;
    overdueCount: number;
    awaitingClientCount: number;
  };
  auditHistory: AuditLogItem[];
}

export const buildCompanyXray = (
  state: AppState,
  clientId: string,
  refToday = todayIso(),
): CompanyXraySnapshot | null => {
  const client = (state.c || []).find((c) => c.id === clientId);
  if (!client) return null;

  const currentYear = refToday.slice(0, 4);
  const documents = (state.d || [])
    .filter((d) => d.cli === client.id)
    .sort((a, b) => (b.atualizadoEm || b.data || '').localeCompare(a.atualizadoEm || a.data || ''));
  const pendingClientUploads = (state.clientUploads || []).filter((u) => u.cli === client.id);
  const contracts = (state.m || []).filter((m) => m.cli === client.id);
  const generatedContracts = (state.generatedContracts || []).filter(
    (g) => g.clientId === client.id,
  );
  const receivables = (state.l || [])
    .filter((l) => l.tipo === 'r' && l.cli === client.id)
    .sort((a, b) => b.venc.localeCompare(a.venc));

  const mrr = sumValues(contracts.filter((c) => !c.fim || c.fim >= refToday));
  const emAberto = sumValues(
    receivables
      .filter((l) => !l.pago)
      .map((l) => ({ valor: l.valor })),
  );
  const emAtraso = sumValues(
    receivables
      .filter((l) => !l.pago && l.venc < refToday)
      .map((l) => ({ valor: l.valor })),
  );
  const recebidoAno = sumValues(
    receivables.filter((l) => l.pago && l.pago.startsWith(currentYear)),
  );

  const journalEntries = (state.journalEntries || [])
    .filter((j) => j.cli === client.id)
    .sort((a, b) => b.data.localeCompare(a.data));
  const bookkeepingCount = (state.bookkeepingEntries || []).filter(
    (b) => b.cli === client.id,
  ).length;
  const balance = getClientBalanceRecord(state, client, currentYear);

  const invoices = (state.fiscalInvoices || [])
    .filter((f) => f.cli === client.id)
    .sort((a, b) => b.dataEmissao.localeCompare(a.dataEmissao));
  const totalVolume = roundCurrency(
    invoices.reduce((acc, inv) => acc + Number(inv.valorTotal || 0), 0),
  );
  const guides = documents.filter((d) => getDocCategory(d) === 'guia');
  const taxReminders = (state.taxReminders || []).filter((r) => r.cli === client.id);

  const employees = (state.hrEmployees || []).filter((e) => e.cli === client.id);
  const requests = (state.hrRequests || []).filter((r) => r.cli === client.id);
  const payrolls = (state.hrPayrolls || []).filter((p) => p.cli === client.id);
  const activePayrollTotal = roundCurrency(
    employees
      .filter((e) => e.status === 'ativo')
      .reduce((acc, e) => acc + Number(e.salario || 0), 0),
  );

  const recurringTasks = (state.recurringTasks || []).filter((t) => t.cli === client.id);
  const checklist = buildCompanyChecklist(state, client, refToday);
  const openCount = checklist.filter((r) => r.status !== 'concluido').length;
  const overdueCount = checklist.filter((r) => r.status === 'atrasado' || r.isOverdue).length;
  const awaitingClientCount = checklist.filter((r) => r.status === 'aguardando_cliente').length;

  // Proveniência: alimentado pelo cliente vs cadastrado pelo escritório
  const fedByClient: XrayProvenanceItem[] = [];
  const registeredByOffice: XrayProvenanceItem[] = [];

  pendingClientUploads.forEach((up) => {
    fedByClient.push({
      id: `up-${up.id}`,
      titulo: up.n,
      categoria: 'Envio no Portal (arquivo)',
      origem: 'cliente',
      visibilidade: 'aguardando_aprovacao',
      conferencia: up.conferencia || 'pendente_conferencia',
      cadastradoPor: up.enviadoPor || client.nome,
      atualizadoEm: up.dt,
    });
  });

  documents.forEach((doc) => {
    const isClient = doc.origem === 'cliente';
    const item: XrayProvenanceItem = {
      id: `doc-${doc.id}`,
      titulo: doc.nome,
      categoria: getDocCategory(doc) === 'guia' ? 'Guia fiscal' : getDocCategory(doc) === 'recibo' ? 'Recibo' : 'Documento',
      origem: isClient ? 'cliente' : 'escritorio',
      visibilidade: resolveDocumentVisibility(doc),
      conferencia: resolveDocumentConferenceStatus(doc),
      cadastradoPor: doc.cadastradoPor || (isClient ? client.nome : state.config.prest.contador || 'Escritório'),
      atualizadoEm: doc.atualizadoEm || doc.data,
    };
    if (isClient) fedByClient.push(item);
    else registeredByOffice.push(item);
  });

  requests.forEach((req) => {
    const isClient = req.solicitadoPor === 'empresa';
    const item: XrayProvenanceItem = {
      id: `hrreq-${req.id}`,
      titulo: `${req.tipo.toUpperCase()} — ${req.funcionarioNome}`,
      categoria: 'Departamento Pessoal',
      origem: isClient ? 'cliente' : 'escritorio',
      visibilidade: 'compartilhado',
      conferencia: req.status === 'concluido' ? 'aprovado' : 'pendente_conferencia',
      cadastradoPor: req.solicitanteNome || (isClient ? client.nome : 'Escritório'),
      atualizadoEm: req.atualizadoEm || req.criadoEm,
    };
    if (isClient) fedByClient.push(item);
    else registeredByOffice.push(item);
  });

  (state.clientIssuedReceipts || [])
    .filter((r) => r.cli === client.id)
    .forEach((rec) => {
      fedByClient.push({
        id: `clirec-${rec.id}`,
        titulo: `Recibo ${rec.numero} — ${rec.pagadorNome}`,
        categoria: 'Recibo emitido pelo cliente',
        origem: 'cliente',
        visibilidade: 'compartilhado',
        conferencia: 'conferido',
        cadastradoPor: client.nome,
        atualizadoEm: rec.data,
      });
    });

  // Histórico de alterações relacionado à empresa
  const nameLower = client.nome.toLowerCase();
  const docClean = (client.doc || '').replace(/\D/g, '');
  const auditHistory = [...(state.audit || [])]
    .filter((a) => {
      const hay = `${a.a} ${a.q}`.toLowerCase();
      return (
        hay.includes(nameLower) ||
        hay.includes(client.id.toLowerCase()) ||
        (docClean.length >= 8 && hay.replace(/\D/g, '').includes(docClean))
      );
    })
    .sort((a, b) => b.t - a.t)
    .slice(0, 40);

  return {
    client,
    refDate: refToday,
    currentYear,
    fedByClient: fedByClient.sort((a, b) => b.atualizadoEm.localeCompare(a.atualizadoEm)),
    registeredByOffice: registeredByOffice.sort((a, b) =>
      b.atualizadoEm.localeCompare(a.atualizadoEm),
    ),
    documents,
    pendingClientUploads,
    contracts,
    generatedContracts,
    receivables,
    financialTotals: {
      mrr,
      emAberto,
      emAtraso,
      recebidoAno,
    },
    accounting: {
      journalEntries,
      bookkeepingCount,
      lockDate: state.accountingLockDateByClient?.[client.id],
      balance,
    },
    fiscal: {
      invoices,
      totalVolume,
      guides,
      taxReminders,
    },
    hr: {
      employees,
      requests,
      payrolls,
      activePayrollTotal,
    },
    obligations: {
      recurringTasks,
      checklist,
      openCount,
      overdueCount,
      awaitingClientCount,
    },
    auditHistory,
  };
};
