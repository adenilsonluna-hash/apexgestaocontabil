import type {
  CrmAttendantPresence,
  CrmFlowMenuOption,
  CrmFlowRoutingMode,
  CrmFlowSectorRoute,
  CrmFlowStep,
  CrmLeadFlow,
  CrmWhatsappLine,
  CrmWhatsappLineCategory,
  CrmWhatsappLineConnectionStatus,
  CrmWhatsappLineRole,
} from '../types/crmApex.js';
import { uid } from './format.js';

export const FLOW_ROUTING_MODE_META: Record<
  CrmFlowRoutingMode,
  { label: string; shortLabel: string; description: string }
> = {
  sem_direcionamento: {
    label: 'Livre / Mesmo WhatsApp',
    shortLabel: 'Livre (mesmo WhatsApp)',
    description:
      'Atende tudo no mesmo WhatsApp sem exigir transferência ou sequência entre números.',
  },
  por_setor: {
    label: 'Direcionar por Setor (Opcional)',
    shortLabel: 'Por setor',
    description:
      'Permite encaminhar o atendimento por setor (ex: Comercial, Financeiro, Fiscal) mantendo no mesmo WhatsApp ou enviando para um WhatsApp específico do setor.',
  },
  multi_whatsapp: {
    label: 'Compartilhar entre 2 WhatsApps (Opcional)',
    shortLabel: '2 WhatsApps',
    description:
      'Um WhatsApp faz o 1º atendimento automático e encaminha para outro WhatsApp escolhido quando solicitado.',
  },
};

export const WHATSAPP_LINE_ROLE_LABELS: Record<
  CrmWhatsappLineRole,
  { label: string; shortLabel: string; description: string }
> = {
  triagem_automatica: {
    label: '1º Atendimento Automático',
    shortLabel: '1º Atendimento',
    description: 'Recebe clientes novos, responde dúvidas e faz a triagem inicial.',
  },
  atendimento_humano: {
    label: 'Atendente / Equipe Humana',
    shortLabel: 'Atendente',
    description: 'Recebe os clientes encaminhados quando pedem para falar com um atendente.',
  },
  misto: {
    label: 'Misto (Automático + Humano)',
    shortLabel: 'Misto',
    description: 'Pode iniciar o atendimento automático e também receber transferências.',
  },
};

export const WHATSAPP_LINE_CATEGORY_LABELS: Record<
  CrmWhatsappLineCategory,
  { label: string; description: string }
> = {
  atendimento: {
    label: 'Atendimento',
    description: 'Recepção inicial, pré-vendas, agendamentos e atendimento comercial.',
  },
  suporte_financeiro: {
    label: 'Suporte/Financeiro',
    description: 'Boletos, 2ª via, guias fiscais, cobranças e suporte técnico ao cliente.',
  },
};

export const ATTENDANT_PRESENCE_LABELS: Record<
  CrmAttendantPresence,
  { label: string; toneClass: string }
> = {
  disponivel: { label: 'Disponível', toneClass: 'text-[#34D399]' },
  ocupado: { label: 'Ocupado', toneClass: 'text-amber-300' },
  ausente: { label: 'Ausente', toneClass: 'text-[#94A3B8]' },
};

export const WHATSAPP_LINE_CONNECTION_LABELS: Record<
  CrmWhatsappLineConnectionStatus,
  { label: string; dotClass: string; textClass: string }
> = {
  connected: {
    label: 'Conectado',
    dotClass: 'bg-[#10B981]',
    textClass: 'text-[#34D399]',
  },
  connecting: {
    label: 'Reconectando',
    dotClass: 'bg-amber-400',
    textClass: 'text-amber-300',
  },
  disconnected: {
    label: 'Desconectado',
    dotClass: 'bg-rose-400',
    textClass: 'text-rose-300',
  },
};

export const DEFAULT_HUMAN_HANDOFF_KEYWORDS: string[] = [
  'atendente',
  'humano',
  'falar com atendente',
  'falar com humano',
  'falar com alguem',
  'falar com alguém',
  'falar com uma pessoa',
  'falar com consultor',
  'falar com vendedor',
  'quero falar com',
  'preciso de atendente',
  'transferir',
  'suporte humano',
];

