import type {
  CrmAiKnowledgeDocument,
  CrmApexState,
  CrmBusinessNicheId,
  CrmFlowKnowledgeItem,
  CrmLeadFlow,
} from '../types/crmApex';
import {
  applyNichePackToCrmState,
  getNichePreset,
  getSubnichesForNiche,
} from './crmNiches';
import {
  CRM_FLOW_TEMPLATES,
  importFlowTemplateIntoState,
  type CrmFlowTemplate,
} from './crmFlowTemplates';
import { uid } from './format';

export const NICHE_KB_DOC_PREFIX = 'kb-niche-';

export interface NicheSuggestedFlowCard {
  id: string;
  source: 'template' | 'flagship';
  template?: CrmFlowTemplate;
  title: string;
  categoryLabel: string;
  objective: string;
  triggerLabel: string;
  highlights: string[];
  stepCount: number;
  buildFlow: (agentId: string, nowIso: string) => CrmLeadFlow;
}

interface NicheKnowledgeSeed {
  title: string;
  category: CrmAiKnowledgeDocument['category'];
  content: string;
  flowItemCategory: CrmFlowKnowledgeItem['category'];
  priceText?: string;
  turnaroundText?: string;
}

const NICHE_KNOWLEDGE_SEEDS: Partial<Record<CrmBusinessNicheId, NicheKnowledgeSeed[]>> = {
  advocacia: [
    {
      title: 'Áreas de Atuação & Triagem Jurídica',
      category: 'Processos & SLA',
      flowItemCategory: 'servico',
      turnaroundText: 'Triagem imediata · retorno jurídico em até 2h úteis',
      content:
        'Atendemos Direito Trabalhista (rescisão, horas extras, vínculo), Previdenciário/INSS (aposentadoria, auxílios, BPC), Cível & Família (inventário, divórcio, pensão, contratos) e Empresarial. Na triagem inicial, sempre coletar: área da demanda, cidade/estado e breve resumo dos fatos.',
    },
    {
      title: 'Ética OAB, Sigilo Profissional e Honorários',
      category: 'Política Comercial',
      flowItemCategory: 'condicao',
      content:
        'Todo atendimento segue rigorosamente o Código de Ética da OAB. Nunca prometer resultado de causa ou ganho garantido. Informar que a análise preliminar orienta o agendamento da consulta jurídica e que honorários e condições são apresentados formalmente pelo advogado responsável após análise documental.',
    },
    {
      title: 'Checklist de Documentos Iniciais para Consulta',
      category: 'FAQ & Objeções',
      flowItemCategory: 'faq',
      content:
        'Para agilizar a análise do advogado: documento de identidade (RG/CNH), comprovante de residência e documentos específicos do caso (ex: CTPS/TRCT no Trabalhista, CNIS/laudos no INSS, contratos ou notificações no Cível). O cliente pode enviar fotos ou PDFs pelo próprio WhatsApp.',
    },
  ],
  contabilidade: [
    {
      title: 'Regimes Tributários & Serviços Contábeis PME',
      category: 'Planos & Preços',
      flowItemCategory: 'servico',
      turnaroundText: 'Abertura de CNPJ em 3 a 7 dias úteis',
      content:
        'Atuação completa para MEI, Simples Nacional (incluindo planejamento de Fator R), Lucro Presumido e Lucro Real. Inclui escrituração fiscal/contábil, folha de pagamento/eSocial, emissão de guias DAS/DARF, balancetes mensais e consultoria tributária preventiva.',
    },
    {
      title: 'Troca de Contador sem Burocracia',
      category: 'Processos & SLA',
      flowItemCategory: 'condicao',
      turnaroundText: 'Migração assistida em até 48h',
      content:
        'Nossa equipe conduz todo o processo de transição com o escritório anterior, solicitando balancete, acessos e obrigações acessórias sem interromper a emissão de notas fiscais da empresa. Para orçamento exato, coletar: regime tributário, faturamento médio mensal e número de funcionários.',
    },
    {
      title: 'FAQ de Guias, Certificados e Portal do Cliente',
      category: 'FAQ & Objeções',
      flowItemCategory: 'faq',
      content:
        'Guias mensais (DAS, FGTS, INSS, DARF) são enviadas com antecedência pelo Portal do Cliente e WhatsApp. Certificado Digital A1 pode ser renovado por videoconferência em minutos com nossa orientação.',
    },
  ],
  imobiliaria: [
    {
      title: 'Portfólio de Compra, Venda e Locação',
      category: 'Planos & Preços',
      flowItemCategory: 'catalogo',
      turnaroundText: 'Agendamento de visita no mesmo dia ou próximo dia útil',
      content:
        'Trabalhamos com imóveis residenciais, comerciais e lançamentos na planta. Para filtrar as melhores opções sem fazer o cliente perder tempo, coletar: compra ou locação, bairro desejado, quantidade de dormitórios e faixa de investimento/aluguel.',
    },
    {
      title: 'Financiamento, FGTS e Garantias Locatícias',
      category: 'Política Comercial',
      flowItemCategory: 'condicao',
      content:
        'Aceitamos financiamento bancário (Caixa, Itaú, Bradesco, Santander) com uso de FGTS e realizamos simulação gratuita de crédito. Na locação, trabalhamos com seguro-fiança, caução, título de capitalização e fiador conforme o imóvel.',
    },
    {
      title: 'FAQ de Visitas e Documentação Imobiliária',
      category: 'FAQ & Objeções',
      flowItemCategory: 'faq',
      content:
        'Visitas são acompanhadas por corretor credenciado (CRECI) mediante agendamento prévio. Nunca inventar disponibilidade ou valor de condomínio — confirmar sempre na ficha atualizada do imóvel.',
    },
  ],
  saude_estetica: [
    {
      title: 'Especialidades, Consultas e Procedimentos',
      category: 'Planos & Preços',
      flowItemCategory: 'servico',
      turnaroundText: 'Confirmação de agenda em até 15 minutos no expediente',
      content:
        'Oferecemos atendimento humanizado para consultas, avaliações e procedimentos clínicos. Na triagem, confirmar: especialidade ou procedimento desejado, atendimento particular ou convênio e preferência de período (manhã ou tarde).',
    },
    {
      title: 'Diretrizes de Atendimento Clínico e Preparo',
      category: 'Processos & SLA',
      flowItemCategory: 'condicao',
      content:
        'A IA nunca realiza diagnósticos médicos ou prescreve medicamentos. Em caso de sintomas urgentes ou emergência, orientar procurar pronto-atendimento imediatamente e transferir para a recepção.',
    },
  ],
  cartonagem_papelaria: [
    {
      title: 'Caixas Cartonadas & Papelaria Personalizada Sob Medida',
      category: 'Planos & Preços',
      flowItemCategory: 'produto',
      turnaroundText: 'Produção sob encomenda conforme quantidade e data do evento',
      content:
        'Produzimos caixas rígidas cartonadas, convites de luxo, kits de padrinhos, papelaria corporativa e lembranças personalizadas. Sempre coletar antes do orçamento: tipo de evento ou uso corporativo, quantidade desejada, tema/cores e data limite de entrega.',
    },
    {
      title: 'Aprovação de Arte, Pedido Mínimo e Frete',
      category: 'Política Comercial',
      flowItemCategory: 'condicao',
      content:
        'Toda produção inicia após aprovação da prova digital de arte e confirmação do sinal de entrada. O frete é calculado via CEP (retirada no ateliê, motoboy ou envio nacional embalado com proteção).',
    },
  ],
  sublimacao_brindes: [
    {
      title: 'Brindes Personalizados, Sublimação e Kits Corporativos',
      category: 'Planos & Preços',
      flowItemCategory: 'produto',
      turnaroundText: 'Orçamento rápido · descontos progressivos para atacado',
      content:
        'Personalizamos canecas, squeezes, camisetas, ecobags, agendas e kits promocionais em sublimação, DTF e laser. Perguntar sempre: item desejado, quantidade (varejo ou atacado/corporativo), se já possui arte/logotipo e prazo do evento.',
    },
    {
      title: 'Envio de Logotipo e Prazos de Estamparia',
      category: 'Processos & SLA',
      flowItemCategory: 'prazo',
      content:
        'Recebemos logotipos em PDF, CDR, PNG em alta resolução ou imagem de referência diretamente pelo WhatsApp. Montamos layout virtual antes da produção em escala.',
    },
  ],
  arte_design: [
    {
      title: 'Identidade Visual, Embalagens e Design Gráfico',
      category: 'Planos & Preços',
      flowItemCategory: 'servico',
      turnaroundText: 'Briefing inicial rápido + proposta personalizada',
      content:
        'Desenvolvemos identidades visuais completas, logotipos, papelaria, embalagens, catálogos e pacotes de criativos para redes sociais. Coletar: tipo de projeto, segmento da marca, referências visuais e prazo desejado.',
    },
    {
      title: 'Processo Criativo e Entregáveis Finais',
      category: 'Processos & SLA',
      flowItemCategory: 'condicao',
      content:
        'O projeto inclui etapa de briefing, apresentação de conceito com rodadas de ajustes combinadas em contrato e entrega dos arquivos finais abertos (vetor/PDF/PNG) prontos para impressão e digital.',
    },
  ],
};

