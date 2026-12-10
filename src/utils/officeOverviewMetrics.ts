import { AppState, BalanceStatus, Client } from '../types/apex';
import {
  daysBetween,
  getClientInfo,
  getDocCategory,
  getEntryRealizedEntries,
  getEntryRemainingAmount,
  roundCurrency,
  sumValues,
} from './finance';
import { todayIso } from './format';
import {
  buildCompanyChecklist,
  getClientBalanceRecord,
  ResolvedChecklistRow,
} from './companyChecklists';
import { resolveDocumentConferenceStatus } from './governancePermissions';
import { isSelfOfficeClient } from './selfOfficeClient';
import { excludeIntercompanyEntries } from './intercompany';

export interface TeamProductivityItem {
  responsavel: string;
  pendentes: number;
  atrasadas: number;
  concluidas: number;
  total: number;
  produtividadePct: number;
}

export interface CompanyComplianceSummary {
  clientId: string;
  clientName: string;
  status: 'ativo' | 'inativo' | 'em_implantacao';
  regular: boolean;
  pendenciasCount: number;
  atrasadasCount: number;
  aguardandoClienteCount: number;
  documentosFaltantes: number;
  aguardandoConferencia: number;
  balanceStatus: BalanceStatus;
}

export interface OfficeExecutiveOverview {
  refDate: string;
  currentMonth: string;
  currentYear: string;
  companies: {
    total: number;
    ativas: number;
    inativas: number;
    emImplantacao: number;
    regulares: number;
    comPendencias: number;
  };
  documents: {
    completos: number;
    faltantes: number;
    aguardandoConferencia: number;
    totalArquivos: number;
  };
  pendingsByArea: {
    fiscal: number;
    contabil: number;
    trabalhista: number;
    cadastroEDocs: number;
    totalAbertas: number;
    aguardandoCliente: number;
  };
  obligations: {
    vencidas: number;
    proximasVencimento: number;
    cumpridas: number;
  };
  balances: {
    pendente: number;
    emElaboracao: number;
    concluido: number;
    entregue: number;
    totalAplicaveis: number;
  };
  financial: {
    faturamentoMes: number;
    honorariosMrr: number;
    recebimentosMes: number;
    inadimplenciaValor: number;
    inadimplenciaQtd: number;
    inadimplenciaPct: number;
  };
  tasksAndTeam: {
    pendentes: number;
    atrasadas: number;
    concluidas: number;
    produtividadeGeralPct: number;
    porResponsavel: TeamProductivityItem[];
  };
  companySummaries: CompanyComplianceSummary[];
  allChecklistRows: ResolvedChecklistRow[];
}

