import type {
  CrmAiToneOfVoice,
  CrmApexState,
  CrmAutoResponderRule,
  CrmBusinessNicheId,
  CrmBusinessProfile,
  CrmLeadFlow,
} from '../types/crmApex.js';
import { uid } from './format.js';

export interface CrmNichePreset {
  id: CrmBusinessNicheId;
  label: string;
  shortLabel: string;
  tagline: string;
  segmentLabel: string;
  defaultOfferSummary: string;
  defaultWorkingHours: string;
  defaultToneOfVoice: CrmAiToneOfVoice;
  defaultSystemDirectives: string;
  defaultRestrictions: string;
  suggestedKeywords: string[];
  simulatorExamples: string[];
  serviceTags: string[];
  buildAutoResponderRules: (agentId: string, nowIso: string) => CrmAutoResponderRule[];
  buildFlagshipFlow: (agentId: string, nowIso: string) => CrmLeadFlow;
}

export const CRM_NICHE_PRESETS: CrmNichePreset[] = [
  {
    id: 'contabilidade',
    label: 'Contabilidade & Consultoria',
    shortLabel: 'Contabilidade',
    tagline: 'Qualificação de empresas, abertura de CNPJ, troca de contador e guias fiscais.',
    segmentLabel: 'Contabilidade Consultiva & Gestão Empresarial',
    defaultOfferSummary:
      'Abertura de empresa, migração contábil, planejamento tributário (Simples, Fator R, Lucro Presumido/Real) e BPO financeiro.',
    defaultWorkingHours: 'Segunda a Sexta, das 08h às 18h',
    defaultToneOfVoice: 'consultivo_executivo',
    defaultSystemDirectives:
      'Atue como consultor sênior do escritório. Identifique o regime tributário ou objetivo do empresário (abrir empresa, trocar contador ou tirar dúvida fiscal), responda de forma clara e conduza para envio de proposta ou reunião de diagnóstico.',
    defaultRestrictions:
      'Nunca informe valores finais de impostos sem conferir o extrato fiscal ou CNPJ do cliente.',
    suggestedKeywords: ['boleto', 'imposto', 'abrir empresa', 'trocar contador', 'plano', 'certidão', 'das', 'orçamento'],
    simulatorExamples: [
      'Oi, quero abrir uma empresa e saber os valores dos planos.',
      'Preciso da 2ª via do meu boleto deste mês.',
      'Qual a data de vencimento do imposto DAS?',
    ],
    serviceTags: ['Simples Nacional', 'Lucro Presumido', 'Lucro Real', 'Abertura de CNPJ', 'BPO Financeiro', 'Planejamento Tributário'],
    buildAutoResponderRules: (agentId, nowIso) => [
      {
        id: 'ar-contab-boleto',
        name: '2ª Via de Boleto & Cobrança',
        enabled: true,
        keywords: ['boleto', 'fatura', '2ª via', 'segunda via', 'pagamento'],
        matchMode: 'any',
        responseMode: 'ai_persona',
        agentId,
        aiGuidance:
          'Acolha o pedido de boleto/fatura e solicite o CNPJ ou mês de referência para agilizar o envio imediato.',
        fixedReply:
          'Olá {nome}! Recebemos seu pedido de boleto. Informe o CNPJ ou mês de referência para enviarmos agora mesmo.',
        cooldownMinutes: 10,
        triggerCount: 0,
        updatedAtIso: nowIso,
      },
      {
        id: 'ar-contab-imposto',
        name: 'Dúvidas sobre Impostos & Guias',
        enabled: true,
        keywords: ['imposto', 'das', 'darf', 'guia', 'tributo'],
        matchMode: 'any',
        responseMode: 'ai_persona',
        agentId,
        aiGuidance:
          'Esclareça dúvidas gerais sobre tributos e peça o CNPJ/competência para confirmar o status da guia.',
        fixedReply:
          'Olá {nome}! Sobre impostos e guias, informe o nome da empresa ou CNPJ para verificarmos imediatamente.',
        cooldownMinutes: 10,
        triggerCount: 0,
        updatedAtIso: nowIso,
      },
      {
        id: 'ar-contab-planos',
        name: 'Orçamento & Planos Contábeis',
        enabled: true,
        keywords: ['plano', 'preço', 'valor', 'orçamento', 'abrir empresa', 'trocar contador'],
        matchMode: 'any',
        responseMode: 'ai_persona',
        agentId,
        aiGuidance:
          'Apresente os diferenciais do escritório e pergunte o regime tributário ou ramo de atividade para enviar uma proposta sob medida.',
        fixedReply:
          'Olá {nome}! Temos planos sob medida para MEI, Simples, Presumido e Real. Qual a atividade da sua empresa?',
        cooldownMinutes: 15,
        triggerCount: 0,
        updatedAtIso: nowIso,
      },
    ],
    buildFlagshipFlow: (agentId, nowIso) => ({
      id: 'flow-contabilidade-principal',
      name: 'Qualificação Contábil & Troca de Contador',
      nicheId: 'contabilidade',
      description:
        'Recepciona o lead no WhatsApp, identifica se quer abrir empresa, trocar contador ou suporte fiscal e já move no Funil Kanban.',
      enabled: true,
      triggerType: 'qualquer_mensagem',
      triggerKeywords: ['oi', 'olá', 'orçamento', 'abrir empresa', 'contador', 'plano'],
      matchMode: 'any',
      agentId,
      autoCreateDeal: true,
      initialStageId: 'st-novo',
      executionCount: 14,
      qualifiedCount: 9,
      updatedAtIso: nowIso,
      steps: [
        {
          id: 'step-welcome',
          type: 'menu_opcoes',
          title: 'Boas-vindas & Triagem Inicial',
          message:
            'Olá {{primeiro_nome}}! Seja bem-vindo(a) à {{empresa}}. Como podemos ajudar sua empresa hoje?\n\n1 - Abrir minha empresa (CNPJ)\n2 - Trocar de contabilidade / Reduzir impostos\n3 - Já sou cliente (Guias, boletos ou suporte)',
          options: [
            {
              id: 'opt-1',
              key: '1',
              label: 'Abrir minha empresa',
              keywords: ['abrir', 'cnpj', 'mei', 'nova empresa'],
              replyText: 'Excelente decisão, {{primeiro_nome}}! Vamos estruturar a abertura com a menor carga tributária legal.',
              nextStepId: 'step-coleta',
              targetStageId: 'st-atendimento',
              dealTitlePrefix: 'Abertura de CNPJ',
            },
            {
              id: 'opt-2',
              key: '2',
              label: 'Trocar de contabilidade',
              keywords: ['trocar', 'migrar', 'imposto', 'proposta', 'plano'],
              replyText: 'Perfeito! Nossa equipe faz toda a transição contábil sem dor de cabeça.',
              nextStepId: 'step-coleta',
              targetStageId: 'st-proposta',
              dealTitlePrefix: 'Migração Contábil',
            },
            {
              id: 'opt-3',
              key: '3',
              label: 'Já sou cliente / Suporte',
              keywords: ['cliente', 'suporte', 'boleto', 'guia', 'das'],
              replyText: 'Certo! Nosso atendimento inteligente já vai ajudar você agora mesmo.',
              nextStepId: 'step-ia',
              targetStageId: 'st-atendimento',
              dealTitlePrefix: 'Atendimento Cliente',
            },
          ],
        },
        {
          id: 'step-coleta',
          type: 'coleta_dados',
          title: 'Qualificação de Atividade & Faturamento',
          message:
            'Para montarmos o diagnóstico ideal, me diga rapidamente: qual o ramo de atividade e a estimativa de faturamento mensal?',
          collectFieldKey: 'perfil_empresa',
          collectFieldLabel: 'Atividade e Faturamento',
          nextStepId: 'step-crm',
        },
        {
          id: 'step-crm',
          type: 'acao_crm',
          title: 'Qualificar no Funil Kanban',
          targetStageId: 'st-proposta',
          dealPriority: 'alta',
          serviceTag: 'Simples Nacional',
          nextStepId: 'step-handoff',
        },
        {
          id: 'step-ia',
          type: 'resposta_ia',
          title: 'Atendimento com IA Treinada',
          aiPromptGuidance:
            'Responda à solicitação do cliente de forma direta usando a base de conhecimento da empresa e ofereça encaminhar para um especialista caso precise de emissão imediata.',
          nextStepId: 'step-handoff',
        },
        {
          id: 'step-handoff',
          type: 'transferir_humano',
          title: 'Encaminhar para Especialista',
          handoffDepartment: 'Consultoria Comercial',
          message:
            'Obrigado pelas informações, {{primeiro_nome}}! Já registrei tudo no seu atendimento e um especialista vai continuar com você aqui mesmo em instantes.',
        },
      ],
    }),
  },
  {
    id: 'saude_estetica',
    label: 'Clínicas, Saúde & Estética',
    shortLabel: 'Saúde & Estética',
    tagline: 'Agendamento de consultas, procedimentos, convênios e triagem humanizada 24h.',
    segmentLabel: 'Clínica de Saúde, Odontologia & Estética Avançada',
    defaultOfferSummary:
      'Consultas presenciais e online, avaliações estéticas, procedimentos especializados e acompanhamento de pacientes.',
    defaultWorkingHours: 'Segunda a Sábado, das 08h às 19h',
    defaultToneOfVoice: 'cordial_proximo',
    defaultSystemDirectives:
      'Atue como recepcionista e concierge da clínica. Seja acolhedor, objetivo e conduza o paciente para agendar uma avaliação ou consulta, informando endereço, horários e orientações gerais.',
    defaultRestrictions:
      'Nunca dê diagnósticos médicos, prescreva medicamentos ou substitua avaliação clínica presencial.',
    suggestedKeywords: ['agendar', 'consulta', 'horário', 'valor', 'convênio', 'avaliação', 'endereço', 'procedimento'],
    simulatorExamples: [
      'Oi! Gostaria de agendar uma consulta para esta semana.',
      'Vocês aceitam convênio ou só particular? Qual o valor?',
      'Quais procedimentos estéticos vocês fazem?',
    ],
    serviceTags: ['Consulta Inicial', 'Avaliação Estética', 'Retorno', 'Procedimento VIP', 'Convênio', 'Particular'],
    buildAutoResponderRules: (agentId, nowIso) => [
      {
        id: 'ar-saude-agenda',
        name: 'Agendamento de Consulta & Horários',
        enabled: true,
        keywords: ['agendar', 'consulta', 'horário', 'agenda', 'marcar', 'vaga'],
        matchMode: 'any',
        responseMode: 'ai_persona',
        agentId,
        aiGuidance:
          'Acolha o paciente, pergunte qual especialidade/procedimento deseja e se prefere período da manhã ou tarde para reservar o horário.',
        fixedReply:
          'Olá {nome}! Ficaremos felizes em agendar seu atendimento. Qual procedimento ou especialidade você procura e qual o melhor período (manhã ou tarde)?',
        cooldownMinutes: 10,
        triggerCount: 0,
        updatedAtIso: nowIso,
      },
      {
        id: 'ar-saude-valores',
        name: 'Valores, Convênios & Pagamento',
        enabled: true,
        keywords: ['valor', 'preço', 'convênio', 'plano de saúde', 'parcelamento'],
        matchMode: 'any',
        responseMode: 'ai_persona',
        agentId,
        aiGuidance:
          'Explique as condições de atendimento particular/convênio e convide para uma avaliação personalizada.',
        fixedReply:
          'Olá {nome}! Temos condições especiais e parcelamento facilitado. Me conte qual procedimento você tem interesse para eu passar todos os detalhes.',
        cooldownMinutes: 15,
        triggerCount: 0,
        updatedAtIso: nowIso,
      },
    ],
    buildFlagshipFlow: (agentId, nowIso) => ({
      id: 'flow-saude-agendamento',
      name: 'Recepção & Agendamento Inteligente (Clínica)',
      nicheId: 'saude_estetica',
      description:
        'Acolhe o paciente, identifica o procedimento desejado, coleta melhor turno e encaminha pronto para confirmação na agenda.',
      enabled: true,
      triggerType: 'qualquer_mensagem',
      triggerKeywords: ['oi', 'olá', 'agendar', 'consulta', 'avaliação', 'preço'],
      matchMode: 'any',
      agentId,
      autoCreateDeal: true,
      initialStageId: 'st-novo',
      executionCount: 0,
      qualifiedCount: 0,
      updatedAtIso: nowIso,
      steps: [
        {
          id: 'step-saude-menu',
          type: 'menu_opcoes',
          title: 'Boas-vindas da Clínica',
          message:
            'Olá {{primeiro_nome}}! Bem-vindo(a) à {{empresa}}. Como podemos cuidar de você hoje?\n\n1 - Agendar consulta ou avaliação\n2 - Valores, procedimentos e convênios\n3 - Remarcar horário ou falar com a recepção',
          options: [
            {
              id: 'opt-s1',
              key: '1',
              label: 'Agendar consulta / avaliação',
              keywords: ['agendar', 'marcar', 'consulta', 'avaliação', 'horário'],
              replyText: 'Que ótimo! Vamos encontrar o melhor horário para você.',
              nextStepId: 'step-saude-coleta',
              targetStageId: 'st-atendimento',
              dealTitlePrefix: 'Agendamento',
            },
            {
              id: 'opt-s2',
              key: '2',
              label: 'Valores e convênios',
              keywords: ['valor', 'preço', 'convênio', 'procedimento'],
              replyText: 'Claro! Vou te passar as informações com carinho.',
              nextStepId: 'step-saude-ia',
              targetStageId: 'st-atendimento',
              dealTitlePrefix: 'Consulta Valores',
            },
            {
              id: 'opt-s3',
              key: '3',
              label: 'Remarcar / Recepção',
              keywords: ['remarcar', 'recepção', 'cancelar', 'atendente'],
              replyText: 'Sem problemas! Já estou avisando nossa recepção.',
              nextStepId: 'step-saude-handoff',
              targetStageId: 'st-atendimento',
              handoffToHuman: true,
            },
          ],
        },
        {
          id: 'step-saude-coleta',
          type: 'coleta_dados',
          title: 'Coletar Especialidade & Turno Preferido',
          message:
            'Qual procedimento ou especialidade você deseja e qual o melhor dia/período (manhã ou tarde)?',
          collectFieldKey: 'preferencia_agenda',
          collectFieldLabel: 'Procedimento e Turno',
          nextStepId: 'step-saude-crm',
        },
        {
          id: 'step-saude-crm',
          type: 'acao_crm',
          title: 'Registrar Lead para Confirmação',
          targetStageId: 'st-proposta',
          dealPriority: 'alta',
          serviceTag: 'Avaliação Estética',
          nextStepId: 'step-saude-handoff',
        },
        {
          id: 'step-saude-ia',
          type: 'resposta_ia',
          title: 'Esclarecer Dúvidas com IA',
          aiPromptGuidance:
            'Explique os diferenciais dos procedimentos da clínica de forma acolhedora e convide o paciente para agendar uma avaliação.',
          nextStepId: 'step-saude-handoff',
        },
        {
          id: 'step-saude-handoff',
          type: 'transferir_humano',
          title: 'Confirmar na Recepção',
          handoffDepartment: 'Recepção & Agenda',
          message:
            'Perfeito, {{primeiro_nome}}! Nossa recepção já recebeu sua preferência e confirmará seu horário exato em poucos minutos.',
        },
      ],
    }),
  },
  {
    id: 'imobiliaria',
    label: 'Imobiliária & Corretores',
    shortLabel: 'Imobiliária',
    tagline: 'Qualificação de comprador/locatário, faixa de valor, bairro e agendamento de visita.',
    segmentLabel: 'Imobiliária, Incorporação & Corretagem de Alto Padrão',
    defaultOfferSummary:
      'Venda e locação de imóveis residenciais e comerciais, lançamentos na planta e assessoria de financiamento imobiliário.',
    defaultWorkingHours: 'Segunda a Sábado, das 08h30 às 18h30',
    defaultToneOfVoice: 'comercial_objetivo',
    defaultSystemDirectives:
      'Atue como consultor imobiliário consultivo. Descubra rapidamente se o lead quer comprar ou alugar, região desejada, tipologia e faixa de investimento, conduzindo para agendamento de visita.',
    defaultRestrictions:
      'Não prometa aprovação automática de crédito bancário nem disponibilidade sem checagem atualizada da tabela.',
    suggestedKeywords: ['comprar', 'alugar', 'visita', 'apartamento', 'casa', 'financiamento', 'lançamento', 'valor'],
    simulatorExamples: [
      'Vi um apartamento de 2 quartos no anúncio e quero saber o valor.',
      'Quero agendar uma visita neste sábado.',
      'Como funciona o financiamento e entrada?',
    ],
    serviceTags: ['Compra Residencial', 'Locação', 'Lançamento', 'Alto Padrão', 'Comercial', 'Financiamento'],
    buildAutoResponderRules: (agentId, nowIso) => [
      {
        id: 'ar-imob-visita',
        name: 'Agendamento de Visita ao Imóvel',
        enabled: true,
        keywords: ['visita', 'visitar', 'conhecer', 'decorado', 'ver imóvel'],
        matchMode: 'any',
        responseMode: 'ai_persona',
        agentId,
        aiGuidance:
          'Demonstre entusiasmo, confirme qual imóvel/empreendimento interessou e pergunte o melhor dia e horário para a visita com o corretor.',
        fixedReply:
          'Olá {nome}! Podemos agendar sua visita ainda esta semana. Qual imóvel despertou seu interesse e qual o melhor dia para você?',
        cooldownMinutes: 10,
        triggerCount: 0,
        updatedAtIso: nowIso,
      },
      {
        id: 'ar-imob-financiamento',
        name: 'Simulação de Financiamento & Entrada',
        enabled: true,
        keywords: ['financiamento', 'entrada', 'fgts', 'parcela', 'simulação'],
        matchMode: 'any',
        responseMode: 'ai_persona',
        agentId,
        aiGuidance:
          'Explique que fazemos simulação completa com os principais bancos e uso de FGTS, pedindo faixa de valor do imóvel para preparar a estimativa.',
        fixedReply:
          'Olá {nome}! Fazemos a simulação de financiamento e uso de FGTS sem compromisso. Qual a faixa de valor do imóvel que você busca?',
        cooldownMinutes: 15,
        triggerCount: 0,
        updatedAtIso: nowIso,
      },
    ],
    buildFlagshipFlow: (agentId, nowIso) => ({
      id: 'flow-imobiliaria-qualificacao',
      name: 'Qualificação de Leads Imobiliários & Visita',
      nicheId: 'imobiliaria',
      description:
        'Filtra interesse (Compra, Locação ou Lançamento), capta região e faixa de valor e envia o lead quente direto ao corretor.',
      enabled: true,
      triggerType: 'qualquer_mensagem',
      triggerKeywords: ['oi', 'olá', 'imóvel', 'apartamento', 'casa', 'visita', 'alugar', 'comprar'],
      matchMode: 'any',
      agentId,
      autoCreateDeal: true,
      initialStageId: 'st-novo',
      executionCount: 0,
      qualifiedCount: 0,
      updatedAtIso: nowIso,
      steps: [
        {
          id: 'step-imob-menu',
          type: 'menu_opcoes',
          title: 'Qualificação Inicial do Imóvel',
          message:
            'Olá {{primeiro_nome}}! Bem-vindo(a) à {{empresa}}. O que você está buscando hoje?\n\n1 - Comprar imóvel pronto ou lançamento\n2 - Alugar imóvel residencial ou comercial\n3 - Anunciar meu imóvel ou falar com corretor',
          options: [
            {
              id: 'opt-i1',
              key: '1',
              label: 'Comprar imóvel',
              keywords: ['comprar', 'compra', 'lançamento', 'financiamento', 'adquirir'],
              replyText: 'Ótimo! Temos excelentes oportunidades prontas e na planta.',
              nextStepId: 'step-imob-coleta',
              targetStageId: 'st-atendimento',
              dealTitlePrefix: 'Compra de Imóvel',
            },
            {
              id: 'opt-i2',
              key: '2',
              label: 'Alugar imóvel',
              keywords: ['alugar', 'locação', 'aluguel'],
              replyText: 'Perfeito! Vamos selecionar as melhores opções para locação.',
              nextStepId: 'step-imob-coleta',
              targetStageId: 'st-atendimento',
              dealTitlePrefix: 'Locação',
            },
            {
              id: 'opt-i3',
              key: '3',
              label: 'Anunciar / Corretor',
              keywords: ['anunciar', 'vender', 'corretor', 'proprietário'],
              replyText: 'Excelente! Um corretor especialista vai atender você agora.',
              nextStepId: 'step-imob-handoff',
              targetStageId: 'st-proposta',
              handoffToHuman: true,
            },
          ],
        },
        {
          id: 'step-imob-coleta',
          type: 'coleta_dados',
          title: 'Bairro, Quartos & Faixa de Valor',
          message:
            'Para eu filtrar opções certeiras: qual bairro/região você prefere, quantos quartos e qual a faixa de valor aproximada?',
          collectFieldKey: 'perfil_imovel',
          collectFieldLabel: 'Região e Faixa de Valor',
          nextStepId: 'step-imob-crm',
        },
        {
          id: 'step-imob-crm',
          type: 'acao_crm',
          title: 'Criar Oportunidade Prioritária no Funil',
          targetStageId: 'st-proposta',
          dealPriority: 'alta',
          serviceTag: 'Compra Residencial',
          nextStepId: 'step-imob-handoff',
        },
        {
          id: 'step-imob-handoff',
          type: 'transferir_humano',
          title: 'Conectar ao Corretor',
          handoffDepartment: 'Equipe de Corretores',
          message:
            'Show, {{primeiro_nome}}! Já separei seu perfil e nosso corretor vai te enviar as melhores opções com fotos e horários de visita agora mesmo.',
        },
      ],
    }),
  },
  {
    id: 'advocacia',
    label: 'Advocacia & Jurídico',
    shortLabel: 'Advocacia',
    tagline: 'Triagem de áreas do Direito, coleta de resumo do caso e agendamento de consulta jurídica.',
    segmentLabel: 'Escritório de Advocacia & Consultoria Jurídica',
    defaultOfferSummary:
      'Atuação consultiva e contenciosa nas áreas Trabalhista, Cível, Empresarial, Previdenciário e Direito de Família.',
    defaultWorkingHours: 'Segunda a Sexta, das 08h30 às 18h',
    defaultToneOfVoice: 'consultivo_executivo',
    defaultSystemDirectives:
      'Atue como assistente de triagem jurídica com postura ética, sigilosa e acolhedora. Identifique a área do caso e conduza para agendamento de análise com o advogado responsável.',
    defaultRestrictions:
      'Respeite o Código de Ética da OAB: nunca prometa ganho de causa nem emita parecer jurídico definitivo antes da análise formal.',
    suggestedKeywords: ['advogado', 'processo', 'trabalhista', 'previdenciário', 'aposentadoria', 'contrato', 'consulta', 'urgente'],
    simulatorExamples: [
      'Preciso falar com um advogado sobre uma questão trabalhista.',
      'Como funciona a consulta inicial e análise do caso?',
      'Quero saber o andamento do meu processo.',
    ],
    serviceTags: ['Trabalhista', 'Empresarial', 'Cível & Contratos', 'Previdenciário', 'Família', 'Consultivo'],
    buildAutoResponderRules: (agentId, nowIso) => [
      {
        id: 'ar-adv-consulta',
        name: 'Triagem de Novo Caso & Consulta Jurídica',
        enabled: true,
        keywords: ['advogado', 'consulta', 'caso', 'trabalhista', 'divórcio', 'aposentadoria'],
        matchMode: 'any',
        responseMode: 'ai_persona',
        agentId,
        aiGuidance:
          'Acolha com discrição e profissionalismo, peça um breve resumo da situação e informe que a equipe agendará a análise jurídica.',
        fixedReply:
          'Olá {nome}! Nosso escritório atende com total sigilo. Pode nos contar brevemente qual o assunto para direcionarmos ao advogado especialista?',
        cooldownMinutes: 15,
        triggerCount: 0,
        updatedAtIso: nowIso,
      },
      {
        id: 'ar-adv-processo',
        name: 'Andamento de Processo (Clientes)',
        enabled: true,
        keywords: ['processo', 'andamento', 'audiência', 'número do processo'],
        matchMode: 'any',
        responseMode: 'ai_persona',
        agentId,
        aiGuidance:
          'Solicite o nome completo ou CPF/CNPJ do titular para que o setor jurídico consulte a última movimentação atualizada.',
        fixedReply:
          'Olá {nome}! Para consultar o andamento do seu processo, informe por favor seu nome completo ou CPF/CNPJ.',
        cooldownMinutes: 15,
        triggerCount: 0,
        updatedAtIso: nowIso,
      },
    ],
    buildFlagshipFlow: (agentId, nowIso) => ({
      id: 'flow-advocacia-triagem',
      name: 'Triagem Jurídica Estratégica (OAB)',
      nicheId: 'advocacia',
      description:
        'Classifica a área do Direito, coleta breve relato sigiloso do lead e organiza o caso no Funil para o advogado.',
      enabled: true,
      triggerType: 'qualquer_mensagem',
      triggerKeywords: ['oi', 'olá', 'advogado', 'jurídico', 'processo', 'consulta'],
      matchMode: 'any',
      agentId,
      autoCreateDeal: true,
      initialStageId: 'st-novo',
      executionCount: 0,
      qualifiedCount: 0,
      updatedAtIso: nowIso,
      steps: [
        {
          id: 'step-adv-menu',
          type: 'menu_opcoes',
          title: 'Recepção Jurídica Sigilosa',
          message:
            'Olá {{primeiro_nome}}! Bem-vindo(a) à {{empresa}}. Seu atendimento é 100% sigiloso. Qual área melhor descreve sua necessidade?\n\n1 - Direito Trabalhista ou Previdenciário\n2 - Direito Empresarial, Contratos ou Cível\n3 - Já sou cliente (Andamento de processo)',
          options: [
            {
              id: 'opt-a1',
              key: '1',
              label: 'Trabalhista / Previdenciário',
              keywords: ['trabalhista', 'demissão', 'inss', 'aposentadoria', 'previdenciário'],
              replyText: 'Entendido. Vamos fazer uma breve triagem para o advogado especialista.',
              nextStepId: 'step-adv-coleta',
              targetStageId: 'st-atendimento',
              dealTitlePrefix: 'Caso Trabalhista/Prev',
            },
            {
              id: 'opt-a2',
              key: '2',
              label: 'Empresarial / Cível',
              keywords: ['empresarial', 'contrato', 'cível', 'família', 'cobrança'],
              replyText: 'Perfeito! Nossa equipe consultiva e cível pode ajudar.',
              nextStepId: 'step-adv-coleta',
              targetStageId: 'st-atendimento',
              dealTitlePrefix: 'Demanda Cível/Empresarial',
            },
            {
              id: 'opt-a3',
              key: '3',
              label: 'Andamento de processo',
              keywords: ['processo', 'andamento', 'cliente'],
              replyText: 'Certo! Informe seu nome completo ou CPF que vamos verificar agora.',
              nextStepId: 'step-adv-handoff',
              targetStageId: 'st-atendimento',
              handoffToHuman: true,
            },
          ],
        },
        {
          id: 'step-adv-coleta',
          type: 'coleta_dados',
          title: 'Resumo Breve da Situação',
          message:
            'Conte em poucas palavras o que aconteceu e se existe algum prazo ou audiência próxima:',
          collectFieldKey: 'resumo_caso',
          collectFieldLabel: 'Resumo do Caso',
          nextStepId: 'step-adv-crm',
        },
        {
          id: 'step-adv-crm',
          type: 'acao_crm',
          title: 'Encaminhar Caso ao Funil Jurídico',
          targetStageId: 'st-proposta',
          dealPriority: 'alta',
          serviceTag: 'Consultivo',
          nextStepId: 'step-adv-handoff',
        },
        {
          id: 'step-adv-handoff',
          type: 'transferir_humano',
          title: 'Direcionar ao Advogado',
          handoffDepartment: 'Coordenação Jurídica',
          message:
            'Obrigado, {{primeiro_nome}}. Registrei seu relato com total sigilo e nossa equipe jurídica retornará em breve para agendar sua análise.',
        },
      ],
    }),
  },
  {
    id: 'ecommerce_varejo',
    label: 'E-commerce, Lojas & Varejo',
    shortLabel: 'E-commerce & Loja',
    tagline: 'Catálogo de produtos, cálculo de frete, rastreio de pedidos, trocas e fechamento no Pix.',
    segmentLabel: 'Comércio Varejista & Loja Online',
    defaultOfferSummary:
      'Venda direta via WhatsApp e loja online com catálogo atualizado, envio rápido para todo o Brasil e suporte pós-venda.',
    defaultWorkingHours: 'Segunda a Sábado, das 09h às 20h',
    defaultToneOfVoice: 'cordial_proximo',
    defaultSystemDirectives:
      'Atue como vendedor consultivo ágil. Ajude o cliente a escolher o produto ideal, tire dúvidas sobre tamanhos/estoque/frete e incentive o fechamento rápido com link de pagamento ou Pix.',
    defaultRestrictions:
      'Não confirme estoque limitado sem verificação e informe sempre prazos estimados de entrega.',
    suggestedKeywords: ['preço', 'catálogo', 'frete', 'pedido', 'rastreio', 'troca', 'pix', 'estoque'],
    simulatorExamples: [
      'Oi! Quero ver o catálogo e saber o valor do frete pro meu CEP.',
      'Onde está meu pedido? Preciso do código de rastreio.',
      'Vocês dão desconto pagando no Pix?',
    ],
    serviceTags: ['Venda Direta', 'Pedido Atacado', 'Catálogo VIP', 'Pós-Venda / Troca', 'Carrinho Recuperado'],
    buildAutoResponderRules: (agentId, nowIso) => [
      {
        id: 'ar-ecom-catalogo',
        name: 'Catálogo, Preços & Frete',
        enabled: true,
        keywords: ['catálogo', 'preço', 'valor', 'frete', 'estoque', 'comprar'],
        matchMode: 'any',
        responseMode: 'ai_persona',
        agentId,
        aiGuidance:
          'Responda com energia e clareza, pergunte qual produto ou categoria o cliente procura e solicite o CEP para calcular o frete.',
        fixedReply:
          'Olá {nome}! Qual produto você está procurando hoje? Me envie também seu CEP que já calculo o frete e prazo de entrega!',
        cooldownMinutes: 5,
        triggerCount: 0,
        updatedAtIso: nowIso,
      },
      {
        id: 'ar-ecom-rastreio',
        name: 'Rastreio de Pedido & Trocas',
        enabled: true,
        keywords: ['pedido', 'rastreio', 'entrega', 'troca', 'garantia', 'codigo'],
        matchMode: 'any',
        responseMode: 'ai_persona',
        agentId,
        aiGuidance:
          'Peça o número do pedido ou CPF do comprador para localizar imediatamente o rastreio ou iniciar o suporte de troca.',
        fixedReply:
          'Olá {nome}! Para consultar seu pedido ou agilizar uma troca, me informe por favor o número do pedido ou seu CPF.',
        cooldownMinutes: 10,
        triggerCount: 0,
        updatedAtIso: nowIso,
      },
    ],
    buildFlagshipFlow: (agentId, nowIso) => ({
      id: 'flow-ecommerce-vendas',
      name: 'Atendimento & Conversão de Vendas (Loja)',
      nicheId: 'ecommerce_varejo',
      description:
        'Direciona rapidamente quem quer comprar, rastrear pedido ou comprar no atacado, elevando a taxa de fechamento no WhatsApp.',
      enabled: true,
      triggerType: 'qualquer_mensagem',
      triggerKeywords: ['oi', 'olá', 'comprar', 'preço', 'catálogo', 'pedido', 'frete'],
      matchMode: 'any',
      agentId,
      autoCreateDeal: true,
      initialStageId: 'st-novo',
      executionCount: 0,
      qualifiedCount: 0,
      updatedAtIso: nowIso,
      steps: [
        {
          id: 'step-ec-menu',
          type: 'menu_opcoes',
          title: 'Vitrine Rápida WhatsApp',
          message:
            'Oi {{primeiro_nome}}! Que bom ter você na {{empresa}}! Como posso ajudar hoje?\n\n1 - Quero comprar / Ver catálogo e preços\n2 - Rastrear meu pedido ou solicitar troca\n3 - Compras no atacado / Revenda',
          options: [
            {
              id: 'opt-e1',
              key: '1',
              label: 'Comprar / Catálogo',
              keywords: ['comprar', 'catálogo', 'preço', 'produto', 'promoção'],
              replyText: 'Perfeito! Vamos encontrar exatamente o que você procura.',
              nextStepId: 'step-ec-coleta',
              targetStageId: 'st-atendimento',
              dealTitlePrefix: 'Venda WhatsApp',
            },
            {
              id: 'opt-e2',
              key: '2',
              label: 'Rastrear pedido / Troca',
              keywords: ['pedido', 'rastreio', 'entrega', 'troca'],
              replyText: 'Claro! Vamos localizar seu pedido rapidinho.',
              nextStepId: 'step-ec-ia',
              targetStageId: 'st-atendimento',
              dealTitlePrefix: 'Suporte Pós-Venda',
            },
            {
              id: 'opt-e3',
              key: '3',
              label: 'Atacado / Revenda',
              keywords: ['atacado', 'revenda', 'quantidade', 'lojista'],
              replyText: 'Excelente! Temos tabela especial para atacado.',
              nextStepId: 'step-ec-coleta',
              targetStageId: 'st-proposta',
              dealTitlePrefix: 'Pedido Atacado',
            },
          ],
        },
        {
          id: 'step-ec-coleta',
          type: 'coleta_dados',
          title: 'Produto Desejado & CEP',
          message:
            'Qual item (ou modelo/tamanho) você deseja e qual seu CEP para já calcularmos o envio?',
          collectFieldKey: 'item_e_cep',
          collectFieldLabel: 'Produto e CEP',
          nextStepId: 'step-ec-crm',
        },
        {
          id: 'step-ec-crm',
          type: 'acao_crm',
          title: 'Mover Pedido para Proposta/Checkout',
          targetStageId: 'st-proposta',
          dealPriority: 'alta',
          serviceTag: 'Venda Direta',
          nextStepId: 'step-ec-handoff',
        },
        {
          id: 'step-ec-ia',
          type: 'resposta_ia',
          title: 'Atendimento Automático com IA',
          aiPromptGuidance:
            'Peça o número do pedido ou ajude o cliente com dúvidas sobre prazo, frete e trocas de forma simpática.',
          nextStepId: 'step-ec-handoff',
        },
        {
          id: 'step-ec-handoff',
          type: 'transferir_humano',
          title: 'Finalizar com Vendedor',
          handoffDepartment: 'Vendas Online',
          message:
            'Anotado, {{primeiro_nome}}! Um consultor de vendas já vai te responder com fotos, valor final e link de pagamento.',
        },
      ],
    }),
  },
  {
    id: 'educacao',
    label: 'Educação, Cursos & Mentorias',
    shortLabel: 'Educação',
    tagline: 'Matrículas, grade curricular, bolsas/condições e qualificação de alunos para mentorias.',
    segmentLabel: 'Escola, Infoprodutos, Cursos & Mentorias',
    defaultOfferSummary:
      'Cursos presenciais e online, programas de mentoria, pós-graduação e treinamentos corporativos com certificado.',
    defaultWorkingHours: 'Segunda a Sexta, das 08h às 20h',
    defaultToneOfVoice: 'cordial_proximo',
    defaultSystemDirectives:
      'Atue como consultor educacional. Entenda o objetivo de carreira do interessado, apresente a transformação do curso/mentoria e conduza para inscrição ou aula experimental.',
    defaultRestrictions:
      'Não prometa bolsas fora da campanha vigente nem certificação sem conclusão da carga horária.',
    suggestedKeywords: ['matrícula', 'curso', 'mentoria', 'valor', 'certificado', 'turma', 'bolsa', 'inscrição'],
    simulatorExamples: [
      'Quando abre a próxima turma e qual o investimento?',
      'O curso tem certificado reconhecido?',
      'Quero saber como funciona a mentoria individual.',
    ],
    serviceTags: ['Matrícula Curso', 'Mentoria VIP', 'Treinamento In-Company', 'Aula Experimental', 'Renovação'],
    buildAutoResponderRules: (agentId, nowIso) => [
      {
        id: 'ar-edu-matricula',
        name: 'Inscrições, Turmas & Investimento',
        enabled: true,
        keywords: ['matrícula', 'inscrição', 'turma', 'curso', 'valor', 'mentoria'],
        matchMode: 'any',
        responseMode: 'ai_persona',
        agentId,
        aiGuidance:
          'Apresente os benefícios da formação, pergunte qual curso ou objetivo o aluno busca e ofereça condições especiais da turma atual.',
        fixedReply:
          'Olá {nome}! Que legal seu interesse em evoluir com a gente. Qual curso ou mentoria você gostaria de conhecer melhor?',
        cooldownMinutes: 10,
        triggerCount: 0,
        updatedAtIso: nowIso,
      },
    ],
    buildFlagshipFlow: (agentId, nowIso) => ({
      id: 'flow-educacao-matriculas',
      name: 'Captação & Matrícula de Alunos',
      nicheId: 'educacao',
      description:
        'Recebe interessados em cursos ou mentorias, identifica nível atual e gera oportunidade pronta para matrícula.',
      enabled: true,
      triggerType: 'qualquer_mensagem',
      triggerKeywords: ['oi', 'olá', 'curso', 'mentoria', 'matrícula', 'turma'],
      matchMode: 'any',
      agentId,
      autoCreateDeal: true,
      initialStageId: 'st-novo',
      executionCount: 0,
      qualifiedCount: 0,
      updatedAtIso: nowIso,
      steps: [
        {
          id: 'step-edu-menu',
          type: 'menu_opcoes',
          title: 'Boas-vindas Educacional',
          message:
            'Olá {{primeiro_nome}}! Que alegria receber seu contato na {{empresa}}. Como podemos impulsionar seus resultados?\n\n1 - Conhecer cursos e próximas turmas\n2 - Aplicar para mentoria / treinamento\n3 - Já sou aluno (Suporte e acesso)',
          options: [
            {
              id: 'opt-ed1',
              key: '1',
              label: 'Cursos e turmas',
              keywords: ['curso', 'turma', 'matrícula', 'inscrição'],
              replyText: 'Maravilha! Vamos indicar a formação perfeita para seu momento.',
              nextStepId: 'step-edu-coleta',
              targetStageId: 'st-atendimento',
              dealTitlePrefix: 'Matrícula Curso',
            },
            {
              id: 'opt-ed2',
              key: '2',
              label: 'Mentoria / Treinamento',
              keywords: ['mentoria', 'treinamento', 'empresa', 'vip'],
              replyText: 'Excelente! Nossa mentoria acelera resultados com acompanhamento próximo.',
              nextStepId: 'step-edu-coleta',
              targetStageId: 'st-proposta',
              dealTitlePrefix: 'Aplicação Mentoria',
            },
            {
              id: 'opt-ed3',
              key: '3',
              label: 'Suporte ao aluno',
              keywords: ['aluno', 'acesso', 'senha', 'suporte', 'certificado'],
              replyText: 'Certo! Nosso suporte já vai te ajudar com seu acesso.',
              nextStepId: 'step-edu-handoff',
              targetStageId: 'st-atendimento',
              handoffToHuman: true,
            },
          ],
        },
        {
          id: 'step-edu-coleta',
          type: 'coleta_dados',
          title: 'Objetivo Principal do Aluno',
          message: 'Qual o seu principal objetivo hoje com o curso ou mentoria?',
          collectFieldKey: 'objetivo_aluno',
          collectFieldLabel: 'Objetivo do Aluno',
          nextStepId: 'step-edu-crm',
        },
        {
          id: 'step-edu-crm',
          type: 'acao_crm',
          title: 'Qualificar no Funil de Matrículas',
          targetStageId: 'st-proposta',
          dealPriority: 'alta',
          serviceTag: 'Matrícula Curso',
          nextStepId: 'step-edu-handoff',
        },
        {
          id: 'step-edu-handoff',
          type: 'transferir_humano',
          title: 'Falar com Consultor de Matrículas',
          handoffDepartment: 'Consultoria Educacional',
          message:
            'Perfeito, {{primeiro_nome}}! Já encaminhei seu perfil ao nosso consultor para enviar a grade completa e condição especial de matrícula.',
        },
      ],
    }),
  },
  {
    id: 'automotivo',
    label: 'Automotivo, Oficinas & Veículos',
    shortLabel: 'Automotivo',
    tagline: 'Orçamento de revisão/serviços, estoque de veículos, test-drive e agendamento de oficina.',
    segmentLabel: 'Centro Automotivo, Estética Veicular & Revenda',
    defaultOfferSummary:
      'Revisão preventiva, estética automotiva, venda e troca de seminovos com garantia e financiamento facilitado.',
    defaultWorkingHours: 'Segunda a Sábado, das 08h às 18h',
    defaultToneOfVoice: 'comercial_objetivo',
    defaultSystemDirectives:
      'Atue como consultor técnico automotivo. Solicite marca, modelo e ano do veículo (ou carro de interesse) para agilizar orçamento, avaliação de troca ou agendamento.',
    defaultRestrictions:
      'Não feche diagnóstico mecânico definitivo ou avaliação de troca sem inspeção presencial.',
    suggestedKeywords: ['revisão', 'orçamento', 'veículo', 'troca', 'agendar', 'financiamento', 'estética', 'polimento'],
    simulatorExamples: [
      'Quanto custa a revisão completa de um Corolla 2021?',
      'Vocês aceitam meu carro usado na troca?',
      'Quero agendar higienização e polimento técnico.',
    ],
    serviceTags: ['Revisão & Mecânica', 'Estética Automotiva', 'Compra / Troca', 'Avaliação Usado', 'Frota'],
    buildAutoResponderRules: (agentId, nowIso) => [
      {
        id: 'ar-auto-orcamento',
        name: 'Orçamento de Serviço & Revisão',
        enabled: true,
        keywords: ['revisão', 'orçamento', 'mecânica', 'polimento', 'estética', 'valor'],
        matchMode: 'any',
        responseMode: 'ai_persona',
        agentId,
        aiGuidance:
          'Peça o modelo, ano do veículo e o serviço desejado para montar o orçamento rápido e agendar a entrega.',
        fixedReply:
          'Olá {nome}! Para passar o orçamento certinho, me informe o modelo e ano do veículo e qual serviço você precisa.',
        cooldownMinutes: 10,
        triggerCount: 0,
        updatedAtIso: nowIso,
      },
    ],
    buildFlagshipFlow: (agentId, nowIso) => ({
      id: 'flow-automotivo-principal',
      name: 'Orçamento Automotivo & Agendamento Rápido',
      nicheId: 'automotivo',
      description:
        'Captura modelo/ano do veículo, identifica serviço ou compra/troca e envia direto para o consultor técnico.',
      enabled: true,
      triggerType: 'qualquer_mensagem',
      triggerKeywords: ['oi', 'olá', 'orçamento', 'revisão', 'carro', 'veículo', 'agendar'],
      matchMode: 'any',
      agentId,
      autoCreateDeal: true,
      initialStageId: 'st-novo',
      executionCount: 0,
      qualifiedCount: 0,
      updatedAtIso: nowIso,
      steps: [
        {
          id: 'step-auto-menu',
          type: 'menu_opcoes',
          title: 'Triagem Automotiva',
          message:
            'Olá {{primeiro_nome}}! Bem-vindo(a) à {{empresa}}. O que precisa para o seu veículo hoje?\n\n1 - Orçamento de revisão, manutenção ou estética\n2 - Comprar, financiar ou avaliar veículo na troca\n3 - Status do meu veículo em atendimento',
          options: [
            {
              id: 'opt-au1',
              key: '1',
              label: 'Serviço / Orçamento',
              keywords: ['revisão', 'manutenção', 'estética', 'orçamento'],
              replyText: 'Perfeito! Vamos agilizar seu orçamento técnico.',
              nextStepId: 'step-auto-coleta',
              targetStageId: 'st-atendimento',
              dealTitlePrefix: 'Orçamento Serviço',
            },
            {
              id: 'opt-au2',
              key: '2',
              label: 'Compra / Troca',
              keywords: ['comprar', 'troca', 'carro', 'veículo', 'financiar'],
              replyText: 'Ótimo! Nossa equipe comercial vai te mostrar as melhores opções.',
              nextStepId: 'step-auto-coleta',
              targetStageId: 'st-proposta',
              dealTitlePrefix: 'Negociação Veículo',
            },
            {
              id: 'opt-au3',
              key: '3',
              label: 'Status do veículo',
              keywords: ['status', 'pronto', 'oficina'],
              replyText: 'Vou chamar o consultor para te atualizar agora mesmo.',
              nextStepId: 'step-auto-handoff',
              targetStageId: 'st-atendimento',
              handoffToHuman: true,
            },
          ],
        },
        {
          id: 'step-auto-coleta',
          type: 'coleta_dados',
          title: 'Modelo, Ano & Serviço',
          message: 'Me informe por favor o modelo/ano do veículo e o que você busca:',
          collectFieldKey: 'veiculo_info',
          collectFieldLabel: 'Veículo e Demanda',
          nextStepId: 'step-auto-crm',
        },
        {
          id: 'step-auto-crm',
          type: 'acao_crm',
          title: 'Criar Card no Funil Comercial',
          targetStageId: 'st-proposta',
          dealPriority: 'alta',
          serviceTag: 'Revisão & Mecânica',
          nextStepId: 'step-auto-handoff',
        },
        {
          id: 'step-auto-handoff',
          type: 'transferir_humano',
          title: 'Conectar ao Consultor',
          handoffDepartment: 'Consultoria Automotiva',
          message:
            'Show, {{primeiro_nome}}! Já passei os dados do veículo para nosso consultor enviar o orçamento e disponibilidade.',
        },
      ],
    }),
  },
  {
    id: 'servicos_agencia',
    label: 'Agências, SaaS & Serviços B2B',
    shortLabel: 'Serviços & B2B',
    tagline: 'Qualificação SDR, levantamento de escopo, agendamento de reunião e envio de proposta.',
    segmentLabel: 'Agência Digital, Software & Prestação de Serviços B2B',
    defaultOfferSummary:
      'Projetos sob medida, gestão de tráfego, tecnologia, consultoria estratégica e planos recorrentes B2B.',
    defaultWorkingHours: 'Segunda a Sexta, das 09h às 18h',
    defaultToneOfVoice: 'comercial_objetivo',
    defaultSystemDirectives:
      'Atue como SDR consultivo B2B. Qualifique dor principal, porte da empresa e urgência do projeto, conduzindo para uma reunião rápida de diagnóstico ou proposta.',
    defaultRestrictions:
      'Não prometa prazos fechados de entrega sem validar o escopo técnico com o time.',
    suggestedKeywords: ['orçamento', 'proposta', 'reunião', 'serviço', 'site', 'marketing', 'projeto', 'suporte'],
    simulatorExamples: [
      'Olá, quero um orçamento para um projeto na minha empresa.',
      'Podemos agendar uma reunião rápida esta semana?',
      'Como funcionam os planos mensais de vocês?',
    ],
    serviceTags: ['Projeto Pontual', 'Fee Mensal (MRR)', 'Consultoria', 'Implementação', 'Suporte Enterprise'],
    buildAutoResponderRules: (agentId, nowIso) => [
      {
        id: 'ar-b2b-proposta',
        name: 'Pedido de Proposta & Reunião',
        enabled: true,
        keywords: ['orçamento', 'proposta', 'reunião', 'valor', 'projeto', 'contratar'],
        matchMode: 'any',
        responseMode: 'ai_persona',
        agentId,
        aiGuidance:
          'Agradeça o contato, pergunte qual o principal objetivo da empresa e sugira agendar uma call de 15 minutos para apresentar uma proposta.',
        fixedReply:
          'Olá {nome}! Será um prazer montar uma proposta para sua empresa. Qual o principal objetivo do projeto que vocês têm em mente?',
        cooldownMinutes: 10,
        triggerCount: 0,
        updatedAtIso: nowIso,
      },
    ],
    buildFlagshipFlow: (agentId, nowIso) => ({
      id: 'flow-b2b-sdr',
      name: 'Pré-Vendas SDR & Diagnóstico B2B',
      nicheId: 'servicos_agencia',
      description:
        'Qualifica leads B2B no primeiro contato, capta necessidade e urgência e já abre oportunidade pronta no Kanban.',
      enabled: true,
      triggerType: 'qualquer_mensagem',
      triggerKeywords: ['oi', 'olá', 'orçamento', 'proposta', 'reunião', 'projeto'],
      matchMode: 'any',
      agentId,
      autoCreateDeal: true,
      initialStageId: 'st-novo',
      executionCount: 0,
      qualifiedCount: 0,
      updatedAtIso: nowIso,
      steps: [
        {
          id: 'step-b2b-menu',
          type: 'menu_opcoes',
          title: 'Recepção Comercial SDR',
          message:
            'Olá {{primeiro_nome}}! Obrigado por chamar a {{empresa}}. Como podemos acelerar seu negócio hoje?\n\n1 - Solicitar orçamento ou proposta\n2 - Agendar reunião de diagnóstico\n3 - Falar com suporte / financeiro',
          options: [
            {
              id: 'opt-b1',
              key: '1',
              label: 'Solicitar orçamento',
              keywords: ['orçamento', 'proposta', 'preço', 'valor'],
              replyText: 'Excelente! Vamos entender rapidinho seu cenário para enviar uma proposta precisa.',
              nextStepId: 'step-b2b-coleta',
              targetStageId: 'st-atendimento',
              dealTitlePrefix: 'Proposta B2B',
            },
            {
              id: 'opt-b2',
              key: '2',
              label: 'Agendar diagnóstico',
              keywords: ['reunião', 'call', 'diagnóstico', 'agendar'],
              replyText: 'Ótimo! Uma conversa rápida de 15 min economiza muito tempo.',
              nextStepId: 'step-b2b-coleta',
              targetStageId: 'st-proposta',
              dealTitlePrefix: 'Reunião Diagnóstico',
            },
            {
              id: 'opt-b3',
              key: '3',
              label: 'Suporte / Financeiro',
              keywords: ['suporte', 'financeiro', 'boleto', 'ajuda'],
              replyText: 'Certo! Já estou direcionando para o time de atendimento.',
              nextStepId: 'step-b2b-handoff',
              targetStageId: 'st-atendimento',
              handoffToHuman: true,
            },
          ],
        },
        {
          id: 'step-b2b-coleta',
          type: 'coleta_dados',
          title: 'Escopo & Urgência do Projeto',
          message: 'Qual o nome da sua empresa e o principal resultado que deseja alcançar nos próximos 90 dias?',
          collectFieldKey: 'escopo_b2b',
          collectFieldLabel: 'Empresa e Objetivo',
          nextStepId: 'step-b2b-crm',
        },
        {
          id: 'step-b2b-crm',
          type: 'acao_crm',
          title: 'Avançar Lead no Funil',
          targetStageId: 'st-proposta',
          dealPriority: 'alta',
          serviceTag: 'Fee Mensal (MRR)',
          nextStepId: 'step-b2b-handoff',
        },
        {
          id: 'step-b2b-handoff',
          type: 'transferir_humano',
          title: 'Transferir para Executivo',
          handoffDepartment: 'Comercial B2B',
          message:
            'Perfeito, {{primeiro_nome}}! Já passei seu briefing para nosso executivo continuar o atendimento agora.',
        },
      ],
    }),
  },
  {
    id: 'personalizado',
    label: 'Personalizado (Qualquer Negócio)',
    shortLabel: 'Personalizado',
    tagline: 'Estrutura limpa e universal adaptável para qualquer segmento, produto ou atendimento.',
    segmentLabel: 'Atendimento Comercial & Relacionamento com Clientes',
    defaultOfferSummary: 'Produtos e serviços personalizados com atendimento ágil pelo WhatsApp.',
    defaultWorkingHours: 'Segunda a Sexta, das 08h às 18h',
    defaultToneOfVoice: 'cordial_proximo',
    defaultSystemDirectives:
      'Atue como assistente oficial da empresa. Seja claro, cordial e objetivo: entenda rapidamente a necessidade do cliente e encaminhe para fechamento ou suporte.',
    defaultRestrictions:
      'Não invente preços, prazos ou políticas que não estejam descritos na base de conhecimento.',
    suggestedKeywords: ['oi', 'orçamento', 'preço', 'agendar', 'suporte', 'horário', 'endereço', 'pagamento'],
    simulatorExamples: [
      'Olá, gostaria de saber mais sobre os serviços de vocês.',
      'Qual o valor e como faço para contratar?',
      'Preciso falar com o atendimento.',
    ],
    serviceTags: ['Novo Negócio', 'Orçamento', 'Recorrente', 'Atendimento VIP', 'Pós-Venda'],
    buildAutoResponderRules: (agentId, nowIso) => [
      {
        id: 'ar-custom-orcamento',
        name: 'Pedido de Orçamento & Informações',
        enabled: true,
        keywords: ['orçamento', 'preço', 'valor', 'informação', 'contratar'],
        matchMode: 'any',
        responseMode: 'ai_persona',
        agentId,
        aiGuidance:
          'Receba o cliente com cordialidade, entenda qual produto ou serviço ele procura e conduza para o próximo passo comercial.',
        fixedReply:
          'Olá {nome}! Obrigado pelo contato. Me conte o que você precisa hoje para enviarmos todas as informações e valores!',
        cooldownMinutes: 10,
        triggerCount: 0,
        updatedAtIso: nowIso,
      },
      {
        id: 'ar-custom-suporte',
        name: 'Suporte & Pagamentos',
        enabled: true,
        keywords: ['suporte', 'ajuda', 'boleto', 'pagamento', 'horário'],
        matchMode: 'any',
        responseMode: 'ai_persona',
        agentId,
        aiGuidance:
          'Acolha a dúvida de suporte ou pagamento e peça os dados mínimos necessários para agilizar a solução.',
        fixedReply:
          'Olá {nome}! Recebemos sua mensagem e nossa equipe já vai ajudar você. Pode nos informar mais detalhes?',
        cooldownMinutes: 10,
        triggerCount: 0,
        updatedAtIso: nowIso,
      },
    ],
    buildFlagshipFlow: (agentId, nowIso) => ({
      id: 'flow-personalizado-universal',
      name: 'Fluxo Universal de Atendimento & Vendas',
      nicheId: 'personalizado',
      description:
        'Modelo universal em 4 etapas: Boas-vindas com menu, qualificação rápida, registro no Funil Kanban e transferência para equipe.',
      enabled: true,
      triggerType: 'qualquer_mensagem',
      triggerKeywords: ['oi', 'olá', 'bom dia', 'boa tarde', 'orçamento'],
      matchMode: 'any',
      agentId,
      autoCreateDeal: true,
      initialStageId: 'st-novo',
      executionCount: 0,
      qualifiedCount: 0,
      updatedAtIso: nowIso,
      steps: [
        {
          id: 'step-univ-menu',
          type: 'menu_opcoes',
          title: 'Boas-vindas & Menu Principal',
          message:
            'Olá {{primeiro_nome}}! Seja bem-vindo(a) à {{empresa}}. Como podemos ajudar hoje?\n\n1 - Quero um orçamento / Conhecer ofertas\n2 - Tirar dúvidas com assistente inteligente\n3 - Falar diretamente com um atendente',
          options: [
            {
              id: 'opt-u1',
              key: '1',
              label: 'Orçamento / Ofertas',
              keywords: ['orçamento', 'preço', 'valor', 'comprar', 'contratar'],
              replyText: 'Ótimo! Vamos preparar a melhor opção para você.',
              nextStepId: 'step-univ-coleta',
              targetStageId: 'st-atendimento',
              dealTitlePrefix: 'Oportunidade',
            },
            {
              id: 'opt-u2',
              key: '2',
              label: 'Dúvidas com IA',
              keywords: ['dúvida', 'como funciona', 'informação'],
              replyText: 'Claro! Pode enviar sua dúvida que nosso assistente responde agora.',
              nextStepId: 'step-univ-ia',
              targetStageId: 'st-atendimento',
            },
            {
              id: 'opt-u3',
              key: '3',
              label: 'Falar com atendente',
              keywords: ['atendente', 'humano', 'suporte'],
              replyText: 'Combinado! Já estou chamando nossa equipe.',
              nextStepId: 'step-univ-handoff',
              targetStageId: 'st-atendimento',
              handoffToHuman: true,
            },
          ],
        },
        {
          id: 'step-univ-coleta',
          type: 'coleta_dados',
          title: 'Coletar Necessidade do Lead',
          message: 'Me conte rapidamente o que você precisa e qual o melhor momento para conversarmos:',
          collectFieldKey: 'necessidade',
          collectFieldLabel: 'Necessidade do Lead',
          nextStepId: 'step-univ-crm',
        },
        {
          id: 'step-univ-crm',
          type: 'acao_crm',
          title: 'Registrar no Funil Kanban',
          targetStageId: 'st-proposta',
          dealPriority: 'alta',
          serviceTag: 'Novo Negócio',
          nextStepId: 'step-univ-handoff',
        },
        {
          id: 'step-univ-ia',
          type: 'resposta_ia',
          title: 'Resposta Inteligente da IA',
          aiPromptGuidance:
            'Responda à dúvida do lead usando o contexto configurado da empresa e ofereça encaminhamento humano se necessário.',
          nextStepId: 'step-univ-handoff',
        },
        {
          id: 'step-univ-handoff',
          type: 'transferir_humano',
          title: 'Encaminhar para Equipe',
          handoffDepartment: 'Atendimento',
          message:
            'Obrigado, {{primeiro_nome}}! Suas informações foram registradas e nossa equipe dará continuidade aqui mesmo.',
        },
      ],
    }),
  },
  {
    id: 'arte_design',
    label: 'Arte & Design Gráfico',
    shortLabel: 'Arte & Design',
    tagline: 'Identidade visual, artes digitais, social media, comunicação visual e orçamento sob briefing.',
    segmentLabel: 'Estúdio de Arte, Design Gráfico & Comunicação Visual',
    defaultOfferSummary:
      'Criação de logotipos, identidade visual completa, artes para redes sociais, ilustrações, diagramação e materiais gráficos.',
    defaultWorkingHours: 'Segunda a Sexta, das 09h às 18h',
    defaultToneOfVoice: 'cordial_proximo',
    defaultSystemDirectives:
      'Atue como consultor criativo do estúdio. Entenda o projeto do cliente (identidade visual, arte avulsa, pacote mensal ou material impresso), prazo desejado e referências visuais para apresentar o pacote certo.',
    defaultRestrictions:
      'Nunca prometa entrega imediata de identidade visual completa sem alinhar briefing e prazo de aprovação.',
    suggestedKeywords: ['logo', 'arte', 'design', 'identidade visual', 'orçamento', 'portfólio', 'prazo', 'banner'],
    simulatorExamples: [
      'Oi! Quero fazer a identidade visual da minha marca.',
      'Quanto custa um pacote de artes para Instagram?',
      'Vocês fazem arte para embalagem e cartão de visita?',
    ],
    serviceTags: ['Identidade Visual', 'Social Media', 'Ilustração', 'Embalagem', 'Comunicação Visual', 'Pacote Mensal'],
    buildAutoResponderRules: (agentId, nowIso) => [
      {
        id: 'ar-arte-orcamento',
        name: 'Orçamento de Design & Portfólio',
        enabled: true,
        keywords: ['logo', 'identidade visual', 'arte', 'design', 'orçamento', 'portfólio'],
        matchMode: 'any',
        responseMode: 'ai_persona',
        agentId,
        aiGuidance:
          'Recepcione o cliente com entusiasmo criativo, peça o tipo de projeto e prazo desejado e ofereça o portfólio.',
        fixedReply:
          'Olá {nome}! Adoramos novos projetos criativos. Qual arte ou projeto de design você precisa e para qual data?',
        cooldownMinutes: 10,
        triggerCount: 0,
        updatedAtIso: nowIso,
      },
    ],
    buildFlagshipFlow: (agentId, nowIso) => ({
      id: 'flow-arte-design-principal',
      name: 'Briefing Criativo & Venda de Design Gráfico',
      nicheId: 'arte_design',
      subniche: 'Identidade Visual & Logotipos',
      description: 'Qualifica demanda criativa, compartilha portfólio, coleta briefing e encaminha proposta comercial.',
      enabled: true,
      triggerType: 'qualquer_mensagem',
      triggerKeywords: ['arte', 'design', 'logo', 'identidade', 'orçamento'],
      matchMode: 'any',
      agentId,
      autoCreateDeal: true,
      initialStageId: 'st-novo',
      executionCount: 0,
      qualifiedCount: 0,
      updatedAtIso: nowIso,
      steps: [
        {
          id: 'step-arte-menu',
          type: 'menu_opcoes',
          salesStage: 'acolhimento',
          title: 'Boas-vindas & Tipo de Projeto',
          message:
            'Olá {{primeiro_nome}}! Bem-vindo(a) à {{empresa}}. Qual projeto criativo você quer tirar do papel hoje?\n\n1 - Logotipo e Identidade Visual\n2 - Artes para Redes Sociais / Campanhas\n3 - Material Gráfico / Embalagens\n4 - Ver Portfólio e Prazos',
          options: [
            {
              id: 'opt-arte-1',
              key: '1',
              label: 'Logotipo e Identidade Visual',
              keywords: ['logo', 'marca', 'identidade'],
              replyText: 'Incrível! Criamos marcas memoráveis com manual completo de aplicação.',
              nextStepId: 'step-arte-coleta',
              targetStageId: 'st-atendimento',
              dealTitlePrefix: 'Identidade Visual',
            },
            {
              id: 'opt-arte-2',
              key: '2',
              label: 'Artes para Redes Sociais',
              keywords: ['social', 'instagram', 'post', 'arte'],
              replyText: 'Ótimo! Temos pacotes mensais e artes avulsas com entrega ágil.',
              nextStepId: 'step-arte-coleta',
              targetStageId: 'st-atendimento',
              dealTitlePrefix: 'Artes Social Media',
            },
            {
              id: 'opt-arte-3',
              key: '3',
              label: 'Material Gráfico / Embalagens',
              keywords: ['embalagem', 'cartão', 'banner', 'impresso'],
              replyText: 'Perfeito! Desenvolvemos artes prontas para fechamento em gráfica.',
              nextStepId: 'step-arte-coleta',
              targetStageId: 'st-proposta',
              dealTitlePrefix: 'Material Gráfico',
            },
            {
              id: 'opt-arte-4',
              key: '4',
              label: 'Ver Portfólio e Prazos',
              keywords: ['portfolio', 'portfólio', 'prazo', 'exemplos'],
              replyText: 'Claro! Vou te enviar nosso portfólio selecionado agora.',
              nextStepId: 'step-arte-midia',
              targetStageId: 'st-atendimento',
            },
          ],
        },
        {
          id: 'step-arte-midia',
          type: 'midia',
          salesStage: 'oferta',
          title: 'Envio de Portfólio & Catálogo',
          mediaType: 'catalogo',
          mediaTitle: 'Portfólio Oficial de Design & Identidade Visual',
          mediaUrl: 'https://catalogo.exemplo.com/portfolio-design.pdf',
          mediaCaption: 'Aqui está nosso portfólio com projetos recentes. Pode enviar suas referências ou imagem de inspiração por aqui também!',
          acceptLeadMedia: true,
          nextStepId: 'step-arte-coleta',
        },
        {
          id: 'step-arte-coleta',
          type: 'coleta_dados',
          salesStage: 'qualificacao',
          title: 'Briefing Rápido & Prazo',
          message:
            'Me conte rapidamente o nome da sua marca/projeto, o que você precisa criar e se tem alguma data limite para entrega:',
          collectFieldKey: 'briefing_criativo',
          collectFieldLabel: 'Briefing e Prazo',
          nextStepId: 'step-arte-crm',
        },
        {
          id: 'step-arte-crm',
          type: 'acao_crm',
          salesStage: 'fechamento',
          title: 'Registrar Orçamento no Funil',
          targetStageId: 'st-proposta',
          dealPriority: 'alta',
          serviceTag: 'Design Gráfico',
          nextStepId: 'step-arte-handoff',
        },
        {
          id: 'step-arte-handoff',
          type: 'transferir_humano',
          salesStage: 'fechamento',
          title: 'Encaminhar para Designer / Comercial',
          handoffDepartment: 'Atendimento Criativo',
          message:
            'Perfeito, {{primeiro_nome}}! Já anotei seu briefing e encaminhei para nosso atendimento preparar sua proposta personalizada.',
        },
      ],
    }),
  },
  {
    id: 'cartonagem_papelaria',
    label: 'Cartonagem & Papelaria Personalizada',
    shortLabel: 'Cartonagem & Papelaria',
    tagline: 'Caixas rígidas de luxo, convites, kits festa, encadernação e papelaria sob encomenda.',
    segmentLabel: 'Ateliê de Cartonagem & Papelaria Personalizada',
    defaultOfferSummary:
      'Caixas rígidas cartonadas para presentes, casamentos e empresas, kits de papelaria personalizada, agendas, cadernos e convites sob encomenda.',
    defaultWorkingHours: 'Segunda a Sexta, das 09h às 18h · Sábados das 09h às 13h',
    defaultToneOfVoice: 'cordial_proximo',
    defaultSystemDirectives:
      'Atue como consultora especialista do ateliê. Pergunte o modelo/tema, quantidade desejada, data do evento ou entrega e CEP para calcular prazo de produção e frete com precisão.',
    defaultRestrictions:
      'Nunca confirme prazo de produção fora da tabela configurada na base de conhecimento; sempre verifique quantidade mínima.',
    suggestedKeywords: ['caixa', 'cartonagem', 'papelaria', 'convite', 'lembrancinha', 'orçamento', 'catálogo', 'prazo'],
    simulatorExamples: [
      'Oi! Quero orçamento de 30 caixas cartonadas para padrinhos de casamento.',
      'Vocês têm catálogo de papelaria personalizada infantil?',
      'Qual o prazo de produção e quantidade mínima?',
    ],
    serviceTags: ['Cartonagem Luxo', 'Papelaria Personalizada', 'Convites', 'Kits Corporativos', 'Encadernação'],
    buildAutoResponderRules: (agentId, nowIso) => [
      {
        id: 'ar-cartonagem-orcamento',
        name: 'Orçamento de Cartonagem & Papelaria',
        enabled: true,
        keywords: ['caixa', 'cartonagem', 'papelaria', 'convite', 'lembrancinha', 'orçamento'],
        matchMode: 'any',
        responseMode: 'ai_persona',
        agentId,
        aiGuidance:
          'Acolha o pedido com carinho, peça modelo/tema, quantidade e data do evento para montar o orçamento exato.',
        fixedReply:
          'Olá {nome}! Que alegria receber sua mensagem. Para te passar o orçamento certinho, qual produto você deseja, a quantidade e a data do evento?',
        cooldownMinutes: 10,
        triggerCount: 0,
        updatedAtIso: nowIso,
      },
    ],
    buildFlagshipFlow: (agentId, nowIso) => ({
      id: 'flow-cartonagem-principal',
      name: 'Atendimento & Orçamento de Cartonagem e Papelaria',
      nicheId: 'cartonagem_papelaria',
      subniche: 'Caixas Cartonadas & Papelaria de Luxo',
      description: 'Apresenta catálogo, coleta modelo, quantidade, tema e data do evento e conduz para fechamento do pedido.',
      enabled: true,
      triggerType: 'qualquer_mensagem',
      triggerKeywords: ['caixa', 'cartonagem', 'papelaria', 'convite', 'orçamento', 'catálogo'],
      matchMode: 'any',
      agentId,
      autoCreateDeal: true,
      initialStageId: 'st-novo',
      executionCount: 0,
      qualifiedCount: 0,
      updatedAtIso: nowIso,
      steps: [
        {
          id: 'step-cart-menu',
          type: 'menu_opcoes',
          salesStage: 'acolhimento',
          title: 'Boas-vindas do Ateliê',
          message:
            'Olá {{primeiro_nome}}! Bem-vindo(a) à {{empresa}}. Tudo feito sob medida para encantar! O que você procura hoje?\n\n1 - Caixas Cartonadas (Padrinhos, Presentes, Luxo)\n2 - Papelaria Personalizada (Festas, Convites, Lembrancinhas)\n3 - Kits Corporativos / Embalagens com Logo\n4 - Ver Catálogo e Prazo de Produção',
          options: [
            {
              id: 'opt-cart-1',
              key: '1',
              label: 'Caixas Cartonadas',
              keywords: ['caixa', 'cartonagem', 'padrinhos', 'luxo'],
              replyText: 'Nossas caixas rígidas têm acabamento artesanal impecável!',
              nextStepId: 'step-cart-coleta',
              targetStageId: 'st-atendimento',
              dealTitlePrefix: 'Caixas Cartonadas',
            },
            {
              id: 'opt-cart-2',
              key: '2',
              label: 'Papelaria Personalizada',
              keywords: ['papelaria', 'festa', 'convite', 'lembrancinha'],
              replyText: 'Fazemos toda a papelaria no tema e paleta que você sonhar!',
              nextStepId: 'step-cart-coleta',
              targetStageId: 'st-atendimento',
              dealTitlePrefix: 'Papelaria Personalizada',
            },
            {
              id: 'opt-cart-3',
              key: '3',
              label: 'Kits Corporativos',
              keywords: ['corporativo', 'empresa', 'logo', 'brinde'],
              replyText: 'Excelente! Personalizamos com a identidade da sua empresa.',
              nextStepId: 'step-cart-coleta',
              targetStageId: 'st-proposta',
              dealTitlePrefix: 'Cartonagem Corporativa',
            },
            {
              id: 'opt-cart-4',
              key: '4',
              label: 'Catálogo e Prazos',
              keywords: ['catalogo', 'catálogo', 'prazo', 'modelos'],
              replyText: 'Estou enviando nosso catálogo atualizado agora mesmo!',
              nextStepId: 'step-cart-midia',
              targetStageId: 'st-atendimento',
            },
          ],
        },
        {
          id: 'step-cart-midia',
          type: 'midia',
          salesStage: 'oferta',
          title: 'Enviar Catálogo PDF de Modelos',
          mediaType: 'pdf',
          mediaTitle: 'Catálogo Cartonagem & Papelaria 2026',
          mediaUrl: 'https://catalogo.exemplo.com/cartonagem-papelaria.pdf',
          mediaCaption: 'Veja nossos modelos mais pedidos. Se tiver foto de referência ou paleta de cores, pode mandar aqui!',
          acceptLeadMedia: true,
          nextStepId: 'step-cart-coleta',
        },
        {
          id: 'step-cart-coleta',
          type: 'coleta_dados',
          salesStage: 'qualificacao',
          title: 'Quantidade, Tema & Data do Evento',
          message:
            'Para calcular seu orçamento e prazo de produção, me informe: quantidade desejada, tema/cores e a data que precisa receber:',
          collectFieldKey: 'detalhes_encomenda',
          collectFieldLabel: 'Quantidade, Tema e Data',
          nextStepId: 'step-cart-ia',
        },
        {
          id: 'step-cart-ia',
          type: 'resposta_ia',
          salesStage: 'negociacao',
          title: 'Apresentação de Oferta & Condições (IA)',
          aiPromptGuidance:
            'Use exclusivamente os preços, quantidades mínimas e prazos da base de conhecimento. Tire dúvidas sobre frete, entrada de 50% e aprovação de arte, e conduza para reserva da vaga na agenda.',
          nextStepId: 'step-cart-crm',
        },
        {
          id: 'step-cart-crm',
          type: 'acao_crm',
          salesStage: 'fechamento',
          title: 'Mover para Proposta no Funil',
          targetStageId: 'st-proposta',
          dealPriority: 'alta',
          serviceTag: 'Cartonagem & Papelaria',
          nextStepId: 'step-cart-handoff',
        },
        {
          id: 'step-cart-handoff',
          type: 'transferir_humano',
          salesStage: 'fechamento',
          title: 'Finalizar Pedido com o Ateliê',
          handoffDepartment: 'Ateliê & Orçamentos',
          message:
            'Perfeito, {{primeiro_nome}}! Já deixei todos os detalhes anotados para fecharmos sua encomenda e reservar sua data na produção.',
        },
      ],
    }),
  },
  {
    id: 'sublimacao_brindes',
    label: 'Sublimação, Personalizados & Brindes',
    shortLabel: 'Sublimação & Brindes',
    tagline: 'Canecas, copos térmicos, camisetas, squeezes e brindes personalizados no varejo e atacado.',
    segmentLabel: 'Estamparia, Sublimação, Personalizados & Brindes',
    defaultOfferSummary:
      'Sublimação de canecas, camisetas, ecobags, copos térmicos, brindes corporativos com logo e kits promocionais com desconto progressivo por quantidade.',
    defaultWorkingHours: 'Segunda a Sexta, das 08h30 às 18h · Sábados das 09h às 13h',
    defaultToneOfVoice: 'comercial_objetivo',
    defaultSystemDirectives:
      'Atue como consultor comercial de personalizados e brindes. Identifique o produto, quantidade (varejo ou atacado), se o cliente já possui a arte/logo e o prazo desejado para apresentar a tabela certa e fechar o pedido.',
    defaultRestrictions:
      'Não invente valores de atacado ou frete fora da base cadastrada; confirme sempre a tabela de quantidade.',
    suggestedKeywords: ['caneca', 'camiseta', 'brinde', 'personalizado', 'sublimação', 'atacado', 'orçamento', 'logo'],
    simulatorExamples: [
      'Oi, quanto ficam 50 canecas personalizadas com a logo da minha empresa?',
      'Vocês fazem camisetas estampadas para evento?',
      'Quero ver o catálogo de brindes corporativos.',
    ],
    serviceTags: ['Canecas & Copos', 'Camisetas & Estamparia', 'Brindes Corporativos', 'Atacado', 'Personalizados'],
    buildAutoResponderRules: (agentId, nowIso) => [
      {
        id: 'ar-sublimacao-atacado',
        name: 'Orçamento de Personalizados & Brindes',
        enabled: true,
        keywords: ['caneca', 'camiseta', 'brinde', 'personalizado', 'sublimação', 'atacado'],
        matchMode: 'any',
        responseMode: 'ai_persona',
        agentId,
        aiGuidance:
          'Pergunte qual produto, quantidade estimada e se já tem a logo/arte pronta para agilizar o orçamento com desconto por volume.',
        fixedReply:
          'Olá {nome}! Trabalhamos com personalizados no varejo e atacado. Qual produto você procura e qual a quantidade estimada?',
        cooldownMinutes: 10,
        triggerCount: 0,
        updatedAtIso: nowIso,
      },
    ],
    buildFlagshipFlow: (agentId, nowIso) => ({
      id: 'flow-sublimacao-principal',
      name: 'Vendas Rápidas — Sublimação, Personalizados & Brindes',
      nicheId: 'sublimacao_brindes',
      subniche: 'Brindes Corporativos & Canecas/Camisetas',
      description: 'Classifica varejo vs atacado, recebe logo/arte do cliente, apresenta oferta e fecha pedido rápido.',
      enabled: true,
      triggerType: 'qualquer_mensagem',
      triggerKeywords: ['caneca', 'brinde', 'personalizado', 'camiseta', 'sublimação', 'orçamento'],
      matchMode: 'any',
      agentId,
      autoCreateDeal: true,
      initialStageId: 'st-novo',
      executionCount: 0,
      qualifiedCount: 0,
      updatedAtIso: nowIso,
      steps: [
        {
          id: 'step-sub-menu',
          type: 'menu_opcoes',
          salesStage: 'acolhimento',
          title: 'Escolha do Produto Personalizado',
          message:
            'Olá {{primeiro_nome}}! Bem-vindo(a) à {{empresa}}. O que vamos personalizar hoje?\n\n1 - Canecas, Copos Térmicos e Squeezes\n2 - Camisetas, Uniformes e Ecobags\n3 - Brindes Corporativos (Atacado com Logo)\n4 - Ver Catálogo Completo',
          options: [
            {
              id: 'opt-sub-1',
              key: '1',
              label: 'Canecas e Copos',
              keywords: ['caneca', 'copo', 'squeeze', 'garrafa'],
              replyText: 'Ótima escolha! Temos personalização vibrante e resistente.',
              nextStepId: 'step-sub-coleta',
              targetStageId: 'st-atendimento',
              dealTitlePrefix: 'Canecas/Copos Personalizados',
            },
            {
              id: 'opt-sub-2',
              key: '2',
              label: 'Camisetas e Estamparia',
              keywords: ['camiseta', 'uniforme', 'ecobag', 'estampa'],
              replyText: 'Perfeito! Produzimos desde peças avulsas até grandes eventos.',
              nextStepId: 'step-sub-coleta',
              targetStageId: 'st-atendimento',
              dealTitlePrefix: 'Camisetas Personalizadas',
            },
            {
              id: 'opt-sub-3',
              key: '3',
              label: 'Brindes Corporativos (Atacado)',
              keywords: ['brinde', 'corporativo', 'atacado', 'empresa'],
              replyText: 'Temos tabela especial progressiva para brindes corporativos!',
              nextStepId: 'step-sub-coleta',
              targetStageId: 'st-proposta',
              dealTitlePrefix: 'Brindes Corporativos',
            },
            {
              id: 'opt-sub-4',
              key: '4',
              label: 'Ver Catálogo Completo',
              keywords: ['catalogo', 'catálogo', 'produtos'],
              replyText: 'Segue nosso catálogo de personalizados atualizado!',
              nextStepId: 'step-sub-midia',
              targetStageId: 'st-atendimento',
            },
          ],
        },
        {
          id: 'step-sub-midia',
          type: 'midia',
          salesStage: 'oferta',
          title: 'Catálogo de Brindes & Personalizados',
          mediaType: 'catalogo',
          mediaTitle: 'Catálogo Sublimação & Brindes Corporativos',
          mediaUrl: 'https://catalogo.exemplo.com/sublimacao-brindes.pdf',
          mediaCaption: 'Pode enviar sua logo ou imagem de referência por aqui que já simulamos o layout!',
          acceptLeadMedia: true,
          nextStepId: 'step-sub-coleta',
        },
        {
          id: 'step-sub-coleta',
          type: 'coleta_dados',
          salesStage: 'qualificacao',
          title: 'Quantidade, Arte & Prazo',
          message:
            'Me diga a quantidade desejada, se já possui a arte/logo e para qual data precisa receber:',
          collectFieldKey: 'pedido_personalizados',
          collectFieldLabel: 'Quantidade, Arte e Prazo',
          nextStepId: 'step-sub-crm',
        },
        {
          id: 'step-sub-crm',
          type: 'acao_crm',
          salesStage: 'fechamento',
          title: 'Criar Oportunidade de Pedido',
          targetStageId: 'st-proposta',
          dealPriority: 'alta',
          serviceTag: 'Sublimação & Brindes',
          nextStepId: 'step-sub-handoff',
        },
        {
          id: 'step-sub-handoff',
          type: 'transferir_humano',
          salesStage: 'fechamento',
          title: 'Fechamento & Aprovação de Layout',
          handoffDepartment: 'Comercial Personalizados',
          message:
            'Show, {{primeiro_nome}}! Já encaminhei seu pedido para nossa equipe montar o orçamento com desconto por volume e enviar a prévia da arte.',
        },
      ],
    }),
  },
  {
    id: 'beleza_estetica',
    label: 'Beleza, Salão & Barbearia',
    shortLabel: 'Beleza & Salão',
    tagline: 'Agendamento rápido de cabelo, unhas, sobrancelhas, harmonização e combos promocionais.',
    segmentLabel: 'Salão de Beleza, Studio Estético & Barbearia',
    defaultOfferSummary:
      'Cortes, coloração, manicure, design de sobrancelhas, cílios, tratamentos capilares, estética facial/corporal e pacotes mensais.',
    defaultWorkingHours: 'Terça a Sábado, das 09h às 20h',
    defaultToneOfVoice: 'cordial_proximo',
    defaultSystemDirectives:
      'Atue como recepcionista simpática e ágil do studio. Apresente serviços, verifique dia/horário preferido e confirme o agendamento sem atrito.',
    defaultRestrictions:
      'Não confirme horários sem sinalizar validação final da agenda da profissional.',
    suggestedKeywords: ['agendar', 'horário', 'cabelo', 'unha', 'sobrancelha', 'barba', 'preço', 'combo'],
    simulatorExamples: [
      'Oi! Tem horário para fazer escova e manicure amanhã à tarde?',
      'Quanto custa o design de sobrancelha com henna?',
    ],
    serviceTags: ['Cabelo', 'Unhas', 'Sobrancelhas & Cílios', 'Barbearia', 'Estética Facial', 'Combos'],
    buildAutoResponderRules: (agentId, nowIso) => [
      {
        id: 'ar-beleza-agenda',
        name: 'Agendamento de Horários & Combos',
        enabled: true,
        keywords: ['agendar', 'horário', 'vaga', 'cabelo', 'unha', 'sobrancelha'],
        matchMode: 'any',
        responseMode: 'ai_persona',
        agentId,
        aiGuidance: 'Pergunte qual serviço deseja e o melhor dia/período para reservar o horário.',
        fixedReply: 'Olá {nome}! Qual procedimento você deseja agendar e qual o melhor dia e período para você?',
        cooldownMinutes: 10,
        triggerCount: 0,
        updatedAtIso: nowIso,
      },
    ],
    buildFlagshipFlow: (agentId, nowIso) => ({
      id: 'flow-beleza-principal',
      name: 'Agendamento & Combos — Beleza e Estética',
      nicheId: 'beleza_estetica',
      subniche: 'Salão de Beleza & Studio',
      description: 'Qualifica serviço desejado, oferece combos e reserva horário rapidamente.',
      enabled: true,
      triggerType: 'qualquer_mensagem',
      triggerKeywords: ['agendar', 'horário', 'preço', 'cabelo', 'unha'],
      matchMode: 'any',
      agentId,
      autoCreateDeal: true,
      initialStageId: 'st-novo',
      executionCount: 0,
      qualifiedCount: 0,
      updatedAtIso: nowIso,
      steps: [
        {
          id: 'step-bel-menu',
          type: 'menu_opcoes',
          salesStage: 'acolhimento',
          title: 'Escolha do Serviço de Beleza',
          message:
            'Olá {{primeiro_nome}}! Bem-vindo(a) à {{empresa}}. O que você gostaria de agendar hoje?\n\n1 - Cabelo / Barbearia\n2 - Unhas / Manicure & Pedicure\n3 - Sobrancelhas, Cílios ou Estética\n4 - Tabela de Valores e Combos',
          options: [
            { id: 'opt-bel-1', key: '1', label: 'Cabelo / Barbearia', keywords: ['cabelo', 'corte', 'barba'], replyText: 'Perfeito! Vamos encontrar o melhor horário para você.', nextStepId: 'step-bel-coleta', targetStageId: 'st-atendimento' },
            { id: 'opt-bel-2', key: '2', label: 'Unhas', keywords: ['unha', 'manicure', 'pedicure'], replyText: 'Ótimo! Temos horários disponíveis nesta semana.', nextStepId: 'step-bel-coleta', targetStageId: 'st-atendimento' },
            { id: 'opt-bel-3', key: '3', label: 'Sobrancelhas / Estética', keywords: ['sobrancelha', 'cilios', 'estetica'], replyText: 'Maravilha! Vamos cuidar do seu atendimento.', nextStepId: 'step-bel-coleta', targetStageId: 'st-atendimento' },
            { id: 'opt-bel-4', key: '4', label: 'Valores e Combos', keywords: ['valor', 'preço', 'combo'], replyText: 'Temos combos com condições especiais!', nextStepId: 'step-bel-coleta', targetStageId: 'st-proposta' },
          ],
        },
        {
          id: 'step-bel-coleta',
          type: 'coleta_dados',
          salesStage: 'qualificacao',
          title: 'Dia e Horário Preferido',
          message: 'Qual dia da semana e período (manhã, tarde ou noite) ficam melhores para você?',
          collectFieldKey: 'horario_preferido',
          collectFieldLabel: 'Dia e Período',
          nextStepId: 'step-bel-handoff',
        },
        {
          id: 'step-bel-handoff',
          type: 'transferir_humano',
          salesStage: 'fechamento',
          title: 'Confirmação na Agenda',
          handoffDepartment: 'Recepção / Agenda',
          message: 'Anotado, {{primeiro_nome}}! Já estou confirmando a disponibilidade na agenda e te retorno em instantes.',
        },
      ],
    }),
  },
  {
    id: 'turismo_viagens',
    label: 'Turismo, Viagens & Hotelaria',
    shortLabel: 'Turismo & Viagens',
    tagline: 'Pacotes turísticos, hospedagens, passeios, passagens e roteiros personalizados.',
    segmentLabel: 'Agência de Turismo, Viagens & Hospedagem',
    defaultOfferSummary:
      'Pacotes nacionais e internacionais, reservas de hotéis/pousadas, passeios guiados, cruzeiros e assessoria completa de viagem.',
    defaultWorkingHours: 'Segunda a Sábado, das 09h às 19h',
    defaultToneOfVoice: 'cordial_proximo',
    defaultSystemDirectives:
      'Atue como consultor de viagens inspirador e preciso. Colete destino, datas aproximadas, quantidade de viajantes e cidade de saída para montar a cotação ideal.',
    defaultRestrictions:
      'Sempre informe que tarifas aéreas e disponibilidade hoteleira podem variar até a emissão.',
    suggestedKeywords: ['viagem', 'pacote', 'hotel', 'pousada', 'destino', 'passagem', 'orçamento', 'roteiro'],
    simulatorExamples: [
      'Oi! Quero cotar um pacote para Gramado em julho para 2 adultos.',
      'Vocês têm disponibilidade de diárias para o próximo feriado?',
    ],
    serviceTags: ['Pacotes Nacionais', 'Internacional', 'Hotel & Pousada', 'Passeios', 'Lua de Mel', 'Grupos'],
    buildAutoResponderRules: (agentId, nowIso) => [
      {
        id: 'ar-turismo-cotacao',
        name: 'Cotação de Viagem & Hospedagem',
        enabled: true,
        keywords: ['viagem', 'pacote', 'hotel', 'pousada', 'roteiro', 'passagem'],
        matchMode: 'any',
        responseMode: 'ai_persona',
        agentId,
        aiGuidance: 'Peça destino, datas aproximadas e número de pessoas para preparar a cotação personalizada.',
        fixedReply: 'Olá {nome}! Qual destino você tem em mente, quantas pessoas vão viajar e em qual período?',
        cooldownMinutes: 10,
        triggerCount: 0,
        updatedAtIso: nowIso,
      },
    ],
    buildFlagshipFlow: (agentId, nowIso) => ({
      id: 'flow-turismo-principal',
      name: 'Cotação de Pacotes & Reservas — Turismo',
      nicheId: 'turismo_viagens',
      subniche: 'Agência de Viagens & Pacotes',
      description: 'Qualifica destino, datas e viajantes para acelerar envio de roteiro e fechamento.',
      enabled: true,
      triggerType: 'qualquer_mensagem',
      triggerKeywords: ['viagem', 'pacote', 'hotel', 'cotação', 'roteiro'],
      matchMode: 'any',
      agentId,
      autoCreateDeal: true,
      initialStageId: 'st-novo',
      executionCount: 0,
      qualifiedCount: 0,
      updatedAtIso: nowIso,
      steps: [
        {
          id: 'step-tur-menu',
          type: 'menu_opcoes',
          salesStage: 'acolhimento',
          title: 'Tipo de Viagem',
          message:
            'Olá {{primeiro_nome}}! Que bom planejar sua próxima viagem com a {{empresa}}. O que você procura?\n\n1 - Pacote Completo (Aéreo + Hotel)\n2 - Hospedagem / Pousada / Resort\n3 - Passeios, Ingressos ou Roteiro Personalizado',
          options: [
            { id: 'opt-tur-1', key: '1', label: 'Pacote Completo', keywords: ['pacote', 'aereo', 'viagem'], replyText: 'Excelente! Montamos pacotes sob medida com parcelamento facilitado.', nextStepId: 'step-tur-coleta', targetStageId: 'st-atendimento' },
            { id: 'opt-tur-2', key: '2', label: 'Hospedagem / Resort', keywords: ['hotel', 'pousada', 'resort', 'diaria'], replyText: 'Ótimo! Temos tarifas exclusivas com parceiros selecionados.', nextStepId: 'step-tur-coleta', targetStageId: 'st-atendimento' },
            { id: 'opt-tur-3', key: '3', label: 'Passeios e Roteiros', keywords: ['passeio', 'roteiro', 'ingresso'], replyText: 'Perfeito! Vamos montar um roteiro inesquecível.', nextStepId: 'step-tur-coleta', targetStageId: 'st-proposta' },
          ],
        },
        {
          id: 'step-tur-coleta',
          type: 'coleta_dados',
          salesStage: 'qualificacao',
          title: 'Destino, Datas e Viajantes',
          message: 'Me informe o destino desejado, período aproximado, cidade de saída e quantos adultos/crianças:',
          collectFieldKey: 'dados_viagem',
          collectFieldLabel: 'Destino, Datas e Viajantes',
          nextStepId: 'step-tur-handoff',
        },
        {
          id: 'step-tur-handoff',
          type: 'transferir_humano',
          salesStage: 'fechamento',
          title: 'Consultor de Viagens',
          handoffDepartment: 'Consultoria de Turismo',
          message: 'Maravilha, {{primeiro_nome}}! Já encaminhei seu pedido para nosso consultor pesquisar as melhores tarifas e te enviar as opções.',
        },
      ],
    }),
  },
  {
    id: 'alimentacao_gastronomia',
    label: 'Alimentação, Delivery & Gastronomia',
    shortLabel: 'Alimentação',
    tagline: 'Cardápio digital, pedidos delivery, encomendas de bolos/doces, reservas e eventos.',
    segmentLabel: 'Restaurante, Confeitaria, Delivery & Buffet',
    defaultOfferSummary:
      'Pedidos delivery, cardápio do dia, encomendas sob medida de bolos/doces/salgados, reservas de mesa e buffet para eventos.',
    defaultWorkingHours: 'Todos os dias, das 11h às 23h',
    defaultToneOfVoice: 'cordial_proximo',
    defaultSystemDirectives:
      'Atue como atendente ágil e apetitoso. Envie o cardápio rapidamente, confirme endereço/taxa de entrega ou data da encomenda e acelere o fechamento do pedido.',
    defaultRestrictions:
      'Nunca confirme entrega fora da área de cobertura ou itens esgotados sem checar o cardápio cadastrado.',
    suggestedKeywords: ['cardápio', 'pedido', 'delivery', 'bolo', 'encomenda', 'entrega', 'reserva', 'preço'],
    simulatorExamples: [
      'Oi! Pode me mandar o cardápio de hoje?',
      'Quero encomendar um bolo personalizado para sábado.',
    ],
    serviceTags: ['Delivery', 'Encomendas', 'Confeitaria', 'Reserva de Mesa', 'Eventos & Buffet'],
    buildAutoResponderRules: (agentId, nowIso) => [
      {
        id: 'ar-food-cardapio',
        name: 'Cardápio & Pedidos Delivery',
        enabled: true,
        keywords: ['cardápio', 'pedido', 'delivery', 'entrega', 'menu'],
        matchMode: 'any',
        responseMode: 'ai_persona',
        agentId,
        aiGuidance: 'Envie boas-vindas rápidas, apresente as opções em destaque e pergunte se é entrega ou retirada.',
        fixedReply: 'Olá {nome}! Já vamos anotar seu pedido. Você prefere entrega ou retirada no local?',
        cooldownMinutes: 5,
        triggerCount: 0,
        updatedAtIso: nowIso,
      },
    ],
    buildFlagshipFlow: (agentId, nowIso) => ({
      id: 'flow-alimentacao-principal',
      name: 'Pedidos, Cardápio & Encomendas — Gastronomia',
      nicheId: 'alimentacao_gastronomia',
      subniche: 'Delivery, Confeitaria & Encomendas',
      description: 'Envia cardápio digital, coleta itens e endereço ou detalhes de encomenda e acelera fechamento.',
      enabled: true,
      triggerType: 'qualquer_mensagem',
      triggerKeywords: ['cardápio', 'pedido', 'encomenda', 'delivery', 'bolo'],
      matchMode: 'any',
      agentId,
      autoCreateDeal: true,
      initialStageId: 'st-novo',
      executionCount: 0,
      qualifiedCount: 0,
      updatedAtIso: nowIso,
      steps: [
        {
          id: 'step-food-menu',
          type: 'menu_opcoes',
          salesStage: 'acolhimento',
          title: 'Boas-vindas & Cardápio',
          message:
            'Olá {{primeiro_nome}}! Bem-vindo(a) à {{empresa}}. Como podemos matar sua fome hoje?\n\n1 - Ver Cardápio e Fazer Pedido Agora\n2 - Encomenda para Festa / Evento\n3 - Reserva de Mesa ou Dúvidas',
          options: [
            { id: 'opt-food-1', key: '1', label: 'Cardápio e Pedido', keywords: ['cardapio', 'pedido', 'delivery'], replyText: 'Já vou te enviar nosso cardápio atualizado!', nextStepId: 'step-food-midia', targetStageId: 'st-atendimento' },
            { id: 'opt-food-2', key: '2', label: 'Encomenda / Evento', keywords: ['encomenda', 'festa', 'bolo', 'evento'], replyText: 'Fazemos encomendas fresquinhas sob medida!', nextStepId: 'step-food-coleta', targetStageId: 'st-proposta' },
            { id: 'opt-food-3', key: '3', label: 'Reserva / Dúvidas', keywords: ['reserva', 'mesa', 'horario'], replyText: 'Claro! Vamos te ajudar agora mesmo.', nextStepId: 'step-food-coleta', targetStageId: 'st-atendimento' },
          ],
        },
        {
          id: 'step-food-midia',
          type: 'midia',
          salesStage: 'oferta',
          title: 'Envio do Cardápio Digital',
          mediaType: 'catalogo',
          mediaTitle: 'Cardápio Digital Oficial',
          mediaUrl: 'https://catalogo.exemplo.com/cardapio.pdf',
          mediaCaption: 'Confira nosso cardápio e nos diga o que deseja pedir!',
          nextStepId: 'step-food-coleta',
        },
        {
          id: 'step-food-coleta',
          type: 'coleta_dados',
          salesStage: 'qualificacao',
          title: 'Itens do Pedido & Endereço',
          message: 'Me diga os itens desejados, forma de pagamento (Pix/Cartão) e se é entrega (com endereço) ou retirada:',
          collectFieldKey: 'pedido_detalhes',
          collectFieldLabel: 'Itens e Entrega',
          nextStepId: 'step-food-handoff',
        },
        {
          id: 'step-food-handoff',
          type: 'transferir_humano',
          salesStage: 'fechamento',
          title: 'Confirmar Pedido na Cozinha',
          handoffDepartment: 'Pedidos & Delivery',
          message: 'Pedido anotado, {{primeiro_nome}}! Já estamos confirmando o valor total e tempo estimado de entrega.',
        },
      ],
    }),
  },
  {
    id: 'agronegocio',
    label: 'Agronegócio & Produtos Rurais',
    shortLabel: 'Agronegócio',
    tagline: 'Insumos agrícolas, máquinas, peças, pecuária, energia rural e cotações técnicas B2B.',
    segmentLabel: 'Agronegócio, Insumos, Máquinas & Serviços Rurais',
    defaultOfferSummary:
      'Venda de insumos, sementes, nutrição animal, implementos/peças agrícolas, consultoria agronômica e entrega em propriedades rurais.',
    defaultWorkingHours: 'Segunda a Sexta, das 07h30 às 17h30 · Sábados das 08h às 12h',
    defaultToneOfVoice: 'consultivo_executivo',
    defaultSystemDirectives:
      'Atue como consultor comercial técnico do agronegócio. Identifique cultura/criação, produto ou peça desejada, volume e município da fazenda para cotação e logística precisas.',
    defaultRestrictions:
      'Nunca faça prescrição agronômica ou veterinária sem validação de engenheiro agrônomo/veterinário responsável.',
    suggestedKeywords: ['cotação', 'insumo', 'semente', 'peça', 'máquina', 'ração', 'frete', 'fazenda'],
    simulatorExamples: [
      'Bom dia! Preciso de cotação de suplemento mineral para 200 cabeças.',
      'Vocês têm peça de reposição para plantadeira e entregam na região?',
    ],
    serviceTags: ['Insumos & Sementes', 'Nutrição Animal', 'Máquinas & Peças', 'Consultoria Técnica', 'Frete Rural'],
    buildAutoResponderRules: (agentId, nowIso) => [
      {
        id: 'ar-agro-cotacao',
        name: 'Cotação Agrícola & Logística Rural',
        enabled: true,
        keywords: ['cotação', 'insumo', 'semente', 'ração', 'peça', 'máquina'],
        matchMode: 'any',
        responseMode: 'ai_persona',
        agentId,
        aiGuidance: 'Pergunte o produto/especificação, volume estimado e município para preparar a cotação com frete.',
        fixedReply: 'Olá {nome}! Para agilizar sua cotação, qual produto ou peça você precisa, a quantidade e o município de entrega?',
        cooldownMinutes: 10,
        triggerCount: 0,
        updatedAtIso: nowIso,
      },
    ],
    buildFlagshipFlow: (agentId, nowIso) => ({
      id: 'flow-agro-principal',
      name: 'Cotação Comercial & Atendimento Técnico — Agronegócio',
      nicheId: 'agronegocio',
      subniche: 'Insumos, Nutrição Animal & Máquinas',
      description: 'Qualifica demanda rural, volume e região de entrega para encaminhar proposta ao consultor técnico.',
      enabled: true,
      triggerType: 'qualquer_mensagem',
      triggerKeywords: ['cotação', 'insumo', 'ração', 'peça', 'máquina', 'semente'],
      matchMode: 'any',
      agentId,
      autoCreateDeal: true,
      initialStageId: 'st-novo',
      executionCount: 0,
      qualifiedCount: 0,
      updatedAtIso: nowIso,
      steps: [
        {
          id: 'step-agro-menu',
          type: 'menu_opcoes',
          salesStage: 'acolhimento',
          title: 'Triagem Comercial Agro',
          message:
            'Olá {{primeiro_nome}}! Bem-vindo(a) à {{empresa}}. Como podemos apoiar sua produção hoje?\n\n1 - Cotação de Insumos / Sementes / Nutrição\n2 - Máquinas, Implementos e Peças\n3 - Consultoria Técnica / Visita na Propriedade',
          options: [
            { id: 'opt-agro-1', key: '1', label: 'Insumos e Nutrição', keywords: ['insumo', 'semente', 'racao', 'suplemento'], replyText: 'Perfeito! Vamos preparar sua cotação com condição especial por volume.', nextStepId: 'step-agro-coleta', targetStageId: 'st-proposta' },
            { id: 'opt-agro-2', key: '2', label: 'Máquinas e Peças', keywords: ['maquina', 'peca', 'implemento', 'trator'], replyText: 'Certo! Pode até enviar foto da peça ou etiqueta para agilizar.', nextStepId: 'step-agro-coleta', targetStageId: 'st-atendimento' },
            { id: 'opt-agro-3', key: '3', label: 'Consultoria Técnica', keywords: ['tecnico', 'agronomo', 'visita'], replyText: 'Excelente! Vamos agendar o contato do nosso especialista.', nextStepId: 'step-agro-coleta', targetStageId: 'st-atendimento' },
          ],
        },
        {
          id: 'step-agro-coleta',
          type: 'coleta_dados',
          salesStage: 'qualificacao',
          title: 'Volume, Especificação e Município',
          message: 'Informe o produto/especificação, volume estimado e o município/região da propriedade:',
          collectFieldKey: 'demanda_agro',
          collectFieldLabel: 'Produto, Volume e Região',
          nextStepId: 'step-agro-crm',
        },
        {
          id: 'step-agro-crm',
          type: 'acao_crm',
          salesStage: 'fechamento',
          title: 'Registrar Cotação no Funil',
          targetStageId: 'st-proposta',
          dealPriority: 'alta',
          serviceTag: 'Agronegócio',
          nextStepId: 'step-agro-handoff',
        },
        {
          id: 'step-agro-handoff',
          type: 'transferir_humano',
          salesStage: 'fechamento',
          title: 'Consultor Comercial Agro',
          handoffDepartment: 'Comercial Agronegócio',
          message: 'Obrigado, {{primeiro_nome}}! Já encaminhei sua solicitação para nosso consultor enviar a cotação e prazo de entrega.',
        },
      ],
    }),
  },
];