/**
 * Generates domain-authentic Knowledge Base documents for any of the 16 CRM niches.
 */
export function getNicheKnowledgeBaseDocuments(
  nicheId: CrmBusinessNicheId,
  businessName = 'Minha Empresa',
  nowIso = new Date().toISOString(),
): CrmAiKnowledgeDocument[] {
  const preset = getNichePreset(nicheId);
  const subniches = getSubnichesForNiche(nicheId);
  const seeds = NICHE_KNOWLEDGE_SEEDS[nicheId];

  if (seeds && seeds.length > 0) {
    return seeds.map((seed, idx) => ({
      id: `${NICHE_KB_DOC_PREFIX}${preset.id}-${idx + 1}`,
      title: seed.title,
      category: seed.category,
      content: seed.content.replace(/\{\{\s*empresa\s*\}\}/gi, businessName),
      enabled: true,
      updatedAtIso: nowIso,
    }));
  }

  // Rich generated knowledge docs for any other niche preset from its curated preset data
  return [
    {
      id: `${NICHE_KB_DOC_PREFIX}${preset.id}-1`,
      title: `Oferta Oficial & Especialidades — ${preset.shortLabel}`,
      category: 'Planos & Preços',
      content: `${businessName} atua em ${preset.segmentLabel}. ${preset.defaultOfferSummary} Especialidades cobertas: ${subniches.slice(0, 5).join(', ')}. Horário de atendimento: ${preset.defaultWorkingHours}.`,
      enabled: true,
      updatedAtIso: nowIso,
    },
    {
      id: `${NICHE_KB_DOC_PREFIX}${preset.id}-2`,
      title: `Roteiro de Qualificação & Diretrizes — ${preset.shortLabel}`,
      category: 'Processos & SLA',
      content: `${preset.defaultSystemDirectives} Palavras-chave prioritárias de atendimento: ${preset.suggestedKeywords.join(', ')}.`,
      enabled: true,
      updatedAtIso: nowIso,
    },
    {
      id: `${NICHE_KB_DOC_PREFIX}${preset.id}-3`,
      title: `Restrições Comerciais & Segurança — ${preset.shortLabel}`,
      category: 'Política Comercial',
      content: `${preset.defaultRestrictions} Nunca invente valores, prazos ou garantias que não estejam confirmados nesta base de conhecimento.`,
      enabled: true,
      updatedAtIso: nowIso,
    },
  ];
}

