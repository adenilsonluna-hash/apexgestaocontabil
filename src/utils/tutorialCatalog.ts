import type {
  Client,
  ClientTutorialAccessConfig,
  PortalPermissions,
  SystemModuleKey,
  TutorialItem,
  TutorialModuleDefinition,
  TutorialModuleId,
  TutorialScope,
  UserRole,
} from '../types/apex.js';
import {
  canClientAccessModule,
  resolveClientGranularPermissions,
} from './governancePermissions.js';
import { isAuditorMaster } from './teamAccess.js';

function isClientRadarEnabled(client?: Client | null): boolean {
  if (!client) return false;
  if (typeof client.radarConfig?.enabled === 'boolean') {
    return client.radarConfig.enabled;
  }
  if (typeof client.pt?.p?.radar === 'boolean') {
    return client.pt.p.radar;
  }
  return false;
}

/**
 * Versão atual do catálogo modular de tutoriais do APEX Gestão Contábil Inteligente.
 * Sempre que módulos/tutoriais são atualizados ou criados, incrementa-se esta versão.
 * A sincronização automática preserva permissões anteriores e NUNCA libera novos tutoriais
 * automaticamente para clientes sem autorização explícita do Auditor Master.
 */
export const TUTORIAL_CATALOG_VERSION = '2026.12.1';

export const TUTORIAL_SCOPE_META: Record<
  TutorialScope,
  {
    id: TutorialScope;
    titulo: string;
    tituloCurto: string;
    descricao: string;
    clientEligible: boolean;
  }
> = {
  admin_escritorio: {
    id: 'admin_escritorio',
    titulo: 'Módulos Administrativos do Escritório APEX',
    tituloCurto: 'Administrativos APEX',
    descricao:
      'Governança interna, equipe, auditoria, CRM, configurações e integrações exclusivas do escritório.',
    clientEligible: false,
  },
  operacional_escritorio: {
    id: 'operacional_escritorio',
    titulo: 'Módulos Operacionais do Escritório',
    tituloCurto: 'Operacionais APEX',
    descricao:
      'Rotinas técnicas da equipe contábil: cadastro de clientes, escrituração, fiscal, honorários e relatórios.',
    clientEligible: false,
  },
  area_cliente: {
    id: 'area_cliente',
    titulo: 'Módulos da Área do Cliente',
    tituloCurto: 'Área do Cliente',
    descricao:
      'Recursos disponibilizados no Portal do Cliente, liberados conforme contrato e autorização do Auditor Master.',
    clientEligible: true,
  },
  compartilhado: {
    id: 'compartilhado',
    titulo: 'Funcionalidades Compartilhadas (Escritório e Cliente)',
    tituloCurto: 'Compartilhados',
    descricao:
      'Fluxos integrados entre o escritório APEX e a empresa cliente, como Departamento Pessoal, contratos e conferência documental.',
    clientEligible: true,
  },
};

export const TUTORIAL_SCOPE_ORDER: TutorialScope[] = [
  'admin_escritorio',
  'operacional_escritorio',
  'area_cliente',
  'compartilhado',
];

export const isClientEligibleScope = (scope: TutorialScope): boolean =>
  scope === 'area_cliente' || scope === 'compartilhado';

export const TUTORIAL_MODULES: TutorialModuleDefinition[] = [
  // =========================================================================
  // 1. MÓDULOS ADMINISTRATIVOS EXCLUSIVOS DO ESCRITÓRIO APEX
  // =========================================================================
  {
    id: 'adm_painel',
    titulo: 'Painel Executivo APEX',
    subtitulo: 'Visão consolidada do escritório, vencimentos e indicadores',
    scope: 'admin_escritorio',
    ordem: 10,
    requiredSystemModule: 'painel',
    targetMainView: 'painel',
    resumo: 'Leitura dos cartões de gestão, inadimplência, carteira de empresas e atalhos rápidos.',
  },
  {
    id: 'adm_crm',
    titulo: 'CRM APEX & Comercial',
    subtitulo: 'Funil de leads, WhatsApp integrado e propostas comerciais',
    scope: 'admin_escritorio',
    ordem: 20,
    requiredSystemModule: 'crm',
    targetMainView: 'crm',
    resumo: 'Gestão do funil comercial, atendimento multicanal e conversão de leads em empresas clientes.',
  },
  {
    id: 'adm_equipe_auditoria',
    titulo: 'Equipe, Permissões e Auditoria',
    subtitulo: 'Controle centralizado do Auditor Master, vínculo por empresa e trilha de logs',
    scope: 'admin_escritorio',
    ordem: 30,
    requiredSystemModule: 'auditoria',
    targetMainView: 'usuarios',
    resumo: 'Cadastro de colaboradores, concessão de módulos pelo Auditor Master e auditoria de ações.',
  },
  {
    id: 'adm_configuracoes',
    titulo: 'Configurações, Google Drive e Backup',
    subtitulo: 'Identidade visual, alertas automáticos, certificados e cópias de segurança',
    scope: 'admin_escritorio',
    ordem: 40,
    requiredSystemModule: 'configuracoes',
    targetMainView: 'configuracoes',
    resumo: 'Personalização do escritório, sincronização no Google Drive, parâmetros fiscais e backup.',
  },
  {
    id: 'adm_solucoes',
    titulo: 'Central de Soluções & Apoio',
    subtitulo: 'Portais oficiais, certidões, modelos e calculadoras técnicas',
    scope: 'admin_escritorio',
    ordem: 50,
    requiredSystemModule: 'apoio',
    targetMainView: 'apoio',
    resumo: 'Consulta rápida a portais governamentais, controle de certidões negativas e calculadoras.',
  },

  // =========================================================================
  // 2. MÓDULOS OPERACIONAIS DO ESCRITÓRIO
  // =========================================================================
  {
    id: 'op_clientes_contratos',
    titulo: 'Clientes, Planos e Contratos',
    subtitulo: 'Cadastro unificado de empresas, contratos digitais e permissões do portal',
    scope: 'operacional_escritorio',
    ordem: 110,
    requiredSystemModule: 'clientes',
    targetMainView: 'gestao',
    resumo: 'Gestão de empresas, criação de planos e contratos dentro da guia do cliente e controle granular.',
  },
  {
    id: 'op_contabil',
    titulo: 'Módulo Contábil & Livros',
    subtitulo: 'Lançamentos, conciliação OFX, numeração sequencial de livros e demonstrações',
    scope: 'operacional_escritorio',
    ordem: 120,
    requiredSystemModule: 'contabil',
    targetMainView: 'contabil',
    resumo: 'Rotina contábil simplificada com lançamentos integrados, conciliação e livros automáticos.',
  },
  {
    id: 'op_fiscal',
    titulo: 'Módulo Fiscal & Apuração',
    subtitulo: 'Notas fiscais XML, regimes tributários, estoque e guias',
    scope: 'operacional_escritorio',
    ordem: 130,
    requiredSystemModule: 'fiscal',
    targetMainView: 'fiscal',
    resumo: 'Importação de XML, apuração mensal de impostos, inventário e geração de guias para o cliente.',
  },
  {
    id: 'op_financeiro_escritorio',
    titulo: 'Financeiro do Escritório & Fornecedores',
    subtitulo: 'Honorários a receber, contas a pagar internas e fornecedores',
    scope: 'operacional_escritorio',
    ordem: 140,
    requiredSystemModule: 'financeiro',
    targetMainView: 'fin',
    resumo: 'Controle de mensalidades, baixas parciais, emissão de recibos e gestão de fornecedores.',
  },
  {
    id: 'op_relatorios_agenda',
    titulo: 'Relatórios Gerenciais & Agenda',
    subtitulo: 'Dossiês em PDF, fechamentos e agenda de vencimentos',
    scope: 'operacional_escritorio',
    ordem: 150,
    requiredSystemModule: 'relatorios',
    targetMainView: 'relat',
    resumo: 'Emissão e visualização de relatórios em PDF e acompanhamento de obrigações na agenda.',
  },

  // =========================================================================
  // 3. MÓDULOS DISPONIBILIZADOS NA ÁREA DO CLIENTE
  // =========================================================================
  {
    id: 'cli_portal_geral',
    titulo: 'Visão Geral & Minha Empresa',
    subtitulo: 'Resumo financeiro, situação cadastral e dados da empresa no portal',
    scope: 'area_cliente',
    ordem: 210,
    requiredSystemModule: 'area',
    requiredClientModules: ['painel', 'cadastro'],
    targetMainView: 'area',
    targetPortalTab: 'geral',
    resumo: 'Como navegar pelo portal, consultar o resumo mensal e manter os dados cadastrais atualizados.',
  },
  {
    id: 'cli_documentos_guias',
    titulo: 'Documentos, Guias e Envios',
    subtitulo: 'Download de guias fiscais em PDF, visualização de documentos e envio ao contador',
    scope: 'area_cliente',
    ordem: 220,
    requiredSystemModule: 'area',
    requiredClientModules: ['documentos', 'fiscal', 'obrigacoes'],
    targetMainView: 'area',
    targetPortalTab: 'geral',
    resumo: 'Baixe guias de impostos, visualize arquivos em PDF e envie documentos diretamente ao escritório.',
  },
  {
    id: 'cli_fluxo_caixa',
    titulo: 'Fluxo de Caixa (Entradas e Saídas)',
    subtitulo: 'Registro diário de movimentações financeiras da empresa',
    scope: 'area_cliente',
    ordem: 230,
    requiredSystemModule: 'area',
    requiredClientModules: ['entradas_saidas'],
    requiresPortalFlag: 'entradaSaida',
    targetMainView: 'area',
    targetPortalTab: 'entradas_saidas',
    resumo: 'Lance entradas, saídas e acompanhe o saldo consolidado com sincronização para a contabilidade.',
  },
  {
    id: 'cli_contas_pagar_receber',
    titulo: 'Contas a Pagar e Contas a Receber',
    subtitulo: 'Agenda financeira da empresa, vencimentos e baixas de títulos',
    scope: 'area_cliente',
    ordem: 240,
    requiredSystemModule: 'area',
    requiredClientModules: ['contas_pagar', 'contas_receber'],
    targetMainView: 'area',
    targetPortalTab: 'contas_pagar',
    resumo: 'Controle contas a pagar e a receber da sua empresa com alertas de vencimento e comprovantes.',
  },
  {
    id: 'cli_fornecedores',
    titulo: 'Fornecedores da Empresa',
    subtitulo: 'Cadastro completo de fornecedores, dados bancários, PIX e ficha em PDF',
    scope: 'area_cliente',
    ordem: 250,
    requiredSystemModule: 'fornecedores',
    requiredClientModules: ['fornecedores'],
    requiresPortalFlag: 'fornecedores',
    targetMainView: 'fornecedores',
    targetPortalTab: 'fornecedores',
    resumo: 'Cadastre e consulte fornecedores da empresa com dados fiscais, bancários e integração com pagamentos.',
  },
  {
    id: 'cli_emissoes_proprias',
    titulo: 'Recibos e Orçamentos Próprios',
    subtitulo: 'Emissão de recibos e propostas comerciais com a marca da sua empresa',
    scope: 'area_cliente',
    ordem: 260,
    requiredSystemModule: 'area',
    requiredClientModules: ['emissoes'],
    targetMainView: 'area',
    targetPortalTab: 'recibos',
    resumo: 'Emita recibos e orçamentos profissionais em PDF com a logomarca da empresa diretamente pelo portal.',
  },
  {
    id: 'cli_radar',
    titulo: 'RADAR de Notícias & Atualizações',
    subtitulo: 'Curadoria inteligente de notícias fiscais e empresariais para o seu segmento',
    scope: 'area_cliente',
    ordem: 270,
    requiredSystemModule: 'inteligencia',
    requiresRadar: true,
    targetMainView: 'inteligencia',
    targetPortalTab: 'experiencia',
    resumo: 'Acompanhe artigos e vídeos selecionados pelo escritório especialmente para o nicho da sua empresa.',
  },

  // =========================================================================
  // 4. FUNCIONALIDADES COMPARTILHADAS ENTRE ESCRITÓRIO E CLIENTES
  // =========================================================================
  {
    id: 'comp_pessoal_rh',
    titulo: 'Departamento Pessoal (Admissões & Folha)',
    subtitulo: 'Solicitações de admissão, férias, rescisão e conferência da folha de pagamento',
    scope: 'compartilhado',
    ordem: 310,
    requiredSystemModule: 'pessoal',
    requiredClientModules: ['pessoal'],
    requiresPortalFlag: 'rh',
    targetMainView: 'pessoal',
    targetPortalTab: 'rh',
    resumo: 'Fluxo colaborativo de pedidos de RH e disponibilização de holerites e guias trabalhistas.',
  },
  {
    id: 'comp_planos_contratos',
    titulo: 'Plano Contratado e Contrato Digital',
    subtitulo: 'Consulta de serviços contratados, assinatura eletrônica e honorários',
    scope: 'compartilhado',
    ordem: 320,
    requiredSystemModule: 'area',
    requiredClientModules: ['painel'],
    targetMainView: 'area',
    targetPortalTab: 'plano_contrato',
    resumo: 'Visualize o plano ativo, baixe o contrato em PDF e acompanhe o status da assinatura digital.',
  },
  {
    id: 'comp_conferencia_assinatura',
    titulo: 'Visualização PDF e Conferência Documental',
    subtitulo: 'Leitura integrada de documentos PDF, validação e aprovação entre cliente e contador',
    scope: 'compartilhado',
    ordem: 330,
    requiredSystemModule: 'area',
    requiredClientModules: ['documentos', 'relatorios', 'balancos'],
    targetMainView: 'area',
    targetPortalTab: 'relatorios',
    resumo: 'Como visualizar qualquer documento em PDF dentro do sistema, conferir status e baixar com segurança.',
  },
  {
    id: 'comp_atendimento',
    titulo: 'Atendimento e Pendências com o Escritório',
    subtitulo: 'Acompanhamento de solicitações do contador e canais oficiais de suporte',
    scope: 'compartilhado',
    ordem: 340,
    requiredSystemModule: 'area',
    requiredClientModules: ['obrigacoes', 'painel'],
    targetMainView: 'area',
    targetPortalTab: 'pendencias',
    resumo: 'Resolva pendências solicitadas pela contabilidade e acione o escritório pelos canais oficiais.',
  },
];

