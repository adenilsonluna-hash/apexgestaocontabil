import type {
  CrmApexState,
  CrmBusinessNicheId,
  CrmFlowStep,
  CrmLeadFlow,
} from '../types/crmApex';
import { normalizeKeywordText } from './crmAutoResponder';
import { getFlowStepTypeMeta } from './crmFlowEngine';
import { applyNichePackToCrmState, getNichePreset } from './crmNiches';
import { uid } from './format';

export type CrmFlowTemplateCategory =
  | 'qualificacao'
  | 'agendamento'
  | 'vendas'
  | 'suporte'
  | 'plantao';

export interface CrmFlowTemplate {
  id: string;
  title: string;
  nicheId: CrmBusinessNicheId;
  nicheLabel: string;
  nicheShortLabel: string;
  category: CrmFlowTemplateCategory;
  categoryLabel: string;
  objective: string;
  triggerLabel: string;
  highlights: string[];
  featured?: boolean;
  buildFlow: (agentId: string, nowIso: string) => CrmLeadFlow;
}

export const FLOW_TEMPLATE_CATEGORY_LABELS: Record<CrmFlowTemplateCategory, string> = {
  qualificacao: 'Qualificação de Leads',
  agendamento: 'Agendamento',
  vendas: 'Conversão & Vendas',
  suporte: 'Atendimento & Suporte',
  plantao: 'Fora do Horário',
};

function cloneStepsWithFreshIds(steps: CrmFlowStep[]): CrmFlowStep[] {
  const idMap = new Map<string, string>();
  steps.forEach((s) => {
    idMap.set(s.id, `step-${uid()}`);
  });

  return steps.map((s) => ({
    ...s,
    id: idMap.get(s.id) || `step-${uid()}`,
    nextStepId: s.nextStepId ? idMap.get(s.nextStepId) || s.nextStepId : undefined,
    options: s.options
      ? s.options.map((opt) => ({
          ...opt,
          id: `opt-${uid()}`,
          nextStepId: opt.nextStepId
            ? idMap.get(opt.nextStepId) || opt.nextStepId
            : undefined,
        }))
      : undefined,
  }));
}

