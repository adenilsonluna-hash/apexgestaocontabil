import { AuditLogItem } from '../types/apex.js';

export type AuditCriticalCategory =
  | 'exclusoes'
  | 'alteracoes_contratos'
  | 'permissoes_perfis'
  | 'financeiro_sensivel'
  | 'configuracoes_sistema'
  | 'operacional';

export type AuditSeverity = 'critica' | 'sensivel' | 'operacional';

export interface ClassifiedAuditEvent {
  item: AuditLogItem;
  user: string;
  category: AuditCriticalCategory;
  severity: AuditSeverity;
  isCritical: boolean;
  dateIso: string;
}

export interface AuditUserFrequencyRow {
  user: string;
  shortUser: string;
  totalEvents: number;
  totalCritical: number;
  exclusoes: number;
  alteracoes_contratos: number;
  permissoes_perfis: number;
  financeiro_sensivel: number;
  configuracoes_sistema: number;
  operacional: number;
  lastCriticalAt: number | null;
}

export interface AuditTimelineBucket {
  dateIso: string;
  label: string;
  exclusoes: number;
  alteracoes_contratos: number;
  outrasCriticas: number;
  totalCriticas: number;
  operacional: number;
}

export interface AuditCategoryDistributionRow {
  key: Exclude<AuditCriticalCategory, 'operacional'>;
  label: string;
  count: number;
  percent: number;
  color: string;
}

export interface DetailedAuditAnalyticsResult {
  summary: {
    totalEvents: number;
    totalCritical: number;
    exclusoesCount: number;
    contratosCount: number;
    permissoesCount: number;
    financeiroCount: number;
    configCount: number;
    uniqueUsers: number;
    topCriticalUser: { user: string; count: number } | null;
    criticalRate: number;
  };
  byUser: AuditUserFrequencyRow[];
  byCategory: AuditCategoryDistributionRow[];
  timeline: AuditTimelineBucket[];
  criticalEvents: ClassifiedAuditEvent[];
  allFilteredEvents: ClassifiedAuditEvent[];
}

export const AUDIT_CATEGORY_META: Record<
  AuditCriticalCategory,
  { label: string; shortLabel: string; color: string; severity: AuditSeverity }
> = {
  exclusoes: {
    label: 'Exclusões',
    shortLabel: 'Exclusões',
    color: '#DC2626',
    severity: 'critica',
  },
  alteracoes_contratos: {
    label: 'Alterações de Contratos',
    shortLabel: 'Contratos',
    color: '#D97706',
    severity: 'critica',
  },
  permissoes_perfis: {
    label: 'Permissões e Perfis',
    shortLabel: 'Permissões',
    color: '#7C3AED',
    severity: 'sensivel',
  },
  financeiro_sensivel: {
    label: 'Financeiro / Estornos',
    shortLabel: 'Financeiro',
    color: '#0284C7',
    severity: 'sensivel',
  },
  configuracoes_sistema: {
    label: 'Configurações e Backup',
    shortLabel: 'Configurações',
    color: '#0E7A4F',
    severity: 'sensivel',
  },
  operacional: {
    label: 'Operacional',
    shortLabel: 'Operacional',
    color: '#64748B',
    severity: 'operacional',
  },
};

const CRITICAL_CATEGORY_ORDER: Array<Exclude<AuditCriticalCategory, 'operacional'>> = [
  'exclusoes',
  'alteracoes_contratos',
  'permissoes_perfis',
  'financeiro_sensivel',
  'configuracoes_sistema',
];