export const CRM_NICHE_SUBNICHES: Record<CrmBusinessNicheId, string[]> = {
  arte_design: [
    'Design Gráfico & Identidade Visual',
    'Social Media & Criativos',
    'Ilustração & Arte Digital',
    'Comunicação Visual & Gráfica',
    'Embalagens & Rótulos',
  ],
  cartonagem_papelaria: [
    'Cartonagem de Luxo & Caixas Rígidas',
    'Papelaria Personalizada & Festas',
    'Convites & Lembrancinhas (Casamento/Eventos)',
    'Encadernação Artesanal, Agendas & Planners',
    'Embalagens Personalizadas para Empresas',
  ],
  sublimacao_brindes: [
    'Sublimação & Estamparia Personalizada',
    'Canecas, Copos Térmicos & Squeezes',
    'Brindes Corporativos & Promocionais',
    'Camisetas, Uniformes & Ecobags',
    'Presentes Criativos Personalizados',
  ],
  ecommerce_varejo: [
    'Loja Virtual / E-commerce',
    'Moda, Vestuário & Acessórios',
    'Casa, Decoração & Utilidades',
    'Eletrônicos & Informática',
    'Atacado & Distribuidora',
  ],
  servicos_agencia: [
    'Agência de Marketing & Tráfego Pago',
    'Consultoria Empresarial & Mentoria',
    'Manutenção, Reformas & Serviços Técnicos',
    'Fotografia, Vídeo & Eventos',
    'Prestação de Serviços Locais',
  ],
  saude_estetica: [
    'Clínica Médica & Especialidades',
    'Odontologia & Ortodontia',
    'Estética Avançada & Harmonização',
    'Psicologia, Nutrição & Fisioterapia',
    'Laboratório & Exames',
  ],
  beleza_estetica: [
    'Salão de Beleza & Cabelos',
    'Manicure, Pedicure & Nail Design',
    'Sobrancelhas, Cílios & Micropigmentação',
    'Barbearia & Grooming',
    'Spa & Massoterapia',
  ],
  imobiliaria: [
    'Venda de Imóveis & Lançamentos',
    'Locação Residencial & Comercial',
    'Imóveis de Alto Padrão',
    'Loteamentos & Terrenos',
    'Corretor Autônomo',
  ],
  educacao: [
    'Cursos Livres & Profissionalizantes',
    'Escola de Idiomas',
    'Infoprodutos & Mentorias Online',
    'Escolas, Colégios & Pós-Graduação',
    'Aulas Particulares & Reforço',
  ],
  turismo_viagens: [
    'Agência de Viagens & Pacotes',
    'Hotéis, Pousadas & Resorts',
    'Passeios, Receptivo & Ecoturismo',
    'Excursões & Viagens em Grupo',
    'Intercâmbio & Turismo Corporativo',
  ],
  alimentacao_gastronomia: [
    'Restaurante & Delivery',
    'Confeitaria, Bolos & Doces Personalizados',
    'Hamburgueria & Pizzaria',
    'Marmitas Fit & Alimentação Saudável',
    'Buffet & Eventos Gastronômicos',
  ],
  agronegocio: [
    'Insumos, Sementes & Defensivos',
    'Nutrição Animal & Pecuária',
    'Máquinas, Implementos & Peças',
    'Consultoria Agronômica & Veterinária',
    'Produtos Rurais & Energia Solar Agro',
  ],
  contabilidade: [
    'Contabilidade Consultiva & Abertura de CNPJ',
    'Migração de Contabilidade & Planejamento Tributário',
    'BPO Financeiro & Controladoria',
    'Atendimento MEI & Simples Nacional',
  ],
  advocacia: [
    'Direito Trabalhista & Previdenciário',
    'Direito Empresarial & Contratos',
    'Direito Civil, Família & Sucessões',
    'Direito Tributário & Imobiliário',
  ],
  automotivo: [
    'Oficina Mecânica & Revisão',
    'Estética Automotiva & Polimento',
    'Concessionária & Seminovos',
    'Autopeças, Pneus & Som Automotivo',
  ],
  personalizado: [
    'Negócio Personalizado / Sob Medida',
    'Atendimento Híbrido B2B + B2C',
  ],
};

