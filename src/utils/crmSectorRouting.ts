import type {
  CrmAutoResponderMatchMode,
  CrmSectorRoutingRule,
  CrmSectorRoutingStrategy,
  CrmWhatsappLine,
} from '../types/crmApex.js';
import { inferWhatsappLineCategory } from './crmWhatsappMulti.js';

export const SECTOR_ROUTING_STRATEGY_META: Record<
  CrmSectorRoutingStrategy,
  { label: string; shortLabel: string; description: string }
> = {
  manter_mesmo_whatsapp: {
    label: 'Manter no mesmo WhatsApp',
    shortLabel: 'Mesmo WhatsApp',
    description:
      'Classifica e direciona o atendimento para a fila do setor mantendo a conversa no número em que o cliente chamou.',
  },
  distribuicao_equilibrada: {
    label: 'Distribuição equilibrada entre números',
    shortLabel: 'Balanceado',
    description:
      'Seleciona automaticamente o WhatsApp associado ao setor com menor carga de atendimentos ativos.',
  },
  numero_principal: {
    label: 'Número principal do setor',
    shortLabel: 'Principal',
    description:
      'Encaminha sempre para o primeiro WhatsApp ativo vinculado à regra deste setor.',
  },
};

export function normalizeSectorText(text: string): string {
  return String(text || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim();
}

export function parseSectorKeywords(raw: string): string[] {
  const parts = String(raw || '')
    .split(/[,;\n]+/)
    .map((k) => k.trim())
    .filter(Boolean);
  const seen = new Set<string>();
  const out: string[] = [];
  for (const part of parts) {
    const key = normalizeSectorText(part);
    if (!key || seen.has(key)) continue;
    seen.add(key);
    out.push(part);
  }
  return out;
}

export function createDefaultSectorRoutingRules(
  lines: CrmWhatsappLine[],
): CrmSectorRoutingRule[] {
  const nowIso = new Date().toISOString();
  const financeLines = lines
    .filter(
      (l) =>
        inferWhatsappLineCategory(l) === 'suporte_financeiro' ||
        normalizeSectorText(l.department || l.label).includes('financ'),
    )
    .map((l) => l.id);

  const atendimentoLines = lines
    .filter(
      (l) =>
        inferWhatsappLineCategory(l) === 'atendimento' ||
        l.role === 'triagem_automatica',
    )
    .map((l) => l.id);

  const fallbackAllIds = lines.slice(0, 2).map((l) => l.id);

  return [
    {
      id: 'sec-rule-financeiro',
      sectorName: 'Financeiro',
      description: 'Boletos, faturas, cobranças, PIX, honorários e negociação financeira.',
      keywords: ['boleto', 'fatura', 'pix', 'segunda via', 'pagamento', 'cobranca', 'honorario'],
      matchMode: 'any',
      whatsappLineIds: financeLines.length > 0 ? financeLines : fallbackAllIds,
      routingStrategy: 'distribuicao_equilibrada',
      routingDirective:
        'Encaminhar demandas de boletos, PIX, faturas e honorários para o setor Financeiro com confirmação de CNPJ e competência.',
      priority: 1,
      onlyBusinessHours: false,
      autoAssignNewAttendances: true,
      isFallback: false,
      active: true,
      createdAtIso: nowIso,
      updatedAtIso: nowIso,
    },
    {
      id: 'sec-rule-fiscal',
      sectorName: 'Fiscal',
      description: 'Guias de impostos (DAS/DARF), notas fiscais, SPED e obrigações tributárias.',
      keywords: ['darf', 'das', 'imposto', 'nota fiscal', 'nfse', 'nfe', 'tributo', 'guia', 'sped'],
      matchMode: 'any',
      whatsappLineIds:
        atendimentoLines.length > 0
          ? atendimentoLines.slice(0, 2)
          : fallbackAllIds,
      routingStrategy: 'numero_principal',
      routingDirective:
        'Direcionar dúvidas tributárias, emissão de notas fiscais e guias de impostos para a equipe Fiscal priorizando prazos do mês.',
      priority: 2,
      onlyBusinessHours: false,
      autoAssignNewAttendances: true,
      isFallback: false,
      active: true,
      createdAtIso: nowIso,
      updatedAtIso: nowIso,
    },
    {
      id: 'sec-rule-atendimento',
      sectorName: 'Atendimento',
      description: 'Acolhimento inicial, suporte geral, cadastros, certificados e dúvidas diversas.',
      keywords: ['atendente', 'suporte', 'duvida', 'cadastro', 'certificado', 'abertura', 'ajuda'],
      matchMode: 'any',
      whatsappLineIds: atendimentoLines.length > 0 ? atendimentoLines : fallbackAllIds,
      routingStrategy: 'manter_mesmo_whatsapp',
      routingDirective:
        'Receber novos atendimentos gerais no mesmo número de entrada, coletar contexto inicial e encaminhar apenas se houver necessidade.',
      priority: 3,
      onlyBusinessHours: false,
      autoAssignNewAttendances: true,
      isFallback: true,
      active: true,
      createdAtIso: nowIso,
      updatedAtIso: nowIso,
    },
  ];
}

export function normalizeSectorRoutingRules(
  raw: CrmSectorRoutingRule[] | undefined,
  lines: CrmWhatsappLine[],
): CrmSectorRoutingRule[] {
  if (!Array.isArray(raw)) {
    return createDefaultSectorRoutingRules(lines);
  }
  const nowIso = new Date().toISOString();
  const validLineIds = new Set(lines.map((l) => l.id));
  const seenIds = new Set<string>();

  const normalized: CrmSectorRoutingRule[] = [];
  raw.forEach((item, idx) => {
    if (!item || typeof item !== 'object') return;
    const sectorName = String(item.sectorName || '').trim();
    if (!sectorName) return;
    const id =
      item.id && !seenIds.has(item.id)
        ? String(item.id).trim()
        : `sec-rule-${idx + 1}`;
    seenIds.add(id);

    const matchMode: CrmAutoResponderMatchMode =
      item.matchMode === 'all' || item.matchMode === 'exact' ? item.matchMode : 'any';

    const routingStrategy: CrmSectorRoutingStrategy =
      item.routingStrategy === 'distribuicao_equilibrada' ||
      item.routingStrategy === 'numero_principal' ||
      item.routingStrategy === 'manter_mesmo_whatsapp'
        ? item.routingStrategy
        : 'manter_mesmo_whatsapp';

    const whatsappLineIds = Array.isArray(item.whatsappLineIds)
      ? Array.from(
          new Set(
            item.whatsappLineIds
              .map((lid) => String(lid || '').trim())
              .filter((lid) => lid && (validLineIds.size === 0 || validLineIds.has(lid))),
          ),
        )
      : [];

    const keywords = Array.isArray(item.keywords)
      ? parseSectorKeywords(item.keywords.join(','))
      : [];

    normalized.push({
      id,
      sectorName,
      description: item.description ? String(item.description).trim() : '',
      keywords,
      matchMode,
      whatsappLineIds,
      routingStrategy,
      routingDirective: String(item.routingDirective || '').trim(),
      priority: Math.max(1, Math.min(99, Math.round(Number(item.priority) || idx + 1))),
      onlyBusinessHours: Boolean(item.onlyBusinessHours),
      autoAssignNewAttendances: item.autoAssignNewAttendances !== false,
      isFallback: Boolean(item.isFallback),
      active: item.active !== false,
      createdAtIso: item.createdAtIso || nowIso,
      updatedAtIso: item.updatedAtIso || nowIso,
    });
  });

  return normalized.sort((a, b) => a.priority - b.priority);
}

export function matchSectorRuleKeywords(
  messageText: string,
  keywords: string[],
  matchMode: CrmAutoResponderMatchMode,
): string[] {
  const normalizedMsg = normalizeSectorText(messageText);
  if (!normalizedMsg || keywords.length === 0) return [];

  const matched: string[] = [];
  for (const kw of keywords) {
    const normKw = normalizeSectorText(kw);
    if (!normKw) continue;
    if (matchMode === 'exact') {
      if (normalizedMsg === normKw) matched.push(kw);
    } else if (normalizedMsg.includes(normKw)) {
      matched.push(kw);
    }
  }

  if (matchMode === 'all') {
    const validKeywords = keywords.filter((k) => normalizeSectorText(k).length > 0);
    return matched.length === validKeywords.length ? matched : [];
  }

  return matched;
}

export interface CrmSectorRoutingDecision {
  matched: boolean;
  matchedBy: 'keywords' | 'fallback' | 'none';
  rule: CrmSectorRoutingRule | null;
  sectorName: string;
  routingDirective: string;
  routingStrategy: CrmSectorRoutingStrategy;
  matchedKeywords: string[];
  targetLine: CrmWhatsappLine | null;
  linkedLines: CrmWhatsappLine[];
  sameWhatsapp: boolean;
}

function selectTargetLineForRule(params: {
  rule: CrmSectorRoutingRule;
  lines: CrmWhatsappLine[];
  incomingLine: CrmWhatsappLine | null;
  currentLoadsByLineId?: Record<string, number>;
}): { targetLine: CrmWhatsappLine | null; linkedLines: CrmWhatsappLine[]; sameWhatsapp: boolean } {
  const { rule, lines, incomingLine, currentLoadsByLineId = {} } = params;
  const lineMap = new Map(lines.map((l) => [l.id, l]));
  const linkedLines = rule.whatsappLineIds
    .map((id) => lineMap.get(id))
    .filter((l): l is CrmWhatsappLine => Boolean(l));

  if (rule.routingStrategy === 'manter_mesmo_whatsapp') {
    return {
      targetLine: incomingLine || linkedLines.find((l) => l.active) || linkedLines[0] || null,
      linkedLines,
      sameWhatsapp: true,
    };
  }

  const activeLinked = linkedLines.filter((l) => l.active);
  const candidates = activeLinked.length > 0 ? activeLinked : linkedLines;

  if (candidates.length === 0) {
    return {
      targetLine: incomingLine,
      linkedLines,
      sameWhatsapp: true,
    };
  }

  if (rule.routingStrategy === 'numero_principal') {
    const primary = candidates[0];
    return {
      targetLine: primary,
      linkedLines,
      sameWhatsapp: Boolean(incomingLine && primary.id === incomingLine.id),
    };
  }

  // distribuicao_equilibrada: prefer connected & available, then lowest load
  const sorted = [...candidates].sort((a, b) => {
    const aConn = a.connectionStatus === 'connected' ? 0 : 1;
    const bConn = b.connectionStatus === 'connected' ? 0 : 1;
    if (aConn !== bConn) return aConn - bConn;

    const aAvail = a.attendantStatus === 'disponivel' ? 0 : a.attendantStatus === 'ocupado' ? 1 : 2;
    const bAvail = b.attendantStatus === 'disponivel' ? 0 : b.attendantStatus === 'ocupado' ? 1 : 2;
    if (aAvail !== bAvail) return aAvail - bAvail;

    const aLoad = Number(currentLoadsByLineId[a.id]) || 0;
    const bLoad = Number(currentLoadsByLineId[b.id]) || 0;
    return aLoad - bLoad;
  });

  const chosen = sorted[0];
  return {
    targetLine: chosen,
    linkedLines,
    sameWhatsapp: Boolean(incomingLine && chosen.id === incomingLine.id),
  };
}

export function evaluateSectorRoutingRule(params: {
  messageText: string;
  rules: CrmSectorRoutingRule[];
  lines: CrmWhatsappLine[];
  incomingLineId?: string;
  isBusinessHours?: boolean;
  currentLoadsByLineId?: Record<string, number>;
}): CrmSectorRoutingDecision {
  const {
    messageText,
    rules,
    lines,
    incomingLineId,
    isBusinessHours = true,
    currentLoadsByLineId = {},
  } = params;

  const incomingLine = incomingLineId
    ? lines.find((l) => l.id === incomingLineId) || null
    : null;

  const eligibleRules = [...rules]
    .filter((r) => r.active && r.autoAssignNewAttendances)
    .filter((r) => !r.onlyBusinessHours || isBusinessHours)
    .sort((a, b) => a.priority - b.priority);

  for (const rule of eligibleRules) {
    const matchedKeywords = matchSectorRuleKeywords(
      messageText,
      rule.keywords,
      rule.matchMode,
    );
    if (matchedKeywords.length > 0) {
      const resolved = selectTargetLineForRule({
        rule,
        lines,
        incomingLine,
        currentLoadsByLineId,
      });
      return {
        matched: true,
        matchedBy: 'keywords',
        rule,
        sectorName: rule.sectorName,
        routingDirective: rule.routingDirective,
        routingStrategy: rule.routingStrategy,
        matchedKeywords,
        targetLine: resolved.targetLine,
        linkedLines: resolved.linkedLines,
        sameWhatsapp: resolved.sameWhatsapp,
      };
    }
  }

  const fallbackRule = eligibleRules.find((r) => r.isFallback) || null;
  if (fallbackRule) {
    const resolved = selectTargetLineForRule({
      rule: fallbackRule,
      lines,
      incomingLine,
      currentLoadsByLineId,
    });
    return {
      matched: true,
      matchedBy: 'fallback',
      rule: fallbackRule,
      sectorName: fallbackRule.sectorName,
      routingDirective: fallbackRule.routingDirective,
      routingStrategy: fallbackRule.routingStrategy,
      matchedKeywords: [],
      targetLine: resolved.targetLine,
      linkedLines: resolved.linkedLines,
      sameWhatsapp: resolved.sameWhatsapp,
    };
  }

  return {
    matched: false,
    matchedBy: 'none',
    rule: null,
    sectorName: '',
    routingDirective: '',
    routingStrategy: 'manter_mesmo_whatsapp',
    matchedKeywords: [],
    targetLine: incomingLine,
    linkedLines: [],
    sameWhatsapp: true,
  };
}