export function inferWhatsappLineCategory(
  raw?: Partial<CrmWhatsappLine> | null,
): CrmWhatsappLineCategory {
  if (raw?.category === 'atendimento' || raw?.category === 'suporte_financeiro') {
    return raw.category;
  }
  const probe = `${raw?.label || ''} ${raw?.department || ''} ${raw?.notes || ''}`
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');
  if (
    probe.includes('financ') ||
    probe.includes('suporte') ||
    probe.includes('boleto') ||
    probe.includes('cobranc') ||
    probe.includes('fiscal')
  ) {
    return 'suporte_financeiro';
  }
  return 'atendimento';
}

export function createDefaultWhatsappLines(primaryPhone?: string): CrmWhatsappLine[] {
  const nowIso = new Date().toISOString();
  return [
    {
      id: 'wa-line-triagem',
      label: 'WhatsApp 1 · Recepção Automática',
      phoneNumber: primaryPhone?.trim() || '(11) 99000-1001',
      role: 'triagem_automatica',
      category: 'atendimento',
      department: 'Triagem & 1º Atendimento',
      attendantName: 'Sofia IA (Triagem)',
      attendantStatus: 'disponivel',
      connectionStatus: 'connected',
      maxConcurrentChats: 25,
      lastHeartbeatIso: nowIso,
      active: true,
      isPrimary: true,
      notes: 'Faz o primeiro atendimento automático 24h e qualifica o cliente.',
    },
    {
      id: 'wa-line-atendente',
      label: 'WhatsApp 2 · Equipe de Atendimento',
      phoneNumber: '(11) 99000-2002',
      role: 'atendimento_humano',
      category: 'atendimento',
      department: 'Atendimento Comercial',
      attendantName: 'Marina Alves',
      attendantStatus: 'disponivel',
      connectionStatus: 'connected',
      maxConcurrentChats: 6,
      lastHeartbeatIso: nowIso,
      active: true,
      isPrimary: false,
      notes: 'Recebe o cliente com resumo assim que ele pede para falar com um atendente.',
    },
    {
      id: 'wa-line-suporte-fin',
      label: 'WhatsApp 3 · Suporte & Financeiro',
      phoneNumber: '(11) 99000-3003',
      role: 'atendimento_humano',
      category: 'suporte_financeiro',
      department: 'Suporte / Financeiro',
      attendantName: 'Carlos Eduardo',
      attendantStatus: 'disponivel',
      connectionStatus: 'connected',
      maxConcurrentChats: 6,
      lastHeartbeatIso: nowIso,
      active: true,
      isPrimary: false,
      notes: 'Recebe transbordos de 2ª via, boletos, guias fiscais e suporte técnico.',
    },
  ];
}

export function normalizeWhatsappLines(
  raw?: CrmWhatsappLine[] | null,
  fallbackPrimaryPhone?: string,
): CrmWhatsappLine[] {
  if (!Array.isArray(raw) || raw.length === 0) {
    return createDefaultWhatsappLines(fallbackPrimaryPhone);
  }
  const seen = new Set<string>();
  const normalized: CrmWhatsappLine[] = [];
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue;
    const rawId = typeof item.id === 'string' && item.id.trim() ? item.id.trim() : `wa-${uid()}`;
    const id = seen.has(rawId) ? `wa-${uid()}` : rawId;
    seen.add(id);
    const role: CrmWhatsappLineRole =
      item.role === 'triagem_automatica' ||
      item.role === 'atendimento_humano' ||
      item.role === 'misto'
        ? item.role
        : 'misto';
    const category = inferWhatsappLineCategory(item);
    const attendantStatus: CrmAttendantPresence =
      item.attendantStatus === 'disponivel' ||
      item.attendantStatus === 'ocupado' ||
      item.attendantStatus === 'ausente'
        ? item.attendantStatus
        : 'disponivel';
    const active = typeof item.active === 'boolean' ? item.active : true;
    const connectionStatus: CrmWhatsappLineConnectionStatus =
      item.connectionStatus === 'connected' ||
      item.connectionStatus === 'connecting' ||
      item.connectionStatus === 'disconnected'
        ? item.connectionStatus
        : active
          ? 'connected'
          : 'disconnected';
    normalized.push({
      id,
      label: (item.label || '').trim() || `WhatsApp ${normalized.length + 1}`,
      phoneNumber: (item.phoneNumber || '').trim(),
      role,
      category,
      department: (item.department || '').trim() || undefined,
      attendantName:
        (item.attendantName || '').trim() ||
        (role === 'triagem_automatica' ? 'Sofia IA (Triagem)' : 'Equipe Disponível'),
      attendantStatus,
      connectionStatus,
      maxConcurrentChats: Math.max(
        1,
        Math.min(50, Number(item.maxConcurrentChats) || (role === 'triagem_automatica' ? 25 : 6)),
      ),
      lastHeartbeatIso: item.lastHeartbeatIso || new Date().toISOString(),
      active,
      isPrimary: Boolean(item.isPrimary),
      mode: item.mode === 'evolution' ? 'evolution' : item.mode === 'baileys' ? 'baileys' : undefined,
      profileName: (item.profileName || '').trim() || undefined,
      connectedAtIso: item.connectedAtIso || undefined,
      evolutionBaseUrl: (item.evolutionBaseUrl || '').trim() || undefined,
      evolutionInstance: (item.evolutionInstance || '').trim() || undefined,
      notes: (item.notes || '').trim() || undefined,
    });
  }
  if (normalized.length === 0) {
    return createDefaultWhatsappLines(fallbackPrimaryPhone);
  }
  if (!normalized.some((l) => l.isPrimary)) {
    normalized[0] = { ...normalized[0], isPrimary: true };
  }
  return normalized;
}