export const CRM_FLOW_TEMPLATES: CrmFlowTemplate[] = [
  // 1. ADVOCACIA — Flagship
  {
    id: 'tpl-advocacia-triagem',
    title: 'Triagem Jurídica & Consulta',
    nicheId: 'advocacia',
    nicheLabel: 'Advocacia & Jurídico',
    nicheShortLabel: 'Advocacia',
    category: 'qualificacao',
    categoryLabel: 'Qualificação de Leads',
    objective:
      'Classifica a área do Direito (Trabalhista, Cível/Família ou Empresarial), coleta o resumo do caso e encaminha ao advogado com card no Kanban.',
    triggerLabel: 'Qualquer mensagem recebida',
    highlights: ['Menu por área jurídica', 'Coleta de resumo do caso', 'Move para Proposta'],
    featured: true,
    buildFlow: (agentId, nowIso) =>
      getNichePreset('advocacia').buildFlagshipFlow(agentId, nowIso),
  },

  // 2. ADVOCACIA — Trabalhista & Previdenciário
  {
    id: 'tpl-advocacia-trabalhista-inss',
    title: 'Trabalhista & Previdenciário (INSS)',
    nicheId: 'advocacia',
    nicheLabel: 'Advocacia & Jurídico',
    nicheShortLabel: 'Advocacia',
    category: 'agendamento',
    categoryLabel: 'Agendamento',
    objective:
      'Atendimento especializado para leads de rescisão, horas extras, auxílio-doença e aposentadoria com coleta prévia de documentos.',
    triggerLabel: 'Palavras-chave jurídicas',
    highlights: ['Filtro Trabalhista/INSS', 'Checklist de documentos', 'Agendamento prioritário'],
    buildFlow: (agentId, nowIso) => ({
      id: 'flow-advocacia-trabalhista-inss',
      name: 'Triagem Trabalhista & INSS',
      nicheId: 'advocacia',
      description:
        'Qualifica leads vindos de anúncios de Direito Trabalhista e Previdenciário com triagem imediata.',
      enabled: true,
      triggerType: 'palavras_chave',
      triggerKeywords: ['trabalhista', 'demissão', 'rescisão', 'inss', 'aposentadoria', 'advogado'],
      matchMode: 'any',
      agentId,
      autoCreateDeal: true,
      initialStageId: 'st-novo',
      executionCount: 0,
      qualifiedCount: 0,
      updatedAtIso: nowIso,
      steps: [
        {
          id: 'step-adv2-menu',
          type: 'menu_opcoes',
          title: 'Identificação da Demanda Jurídica',
          message:
            'Olá {{primeiro_nome}}! Bem-vindo(a) ao escritório {{empresa}}. Para direcionar ao advogado especialista, qual é a sua situação hoje?\n\n1 - Demissão, rescisão ou direitos trabalhistas\n2 - Aposentadoria, auxílio ou benefício INSS\n3 - Já sou cliente e quero andamento processual',
          options: [
            {
              id: 'opt-adv2-1',
              key: '1',
              label: 'Direito Trabalhista',
              keywords: ['trabalhista', 'demissao', 'rescisao', 'fgts'],
              replyText: 'Entendido! Nosso time trabalhista vai analisar seus direitos com total sigilo.',
              nextStepId: 'step-adv2-coleta',
              targetStageId: 'st-atendimento',
              dealTitlePrefix: 'Caso Trabalhista',
            },
            {
              id: 'opt-adv2-2',
              key: '2',
              label: 'Benefício / Aposentadoria INSS',
              keywords: ['inss', 'aposentadoria', 'auxilio', 'bpc', 'previdenciario'],
              replyText: 'Perfeito! Nossa equipe previdenciária vai revisar seu tempo e documentação.',
              nextStepId: 'step-adv2-coleta',
              targetStageId: 'st-atendimento',
              dealTitlePrefix: 'Caso Previdenciário',
            },
            {
              id: 'opt-adv2-3',
              key: '3',
              label: 'Andamento de Processo',
              keywords: ['andamento', 'processo', 'cliente'],
              replyText: 'Combinado! Vou transferir para a secretaria jurídica consultar seu processo.',
              nextStepId: 'step-adv2-handoff',
              handoffToHuman: true,
            },
          ],
        },
        {
          id: 'step-adv2-coleta',
          type: 'coleta_dados',
          title: 'Resumo e Prazo do Caso',
          message:
            'Conte em poucas linhas o que aconteceu e há quanto tempo ocorreu (ou se já possui documentos/carteira de trabalho em mãos):',
          collectFieldKey: 'detalhes_juridicos',
          collectFieldLabel: 'Resumo e Documentos do Caso',
          nextStepId: 'step-adv2-crm',
        },
        {
          id: 'step-adv2-crm',
          type: 'acao_crm',
          title: 'Registrar Caso Prioritário no Funil',
          targetStageId: 'st-proposta',
          dealPriority: 'alta',
          serviceTag: 'Direito Trabalhista',
          nextStepId: 'step-adv2-handoff',
        },
        {
          id: 'step-adv2-handoff',
          type: 'transferir_humano',
          title: 'Encaminhar ao Advogado Especialista',
          handoffDepartment: 'Atendimento Jurídico Especializado',
          message:
            'Obrigado, {{primeiro_nome}}! Suas informações foram registradas sob sigilo profissional. Um advogado especialista retornará aqui em instantes para agendar sua análise.',
        },
      ],
    }),
  },

  // 3. CONTABILIDADE — Flagship
  {
    id: 'tpl-contabilidade-qualificacao',
    title: 'Abertura de CNPJ & Troca de Contador',
    nicheId: 'contabilidade',
    nicheLabel: 'Contabilidade & Consultoria',
    nicheShortLabel: 'Contabilidade',
    category: 'qualificacao',
    categoryLabel: 'Qualificação de Leads',
    objective:
      'Recepciona empresários no WhatsApp, identifica se querem abrir empresa, migrar contabilidade ou suporte fiscal e organiza no Funil Kanban.',
    triggerLabel: 'Qualquer mensagem recebida',
    highlights: ['Triagem MEI/Simples/Real', 'Coleta de atividade e faturamento', 'Proposta automática'],
    featured: true,
    buildFlow: (agentId, nowIso) =>
      getNichePreset('contabilidade').buildFlagshipFlow(agentId, nowIso),
  },

  // 4. CONTABILIDADE — Suporte Fiscal & Boletos 24h
  {
    id: 'tpl-contabilidade-suporte-fiscal',
    title: 'Suporte Fiscal, Guias & Boletos 24h',
    nicheId: 'contabilidade',
    nicheLabel: 'Contabilidade & Consultoria',
    nicheShortLabel: 'Contabilidade',
    category: 'suporte',
    categoryLabel: 'Atendimento & Suporte',
    objective:
      'Automatiza pedidos recorrentes de 2ª via de DAS/DARF, boletos de honorários e certidões usando IA treinada + escalonamento fiscal.',
    triggerLabel: 'Palavras-chave fiscais',
    highlights: ['Menu Guias/Boletos/DP', 'Coleta CNPJ + Competência', 'Resposta IA Fiscal'],
    buildFlow: (agentId, nowIso) => ({
      id: 'flow-contabilidade-suporte-fiscal',
      name: 'Autoatendimento Fiscal & Boletos',
      nicheId: 'contabilidade',
      description:
        'Filtra demandas operacionais de clientes ativos (guias, certidões e folha) e resolve dúvidas com IA.',
      enabled: true,
      triggerType: 'palavras_chave',
      triggerKeywords: ['boleto', 'das', 'darf', 'guia', 'imposto', 'certidão', 'folha'],
      matchMode: 'any',
      agentId,
      autoCreateDeal: false,
      initialStageId: 'st-atendimento',
      executionCount: 0,
      qualifiedCount: 0,
      updatedAtIso: nowIso,
      steps: [
        {
          id: 'step-cont2-menu',
          type: 'menu_opcoes',
          title: 'Central de Solicitações Fiscais',
          message:
            'Olá {{primeiro_nome}}! Aqui é a central rápida da {{empresa}}. O que você precisa agora?\n\n1 - 2ª via de guia de imposto (DAS / DARF / FGTS)\n2 - Boleto de honorários ou financeiro\n3 - Dúvida fiscal ou certidão negativa',
          options: [
            {
              id: 'opt-cont2-1',
              key: '1',
              label: '2ª via de Guias Fiscais',
              keywords: ['das', 'darf', 'fgts', 'imposto', 'guia'],
              replyText: 'Certo! Vamos localizar sua guia imediatamente.',
              nextStepId: 'step-cont2-coleta',
            },
            {
              id: 'opt-cont2-2',
              key: '2',
              label: 'Boleto de Honorários',
              keywords: ['boleto', 'fatura', 'honorarios', 'financeiro'],
              replyText: 'Sem problemas! Vamos emitir a 2ª via atualizada do seu boleto.',
              nextStepId: 'step-cont2-coleta',
            },
            {
              id: 'opt-cont2-3',
              key: '3',
              label: 'Dúvida Fiscal / Certidão',
              keywords: ['duvida', 'certidao', 'cnd', 'tributo'],
              replyText: 'Nosso assistente especializado vai te orientar agora mesmo.',
              nextStepId: 'step-cont2-ia',
            },
          ],
        },
        {
          id: 'step-cont2-coleta',
          type: 'coleta_dados',
          title: 'Identificação do CNPJ e Competência',
          message: 'Informe o nome da empresa (ou CNPJ) e o mês de referência da guia/boleto:',
          collectFieldKey: 'cnpj_competencia',
          collectFieldLabel: 'CNPJ e Competência',
          nextStepId: 'step-cont2-handoff',
        },
        {
          id: 'step-cont2-ia',
          type: 'resposta_ia',
          title: 'Orientação Tributária com IA',
          aiPromptGuidance:
            'Esclareça dúvidas fiscais com tom técnico e claro, sem inventar valores exatos de guias sem conferir o extrato.',
        },
        {
          id: 'step-cont2-handoff',
          type: 'transferir_humano',
          title: 'Enviar para Equipe Fiscal / Financeiro',
          handoffDepartment: 'Departamento Fiscal & Financeiro',
          message:
            'Recebido, {{primeiro_nome}}! Já encaminhei sua solicitação com prioridade para nossa equipe enviar o documento por aqui.',
        },
      ],
    }),
  },

  // 5. IMOBILIÁRIA — Flagship
  {
    id: 'tpl-imobiliaria-captacao',
    title: 'Captação de Compradores & Locação',
    nicheId: 'imobiliaria',
    nicheLabel: 'Imobiliária & Corretores',
    nicheShortLabel: 'Imobiliária',
    category: 'qualificacao',
    categoryLabel: 'Qualificação de Leads',
    objective:
      'Separa interessados em comprar, alugar ou anunciar, coleta bairro, quartos e faixa de preço e cria card prioritário para o corretor.',
    triggerLabel: 'Qualquer mensagem recebida',
    highlights: ['Comprar / Alugar / Anunciar', 'Filtro bairro + orçamento', 'Alertas para Corretor'],
    featured: true,
    buildFlow: (agentId, nowIso) =>
      getNichePreset('imobiliaria').buildFlagshipFlow(agentId, nowIso),
  },

  // 6. IMOBILIÁRIA — Agendamento de Visita
  {
    id: 'tpl-imobiliaria-visita',
    title: 'Agendamento de Visita & Lançamentos',
    nicheId: 'imobiliaria',
    nicheLabel: 'Imobiliária & Corretores',
    nicheShortLabel: 'Imobiliária',
    category: 'agendamento',
    categoryLabel: 'Agendamento',
    objective:
      'Ideal para leads vindos de portais e Instagram: confirma o imóvel de interesse, pergunta forma de pagamento e agenda visita presencial.',
    triggerLabel: 'Palavras-chave de anúncio',
    highlights: ['Foco em tráfego pago', 'Qualifica financiamento/FGTS', 'Agenda visita no Kanban'],
    buildFlow: (agentId, nowIso) => ({
      id: 'flow-imobiliaria-visita',
      name: 'Agendamento de Visita — Lançamentos',
      nicheId: 'imobiliaria',
      description:
        'Converte leads de anúncios imobiliários em visitas agendadas no decorado ou imóvel pronto.',
      enabled: true,
      triggerType: 'palavras_chave',
      triggerKeywords: ['visita', 'decorado', 'anúncio', 'apartamento', 'lançamento', 'tabela'],
      matchMode: 'any',
      agentId,
      autoCreateDeal: true,
      initialStageId: 'st-atendimento',
      executionCount: 0,
      qualifiedCount: 0,
      updatedAtIso: nowIso,
      steps: [
        {
          id: 'step-imob2-menu',
          type: 'menu_opcoes',
          title: 'Interesse no Imóvel Anunciado',
          message:
            'Olá {{primeiro_nome}}! Vi que você se interessou por um imóvel da {{empresa}}. Como prefere prosseguir?\n\n1 - Quero agendar uma visita presencial\n2 - Quero receber tabela de preços e simulação\n3 - Falar direto com um corretor de plantão',
          options: [
            {
              id: 'opt-imob2-1',
              key: '1',
              label: 'Agendar Visita Presencial',
              keywords: ['visita', 'agendar', 'conhecer', 'decorado'],
              replyText: 'Excelente escolha! Vamos reservar o melhor horário para sua visita.',
              nextStepId: 'step-imob2-coleta',
              targetStageId: 'st-proposta',
              dealTitlePrefix: 'Visita Agendada',
            },
            {
              id: 'opt-imob2-2',
              key: '2',
              label: 'Tabela & Simulação',
              keywords: ['tabela', 'preco', 'valor', 'simulacao', 'financiamento'],
              replyText: 'Perfeito! Vou pegar um detalhe rápido para montar sua simulação personalizada.',
              nextStepId: 'step-imob2-coleta',
              targetStageId: 'st-atendimento',
              dealTitlePrefix: 'Simulação Imóvel',
            },
            {
              id: 'opt-imob2-3',
              key: '3',
              label: 'Corretor de Plantão',
              keywords: ['corretor', 'plantao', 'humano'],
              replyText: 'Chamando agora um corretor especialista para te atender!',
              nextStepId: 'step-imob2-handoff',
              handoffToHuman: true,
            },
          ],
        },
        {
          id: 'step-imob2-coleta',
          type: 'coleta_dados',
          title: 'Dia Preferido & Forma de Pagamento',
          message:
            'Qual o melhor dia/horário para você e você pretende comprar à vista, com financiamento bancário ou usando FGTS?',
          collectFieldKey: 'visita_pagamento',
          collectFieldLabel: 'Visita e Condição de Pagamento',
          nextStepId: 'step-imob2-crm',
        },
        {
          id: 'step-imob2-crm',
          type: 'acao_crm',
          title: 'Promover para Proposta/Visita',
          targetStageId: 'st-proposta',
          dealPriority: 'alta',
          serviceTag: 'Lançamento / Planta',
          nextStepId: 'step-imob2-handoff',
        },
        {
          id: 'step-imob2-handoff',
          type: 'transferir_humano',
          title: 'Confirmar com Corretor Responsável',
          handoffDepartment: 'Plantão de Corretores',
          message:
            'Tudo anotado, {{primeiro_nome}}! Nosso corretor já está preparando a tabela e confirmando o horário da sua visita.',
        },
      ],
    }),
  },

  // 7. SAÚDE & ESTÉTICA — Flagship
  {
    id: 'tpl-saude-agendamento',
    title: 'Recepção & Agendamento de Consultas',
    nicheId: 'saude_estetica',
    nicheLabel: 'Clínicas, Saúde & Estética',
    nicheShortLabel: 'Saúde & Estética',
    category: 'agendamento',
    categoryLabel: 'Agendamento',
    objective:
      'Recepciona pacientes com tom acolhedor, distingue agendamento, convênios/valores ou remarcação e organiza na agenda da recepção.',
    triggerLabel: 'Qualquer mensagem recebida',
    highlights: ['Menu Agendar / Convênios', 'Coleta especialidade e turno', 'IA tira-dúvidas'],
    featured: true,
    buildFlow: (agentId, nowIso) =>
      getNichePreset('saude_estetica').buildFlagshipFlow(agentId, nowIso),
  },

  // 8. SAÚDE & ESTÉTICA — Estética High-Ticket
  {
    id: 'tpl-saude-estetica-avaliacao',
    title: 'Avaliação Estética & Harmonização',
    nicheId: 'saude_estetica',
    nicheLabel: 'Clínicas, Saúde & Estética',
    nicheShortLabel: 'Saúde & Estética',
    category: 'vendas',
    categoryLabel: 'Conversão & Vendas',
    objective:
      'Qualifica leads interessados em procedimentos estéticos faciais/corporais, quebra objeções com IA e agenda avaliação presencial.',
    triggerLabel: 'Palavras-chave de estética',
    highlights: ['Filtro Facial/Corporal', 'Coleta objetivo estético', 'Move para Proposta'],
    buildFlow: (agentId, nowIso) => ({
      id: 'flow-saude-estetica-avaliacao',
      name: 'Funil de Avaliação Estética',
      nicheId: 'saude_estetica',
      description:
        'Qualifica leads de campanhas estéticas e converte em avaliações presenciais com consultora.',
      enabled: true,
      triggerType: 'palavras_chave',
      triggerKeywords: ['harmonização', 'botox', 'limpeza', 'laser', 'avaliação', 'estética'],
      matchMode: 'any',
      agentId,
      autoCreateDeal: true,
      initialStageId: 'st-novo',
      executionCount: 0,
      qualifiedCount: 0,
      updatedAtIso: nowIso,
      steps: [
        {
          id: 'step-est-menu',
          type: 'menu_opcoes',
          title: 'Interesse no Procedimento',
          message:
            'Olá {{primeiro_nome}}! Que bom te ver na {{empresa}}. Qual tipo de cuidado você deseja conhecer hoje?\n\n1 - Procedimentos Faciais (Botox, Preenchimento, Limpeza)\n2 - Procedimentos Corporais / Laser\n3 - Agendar avaliação personalizada',
          options: [
            {
              id: 'opt-est-1',
              key: '1',
              label: 'Estética Facial',
              keywords: ['facial', 'botox', 'preenchimento', 'limpeza', 'harmonizacao'],
              replyText: 'Nossos protocolos faciais são personalizados para um resultado natural!',
              nextStepId: 'step-est-coleta',
              targetStageId: 'st-atendimento',
              dealTitlePrefix: 'Estética Facial',
            },
            {
              id: 'opt-est-2',
              key: '2',
              label: 'Estética Corporal / Laser',
              keywords: ['corporal', 'laser', 'depilacao', 'celulite'],
              replyText: 'Excelente! Trabalhamos com tecnologia avançada e protocolos seguros.',
              nextStepId: 'step-est-coleta',
              targetStageId: 'st-atendimento',
              dealTitlePrefix: 'Estética Corporal',
            },
            {
              id: 'opt-est-3',
              key: '3',
              label: 'Agendar Avaliação',
              keywords: ['agendar', 'avaliacao', 'horario'],
              replyText: 'Ótimo! Vamos reservar seu horário de avaliação.',
              nextStepId: 'step-est-coleta',
              targetStageId: 'st-proposta',
              dealTitlePrefix: 'Avaliação Estética',
            },
          ],
        },
        {
          id: 'step-est-coleta',
          type: 'coleta_dados',
          title: 'Objetivo & Melhor Horário',
          message:
            'Me conte rapidamente qual resultado você busca e qual melhor turno (manhã, tarde ou sábado) para sua avaliação:',
          collectFieldKey: 'objetivo_estetico',
          collectFieldLabel: 'Objetivo Estético e Turno',
          nextStepId: 'step-est-crm',
        },
        {
          id: 'step-est-crm',
          type: 'acao_crm',
          title: 'Registrar Avaliação no Kanban',
          targetStageId: 'st-proposta',
          dealPriority: 'alta',
          serviceTag: 'Avaliação Estética',
          nextStepId: 'step-est-handoff',
        },
        {
          id: 'step-est-handoff',
          type: 'transferir_humano',
          title: 'Conectar à Consultora Estética',
          handoffDepartment: 'Consultoria & Agenda Estética',
          message:
            'Perfeito, {{primeiro_nome}}! Nossa consultora já recebeu suas preferências e vai te enviar os horários disponíveis agora mesmo.',
        },
      ],
    }),
  },

  // 9. E-COMMERCE — Flagship
  {
    id: 'tpl-ecommerce-vendas-rastreio',
    title: 'Vendas, Catálogo & Rastreio de Pedidos',
    nicheId: 'ecommerce_varejo',
    nicheLabel: 'E-commerce, Lojas & Varejo',
    nicheShortLabel: 'E-commerce',
    category: 'vendas',
    categoryLabel: 'Conversão & Vendas',
    objective:
      'Atende compras, consulta de estoque, rastreamento de entregas e trocas em um único fluxo ágil com IA.',
    triggerLabel: 'Qualquer mensagem recebida',
    highlights: ['Comprar / Rastrear / Troca', 'Coleta de pedido ou produto', 'Vendas com IA'],
    buildFlow: (agentId, nowIso) =>
      getNichePreset('ecommerce_varejo').buildFlagshipFlow(agentId, nowIso),
  },

  // 10. EDUCAÇÃO — Flagship
  {
    id: 'tpl-educacao-matriculas',
    title: 'Matrículas, Bolsas & Aula Experimental',
    nicheId: 'educacao',
    nicheLabel: 'Educação, Cursos & Mentorias',
    nicheShortLabel: 'Educação',
    category: 'vendas',
    categoryLabel: 'Conversão & Vendas',
    objective:
      'Conduz interessados em cursos ou mentorias desde a escolha do formato até a matrícula ou aula demonstrativa.',
    triggerLabel: 'Qualquer mensagem recebida',
    highlights: ['Menu Cursos / Bolsas', 'Coleta objetivo do aluno', 'Encaminha Consultor'],
    buildFlow: (agentId, nowIso) =>
      getNichePreset('educacao').buildFlagshipFlow(agentId, nowIso),
  },

  // 11. AUTOMOTIVO — Flagship
  {
    id: 'tpl-automotivo-oficina-estoque',
    title: 'Orçamento de Revisão & Estoque de Veículos',
    nicheId: 'automotivo',
    nicheLabel: 'Automotivo, Oficinas & Veículos',
    nicheShortLabel: 'Automotivo',
    category: 'agendamento',
    categoryLabel: 'Agendamento',
    objective:
      'Coleta marca, modelo e ano do veículo para gerar orçamentos de oficina/revisão ou simular compra e troca.',
    triggerLabel: 'Qualquer mensagem recebida',
    highlights: ['Revisão / Estoque / Orçamento', 'Coleta modelo e ano', 'Move no Kanban'],
    buildFlow: (agentId, nowIso) =>
      getNichePreset('automotivo').buildFlagshipFlow(agentId, nowIso),
  },

  // 12. AGÊNCIAS & B2B — Flagship
  {
    id: 'tpl-agencia-qualificacao-b2b',
    title: 'Qualificação Comercial B2B & Diagnóstico',
    nicheId: 'servicos_agencia',
    nicheLabel: 'Agências, SaaS & Serviços B2B',
    nicheShortLabel: 'Agências & B2B',
    category: 'qualificacao',
    categoryLabel: 'Qualificação de Leads',
    objective:
      'Qualifica empresas B2B por objetivo, verba e momento comercial antes de agendar a reunião de diagnóstico.',
    triggerLabel: 'Qualquer mensagem recebida',
    highlights: ['Qualificação SDR', 'Coleta porte + desafio', 'Agenda Reunião Comercial'],
    buildFlow: (agentId, nowIso) =>
      getNichePreset('servicos_agencia').buildFlagshipFlow(agentId, nowIso),
  },

  // 13. PERSONALIZADO — Plantão Fora do Horário
  {
    id: 'tpl-plantao-fora-horario',
    title: 'Plantão Noturno & Retorno Prioritário',
    nicheId: 'personalizado',
    nicheLabel: 'Personalizado — Qualquer Negócio',
    nicheShortLabel: 'Qualquer Nicho',
    category: 'plantao',
    categoryLabel: 'Fora do Horário',
    objective:
      'Ativa automaticamente à noite e aos fins de semana para não perder nenhum lead quente, coletando a demanda e criando card no Kanban.',
    triggerLabel: 'Fora do horário comercial',
    highlights: ['Disparo noturno e FDS', 'Captura lead 24/7', 'Retorno na 1ª hora'],
    buildFlow: (agentId, nowIso) => ({
      id: 'flow-plantao-fora-horario',
      name: 'Plantão Automático (Fora do Horário)',
      nicheId: 'personalizado',
      description:
        'Acolhe leads fora do expediente comercial, coleta a necessidade e garante prioridade na abertura.',
      enabled: true,
      triggerType: 'fora_horario',
      triggerKeywords: [],
      matchMode: 'any',
      agentId,
      autoCreateDeal: true,
      initialStageId: 'st-novo',
      executionCount: 0,
      qualifiedCount: 0,
      updatedAtIso: nowIso,
      steps: [
        {
          id: 'step-plt-msg',
          type: 'mensagem',
          title: 'Aviso de Expediente & Acolhimento',
          message:
            'Olá {{primeiro_nome}}! Obrigado por chamar a {{empresa}}. Nosso time humano está fora do expediente neste momento, mas já vou adiantar seu atendimento para você ter prioridade na abertura!',
          nextStepId: 'step-plt-coleta',
        },
        {
          id: 'step-plt-coleta',
          type: 'coleta_dados',
          title: 'Registrar Assunto Prioritário',
          message:
            'Me diga em poucas palavras como podemos ajudar você (e se houver urgência):',
          collectFieldKey: 'demanda_plantao',
          collectFieldLabel: 'Demanda Fora do Horário',
          nextStepId: 'step-plt-crm',
        },
        {
          id: 'step-plt-crm',
          type: 'acao_crm',
          title: 'Criar Card Prioritário para Manhã',
          targetStageId: 'st-atendimento',
          dealPriority: 'alta',
          serviceTag: 'Retorno Prioritário',
          nextStepId: 'step-plt-handoff',
        },
        {
          id: 'step-plt-handoff',
          type: 'transferir_humano',
          title: 'Fila Prioritária da Manhã',
          handoffDepartment: 'Atendimento Prioritário',
          message:
            'Anotado, {{primeiro_nome}}! Seu atendimento já está no topo da nossa fila e falaremos com você assim que o expediente iniciar.',
        },
      ],
    }),
  },
];