export const TUTORIAL_ITEMS: TutorialItem[] = [
  // =========================================================================
  // ADMINISTRATIVOS DO ESCRITÓRIO APEX
  // =========================================================================
  {
    id: 'tut-adm-painel-rotina',
    moduleId: 'adm_painel',
    scope: 'admin_escritorio',
    titulo: 'Leitura do Painel Executivo e Indicadores Diários',
    resumo: 'Identifique pendências urgentes, vencimentos de honorários e saúde da carteira em segundos.',
    duracaoEstimada: '3 min',
    nivel: 'essencial',
    versao: TUTORIAL_CATALOG_VERSION,
    atualizadoEm: '2026-12-01',
    dicaRapida: 'Use o seletor de empresa no topo para filtrar rapidamente todos os módulos operacionais.',
    passos: [
      {
        id: 'p1',
        titulo: 'Conferir KPIs de entrada',
        descricao: 'Observe os cartões executivos com receitas previstas, vencimentos próximos e empresas em implantação.',
        elementoTela: 'Painel Executivo → Faixa superior de indicadores',
        destaqueVisual: 'Cartões de receita recebida, inadimplência e documentos pendentes',
        acaoEsperada: 'Mapear prioridades do dia antes de abrir os módulos operacionais.',
        roteiroAudio: 'No Painel Executivo, comece pela faixa superior de indicadores. Ali você visualiza o total recebido no mês, os vencimentos pendentes e os documentos que aguardam conferência da equipe.',
      },
      {
        id: 'p2',
        titulo: 'Acompanhar alertas e agenda',
        descricao: 'Revise o bloco de obrigações próximas para evitar atrasos fiscais ou trabalhistas.',
        elementoTela: 'Painel Executivo → Próximos Vencimentos',
        destaqueVisual: 'Lista cronológica com status por cor e empresa vinculada',
        acaoEsperada: 'Clicar no item crítico para ir direto ao cliente ou obrigação.',
        roteiroAudio: 'Em seguida, verifique o quadro de Próximos Vencimentos. Cada item indica o prazo e a empresa responsável, permitindo agir antes do vencimento.',
      },
      {
        id: 'p3',
        titulo: 'Alternar rapidamente entre módulos',
        descricao: 'Use o menu lateral esquerdo para acessar Clientes, Contábil, Fiscal, Fornecedores e Área do Cliente.',
        elementoTela: 'Barra lateral esquerda → Navegação principal',
        destaqueVisual: 'Somente os módulos liberados para o seu perfil ficam visíveis',
        acaoEsperada: 'Navegar com fluidez respeitando seu nível de acesso.',
        roteiroAudio: 'Por fim, utilize a barra lateral esquerda para navegar entre os módulos liberados pelo Auditor Master para o seu perfil.',
      },
    ],
  },
  {
    id: 'tut-adm-crm-funil',
    moduleId: 'adm_crm',
    scope: 'admin_escritorio',
    titulo: 'Gestão de Leads e Conversão no CRM APEX',
    resumo: 'Cadastre oportunidades comerciais, acompanhe o funil Kanban e converta propostas em clientes.',
    duracaoEstimada: '4 min',
    nivel: 'intermediario',
    versao: TUTORIAL_CATALOG_VERSION,
    atualizadoEm: '2026-12-01',
    dicaRapida: 'Registre o regime tributário estimado no card do lead para agilizar a geração da proposta.',
    passos: [
      {
        id: 'p1',
        titulo: 'Registrar novo lead comercial',
        descricao: 'Abra o CRM APEX e clique em Novo Lead preenchendo nome da empresa, contato e origem.',
        elementoTela: 'CRM APEX → Botão Novo Lead',
        destaqueVisual: 'Formulário rápido de oportunidade com valor mensal estimado',
        acaoEsperada: 'Lead inserido na primeira coluna do funil.',
        roteiroAudio: 'Acesse o módulo CRM APEX e clique em Novo Lead. Informe o nome do contato, empresa e valor estimado dos honorários.',
      },
      {
        id: 'p2',
        titulo: 'Avançar etapas e registrar follow-up',
        descricao: 'Mova o card entre Prospecção, Proposta Enviada e Fechamento mantendo o histórico salvo.',
        elementoTela: 'CRM APEX → Quadro Kanban',
        destaqueVisual: 'Colunas de etapa com contagem de valor recorrente',
        acaoEsperada: 'Funil sempre atualizado para a diretoria do escritório.',
        roteiroAudio: 'Conforme o atendimento evoluir, avance o card pelas etapas do funil e registre o resumo de cada contato.',
      },
      {
        id: 'p3',
        titulo: 'Converter lead ganho em empresa cliente',
        descricao: 'Ao fechar contrato, conclua a conversão para criar o cadastro da empresa sem redigitação.',
        elementoTela: 'Detalhes do Lead → Converter em Cliente',
        destaqueVisual: 'Integração direta com o cadastro de Clientes',
        acaoEsperada: 'Empresa disponível no cadastro de Clientes para ativação do plano e portal.',
        roteiroAudio: 'Quando a proposta for aprovada, utilize a conversão direta para criar o cliente no sistema com os dados já preenchidos.',
      },
    ],
  },
  {
    id: 'tut-adm-equipe-auditor',
    moduleId: 'adm_equipe_auditoria',
    scope: 'admin_escritorio',
    titulo: 'Governança de Usuários, Vínculo por Empresa e Auditoria',
    resumo: 'Configure usuários internos e empresariais, defina módulos permitidos e audite operações.',
    duracaoEstimada: '4 min',
    nivel: 'avancado',
    versao: TUTORIAL_CATALOG_VERSION,
    atualizadoEm: '2026-12-02',
    dicaRapida: 'Somente o Auditor Master pode conceder ou revogar módulos da equipe e tutoriais de clientes.',
    preRequisitos: ['Perfil Auditor Master ativo'],
    passos: [
      {
        id: 'p1',
        titulo: 'Cadastrar ou editar integrante',
        descricao: 'Em Equipe e Auditoria, associe cada usuário ao seu papel e à empresa correspondente.',
        elementoTela: 'Equipe e Auditoria → Usuários e Permissões',
        destaqueVisual: 'Campo de vínculo obrigatório por empresa e perfil de acesso',
        acaoEsperada: 'Usuário identificado com clareza e isolado à empresa autorizada.',
        roteiroAudio: 'Na seção Equipe e Auditoria, clique em Novo Usuário ou edite um cadastro existente. Defina o perfil e vincule o usuário à empresa correspondente.',
      },
      {
        id: 'p2',
        titulo: 'Selecionar módulos permitidos',
        descricao: 'Marque exatamente quais módulos do escritório cada colaborador poderá visualizar e operar.',
        elementoTela: 'Modal de Usuário → Módulos Liberados',
        destaqueVisual: 'Grade limpa de módulos sem permissões duplicadas',
        acaoEsperada: 'A barra lateral e os tutoriais internos passam a refletir apenas o que foi autorizado.',
        roteiroAudio: 'Como Auditor Master, marque apenas os módulos necessários para a função do colaborador. O sistema restringe automaticamente menus e tutoriais internos.',
      },
      {
        id: 'p3',
        titulo: 'Auditar histórico de alterações',
        descricao: 'Consulte a aba Auditoria para rastrear quem executou cada operação, data, hora e empresa.',
        elementoTela: 'Equipe e Auditoria → Registro de Auditoria',
        destaqueVisual: 'Tabela filtrável por usuário, empresa e ação executada',
        acaoEsperada: 'Rastreabilidade completa para segurança e conformidade LGPD.',
        roteiroAudio: 'Sempre que precisar conferir uma alteração, acesse a aba de Auditoria para visualizar usuário, data, ação executada e empresa vinculada.',
      },
    ],
  },
  {
    id: 'tut-adm-config-backup',
    moduleId: 'adm_configuracoes',
    scope: 'admin_escritorio',
    titulo: 'Identidade Visual, Google Drive e Backup Seguro',
    resumo: 'Configure a marca do escritório, integre pastas no Google Drive e exporte backups completos.',
    duracaoEstimada: '3 min',
    nivel: 'intermediario',
    versao: TUTORIAL_CATALOG_VERSION,
    atualizadoEm: '2026-12-01',
    dicaRapida: 'Mantenha o backup agendado ativo para preservar contratos, lançamentos e configurações.',
    passos: [
      {
        id: 'p1',
        titulo: 'Personalizar marca e rodapé de PDFs',
        descricao: 'Em Configurações → Escritório, atualize logotipo, CNPJ, CRC e rodapé padrão dos documentos.',
        elementoTela: 'Configurações → Dados do Escritório',
        destaqueVisual: 'Prévia em tempo real da marca usada nos contratos e relatórios PDF',
        acaoEsperada: 'Todos os documentos gerados saem padronizados com a identidade do escritório.',
        roteiroAudio: 'Em Configurações do Escritório, envie a logomarca e revise os dados cadastrais. Essas informações aparecem automaticamente em todos os PDFs emitidos.',
      },
      {
        id: 'p2',
        titulo: 'Conectar Google Drive e pastas de clientes',
        descricao: 'Vincule sua conta Google para sincronizar automaticamente documentos enviados e recebidos.',
        elementoTela: 'Configurações → Google Drive',
        destaqueVisual: 'Status da conexão e mapeamento de pastas por empresa',
        acaoEsperada: 'Arquivos espelhados com segurança na nuvem do escritório.',
        roteiroAudio: 'Na aba Google Drive, conecte a conta do escritório para manter cópias sincronizadas das pastas de cada empresa cliente.',
      },
      {
        id: 'p3',
        titulo: 'Gerar cópia de segurança manual ou agendada',
        descricao: 'Acesse a aba Backup para baixar o snapshot completo ou configurar lembretes periódicos.',
        elementoTela: 'Configurações → Backup',
        destaqueVisual: 'Botão Exportar Backup Completo (.json)',
        acaoEsperada: 'Cópia local atualizada pronta para restauração em caso de necessidade.',
        roteiroAudio: 'Por segurança, acesse a aba Backup e realize exportações periódicas do banco de dados completo do sistema.',
      },
    ],
  },
  {
    id: 'tut-adm-solucoes-certidoes',
    moduleId: 'adm_solucoes',
    scope: 'admin_escritorio',
    titulo: 'Controle de Certidões e Portais Oficiais',
    resumo: 'Organize atalhos governamentais e monitore validade de certidões negativas dos clientes.',
    duracaoEstimada: '2 min',
    nivel: 'essencial',
    versao: TUTORIAL_CATALOG_VERSION,
    atualizadoEm: '2026-12-01',
    dicaRapida: 'Favorite os portais mais usados no dia a dia para mantê-los no topo da Central de Soluções.',
    passos: [
      {
        id: 'p1',
        titulo: 'Acessar portais oficiais',
        descricao: 'Abra Central de Soluções para consultar Receita Federal, e-CAC, FGTS Digital e juntas comerciais.',
        elementoTela: 'Central de Soluções → Portais Oficiais',
        destaqueVisual: 'Cartões categorizados com botão de favorito',
        acaoEsperada: 'Acesso centralizado sem depender de favoritos soltos no navegador.',
        roteiroAudio: 'Na Central de Soluções, você encontra os portais oficiais mais utilizados pela rotina contábil e pode marcar seus favoritos.',
      },
      {
        id: 'p2',
        titulo: 'Monitorar validade de certidões',
        descricao: 'Cadastre a data de vencimento das CNDs e anexe o PDF para visualização imediata.',
        elementoTela: 'Central de Soluções → Certidões',
        destaqueVisual: 'Indicador automático de certidão vigente, a vencer ou vencida',
        acaoEsperada: 'Renovação preventiva sem surpreender o cliente em licitações ou bancos.',
        roteiroAudio: 'Na aba Certidões, registre a validade de cada certidão negativa e anexe o PDF para consulta rápida.',
      },
    ],
  },

  // =========================================================================
  // OPERACIONAIS DO ESCRITÓRIO
  // =========================================================================
  {
    id: 'tut-op-clientes-planos',
    moduleId: 'op_clientes_contratos',
    scope: 'operacional_escritorio',
    titulo: 'Cadastro de Clientes, Planos, Contratos e Permissões',
    resumo: 'Gerencie todo o ciclo da empresa na guia unificada de Clientes: plano, contrato digital e portal.',
    duracaoEstimada: '4 min',
    nivel: 'essencial',
    versao: TUTORIAL_CATALOG_VERSION,
    atualizadoEm: '2026-12-02',
    dicaRapida: 'Planos e contratos funcionam exclusivamente na guia Planos e Contratos dentro de cada cliente.',
    passos: [
      {
        id: 'p1',
        titulo: 'Cadastrar ou abrir a empresa cliente',
        descricao: 'Em Clientes, busque pelo CNPJ ou razão social e abra o painel completo do cliente.',
        elementoTela: 'Clientes → Lista de Empresas',
        destaqueVisual: 'Ações rápidas: Editar, Permissões, Planos e Contratos e Portal',
        acaoEsperada: 'Acesso imediato a todos os dados cadastrais e fiscais da empresa.',
        roteiroAudio: 'No módulo Clientes, localize a empresa desejada ou cadastre uma nova. Todas as rotinas daquela empresa ficam centralizadas ali.',
      },
      {
        id: 'p2',
        titulo: 'Definir plano e gerar contrato digital',
        descricao: 'Abra a guia Planos e Contratos do cliente para configurar honorários e emitir o PDF sem testemunhas desnecessárias.',
        elementoTela: 'Cadastro do Cliente → Guia Planos e Contratos',
        destaqueVisual: 'Botões Gerar Contrato, Visualizar PDF e Assinatura Digital',
        acaoEsperada: 'Contrato vinculado automaticamente à empresa e disponível no Portal do Cliente.',
        roteiroAudio: 'Dentro do cliente, acesse a guia Planos e Contratos. Selecione o plano, ajuste os valores e gere o contrato em PDF pronto para assinatura.',
      },
      {
        id: 'p3',
        titulo: 'Configurar permissões e tutoriais da empresa',
        descricao: 'Clique em Permissões para escolher quais módulos do portal e quais tutoriais ficam liberados para aquela empresa.',
        elementoTela: 'Cliente → Modal de Permissões e Tutoriais',
        destaqueVisual: 'Matriz granular por módulo + controle de tutoriais integrado',
        acaoEsperada: 'Portal do cliente refletindo fielmente o escopo contratado.',
        roteiroAudio: 'No botão Permissões do cliente, habilite os módulos contratados. O Auditor Master também controla quais tutoriais aparecerão no portal dessa empresa.',
      },
    ],
  },
  {
    id: 'tut-op-contabil-livros',
    moduleId: 'op_contabil',
    scope: 'operacional_escritorio',
    titulo: 'Lançamentos, Conciliação OFX e Numeração Automática de Livros',
    resumo: 'Opere o módulo contábil simplificado com sequência automática de livros Diário e Razão.',
    duracaoEstimada: '4 min',
    nivel: 'intermediario',
    versao: TUTORIAL_CATALOG_VERSION,
    atualizadoEm: '2026-12-02',
    dicaRapida: 'Você pode editar o número inicial do primeiro livro; todos os livros seguintes seguem a sequência automaticamente.',
    passos: [
      {
        id: 'p1',
        titulo: 'Realizar lançamentos e conciliar extratos OFX',
        descricao: 'Na aba Lançamentos e Conciliação, importe arquivos OFX ou registre partidas dobradas vinculadas ao plano de contas.',
        elementoTela: 'Contábil → Lançamentos / Conciliação OFX',
        destaqueVisual: 'Verificação automática de débito = crédito antes de gravar',
        acaoEsperada: 'Movimentação contábil conciliada sem retrabalho.',
        roteiroAudio: 'No Módulo Contábil, utilize Lançamentos e Conciliação OFX para registrar a movimentação mensal já vinculada ao plano de contas da empresa.',
      },
      {
        id: 'p2',
        titulo: 'Emitir Livros com numeração automática sequencial',
        descricao: 'Em Livros Contábeis, defina ou ajuste o número inicial do primeiro livro e emita os próximos com numeração contínua automática.',
        elementoTela: 'Contábil → Livros Contábeis (Diário e Razão)',
        destaqueVisual: 'Controle sequencial com edição liberada do termo de abertura e encerramento inicial',
        acaoEsperada: 'Termos de abertura e encerramento consistentes em todos os exercícios.',
        roteiroAudio: 'Na aba Livros, informe a numeração do primeiro livro quando necessário. A partir dele, o sistema controla automaticamente a sequência dos próximos livros e gera o PDF pronto para visualização.',
      },
      {
        id: 'p3',
        titulo: 'Visualizar Balancete, DRE e Balanço em PDF',
        descricao: 'Abra Relatórios Contábeis para conferir os demonstrativos na tela ou abrir o documento em PDF.',
        elementoTela: 'Contábil → Demonstrações e Relatórios',
        destaqueVisual: 'Botão Visualizar PDF em todos os demonstrativos',
        acaoEsperada: 'Conferência rápida e entrega profissional ao empresário.',
        roteiroAudio: 'Por fim, acesse Demonstrações para visualizar Balancete, DRE e Balanço Patrimonial diretamente em PDF.',
      },
    ],
  },
  {
    id: 'tut-op-fiscal-xml',
    moduleId: 'op_fiscal',
    scope: 'operacional_escritorio',
    titulo: 'Importação de XML, Apuração e Guias Fiscais',
    resumo: 'Importe notas fiscais, confira a apuração do regime tributário e publique a guia na Área do Cliente.',
    duracaoEstimada: '3 min',
    nivel: 'intermediario',
    versao: TUTORIAL_CATALOG_VERSION,
    atualizadoEm: '2026-12-01',
    dicaRapida: 'Ao gerar uma guia fiscal, marque a visibilidade compartilhada para que ela apareça imediatamente no Portal do Cliente.',
    passos: [
      {
        id: 'p1',
        titulo: 'Importar notas fiscais XML',
        descricao: 'Carregue arquivos NF-e/NFS-e na aba Notas Fiscais para alimentar automaticamente o faturamento da competência.',
        elementoTela: 'Fiscal → Notas Fiscais (XML)',
        destaqueVisual: 'Área de upload em lote com leitura automática de impostos',
        acaoEsperada: 'Base fiscal consolidada por competência.',
        roteiroAudio: 'No Módulo Fiscal, importe os arquivos XML das notas de entrada e saída para compor automaticamente a base de cálculo do período.',
      },
      {
        id: 'p2',
        titulo: 'Conferir apuração e publicar guia',
        descricao: 'Valide o cálculo conforme o regime da empresa e envie a guia em PDF para a Área do Cliente.',
        elementoTela: 'Fiscal → Apuração & Guias',
        destaqueVisual: 'Resumo de tributos com botão Enviar para Área do Cliente',
        acaoEsperada: 'Cliente notificado com a guia pronta para pagamento dentro do prazo.',
        roteiroAudio: 'Revise os valores apurados na aba Apuração e publique a guia em PDF para a Área do Cliente com a data de vencimento correta.',
      },
    ],
  },
  {
    id: 'tut-op-fin-fornecedores',
    moduleId: 'op_financeiro_escritorio',
    scope: 'operacional_escritorio',
    titulo: 'Financeiro do Escritório e Cadastro de Fornecedores',
    resumo: 'Controle honorários a receber, contas a pagar e cadastre fornecedores completos com opção de liberação ao cliente.',
    duracaoEstimada: '3 min',
    nivel: 'essencial',
    versao: TUTORIAL_CATALOG_VERSION,
    atualizadoEm: '2026-12-03',
    dicaRapida: 'Fornecedores cadastrados para um cliente podem ser liberados no portal com um clique.',
    passos: [
      {
        id: 'p1',
        titulo: 'Acompanhar honorários e baixas',
        descricao: 'Em Financeiro, filtre cobranças abertas, vencidas ou pagas e registre baixas totais ou parciais com recibo PDF.',
        elementoTela: 'Financeiro → Contas a Receber / Contas a Pagar',
        destaqueVisual: 'Ações de baixa rápida e visualização de recibo em PDF',
        acaoEsperada: 'Caixa do escritório conciliado diariamente.',
        roteiroAudio: 'No módulo Financeiro, acompanhe honorários a receber e despesas do escritório, registrando baixas com geração automática de recibo em PDF.',
      },
      {
        id: 'p2',
        titulo: 'Gerenciar cadastro completo de Fornecedores',
        descricao: 'Acesse a aba Fornecedores para cadastrar dados fiscais, bancários, chave PIX e definir se o fornecedor fica visível no portal da empresa.',
        elementoTela: 'Menu Lateral → Fornecedores',
        destaqueVisual: 'Ficha completa com aba Bancário/PIX, Fiscal e PDF do fornecedor',
        acaoEsperada: 'Base organizada e reutilizável em Contas a Pagar.',
        roteiroAudio: 'Na aba Fornecedores, cadastre fornecedores do escritório ou de cada empresa cliente, incluindo dados bancários, PIX e retenções fiscais.',
      },
    ],
  },
  {
    id: 'tut-op-relatorios-pdf',
    moduleId: 'op_relatorios_agenda',
    scope: 'operacional_escritorio',
    titulo: 'Relatórios Gerenciais em PDF e Agenda de Obrigações',
    resumo: 'Emita relatórios executivos e dossiês em PDF e controle prazos na agenda contábil.',
    duracaoEstimada: '3 min',
    nivel: 'essencial',
    versao: TUTORIAL_CATALOG_VERSION,
    atualizadoEm: '2026-12-01',
    dicaRapida: 'Todo relatório pode ser visualizado em PDF diretamente na tela antes de baixar ou enviar ao cliente.',
    passos: [
      {
        id: 'p1',
        titulo: 'Selecionar relatório e filtros',
        descricao: 'Abra Relatórios, escolha a visão desejada (Financeiro, Clientes, Dossiê ou Fiscal/Contábil) e defina o período.',
        elementoTela: 'Relatórios → Barra de Categorias e Filtros',
        destaqueVisual: 'Botão Visualizar PDF e Exportar',
        acaoEsperada: 'Relatório preciso gerado em segundos.',
        roteiroAudio: 'No módulo Relatórios, selecione a categoria desejada, filtre por empresa ou competência e clique em Visualizar PDF.',
      },
      {
        id: 'p2',
        titulo: 'Acompanhar prazos na Agenda',
        descricao: 'Consulte vencimentos mensais e marque obrigações concluídas para manter o time alinhado.',
        elementoTela: 'Menu Lateral → Agenda',
        destaqueVisual: 'Calendário de obrigações com marcação de conclusão',
        acaoEsperada: 'Zero atrasos de guias e declarações.',
        roteiroAudio: 'Na Agenda, acompanhe todos os vencimentos do mês e marque cada obrigação assim que concluída.',
      },
    ],
  },

  // =========================================================================
  // ÁREA DO CLIENTE (EXIBIDOS AO CLIENTE SOMENTE SE CONTRATADO + AUTORIZADO)
  // =========================================================================
  {
    id: 'tut-cli-portal-navegacao',
    moduleId: 'cli_portal_geral',
    scope: 'area_cliente',
    titulo: 'Primeiros Passos no Seu Portal do Cliente',
    resumo: 'Conheça o painel principal da sua empresa, indicadores mensais e como navegar entre as abas liberadas.',
    duracaoEstimada: '2 min',
    nivel: 'essencial',
    versao: TUTORIAL_CATALOG_VERSION,
    atualizadoEm: '2026-12-03',
    dicaRapida: 'As abas exibidas no topo do portal correspondem exatamente aos serviços habilitados para sua empresa.',
    passos: [
      {
        id: 'p1',
        titulo: 'Consultar o resumo da empresa',
        descricao: 'Na aba Visão Geral, veja a situação atual da empresa, pendências em aberto e últimos documentos publicados.',
        elementoTela: 'Portal do Cliente → Aba Visão Geral',
        destaqueVisual: 'Cartões de resumo com situação cadastral, guias e envios recentes',
        acaoEsperada: 'Ter clareza imediata sobre o que exige atenção neste mês.',
        roteiroAudio: 'Bem-vindo ao Portal da sua empresa. Na aba Visão Geral, você encontra um resumo direto da situação cadastral, guias do mês e avisos importantes da contabilidade.',
      },
      {
        id: 'p2',
        titulo: 'Alternar entre as abas liberadas',
        descricao: 'Use a barra de abas superior para acessar documentos, financeiro, fornecedores, pessoal ou relatórios conforme sua liberação.',
        elementoTela: 'Portal do Cliente → Barra de Abas Superior',
        destaqueVisual: 'Abas organizadas por assunto com contadores de itens',
        acaoEsperada: 'Encontrar qualquer recurso em um clique.',
        roteiroAudio: 'No topo do portal, utilize as abas para navegar entre os recursos liberados para a sua empresa, como Pendências, Financeiro, Fornecedores e Central de Ajuda.',
      },
      {
        id: 'p3',
        titulo: 'Personalizar a marca da sua empresa',
        descricao: 'Quando habilitado em Minha Empresa, atualize logotipo e dados de contato usados nos seus documentos.',
        elementoTela: 'Portal do Cliente → Minha Empresa',
        destaqueVisual: 'Cartão cadastral com endereço, regime tributário e marca própria',
        acaoEsperada: 'Dados sempre atualizados para emissão de recibos e relatórios.',
        roteiroAudio: 'Na aba Minha Empresa, confira os dados cadastrais da sua organização e mantenha sua identidade visual sempre atualizada.',
      },
    ],
  },
  {
    id: 'tut-cli-documentos-guias',
    moduleId: 'cli_documentos_guias',
    scope: 'area_cliente',
    titulo: 'Como Baixar Guias de Impostos e Visualizar PDFs',
    resumo: 'Localize guias pendentes ou pagas, abra o PDF na tela para conferência e faça o download com segurança.',
    duracaoEstimada: '2 min',
    nivel: 'essencial',
    versao: TUTORIAL_CATALOG_VERSION,
    atualizadoEm: '2026-12-03',
    dicaRapida: 'Use o filtro "Vencidas" ou "Pendentes" na Central de Documentos para priorizar pagamentos do mês.',
    passos: [
      {
        id: 'p1',
        titulo: 'Abrir a Central de Documentos e Guias',
        descricao: 'Na aba Visão Geral, role até a Central de Documentos e selecione a sub-aba Guias ou Documentos.',
        elementoTela: 'Visão Geral → Central de Documentos e Guias',
        destaqueVisual: 'Filtros por situação (Todas, Pendentes, Vencidas, Pagas) e busca por nome',
        acaoEsperada: 'Listar rapidamente a guia desejada (DAS, FGTS, INSS, DARF, etc.).',
        roteiroAudio: 'Para acessar seus impostos, localize a Central de Documentos na tela inicial do portal e selecione a aba Guias. Você pode filtrar por pendentes, vencidas ou pagas.',
      },
      {
        id: 'p2',
        titulo: 'Visualizar o PDF antes de baixar',
        descricao: 'Clique em Visualizar PDF para conferir código de barras, competência e valor diretamente na tela.',
        elementoTela: 'Linha da Guia → Botão Visualizar PDF / Baixar',
        destaqueVisual: 'Leitor PDF integrado sem precisar sair do portal',
        acaoEsperada: 'Conferência segura do documento antes do pagamento.',
        roteiroAudio: 'Clique em Visualizar para abrir o PDF diretamente na tela, conferir a competência e o valor, e depois clique em Baixar quando quiser salvar o arquivo.',
      },
    ],
  },
  {
    id: 'tut-cli-enviar-arquivos',
    moduleId: 'cli_documentos_guias',
    scope: 'area_cliente',
    titulo: 'Como Enviar Documentos para a Contabilidade',
    resumo: 'Envie extratos bancários, notas fiscais e comprovantes pelo portal com protocolo imediato.',
    duracaoEstimada: '2 min',
    nivel: 'essencial',
    versao: TUTORIAL_CATALOG_VERSION,
    atualizadoEm: '2026-12-03',
    dicaRapida: 'Escolha a categoria correta antes de anexar o arquivo para acelerar a conferência contábil.',
    passos: [
      {
        id: 'p1',
        titulo: 'Escolher o tipo de documento',
        descricao: 'Na aba Envios da Central de Documentos, selecione a categoria correspondente (Extrato, NF, Comprovante, etc.).',
        elementoTela: 'Central de Documentos → Aba Envios → Tipo de Documento',
        destaqueVisual: 'Seletor de categoria do arquivo',
        acaoEsperada: 'Arquivo classificado corretamente já na entrada.',
        roteiroAudio: 'Para enviar arquivos ao escritório, acesse a aba Envios na Central de Documentos e escolha primeiro o tipo de documento que está enviando.',
      },
      {
        id: 'p2',
        titulo: 'Arrastar ou selecionar o arquivo',
        descricao: 'Arraste PDFs ou imagens para a área pontilhada ou clique para escolher no computador ou celular.',
        elementoTela: 'Área de Envio → Arrastar e Soltar Arquivos',
        destaqueVisual: 'Confirmação instantânea na lista de envios recentes',
        acaoEsperada: 'Documento entregue imediatamente ao escritório com data e hora registradas.',
        roteiroAudio: 'Agora arraste o arquivo para a caixa de envio ou clique para selecionar no seu dispositivo. O envio aparece na hora para a equipe contábil.',
      },
    ],
  },
  {
    id: 'tut-cli-fluxo-caixa',
    moduleId: 'cli_fluxo_caixa',
    scope: 'area_cliente',
    titulo: 'Registrando Entradas e Saídas no Fluxo de Caixa',
    resumo: 'Lance vendas, recebimentos e despesas do dia a dia e acompanhe o saldo real da sua empresa.',
    duracaoEstimada: '3 min',
    nivel: 'essencial',
    versao: TUTORIAL_CATALOG_VERSION,
    atualizadoEm: '2026-12-03',
    dicaRapida: 'Classifique corretamente a categoria e anexe o comprovante quando houver para facilitar sua contabilidade.',
    passos: [
      {
        id: 'p1',
        titulo: 'Abrir a aba Fluxo de Caixa',
        descricao: 'No topo do portal, clique em Fluxo de Caixa para visualizar entradas, saídas e saldo do período.',
        elementoTela: 'Portal do Cliente → Aba Fluxo de Caixa',
        destaqueVisual: 'Resumo de Total de Entradas, Total de Saídas e Saldo Líquido',
        acaoEsperada: 'Visão clara do resultado financeiro mensal.',
        roteiroAudio: 'Clique na aba Fluxo de Caixa no menu do portal. No topo, você acompanha imediatamente o total de entradas, saídas e o saldo do período.',
      },
      {
        id: 'p2',
        titulo: 'Registrar nova movimentação',
        descricao: 'Clique em Novo Lançamento, escolha Entrada ou Saída, informe data, valor, descrição e forma de pagamento.',
        elementoTela: 'Fluxo de Caixa → Botão Novo Lançamento',
        destaqueVisual: 'Formulário simplificado com categorias empresariais',
        acaoEsperada: 'Lançamento contabilizado instantaneamente nos gráficos do portal.',
        roteiroAudio: 'Para registrar uma movimentação, clique em Novo Lançamento, selecione se é Entrada ou Saída, preencha valor, data e descrição e salve.',
      },
      {
        id: 'p3',
        titulo: 'Filtrar e conferir o extrato mensal',
        descricao: 'Use os filtros de mês, tipo e busca para revisar lançamentos ou baixar comprovantes.',
        elementoTela: 'Fluxo de Caixa → Tabela de Movimentações',
        destaqueVisual: 'Filtros por competência e busca rápida',
        acaoEsperada: 'Controle financeiro organizado e pronto para conferência.',
        roteiroAudio: 'Utilize os filtros de período e busca para localizar qualquer lançamento e manter seu caixa sempre conferido.',
      },
    ],
  },
  {
    id: 'tut-cli-contas-pagar-receber',
    moduleId: 'cli_contas_pagar_receber',
    scope: 'area_cliente',
    titulo: 'Controlando Contas a Pagar e Contas a Receber',
    resumo: 'Cadastre compromissos futuros, acompanhe vencimentos e dê baixa sincronizando com o Fluxo de Caixa.',
    duracaoEstimada: '3 min',
    nivel: 'intermediario',
    versao: TUTORIAL_CATALOG_VERSION,
    atualizadoEm: '2026-12-03',
    dicaRapida: 'Ao marcar uma conta como paga ou recebida, o valor pode ser lançado automaticamente no seu Fluxo de Caixa.',
    passos: [
      {
        id: 'p1',
        titulo: 'Cadastrar uma conta futura',
        descricao: 'Acesse Contas a Pagar ou Contas a Receber e informe descrição, fornecedor ou cliente, valor e vencimento.',
        elementoTela: 'Portal → Contas a Pagar / Contas a Receber → Nova Conta',
        destaqueVisual: 'Seleção integrada com fornecedores cadastrados',
        acaoEsperada: 'Compromisso registrado na agenda financeira da empresa.',
        roteiroAudio: 'Nas abas Contas a Pagar e Contas a Receber, clique em Nova Conta para programar boletos, faturas ou recebimentos futuros com data de vencimento.',
      },
      {
        id: 'p2',
        titulo: 'Monitorar alertas de vencimento',
        descricao: 'Identifique rapidamente títulos vencidos, a vencer hoje ou já quitados pelos indicadores de status.',
        elementoTela: 'Lista de Contas → Filtros de Situação',
        destaqueVisual: 'Contadores de em aberto, vencidas e liquidadas',
        acaoEsperada: 'Previsibilidade de caixa sem surpresas.',
        roteiroAudio: 'Use os filtros de situação para enxergar rapidamente o que vence nesta semana e evitar juros ou atrasos.',
      },
      {
        id: 'p3',
        titulo: 'Dar baixa ao pagar ou receber',
        descricao: 'Clique em Marcar como Pago/Recebido para concluir o título e atualizar o caixa da empresa.',
        elementoTela: 'Linha da Conta → Ação Dar Baixa',
        destaqueVisual: 'Sincronização automática com o Fluxo de Caixa',
        acaoEsperada: 'Histórico financeiro sempre fiel à realidade bancária.',
        roteiroAudio: 'Quando o pagamento ou recebimento acontecer, clique em Dar Baixa para encerrar o título e refletir o valor no seu Fluxo de Caixa.',
      },
    ],
  },
  {
    id: 'tut-cli-fornecedores',
    moduleId: 'cli_fornecedores',
    scope: 'area_cliente',
    titulo: 'Cadastro e Consulta de Fornecedores da Empresa',
    resumo: 'Cadastre fornecedores completos com CNPJ/CPF, contatos, dados bancários, chave PIX e gere ficha em PDF.',
    duracaoEstimada: '3 min',
    nivel: 'essencial',
    versao: TUTORIAL_CATALOG_VERSION,
    atualizadoEm: '2026-12-05',
    dicaRapida: 'Fornecedores cadastrados aqui ficam disponíveis para seleção rápida na aba Contas a Pagar.',
    passos: [
      {
        id: 'p1',
        titulo: 'Acessar a aba Fornecedores',
        descricao: 'Clique em Fornecedores na barra do portal para ver os fornecedores ativos da sua empresa.',
        elementoTela: 'Portal do Cliente → Aba Fornecedores',
        destaqueVisual: 'Busca por nome, CNPJ/CPF, categoria e situação',
        acaoEsperada: 'Consulta rápida aos contatos e chaves PIX dos parceiros.',
        roteiroAudio: 'Na aba Fornecedores do portal, você consulta todos os fornecedores liberados para sua empresa, com busca por razão social, documento ou categoria.',
      },
      {
        id: 'p2',
        titulo: 'Cadastrar novo fornecedor completo',
        descricao: 'Quando autorizado a cadastrar, clique em Novo Fornecedor e preencha Identificação, Contatos, Endereço e Dados Bancários/PIX.',
        elementoTela: 'Fornecedores → Botão Novo Fornecedor',
        destaqueVisual: 'Formulário organizado em abas limpas sem campos confusos',
        acaoEsperada: 'Fornecedor salvo com todas as informações comerciais e de pagamento.',
        roteiroAudio: 'Clique em Novo Fornecedor para registrar dados cadastrais, telefone, WhatsApp, endereço completo e dados bancários ou chave PIX.',
      },
      {
        id: 'p3',
        titulo: 'Visualizar ficha completa em PDF',
        descricao: 'Clique no ícone de PDF em qualquer fornecedor para abrir a ficha cadastral completa pronta para conferência ou impressão.',
        elementoTela: 'Cartão/Linha do Fornecedor → Visualizar PDF',
        destaqueVisual: 'Ficha cadastral padronizada em PDF com dados bancários e fiscais',
        acaoEsperada: 'Compartilhamento ágil com o setor financeiro da empresa.',
        roteiroAudio: 'Você também pode clicar em Visualizar PDF para abrir a ficha completa do fornecedor a qualquer momento.',
      },
    ],
  },
  {
    id: 'tut-cli-emissoes',
    moduleId: 'cli_emissoes_proprias',
    scope: 'area_cliente',
    titulo: 'Emitindo Recibos e Orçamentos com sua Marca',
    resumo: 'Gere recibos e propostas comerciais em PDF prontos para enviar aos seus clientes pelo WhatsApp ou e-mail.',
    duracaoEstimada: '3 min',
    nivel: 'essencial',
    versao: TUTORIAL_CATALOG_VERSION,
    atualizadoEm: '2026-12-03',
    dicaRapida: 'Todos os recibos e orçamentos emitidos ficam arquivados com numeração sequencial para consulta futura.',
    passos: [
      {
        id: 'p1',
        titulo: 'Selecionar Emitir Recibos ou Orçamentos',
        descricao: 'Abra a aba correspondente no portal conforme o documento que deseja emitir.',
        elementoTela: 'Portal do Cliente → Emitir Recibos / Orçamentos',
        destaqueVisual: 'Histórico organizado com numeração automática',
        acaoEsperada: 'Acesso imediato ao formulário de emissão.',
        roteiroAudio: 'Para emitir um documento comercial, acesse a aba Emitir Recibos ou Orçamentos no topo do portal.',
      },
      {
        id: 'p2',
        titulo: 'Preencher cliente, itens e visualizar PDF',
        descricao: 'Informe destinatário, valores e condições; em seguida visualize o PDF com a logomarca da sua empresa.',
        elementoTela: 'Formulário de Emissão → Gerar e Visualizar PDF',
        destaqueVisual: 'Documento formatado profissionalmente pronto para envio',
        acaoEsperada: 'Documento salvo no histórico e pronto para compartilhar.',
        roteiroAudio: 'Preencha os dados do cliente, os serviços ou produtos e clique em gerar. O PDF é montado automaticamente com a marca da sua empresa.',
      },
    ],
  },
  {
    id: 'tut-cli-radar',
    moduleId: 'cli_radar',
    scope: 'area_cliente',
    titulo: 'Acompanhando Notícias e Atualizações no RADAR',
    resumo: 'Leia boletins e assista a conteúdos selecionados pelo escritório para o segmento da sua empresa.',
    duracaoEstimada: '2 min',
    nivel: 'essencial',
    versao: TUTORIAL_CATALOG_VERSION,
    atualizadoEm: '2026-12-03',
    dicaRapida: 'Filtre entre artigos e vídeos para consumir rapidamente as novidades que impactam seu negócio.',
    passos: [
      {
        id: 'p1',
        titulo: 'Abrir a aba RADAR',
        descricao: 'Clique em RADAR no menu do portal para acessar a curadoria ativa para o seu segmento.',
        elementoTela: 'Portal do Cliente → Aba RADAR',
        destaqueVisual: 'Feed curado por nicho empresarial sem excesso de ruído',
        acaoEsperada: 'Ficar atualizado sobre regras fiscais e oportunidades do setor.',
        roteiroAudio: 'Na aba RADAR, você encontra notícias, artigos e vídeos escolhidos especialmente para o ramo de atuação da sua empresa.',
      },
      {
        id: 'p2',
        titulo: 'Filtrar e ler o conteúdo completo',
        descricao: 'Use os filtros de formato ou tema e clique no item desejado para abrir a leitura.',
        elementoTela: 'RADAR → Cartões de Artigos e Vídeos',
        destaqueVisual: 'Resumo executivo com indicação de fonte e tema',
        acaoEsperada: 'Informação prática para decisões empresariais.',
        roteiroAudio: 'Clique sobre qualquer artigo ou vídeo para abrir o conteúdo completo e acompanhar as novidades relevantes para o seu negócio.',
      },
    ],
  },

  // =========================================================================
  // COMPARTILHADOS ESCRITÓRIO <-> CLIENTE
  // =========================================================================
  {
    id: 'tut-comp-pessoal-solicitacoes',
    moduleId: 'comp_pessoal_rh',
    scope: 'compartilhado',
    titulo: 'Solicitações de Departamento Pessoal (Admissão, Férias e Rescisão)',
    resumo: 'Envie solicitações trabalhistas estruturadas e acompanhe o andamento junto ao Departamento Pessoal.',
    duracaoEstimada: '3 min',
    nivel: 'essencial',
    versao: TUTORIAL_CATALOG_VERSION,
    atualizadoEm: '2026-12-03',
    dicaRapida: 'Envie pedidos de admissão com pelo menos 48 horas de antecedência para cumprir o prazo do eSocial.',
    passos: [
      {
        id: 'p1',
        titulo: 'Abrir o módulo Pessoal',
        descricao: 'Acesse a aba Pessoal no portal (ou Departamento Pessoal no escritório) para visualizar solicitações e folhas.',
        elementoTela: 'Pessoal → Solicitações de RH',
        destaqueVisual: 'Contadores de solicitações abertas e folhas disponíveis',
        acaoEsperada: 'Visão unificada da rotina trabalhista da empresa.',
        roteiroAudio: 'Na aba Pessoal, você centraliza todas as solicitações de admissão, férias, alterações salariais e rescisões em um único lugar.',
      },
      {
        id: 'p2',
        titulo: 'Registrar nova solicitação e anexar documentos',
        descricao: 'Selecione o tipo de solicitação, informe os dados do colaborador e anexe os documentos obrigatórios.',
        elementoTela: 'Pessoal → Botão Nova Solicitação',
        destaqueVisual: 'Checklist de documentos necessários por tipo de evento',
        acaoEsperada: 'Pedido protocolado diretamente na fila do Departamento Pessoal.',
        roteiroAudio: 'Clique em Nova Solicitação, escolha o tipo de pedido, informe os dados do colaborador e anexe os documentos solicitados.',
      },
      {
        id: 'p3',
        titulo: 'Consultar folhas e holerites em PDF',
        descricao: 'Na aba Folhas de Pagamento, visualize e baixe os arquivos liberados pelo escritório.',
        elementoTela: 'Pessoal → Folhas e Comprovantes',
        destaqueVisual: 'Visualizador PDF integrado por competência',
        acaoEsperada: 'Holerites e guias sempre organizados por mês.',
        roteiroAudio: 'Para acessar holerites e resumos da folha, abra a aba Folhas de Pagamento e clique em Visualizar PDF na competência desejada.',
      },
    ],
  },
  {
    id: 'tut-comp-plano-contrato',
    moduleId: 'comp_planos_contratos',
    scope: 'compartilhado',
    titulo: 'Consulta de Plano Contratado e Contrato Digital em PDF',
    resumo: 'Acompanhe o plano ativo da empresa, escopo de serviços e assinatura eletrônica do contrato.',
    duracaoEstimada: '2 min',
    nivel: 'essencial',
    versao: TUTORIAL_CATALOG_VERSION,
    atualizadoEm: '2026-12-03',
    dicaRapida: 'Você pode visualizar o contrato completo em PDF a qualquer momento pela aba Plano e Contrato.',
    passos: [
      {
        id: 'p1',
        titulo: 'Abrir a aba Plano e Contrato',
        descricao: 'Visualize o nome do plano, periodicidade, benefícios incluídos e status do contrato atual.',
        elementoTela: 'Aba Plano e Contrato',
        destaqueVisual: 'Resumo transparente dos serviços contratados',
        acaoEsperada: 'Transparência total sobre o escopo da prestação de serviços.',
        roteiroAudio: 'Na aba Plano e Contrato, você consulta os detalhes do plano contratado, benefícios inclusos e situação da vigência.',
      },
      {
        id: 'p2',
        titulo: 'Visualizar ou baixar o contrato em PDF',
        descricao: 'Clique em Visualizar PDF para ler todas as cláusulas e conferir o registro de assinatura digital.',
        elementoTela: 'Cartão do Contrato → Visualizar PDF',
        destaqueVisual: 'Protocolo e hash de validação da assinatura quando assinado',
        acaoEsperada: 'Via oficial sempre acessível sem depender de e-mails antigos.',
        roteiroAudio: 'Clique em Visualizar PDF para abrir o contrato completo na tela e verificar o protocolo de assinatura eletrônica.',
      },
    ],
  },
  {
    id: 'tut-comp-conferencia-pdf',
    moduleId: 'comp_conferencia_assinatura',
    scope: 'compartilhado',
    titulo: 'Visualização de Documentos em PDF e Relatórios',
    resumo: 'Aprenda a abrir, inspecionar, imprimir e baixar relatórios, balanços e documentos PDF dentro do sistema.',
    duracaoEstimada: '2 min',
    nivel: 'essencial',
    versao: TUTORIAL_CATALOG_VERSION,
    atualizadoEm: '2026-12-04',
    dicaRapida: 'Todos os módulos contam com leitor PDF integrado para conferência rápida antes de baixar.',
    passos: [
      {
        id: 'p1',
        titulo: 'Localizar o documento ou relatório',
        descricao: 'Acesse Relatórios, Documentos, Fornecedores ou Contratos e clique no botão Visualizar PDF.',
        elementoTela: 'Qualquer Módulo → Botão Visualizar PDF',
        destaqueVisual: 'Modal de pré-visualização com controles de leitura e download',
        acaoEsperada: 'Documento aberto instantaneamente sem perder a tela atual.',
        roteiroAudio: 'Sempre que encontrar o botão Visualizar PDF em guias, relatórios, contratos ou fichas, clique nele para abrir o documento na própria tela.',
      },
      {
        id: 'p2',
        titulo: 'Conferir e baixar com segurança',
        descricao: 'Revise os dados apresentados no leitor e utilize o botão Baixar PDF quando desejar salvar uma cópia.',
        elementoTela: 'Leitor PDF → Barra Superior de Ações',
        destaqueVisual: 'Botões Baixar PDF e Fechar sempre acessíveis',
        acaoEsperada: 'Conferência prática e sem downloads desnecessários.',
        roteiroAudio: 'Dentro do leitor, revise o conteúdo com calma e clique em Baixar PDF somente quando precisar guardar uma cópia no seu computador ou celular.',
      },
    ],
  },
  {
    id: 'tut-comp-pendencias-atendimento',
    moduleId: 'comp_atendimento',
    scope: 'compartilhado',
    titulo: 'Resolvendo Pendências e Falando com o Escritório',
    resumo: 'Acompanhe solicitações pendentes do contador e saiba como responder rapidamente pelo portal.',
    duracaoEstimada: '2 min',
    nivel: 'essencial',
    versao: TUTORIAL_CATALOG_VERSION,
    atualizadoEm: '2026-12-03',
    dicaRapida: 'Priorize os itens marcados "Em atraso" na aba Pendências para manter suas obrigações em dia.',
    passos: [
      {
        id: 'p1',
        titulo: 'Verificar a lista de pendências abertas',
        descricao: 'Acesse a aba Pendências para visualizar documentos ou confirmações aguardadas pela contabilidade.',
        elementoTela: 'Portal do Cliente → Aba Pendências',
        destaqueVisual: 'Filtros Todas, Em atraso e No prazo com prazo de entrega',
        acaoEsperada: 'Identificar exatamente o que falta enviar neste mês.',
        roteiroAudio: 'Abra a aba Pendências para conferir todas as solicitações feitas pela contabilidade, organizadas entre itens em atraso e itens no prazo.',
      },
      {
        id: 'p2',
        titulo: 'Enviar o item solicitado ou acionar o atendimento',
        descricao: 'Anexe o arquivo solicitado pela Central de Documentos ou fale com o escritório pelo botão de WhatsApp ou e-mail.',
        elementoTela: 'Cabeçalho do Portal → Contatos do Escritório',
        destaqueVisual: 'Atalhos diretos para WhatsApp e e-mail oficial do escritório',
        acaoEsperada: 'Pendência resolvida rapidamente com registro organizado.',
        roteiroAudio: 'Se tiver qualquer dúvida sobre uma pendência, utilize os contatos oficiais do escritório no topo do portal para falar diretamente com a equipe.',
      },
    ],
  },
];