/**
 * Converts niche knowledge documents into structured `CrmFlowKnowledgeItem[]`
 * so newly installed niche flows also carry anti-hallucination knowledge context.
 */
export function getNicheFlowKnowledgeItems(
  nicheId: CrmBusinessNicheId,
  businessName = 'Minha Empresa',
): CrmFlowKnowledgeItem[] {
  const seeds = NICHE_KNOWLEDGE_SEEDS[nicheId];
  if (seeds && seeds.length > 0) {
    return seeds.map((seed, idx) => ({
      id: `kb-flow-${nicheId}-${idx + 1}`,
      category: seed.flowItemCategory,
      title: seed.title,
      details: seed.content.replace(/\{\{\s*empresa\s*\}\}/gi, businessName),
      priceText: seed.priceText,
      turnaroundText: seed.turnaroundText,
      active: true,
    }));
  }

  return getNicheKnowledgeBaseDocuments(nicheId, businessName).map((doc, idx) => ({
    id: `kb-flow-${nicheId}-${idx + 1}`,
    category: idx === 0 ? 'servico' : idx === 1 ? 'faq' : 'condicao',
    title: doc.title,
    details: doc.content,
    active: true,
  }));
}

/**
 * Returns optimized flow suggestions tailored to the selected business niche,
 * combining curated `CRM_FLOW_TEMPLATES` for that segment with its flagship flow.
 */
