import { AppState, Client } from '../types/apex';
import { getEntryPaidAmount, getEntryRemainingAmount } from './finance';
import { todayIso } from './format';
import { isSelfOfficeClient } from './selfOfficeClient';

export interface ClientCompanyIndicatorRow {
  clientId: string;
  codigo: string;
  nome: string;
  regime: string;
  honorariosAberto: number;
  honorariosVencido: number;
  contasClientesAberto: number;
  colaboradoresAtivos: number;
  folhaBaseMensal: number;
  esocialPendentes: number;
  guiasDpAberto: number;
  rescisoesAbertas: number;
  hasAlert: boolean;
}

export interface DashboardConsolidatedClientIndicators {
  scopeLabel: string;
  isSingleCompanyScope: boolean;
  financial: {
    companiesMonitored: number;
    honorariosRecebidosMes: number;
    honorariosAberto: number;
    honorariosVencidos: number;
    empresasInadimplentes: number;
    taxaAdimplenciaPct: number;
    clientesReceberAberto: number;
    clientesPagarAberto: number;
    clientesVencidosTotal: number;
  };
  labor: {
    empresasComFolha: number;
    colaboradoresAtivos: number;
    colaboradoresAfastados: number;
    colaboradoresEmFerias: number;
    folhaSalarialMensal: number;
    feriasAVencer60d: number;
    rescisoesEmAndamento: number;
    esocialPendentes: number;
    esocialErros: number;
    guiasTrabalhistasAbertoCount: number;
    guiasTrabalhistasAbertoValor: number;
  };
  topCompanies: ClientCompanyIndicatorRow[];
}

const addDaysIso = (isoDate: string, days: number): string => {
  const dt = new Date(`${isoDate.slice(0, 10)}T12:00:00`);
  if (Number.isNaN(dt.getTime())) return isoDate;
  dt.setDate(dt.getDate() + days);
  return dt.toISOString().slice(0, 10);
};

/**
 * Pure, read-only aggregator for the Painel Geral's consolidated Financial and Labor/DP
 * client-company widgets. Never fabricates numbers and strictly respects active company scope.
 */
