import type {
  CrmWhatsappLine,
  CrmWhatsappLineConnectionStatus,
  CrmWhatsappMonitorVisualStatus,
} from '../types/crmApex';

export interface WhatsappMonitorPillMeta {
  id: CrmWhatsappMonitorVisualStatus;
  label: string;
  shortLabel: string;
  description: string;
  pillClasses: string;
  dotClasses: string;
  pingClasses?: string;
  accentRingClasses: string;
}

export const WHATSAPP_MONITOR_PILL_ORDER: CrmWhatsappMonitorVisualStatus[] = [
  'online',
  'aguardando_transbordo',
  'offline',
];

export const WHATSAPP_MONITOR_PILL_META: Record<
  CrmWhatsappMonitorVisualStatus,
  WhatsappMonitorPillMeta
> = {
  online: {
    id: 'online',
    label: 'Online',
    shortLabel: 'Online',
    description: 'Canal conectado e operando normalmente para receber e responder conversas.',
    pillClasses:
      'bg-emerald-50 dark:bg-emerald-500/15 border-emerald-300 dark:border-emerald-400/45 text-emerald-800 dark:text-emerald-200 hover:bg-emerald-100 dark:hover:bg-emerald-500/25',
    dotClasses: 'bg-emerald-500 dark:bg-emerald-400',
    pingClasses: 'bg-emerald-400/75',
    accentRingClasses: 'ring-emerald-400/40',
  },
  aguardando_transbordo: {
    id: 'aguardando_transbordo',
    label: 'Aguardando Transbordo',
    shortLabel: 'Aguardando Transbordo',
    description:
      'Há fila pendente ou sobrecarga — pronto para transbordar conversas para outro atendente/WhatsApp.',
    pillClasses:
      'bg-amber-50 dark:bg-amber-500/15 border-amber-300 dark:border-amber-400/50 text-amber-800 dark:text-amber-200 hover:bg-amber-100 dark:hover:bg-amber-500/25',
    dotClasses: 'bg-amber-500 dark:bg-amber-400',
    pingClasses: 'bg-amber-400/75',
    accentRingClasses: 'ring-amber-400/40',
  },
  offline: {
    id: 'offline',
    label: 'Offline',
    shortLabel: 'Offline',
    description: 'Canal pausado ou desconectado — novas conversas serão redirecionadas automaticamente.',
    pillClasses:
      'bg-rose-50 dark:bg-rose-500/15 border-rose-300 dark:border-rose-400/45 text-rose-800 dark:text-rose-200 hover:bg-rose-100 dark:hover:bg-rose-500/25',
    dotClasses: 'bg-rose-500 dark:bg-rose-400',
    accentRingClasses: 'ring-rose-400/40',
  },
};

export interface ResolveWhatsappPillInput {
  line: Pick<
    CrmWhatsappLine,
    'active' | 'attendantStatus' | 'connectionStatus' | 'monitorStatusOverride'
  >;
  effectiveConnectionStatus: CrmWhatsappLineConnectionStatus;
  waitingChatsCount: number;
  isOverloaded: boolean;
}

/**
 * Resolves the visual status pill ('online' | 'offline' | 'aguardando_transbordo')
 * for a monitored WhatsApp channel from real connection telemetry, overflow queue,
 * and optional explicit operator state.
 */
export function resolveWhatsappMonitorPillState(
  input: ResolveWhatsappPillInput,
): CrmWhatsappMonitorVisualStatus {
  const { line, effectiveConnectionStatus, waitingChatsCount, isOverloaded } = input;

  if (line.monitorStatusOverride) {
    return line.monitorStatusOverride;
  }

  if (!line.active || effectiveConnectionStatus === 'disconnected') {
    return 'offline';
  }

  if (waitingChatsCount > 0 || isOverloaded || line.attendantStatus === 'ocupado') {
    return 'aguardando_transbordo';
  }

  return 'online';
}

export function getNextWhatsappMonitorPillState(
  current: CrmWhatsappMonitorVisualStatus,
): CrmWhatsappMonitorVisualStatus {
  const idx = WHATSAPP_MONITOR_PILL_ORDER.indexOf(current);
  if (idx === -1) return 'online';
  return WHATSAPP_MONITOR_PILL_ORDER[(idx + 1) % WHATSAPP_MONITOR_PILL_ORDER.length];
}

/**
 * Produces the immutable CrmWhatsappLine patch when an operator switches a channel's
 * status pill between 'online', 'aguardando_transbordo', and 'offline'.
 */
export function buildLinePatchForMonitorPillState(
  line: CrmWhatsappLine,
  nextState: CrmWhatsappMonitorVisualStatus,
  nowIso = new Date().toISOString(),
): CrmWhatsappLine {
  if (nextState === 'offline') {
    return {
      ...line,
      active: false,
      connectionStatus: 'disconnected',
      attendantStatus: 'ausente',
      monitorStatusOverride: 'offline',
      lastHeartbeatIso: nowIso,
    };
  }

  if (nextState === 'aguardando_transbordo') {
    return {
      ...line,
      active: true,
      connectionStatus: 'connected',
      attendantStatus: 'ocupado',
      monitorStatusOverride: 'aguardando_transbordo',
      lastHeartbeatIso: nowIso,
    };
  }

  return {
    ...line,
    active: true,
    connectionStatus: 'connected',
    attendantStatus: 'disponivel',
    monitorStatusOverride: 'online',
    lastHeartbeatIso: nowIso,
  };
}

export function countLinesByMonitorPillState(
  states: CrmWhatsappMonitorVisualStatus[],
): Record<CrmWhatsappMonitorVisualStatus, number> {
  const counts: Record<CrmWhatsappMonitorVisualStatus, number> = {
    online: 0,
    aguardando_transbordo: 0,
    offline: 0,
  };
  for (const s of states) {
    counts[s] += 1;
  }
  return counts;
}