export interface FlowTemplateFilter {
  nicheId?: CrmBusinessNicheId | 'todos';
  category?: CrmFlowTemplateCategory | 'todas';
  search?: string;
}

export function filterFlowTemplates(
  templates: CrmFlowTemplate[],
  filter: FlowTemplateFilter = {},
): CrmFlowTemplate[] {
  const niche = filter.nicheId || 'todos';
  const category = filter.category || 'todas';
  const query = normalizeKeywordText(filter.search || '');

  return templates.filter((tpl) => {
    if (niche !== 'todos' && tpl.nicheId !== niche) return false;
    if (category !== 'todas' && tpl.category !== category) return false;
    if (!query) return true;

    const haystack = normalizeKeywordText(
      [
        tpl.title,
        tpl.nicheLabel,
        tpl.nicheShortLabel,
        tpl.categoryLabel,
        tpl.objective,
        tpl.triggerLabel,
        ...tpl.highlights,
      ].join(' '),
    );
    return haystack.includes(query);
  });
}

export interface TemplateStepSummary {
  stepCount: number;
  stepLabels: string[];
  hasAiStep: boolean;
  hasKanbanAction: boolean;
  hasHumanHandoff: boolean;
}

export function summarizeTemplateSteps(template: CrmFlowTemplate): TemplateStepSummary {
  const sample = template.buildFlow('ai-sdr', '2026-01-01T00:00:00.000Z');
  return {
    stepCount: sample.steps.length,
    stepLabels: sample.steps.map((s) => getFlowStepTypeMeta(s.type).shortLabel),
    hasAiStep: sample.steps.some((s) => s.type === 'resposta_ia'),
    hasKanbanAction:
      sample.autoCreateDeal || sample.steps.some((s) => s.type === 'acao_crm'),
    hasHumanHandoff: sample.steps.some((s) => s.type === 'transferir_humano'),
  };
}