export function normalizeBrazilianWhatsappDigits(phone: string): string {
  const digits = String(phone || '').replace(/\D+/g, '');
  if (!digits) return '';
  if (digits.startsWith('55') && digits.length >= 12) return digits;
  if (digits.length === 10 || digits.length === 11) return `55${digits}`;
  return digits;
}

export function formatWhatsappPhoneDisplay(phone: string): string {
  const digits = String(phone || '').replace(/\D+/g, '');
  const local = digits.startsWith('55') && digits.length >= 12 ? digits.slice(2) : digits;
  if (local.length === 11) {
    return `(${local.slice(0, 2)}) ${local.slice(2, 7)}-${local.slice(7)}`;
  }
  if (local.length === 10) {
    return `(${local.slice(0, 2)}) ${local.slice(2, 6)}-${local.slice(6)}`;
  }
  return phone.trim();
}

export function buildWhatsappDirectLink(
  phoneNumber: string,
  prefillMessage?: string,
): string {
  const digits = normalizeBrazilianWhatsappDigits(phoneNumber);
  if (!digits) return '';
  const base = `https://wa.me/${digits}`;
  if (!prefillMessage?.trim()) return base;
  return `${base}?text=${encodeURIComponent(prefillMessage.trim())}`;
}

export function resolveEntryWhatsappLine(
  flow: CrmLeadFlow | null | undefined,
  lines: CrmWhatsappLine[],
): CrmWhatsappLine | null {
  if (!lines.length) return null;
  if (flow?.entryWhatsappLineId) {
    const found = lines.find((l) => l.id === flow.entryWhatsappLineId);
    if (found) return found;
  }
  return (
    lines.find((l) => l.active && l.role === 'triagem_automatica') ||
    lines.find((l) => l.active && l.isPrimary) ||
    lines.find((l) => l.active) ||
    lines[0]
  );
}

export function resolveEffectiveFlowRoutingMode(
  flow?: CrmLeadFlow | null,
): CrmFlowRoutingMode {
  if (
    flow?.routingMode === 'sem_direcionamento' ||
    flow?.routingMode === 'por_setor' ||
    flow?.routingMode === 'multi_whatsapp'
  ) {
    return flow.routingMode;
  }
  if (Array.isArray(flow?.sectorRoutes) && flow.sectorRoutes.some((r) => r.active)) {
    return 'por_setor';
  }
  if (flow?.defaultHandoffWhatsappLineId) {
    return 'multi_whatsapp';
  }
  return 'sem_direcionamento';
}