export const getTutorialModuleById = (
  moduleId: string,
  modules: TutorialModuleDefinition[] = TUTORIAL_MODULES,
): TutorialModuleDefinition | undefined => modules.find((m) => m.id === moduleId);

export const getTutorialById = (
  tutorialId: string,
  items: TutorialItem[] = TUTORIAL_ITEMS,
): TutorialItem | undefined => items.find((t) => t.id === tutorialId);

export const getClientEligibleModules = (
  modules: TutorialModuleDefinition[] = TUTORIAL_MODULES,
): TutorialModuleDefinition[] =>
  modules
    .filter((m) => isClientEligibleScope(m.scope))
    .sort((a, b) => a.ordem - b.ordem);

export const getClientEligibleTutorials = (
  items: TutorialItem[] = TUTORIAL_ITEMS,
): TutorialItem[] => items.filter((t) => isClientEligibleScope(t.scope));

/**
 * Determina quais módulos de tutoriais (dentre área do cliente + compartilhados)
 * estão efetivamente contratados/habilitados no cadastro da empresa cliente.
 * Se a empresa estiver inativa ou com o portal bloqueado, retorna conjunto vazio.
 */
export const getClientContractedTutorialModuleIds = (
  client: Client | null | undefined,
  defaultPerms: PortalPermissions,
  modules: TutorialModuleDefinition[] = TUTORIAL_MODULES,
): Set<TutorialModuleId> => {
  const result = new Set<TutorialModuleId>();
  if (!client || client.st === 'inativo' || !client.pt?.on) {
    return result;
  }

  const perms: PortalPermissions = { ...defaultPerms, ...(client.pt?.p || {}) };
  const granular = resolveClientGranularPermissions(client, defaultPerms);

  for (const mod of modules) {
    if (!isClientEligibleScope(mod.scope)) continue;

    if (mod.requiresRadar) {
      if (isClientRadarEnabled(client)) {
        result.add(mod.id);
      }
      continue;
    }

    if (mod.requiresPortalFlag && !perms[mod.requiresPortalFlag]) {
      continue;
    }

    if (mod.id === 'cli_emissoes_proprias') {
      const hasAnyEmission = Boolean(perms.emitRec || perms.emitOrc);
      if (hasAnyEmission && canClientAccessModule(client, defaultPerms, 'emissoes')) {
        result.add(mod.id);
      }
      continue;
    }

    if (mod.id === 'cli_contas_pagar_receber') {
      const hasPayables =
        Boolean(perms.contasPagar) && canClientAccessModule(client, defaultPerms, 'contas_pagar');
      const hasReceivables =
        Boolean(perms.contasReceber) &&
        canClientAccessModule(client, defaultPerms, 'contas_receber');
      if (hasPayables || hasReceivables) {
        result.add(mod.id);
      }
      continue;
    }

    if (mod.id === 'cli_documentos_guias') {
      const hasDocs = Boolean(perms.doc || perms.up) && granular.modules.documentos;
      const hasGuides = Boolean(perms.gui) && granular.modules.fiscal;
      if (hasDocs || hasGuides) {
        result.add(mod.id);
      }
      continue;
    }

    if (mod.requiredClientModules && mod.requiredClientModules.length > 0) {
      const hasAnyRequired = mod.requiredClientModules.some((mk) =>
        canClientAccessModule(client, defaultPerms, mk),
      );
      if (hasAnyRequired) {
        result.add(mod.id);
      }
    } else {
      result.add(mod.id);
    }
  }

  return result;
};