export function getSuggestedFlowsForNiche(
  nicheId: CrmBusinessNicheId,
  agentId = 'ai-sdr',
  nowIso = new Date().toISOString(),
): NicheSuggestedFlowCard[] {
  const preset = getNichePreset(nicheId);
  const matchingTemplates = CRM_FLOW_TEMPLATES.filter((t) => t.nicheId === nicheId);

  const cards: NicheSuggestedFlowCard[] = matchingTemplates.map((tpl) => {
    const sample = tpl.buildFlow(agentId, nowIso);
    return {
      id: tpl.id,
      source: 'template',
      template: tpl,
      title: tpl.title,
      categoryLabel: tpl.categoryLabel,
      objective: tpl.objective,
      triggerLabel: tpl.triggerLabel,
      highlights: tpl.highlights,
      stepCount: sample.steps.length,
      buildFlow: tpl.buildFlow,
    };
  });

  // Ensure every single one of the 16 niches always has at least its flagship optimized flow
  if (cards.length === 0) {
    const flagship = preset.buildFlagshipFlow(agentId, nowIso);
    cards.push({
      id: `flagship-${preset.id}`,
      source: 'flagship',
      title: flagship.name,
      categoryLabel: 'Fluxo Principal do Nicho',
      objective: flagship.description || preset.tagline,
      triggerLabel:
        flagship.triggerType === 'qualquer_mensagem'
          ? 'Qualquer mensagem recebida'
          : flagship.triggerType === 'fora_horario'
            ? 'Fora do horário comercial'
            : 'Palavras-chave do segmento',
      highlights: [
        `${flagship.steps.length} etapas otimizadas`,
        'Qualificação + Funil Kanban',
        'Encaminhamento humanizado',
      ],
      stepCount: flagship.steps.length,
      buildFlow: (aId, iso) => preset.buildFlagshipFlow(aId, iso),
    });
  }

  return cards;
}

export interface ApplyNicheConfigurationOptions {
  businessName?: string;
  subniche?: string;
  replaceAutoResponderRules?: boolean;
  installFlagshipFlow?: boolean;
  nowIso?: string;
}

/**
 * Loads a niche configuration into `CrmApexState`:
 * 1. Updates `businessProfile` & `aiSystemInstructions` via `applyNichePackToCrmState`
 * 2. Automatically loads the niche's Knowledge Base documents into the primary AI agent
 *    (replacing any previous auto-loaded niche KB docs while preserving custom user docs!)
 * 3. Attaches structured `knowledgeItems` to the installed flagship flow (if installed)
 */
