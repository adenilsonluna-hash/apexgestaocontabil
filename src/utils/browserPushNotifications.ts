import type {
  AccountingIntakeRecord,
  Client,
  LedgerEntry,
  MonthlyClosingRecord,
} from '../types/apex';
import type { CrmFlowExecutionLog, CrmLeadFlow } from '../types/crmApex';
import type { DashboardTaxAlertItem } from './taxReminders';

export type BrowserPushPermissionState = 'granted' | 'denied' | 'default' | 'unsupported';

export type BrowserPushCategory =
  | 'urgent_tax'
  | 'cash_flow'
  | 'accounting_completed'
  | 'flow_completed'
  | 'test';

export type BrowserPushTargetView =
  | 'painel_impostos'
  | 'financeiro_fluxo'
  | 'contabil_processos'
  | 'crm_fluxos';

export interface BrowserPushPreferences {
  enabled: boolean;
  notifyUrgentTaxes: boolean;
  notifyCashFlow: boolean;
  notifyAccountingProcesses: boolean;
  notifyCompletedFlows: boolean;
  backgroundOnly: boolean;
  urgentTaxDaysThreshold: number;
  cashFlowDaysThreshold: number;
}

export interface BrowserPushAlertCandidate {
  dedupeKey: string;
  category: BrowserPushCategory;
  title: string;
  body: string;
  tag: string;
  requireInteraction?: boolean;
  targetView: BrowserPushTargetView;
  createdAtIso: string;
}

export interface BrowserPushHistoryEntry {
  id: string;
  dedupeKey: string;
  category: BrowserPushCategory;
  title: string;
  body: string;
  targetView: BrowserPushTargetView;
  deliveryMethod: 'service_worker' | 'window_notification' | 'in_app_fallback';
  dispatchedAtIso: string;
}

export interface FlowCompletionSnapshot {
  seenLogIds: Record<string, true>;
  qualifiedByFlowId: Record<string, number>;
}

export interface AccountingProcessSnapshot {
  completedIntakeStatuses: Record<string, 'aprovada' | 'processada'>;
  closedPeriodIds: Record<string, true>;
}

export const BROWSER_PUSH_PREFS_STORAGE_KEY = 'apex_browser_push_prefs_v1';
export const BROWSER_PUSH_DISPATCHED_STORAGE_KEY = 'apex_browser_push_dispatched_v1';
export const BROWSER_PUSH_HISTORY_STORAGE_KEY = 'apex_browser_push_history_v1';

export const DEFAULT_BROWSER_PUSH_PREFERENCES: BrowserPushPreferences = {
  enabled: false,
  notifyUrgentTaxes: true,
  notifyCashFlow: true,
  notifyAccountingProcesses: true,
  notifyCompletedFlows: true,
  backgroundOnly: false,
  urgentTaxDaysThreshold: 2,
  cashFlowDaysThreshold: 2,
};

function clampDays(value: unknown, fallback: number): number {
  if (typeof value === 'number' && Number.isFinite(value)) {
    return Math.max(0, Math.min(15, Math.round(value)));
  }
  return fallback;
}

export function normalizeBrowserPushPreferences(
  raw: Partial<BrowserPushPreferences> | null | undefined,
): BrowserPushPreferences {
  return {
    enabled: Boolean(raw?.enabled),
    notifyUrgentTaxes:
      typeof raw?.notifyUrgentTaxes === 'boolean'
        ? raw.notifyUrgentTaxes
        : DEFAULT_BROWSER_PUSH_PREFERENCES.notifyUrgentTaxes,
    notifyCashFlow:
      typeof raw?.notifyCashFlow === 'boolean'
        ? raw.notifyCashFlow
        : DEFAULT_BROWSER_PUSH_PREFERENCES.notifyCashFlow,
    notifyAccountingProcesses:
      typeof raw?.notifyAccountingProcesses === 'boolean'
        ? raw.notifyAccountingProcesses
        : DEFAULT_BROWSER_PUSH_PREFERENCES.notifyAccountingProcesses,
    notifyCompletedFlows:
      typeof raw?.notifyCompletedFlows === 'boolean'
        ? raw.notifyCompletedFlows
        : DEFAULT_BROWSER_PUSH_PREFERENCES.notifyCompletedFlows,
    backgroundOnly:
      typeof raw?.backgroundOnly === 'boolean'
        ? raw.backgroundOnly
        : DEFAULT_BROWSER_PUSH_PREFERENCES.backgroundOnly,
    urgentTaxDaysThreshold: clampDays(
      raw?.urgentTaxDaysThreshold,
      DEFAULT_BROWSER_PUSH_PREFERENCES.urgentTaxDaysThreshold,
    ),
    cashFlowDaysThreshold: clampDays(
      raw?.cashFlowDaysThreshold,
      DEFAULT_BROWSER_PUSH_PREFERENCES.cashFlowDaysThreshold,
    ),
  };
}