/**
 * Cria a configuração inicial de acesso a tutoriais para uma empresa cliente
 * que ainda não possui política salva. Somente módulos elegíveis ao cliente
 * e efetivamente contratados/habilitados iniciam liberados — nunca módulos internos APEX.
 */
export const createDefaultClientTutorialConfig = (
  client: Client,
  defaultPerms: PortalPermissions,
  catalogModules: TutorialModuleDefinition[] = TUTORIAL_MODULES,
  catalogItems: TutorialItem[] = TUTORIAL_ITEMS,
  catalogVersion: string = TUTORIAL_CATALOG_VERSION,
): ClientTutorialAccessConfig => {
  const contracted = getClientContractedTutorialModuleIds(client, defaultPerms, catalogModules);
  const eligibleModules = getClientEligibleModules(catalogModules);
  const eligibleTutorials = getClientEligibleTutorials(catalogItems);

  const enabledModules: Record<string, boolean> = {};
  for (const mod of eligibleModules) {
    enabledModules[mod.id] = contracted.has(mod.id);
  }

  const enabledTutorials: Record<string, boolean> = {};
  const knownTutorialIds: string[] = [];
  for (const item of eligibleTutorials) {
    knownTutorialIds.push(item.id);
    enabledTutorials[item.id] = contracted.has(item.moduleId);
  }

  return {
    enabledModules,
    enabledTutorials,
    acknowledgedCatalogVersion: catalogVersion,
    knownTutorialIds,
  };
};

