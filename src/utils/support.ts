import {
  AppState,
  SupportTicket,
  SupportTicketCategory,
  SupportTicketPriority,
  SupportTicketStatus,
} from '../types/apex';
import { hasStructuredAddressData } from './address';
import { todayIso, uid } from './format';

export const SUPPORT_CATEGORY_LABELS: Record<SupportTicketCategory, string> = {
  duvida: 'Dúvida Operacional',
  fiscal: 'Módulo Fiscal (XML / Apuração)',
  pessoal: 'Departamento Pessoal (Folha / eSocial)',
  contabil: 'Módulo Contábil (Partidas / OFX / DRE)',
  financeiro: 'Módulo Financeiro (Cobranças / Recibos)',
  integracao: 'Google Drive / Backup / Portal',
  melhoria: 'Sugestão de Melhoria',
};

export const SUPPORT_PRIORITY_LABELS: Record<SupportTicketPriority, string> = {
  baixa: 'Baixa',
  media: 'Média',
  alta: 'Alta',
};

export const SUPPORT_STATUS_LABELS: Record<SupportTicketStatus, string> = {
  aberto: 'Aberto',
  em_atendimento: 'Em atendimento',
  resolvido: 'Resolvido',
};

export interface SupportModuleGuide {
  id: 'administre' | 'financeiro' | 'pessoal' | 'contabil' | 'fiscal' | 'configuracoes';
  titulo: string;
  resumo: string;
  funcionalidades: string[];
  dicaRapida: string;
}

export const SUPPORT_MODULES_GUIDE: SupportModuleGuide[] = [
  {
    id: 'administre',
    titulo: 'ADMINISTRE — Escritório, Empresas & Portal',
    resumo:
      'Centraliza o painel executivo, cadastro completo de empresas com endereço estruturado, rotinas recorrentes, acessos ao portal, dossiê de arquivos e auditoria.',
    funcionalidades: [
      'Cadastro multiempresa com CNPJ/CPF, regime tributário, CNAE e endereço detalhado (CEP, rua, número, complemento, bairro, cidade/UF).',
      'Área do Cliente com envio automático sincronizado para a pasta do Google Drive da empresa.',
      'Gestão unificada de equipe, contadores (CRC), permissões granulares e trilha de auditoria.',
    ],
    dicaRapida:
      'Use o seletor de "Empresa ativa" no cabeçalho para filtrar Pessoal, Contábil e Fiscal sem precisar trocar em cada tela.',
  },
  {
    id: 'financeiro',
    titulo: 'FINANCEIRO — Honorários, Recebimentos & Pagamentos',
    resumo:
      'Controla contas a receber, contas a pagar, baixas parciais, recibos em PDF (incluindo pagador avulso), planos de honorários e relatórios DRE financeiros.',
    funcionalidades: [
      'Contas a receber e a pagar com recorrência mensal automática e alertas de vencimento próximo.',
      'Emissão instantânea de recibos executivos em PDF e envio direto para a Área do Cliente.',
      'Planos e contratos mensais com acompanhamento de vigência e reajuste.',
    ],
    dicaRapida:
      'Ao registrar um recebimento avulso, preencha os campos detalhados de endereço do pagador para um recibo completo.',
  },
  {
    id: 'pessoal',
    titulo: 'PESSOAL — Departamento Pessoal & Folha',
    resumo:
      'Substitui integralmente o antigo módulo RH com fluxo completo de admissões, rescisões, prontuário de colaboradores, folhas mensais e holerites em PDF.',
    funcionalidades: [
      'Fluxo integrado empresa ↔ escritório para pedidos de admissão e rescisão com checklist documental.',
      'Calculadora trabalhista para folha mensal, pró-labore (11%), férias (+1/3) e 13º salário com INSS/IRRF/FGTS.',
      'Geração de holerite em PDF e publicação direta de folhas mensais no Portal do Cliente.',
    ],
    dicaRapida:
      'Solicitações abertas pela empresa no portal aparecem no alerta do Painel Geral e na fila do módulo Pessoal.',
  },
  {
    id: 'contabil',
    titulo: 'CONTÁBIL — Partidas Dobradas, .OFX & Societário',
    resumo:
      'Motor contábil com Plano de Contas hierárquico, trava obrigatória Débito = Crédito, conciliação bancária .OFX, escrituração diária, contratos societários e relatórios.',
    funcionalidades: [
      'Lançamentos contábeis validados por partidas dobradas e importação automática de extratos .OFX.',
      'Balancete de Verificação, DRE Contábil e Balanço Patrimonial em tempo real com exportação PDF e CSV.',
      'Escrituração diária e Gerador de Contratos Societários (18 modelos de abertura, alteração e distrato).',
    ],
    dicaRapida:
      'O plano de contas padrão pode ser personalizado por empresa sem afetar as demais organizações da carteira.',
  },
  {
    id: 'fiscal',
    titulo: 'FISCAL — XML (NF-e / NFS-e), Apuração & Guias',
    resumo:
      'Leitura em lote de arquivos XML fiscais, apuração mensal por regime tributário e controle centralizado de vencimentos de impostos (DAS, DARF, ISS, FGTS).',
    funcionalidades: [
      'Importação em lote de XML NF-e e NFS-e com extração automática de impostos e detecção de duplicidades.',
      'Apuração mensal automatizada para Simples Nacional, Lucro Presumido, Lucro Real e MEI.',
      'Agenda de obrigações fiscais integrada aos alertas do painel e envio de guias para a Área do Cliente.',
    ],
    dicaRapida:
      'Após conferir a apuração do mês, clique em "Gerar alertas de guias" para monitorar os vencimentos automaticamente.',
  },
  {
    id: 'configuracoes',
    titulo: 'CONFIGURAÇÕES — Escritório, Google Drive & Backup',
    resumo:
      'Concentra em um único lugar os dados e marca do escritório, regras de tolerância de impostos, pastas do Google Drive, Backup de Estado e Exportação Agendada (JSON/CSV).',
    funcionalidades: [
      'Dados cadastrais e endereço detalhado do escritório prestador para recibos, contratos e PDFs.',
      'Backup completo em JSON e exportação agendada (diária, semanal ou mensal) em JSON ou CSV contábil direto para o Google Drive.',
      'Personalização de datas padrão de impostos e período de antecedência dos alertas.',
    ],
    dicaRapida:
      'Ative a Exportação Agendada em Configurações → Backup de Estado para manter cópias automáticas em JSON/CSV no Google Drive.',
  },
];