export function getSubnichesForNiche(nicheId: CrmBusinessNicheId): string[] {
  return CRM_NICHE_SUBNICHES[nicheId] || CRM_NICHE_SUBNICHES.personalizado;
}

export function getNichePreset(nicheId?: CrmBusinessNicheId | string): CrmNichePreset {
  return (
    CRM_NICHE_PRESETS.find((n) => n.id === nicheId) ||
    CRM_NICHE_PRESETS[0]
  );
}

export function createDefaultBusinessProfile(
  nicheId: CrmBusinessNicheId = 'contabilidade',
  businessName = 'APEX Inteligência Empresarial',
  nowIso = new Date().toISOString(),
  subniche?: string,
): CrmBusinessProfile {
  const preset = getNichePreset(nicheId);
  return {
    nicheId: preset.id,
    subniche: subniche || getSubnichesForNiche(preset.id)[0],
    businessName,
    segmentLabel: preset.segmentLabel,
    offerSummary: preset.defaultOfferSummary,
    workingHours: preset.defaultWorkingHours,
    updatedAtIso: nowIso,
  };
}

export interface ApplyNichePackOptions {
  businessName?: string;
  replaceAutoResponderRules?: boolean;
  syncSystemInstructions?: boolean;
  installNicheFlow?: boolean;
  activateInstalledFlow?: boolean;
  nowIso?: string;
}

