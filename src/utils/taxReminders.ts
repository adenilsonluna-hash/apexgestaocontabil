import {
  Client,
  DocumentItem,
  TaxObligationReminder,
  TaxObligationTemplate,
} from '../types/apex.js';
import { daysBetween, getDocCategory, roundCurrency } from './finance.js';
import { dueDate, todayIso, uid } from './format.js';

export type { TaxObligationTemplate };

export const DEFAULT_TAX_TOLERANCE_DAYS = 3;

export const DEFAULT_TAX_OBLIGATION_TEMPLATES: TaxObligationTemplate[] = [
  {
    codigo: 'DAS',
    nome: 'DAS — Simples Nacional',
    diaVencimento: 20,
    antecedenciaDias: 5,
    ativo: true,
    observacao: 'Apuração mensal do Simples Nacional (PGDAS-D)',
  },
  {
    codigo: 'PIS/COFINS',
    nome: 'PIS / COFINS (DARF)',
    diaVencimento: 25,
    antecedenciaDias: 7,
    ativo: true,
    observacao: 'Contribuições mensais PIS/PASEP e COFINS',
  },
  {
    codigo: 'FGTS',
    nome: 'FGTS Digital',
    diaVencimento: 20,
    antecedenciaDias: 5,
    ativo: true,
    observacao: 'Guia mensal de recolhimento do FGTS',
  },
  {
    codigo: 'INSS',
    nome: 'INSS / DCTFWeb',
    diaVencimento: 20,
    antecedenciaDias: 5,
    ativo: true,
    observacao: 'DARF Previdenciário apurado na DCTFWeb',
  },
  {
    codigo: 'ISS',
    nome: 'ISS Municipal',
    diaVencimento: 10,
    antecedenciaDias: 5,
    ativo: true,
    observacao: 'Imposto Sobre Serviços municipal mensal',
  },
  {
    codigo: 'DARF',
    nome: 'DARF (IRRF / IRPJ / CSLL)',
    diaVencimento: 20,
    antecedenciaDias: 5,
    ativo: true,
    observacao: 'Tributos federais retidos ou apurados no mês',
  },
];

export type TaxDueUrgency =
  | 'vencido'
  | 'vence_hoje'
  | 'proximo'
  | 'agendado'
  | 'quitado'
  | 'inativo';

export type TaxLegalShiftDirection = 'proximo' | 'anterior';

export interface ResolvedLegalTaxDueDate {
  nominalDueDateIso: string;
  legalDueDateIso: string;
  adjusted: boolean;
  adjustmentReason?: 'prorrogado' | 'antecipado';
  shiftDirection: TaxLegalShiftDirection;
}

export interface EvaluatedTaxReminder {
  reminder: TaxObligationReminder;
  competence: string;
  nominalDueDateIso: string;
  dueDateIso: string;
  legalAdjusted: boolean;
  adjustmentReason?: 'prorrogado' | 'antecipado';
  daysRemaining: number;
  businessDaysRemaining: number;
  toleranceDays: number;
  effectiveNoticeDays: number;
  urgency: TaxDueUrgency;
  paidInCompetence: boolean;
  matchingGuidePaid: boolean;
  isAlert: boolean;
}

export interface ClientGuideTaxAlert {
  guide: DocumentItem;
  dueDateIso: string;
  daysRemaining: number;
  businessDaysRemaining: number;
  urgency: 'vencido' | 'vence_hoje' | 'proximo';
}

export interface ClientTaxAlertSummary {
  competence: string;
  toleranceDays: number;
  evaluated: EvaluatedTaxReminder[];
  activeAlerts: EvaluatedTaxReminder[];
  guideAlerts: ClientGuideTaxAlert[];
  overdueCount: number;
  dueTodayCount: number;
  upcomingCount: number;
  settledCount: number;
  totalAlerts: number;
  estimatedAlertTotal: number;
}

export interface DashboardTaxAlertClientRef {
  id: string;
  nome: string;
  reminderId?: string;
  valorEstimado?: number;
}