export interface SyncClientTutorialResult {
  config: ClientTutorialAccessConfig;
  pendingNewTutorials: TutorialItem[];
  pendingNewModules: TutorialModuleDefinition[];
  removedTutorialIds: string[];
  hasCatalogChanges: boolean;
}

/**
 * Motor de Atualização Automática (Requisito 5):
 * - Preserva integralmente as permissões já configuradas para o cliente.
 * - Remove IDs de tutoriais que não existem mais no catálogo.
 * - NUNCA libera automaticamente novos módulos ou novos tutoriais criados em atualizações:
 *   eles ficam marcados como `false` e listados em `pendingNewTutorials` até autorização
 *   expressa do Auditor Master.
 * - NUNCA aceita IDs de módulos/tutoriais internos do escritório (`admin_escritorio` / `operacional_escritorio`).
 */
export const syncClientTutorialConfigWithCatalog = (
  existing: ClientTutorialAccessConfig | undefined,
  client: Client,
  defaultPerms: PortalPermissions,
  catalogModules: TutorialModuleDefinition[] = TUTORIAL_MODULES,
  catalogItems: TutorialItem[] = TUTORIAL_ITEMS,
  catalogVersion: string = TUTORIAL_CATALOG_VERSION,
): SyncClientTutorialResult => {
  if (!existing) {
    const initial = createDefaultClientTutorialConfig(
      client,
      defaultPerms,
      catalogModules,
      catalogItems,
      catalogVersion,
    );
    return {
      config: initial,
      pendingNewTutorials: [],
      pendingNewModules: [],
      removedTutorialIds: [],
      hasCatalogChanges: false,
    };
  }

  const eligibleModules = getClientEligibleModules(catalogModules);
  const eligibleModuleIds = new Set(eligibleModules.map((m) => m.id));
  const eligibleTutorials = getClientEligibleTutorials(catalogItems);
  const eligibleTutorialIds = new Set(eligibleTutorials.map((t) => t.id));

  const knownSet = new Set(
    Array.isArray(existing.knownTutorialIds)
      ? existing.knownTutorialIds
      : Object.keys(existing.enabledTutorials || {}),
  );

  const nextEnabledModules: Record<string, boolean> = {};
  const pendingNewModules: TutorialModuleDefinition[] = [];
  for (const mod of eligibleModules) {
    if (Object.prototype.hasOwnProperty.call(existing.enabledModules || {}, mod.id)) {
      nextEnabledModules[mod.id] = Boolean(existing.enabledModules[mod.id]);
    } else {
      // Novo módulo detectado no catálogo: bloqueado por padrão até autorização do Auditor Master
      nextEnabledModules[mod.id] = false;
      pendingNewModules.push(mod);
    }
  }

  const nextEnabledTutorials: Record<string, boolean> = {};
  const pendingNewTutorials: TutorialItem[] = [];
  for (const item of eligibleTutorials) {
    if (!eligibleModuleIds.has(item.moduleId)) continue;
    const isKnown =
      knownSet.has(item.id) ||
      Object.prototype.hasOwnProperty.call(existing.enabledTutorials || {}, item.id);
    if (isKnown) {
      nextEnabledTutorials[item.id] = Boolean(existing.enabledTutorials?.[item.id]);
    } else {
      // Novo tutorial detectado no catálogo: bloqueado por padrão até autorização do Auditor Master
      nextEnabledTutorials[item.id] = false;
      pendingNewTutorials.push(item);
    }
  }

  const removedTutorialIds = Object.keys(existing.enabledTutorials || {}).filter(
    (id) => !eligibleTutorialIds.has(id),
  );

  const sanitizedKnownIds = Array.from(knownSet).filter((id) => eligibleTutorialIds.has(id));

  const hasCatalogChanges =
    pendingNewTutorials.length > 0 ||
    pendingNewModules.length > 0 ||
    removedTutorialIds.length > 0 ||
    existing.acknowledgedCatalogVersion !== catalogVersion;

  return {
    config: {
      enabledModules: nextEnabledModules,
      enabledTutorials: nextEnabledTutorials,
      acknowledgedCatalogVersion: existing.acknowledgedCatalogVersion || catalogVersion,
      knownTutorialIds: sanitizedKnownIds,
      updatedAt: existing.updatedAt,
      updatedBy: existing.updatedBy,
    },
    pendingNewTutorials,
    pendingNewModules,
    removedTutorialIds,
    hasCatalogChanges,
  };
};