export function createDefaultSectorRoutes(lines: CrmWhatsappLine[] = []): CrmFlowSectorRoute[] {
  const comercialLine = lines.find(
    (l) => l.active && inferWhatsappLineCategory(l) === 'atendimento' && !l.isPrimary,
  );
  const financeiroLine = lines.find(
    (l) => l.active && inferWhatsappLineCategory(l) === 'suporte_financeiro',
  );
  return [
    {
      id: `sec-${uid()}`,
      sectorName: 'Comercial',
      keywords: ['orcamento', 'proposta', 'vendas', 'planos', 'contratar'],
      targetWhatsappLineId: comercialLine?.id || '',
      attendantName: comercialLine?.attendantName || 'Equipe Comercial',
      active: true,
    },
    {
      id: `sec-${uid()}`,
      sectorName: 'Financeiro',
      keywords: ['boleto', 'fatura', 'pagamento', 'pix', '2 via', 'segunda via'],
      targetWhatsappLineId: financeiroLine?.id || '',
      attendantName: financeiroLine?.attendantName || 'Equipe Financeira',
      active: true,
    },
    {
      id: `sec-${uid()}`,
      sectorName: 'Suporte / Operacional',
      keywords: ['suporte', 'ajuda', 'duvida', 'documento', 'guia', 'fiscal'],
      targetWhatsappLineId: '',
      attendantName: 'Equipe de Suporte',
      active: true,
    },
  ];
}

