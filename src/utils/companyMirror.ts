import {
  AppState,
  BookkeepingEntry,
  Client,
  ClientDocRequest,
  ClientUploadItem,
  DocumentItem,
  DocumentType,
  HrEmployee,
} from '../types/apex';
import {
  CashFlowPoint,
  daysBetween,
  getClientInfo,
  getDocCategory,
  getDocDirection,
  roundCurrency,
  sumValues,
} from './finance';
import { lastMonths, monthLabel, monthsBetween, todayIso } from './format';

export const BOOKKEEPING_INCOME_CATEGORIES = [
  'Vendas / Serviços',
  'Recebimento de Clientes',
  'Receita Financeira',
  'Outras Entradas',
] as const;

export const BOOKKEEPING_EXPENSE_CATEGORIES = [
  'Fornecedores / Mercadorias',
  'Folha / Pró-labore',
  'Impostos e Guias',
  'Aluguel e Utilidades',
  'Despesas Operacionais',
  'Outras Saídas',
] as const;

export type BookkeepingPeriod = 'hoje' | 'dia' | 'mes' | '30d' | 'todos' | 'custom';

export interface BookkeepingFilterOptions {
  period: BookkeepingPeriod;
  selectedDate?: string;
  startDate?: string;
  endDate?: string;
  tipo?: '' | 'entrada' | 'saida';
  search?: string;
}

export interface BookkeepingDayGroup {
  data: string;
  entradas: number;
  saidas: number;
  saldo: number;
  entries: BookkeepingEntry[];
}

export interface BookkeepingSummary {
  totalEntradas: number;
  totalSaidas: number;
  lucroLiquido: number;
  count: number;
  filtered: BookkeepingEntry[];
  dailyGroups: BookkeepingDayGroup[];
}

const parseAmount = (raw: unknown): number => {
  if (typeof raw === 'number') return Number.isFinite(raw) ? raw : 0;
  if (typeof raw === 'string') {
    const trimmed = raw.trim();
    if (!trimmed) return 0;
    const normalized =
      trimmed.includes(',') && (!trimmed.includes('.') || trimmed.lastIndexOf(',') > trimmed.lastIndexOf('.'))
        ? trimmed.replace(/\./g, '').replace(',', '.')
        : trimmed;
    const parsed = Number(normalized);
    return Number.isFinite(parsed) ? parsed : 0;
  }
  return 0;
};

const normalizeIsoDate = (raw: unknown): string => {
  const s = String(raw || '').trim();
  const brMatch = s.match(/^(\d{2})\/(\d{2})\/(\d{4})$/);
  if (brMatch) {
    return `${brMatch[3]}-${brMatch[2]}-${brMatch[1]}`;
  }
  return s;
};

export const buildBookkeepingSummary = (
  entries: BookkeepingEntry[],
  clientId: string,
  filters: BookkeepingFilterOptions,
  refToday = todayIso(),
): BookkeepingSummary => {
  const targetDay = filters.selectedDate || refToday;
  const currentMonth = refToday.slice(0, 7);
  const query = (filters.search || '').trim().toLowerCase();

  const filtered = entries
    .filter((entry) => {
      if (entry.cli !== clientId) return false;
      if (filters.tipo && entry.tipo !== filters.tipo) return false;

      const entryDate = normalizeIsoDate(entry.data);
      if (filters.period === 'hoje' && entryDate !== refToday) return false;
      if (filters.period === 'dia' && entryDate !== targetDay) return false;
      if (filters.period === 'mes' && !entryDate.startsWith(currentMonth)) return false;
      if (filters.period === '30d') {
        const diff = daysBetween(entryDate, refToday);
        if (diff < 0 || diff > 30) return false;
      }
      if (filters.period === 'custom') {
        if (filters.startDate && entryDate < filters.startDate) return false;
        if (filters.endDate && entryDate > filters.endDate) return false;
      }

      if (query) {
        const hay = `${entry.descricao} ${entry.categoria} ${entry.documentoRef || ''} ${entry.forma || ''} ${entry.observacoes || ''}`.toLowerCase();
        if (!hay.includes(query)) return false;
      }

      return true;
    })
    .map((entry) => ({
      ...entry,
      data: normalizeIsoDate(entry.data),
      valor: parseAmount(entry.valor),
    }))
    .sort((a, b) => b.data.localeCompare(a.data) || a.descricao.localeCompare(b.descricao));

  const totalEntradas = roundCurrency(
    filtered.filter((e) => e.tipo === 'entrada').reduce((acc, e) => acc + parseAmount(e.valor), 0),
  );
  const totalSaidas = roundCurrency(
    filtered.filter((e) => e.tipo === 'saida').reduce((acc, e) => acc + parseAmount(e.valor), 0),
  );
  const lucroLiquido = roundCurrency(totalEntradas - totalSaidas);

  const dayMap = new Map<string, BookkeepingEntry[]>();
  filtered.forEach((entry) => {
    const existing = dayMap.get(entry.data);
    if (existing) existing.push(entry);
    else dayMap.set(entry.data, [entry]);
  });

  const dailyGroups: BookkeepingDayGroup[] = [...dayMap.entries()]
    .sort((a, b) => b[0].localeCompare(a[0]))
    .map(([data, dayEntries]) => {
      const entradas = roundCurrency(
        dayEntries
          .filter((e) => e.tipo === 'entrada')
          .reduce((acc, e) => acc + parseAmount(e.valor), 0),
      );
      const saidas = roundCurrency(
        dayEntries
          .filter((e) => e.tipo === 'saida')
          .reduce((acc, e) => acc + parseAmount(e.valor), 0),
      );
      return {
        data,
        entradas,
        saidas,
        saldo: roundCurrency(entradas - saidas),
        entries: dayEntries,
      };
    });

  return {
    totalEntradas,
    totalSaidas,
    lucroLiquido,
    count: filtered.length,
    filtered,
    dailyGroups,
  };
};