/**
 * Alterna um módulo completo de tutoriais para uma empresa cliente.
 * Bloqueia automaticamente a ativação caso o módulo não seja elegível ao cliente
 * ou não esteja contratado/habilitado no cadastro da empresa.
 */
export const toggleClientTutorialModule = (
  existing: ClientTutorialAccessConfig | undefined,
  moduleId: TutorialModuleId,
  enabled: boolean,
  client: Client,
  defaultPerms: PortalPermissions,
  actorName: string,
  catalogModules: TutorialModuleDefinition[] = TUTORIAL_MODULES,
  catalogItems: TutorialItem[] = TUTORIAL_ITEMS,
  catalogVersion: string = TUTORIAL_CATALOG_VERSION,
): ClientTutorialAccessConfig => {
  const synced = syncClientTutorialConfigWithCatalog(
    existing,
    client,
    defaultPerms,
    catalogModules,
    catalogItems,
    catalogVersion,
  ).config;

  const mod = getTutorialModuleById(moduleId, catalogModules);
  if (!mod || !isClientEligibleScope(mod.scope)) {
    return synced;
  }

  const contracted = getClientContractedTutorialModuleIds(client, defaultPerms, catalogModules);
  const effectiveEnabled = enabled && contracted.has(moduleId);

  const nextEnabledModules = {
    ...synced.enabledModules,
    [moduleId]: effectiveEnabled,
  };
  const nextEnabledTutorials = { ...synced.enabledTutorials };
  const knownSet = new Set(synced.knownTutorialIds);

  for (const item of catalogItems) {
    if (item.moduleId === moduleId && isClientEligibleScope(item.scope)) {
      nextEnabledTutorials[item.id] = effectiveEnabled;
      knownSet.add(item.id);
    }
  }

  return {
    ...synced,
    enabledModules: nextEnabledModules,
    enabledTutorials: nextEnabledTutorials,
    knownTutorialIds: Array.from(knownSet),
    updatedAt: new Date().toISOString(),
    updatedBy: actorName,
  };
};