export function buildDashboardClientIndicators(
  state: AppState,
  activeClient?: Client | null,
  refToday?: string,
): DashboardConsolidatedClientIndicators {
  const today = refToday || todayIso();
  const currentMonth = today.slice(0, 7);
  const plus60d = addDaysIso(today, 60);

  const isSingleCompanyScope = Boolean(activeClient);
  const scopedClients: Client[] = activeClient
    ? [activeClient]
    : (state.c || []).filter((c) => c.st !== 'inativo' && !isSelfOfficeClient(c));

  const fallbackAllClients =
    scopedClients.length > 0 ? scopedClients : (state.c || []).filter((c) => c.st !== 'inativo');
  const clientIdSet = new Set(fallbackAllClients.map((c) => c.id));

  // Financial metrics across scoped client companies
  let honorariosRecebidosMes = 0;
  let honorariosAberto = 0;
  let honorariosVencidos = 0;
  const overdueCompanyIds = new Set<string>();

  const perCompanyMap = new Map<string, ClientCompanyIndicatorRow>();
  for (const c of fallbackAllClients) {
    perCompanyMap.set(c.id, {
      clientId: c.id,
      codigo: c.codigo || '—',
      nome: c.nome,
      regime: c.regime || 'simples_nacional',
      honorariosAberto: 0,
      honorariosVencido: 0,
      contasClientesAberto: 0,
      colaboradoresAtivos: 0,
      folhaBaseMensal: 0,
      esocialPendentes: 0,
      guiasDpAberto: 0,
      rescisoesAbertas: 0,
      hasAlert: false,
    });
  }

  for (const l of state.l || []) {
    if (l.tipo !== 'r' || !l.cli || !clientIdSet.has(l.cli)) continue;
    const rem = getEntryRemainingAmount(l);
    const paid = getEntryPaidAmount(l);
    const paidDate = String(l.pago || '').slice(0, 7);
    if (paid > 0 && (paidDate === currentMonth || (!paidDate && String(l.venc || '').slice(0, 7) === currentMonth && rem <= 0.009))) {
      honorariosRecebidosMes += paid;
    }
    if (rem > 0.009) {
      honorariosAberto += rem;
      const row = perCompanyMap.get(l.cli);
      if (row) row.honorariosAberto += rem;
      if (l.venc && l.venc < today) {
        honorariosVencidos += rem;
        overdueCompanyIds.add(l.cli);
        if (row) {
          row.honorariosVencido += rem;
          row.hasAlert = true;
        }
      }
    }
  }

  let clientesReceberAberto = 0;
  let clientesPagarAberto = 0;
  let clientesVencidosTotal = 0;

  for (const bill of state.clientFinancialBills || []) {
    if (!bill.cli || !clientIdSet.has(bill.cli)) continue;
    if (bill.pagoEm) continue;
    const val = Number(bill.valor) || 0;
    if (bill.tipo === 'receber') clientesReceberAberto += val;
    else clientesPagarAberto += val;
    const row = perCompanyMap.get(bill.cli);
    if (row) row.contasClientesAberto += val;
    if (bill.vencimento && bill.vencimento < today) {
      clientesVencidosTotal += val;
      if (row) row.hasAlert = true;
    }
  }

  const companiesMonitored = fallbackAllClients.length;
  const empresasInadimplentes = overdueCompanyIds.size;
  const taxaAdimplenciaPct =
    companiesMonitored > 0
      ? Math.max(0, Math.round(((companiesMonitored - empresasInadimplentes) / companiesMonitored) * 100))
      : 100;

  // Labor / Departamento Pessoal metrics across scoped client companies
  // When in office-wide consolidated mode, include all registered companies in DP if external clients have none,
  // or strictly scoped clients + self office if they have employees. To keep DP consistent with PessoalView,
  // we scope to activeClient when selected, or all state.c when in consolidated mode.
  const dpClientIdSet = activeClient
    ? new Set([activeClient.id])
    : new Set((state.c || []).map((c) => c.id));

  const companiesWithPayrollSet = new Set<string>();
  let colaboradoresAtivos = 0;
  let colaboradoresAfastados = 0;
  let colaboradoresEmFerias = 0;
  let folhaSalarialMensal = 0;
  const terminatingEmployeeIds = new Set<string>();

  for (const emp of state.hrEmployees || []) {
    if (!dpClientIdSet.has(emp.cli)) continue;
    if (emp.status === 'desligado') continue;
    colaboradoresAtivos += 1;
    companiesWithPayrollSet.add(emp.cli);
    const sal = Number(emp.salario) || 0;
    folhaSalarialMensal += sal;
    if (emp.status === 'afastado') colaboradoresAfastados += 1;
    if (emp.status === 'ferias') colaboradoresEmFerias += 1;
    if (emp.status === 'em_rescisao') terminatingEmployeeIds.add(emp.id);

    const row = perCompanyMap.get(emp.cli);
    if (row) {
      row.colaboradoresAtivos += 1;
      row.folhaBaseMensal += sal;
    }
  }

  let feriasAVencer60d = 0;
  for (const vac of state.hrVacations || []) {
    if (!dpClientIdSet.has(vac.cli)) continue;
    if (vac.status === 'concluida' || vac.status === 'cancelada') continue;
    if (
      vac.status === 'vencida' ||
      (vac.limiteConcessivo && vac.limiteConcessivo <= plus60d)
    ) {
      feriasAVencer60d += 1;
      const row = perCompanyMap.get(vac.cli);
      if (row) row.hasAlert = true;
    }
  }

  for (const term of state.hrTerminations || []) {
    if (!dpClientIdSet.has(term.cli)) continue;
    if (term.status === 'paga' || term.status === 'cancelada') continue;
    terminatingEmployeeIds.add(term.employeeId || term.id);
    const row = perCompanyMap.get(term.cli);
    if (row) {
      row.rescisoesAbertas += 1;
      row.hasAlert = true;
    }
  }

  let esocialPendentes = 0;
  let esocialErros = 0;
  for (const ev of state.hrEsocialEvents || []) {
    if (!dpClientIdSet.has(ev.cli)) continue;
    if (ev.status === 'transmitido_confirmado' || ev.status === 'retificado') continue;
    esocialPendentes += 1;
    if (ev.status === 'erro_validacao' || ev.status === 'rejeitado_governo') {
      esocialErros += 1;
    }
    const row = perCompanyMap.get(ev.cli);
    if (row) {
      row.esocialPendentes += 1;
      row.hasAlert = true;
    }
  }

  let guiasTrabalhistasAbertoCount = 0;
  let guiasTrabalhistasAbertoValor = 0;
  for (const g of state.hrCharges || []) {
    if (!dpClientIdSet.has(g.cli)) continue;
    if (g.status === 'paga') continue;
    guiasTrabalhistasAbertoCount += 1;
    guiasTrabalhistasAbertoValor += Number(g.valor) || 0;
    const row = perCompanyMap.get(g.cli);
    if (row) {
      row.guiasDpAberto += 1;
      row.hasAlert = true;
    }
  }

  const topCompanies = Array.from(perCompanyMap.values())
    .sort((a, b) => {
      const scoreA =
        (a.honorariosVencido > 0 ? 1000 : 0) +
        (a.esocialPendentes + a.guiasDpAberto + a.rescisoesAbertas) * 100 +
        a.colaboradoresAtivos * 10 +
        (a.honorariosAberto > 0 ? 5 : 0);
      const scoreB =
        (b.honorariosVencido > 0 ? 1000 : 0) +
        (b.esocialPendentes + b.guiasDpAberto + b.rescisoesAbertas) * 100 +
        b.colaboradoresAtivos * 10 +
        (b.honorariosAberto > 0 ? 5 : 0);
      if (scoreB !== scoreA) return scoreB - scoreA;
      return a.nome.localeCompare(b.nome, 'pt-BR');
    })
    .slice(0, 6);

  return {
    scopeLabel: activeClient
      ? activeClient.nome
      : `Consolidado de ${companiesMonitored} empresa(s) cliente(s)`,
    isSingleCompanyScope,
    financial: {
      companiesMonitored,
      honorariosRecebidosMes,
      honorariosAberto,
      honorariosVencidos,
      empresasInadimplentes,
      taxaAdimplenciaPct,
      clientesReceberAberto,
      clientesPagarAberto,
      clientesVencidosTotal,
    },
    labor: {
      empresasComFolha: companiesWithPayrollSet.size,
      colaboradoresAtivos,
      colaboradoresAfastados,
      colaboradoresEmFerias,
      folhaSalarialMensal,
      feriasAVencer60d,
      rescisoesEmAndamento: terminatingEmployeeIds.size,
      esocialPendentes,
      esocialErros,
      guiasTrabalhistasAbertoCount,
      guiasTrabalhistasAbertoValor,
    },
    topCompanies,
  };
}