export function applyNicheConfigurationToCrmState(
  prevState: CrmApexState,
  nicheId: CrmBusinessNicheId,
  options: ApplyNicheConfigurationOptions = {},
): {
  nextState: CrmApexState;
  loadedDocuments: CrmAiKnowledgeDocument[];
  installedFlowId?: string;
} {
  const nowIso = options.nowIso || new Date().toISOString();
  const resolvedBusinessName =
    options.businessName?.trim() ||
    prevState.businessProfile?.businessName?.trim() ||
    prevState.aiSystemInstructions?.companyName?.trim() ||
    'Minha Empresa';

  const packResult = applyNichePackToCrmState(prevState, nicheId, {
    businessName: resolvedBusinessName,
    replaceAutoResponderRules: options.replaceAutoResponderRules ?? false,
    syncSystemInstructions: true,
    installNicheFlow: options.installFlagshipFlow ?? false,
    activateInstalledFlow: true,
    nowIso,
  });

  const loadedDocuments = getNicheKnowledgeBaseDocuments(
    nicheId,
    resolvedBusinessName,
    nowIso,
  );
  const flowKbItems = getNicheFlowKnowledgeItems(nicheId, resolvedBusinessName);

  // Sync niche KB documents into the primary AI agent while keeping user-authored custom docs intact
  const nextAgents = (packResult.nextState.aiAgents || []).map((agent, idx) => {
    if (idx !== 0) return agent;
    const preservedCustomDocs = (agent.knowledgeDocuments || []).filter(
      (doc) => !doc.id.startsWith(NICHE_KB_DOC_PREFIX),
    );
    const mergedDocs = [...loadedDocuments, ...preservedCustomDocs];
    const preset = getNichePreset(nicheId);
    return {
      ...agent,
      specialty: `Especialista ${preset.shortLabel}`,
      toneOfVoice: preset.defaultToneOfVoice,
      knowledgeDocuments: mergedDocs,
      knowledgeBase: loadedDocuments.map((d) => `${d.title}: ${d.content}`).join('\n\n'),
    };
  });

  const nextFlows = (packResult.nextState.flows || []).map((f) =>
    packResult.installedFlowId && f.id === packResult.installedFlowId
      ? {
          ...f,
          subniche: options.subniche || f.subniche,
          knowledgeItems: flowKbItems,
          strictKnowledgeOnly: true,
        }
      : f,
  );

  const nextProfile = packResult.nextState.businessProfile
    ? {
        ...packResult.nextState.businessProfile,
        subniche:
          options.subniche ||
          getSubnichesForNiche(nicheId)[0] ||
          packResult.nextState.businessProfile.subniche,
      }
    : undefined;

  return {
    loadedDocuments,
    installedFlowId: packResult.installedFlowId,
    nextState: {
      ...packResult.nextState,
      businessProfile: nextProfile,
      aiAgents: nextAgents,
      flows: nextFlows,
    },
  };
}

/**
 * Installs a specific suggested flow card from the Niche Configuration panel into `CrmApexState`,
 * enriching it with the niche's Knowledge Base items and activating it cleanly.
 */
export function installSuggestedNicheFlow(
  prevState: CrmApexState,
  suggestion: NicheSuggestedFlowCard,
  nicheId: CrmBusinessNicheId,
  options: { activateImmediately?: boolean; nowIso?: string } = {},
): { nextState: CrmApexState; installedFlowId: string } {
  const nowIso = options.nowIso || new Date().toISOString();
  const businessName =
    prevState.businessProfile?.businessName?.trim() || 'Minha Empresa';
  const flowKbItems = getNicheFlowKnowledgeItems(nicheId, businessName);

  if (suggestion.source === 'template' && suggestion.template) {
    const imported = importFlowTemplateIntoState(prevState, suggestion.template.id, {
      activateImmediately: options.activateImmediately !== false,
      syncBusinessProfile: true,
      replaceAutoResponderRules: false,
      businessName,
      nowIso,
    });
    if (imported) {
      const enrichedFlows = (imported.nextState.flows || []).map((f) =>
        f.id === imported.importedFlow.id
          ? {
              ...f,
              knowledgeItems:
                f.knowledgeItems && f.knowledgeItems.length > 0
                  ? f.knowledgeItems
                  : flowKbItems,
              strictKnowledgeOnly: true,
            }
          : f,
      );
      return {
        installedFlowId: imported.importedFlow.id,
        nextState: {
          ...imported.nextState,
          flows: enrichedFlows,
        },
      };
    }
  }

  const agentId = prevState.aiAgents[0]?.id || 'ai-sdr';
  const built = suggestion.buildFlow(agentId, nowIso);
  const freshFlow: CrmLeadFlow = {
    ...built,
    id: `${built.id}-${uid()}`,
    enabled: options.activateImmediately !== false,
    knowledgeItems: flowKbItems,
    strictKnowledgeOnly: true,
    updatedAtIso: nowIso,
  };
  const existingFlows =
    options.activateImmediately !== false
      ? (prevState.flows || []).map((f) => ({ ...f, enabled: false }))
      : prevState.flows || [];

  return {
    installedFlowId: freshFlow.id,
    nextState: {
      ...prevState,
      flows: [freshFlow, ...existingFlows],
    },
  };
}