/**
 * Alterna a liberação de um tutorial individual para uma empresa cliente.
 * Mantém a flag do módulo sincronizada (ativo se >= 1 tutorial do módulo estiver ativo).
 */
export const toggleClientSingleTutorial = (
  existing: ClientTutorialAccessConfig | undefined,
  tutorialId: string,
  enabled: boolean,
  client: Client,
  defaultPerms: PortalPermissions,
  actorName: string,
  catalogModules: TutorialModuleDefinition[] = TUTORIAL_MODULES,
  catalogItems: TutorialItem[] = TUTORIAL_ITEMS,
  catalogVersion: string = TUTORIAL_CATALOG_VERSION,
): ClientTutorialAccessConfig => {
  const synced = syncClientTutorialConfigWithCatalog(
    existing,
    client,
    defaultPerms,
    catalogModules,
    catalogItems,
    catalogVersion,
  ).config;

  const tutorial = getTutorialById(tutorialId, catalogItems);
  if (!tutorial || !isClientEligibleScope(tutorial.scope)) {
    return synced;
  }

  const contracted = getClientContractedTutorialModuleIds(client, defaultPerms, catalogModules);
  const effectiveEnabled = enabled && contracted.has(tutorial.moduleId);

  const nextEnabledTutorials = {
    ...synced.enabledTutorials,
    [tutorialId]: effectiveEnabled,
  };
  const knownSet = new Set(synced.knownTutorialIds);
  knownSet.add(tutorialId);

  const siblingTutorials = catalogItems.filter(
    (item) => item.moduleId === tutorial.moduleId && isClientEligibleScope(item.scope),
  );
  const anySiblingEnabled = siblingTutorials.some((item) =>
    Boolean(nextEnabledTutorials[item.id]),
  );

  return {
    ...synced,
    enabledModules: {
      ...synced.enabledModules,
      [tutorial.moduleId]: anySiblingEnabled,
    },
    enabledTutorials: nextEnabledTutorials,
    knownTutorialIds: Array.from(knownSet),
    updatedAt: new Date().toISOString(),
    updatedBy: actorName,
  };
};