export const buildClientMonthlyCashFlowSeries = (
  entries: BookkeepingEntry[],
  clientId: string,
  range: 6 | 12 | 'todos' = 6,
  refToday = todayIso(),
): CashFlowPoint[] => {
  const clientEntries = entries
    .filter((entry) => entry.cli === clientId)
    .map((entry) => ({
      ...entry,
      data: normalizeIsoDate(entry.data),
      valor: parseAmount(entry.valor),
    }));
  let months: string[];

  if (range === 'todos') {
    const refDate = new Date(`${refToday}T12:00:00`);
    if (clientEntries.length === 0) {
      months = lastMonths(6, refDate);
    } else {
      const sortedDates = clientEntries
        .map((e) => e.data)
        .filter((d) => /^\d{4}-\d{2}/.test(d))
        .sort();
      const firstDate = sortedDates[0] || refToday;
      const latestEntry = sortedDates[sortedDates.length - 1] || refToday;
      const anchorEnd = latestEntry > refToday ? latestEntry : refToday;
      const endDateObj = new Date(`${anchorEnd.slice(0, 7)}-15T12:00:00`);
      const spanned = monthsBetween(firstDate, anchorEnd);
      const lastInSpan = spanned[spanned.length - 1];
      const anchorYm = anchorEnd.slice(0, 7);
      const resolvedSpan =
        lastInSpan && lastInSpan < anchorYm ? lastMonths(120, endDateObj) : spanned;
      const padded6 = lastMonths(6, endDateObj);
      months = resolvedSpan.length >= 6 ? resolvedSpan : padded6;
    }
  } else {
    months = lastMonths(range, new Date(`${refToday}T12:00:00`));
  }

  return months.map((month) => {
    const monthEntries = clientEntries.filter((e) => e.data.startsWith(month));
    const receitas = roundCurrency(
      monthEntries
        .filter((e) => e.tipo === 'entrada')
        .reduce((acc, e) => acc + parseAmount(e.valor), 0),
    );
    const despesas = roundCurrency(
      monthEntries
        .filter((e) => e.tipo === 'saida')
        .reduce((acc, e) => acc + parseAmount(e.valor), 0),
    );
    return {
      month,
      label: monthLabel(month),
      receitas,
      despesas,
      saldo: roundCurrency(receitas - despesas),
    };
  });
};

export const countClientBookkeepingOutsideMonths = (
  entries: BookkeepingEntry[],
  clientId: string,
  months: string[],
): number => {
  const monthSet = new Set(months);
  return entries.filter((entry) => {
    if (entry.cli !== clientId) return false;
    const ym = normalizeIsoDate(entry.data).slice(0, 7);
    return !monthSet.has(ym);
  }).length;
};

export interface ClientFinancialCategorySummary {
  categoria: string;
  total: number;
  count: number;
  percentual: number;
}

export interface ClientFinancialBreakdown {
  receita: number;
  despesas: number;
  lucro: number;
  margemLucroPct: number;
  entradasCount: number;
  saidasCount: number;
  entradasPorCategoria: ClientFinancialCategorySummary[];
  saidasPorCategoria: ClientFinancialCategorySummary[];
}