/**
 * One-click multi-niche configuration engine:
 * Reconfigures Business Profile, IA System Instructions, Auto-Responder rules,
 * and Lead Attendance Flow for any chosen business niche without losing contacts or deals.
 */
export function applyNichePackToCrmState(
  prevState: CrmApexState,
  nicheId: CrmBusinessNicheId,
  options: ApplyNichePackOptions = {},
): { nextState: CrmApexState; installedFlowId?: string } {
  const preset = getNichePreset(nicheId);
  const nowIso = options.nowIso || new Date().toISOString();
  const agentId = prevState.aiAgents[0]?.id || 'ai-sdr';
  const resolvedBusinessName =
    options.businessName?.trim() ||
    prevState.businessProfile?.businessName?.trim() ||
    prevState.aiSystemInstructions?.companyName?.trim() ||
    'Minha Empresa';

  const nextBusinessProfile: CrmBusinessProfile = {
    nicheId: preset.id,
    businessName: resolvedBusinessName,
    segmentLabel: preset.segmentLabel,
    offerSummary: preset.defaultOfferSummary,
    workingHours: preset.defaultWorkingHours,
    updatedAtIso: nowIso,
  };

  let nextSystemInstructions = prevState.aiSystemInstructions;
  if (options.syncSystemInstructions !== false) {
    nextSystemInstructions = {
      enabled: true,
      applyToAutoResponder: true,
      companyName: resolvedBusinessName,
      companySegment: preset.segmentLabel,
      businessHours: preset.defaultWorkingHours,
      companyContext: preset.defaultOfferSummary,
      toneOfVoice: preset.defaultToneOfVoice,
      toneInstructions:
        prevState.aiSystemInstructions?.toneInstructions ||
        'Seja objetivo, cordial, claro para leitura no WhatsApp e sempre conduza para o próximo passo.',
      systemDirectives: preset.defaultSystemDirectives,
      restrictions: preset.defaultRestrictions,
      updatedAtIso: nowIso,
    };
  }

  let nextRules = prevState.autoResponderRules || [];
  if (options.replaceAutoResponderRules) {
    nextRules = preset.buildAutoResponderRules(agentId, nowIso);
  }

  let nextFlows = prevState.flows || [];
  let installedFlowId: string | undefined;
  if (options.installNicheFlow !== false) {
    const built = preset.buildFlagshipFlow(agentId, nowIso);
    const existingSameNiche = nextFlows.find((f) => f.id === built.id);
    const flowToInstall: CrmLeadFlow = existingSameNiche
      ? {
          ...built,
          id: `${built.id}-${uid().slice(0, 4)}`,
          enabled: options.activateInstalledFlow !== false,
        }
      : {
          ...built,
          enabled: options.activateInstalledFlow !== false,
        };
    installedFlowId = flowToInstall.id;
    // Pause other flows if activating this flagship flow so routing stays predictable
    const baseFlows =
      options.activateInstalledFlow !== false
        ? nextFlows.map((f) => ({ ...f, enabled: false }))
        : nextFlows;
    nextFlows = [flowToInstall, ...baseFlows];
  }

  return {
    installedFlowId,
    nextState: {
      ...prevState,
      businessProfile: nextBusinessProfile,
      aiSystemInstructions: nextSystemInstructions,
      autoResponderRules: nextRules,
      flows: nextFlows,
    },
  };
}