export const buildOfficeExecutiveOverview = (
  state: AppState,
  refToday = todayIso(),
): OfficeExecutiveOverview => {
  const currentMonth = refToday.slice(0, 7);
  const currentYear = refToday.slice(0, 4);

  const clients = state.c || [];
  let ativas = 0;
  let inativas = 0;
  let emImplantacao = 0;
  let regulares = 0;
  let comPendencias = 0;

  let docsCompletos = 0;
  let docsFaltantes = 0;
  let docsAguardandoConferencia = 0;

  const balancesCount = {
    pendente: 0,
    emElaboracao: 0,
    concluido: 0,
    entregue: 0,
    totalAplicaveis: 0,
  };

  const allChecklistRows: ResolvedChecklistRow[] = [];
  const companySummaries: CompanyComplianceSummary[] = [];

  clients.forEach((client: Client) => {
    const status = client.st || 'ativo';
    if (status === 'inativo') {
      inativas += 1;
    } else if (status === 'em_implantacao') {
      emImplantacao += 1;
    } else {
      ativas += 1;
    }

    const clientDocs = (state.d || []).filter((d) => d.cli === client.id);
    const clientUploads = (state.clientUploads || []).filter((u) => u.cli === client.id);

    const reviewedDocs = clientDocs.filter(
      (d) => resolveDocumentConferenceStatus(d) !== 'pendente_conferencia',
    ).length;
    const unreviewedDocs =
      clientDocs.filter((d) => resolveDocumentConferenceStatus(d) === 'pendente_conferencia')
        .length +
      clientUploads.filter((u) => u.conferencia !== 'aprovado').length;

    docsCompletos += reviewedDocs;
    docsAguardandoConferencia += unreviewedDocs;

    const checklist = status === 'inativo' ? [] : buildCompanyChecklist(state, client, refToday);
    allChecklistRows.push(...checklist);

    const openChecklist = checklist.filter((r) => r.status !== 'concluido');
    const overdueChecklist = openChecklist.filter((r) => r.status === 'atrasado' || r.isOverdue);
    const awaitingClient = openChecklist.filter((r) => r.status === 'aguardando_cliente');
    const missingDocsForClient = openChecklist.filter(
      (r) =>
        r.area === 'documentos' &&
        (r.descricao.toLowerCase().includes('faltante') ||
          r.descricao.toLowerCase().includes('solicitação de documento')),
    ).length;

    docsFaltantes += missingDocsForClient;

    const bal = getClientBalanceRecord(state, client, currentYear);
    if (status !== 'inativo' && (client.regime || 'simples_nacional') !== 'mei') {
      balancesCount.totalAplicaveis += 1;
      if (bal.status === 'pendente') balancesCount.pendente += 1;
      else if (bal.status === 'em_elaboracao') balancesCount.emElaboracao += 1;
      else if (bal.status === 'concluido') balancesCount.concluido += 1;
      else balancesCount.entregue += 1;
    }

    const clientFin = getClientInfo(client, state.l || [], refToday);
    const hasPendingIssues =
      openChecklist.length > 0 || clientFin.overdueEntries.length > 0 || unreviewedDocs > 0;

    if (status !== 'inativo') {
      if (hasPendingIssues) comPendencias += 1;
      else regulares += 1;
    }

    companySummaries.push({
      clientId: client.id,
      clientName: client.nome,
      status,
      regular: !hasPendingIssues,
      pendenciasCount: openChecklist.length,
      atrasadasCount: overdueChecklist.length,
      aguardandoClienteCount: awaitingClient.length,
      documentosFaltantes: missingDocsForClient,
      aguardandoConferencia: unreviewedDocs,
      balanceStatus: bal.status,
    });
  });

  // Pendências por área
  const openRows = allChecklistRows.filter((r) => r.status !== 'concluido');
  const pendFiscal = openRows.filter((r) => r.area === 'fiscal' || r.area === 'tributario').length;
  const pendContabil = openRows.filter((r) => r.area === 'contabilidade').length;
  const pendTrabalhista = openRows.filter((r) => r.area === 'pessoal').length;
  const pendCadastroDocs = openRows.filter(
    (r) => r.area === 'cadastro' || r.area === 'documentos',
  ).length;
  const aguardandoClienteTotal = openRows.filter((r) => r.status === 'aguardando_cliente').length;

  // Obrigações vencidas vs próximas do vencimento (próximos 15 dias)
  const obligationRows = allChecklistRows.filter(
    (r) =>
      r.area === 'fiscal' ||
      r.area === 'tributario' ||
      r.area === 'contabilidade' ||
      r.area === 'pessoal',
  );
  const obrigVencidas = obligationRows.filter(
    (r) => r.status !== 'concluido' && Boolean(r.prazo) && (r.prazo as string) < refToday,
  ).length;
  const obrigProximas = obligationRows.filter((r) => {
    if (r.status === 'concluido' || !r.prazo) return false;
    const diff = daysBetween(refToday, r.prazo);
    return diff >= 0 && diff <= 15;
  }).length;
  const obrigCumpridas = obligationRows.filter((r) => r.status === 'concluido').length;

  // Financeiro real (faturamento, honorários, recebimentos e inadimplência — sem duplicidade intercompany)
  const allEntries = excludeIntercompanyEntries(state.l || [], state.c || []);
  const receivables = allEntries.filter((l) => l.tipo === 'r');
  const faturamentoMes = sumValues(
    receivables.filter((l) => String(l.venc || '').startsWith(currentMonth)),
  );
  const recebimentosMes = sumValues(
    receivables.flatMap((l) =>
      getEntryRealizedEntries(l).filter((b) => String(b.data || '').startsWith(currentMonth)),
    ),
  );
  const clientsByIdForMrr = new Map((state.c || []).map((c) => [c.id, c]));
  const activeContracts = (state.m || []).filter((m) => {
    if (m.status === 'cancelado' || m.status === 'suspenso') return false;
    if (m.fim && m.fim < refToday) return false;
    const owner = clientsByIdForMrr.get(m.cli);
    return !(owner && isSelfOfficeClient(owner));
  });
  const honorariosMrr = sumValues(activeContracts);

  const openReceivables = receivables.filter((l) => getEntryRemainingAmount(l) > 0);
  const overdueReceivables = openReceivables.filter((l) => l.venc < refToday);
  const inadimplenciaValor = sumValues(
    overdueReceivables.map((l) => ({ valor: getEntryRemainingAmount(l) })),
  );
  const totalReceivableBase = roundCurrency(
    sumValues(openReceivables.map((l) => ({ valor: getEntryRemainingAmount(l) }))) +
      recebimentosMes,
  );
  const inadimplenciaPct =
    totalReceivableBase > 0
      ? Math.min(100, Math.round((inadimplenciaValor / totalReceivableBase) * 1000) / 10)
      : 0;

  // Tarefas pendentes e produtividade da equipe
  const teamMap = new Map<
    string,
    { pendentes: number; atrasadas: number; concluidas: number }
  >();
  const ensureMember = (name: string) => {
    const clean = (name || '').trim() || 'Equipe Contábil';
    const cur = teamMap.get(clean);
    if (cur) return cur;
    const created = { pendentes: 0, atrasadas: 0, concluidas: 0 };
    teamMap.set(clean, created);
    return created;
  };

  allChecklistRows.forEach((row) => {
    const bucket = ensureMember(row.responsavel);
    if (row.status === 'concluido') {
      bucket.concluidas += 1;
    } else {
      bucket.pendentes += 1;
      if (row.status === 'atrasado' || row.isOverdue) {
        bucket.atrasadas += 1;
      }
    }
  });

  const porResponsavel: TeamProductivityItem[] = [...teamMap.entries()]
    .map(([responsavel, stats]) => {
      const total = stats.pendentes + stats.concluidas;
      return {
        responsavel,
        pendentes: stats.pendentes,
        atrasadas: stats.atrasadas,
        concluidas: stats.concluidas,
        total,
        produtividadePct: total > 0 ? Math.round((stats.concluidas / total) * 100) : 100,
      };
    })
    .sort((a, b) => b.total - a.total || b.produtividadePct - a.produtividadePct);

  const totalTasksConcluidas = allChecklistRows.filter((r) => r.status === 'concluido').length;
  const totalTasksPendentes = openRows.length;
  const totalTasksAtrasadas = openRows.filter(
    (r) => r.status === 'atrasado' || r.isOverdue,
  ).length;
  const totalTasksAll = totalTasksConcluidas + totalTasksPendentes;
  const produtividadeGeralPct =
    totalTasksAll > 0 ? Math.round((totalTasksConcluidas / totalTasksAll) * 100) : 100;

  return {
    refDate: refToday,
    currentMonth,
    currentYear,
    companies: {
      total: clients.length,
      ativas,
      inativas,
      emImplantacao,
      regulares,
      comPendencias,
    },
    documents: {
      completos: docsCompletos,
      faltantes: docsFaltantes,
      aguardandoConferencia: docsAguardandoConferencia,
      totalArquivos: (state.d || []).filter((d) => getDocCategory(d) !== 'recibo').length + (state.clientUploads || []).length,
    },
    pendingsByArea: {
      fiscal: pendFiscal,
      contabil: pendContabil,
      trabalhista: pendTrabalhista,
      cadastroEDocs: pendCadastroDocs,
      totalAbertas: openRows.length,
      aguardandoCliente: aguardandoClienteTotal,
    },
    obligations: {
      vencidas: obrigVencidas,
      proximasVencimento: obrigProximas,
      cumpridas: obrigCumpridas,
    },
    balances: balancesCount,
    financial: {
      faturamentoMes: roundCurrency(faturamentoMes),
      honorariosMrr: roundCurrency(honorariosMrr),
      recebimentosMes: roundCurrency(recebimentosMes),
      inadimplenciaValor: roundCurrency(inadimplenciaValor),
      inadimplenciaQtd: overdueReceivables.length,
      inadimplenciaPct,
    },
    tasksAndTeam: {
      pendentes: totalTasksPendentes,
      atrasadas: totalTasksAtrasadas,
      concluidas: totalTasksConcluidas,
      produtividadeGeralPct,
      porResponsavel,
    },
    companySummaries: companySummaries.sort(
      (a, b) => b.atrasadasCount - a.atrasadasCount || b.pendenciasCount - a.pendenciasCount,
    ),
    allChecklistRows,
  };
};