const groupCategories = (
  entries: BookkeepingEntry[],
  groupTotal: number,
): ClientFinancialCategorySummary[] => {
  const map = new Map<string, { total: number; count: number }>();
  entries.forEach((e) => {
    const key = (e.categoria || '').trim() || 'Sem categoria';
    const current = map.get(key) || { total: 0, count: 0 };
    current.total = roundCurrency(current.total + parseAmount(e.valor));
    current.count += 1;
    map.set(key, current);
  });

  return [...map.entries()]
    .map(([categoria, { total, count }]) => ({
      categoria,
      total,
      count,
      percentual: groupTotal > 0 ? roundCurrency((total / groupTotal) * 100) : 0,
    }))
    .sort((a, b) => b.total - a.total || a.categoria.localeCompare(b.categoria, 'pt-BR'));
};

export const buildClientFinancialBreakdown = (
  summary: Pick<BookkeepingSummary, 'totalEntradas' | 'totalSaidas' | 'lucroLiquido' | 'filtered'>,
): ClientFinancialBreakdown => {
  const receita = roundCurrency(summary.totalEntradas);
  const despesas = roundCurrency(summary.totalSaidas);
  const lucro = roundCurrency(summary.lucroLiquido);
  const margemLucroPct = receita > 0 ? roundCurrency((lucro / receita) * 100) : 0;

  const entradas = summary.filtered.filter((e) => e.tipo === 'entrada');
  const saidas = summary.filtered.filter((e) => e.tipo === 'saida');

  return {
    receita,
    despesas,
    lucro,
    margemLucroPct,
    entradasCount: entradas.length,
    saidasCount: saidas.length,
    entradasPorCategoria: groupCategories(entradas, receita),
    saidasPorCategoria: groupCategories(saidas, despesas),
  };
};

export type MirrorPeriod = 'mes' | '3m' | 'todos';

export interface CompanyMirrorEmployeeRow {
  id: string;
  nome: string;
  cpf: string;
  cargo: string;
  departamento?: string;
  tipoContrato: HrEmployee['tipoContrato'];
  dataAdmissao: string;
  status: HrEmployee['status'];
  salario: number;
}

export interface CompanyMirror {
  client: Client;
  period: MirrorPeriod;
  periodLabel: string;
  receita: number;
  despesas: number;
  lucro: number;
  bookkeepingCount: number;
  bookkeepingSummary: BookkeepingSummary;
  mrrContratos: number;
  activeContractsCount: number;
  abertoEscritorio: number;
  atrasoEscritorio: number;
  sitCarteira: ReturnType<typeof getClientInfo>['sit'];
  pontualidade: number | null;
  guidesAVencer: DocumentItem[];
  guidesAVencerTotal: number;
  guidesVencidas: DocumentItem[];
  guidesVencidasTotal: number;
  guidesPagasCount: number;
  guidesPagasTotal: number;
  explicitDocRequests: ClientDocRequest[];
  pendingDocRequestsCount: number;
  missingDocTypes: DocumentType[];
  receivedDocs: DocumentItem[];
  pendingPortalUploads: ClientUploadItem[];
  employeesCount: number;
  activeEmployeesCount: number;
  onboardingCount: number;
  terminatingCount: number;
  dismissedCount: number;
  activePayrollTotal: number;
  totalListedPayroll: number;
  employeesByName: CompanyMirrorEmployeeRow[];
}

const lastDayOfMonthIso = (ym: string): string => {
  const [yStr, mStr] = ym.split('-');
  const lastDay = new Date(Number(yStr), Number(mStr), 0).getDate();
  return `${ym}-${String(lastDay).padStart(2, '0')}`;
};

const getMirrorRange = (
  period: MirrorPeriod,
  refToday: string,
): { startDate?: string; endDate?: string; label: string } => {
  const currentMonth = refToday.slice(0, 7);
  const currentMonthEnd = lastDayOfMonthIso(currentMonth);

  if (period === 'mes') {
    return {
      startDate: `${currentMonth}-01`,
      endDate: currentMonthEnd,
      label: 'Mês atual',
    };
  }
  if (period === '3m') {
    const dt = new Date(`${currentMonth}-15T12:00:00`);
    dt.setMonth(dt.getMonth() - 2);
    const startMonth = `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}-01`;
    return {
      startDate: startMonth,
      endDate: currentMonthEnd,
      label: 'Últimos 3 meses',
    };
  }
  return {
    label: 'Todo o período',
  };
};