export interface DashboardTaxAlertItem {
  id: string;
  source: 'default' | 'client';
  codigo: string;
  nome: string;
  diaVencimento: number;
  antecedenciaDias: number;
  toleranceDays: number;
  effectiveNoticeDays: number;
  competence: string;
  nominalDueDateIso: string;
  dueDateIso: string;
  legalAdjusted: boolean;
  adjustmentReason?: 'prorrogado' | 'antecipado';
  daysRemaining: number;
  businessDaysRemaining: number;
  urgency: 'vencido' | 'vence_hoje' | 'proximo';
  observacao?: string;
  pendingClients: DashboardTaxAlertClientRef[];
  settledClientsCount: number;
  estimatedTotal: number;
  clientId?: string;
  clientName?: string;
  reminderId?: string;
}

export interface DashboardTaxAlertSummary {
  competence: string;
  toleranceDays: number;
  alerts: DashboardTaxAlertItem[];
  overdueCount: number;
  dueTodayCount: number;
  upcomingCount: number;
  totalAlerts: number;
  estimatedTotal: number;
}

const URGENCY_PRIORITY: Record<TaxDueUrgency, number> = {
  vencido: 0,
  vence_hoje: 1,
  proximo: 2,
  agendado: 3,
  quitado: 4,
  inativo: 5,
};

export const clampDueDay = (day: number): number => {
  const parsed = Number(day);
  const num = Number.isFinite(parsed) ? Math.round(parsed) : 20;
  if (num < 1) return 1;
  if (num > 31) return 31;
  return num;
};

export const clampNoticeDays = (days: number): number => {
  const parsed = Number(days);
  const num = Number.isFinite(parsed) ? Math.round(parsed) : 5;
  if (num < 1) return 1;
  if (num > 30) return 30;
  return num;
};

export const clampToleranceDays = (days: unknown): number => {
  if (days === undefined || days === null || days === '') return 0;
  const parsed = Number(days);
  const num = Number.isFinite(parsed) ? Math.round(parsed) : 0;
  if (num < 0) return 0;
  if (num > 30) return 30;
  return num;
};

const parseIsoUtcDate = (isoDate: string): Date => {
  const [y, m, d] = isoDate.slice(0, 10).split('-').map(Number);
  return new Date(Date.UTC(y || 1970, (m || 1) - 1, d || 1));
};