const normalizeForMatch = (value: string): string =>
  String(value || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();

export const classifyAuditAction = (
  action: string,
): { category: AuditCriticalCategory; severity: AuditSeverity; isCritical: boolean } => {
  const norm = normalizeForMatch(action);

  // 1. Exclusões (highest priority critical event)
  if (
    /\b(exclui|excluir|exclusao|removeu|remover|remocao|apagou|apagar|deletou|deletar|limpou|zerou)/.test(
      norm,
    )
  ) {
    return { category: 'exclusoes', severity: 'critica', isCritical: true };
  }

  // 2. Alterações de contratos / planos / distrato / aditivo
  if (
    /\b(contrat|distrato|aditivo|rescisao contratual|encerramento de contrato|plano mensal|reajuste de honorario)/.test(
      norm,
    ) &&
    /\b(alter|edit|atualiz|encer|cancel|gerou|assin|reajust|troc|distrato|aditivo|criou|cadastrou|contrat)/.test(
      norm,
    )
  ) {
    return { category: 'alteracoes_contratos', severity: 'critica', isCritical: true };
  }

  // 3. Permissões, perfis, bloqueios, usuários e acessos
  if (
    /\b(permiss|perfil|papel|acesso ao portal|bloqueou|inativou|desmarcou todas|marcou todas|usuario|senha|auditor)/.test(
      norm,
    )
  ) {
    return { category: 'permissoes_perfis', severity: 'sensivel', isCritical: true };
  }

  // 4. Financeiro sensível (estornos, desfez baixa, cancelamento de orçamento/cobrança)
  if (
    /\b(desfez|estorn|cancelou|baixa|fechamento contabil|bloqueio contabil|bloqueou periodo)/.test(
      norm,
    )
  ) {
    return { category: 'financeiro_sensivel', severity: 'sensivel', isCritical: true };
  }

  // 5. Configurações, impostos padrão, backup/restore
  if (
    /\b(configurac|impostos padrao|prazos de alertas|backup|restaur|google drive|contador padrao)/.test(
      norm,
    )
  ) {
    return { category: 'configuracoes_sistema', severity: 'sensivel', isCritical: true };
  }

  return { category: 'operacional', severity: 'operacional', isCritical: false };
};

const toLocalIsoDate = (timestampMs: number): string => {
  const d = new Date(timestampMs);
  if (!Number.isFinite(d.getTime())) return '1970-01-01';
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
};

const formatShortDayLabel = (isoDate: string): string => {
  const parts = isoDate.split('-');
  if (parts.length !== 3) return isoDate;
  return `${parts[2]}/${parts[1]}`;
};

const shortenUserLabel = (name: string): string => {
  const clean = (name || 'Sistema').trim();
  if (clean.length <= 18) return clean;
  const parts = clean.split(/\s+/).filter(Boolean);
  if (parts.length >= 2) {
    const combined = `${parts[0]} ${parts[parts.length - 1]}`;
    return combined.length <= 18 ? combined : `${parts[0]} ${parts[parts.length - 1][0]}.`;
  }
  return `${clean.slice(0, 16)}…`;
};

export interface DetailedAuditFilters {
  periodDays?: number | 'todos';
  userFilter?: string;
  categoryFilter?: AuditCriticalCategory | '';
  searchQuery?: string;
  nowMs?: number;
}

export const buildDetailedAuditAnalytics = (
  audit: AuditLogItem[],
  filters: DetailedAuditFilters = {},
): DetailedAuditAnalyticsResult => {
  const nowMs = filters.nowMs ?? Date.now();
  const periodDays = filters.periodDays ?? 30;
  const cutoffMs =
    periodDays === 'todos' ? 0 : nowMs - Math.max(1, Number(periodDays)) * 86400000;
  const qNorm = normalizeForMatch(filters.searchQuery || '');

  const classifiedAll: ClassifiedAuditEvent[] = (audit || [])
    .filter((item) => item && typeof item.a === 'string')
    .map((item) => {
      const user = (item.q || 'Sistema').trim() || 'Sistema';
      const { category, severity, isCritical } = classifyAuditAction(item.a);
      return {
        item,
        user,
        category,
        severity,
        isCritical,
        dateIso: toLocalIsoDate(item.t),
      };
    })
    .filter((ev) => {
      if (cutoffMs > 0 && ev.item.t < cutoffMs) return false;
      if (filters.userFilter && ev.user !== filters.userFilter) return false;
      if (filters.categoryFilter && ev.category !== filters.categoryFilter) return false;
      if (qNorm) {
        const hay = normalizeForMatch(`${ev.user} ${ev.item.a} ${AUDIT_CATEGORY_META[ev.category].label}`);
        if (!hay.includes(qNorm)) return false;
      }
      return true;
    })
    .sort((a, b) => b.item.t - a.item.t);

  const userMap = new Map<string, AuditUserFrequencyRow>();
  const dayMap = new Map<string, AuditTimelineBucket>();
  const categoryCounts: Record<Exclude<AuditCriticalCategory, 'operacional'>, number> = {
    exclusoes: 0,
    alteracoes_contratos: 0,
    permissoes_perfis: 0,
    financeiro_sensivel: 0,
    configuracoes_sistema: 0,
  };

  let totalCritical = 0;

  for (const ev of classifiedAll) {
    // Per-user aggregation
    let uRow = userMap.get(ev.user);
    if (!uRow) {
      uRow = {
        user: ev.user,
        shortUser: shortenUserLabel(ev.user),
        totalEvents: 0,
        totalCritical: 0,
        exclusoes: 0,
        alteracoes_contratos: 0,
        permissoes_perfis: 0,
        financeiro_sensivel: 0,
        configuracoes_sistema: 0,
        operacional: 0,
        lastCriticalAt: null,
      };
      userMap.set(ev.user, uRow);
    }
    uRow.totalEvents += 1;
    uRow[ev.category] += 1;
    if (ev.isCritical) {
      totalCritical += 1;
      uRow.totalCritical += 1;
      if (!uRow.lastCriticalAt || ev.item.t > uRow.lastCriticalAt) {
        uRow.lastCriticalAt = ev.item.t;
      }
      if (ev.category !== 'operacional') {
        categoryCounts[ev.category] += 1;
      }
    }

    // Timeline aggregation
    let bucket = dayMap.get(ev.dateIso);
    if (!bucket) {
      bucket = {
        dateIso: ev.dateIso,
        label: formatShortDayLabel(ev.dateIso),
        exclusoes: 0,
        alteracoes_contratos: 0,
        outrasCriticas: 0,
        totalCriticas: 0,
        operacional: 0,
      };
      dayMap.set(ev.dateIso, bucket);
    }
    if (ev.category === 'exclusoes') {
      bucket.exclusoes += 1;
      bucket.totalCriticas += 1;
    } else if (ev.category === 'alteracoes_contratos') {
      bucket.alteracoes_contratos += 1;
      bucket.totalCriticas += 1;
    } else if (ev.isCritical) {
      bucket.outrasCriticas += 1;
      bucket.totalCriticas += 1;
    } else {
      bucket.operacional += 1;
    }
  }

  const byUser = Array.from(userMap.values()).sort(
    (a, b) =>
      b.totalCritical - a.totalCritical ||
      b.exclusoes - a.exclusoes ||
      b.alteracoes_contratos - a.alteracoes_contratos ||
      b.totalEvents - a.totalEvents,
  );

  const byCategory: AuditCategoryDistributionRow[] = CRITICAL_CATEGORY_ORDER.map((key) => {
    const count = categoryCounts[key];
    return {
      key,
      label: AUDIT_CATEGORY_META[key].label,
      count,
      percent: totalCritical > 0 ? Math.round((count / totalCritical) * 100) : 0,
      color: AUDIT_CATEGORY_META[key].color,
    };
  }).filter((row) => row.count > 0);

  const timeline = Array.from(dayMap.values()).sort((a, b) => a.dateIso.localeCompare(b.dateIso));
  const criticalEvents = classifiedAll.filter((ev) => ev.isCritical);

  const topUser = byUser.find((u) => u.totalCritical > 0) || null;
  const totalEvents = classifiedAll.length;

  return {
    summary: {
      totalEvents,
      totalCritical,
      exclusoesCount: categoryCounts.exclusoes,
      contratosCount: categoryCounts.alteracoes_contratos,
      permissoesCount: categoryCounts.permissoes_perfis,
      financeiroCount: categoryCounts.financeiro_sensivel,
      configCount: categoryCounts.configuracoes_sistema,
      uniqueUsers: byUser.length,
      topCriticalUser: topUser ? { user: topUser.user, count: topUser.totalCritical } : null,
      criticalRate: totalEvents > 0 ? Math.round((totalCritical / totalEvents) * 100) : 0,
    },
    byUser,
    byCategory,
    timeline,
    criticalEvents,
    allFilteredEvents: classifiedAll,
  };
};

export const buildDetailedAuditCsv = (events: ClassifiedAuditEvent[]): string => {
  const esc = (v: string) => (/[;"\n\r]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v);
  const header = ['Data/Hora', 'Usuário', 'Categoria', 'Criticidade', 'Ação'].join(';');
  const rows = events.map((ev) =>
    [
      new Date(ev.item.t).toLocaleString('pt-BR'),
      ev.user,
      AUDIT_CATEGORY_META[ev.category].label,
      ev.severity === 'critica' ? 'Crítica' : ev.severity === 'sensivel' ? 'Sensível' : 'Operacional',
      ev.item.a,
    ]
      .map(esc)
      .join(';'),
  );
  return `\uFEFF${[header, ...rows].join('\r\n')}`;
};

export const createSeedAuditEvents = (nowMs = Date.now()): AuditLogItem[] => {
  const day = 86400000;
  return [
    {
      id: 'seed-aud-1',
      q: 'Adenilson de Lima Luna',
      a: 'Alterou contrato societário (Alteração de Endereço e Capital Social) — Empresa Modelo Ltda',
      t: nowMs - 1 * day + 3600000,
    },
    {
      id: 'seed-aud-2',
      q: 'Administrador Demo',
      a: 'Excluiu lançamento duplicado de conta a pagar — Fornecedor Exemplo',
      t: nowMs - 1 * day - 1800000,
    },
    {
      id: 'seed-aud-3',
      q: 'Carla Mendes (Financeiro)',
      a: 'Alterou contrato mensal — Plano Start (R$ 650,00)',
      t: nowMs - 2 * day + 7200000,
    },
    {
      id: 'seed-aud-4',
      q: 'Carla Mendes (Financeiro)',
      a: 'Desfez baixa parcial da mensalidade 10/2026',
      t: nowMs - 2 * day,
    },
    {
      id: 'seed-aud-5',
      q: 'Adenilson de Lima Luna',
      a: 'Alterou perfil padrão de Lucas Ferreira para Contador',
      t: nowMs - 3 * day + 5400000,
    },
    {
      id: 'seed-aud-6',
      q: 'Lucas Ferreira (Contábil)',
      a: 'Excluiu arquivo rascunho de guia DAS substituída — Empresa Modelo Ltda',
      t: nowMs - 3 * day - 3600000,
    },
    {
      id: 'seed-aud-7',
      q: 'Lucas Ferreira (Contábil)',
      a: 'Gerou alteração contratual consolidada — Empresa Modelo Ltda',
      t: nowMs - 4 * day + 1800000,
    },
    {
      id: 'seed-aud-8',
      q: 'Administrador Demo',
      a: 'Excluiu orçamento rascunho cancelado #0004',
      t: nowMs - 5 * day + 9000000,
    },
    {
      id: 'seed-aud-9',
      q: 'Adenilson de Lima Luna',
      a: 'Atualizou prazos de alertas e lembretes (Impostos: 5d · A receber: 5d)',
      t: nowMs - 5 * day,
    },
    {
      id: 'seed-aud-10',
      q: 'Sistema',
      a: 'Base demonstrativa inicial carregada',
      t: nowMs - 6 * day,
    },
  ];
};