export const buildCompanyMirror = (
  state: AppState,
  clientId: string,
  period: MirrorPeriod = 'mes',
  refToday = todayIso(),
): CompanyMirror | null => {
  const client = state.c.find((c) => c.id === clientId);
  if (!client) return null;

  const range = getMirrorRange(period, refToday);
  const bookkeepingSummary = buildBookkeepingSummary(
    state.bookkeepingEntries || [],
    client.id,
    period === 'todos'
      ? { period: 'todos' }
      : { period: 'custom', startDate: range.startDate, endDate: range.endDate },
    refToday,
  );

  const info = getClientInfo(client, state.l, refToday);
  const clientContracts = (state.m || []).filter(
    (m) => m.cli === client.id && (!m.fim || m.fim >= refToday),
  );
  const mrrContratos = roundCurrency(sumValues(clientContracts));

  const clientDocs = (state.d || []).filter((d) => d.cli === client.id);
  const clientGuides = clientDocs
    .filter((d) => getDocCategory(d) === 'guia')
    .sort((a, b) => (a.venc || '').localeCompare(b.venc || ''));

  const guidesVencidas = clientGuides.filter(
    (g) => g.gst !== 'g' && Boolean(g.venc) && (g.venc as string) < refToday,
  );
  const guidesAVencer = clientGuides.filter(
    (g) => g.gst !== 'g' && (!g.venc || g.venc >= refToday),
  );
  const guidesPagas = clientGuides.filter((g) => g.gst === 'g');

  const docOnlyReceived = clientDocs
    .filter((d) => getDocCategory(d) === 'doc' && getDocDirection(d) === 'r')
    .sort((a, b) => b.data.localeCompare(a.data));

  const deliveredDocTypes = new Set(
    clientDocs.filter((d) => getDocCategory(d) === 'doc').map((d) => d.tp).filter(Boolean),
  );
  const missingDocTypes = (state.tp || []).filter(
    (t) => t.cat === 'doc' && t.id !== 'outros' && !deliveredDocTypes.has(t.id),
  );

  const explicitDocRequests = (state.docRequests || [])
    .filter((r) => r.cli === client.id)
    .sort((a, b) => {
      if (a.status !== b.status) return a.status === 'pendente' ? -1 : 1;
      return b.criadoEm.localeCompare(a.criadoEm);
    });

  const pendingPortalUploads = (state.clientUploads || []).filter((u) => u.cli === client.id);

  const clientEmployees = (state.hrEmployees || [])
    .filter((e) => e.cli === client.id)
    .sort((a, b) => a.nome.localeCompare(b.nome, 'pt-BR'));

  const activeEmployees = clientEmployees.filter((e) => e.status === 'ativo');
  const onboardingEmployees = clientEmployees.filter((e) => e.status === 'em_admissao');
  const terminatingEmployees = clientEmployees.filter((e) => e.status === 'em_rescisao');
  const dismissedEmployees = clientEmployees.filter((e) => e.status === 'desligado');

  const activePayrollTotal = roundCurrency(
    activeEmployees.reduce((acc, e) => acc + Number(e.salario || 0), 0),
  );
  const totalListedPayroll = roundCurrency(
    clientEmployees
      .filter((e) => e.status !== 'desligado')
      .reduce((acc, e) => acc + Number(e.salario || 0), 0),
  );

  return {
    client,
    period,
    periodLabel: range.label,
    receita: bookkeepingSummary.totalEntradas,
    despesas: bookkeepingSummary.totalSaidas,
    lucro: bookkeepingSummary.lucroLiquido,
    bookkeepingCount: bookkeepingSummary.count,
    bookkeepingSummary,
    mrrContratos,
    activeContractsCount: clientContracts.length,
    abertoEscritorio: info.aberto,
    atrasoEscritorio: info.atraso,
    sitCarteira: info.sit,
    pontualidade: info.punctuality,
    guidesAVencer,
    guidesAVencerTotal: roundCurrency(sumValues(guidesAVencer)),
    guidesVencidas,
    guidesVencidasTotal: roundCurrency(sumValues(guidesVencidas)),
    guidesPagasCount: guidesPagas.length,
    guidesPagasTotal: roundCurrency(sumValues(guidesPagas)),
    explicitDocRequests,
    pendingDocRequestsCount: explicitDocRequests.filter((r) => r.status === 'pendente').length,
    missingDocTypes,
    receivedDocs: docOnlyReceived,
    pendingPortalUploads,
    employeesCount: clientEmployees.length,
    activeEmployeesCount: activeEmployees.length,
    onboardingCount: onboardingEmployees.length,
    terminatingCount: terminatingEmployees.length,
    dismissedCount: dismissedEmployees.length,
    activePayrollTotal,
    totalListedPayroll,
    employeesByName: clientEmployees.map((e) => ({
      id: e.id,
      nome: e.nome,
      cpf: e.cpf,
      cargo: e.cargo,
      departamento: e.departamento,
      tipoContrato: e.tipoContrato,
      dataAdmissao: e.dataAdmissao,
      status: e.status,
      salario: Number(e.salario || 0),
    })),
  };
};