const formatUtcDateIso = (date: Date): string => {
  const y = date.getUTCFullYear();
  const m = String(date.getUTCMonth() + 1).padStart(2, '0');
  const d = String(date.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
};

const addDaysIso = (isoDate: string, deltaDays: number): string => {
  const dt = parseIsoUtcDate(isoDate);
  dt.setUTCDate(dt.getUTCDate() + deltaDays);
  return formatUtcDateIso(dt);
};

// Anonymous Gregorian algorithm for Easter Sunday
const getEasterSundayIso = (year: number): string => {
  const a = year % 19;
  const b = Math.floor(year / 100);
  const c = year % 100;
  const d = Math.floor(b / 4);
  const e = b % 4;
  const f = Math.floor((b + 8) / 25);
  const g = Math.floor((b - f + 1) / 3);
  const h = (19 * a + b - d - g + 15) % 30;
  const i = Math.floor(c / 4);
  const k = c % 4;
  const l = (32 + 2 * e + 2 * i - h - k) % 7;
  const m = Math.floor((a + 11 * h + 22 * l) / 451);
  const month = Math.floor((h + l - 7 * m + 114) / 31);
  const day = ((h + l - 7 * m + 114) % 31) + 1;
  return `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
};

const holidayCache = new Map<number, Set<string>>();

export const getBrazilianBankHolidays = (year: number): Set<string> => {
  const cached = holidayCache.get(year);
  if (cached) return cached;

  const fixedSuffixes = [
    '01-01', // Confraternização Universal
    '04-21', // Tiradentes
    '05-01', // Dia do Trabalhador
    '09-07', // Independência do Brasil
    '10-12', // Nossa Senhora Aparecida
    '11-02', // Finados
    '11-15', // Proclamação da República
    '11-20', // Dia Nacional de Zumbi e da Consciência Negra (Lei 14.759/2023)
    '12-25', // Natal
  ];

  const easterIso = getEasterSundayIso(year);
  const holidays = new Set<string>(
    fixedSuffixes.map((mmdd) => `${year}-${mmdd}`),
  );
  holidays.add(addDaysIso(easterIso, -48)); // Segunda de Carnaval (bancário)
  holidays.add(addDaysIso(easterIso, -47)); // Terça de Carnaval (bancário)
  holidays.add(addDaysIso(easterIso, -2)); // Sexta-feira Santa (nacional)
  holidays.add(addDaysIso(easterIso, 60)); // Corpus Christi (bancário)

  holidayCache.set(year, holidays);
  return holidays;
};

export const isBusinessDayIso = (isoDate: string): boolean => {
  const dt = parseIsoUtcDate(isoDate);
  const dow = dt.getUTCDay();
  if (dow === 0 || dow === 6) return false;
  return !getBrazilianBankHolidays(dt.getUTCFullYear()).has(isoDate.slice(0, 10));
};

export const businessDaysBetween = (earlierIso: string, laterIso: string): number => {
  const start = earlierIso.slice(0, 10);
  const end = laterIso.slice(0, 10);
  if (start === end) return 0;

  if (end < start) {
    return -businessDaysBetween(end, start);
  }

  let count = 0;
  let cursor = addDaysIso(start, 1);
  let guard = 0;
  while (cursor <= end && guard < 4000) {
    if (isBusinessDayIso(cursor)) count += 1;
    cursor = addDaysIso(cursor, 1);
    guard += 1;
  }
  return count;
};

const ANTICIPATE_CODES = new Set([
  'PIS',
  'COFINS',
  'PIS/COFINS',
  'IPI',
  'IRRF',
  'CSLL',
  'IRPJ',
]);

export const getTaxLegalShiftDirection = (codigo: string): TaxLegalShiftDirection => {
  const normalized = String(codigo || '').trim().toUpperCase();
  if (ANTICIPATE_CODES.has(normalized)) {
    return 'anterior';
  }
  return 'proximo';
};

export const resolveLegalTaxDueDate = (
  year: number,
  zeroBasedMonth: number,
  nominalDay: number,
  codigo = '',
): ResolvedLegalTaxDueDate => {
  const nominalDueDateIso = dueDate(year, zeroBasedMonth, clampDueDay(nominalDay));
  const shiftDirection = getTaxLegalShiftDirection(codigo);
  const step = shiftDirection === 'anterior' ? -1 : 1;

  let cursor = nominalDueDateIso;
  let guard = 0;
  while (!isBusinessDayIso(cursor) && guard < 15) {
    cursor = addDaysIso(cursor, step);
    guard += 1;
  }

  const adjusted = cursor !== nominalDueDateIso;
  return {
    nominalDueDateIso,
    legalDueDateIso: cursor,
    adjusted,
    ...(adjusted
      ? { adjustmentReason: shiftDirection === 'anterior' ? 'antecipado' : 'prorrogado' }
      : {}),
    shiftDirection,
  };
};

const nextCompetenceFrom = (competence: string): {
  competence: string;
  year: number;
  monthIdx: number;
} => {
  const [yStr, mStr] = competence.split('-');
  let year = Number(yStr);
  let monthIdx = Number(mStr); // already 1..12, so next zero-based index is current 1-based month
  if (monthIdx >= 12) {
    year += 1;
    monthIdx = 0;
  }
  return {
    competence: `${year}-${String(monthIdx + 1).padStart(2, '0')}`,
    year,
    monthIdx,
  };
};

export const resolveTaxDefaultTemplates = (
  configured?: TaxObligationTemplate[],
): TaxObligationTemplate[] => {
  const source =
    configured === undefined ? DEFAULT_TAX_OBLIGATION_TEMPLATES : configured;
  const seen = new Set<string>();
  const normalized: TaxObligationTemplate[] = [];

  for (const item of source) {
    if (!item || typeof item !== 'object') continue;
    const codigo = String(item.codigo || '').trim().toUpperCase();
    const nome = String(item.nome || '').trim();
    if (!codigo || !nome || seen.has(codigo)) continue;
    seen.add(codigo);
    normalized.push({
      codigo,
      nome,
      diaVencimento: clampDueDay(item.diaVencimento),
      antecedenciaDias: clampNoticeDays(item.antecedenciaDias),
      ativo: item.ativo !== false,
      ...(item.observacao?.trim() ? { observacao: item.observacao.trim() } : {}),
      ...(Array.isArray(item.competenciasPagas) && item.competenciasPagas.length > 0
        ? { competenciasPagas: [...new Set(item.competenciasPagas)] }
        : {}),
    });
  }

  return normalized;
};

export const createDefaultClientTaxReminders = (
  clientId: string,
  existing: TaxObligationReminder[] = [],
  codesToInclude: string[] | 'all' = ['DAS', 'PIS/COFINS', 'FGTS', 'INSS', 'ISS'],
  modelo = false,
  templates: TaxObligationTemplate[] = DEFAULT_TAX_OBLIGATION_TEMPLATES,
): TaxObligationReminder[] => {
  const resolvedTemplates = resolveTaxDefaultTemplates(templates);
  const existingCodes = new Set(
    existing
      .filter((r) => r.cli === clientId)
      .map((r) => r.codigo.trim().toUpperCase()),
  );
  const allowedSet =
    codesToInclude === 'all'
      ? null
      : new Set(codesToInclude.map((c) => c.trim().toUpperCase()));

  return resolvedTemplates
    .filter(
      (tpl) =>
        tpl.ativo !== false &&
        (allowedSet === null || allowedSet.has(tpl.codigo)) &&
        !existingCodes.has(tpl.codigo),
    )
    .map((tpl) => ({
      id: uid(),
      cli: clientId,
      codigo: tpl.codigo,
      nome: tpl.nome,
      diaVencimento: tpl.diaVencimento,
      antecedenciaDias: tpl.antecedenciaDias,
      ativo: true,
      competenciasPagas: [],
      observacao: tpl.observacao,
      ...(modelo ? { modelo: true } : {}),
    }));
};

export const applyTaxDefaultsToReminders = (
  existingReminders: TaxObligationReminder[],
  templates: TaxObligationTemplate[],
): TaxObligationReminder[] => {
  const byCode = new Map(
    resolveTaxDefaultTemplates(templates).map((tpl) => [tpl.codigo, tpl]),
  );

  return existingReminders.map((reminder) => {
    const code = reminder.codigo.trim().toUpperCase();
    const tpl = byCode.get(code);
    if (!tpl) return reminder;
    return {
      ...reminder,
      nome: tpl.nome,
      diaVencimento: tpl.diaVencimento,
      antecedenciaDias: tpl.antecedenciaDias,
      ativo: tpl.ativo !== false,
      ...(tpl.observacao ? { observacao: tpl.observacao } : { observacao: undefined }),
    };
  });
};

const isMatchingPaidGuide = (
  guide: DocumentItem,
  codigo: string,
  competence: string,
): boolean => {
  if (getDocCategory(guide) !== 'guia' || guide.gst !== 'g') return false;
  const sameCompetence =
    guide.ref === competence || Boolean(guide.venc && guide.venc.startsWith(competence));
  if (!sameCompetence) return false;

  const code = codigo.trim().toLowerCase();
  const guideType = (guide.tp || '').trim().toLowerCase();
  const guideName = (guide.nome || '').trim().toLowerCase();
  if (!code) return false;
  return guideType === code || guideName.includes(code);
};

export const evaluateClientTaxReminders = (
  reminders: TaxObligationReminder[],
  clientId: string,
  docs: DocumentItem[] = [],
  refToday = todayIso(),
  taxToleranceDays = 0,
): EvaluatedTaxReminder[] => {
  const competence = refToday.slice(0, 7);
  const [yearStr, monthStr] = competence.split('-');
  const year = Number(yearStr);
  const monthIdx = Number(monthStr) - 1;
  const toleranceDays = clampToleranceDays(taxToleranceDays);
  const clientGuides = docs.filter((d) => d.cli === clientId && getDocCategory(d) === 'guia');

  return reminders
    .filter((r) => r.cli === clientId)
    .map((reminder) => {
      const resolved = resolveLegalTaxDueDate(
        year,
        monthIdx,
        reminder.diaVencimento,
        reminder.codigo,
      );
      const dueDateIso = resolved.legalDueDateIso;
      const daysRemaining = daysBetween(refToday, dueDateIso);
      const businessDaysRemaining = businessDaysBetween(refToday, dueDateIso);
      const paidManual = Boolean(reminder.competenciasPagas?.includes(competence));
      const matchingGuidePaid = clientGuides.some((g) =>
        isMatchingPaidGuide(g, reminder.codigo, competence),
      );
      const paidInCompetence = paidManual || matchingGuidePaid;
      const effectiveNoticeDays = clampNoticeDays(reminder.antecedenciaDias) + toleranceDays;

      let urgency: TaxDueUrgency;
      if (!reminder.ativo) {
        urgency = 'inativo';
      } else if (paidInCompetence) {
        urgency = 'quitado';
      } else if (daysRemaining < 0) {
        urgency = 'vencido';
      } else if (daysRemaining === 0) {
        urgency = 'vence_hoje';
      } else if (daysRemaining <= effectiveNoticeDays) {
        urgency = 'proximo';
      } else {
        urgency = 'agendado';
      }

      const isAlert =
        reminder.ativo &&
        !paidInCompetence &&
        (urgency === 'vencido' || urgency === 'vence_hoje' || urgency === 'proximo');

      return {
        reminder,
        competence,
        nominalDueDateIso: resolved.nominalDueDateIso,
        dueDateIso,
        legalAdjusted: resolved.adjusted,
        ...(resolved.adjustmentReason ? { adjustmentReason: resolved.adjustmentReason } : {}),
        daysRemaining,
        businessDaysRemaining,
        toleranceDays,
        effectiveNoticeDays,
        urgency,
        paidInCompetence,
        matchingGuidePaid,
        isAlert,
      };
    })
    .sort((a, b) => {
      const pDiff = URGENCY_PRIORITY[a.urgency] - URGENCY_PRIORITY[b.urgency];
      if (pDiff !== 0) return pDiff;
      return a.daysRemaining - b.daysRemaining || a.reminder.nome.localeCompare(b.reminder.nome, 'pt-BR');
    });
};

export const buildClientTaxAlertSummary = (
  reminders: TaxObligationReminder[],
  clientId: string,
  docs: DocumentItem[] = [],
  refToday = todayIso(),
  guideAlertWindowDays = 7,
  taxToleranceDays = 0,
): ClientTaxAlertSummary => {
  const competence = refToday.slice(0, 7);
  const toleranceDays = clampToleranceDays(taxToleranceDays);
  const evaluated = evaluateClientTaxReminders(
    reminders,
    clientId,
    docs,
    refToday,
    toleranceDays,
  );
  const activeAlerts = evaluated.filter((item) => item.isAlert);
  const effectiveGuideWindow = guideAlertWindowDays + toleranceDays;

  const guideAlerts: ClientGuideTaxAlert[] = docs
    .filter(
      (d) =>
        d.cli === clientId &&
        getDocCategory(d) === 'guia' &&
        d.gst !== 'g' &&
        Boolean(d.venc),
    )
    .map((guide) => {
      const dueDateIso = guide.venc as string;
      const daysRemaining = daysBetween(refToday, dueDateIso);
      const businessDaysRemaining = businessDaysBetween(refToday, dueDateIso);
      const urgency: ClientGuideTaxAlert['urgency'] | null =
        daysRemaining < 0
          ? 'vencido'
          : daysRemaining === 0
            ? 'vence_hoje'
            : daysRemaining <= effectiveGuideWindow
              ? 'proximo'
              : null;
      return urgency
        ? { guide, dueDateIso, daysRemaining, businessDaysRemaining, urgency }
        : null;
    })
    .filter((item): item is ClientGuideTaxAlert => item !== null)
    .sort((a, b) => a.daysRemaining - b.daysRemaining);

  const overdueCount =
    activeAlerts.filter((a) => a.urgency === 'vencido').length +
    guideAlerts.filter((g) => g.urgency === 'vencido').length;
  const dueTodayCount =
    activeAlerts.filter((a) => a.urgency === 'vence_hoje').length +
    guideAlerts.filter((g) => g.urgency === 'vence_hoje').length;
  const upcomingCount =
    activeAlerts.filter((a) => a.urgency === 'proximo').length +
    guideAlerts.filter((g) => g.urgency === 'proximo').length;
  const settledCount = evaluated.filter((e) => e.urgency === 'quitado').length;

  const estimatedAlertTotal = roundCurrency(
    activeAlerts.reduce((acc, a) => acc + Number(a.reminder.valorEstimado || 0), 0) +
      guideAlerts.reduce((acc, g) => acc + Number(g.guide.valor || 0), 0),
  );

  return {
    competence,
    toleranceDays,
    evaluated,
    activeAlerts,
    guideAlerts,
    overdueCount,
    dueTodayCount,
    upcomingCount,
    settledCount,
    totalAlerts: activeAlerts.length + guideAlerts.length,
    estimatedAlertTotal,
  };
};

export const buildDashboardTaxAlerts = (
  configTaxDefaults: TaxObligationTemplate[] | undefined,
  clientReminders: TaxObligationReminder[] = [],
  clients: Client[] = [],
  docs: DocumentItem[] = [],
  refToday = todayIso(),
  taxToleranceDays = 0,
): DashboardTaxAlertSummary => {
  const competence = refToday.slice(0, 7);
  const [yearStr, monthStr] = competence.split('-');
  const year = Number(yearStr);
  const monthIdx = Number(monthStr) - 1;
  const nextCycle = nextCompetenceFrom(competence);
  const toleranceDays = clampToleranceDays(taxToleranceDays);
  const activeClients = clients.filter((c) => c.st !== 'inativo');
  const resolvedDefaults = resolveTaxDefaultTemplates(configTaxDefaults);
  const alerts: DashboardTaxAlertItem[] = [];
  const coveredDefaultKeySet = new Set<string>();

  for (const tpl of resolvedDefaults) {
    if (tpl.ativo === false) continue;

    const dueDay = clampDueDay(tpl.diaVencimento);
    const noticeDays = clampNoticeDays(tpl.antecedenciaDias);
    const effectiveNoticeDays = noticeDays + toleranceDays;

    // Check current competence first; if globally paid in current competence, look ahead to next competence
    let targetCompetence = competence;
    let resolved = resolveLegalTaxDueDate(year, monthIdx, dueDay, tpl.codigo);

    if (tpl.competenciasPagas?.includes(competence)) {
      if (tpl.competenciasPagas?.includes(nextCycle.competence)) continue;
      const nextResolved = resolveLegalTaxDueDate(
        nextCycle.year,
        nextCycle.monthIdx,
        dueDay,
        tpl.codigo,
      );
      const nextDays = daysBetween(refToday, nextResolved.legalDueDateIso);
      if (nextDays > effectiveNoticeDays) continue;
      targetCompetence = nextCycle.competence;
      resolved = nextResolved;
    }

    const evaluateTemplateCycle = (
      cycleComp: string,
      cycleResolved: ResolvedLegalTaxDueDate,
    ) => {
      const daysRemaining = daysBetween(refToday, cycleResolved.legalDueDateIso);
      const businessDaysRemaining = businessDaysBetween(
        refToday,
        cycleResolved.legalDueDateIso,
      );
      const urgency: DashboardTaxAlertItem['urgency'] | null =
        daysRemaining < 0
          ? 'vencido'
          : daysRemaining === 0
            ? 'vence_hoje'
            : daysRemaining <= effectiveNoticeDays
              ? 'proximo'
              : null;

      if (!urgency) return null;

      const pendingClients: DashboardTaxAlertClientRef[] = [];
      let settledClientsCount = 0;
      let optedOutOrCustomCount = 0;
      const matchedClientKeys: string[] = [];

      for (const client of activeClients) {
        const clientReminder = clientReminders.find(
          (r) =>
            r.cli === client.id &&
            r.codigo.trim().toUpperCase() === tpl.codigo,
        );
        const clientGuides = docs.filter(
          (d) => d.cli === client.id && getDocCategory(d) === 'guia',
        );
        const paidByGuide = clientGuides.some((g) =>
          isMatchingPaidGuide(g, tpl.codigo, cycleComp),
        );

        if (clientReminder) {
          if (!clientReminder.ativo) {
            optedOutOrCustomCount += 1;
            continue;
          }
          const paidManual = Boolean(clientReminder.competenciasPagas?.includes(cycleComp));
          if (paidManual || paidByGuide) {
            settledClientsCount += 1;
            continue;
          }
          const sameRule =
            clampDueDay(clientReminder.diaVencimento) === dueDay &&
            clampNoticeDays(clientReminder.antecedenciaDias) === noticeDays;
          if (!sameRule) {
            optedOutOrCustomCount += 1;
            continue;
          }
          matchedClientKeys.push(`${client.id}::${tpl.codigo}`);
          pendingClients.push({
            id: client.id,
            nome: client.nome,
            reminderId: clientReminder.id,
            valorEstimado: clientReminder.valorEstimado,
          });
        } else if (paidByGuide) {
          settledClientsCount += 1;
        } else {
          pendingClients.push({
            id: client.id,
            nome: client.nome,
          });
        }
      }

      return {
        cycleComp,
        cycleResolved,
        daysRemaining,
        businessDaysRemaining,
        urgency,
        pendingClients,
        settledClientsCount,
        optedOutOrCustomCount,
        matchedClientKeys,
      };
    };

    let evaluatedCycle = evaluateTemplateCycle(targetCompetence, resolved);
    if (!evaluatedCycle) continue;

    // If current competence was settled across all non-custom active clients, check next month lookahead
    if (
      targetCompetence === competence &&
      activeClients.length > 0 &&
      evaluatedCycle.pendingClients.length === 0
    ) {
      if (
        evaluatedCycle.settledClientsCount > 0 &&
        !tpl.competenciasPagas?.includes(nextCycle.competence)
      ) {
        const nextResolved = resolveLegalTaxDueDate(
          nextCycle.year,
          nextCycle.monthIdx,
          dueDay,
          tpl.codigo,
        );
        const nextDays = daysBetween(refToday, nextResolved.legalDueDateIso);
        if (nextDays <= effectiveNoticeDays) {
          const nextEvaluated = evaluateTemplateCycle(nextCycle.competence, nextResolved);
          if (
            nextEvaluated &&
            (nextEvaluated.pendingClients.length > 0 ||
              (nextEvaluated.settledClientsCount === 0 &&
                nextEvaluated.optedOutOrCustomCount === 0))
          ) {
            evaluatedCycle = nextEvaluated;
          } else {
            continue;
          }
        } else {
          continue;
        }
      } else if (
        evaluatedCycle.settledClientsCount > 0 ||
        evaluatedCycle.optedOutOrCustomCount > 0
      ) {
        continue;
      }
    }

    for (const key of evaluatedCycle.matchedClientKeys) {
      coveredDefaultKeySet.add(key);
    }

    const estimatedTotal = roundCurrency(
      evaluatedCycle.pendingClients.reduce(
        (acc, c) => acc + Number(c.valorEstimado || 0),
        0,
      ),
    );

    alerts.push({
      id: `default:${tpl.codigo}`,
      source: 'default',
      codigo: tpl.codigo,
      nome: tpl.nome,
      diaVencimento: dueDay,
      antecedenciaDias: noticeDays,
      toleranceDays,
      effectiveNoticeDays,
      competence: evaluatedCycle.cycleComp,
      nominalDueDateIso: evaluatedCycle.cycleResolved.nominalDueDateIso,
      dueDateIso: evaluatedCycle.cycleResolved.legalDueDateIso,
      legalAdjusted: evaluatedCycle.cycleResolved.adjusted,
      ...(evaluatedCycle.cycleResolved.adjustmentReason
        ? { adjustmentReason: evaluatedCycle.cycleResolved.adjustmentReason }
        : {}),
      daysRemaining: evaluatedCycle.daysRemaining,
      businessDaysRemaining: evaluatedCycle.businessDaysRemaining,
      urgency: evaluatedCycle.urgency,
      observacao: tpl.observacao,
      pendingClients: evaluatedCycle.pendingClients,
      settledClientsCount: evaluatedCycle.settledClientsCount,
      estimatedTotal,
    });
  }

  for (const client of activeClients) {
    const evaluated = evaluateClientTaxReminders(
      clientReminders,
      client.id,
      docs,
      refToday,
      toleranceDays,
    );
    const clientGuides = docs.filter(
      (d) => d.cli === client.id && getDocCategory(d) === 'guia',
    );

    for (const item of evaluated) {
      const code = item.reminder.codigo.trim().toUpperCase();
      if (coveredDefaultKeySet.has(`${client.id}::${code}`)) {
        continue;
      }

      let activeAlertItem = item;
      if (!activeAlertItem.isAlert && activeAlertItem.urgency === 'quitado' && item.reminder.ativo) {
        // Look ahead to next month when current month is settled and tolerance window reaches it
        const nextResolved = resolveLegalTaxDueDate(
          nextCycle.year,
          nextCycle.monthIdx,
          item.reminder.diaVencimento,
          item.reminder.codigo,
        );
        const nextDays = daysBetween(refToday, nextResolved.legalDueDateIso);
        const nextBizDays = businessDaysBetween(refToday, nextResolved.legalDueDateIso);
        const nextPaidManual = Boolean(
          item.reminder.competenciasPagas?.includes(nextCycle.competence),
        );
        const nextPaidGuide = clientGuides.some((g) =>
          isMatchingPaidGuide(g, item.reminder.codigo, nextCycle.competence),
        );
        if (!nextPaidManual && !nextPaidGuide && nextDays <= item.effectiveNoticeDays) {
          const nextUrgency: DashboardTaxAlertItem['urgency'] =
            nextDays < 0 ? 'vencido' : nextDays === 0 ? 'vence_hoje' : 'proximo';
          activeAlertItem = {
            ...item,
            competence: nextCycle.competence,
            nominalDueDateIso: nextResolved.nominalDueDateIso,
            dueDateIso: nextResolved.legalDueDateIso,
            legalAdjusted: nextResolved.adjusted,
            ...(nextResolved.adjustmentReason
              ? { adjustmentReason: nextResolved.adjustmentReason }
              : { adjustmentReason: undefined }),
            daysRemaining: nextDays,
            businessDaysRemaining: nextBizDays,
            urgency: nextUrgency,
            paidInCompetence: false,
            matchingGuidePaid: false,
            isAlert: true,
          };
        }
      }

      if (!activeAlertItem.isAlert) continue;
      if (
        activeAlertItem.urgency === 'agendado' ||
        activeAlertItem.urgency === 'quitado' ||
        activeAlertItem.urgency === 'inativo'
      ) {
        continue;
      }

      alerts.push({
        id: `client:${activeAlertItem.reminder.id}`,
        source: 'client',
        codigo: code,
        nome: activeAlertItem.reminder.nome,
        diaVencimento: clampDueDay(activeAlertItem.reminder.diaVencimento),
        antecedenciaDias: clampNoticeDays(activeAlertItem.reminder.antecedenciaDias),
        toleranceDays: activeAlertItem.toleranceDays,
        effectiveNoticeDays: activeAlertItem.effectiveNoticeDays,
        competence: activeAlertItem.competence,
        nominalDueDateIso: activeAlertItem.nominalDueDateIso,
        dueDateIso: activeAlertItem.dueDateIso,
        legalAdjusted: activeAlertItem.legalAdjusted,
        ...(activeAlertItem.adjustmentReason
          ? { adjustmentReason: activeAlertItem.adjustmentReason }
          : {}),
        daysRemaining: activeAlertItem.daysRemaining,
        businessDaysRemaining: activeAlertItem.businessDaysRemaining,
        urgency: activeAlertItem.urgency,
        observacao: activeAlertItem.reminder.observacao,
        pendingClients: [
          {
            id: client.id,
            nome: client.nome,
            reminderId: activeAlertItem.reminder.id,
            valorEstimado: activeAlertItem.reminder.valorEstimado,
          },
        ],
        settledClientsCount: 0,
        estimatedTotal: roundCurrency(Number(activeAlertItem.reminder.valorEstimado || 0)),
        clientId: client.id,
        clientName: client.nome,
        reminderId: activeAlertItem.reminder.id,
      });
    }
  }

  alerts.sort((a, b) => {
    const pDiff = URGENCY_PRIORITY[a.urgency] - URGENCY_PRIORITY[b.urgency];
    if (pDiff !== 0) return pDiff;
    return a.daysRemaining - b.daysRemaining || a.codigo.localeCompare(b.codigo, 'pt-BR');
  });

  return {
    competence,
    toleranceDays,
    alerts,
    overdueCount: alerts.filter((a) => a.urgency === 'vencido').length,
    dueTodayCount: alerts.filter((a) => a.urgency === 'vence_hoje').length,
    upcomingCount: alerts.filter((a) => a.urgency === 'proximo').length,
    totalAlerts: alerts.length,
    estimatedTotal: roundCurrency(alerts.reduce((acc, a) => acc + a.estimatedTotal, 0)),
  };
};

export const formatTaxCountdown = (
  daysRemaining: number,
  businessDaysRemaining?: number,
): string => {
  if (daysRemaining < -1) return `Vencido há ${Math.abs(daysRemaining)} dias`;
  if (daysRemaining === -1) return 'Venceu ontem';
  if (daysRemaining === 0) return 'Vence hoje';
  if (daysRemaining === 1) {
    if (businessDaysRemaining !== undefined) {
      return businessDaysRemaining === 1
        ? 'Vence amanhã (1 dia útil)'
        : 'Vence amanhã';
    }
    return 'Vence amanhã';
  }
  if (businessDaysRemaining !== undefined) {
    const bizLabel =
      businessDaysRemaining === 1 ? '1 dia útil' : `${businessDaysRemaining} dias úteis`;
    return `Vence em ${daysRemaining} dias (${bizLabel})`;
  }
  return `Vence em ${daysRemaining} dias`;
};
