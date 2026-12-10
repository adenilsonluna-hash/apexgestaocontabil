import { AuditLogItem, Client } from '../types/apex';
import { resolveAuditCompany } from './teamAccess';

export type AuditCategory =
  | 'financeiro'
  | 'contratos'
  | 'clientes'
  | 'documentos'
  | 'rh'
  | 'sistema';

export type AuditCategoryFilter = '' | AuditCategory | 'financeiro_contratos';

export interface AuditLogViewItem extends AuditLogItem {
  localDate: string;
  category: AuditCategory;
  resolvedEmpresaId: string;
  resolvedEmpresaNome: string;
}

export interface AuditFilterOptions {
  user?: string;
  companyId?: string;
  code?: string;
  fromDate?: string;
  toDate?: string;
  category?: AuditCategoryFilter;
  search?: string;
  clients?: readonly Client[];
  providerName?: string;
}

export interface AuditUserSummary {
  nome: string;
  count: number;
  financialCount: number;
}

export interface AuditCompanySummary {
  empresaId: string;
  empresaNome: string;
  count: number;
}

export interface AuditStats {
  total: number;
  financialCount: number;
  contractsCount: number;
  securityCount: number;
  uniqueUsersCount: number;
  uniqueCompaniesCount: number;
  latestTimestamp: number | null;
}

export const AUDIT_CATEGORY_META: Record<
  AuditCategory,
  { label: string; tone: 'success' | 'warning' | 'danger' | 'neutral' }
> = {
  financeiro: { label: 'Financeiro', tone: 'success' },
  contratos: { label: 'Contratos / Planos', tone: 'warning' },
  clientes: { label: 'Clientes / Portal', tone: 'neutral' },
  documentos: { label: 'Guias / Docs', tone: 'neutral' },
  rh: { label: 'Pessoal / Folha', tone: 'neutral' },
  sistema: { label: 'Segurança / Equipe', tone: 'neutral' },
};