export interface DiagnosticCheckItem {
  id: string;
  titulo: string;
  status: 'ok' | 'atencao' | 'critico';
  detalhe: string;
  acaoSugerida?: string;
}

export interface SystemDiagnosticsSummary {
  generatedAt: string;
  totalChecks: number;
  okCount: number;
  attentionCount: number;
  criticalCount: number;
  checks: DiagnosticCheckItem[];
  counts: {
    clients: number;
    activeClients: number;
    employees: number;
    journalEntries: number;
    fiscalInvoices: number;
    openTickets: number;
    estimatedJsonKb: number;
  };
}

export const buildSystemDiagnostics = (
  state: AppState,
  options: { hasDriveConnected?: boolean; refToday?: string } = {},
): SystemDiagnosticsSummary => {
  const today = options.refToday || todayIso();
  const activeClients = state.c.filter((c) => c.st !== 'inativo');
  const missingDocs = activeClients.filter((c) => !c.doc?.trim()).length;
  const missingDetailedAddress = activeClients.filter(
    (c) => !hasStructuredAddressData(c.enderecoDetalhado),
  ).length;
  const missingTaxRules = activeClients.filter(
    (c) => !(state.taxReminders || []).some((r) => r.cli === c.id && r.ativo),
  ).length;
  const driveLinkedClients = activeClients.filter((c) => Boolean(c.driveFolder?.folderId)).length;
  const unbalancedJournal = (state.journalEntries || []).filter((j) => {
    const d = j.lines.filter((l) => l.tipo === 'D').reduce((s, l) => s + l.valor, 0);
    const c = j.lines.filter((l) => l.tipo === 'C').reduce((s, l) => s + l.valor, 0);
    return Math.abs(d - c) > 0.01;
  }).length;
  const providerReady = Boolean(
    state.config?.prest?.nome?.trim() &&
      state.config?.prest?.contador?.trim() &&
      state.config?.prest?.endereco?.trim(),
  );

  const checks: DiagnosticCheckItem[] = [
    {
      id: 'provider-profile',
      titulo: 'Cadastro do escritório prestador',
      status: providerReady ? 'ok' : 'atencao',
      detalhe: providerReady
        ? `${state.config.prest.nome} configurado com responsável técnico e endereço.`
        : 'Preencha nome, responsável técnico e endereço detalhado em Configurações.',
    },
    {
      id: 'clients-cnpj',
      titulo: 'Empresas com CNPJ/CPF informado',
      status: missingDocs === 0 ? 'ok' : 'atencao',
      detalhe:
        missingDocs === 0
          ? `Todas as ${activeClients.length} empresa(s) ativa(s) possuem documento.`
          : `${missingDocs} empresa(s) ativa(s) sem CNPJ/CPF cadastrado.`,
    },
    {
      id: 'clients-address',
      titulo: 'Endereços detalhados das empresas',
      status: missingDetailedAddress === 0 ? 'ok' : 'atencao',
      detalhe:
        missingDetailedAddress === 0
          ? 'Todas as empresas ativas possuem CEP, logradouro, número, bairro e cidade/UF estruturados.'
          : `${missingDetailedAddress} empresa(s) ainda utilizam apenas endereço em texto legado — edite o cadastro para estruturar.`,
    },
    {
      id: 'tax-reminders',
      titulo: 'Monitoramento de guias e impostos por empresa',
      status: missingTaxRules === 0 ? 'ok' : 'atencao',
      detalhe:
        missingTaxRules === 0
          ? 'Todas as empresas ativas possuem regras de vencimento fiscal ativas.'
          : `${missingTaxRules} empresa(s) ativa(s) sem regras de impostos configuradas.`,
    },
    {
      id: 'accounting-balance',
      titulo: 'Integridade das Partidas Dobradas (Contábil)',
      status: unbalancedJournal === 0 ? 'ok' : 'critico',
      detalhe:
        unbalancedJournal === 0
          ? `${(state.journalEntries || []).length} lançamento(s) contábil(is) 100% equilibrados (Débito = Crédito).`
          : `${unbalancedJournal} lançamento(s) com divergência entre débito e crédito.`,
    },
    {
      id: 'google-drive',
      titulo: 'Sincronização com Google Drive',
      status: options.hasDriveConnected ? 'ok' : 'atencao',
      detalhe: options.hasDriveConnected
        ? `Sessão conectada · ${driveLinkedClients}/${activeClients.length} empresa(s) com pasta vinculada.`
        : `Sessão não conectada no momento · ${driveLinkedClients} pasta(s) vinculada(s) pronta(s) para sincronizar.`,
    },
  ];

  const estimatedJsonKb = Math.round(new Blob([JSON.stringify(state)]).size / 1024);

  return {
    generatedAt: today,
    totalChecks: checks.length,
    okCount: checks.filter((c) => c.status === 'ok').length,
    attentionCount: checks.filter((c) => c.status === 'atencao').length,
    criticalCount: checks.filter((c) => c.status === 'critico').length,
    checks,
    counts: {
      clients: state.c.length,
      activeClients: activeClients.length,
      employees: (state.hrEmployees || []).length,
      journalEntries: (state.journalEntries || []).length,
      fiscalInvoices: (state.fiscalInvoices || []).length,
      openTickets: (state.supportTickets || []).filter((t) => t.status !== 'resolvido').length,
      estimatedJsonKb,
    },
  };
};

