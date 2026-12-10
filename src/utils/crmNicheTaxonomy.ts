import type {
  CrmAiKnowledgeDocument,
  CrmApexState,
  CrmBusinessNicheId,
} from '../types/crmApex';
import { getNichePreset, getSubnichesForNiche } from './crmNiches';
import { applyNicheConfigurationToCrmState } from './crmNicheConfigLoader';
import { getTonePresetMeta } from './crmApexEngine';

export type CrmBroadCategoryId = 'servicos' | 'comercio' | 'saude' | 'agro';

export interface CrmBroadCategoryDefinition {
  id: CrmBroadCategoryId;
  label: string;
  shortLabel: string;
  description: string;
  nicheIds: CrmBusinessNicheId[];
  audienceProfile: string;
  responseRefinementDirective: string;
}

export const BUSINESS_CONTEXT_DOC_ID = 'kb-business-context-meta';

export const CRM_BROAD_CATEGORIES: CrmBroadCategoryDefinition[] = [
  {
    id: 'servicos',
    label: 'Serviços & Consultoria',
    shortLabel: 'Serviços',
    description:
      'Escritórios, consultorias, imobiliárias, agências B2B, educação, turismo e serviços especializados.',
    nicheIds: [
      'contabilidade',
      'advocacia',
      'imobiliaria',
      'servicos_agencia',
      'educacao',
      'turismo_viagens',
      'personalizado',
    ],
    audienceProfile:
      'Decisores e clientes que buscam diagnóstico confiável, escopo claro e agendamento consultivo.',
    responseRefinementDirective:
      'Priorize perguntas de qualificação curtas, transmita autoridade técnica sem jargão excessivo e conduza o lead para diagnóstico, proposta ou agendamento.',
  },
  {
    id: 'comercio',
    label: 'Comércio, Loja & Personalizados',
    shortLabel: 'Comércio',
    description:
      'Varejo, e-commerce, papelaria personalizada, cartonagem, sublimação, brindes, arte, alimentação e automotivo.',
    nicheIds: [
      'ecommerce_varejo',
      'arte_design',
      'cartonagem_papelaria',
      'sublimacao_brindes',
      'alimentacao_gastronomia',
      'automotivo',
    ],
    audienceProfile:
      'Compradores práticos que querem agilidade para ver catálogo, confirmar prazo de entrega/produção e fechar pedido.',
    responseRefinementDirective:
      'Responda com agilidade comercial: colete item, quantidade e prazo desejado, sugira kits ou catálogo oficial e facilite o fechamento sem fricção.',
  },
  {
    id: 'saude',
    label: 'Saúde, Clínicas & Beleza',
    shortLabel: 'Saúde',
    description:
      'Clínicas médicas, odontologia, estética avançada, terapias, salões de beleza e barbearias.',
    nicheIds: ['saude_estetica', 'beleza_estetica'],
    audienceProfile:
      'Pacientes e clientes que valorizam acolhimento humano, segurança clínica e confirmação rápida de horário.',
    responseRefinementDirective:
      'Use tom empático e acolhedor, respeite normas éticas de saúde (sem diagnóstico por chat) e foque em oferecer dois horários próximos para confirmação.',
  },
  {
    id: 'agro',
    label: 'Agronegócio & Campo',
    shortLabel: 'Agronegócio',
    description:
      'Insumos agrícolas, pecuária, máquinas, peças, consultoria agronômica e soluções rurais.',
    nicheIds: ['agronegocio'],
    audienceProfile:
      'Produtores rurais e compradores técnicos que decidem por safra, região, volume e disponibilidade de estoque.',
    responseRefinementDirective:
      'Seja direto e objetivo: pergunte cultura/rebanho, volume estimado e município para agilizar cotação técnica e condição de frete.',
  },
];

export function getBroadCategoryById(
  categoryId: CrmBroadCategoryId,
): CrmBroadCategoryDefinition {
  return (
    CRM_BROAD_CATEGORIES.find((c) => c.id === categoryId) ||
    CRM_BROAD_CATEGORIES[0]
  );
}

export function getBroadCategoryForNiche(
  nicheId: CrmBusinessNicheId,
): CrmBroadCategoryDefinition {
  return (
    CRM_BROAD_CATEGORIES.find((c) => c.nicheIds.includes(nicheId)) ||
    CRM_BROAD_CATEGORIES[0]
  );
}

export interface BusinessContextMetadataInput {
  categoryId: CrmBroadCategoryId;
  nicheId: CrmBusinessNicheId;
  subniche: string;
  businessName: string;
  workingHours?: string;
  nowIso?: string;
}

export interface BusinessContextMetadataSummary {
  categoryLabel: string;
  nicheLabel: string;
  subniche: string;
  toneLabel: string;
  keywords: string[];
  directive: string;
  document: CrmAiKnowledgeDocument;
}

/**
 * Builds the structured `contexto de negócio` metadata document injected into the AI Knowledge Base
 * whenever the user selects a Category -> Niche -> Subniche in CRM Configuration.
 */