export const toLocalIsoDate = (timestampMs: number): string => {
  const dt = new Date(timestampMs);
  if (Number.isNaN(dt.getTime())) return '';
  const y = dt.getFullYear();
  const m = String(dt.getMonth() + 1).padStart(2, '0');
  const d = String(dt.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
};

export const classifyAuditAction = (action: string): AuditCategory => {
  const lower = (action || '').toLowerCase();

  if (
    /(usuári|usuari|permiss|perfil|auditor|senha|login|sessão|sessao|equipe|desativou|reativou|módulo|modulo)/.test(
      lower,
    )
  ) {
    return 'sistema';
  }

  if (
    /(receber|pagar|baixa|estorn|recibo|lançamento|lancamento|escrituraç|escriturac|entrada|saída|saida|parcela|honorári|honorari|juros|desconto|pix|fatura)/.test(
      lower,
    )
  ) {
    return 'financeiro';
  }

  if (/(contrato|plano|mensalidade|renova)/.test(lower)) {
    return 'contratos';
  }

  if (/(funcionár|funcionar|colaborador|admiss|rescis|desligament|folha|salário|salario|holerite|pessoal|\brh\b)/.test(lower)) {
    return 'rh';
  }

  if (/(documento|guia|dossiê|dossie|solicitaç|solicitac|solicitou|arquivo)/.test(lower)) {
    return 'documentos';
  }

  if (/(cliente|portal|acesso|aprovou|bloqueou)/.test(lower)) {
    return 'clientes';
  }

  return 'sistema';
};

export const filterAuditLogs = (
  logs: AuditLogItem[],
  options: AuditFilterOptions = {},
): AuditLogViewItem[] => {
  const searchLower = (options.search || '').trim().toLowerCase();
  const codeQuery = (options.code || '').trim().toUpperCase();
  const compactCodeQuery = codeQuery.replace(/[^A-Z0-9]/g, '');
  const selectedUser = (options.user || '').trim();
  const selectedCompanyId = (options.companyId || '').trim();
  const category = options.category || '';
  const fromDate = options.fromDate || '';
  const toDate = options.toDate || '';
  const clients = options.clients || [];
  const providerName = options.providerName;

  return [...logs]
    .sort((a, b) => b.t - a.t)
    .map((item) => {
      const company = resolveAuditCompany(item, clients, providerName);
      return {
        ...item,
        localDate: toLocalIsoDate(item.t),
        category: classifyAuditAction(item.a),
        resolvedEmpresaId: company.empresaId,
        resolvedEmpresaNome: company.empresaNome,
      };
    })
    .filter((item) => {
      if (selectedUser && item.q !== selectedUser) return false;
      if (selectedCompanyId && item.resolvedEmpresaId !== selectedCompanyId) return false;
      if (fromDate && item.localDate < fromDate) return false;
      if (toDate && item.localDate > toDate) return false;

      if (category === 'financeiro_contratos') {
        if (item.category !== 'financeiro' && item.category !== 'contratos') return false;
      } else if (category && item.category !== category) {
        return false;
      }

      if (codeQuery) {
        const hayUpper = `${item.q} ${item.a} ${item.resolvedEmpresaNome}`.toUpperCase();
        const hayCompact = hayUpper.replace(/[^A-Z0-9]/g, '');
        const directMatch =
          hayUpper.includes(codeQuery) ||
          (compactCodeQuery && hayCompact.includes(compactCodeQuery));
        const numMatch = /^\d+$/.test(codeQuery)
          ? new RegExp(`(?:USR|CLI|CTR|EMP)-0*${Number.parseInt(codeQuery, 10)}\\b`).test(hayUpper)
          : false;
        if (!directMatch && !numMatch) return false;
      }

      if (searchLower) {
        const hay = `${item.q} ${item.a} ${item.resolvedEmpresaNome} ${AUDIT_CATEGORY_META[item.category].label}`.toLowerCase();
        if (!hay.includes(searchLower)) return false;
      }

      return true;
    });
};

export const getAuditUserSummaries = (logs: AuditLogItem[]): AuditUserSummary[] => {
  const map = new Map<string, { count: number; financialCount: number }>();

  logs.forEach((item) => {
    const user = (item.q || 'Sistema').trim() || 'Sistema';
    const current = map.get(user) || { count: 0, financialCount: 0 };
    current.count += 1;
    const cat = classifyAuditAction(item.a);
    if (cat === 'financeiro' || cat === 'contratos') {
      current.financialCount += 1;
    }
    map.set(user, current);
  });

  return [...map.entries()]
    .map(([nome, data]) => ({
      nome,
      count: data.count,
      financialCount: data.financialCount,
    }))
    .sort((a, b) => b.count - a.count || a.nome.localeCompare(b.nome, 'pt-BR'));
};

export const getAuditCompanySummaries = (
  logs: AuditLogItem[],
  clients: readonly Client[] = [],
  providerName?: string,
): AuditCompanySummary[] => {
  const map = new Map<string, { empresaNome: string; count: number }>();
  logs.forEach((item) => {
    const company = resolveAuditCompany(item, clients, providerName);
    const current = map.get(company.empresaId) || {
      empresaNome: company.empresaNome,
      count: 0,
    };
    current.count += 1;
    map.set(company.empresaId, current);
  });
  return [...map.entries()]
    .map(([empresaId, data]) => ({
      empresaId,
      empresaNome: data.empresaNome,
      count: data.count,
    }))
    .sort((a, b) => b.count - a.count || a.empresaNome.localeCompare(b.empresaNome, 'pt-BR'));
};

export const buildAuditStats = (logs: AuditLogViewItem[]): AuditStats => {
  const users = new Set<string>();
  const companies = new Set<string>();
  let financialCount = 0;
  let contractsCount = 0;
  let securityCount = 0;
  let latestTimestamp: number | null = null;

  logs.forEach((item) => {
    users.add(item.q || 'Sistema');
    companies.add(item.resolvedEmpresaId);
    if (item.category === 'financeiro') financialCount += 1;
    if (item.category === 'contratos') contractsCount += 1;
    if (item.category === 'sistema') securityCount += 1;
    if (latestTimestamp === null || item.t > latestTimestamp) {
      latestTimestamp = item.t;
    }
  });

  return {
    total: logs.length,
    financialCount,
    contractsCount,
    securityCount,
    uniqueUsersCount: users.size,
    uniqueCompaniesCount: companies.size,
    latestTimestamp,
  };
};