export interface ImportFlowTemplateOptions {
  activateImmediately?: boolean;
  syncBusinessProfile?: boolean;
  replaceAutoResponderRules?: boolean;
  customFlowName?: string;
  businessName?: string;
  nowIso?: string;
}

/**
 * Pure one-click template importer:
 * Clones the chosen template with fresh unique IDs so it can be imported and customized freely
 * without colliding with existing flows or erasing contacts/deals.
 */
export function importFlowTemplateIntoState(
  prevState: CrmApexState,
  templateId: string,
  options: ImportFlowTemplateOptions = {},
): { nextState: CrmApexState; importedFlow: CrmLeadFlow; template: CrmFlowTemplate } | null {
  const template = CRM_FLOW_TEMPLATES.find((t) => t.id === templateId);
  if (!template) return null;

  const nowIso = options.nowIso || new Date().toISOString();
  const agentId = prevState.aiAgents[0]?.id || 'ai-sdr';
  const activate = options.activateImmediately !== false;

  let workingState = prevState;
  if (options.syncBusinessProfile) {
    const synced = applyNichePackToCrmState(prevState, template.nicheId, {
      businessName: options.businessName,
      syncSystemInstructions: true,
      replaceAutoResponderRules: Boolean(options.replaceAutoResponderRules),
      installNicheFlow: false,
      nowIso,
    });
    workingState = synced.nextState;
  }

  const built = template.buildFlow(agentId, nowIso);
  const importedFlow: CrmLeadFlow = {
    ...built,
    id: `flow-tpl-${uid()}`,
    name: options.customFlowName?.trim() || built.name,
    enabled: activate,
    executionCount: 0,
    qualifiedCount: 0,
    updatedAtIso: nowIso,
    steps: cloneStepsWithFreshIds(built.steps),
  };

  const existingFlows = workingState.flows || [];
  const nextFlows = activate
    ? [importedFlow, ...existingFlows.map((f) => ({ ...f, enabled: false }))]
    : [importedFlow, ...existingFlows];

  return {
    template,
    importedFlow,
    nextState: {
      ...workingState,
      flows: nextFlows,
    },
  };
}