export function buildBusinessContextMetadataDocument(
  input: BusinessContextMetadataInput,
): BusinessContextMetadataSummary {
  const category = getBroadCategoryById(input.categoryId);
  const preset = getNichePreset(input.nicheId);
  const subniche =
    input.subniche.trim() || getSubnichesForNiche(preset.id)[0] || preset.shortLabel;
  const businessName = input.businessName.trim() || 'Minha Empresa';
  const workingHours = input.workingHours?.trim() || preset.defaultWorkingHours;
  const toneMeta = getTonePresetMeta(preset.defaultToneOfVoice);
  const nowIso = input.nowIso || new Date().toISOString();

  const content = [
    `[METADADOS DE CONTEXTO DE NEGÓCIO — REFINAMENTO AUTOMÁTICO DA IA]`,
    `• Empresa: ${businessName}`,
    `• Categoria Ampla: ${category.label}`,
    `• Nicho / Segmento: ${preset.label}`,
    `• Subnicho Específico: ${subniche}`,
    `• Horário de Atendimento: ${workingHours}`,
    `• Tom de Voz Recomendado: ${toneMeta.label} (${toneMeta.directive})`,
    `• Perfil do Público: ${category.audienceProfile}`,
    `• Oferta & Escopo: ${preset.defaultOfferSummary}`,
    `• Diretriz para Sugestões de Resposta: ${category.responseRefinementDirective}`,
    `• Vocabulário & Gatilhos Prioritários: ${preset.suggestedKeywords.join(', ')}`,
    `• Limites & Conformidade: ${preset.defaultRestrictions}`,
  ].join('\n');

  const document: CrmAiKnowledgeDocument = {
    id: BUSINESS_CONTEXT_DOC_ID,
    title: `Contexto de Negócio · ${category.shortLabel} › ${preset.shortLabel} (${subniche})`,
    category: 'Manual Técnico',
    content,
    enabled: true,
    updatedAtIso: nowIso,
  };

  return {
    categoryLabel: category.label,
    nicheLabel: preset.label,
    subniche,
    toneLabel: toneMeta.label,
    keywords: preset.suggestedKeywords,
    directive: category.responseRefinementDirective,
    document,
  };
}

export interface MultiLevelNicheSelectionResult {
  nextState: CrmApexState;
  loadedDocuments: CrmAiKnowledgeDocument[];
  installedFlowId?: string;
  contextMetadata: BusinessContextMetadataSummary;
}

/**
 * Applies a multi-level Category -> Niche -> Subniche selection to `CrmApexState`,
 * injecting the structured business context metadata document into `aiAgents[0].knowledgeDocuments`
 * while preserving user-authored custom knowledge documents.
 */
export function applyMultiLevelNicheSelectionToCrmState(
  prevState: CrmApexState,
  selection: {
    categoryId?: CrmBroadCategoryId;
    nicheId: CrmBusinessNicheId;
    subniche?: string;
    businessName?: string;
    workingHours?: string;
    replaceAutoResponderRules?: boolean;
    installFlagshipFlow?: boolean;
    nowIso?: string;
  },
): MultiLevelNicheSelectionResult {
  const nowIso = selection.nowIso || new Date().toISOString();
  const resolvedCategory =
    selection.categoryId || getBroadCategoryForNiche(selection.nicheId).id;
  const resolvedSubniche =
    selection.subniche?.trim() ||
    getSubnichesForNiche(selection.nicheId)[0] ||
    getNichePreset(selection.nicheId).shortLabel;
  const resolvedBusinessName =
    selection.businessName?.trim() ||
    prevState.businessProfile?.businessName?.trim() ||
    prevState.aiSystemInstructions?.companyName?.trim() ||
    'Minha Empresa';

  const baseApplied = applyNicheConfigurationToCrmState(prevState, selection.nicheId, {
    businessName: resolvedBusinessName,
    subniche: resolvedSubniche,
    replaceAutoResponderRules: Boolean(selection.replaceAutoResponderRules),
    installFlagshipFlow: Boolean(selection.installFlagshipFlow),
    nowIso,
  });

  const contextMetadata = buildBusinessContextMetadataDocument({
    categoryId: resolvedCategory,
    nicheId: selection.nicheId,
    subniche: resolvedSubniche,
    businessName: resolvedBusinessName,
    workingHours: selection.workingHours,
    nowIso,
  });

  const nextAgents = (baseApplied.nextState.aiAgents || []).map((agent, idx) => {
    if (idx !== 0) return agent;
    const withoutPrevContext = (agent.knowledgeDocuments || []).filter(
      (doc) => doc.id !== BUSINESS_CONTEXT_DOC_ID,
    );
    const mergedDocs = [contextMetadata.document, ...withoutPrevContext];
    return {
      ...agent,
      specialty: `${contextMetadata.nicheLabel} · ${contextMetadata.subniche}`,
      knowledgeDocuments: mergedDocs,
      knowledgeBase: [
        contextMetadata.document.content,
        ...baseApplied.loadedDocuments.map((d) => `${d.title}: ${d.content}`),
      ].join('\n\n'),
    };
  });

  const nextProfile = baseApplied.nextState.businessProfile
    ? {
        ...baseApplied.nextState.businessProfile,
        subniche: resolvedSubniche,
        workingHours:
          selection.workingHours?.trim() ||
          baseApplied.nextState.businessProfile.workingHours,
      }
    : undefined;

  const nextSystemInstructions = baseApplied.nextState.aiSystemInstructions
    ? {
        ...baseApplied.nextState.aiSystemInstructions,
        companySegment: `${contextMetadata.categoryLabel} › ${contextMetadata.nicheLabel} (${contextMetadata.subniche})`,
        companyContext: `${baseApplied.nextState.aiSystemInstructions.companyContext}\n\nFoco do subnicho: ${contextMetadata.subniche}. ${contextMetadata.directive}`,
        businessHours:
          selection.workingHours?.trim() ||
          baseApplied.nextState.aiSystemInstructions.businessHours,
      }
    : baseApplied.nextState.aiSystemInstructions;

  return {
    ...baseApplied,
    contextMetadata,
    nextState: {
      ...baseApplied.nextState,
      businessProfile: nextProfile,
      aiAgents: nextAgents,
      aiSystemInstructions: nextSystemInstructions,
    },
  };
}
