import type {
  CrmOverflowAssignment,
  CrmWhatsappLine,
  CrmWhatsappLineCategory,
  CrmWhatsappOverflowRule,
} from '../types/crmApex';
import {
  inferWhatsappLineCategory,
  WHATSAPP_LINE_CATEGORY_LABELS,
} from './crmWhatsappMulti';
import { evaluateOverflowRule } from './crmWhatsappOverflow';
import { uid } from './format';

export interface KeywordRoutingPreset {
  id: string;
  label: string;
  category: CrmWhatsappLineCategory;
  keywords: string[];
  ruleName: string;
}

export const KEYWORD_ROUTING_PRESETS: KeywordRoutingPreset[] = [
  {
    id: 'preset-fin-boletos',
    label: 'Boletos, 2ª via & PIX',
    category: 'suporte_financeiro',
    ruleName: 'Transbordo Financeiro · Boletos & Pagamentos',
    keywords: ['boleto', 'segunda via', 'fatura', 'pix', 'pagamento', 'nota fiscal'],
  },
  {
    id: 'preset-sup-tecnico',
    label: 'Suporte Técnico & Acesso',
    category: 'suporte_financeiro',
    ruleName: 'Transbordo Suporte · Acesso & Dúvidas Técnicas',
    keywords: ['suporte', 'erro', 'senha', 'acesso', 'ajuda tecnica', 'sistema'],
  },
  {
    id: 'preset-atend-comercial',
    label: 'Orçamento & Novos Clientes',
    category: 'atendimento',
    ruleName: 'Transbordo Atendimento · Orçamentos & Planos',
    keywords: ['orcamento', 'plano', 'preco', 'proposta', 'contratar', 'abrir empresa'],
  },
  {
    id: 'preset-atend-humano',
    label: 'Falar com Atendente / Consultor',
    category: 'atendimento',
    ruleName: 'Transbordo Atendimento · Falar com Especialista',
    keywords: ['atendente', 'humano', 'consultor', 'reuniao', 'falar com alguem'],
  },
];

/**
 * Splits a comma, semicolon, or newline-delimited keyword string into
 * clean, deduplicated keywords while preserving readable casing.
 */
export function parseKeywordList(raw: string): string[] {
  const parts = String(raw || '')
    .split(/[,;\n]+/)
    .map((item) => item.trim())
    .filter((item) => item.length >= 2);

  const seen = new Set<string>();
  const output: string[] = [];
  for (const kw of parts) {
    const norm = kw
      .toLowerCase()
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '');
    if (seen.has(norm)) continue;
    seen.add(norm);
    output.push(kw);
  }
  return output;
}

export interface UpsertKeywordRoutingInput {
  existingRuleId?: string;
  name?: string;
  keywords: string[];
  targetCategory: CrmWhatsappLineCategory;
  targetLineId: string;
  fallbackLineId?: string;
  enabled?: boolean;
}

/**
 * Creates or updates a keyword-to-WhatsApp overflow rule cleanly, ensuring
 * distinct numbers and Atendimento vs. Suporte/Financeiro categorization stay synced.
 */
export function upsertKeywordRoutingRule(
  rules: CrmWhatsappOverflowRule[],
  lines: CrmWhatsappLine[],
  input: UpsertKeywordRoutingInput,
): { rules: CrmWhatsappOverflowRule[]; rule: CrmWhatsappOverflowRule } {
  const cleanKeywords = parseKeywordList(input.keywords.join(', '));
  const targetLine = lines.find((l) => l.id === input.targetLineId);
  const resolvedCategory: CrmWhatsappLineCategory = targetLine
    ? inferWhatsappLineCategory(targetLine)
    : input.targetCategory;

  const fallbackCandidate =
    input.fallbackLineId && input.fallbackLineId !== input.targetLineId
      ? input.fallbackLineId
      : lines.find(
          (l) =>
            l.id !== input.targetLineId &&
            l.role !== 'triagem_automatica' &&
            l.active,
        )?.id;

  const defaultName =
    input.name?.trim() ||
    `${WHATSAPP_LINE_CATEGORY_LABELS[resolvedCategory].label} · ${cleanKeywords.slice(0, 3).join(', ')}`;

  const nowIso = new Date().toISOString();

  if (input.existingRuleId) {
    let updatedRule: CrmWhatsappOverflowRule | null = null;
    const next = rules.map((r) => {
      if (r.id !== input.existingRuleId) return r;
      updatedRule = {
        ...r,
        name: defaultName,
        enabled: input.enabled ?? r.enabled,
        triggerMode: 'palavras_chave',
        flowStatus:
          resolvedCategory === 'suporte_financeiro'
            ? 'duvida_financeira'
            : 'aguardando_humano',
        triggerKeywords: cleanKeywords,
        targetCategory: resolvedCategory,
        targetLineId: input.targetLineId,
        fallbackLineId: fallbackCandidate,
        updatedAtIso: nowIso,
      };
      return updatedRule;
    });
    if (updatedRule) {
      return { rules: next, rule: updatedRule };
    }
  }

  const created: CrmWhatsappOverflowRule = {
    id: `ov-kw-${uid()}`,
    name: defaultName,
    enabled: input.enabled ?? true,
    triggerMode: 'palavras_chave',
    flowStatus:
      resolvedCategory === 'suporte_financeiro'
        ? 'duvida_financeira'
        : 'aguardando_humano',
    triggerKeywords: cleanKeywords,
    targetCategory: resolvedCategory,
    targetLineId: input.targetLineId,
    fallbackLineId: fallbackCandidate,
    autoOverflowWhenBusy: true,
    maxWaitMinutes: 5,
    priority: 1,
    updatedAtIso: nowIso,
  };

  const reindexed = [created, ...rules].map((r, idx) => ({
    ...r,
    priority: idx + 1,
  }));

  return { rules: reindexed, rule: created };
}

export interface KeywordRoutingTestOutcome {
  matched: boolean;
  matchedKeywords: string[];
  ruleName: string;
  targetCategory: CrmWhatsappLineCategory;
  targetCategoryLabel: string;
  targetLineId: string | null;
  targetLineLabel: string;
  targetPhone: string;
  attendantName: string;
  usedFallback: boolean;
  reason: string;
}

/**
 * Evaluates a sample client phrase against all active keyword-to-WhatsApp rules
 * and returns the exact distinct WhatsApp number + sector receiving the handoff.
 */
export function testKeywordRoutingMatch(params: {
  messageText: string;
  lines: CrmWhatsappLine[];
  rules: CrmWhatsappOverflowRule[];
  assignments?: CrmOverflowAssignment[];
}): KeywordRoutingTestOutcome {
  const triagem = params.lines.find((l) => l.role === 'triagem_automatica');
  const decision = evaluateOverflowRule({
    flowStatus: 'em_triagem',
    messageText: params.messageText,
    lines: params.lines,
    rules: params.rules,
    assignments: params.assignments || [],
    excludeLineId: triagem?.id,
  });

  return {
    matched: Boolean(decision.matched && decision.targetLine),
    matchedKeywords: decision.matchedKeywords,
    ruleName: decision.matchedRule?.name || 'Roteamento padrão por setor',
    targetCategory: decision.targetCategory,
    targetCategoryLabel: WHATSAPP_LINE_CATEGORY_LABELS[decision.targetCategory].label,
    targetLineId: decision.targetLine?.id || null,
    targetLineLabel: decision.targetLine?.label || 'Nenhum WhatsApp ativo',
    targetPhone: decision.targetLine?.phoneNumber || '—',
    attendantName: decision.attendantName,
    usedFallback: decision.usedFallback,
    reason: decision.reason,
  };
}