export function resolveFlowSectorRoute(params: {
  flow?: CrmLeadFlow | null;
  messageText?: string;
  step?: CrmFlowStep | null;
  chosenOption?: CrmFlowMenuOption | null;
}): CrmFlowSectorRoute | null {
  const routes = Array.isArray(params.flow?.sectorRoutes)
    ? params.flow!.sectorRoutes.filter((r) => r && r.active)
    : [];
  if (routes.length === 0) return null;

  if (params.chosenOption?.targetSectorId) {
    const byOpt = routes.find((r) => r.id === params.chosenOption!.targetSectorId);
    if (byOpt) return byOpt;
  }

  if (params.step?.handoffSectorId) {
    const byStep = routes.find((r) => r.id === params.step!.handoffSectorId);
    if (byStep) return byStep;
  }

  const normMsg = String(params.messageText || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .trim();

  if (normMsg) {
    for (const route of routes) {
      const sectorNorm = String(route.sectorName || '')
        .toLowerCase()
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .trim();
      if (sectorNorm.length >= 3 && normMsg.includes(sectorNorm)) {
        return route;
      }
      for (const kw of route.keywords || []) {
        const kwNorm = String(kw || '')
          .toLowerCase()
          .normalize('NFD')
          .replace(/[\u0300-\u036f]/g, '')
          .trim();
        if (kwNorm.length >= 2 && normMsg.includes(kwNorm)) {
          return route;
        }
      }
    }
  }

  return null;
}

export function resolveHandoffWhatsappLine(params: {
  step?: CrmFlowStep | null;
  flow?: CrmLeadFlow | null;
  lines: CrmWhatsappLine[];
  sectorRoute?: CrmFlowSectorRoute | null;
  chosenOption?: CrmFlowMenuOption | null;
}): CrmWhatsappLine | null {
  const { step, flow, lines, sectorRoute, chosenOption } = params;
  if (!lines.length) return null;

  if (chosenOption?.targetWhatsappLineId) {
    const byOption = lines.find((l) => l.id === chosenOption.targetWhatsappLineId);
    if (byOption) return byOption;
  }

  // If routed by a configured sector, respect its optional WhatsApp target:
  // when targetWhatsappLineId is empty, return null (keep in the same WhatsApp, no forced 2nd number).
  if (sectorRoute) {
    if (sectorRoute.targetWhatsappLineId) {
      const bySector = lines.find((l) => l.id === sectorRoute.targetWhatsappLineId);
      if (bySector) return bySector;
    }
    return null;
  }

  if (step?.handoffWhatsappLineId) {
    const exact = lines.find((l) => l.id === step.handoffWhatsappLineId);
    if (exact) return exact;
  }

  const effectiveMode = resolveEffectiveFlowRoutingMode(flow);

  // In "Livre / Mesmo WhatsApp" mode, do NOT force sharing/forwarding to another WhatsApp
  if (effectiveMode === 'sem_direcionamento' && !flow?.defaultHandoffWhatsappLineId) {
    return null;
  }

  if (flow?.defaultHandoffWhatsappLineId) {
    const flowDefault = lines.find((l) => l.id === flow.defaultHandoffWhatsappLineId);
    if (flowDefault) return flowDefault;
  }

  if (effectiveMode === 'por_setor') {
    return null;
  }

  const entryLine = resolveEntryWhatsappLine(flow, lines);
  const activeHuman = lines.find(
    (l) => l.active && l.role === 'atendimento_humano' && l.id !== entryLine?.id,
  );
  if (activeHuman) return activeHuman;

  const anyOtherActive = lines.find((l) => l.active && l.id !== entryLine?.id);
  if (anyOtherActive) return anyOtherActive;

  return lines.find((l) => l.active) || lines[0];
}

export function detectHumanHandoffRequest(
  messageText: string,
  customKeywords?: string[],
): boolean {
  const norm = String(messageText || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .trim();
  if (!norm) return false;

  const pool = [
    ...DEFAULT_HUMAN_HANDOFF_KEYWORDS,
    ...(Array.isArray(customKeywords) ? customKeywords : []),
  ];

  return pool.some((kw) => {
    const cleanKw = String(kw || '')
      .toLowerCase()
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .trim();
    return cleanKw.length >= 3 && norm.includes(cleanKw);
  });
}

export function buildCustomerHandoffLinkMessage(params: {
  contactName: string;
  targetLine: CrmWhatsappLine | null;
  fallbackPhone?: string;
  department?: string;
  collectedData?: Record<string, string>;
}): {
  directLink: string;
  customerAppendText: string;
  targetLabel: string;
  targetPhoneDisplay: string;
} {
  const phone = params.targetLine?.phoneNumber || params.fallbackPhone || '';
  const targetLabel =
    params.targetLine?.label || params.department || 'WhatsApp de Atendimento';
  const targetPhoneDisplay = formatWhatsappPhoneDisplay(phone);
  const firstName = (params.contactName || 'Cliente').trim().split(/\s+/)[0] || 'Cliente';

  const summaryParts = Object.entries(params.collectedData || {})
    .filter(([, val]) => Boolean(String(val || '').trim()))
    .slice(0, 3)
    .map(([k, v]) => `${k.replace(/_/g, ' ')}: ${v}`);

  const prefill = [
    `Olá! Sou ${firstName}, vim do atendimento automático e gostaria de falar com ${params.targetLine?.department || params.department || 'um atendente'}.`,
    summaryParts.length > 0 ? `Resumo: ${summaryParts.join(' | ')}` : '',
  ]
    .filter(Boolean)
    .join(' ');

  const directLink = buildWhatsappDirectLink(phone, prefill);
  if (!directLink) {
    return {
      directLink: '',
      customerAppendText: '',
      targetLabel,
      targetPhoneDisplay,
    };
  }

  const customerAppendText = [
    `📲 Clique para continuar direto no WhatsApp da equipe (${targetLabel}${targetPhoneDisplay ? ` · ${targetPhoneDisplay}` : ''}):`,
    directLink,
  ].join('\n');

  return {
    directLink,
    customerAppendText,
    targetLabel,
    targetPhoneDisplay,
  };
}

export function buildAttendantHandoffSummary(params: {
  contactName: string;
  contactPhone?: string;
  flowName: string;
  department?: string;
  sourceLine?: CrmWhatsappLine | null;
  targetLine?: CrmWhatsappLine | null;
  lastMessageText?: string;
  collectedData?: Record<string, string>;
}): string {
  const lines: string[] = [
    `🔔 Novo encaminhamento do 1º atendimento automático`,
    `• Cliente: ${params.contactName}${params.contactPhone ? ` (${formatWhatsappPhoneDisplay(params.contactPhone)})` : ''}`,
    `• Origem: ${params.sourceLine ? `${params.sourceLine.label} (${formatWhatsappPhoneDisplay(params.sourceLine.phoneNumber)})` : params.flowName}`,
    `• Setor / Destino: ${params.targetLine?.department || params.department || params.targetLine?.label || 'Atendimento Humano'}`,
  ];

  const entries = Object.entries(params.collectedData || {}).filter(([, v]) =>
    Boolean(String(v || '').trim()),
  );
  if (entries.length > 0) {
    lines.push('• Dados coletados na triagem:');
    for (const [k, v] of entries) {
      lines.push(`  - ${k.replace(/_/g, ' ')}: ${v}`);
    }
  }

  if (params.lastMessageText?.trim()) {
    lines.push(`• Última mensagem do cliente: "${params.lastMessageText.trim()}"`);
  }

  return lines.join('\n');
}