/**
 * Marca novos tutoriais como revisados pelo Auditor Master sem liberá-los automaticamente
 * (ou liberando apenas os IDs explicitamente escolhidos).
 */
export const acknowledgePendingCatalogTutorials = (
  existing: ClientTutorialAccessConfig | undefined,
  approveTutorialIds: string[],
  client: Client,
  defaultPerms: PortalPermissions,
  actorName: string,
  catalogModules: TutorialModuleDefinition[] = TUTORIAL_MODULES,
  catalogItems: TutorialItem[] = TUTORIAL_ITEMS,
  catalogVersion: string = TUTORIAL_CATALOG_VERSION,
): ClientTutorialAccessConfig => {
  const syncedResult = syncClientTutorialConfigWithCatalog(
    existing,
    client,
    defaultPerms,
    catalogModules,
    catalogItems,
    catalogVersion,
  );
  const contracted = getClientContractedTutorialModuleIds(client, defaultPerms, catalogModules);
  const approveSet = new Set(approveTutorialIds);

  const nextEnabledTutorials = { ...syncedResult.config.enabledTutorials };
  const nextEnabledModules = { ...syncedResult.config.enabledModules };
  const knownSet = new Set(syncedResult.config.knownTutorialIds);

  for (const item of syncedResult.pendingNewTutorials) {
    knownSet.add(item.id);
    if (approveSet.has(item.id) && contracted.has(item.moduleId)) {
      nextEnabledTutorials[item.id] = true;
      nextEnabledModules[item.moduleId] = true;
    } else {
      nextEnabledTutorials[item.id] = false;
    }
  }

  return {
    enabledModules: nextEnabledModules,
    enabledTutorials: nextEnabledTutorials,
    acknowledgedCatalogVersion: catalogVersion,
    knownTutorialIds: Array.from(knownSet),
    updatedAt: new Date().toISOString(),
    updatedBy: actorName,
  };
};

/**
 * Resolve os tutoriais visíveis na Área do Cliente / Portal do Cliente (fail-closed):
 * 1. Empresa inativa ou portal desligado -> retorna lista vazia.
 * 2. Nunca retorna tutoriais de `admin_escritorio` ou `operacional_escritorio`.
 * 3. Interseção estrita: módulo deve estar contratado/habilitado na empresa E o tutorial
 *    deve estar explicitamente autorizado na política da empresa.
 */
export const resolveVisibleClientTutorials = ({
  client,
  defaultPerms,
  search = '',
  moduleFilter = 'todos',
  catalogModules = TUTORIAL_MODULES,
  catalogItems = TUTORIAL_ITEMS,
  catalogVersion = TUTORIAL_CATALOG_VERSION,
}: {
  client: Client | null | undefined;
  defaultPerms: PortalPermissions;
  search?: string;
  moduleFilter?: string;
  catalogModules?: TutorialModuleDefinition[];
  catalogItems?: TutorialItem[];
  catalogVersion?: string;
}): {
  modules: TutorialModuleDefinition[];
  tutorials: TutorialItem[];
  contractedModuleIds: Set<TutorialModuleId>;
} => {
  if (!client || client.st === 'inativo' || !client.pt?.on) {
    return { modules: [], tutorials: [], contractedModuleIds: new Set() };
  }

  const contracted = getClientContractedTutorialModuleIds(client, defaultPerms, catalogModules);
  const synced = syncClientTutorialConfigWithCatalog(
    client.tutorialAccess,
    client,
    defaultPerms,
    catalogModules,
    catalogItems,
    catalogVersion,
  ).config;

  const q = search.trim().toLowerCase();

  const authorizedTutorials = catalogItems.filter((item) => {
    if (!isClientEligibleScope(item.scope)) return false;
    if (!contracted.has(item.moduleId)) return false;
    if (!synced.enabledTutorials[item.id]) return false;
    return true;
  });

  const authorizedModuleIds = new Set(authorizedTutorials.map((t) => t.moduleId));
  const modules = catalogModules
    .filter((m) => isClientEligibleScope(m.scope) && authorizedModuleIds.has(m.id))
    .sort((a, b) => a.ordem - b.ordem);

  const tutorials = authorizedTutorials.filter((item) => {
    if (moduleFilter !== 'todos' && item.moduleId !== moduleFilter) return false;
    if (!q) return true;
    const mod = getTutorialModuleById(item.moduleId, catalogModules);
    const haystack = [
      item.titulo,
      item.resumo,
      item.dicaRapida,
      mod?.titulo || '',
      mod?.subtitulo || '',
      ...item.passos.map((p) => `${p.titulo} ${p.descricao}`),
    ]
      .join(' ')
      .toLowerCase();
    return haystack.includes(q);
  });

  return { modules, tutorials, contractedModuleIds: contracted };
};

/**
 * Resolve os tutoriais visíveis no painel do escritório APEX conforme o perfil e os módulos
 * autorizados ao usuário autenticado:
 * - Auditor Master visualiza todos os 4 escopos e todos os módulos.
 * - Demais integrantes do escritório visualizam somente tutoriais vinculados aos módulos
 *   liberados em `allowedSystemModules`.
 * - Se `isCompanyRestricted` estiver ativo (usuário vinculado exclusivamente a uma empresa),
 *   oculta módulos administrativos/operacionais exclusivos do escritório.
 */
export const resolveVisibleOfficeTutorials = ({
  userRole,
  allowedSystemModules,
  isCompanyRestricted = false,
  scopeFilter = 'todos',
  moduleFilter = 'todos',
  search = '',
  catalogModules = TUTORIAL_MODULES,
  catalogItems = TUTORIAL_ITEMS,
}: {
  userRole: UserRole;
  allowedSystemModules: SystemModuleKey[];
  isCompanyRestricted?: boolean;
  scopeFilter?: TutorialScope | 'todos';
  moduleFilter?: string;
  search?: string;
  catalogModules?: TutorialModuleDefinition[];
  catalogItems?: TutorialItem[];
}): {
  modules: TutorialModuleDefinition[];
  tutorials: TutorialItem[];
} => {
  const isMaster = isAuditorMaster(userRole) && !isCompanyRestricted;
  const allowedSet = new Set<SystemModuleKey>(allowedSystemModules);

  const visibleModules = catalogModules
    .filter((mod) => {
      if (isCompanyRestricted && !isClientEligibleScope(mod.scope)) {
        return false;
      }
      if (!isMaster && mod.requiredSystemModule && !allowedSet.has(mod.requiredSystemModule)) {
        return false;
      }
      return true;
    })
    .sort((a, b) => a.ordem - b.ordem);

  const visibleModuleIds = new Set(visibleModules.map((m) => m.id));
  const q = search.trim().toLowerCase();

  const tutorials = catalogItems.filter((item) => {
    if (!visibleModuleIds.has(item.moduleId)) return false;
    if (scopeFilter !== 'todos' && item.scope !== scopeFilter) return false;
    if (moduleFilter !== 'todos' && item.moduleId !== moduleFilter) return false;
    if (!q) return true;
    const mod = getTutorialModuleById(item.moduleId, catalogModules);
    const haystack = [
      item.titulo,
      item.resumo,
      item.dicaRapida,
      mod?.titulo || '',
      mod?.subtitulo || '',
      ...item.passos.map((p) => `${p.titulo} ${p.descricao}`),
    ]
      .join(' ')
      .toLowerCase();
    return haystack.includes(q);
  });

  const filteredModules = visibleModules.filter((m) =>
    scopeFilter === 'todos' ? true : m.scope === scopeFilter,
  );

  return {
    modules: filteredModules,
    tutorials,
  };
};