export function loadBrowserPushPreferences(): BrowserPushPreferences {
  if (typeof window === 'undefined' || !window.localStorage) {
    return { ...DEFAULT_BROWSER_PUSH_PREFERENCES };
  }
  try {
    const raw = window.localStorage.getItem(BROWSER_PUSH_PREFS_STORAGE_KEY);
    if (!raw) return { ...DEFAULT_BROWSER_PUSH_PREFERENCES };
    return normalizeBrowserPushPreferences(JSON.parse(raw) as Partial<BrowserPushPreferences>);
  } catch {
    return { ...DEFAULT_BROWSER_PUSH_PREFERENCES };
  }
}

export function saveBrowserPushPreferences(prefs: BrowserPushPreferences): void {
  if (typeof window === 'undefined' || !window.localStorage) return;
  try {
    window.localStorage.setItem(
      BROWSER_PUSH_PREFS_STORAGE_KEY,
      JSON.stringify(normalizeBrowserPushPreferences(prefs)),
    );
  } catch {
    // Ignore storage quota / privacy mode errors
  }
}

export function loadDispatchedPushKeys(): string[] {
  if (typeof window === 'undefined' || !window.localStorage) return [];
  try {
    const raw = window.localStorage.getItem(BROWSER_PUSH_DISPATCHED_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.filter((item): item is string => typeof item === 'string') : [];
  } catch {
    return [];
  }
}

export function saveDispatchedPushKeys(keys: string[]): void {
  if (typeof window === 'undefined' || !window.localStorage) return;
  try {
    const capped = keys.slice(-200);
    window.localStorage.setItem(BROWSER_PUSH_DISPATCHED_STORAGE_KEY, JSON.stringify(capped));
  } catch {
    // Ignore storage errors
  }
}

export function loadPushHistory(): BrowserPushHistoryEntry[] {
  if (typeof window === 'undefined' || !window.localStorage) return [];
  try {
    const raw = window.localStorage.getItem(BROWSER_PUSH_HISTORY_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed.slice(0, 20) as BrowserPushHistoryEntry[]) : [];
  } catch {
    return [];
  }
}

export function savePushHistory(entries: BrowserPushHistoryEntry[]): void {
  if (typeof window === 'undefined' || !window.localStorage) return;
  try {
    window.localStorage.setItem(
      BROWSER_PUSH_HISTORY_STORAGE_KEY,
      JSON.stringify(entries.slice(0, 20)),
    );
  } catch {
    // Ignore storage errors
  }
}

export function isCategoryEnabledInPreferences(
  prefs: BrowserPushPreferences,
  category: BrowserPushCategory,
): boolean {
  switch (category) {
    case 'urgent_tax':
      return prefs.notifyUrgentTaxes;
    case 'cash_flow':
      return prefs.notifyCashFlow;
    case 'accounting_completed':
      return prefs.notifyAccountingProcesses;
    case 'flow_completed':
      return prefs.notifyCompletedFlows;
    case 'test':
      return true;
    default:
      return false;
  }
}

export function countPrimaryEnabledCategories(prefs: BrowserPushPreferences): number {
  return (
    (prefs.notifyUrgentTaxes ? 1 : 0) +
    (prefs.notifyCashFlow ? 1 : 0) +
    (prefs.notifyAccountingProcesses ? 1 : 0)
  );
}

export function shouldDispatchPushCandidate(
  prefs: BrowserPushPreferences,
  category: BrowserPushCategory,
  permission: BrowserPushPermissionState,
  visibilityState: 'visible' | 'hidden' | string,
): boolean {
  if (category === 'test') {
    return permission === 'granted';
  }
  if (permission !== 'granted') return false;
  if (!shouldDeliverPushNow(prefs, visibilityState)) return false;
  return isCategoryEnabledInPreferences(prefs, category);
}

export function getBrowserPushCategoryLabel(category: BrowserPushCategory): string {
  switch (category) {
    case 'urgent_tax':
      return 'Vencimentos de impostos';
    case 'cash_flow':
      return 'Fluxo de caixa';
    case 'accounting_completed':
      return 'Processos contábeis';
    case 'flow_completed':
      return 'Fluxos CRM';
    case 'test':
      return 'Teste de push';
    default:
      return 'Sistema';
  }
}

export function buildCategoryTestCandidate(
  category: BrowserPushCategory = 'test',
  nowIso = new Date().toISOString(),
): BrowserPushAlertCandidate {
  if (category === 'urgent_tax') {
    return {
      dedupeKey: `test-push:urgent_tax:${nowIso}`,
      category: 'urgent_tax',
      title: 'Teste — Vencimento de Imposto (DAS)',
      body: 'Exemplo de aviso push: guia DAS do Simples Nacional vence em 2 dias.',
      tag: 'apex-push-test-tax',
      requireInteraction: false,
      targetView: 'painel_impostos',
      createdAtIso: nowIso,
    };
  }
  if (category === 'cash_flow') {
    return {
      dedupeKey: `test-push:cash_flow:${nowIso}`,
      category: 'cash_flow',
      title: 'Teste — Alerta de Fluxo de Caixa',
      body: 'Exemplo de aviso push: conta a pagar de R$ 2.450,00 vence hoje no financeiro.',
      tag: 'apex-push-test-cashflow',
      requireInteraction: false,
      targetView: 'financeiro_fluxo',
      createdAtIso: nowIso,
    };
  }
  if (category === 'accounting_completed') {
    return {
      dedupeKey: `test-push:accounting:${nowIso}`,
      category: 'accounting_completed',
      title: 'Teste — Processo Contábil Concluído',
      body: 'Exemplo de aviso push: fechamento mensal da competência foi concluído com sucesso.',
      tag: 'apex-push-test-accounting',
      requireInteraction: false,
      targetView: 'contabil_processos',
      createdAtIso: nowIso,
    };
  }
  if (category === 'flow_completed') {
    return {
      dedupeKey: `test-push:crm:${nowIso}`,
      category: 'flow_completed',
      title: 'Teste — Fluxo Comercial Finalizado',
      body: 'Exemplo de aviso push: novo lead qualificado concluiu o fluxo comercial no CRM.',
      tag: 'apex-push-test-crm',
      requireInteraction: false,
      targetView: 'crm_fluxos',
      createdAtIso: nowIso,
    };
  }
  return {
    dedupeKey: `test-push:general:${nowIso}`,
    category: 'test',
    title: 'APEX — Notificações Push Configuradas',
    body: 'Seus alertas de vencimentos de impostos, fluxo de caixa e processos contábeis estão prontos.',
    tag: 'apex-push-test',
    requireInteraction: false,
    targetView: 'painel_impostos',
    createdAtIso: nowIso,
  };
}

function formatDateBrFromIso(isoDate: string): string {
  const parts = isoDate.slice(0, 10).split('-');
  if (parts.length !== 3) return isoDate;
  return `${parts[2]}/${parts[1]}/${parts[0]}`;
}

function formatBrlCompact(value: number): string {
  const safe = Number.isFinite(value) ? value : 0;
  return new Intl.NumberFormat('pt-BR', {
    style: 'currency',
    currency: 'BRL',
  }).format(safe);
}

function diffDaysBetweenIso(fromIso: string, toIso: string): number {
  const a = new Date(`${fromIso.slice(0, 10)}T00:00:00Z`).getTime();
  const b = new Date(`${toIso.slice(0, 10)}T00:00:00Z`).getTime();
  if (!Number.isFinite(a) || !Number.isFinite(b)) return 999;
  return Math.round((b - a) / 86400000);
}

/**
 * Pure extractor for urgent tax alerts (overdue, due today, or within threshold days).
 */
export function extractUrgentTaxPushCandidates(
  taxAlerts: DashboardTaxAlertItem[],
  daysThreshold = 2,
  todayDateKey = new Date().toISOString().slice(0, 10),
  nowIso = new Date().toISOString(),
): BrowserPushAlertCandidate[] {
  const safeThreshold = Math.max(0, Math.round(daysThreshold));
  const candidates: BrowserPushAlertCandidate[] = [];

  for (const item of taxAlerts) {
    const isUrgent =
      item.urgency === 'vencido' ||
      item.urgency === 'vence_hoje' ||
      item.daysRemaining <= safeThreshold;

    if (!isUrgent) continue;

    const targetLabel =
      item.source === 'client' && item.clientName
        ? item.clientName
        : item.pendingClients.length > 0
          ? `${item.pendingClients.length} empresa(s) pendente(s)`
          : 'Regra fiscal padrão';

    let urgencyText = `Vence em ${item.daysRemaining} dia(s)`;
    if (item.daysRemaining < 0) {
      const overdueDays = Math.abs(item.daysRemaining);
      urgencyText = `VENCIDO há ${overdueDays} ${overdueDays === 1 ? 'dia' : 'dias'}`;
    } else if (item.daysRemaining === 0) {
      urgencyText = 'VENCE HOJE';
    } else if (item.daysRemaining === 1) {
      urgencyText = 'Vence amanhã';
    }

    candidates.push({
      dedupeKey: `urgent-tax:${todayDateKey}:${item.id}:${item.dueDateIso}`,
      category: 'urgent_tax',
      title: `Imposto urgente: ${item.codigo}`,
      body: `${targetLabel} · ${urgencyText} (${formatDateBrFromIso(item.dueDateIso)}).`,
      tag: `apex-tax-${item.id}`,
      requireInteraction: item.daysRemaining <= 0,
      targetView: 'painel_impostos',
      createdAtIso: nowIso,
    });
  }

  return candidates;
}

/**
 * Pure extractor for cash flow alerts (unpaid receivables/payables due within threshold or overdue).
 */
export function extractCashFlowPushCandidates(
  ledgerEntries: LedgerEntry[],
  clients: Pick<Client, 'id' | 'nome'>[],
  daysThreshold = 2,
  todayDateKey = new Date().toISOString().slice(0, 10),
  nowIso = new Date().toISOString(),
): BrowserPushAlertCandidate[] {
  const safeThreshold = Math.max(0, Math.round(daysThreshold));
  const clientNameById = new Map<string, string>();
  for (const c of clients) {
    clientNameById.set(c.id, c.nome);
  }

  const candidates: BrowserPushAlertCandidate[] = [];

  for (const entry of ledgerEntries) {
    if (entry.pago) continue;
    if (!entry.venc) continue;

    const daysRemaining = diffDaysBetweenIso(todayDateKey, entry.venc);
    if (daysRemaining > safeThreshold) continue;

    const isReceivable = entry.tipo === 'r';
    const flowLabel = isReceivable ? 'Conta a receber' : 'Conta a pagar';
    const counterpart =
      (entry.cli && clientNameById.get(entry.cli)) ||
      entry.forn ||
      entry.avulsoPagador?.nome ||
      'Financeiro do escritório';

    let urgencyText = `Vence em ${daysRemaining} dia(s)`;
    if (daysRemaining < 0) {
      const overdueDays = Math.abs(daysRemaining);
      urgencyText = `Em atraso há ${overdueDays} ${overdueDays === 1 ? 'dia' : 'dias'}`;
    } else if (daysRemaining === 0) {
      urgencyText = 'Vence hoje';
    } else if (daysRemaining === 1) {
      urgencyText = 'Vence amanhã';
    }

    candidates.push({
      dedupeKey: `cash-flow:${todayDateKey}:${entry.id}:${entry.venc}`,
      category: 'cash_flow',
      title: `Fluxo de caixa · ${flowLabel}`,
      body: `${counterpart} · ${formatBrlCompact(entry.valor)} · ${urgencyText} (${formatDateBrFromIso(entry.venc)}).`,
      tag: `apex-cashflow-${entry.id}`,
      requireInteraction: daysRemaining <= 0,
      targetView: 'financeiro_fluxo',
      createdAtIso: nowIso,
    });
  }

  return candidates;
}

/**
 * Builds an initial snapshot of already-completed accounting intakes and closed monthly periods
 * so notifications fire only when new accounting processes reach completion.
 */
export function buildAccountingProcessSnapshot(
  intakes: AccountingIntakeRecord[],
  closings: MonthlyClosingRecord[],
): AccountingProcessSnapshot {
  const completedIntakeStatuses: Record<string, 'aprovada' | 'processada'> = {};
  for (const intake of intakes) {
    if (intake.status === 'aprovada' || intake.status === 'processada') {
      completedIntakeStatuses[intake.id] = intake.status;
    }
  }

  const closedPeriodIds: Record<string, true> = {};
  for (const closing of closings) {
    if (closing.status === 'fechado') {
      closedPeriodIds[closing.id] = true;
    }
  }

  return { completedIntakeStatuses, closedPeriodIds };
}

/**
 * Pure detector for newly completed accounting processes (approved/processed intakes and closed monthly periods).
 */
export function extractAccountingProcessCompletionCandidates(
  intakes: AccountingIntakeRecord[],
  closings: MonthlyClosingRecord[],
  clients: Pick<Client, 'id' | 'nome'>[],
  previousSnapshot: AccountingProcessSnapshot,
  nowIso = new Date().toISOString(),
): {
  candidates: BrowserPushAlertCandidate[];
  nextSnapshot: AccountingProcessSnapshot;
} {
  const clientNameById = new Map<string, string>();
  for (const c of clients) {
    clientNameById.set(c.id, c.nome);
  }

  const candidates: BrowserPushAlertCandidate[] = [];

  for (const intake of intakes) {
    if (intake.status !== 'aprovada' && intake.status !== 'processada') continue;
    const prevStatus = previousSnapshot.completedIntakeStatuses[intake.id];
    if (prevStatus === intake.status) continue;
    if (prevStatus === 'processada' && intake.status === 'aprovada') continue;

    const companyName = clientNameById.get(intake.cli) || 'Empresa';
    const statusVerb =
      intake.status === 'processada' ? 'processado na contabilidade' : 'aprovado para escrituração';

    candidates.push({
      dedupeKey: `accounting-intake:${intake.id}:${intake.status}`,
      category: 'accounting_completed',
      title: `Processo contábil concluído · ${companyName}`,
      body: `"${intake.titulo}" (${intake.competencia}) foi ${statusVerb}.`,
      tag: `apex-accounting-intake-${intake.id}`,
      requireInteraction: false,
      targetView: 'contabil_processos',
      createdAtIso: intake.processadoEm || intake.aprovadoEm || nowIso,
    });
  }

  for (const closing of closings) {
    if (closing.status !== 'fechado') continue;
    if (previousSnapshot.closedPeriodIds[closing.id]) continue;

    const companyName = clientNameById.get(closing.cli) || 'Empresa';
    const responsible = closing.fechadoPor ? ` por ${closing.fechadoPor}` : '';

    candidates.push({
      dedupeKey: `accounting-closing:${closing.id}:${closing.fechadoEm || closing.atualizadoEm || closing.competencia}`,
      category: 'accounting_completed',
      title: `Fechamento contábil encerrado · ${closing.competencia}`,
      body: `${companyName} teve a competência ${closing.competencia} fechada${responsible}.`,
      tag: `apex-accounting-closing-${closing.id}`,
      requireInteraction: false,
      targetView: 'contabil_processos',
      createdAtIso: closing.fechadoEm || closing.atualizadoEm || nowIso,
    });
  }

  return {
    candidates,
    nextSnapshot: buildAccountingProcessSnapshot(intakes, closings),
  };
}

/**
 * Builds an initial snapshot of existing CRM flows and flow logs so we only alert
 * on newly finalized flows after the session starts (preventing stale alerts on mount).
 */
export function buildFlowCompletionSnapshot(
  flows: CrmLeadFlow[],
  flowLogs: CrmFlowExecutionLog[],
): FlowCompletionSnapshot {
  const seenLogIds: Record<string, true> = {};
  for (const log of flowLogs) {
    seenLogIds[log.id] = true;
  }

  const qualifiedByFlowId: Record<string, number> = {};
  for (const flow of flows) {
    qualifiedByFlowId[flow.id] = Math.max(0, Math.round(flow.qualifiedCount || 0));
  }

  return { seenLogIds, qualifiedByFlowId };
}

function isFlowLogCompletionEvent(log: CrmFlowExecutionLog): boolean {
  const actions = (log.crmActions || []).join(' ').toLowerCase();
  const stepTitle = (log.stepTitle || '').toLowerCase();
  return (
    actions.includes('qualificad') ||
    actions.includes('conclu') ||
    actions.includes('finaliz') ||
    actions.includes('transfer') ||
    actions.includes('movid') ||
    actions.includes('negócio') ||
    actions.includes('oportunidade') ||
    stepTitle.includes('final') ||
    stepTitle.includes('encerr') ||
    stepTitle.includes('transfer') ||
    stepTitle.includes('qualifica')
  );
}

/**
 * Pure detector for newly finalized CRM flows comparing current flows & logs
 * against the previous snapshot.
 */
export function extractCompletedFlowPushCandidates(
  flows: CrmLeadFlow[],
  flowLogs: CrmFlowExecutionLog[],
  previousSnapshot: FlowCompletionSnapshot,
  nowIso = new Date().toISOString(),
): {
  candidates: BrowserPushAlertCandidate[];
  nextSnapshot: FlowCompletionSnapshot;
} {
  const candidates: BrowserPushAlertCandidate[] = [];
  const notifiedFlowIds = new Set<string>();

  for (const log of flowLogs) {
    if (previousSnapshot.seenLogIds[log.id]) continue;
    if (!isFlowLogCompletionEvent(log)) continue;

    notifiedFlowIds.add(log.flowId);
    const actionHint =
      log.crmActions && log.crmActions.length > 0 ? ` · ${log.crmActions[0]}` : '';
    candidates.push({
      dedupeKey: `flow-log:${log.id}`,
      category: 'flow_completed',
      title: `Fluxo finalizado: ${log.flowName}`,
      body: `Lead ${log.contactName} concluiu "${log.stepTitle}"${actionHint}.`,
      tag: `apex-flow-${log.flowId}`,
      requireInteraction: false,
      targetView: 'crm_fluxos',
      createdAtIso: log.createdAtIso || nowIso,
    });
  }

  for (const flow of flows) {
    const currentQualified = Math.max(0, Math.round(flow.qualifiedCount || 0));
    const prevQualified = previousSnapshot.qualifiedByFlowId[flow.id] ?? 0;

    if (currentQualified > prevQualified && !notifiedFlowIds.has(flow.id)) {
      const delta = currentQualified - prevQualified;
      candidates.push({
        dedupeKey: `flow-qualified:${flow.id}:${currentQualified}`,
        category: 'flow_completed',
        title: `Novo fluxo finalizado: ${flow.name}`,
        body:
          delta === 1
            ? `1 novo lead concluiu o fluxo (total de ${currentQualified} qualificado(s)).`
            : `${delta} novos leads concluíram o fluxo (total de ${currentQualified} qualificado(s)).`,
        tag: `apex-flow-${flow.id}`,
        requireInteraction: false,
        targetView: 'crm_fluxos',
        createdAtIso: flow.lastTriggeredAtIso || flow.updatedAtIso || nowIso,
      });
    }
  }

  return {
    candidates,
    nextSnapshot: buildFlowCompletionSnapshot(flows, flowLogs),
  };
}

export function filterUndispatchedPushCandidates(
  candidates: BrowserPushAlertCandidate[],
  dispatchedKeys: ReadonlySet<string>,
): BrowserPushAlertCandidate[] {
  const seenInBatch = new Set<string>();
  return candidates.filter((candidate) => {
    if (dispatchedKeys.has(candidate.dedupeKey)) return false;
    if (seenInBatch.has(candidate.dedupeKey)) return false;
    seenInBatch.add(candidate.dedupeKey);
    return true;
  });
}

export function shouldDeliverPushNow(
  prefs: BrowserPushPreferences,
  visibilityState: 'visible' | 'hidden' | string,
): boolean {
  if (!prefs.enabled) return false;
  if (prefs.backgroundOnly && visibilityState === 'visible') {
    return false;
  }
  return true;
}

export function getBrowserPushPermission(): BrowserPushPermissionState {
  if (typeof window === 'undefined' || typeof Notification === 'undefined') {
    return 'unsupported';
  }
  const perm = Notification.permission;
  if (perm === 'granted' || perm === 'denied' || perm === 'default') {
    return perm;
  }
  return 'unsupported';
}

export async function registerNotificationServiceWorker(): Promise<ServiceWorkerRegistration | null> {
  if (
    typeof window === 'undefined' ||
    typeof navigator === 'undefined' ||
    !('serviceWorker' in navigator)
  ) {
    return null;
  }
  try {
    const registration = await navigator.serviceWorker.register('/sw-notifications.js', {
      scope: '/',
    });
    return registration;
  } catch {
    return null;
  }
}

export async function requestBrowserPushPermission(): Promise<BrowserPushPermissionState> {
  if (typeof window === 'undefined' || typeof Notification === 'undefined') {
    return 'unsupported';
  }
  if (Notification.permission === 'granted') {
    return 'granted';
  }
  try {
    const result = await Notification.requestPermission();
    if (result === 'granted' || result === 'denied' || result === 'default') {
      return result;
    }
    return 'unsupported';
  } catch {
    return getBrowserPushPermission();
  }
}

export interface DispatchPushResult {
  delivered: boolean;
  deliveryMethod: 'service_worker' | 'window_notification' | 'in_app_fallback';
  reason?: string;
}

export async function dispatchBrowserPushNotification(
  candidate: BrowserPushAlertCandidate,
  swRegistration?: ServiceWorkerRegistration | null,
): Promise<DispatchPushResult> {
  const permission = getBrowserPushPermission();
  if (permission !== 'granted') {
    return {
      delivered: false,
      deliveryMethod: 'in_app_fallback',
      reason:
        permission === 'denied'
          ? 'Permissão de notificações bloqueada no navegador.'
          : permission === 'unsupported'
            ? 'Navegador sem suporte à API Notification.'
            : 'Permissão de notificações ainda não autorizada.',
    };
  }

  const options: NotificationOptions = {
    body: candidate.body,
    tag: candidate.tag,
    icon: '/favicon.ico',
    badge: '/favicon.ico',
    requireInteraction: Boolean(candidate.requireInteraction),
    data: {
      url: '/',
      category: candidate.category,
      targetView: candidate.targetView,
    },
  };

  if (swRegistration && typeof swRegistration.showNotification === 'function') {
    try {
      await swRegistration.showNotification(candidate.title, options);
      return {
        delivered: true,
        deliveryMethod: 'service_worker',
      };
    } catch {
      // Fallback to direct Notification constructor below
    }
  }

  if (typeof Notification !== 'undefined') {
    try {
      const notif = new Notification(candidate.title, options);
      notif.onclick = () => {
        try {
          window.focus();
        } catch {
          // Ignore focus errors inside sandboxed iframes
        }
        notif.close();
      };
      return {
        delivered: true,
        deliveryMethod: 'window_notification',
      };
    } catch {
      return {
        delivered: false,
        deliveryMethod: 'in_app_fallback',
        reason: 'Ambiente atual bloqueou o disparo nativo; alerta registrado na Central.',
      };
    }
  }

  return {
    delivered: false,
    deliveryMethod: 'in_app_fallback',
    reason: 'API Notification indisponível neste ambiente.',
  };
}