export interface CreateSupportTicketInput {
  assunto: string;
  categoria: SupportTicketCategory;
  prioridade: SupportTicketPriority;
  descricao: string;
  clientId?: string;
  solicitante: string;
  existingCount?: number;
  today?: string;
}

export const createSupportTicket = (input: CreateSupportTicketInput): SupportTicket => {
  const refDate = input.today || todayIso();
  const seq = (input.existingCount || 0) + 1;
  return {
    id: uid(),
    protocolo: `SUP-${refDate.slice(0, 4)}-${String(seq).padStart(4, '0')}`,
    assunto: input.assunto.trim(),
    categoria: input.categoria,
    prioridade: input.prioridade,
    status: 'aberto',
    descricao: input.descricao.trim(),
    clientId: input.clientId || undefined,
    solicitante: input.solicitante.trim() || 'Usuário do escritório',
    criadoEm: refDate,
    atualizadoEm: refDate,
  };
};

export const transitionSupportTicket = (
  tickets: SupportTicket[],
  ticketId: string,
  params: {
    status: SupportTicketStatus;
    respostaSuporte?: string;
    today?: string;
  },
): SupportTicket[] => {
  const refDate = params.today || todayIso();
  return tickets.map((t) =>
    t.id === ticketId
      ? {
          ...t,
          status: params.status,
          respostaSuporte:
            params.respostaSuporte !== undefined
              ? params.respostaSuporte.trim() || undefined
              : t.respostaSuporte,
          atualizadoEm: refDate,
        }
      : t,
  );
};
