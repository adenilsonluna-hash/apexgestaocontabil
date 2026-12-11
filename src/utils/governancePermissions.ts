import {
  Client,
  ClientActionKey,
  ClientGranularPermissions,
  ClientModuleKey,
  DocumentItem,
  InformationVisibility,
  PortalPermissions,
  ReviewConferenceStatus,
} from '../types/apex.js';

export interface ClientModuleMeta {
  key: ClientModuleKey;
  label: string;
  description: string;
}

export interface ClientActionMeta {
  key: ClientActionKey;
  label: string;
  shortLabel: string;
  description: string;
}

export const CLIENT_MODULE_LIST: ClientModuleMeta[] = [
  {
    key: 'painel',
    label: 'Painel e Resumo',
    description: 'Indicadores gerais, próximos vencimentos e acompanhamento da empresa',
  },
  {
    key: 'cadastro',
    label: 'Dados Cadastrais',
    description: 'Visualização e atualização de dados cadastrais alimentados pela empresa',
  },
  {
    key: 'documentos',
    label: 'Documentos e Contratos',
    description: 'Dossiê documental liberado pelo escritório e envios do cliente',
  },
  {
    key: 'financeiro',
    label: 'Financeiro e Honorários',
    description: 'Parcelas, vencimentos, quitações e recibos de honorários do escritório',
  },
  {
    key: 'entradas_saidas',
    label: 'Fluxo de Caixa (Empresa)',
    description: 'Fluxo de caixa exclusivo da empresa no Portal do Cliente para dar entrada e saída',
  },
  {
    key: 'contas_pagar',
    label: 'Contas a Pagar (Empresa)',
    description: 'Controle individual e isolado de contas a pagar próprias da empresa',
  },
  {
    key: 'contas_receber',
    label: 'Contas a Receber (Empresa)',
    description: 'Controle individual e isolado de contas a receber próprias da empresa',
  },
  {
    key: 'fornecedores',
    label: 'Fornecedores (Empresa)',
    description: 'Cadastro completo e isolado de fornecedores, dados bancários, PIX e retenções',
  },
  {
    key: 'clientes',
    label: 'Clientes (Empresa)',
    description: 'Cadastro completo e isolado dos clientes da empresa com opção de novo cadastro',
  },
  {
    key: 'fiscal',
    label: 'Fiscal e Guias',
    description: 'Guias tributárias (DAS, DARF, ISS) e obrigações fiscais compartilhadas',
  },
  {
    key: 'pessoal',
    label: 'Departamento Pessoal',
    description: 'Colaboradores, admissões, rescisões, solicitações e holerites',
  },
  {
    key: 'balancos',
    label: 'Demonstrações Contábeis (Interno)',
    description: 'Liberação de demonstrativos contábeis para exibição dentro de Relatórios',
  },
  {
    key: 'obrigacoes',
    label: 'Pendências do Cliente',
    description: 'Pendências sob responsabilidade do cliente, como documentos solicitados pelo contador',
  },
  {
    key: 'relatorios',
    label: 'Relatórios',
    description: 'Consulta e download de relatórios liberados pelo escritório na Área do Cliente',
  },
  {
    key: 'emissoes',
    label: 'Recibos e Orçamentos',
    description: 'Autonomia para emitir recibos próprios e orçamentos comerciais',
  },
];

export const CLIENT_ACTION_LIST: ClientActionMeta[] = [
  {
    key: 'visualizar',
    label: 'Visualizar',
    shortLabel: 'Ver',
    description: 'Consultar registros e módulos liberados para a empresa',
  },
  {
    key: 'cadastrar',
    label: 'Cadastrar',
    shortLabel: 'Cadastrar',
    description: 'Registrar novos dados ou solicitações nos módulos autorizados',
  },
  {
    key: 'editar',
    label: 'Editar',
    shortLabel: 'Editar',
    description: 'Atualizar informações próprias antes da conferência contábil',
  },
  {
    key: 'excluir',
    label: 'Excluir',
    shortLabel: 'Excluir',
    description: 'Remover arquivos enviados enquanto aguardam arquivamento',
  },
  {
    key: 'enviarDocumentos',
    label: 'Enviar documentos',
    shortLabel: 'Enviar docs',
    description: 'Fazer upload de documentos e comprovantes para o escritório',
  },
  {
    key: 'baixarDocumentos',
    label: 'Baixar documentos',
    shortLabel: 'Baixar docs',
    description: 'Realizar download de documentos, guias, recibos e demonstrações',
  },
  {
    key: 'aprovarInformacoes',
    label: 'Aprovar informações',
    shortLabel: 'Aprovar',
    description: 'Aprovar propostas, orçamentos e confirmações enviadas pelo escritório',
  },
  {
    key: 'consultarRelatorios',
    label: 'Consultar relatórios',
    shortLabel: 'Relatórios',
    description: 'Acessar balanços, demonstrativos e relatórios liberados',
  },
];

export const buildDefaultGranularFromLegacy = (
  legacy: PortalPermissions,
): ClientGranularPermissions => {
  const canDownloadAny = Boolean(legacy.doc || legacy.rec || legacy.gui);
  const canEmit = Boolean(legacy.emitRec || legacy.emitOrc);
  const clientesEnabled = legacy.clientes ?? true;
  const canManageClientFin = Boolean(
    legacy.entradaSaida ||
      legacy.contasPagar ||
      legacy.contasReceber ||
      legacy.fornecedores ||
      clientesEnabled,
  );

  return {
    modules: {
      painel: true,
      cadastro: true,
      documentos: Boolean(legacy.doc || legacy.up),
      financeiro: Boolean(legacy.parc || legacy.rec),
      entradas_saidas: Boolean(legacy.entradaSaida),
      contas_pagar: Boolean(legacy.contasPagar),
      contas_receber: Boolean(legacy.contasReceber),
      fornecedores: Boolean(legacy.fornecedores),
      clientes: clientesEnabled,
      contabilidade: Boolean(legacy.doc),
      fiscal: Boolean(legacy.gui),
      pessoal: Boolean(legacy.rh),
      balancos: Boolean(legacy.doc),
      obrigacoes: Boolean(legacy.gui || legacy.doc || legacy.up),
      relatorios: Boolean(legacy.parc || legacy.doc),
      emissoes: canEmit,
    },
    actions: {
      visualizar: true,
      cadastrar: Boolean(legacy.up || legacy.rh || canEmit || canManageClientFin),
      editar: Boolean(legacy.rh || canEmit || canManageClientFin),
      excluir: Boolean(legacy.up || canManageClientFin),
      enviarDocumentos: Boolean(legacy.up),
      baixarDocumentos: canDownloadAny,
      aprovarInformacoes: true,
      consultarRelatorios: Boolean(legacy.parc || legacy.doc),
    },
  };
};

export const resolveClientGranularPermissions = (
  client: Pick<Client, 'pt'>,
  defaultLegacy: PortalPermissions,
): ClientGranularPermissions => {
  const legacy: PortalPermissions = {
    ...defaultLegacy,
    ...(client.pt?.p || {}),
  };
  const baseline = buildDefaultGranularFromLegacy(legacy);
  const stored = client.pt?.granular;
  if (!stored) return baseline;

  return {
    modules: {
      ...baseline.modules,
      ...(stored.modules || {}),
    },
    actions: {
      ...baseline.actions,
      ...(stored.actions || {}),
    },
    moduleActions: stored.moduleActions ? { ...stored.moduleActions } : undefined,
    updatedAt: stored.updatedAt,
    updatedBy: stored.updatedBy,
  };
};

export const syncLegacyFromGranular = (
  granular: ClientGranularPermissions,
  currentLegacy: PortalPermissions,
): PortalPermissions => ({
  ...currentLegacy,
  parc: Boolean(granular.modules.financeiro && granular.actions.visualizar),
  rec: Boolean(granular.modules.financeiro && granular.actions.baixarDocumentos),
  doc: Boolean(granular.modules.documentos && granular.actions.visualizar),
  gui: Boolean(granular.modules.fiscal && granular.actions.visualizar),
  up: Boolean(granular.modules.documentos && granular.actions.enviarDocumentos),
  rh: Boolean(granular.modules.pessoal && granular.actions.visualizar),
  emitRec: Boolean(granular.modules.emissoes && (currentLegacy.emitRec ?? true)),
  emitOrc: Boolean(granular.modules.emissoes && (currentLegacy.emitOrc ?? true)),
  entradaSaida: Boolean(granular.modules.entradas_saidas && granular.actions.visualizar),
  contasPagar: Boolean(granular.modules.contas_pagar && granular.actions.visualizar),
  contasReceber: Boolean(granular.modules.contas_receber && granular.actions.visualizar),
  fornecedores: Boolean(granular.modules.fornecedores && granular.actions.visualizar),
  clientes: Boolean(granular.modules.clientes && granular.actions.visualizar),
});

export const canClientAccessModule = (
  client: Pick<Client, 'st' | 'pt'>,
  defaultLegacy: PortalPermissions,
  moduleKey: ClientModuleKey,
): boolean => {
  if (client.st === 'inativo' || !client.pt?.on) return false;
  const granular = resolveClientGranularPermissions(client, defaultLegacy);
  if (!granular.actions.visualizar) return false;
  return Boolean(granular.modules[moduleKey]);
};

export const canClientPerformAction = (
  client: Pick<Client, 'st' | 'pt'>,
  defaultLegacy: PortalPermissions,
  actionKey: ClientActionKey,
  moduleKey?: ClientModuleKey,
): boolean => {
  if (client.st === 'inativo' || !client.pt?.on) return false;
  const granular = resolveClientGranularPermissions(client, defaultLegacy);
  if (moduleKey && !granular.modules[moduleKey]) return false;

  if (moduleKey && granular.moduleActions?.[moduleKey]?.[actionKey] !== undefined) {
    return Boolean(granular.moduleActions[moduleKey]?.[actionKey]);
  }
  return Boolean(granular.actions[actionKey]);
};

export const resolveDocumentVisibility = (doc: Pick<DocumentItem, 'vis' | 'visibilidade' | 'origem'>): InformationVisibility => {
  if (doc.visibilidade) return doc.visibilidade;
  if (doc.vis === false) return 'interno';
  return 'compartilhado';
};

export const resolveDocumentConferenceStatus = (
  doc: Pick<DocumentItem, 'conferencia' | 'origem'>,
): ReviewConferenceStatus => {
  if (doc.conferencia) return doc.conferencia;
  if (doc.origem === 'cliente') return 'pendente_conferencia';
  return 'conferido';
};

/**
 * Enforces strict document isolation & release rules for the Client Area:
 * - Never returns documents belonging to another company.
 * - Office-produced documents appear ONLY when explicitly released (`compartilhado` & `vis !== false`).
 * - Internal (`interno`) and unapproved (`aguardando_aprovacao`) office documents are never exposed to the client.
 */
export const isDocumentVisibleToClient = (
  doc: Pick<DocumentItem, 'cli' | 'vis' | 'visibilidade' | 'origem'>,
  targetClientId: string,
): boolean => {
  if (!targetClientId || doc.cli !== targetClientId) return false;
  if (doc.vis === false) return false;
  const visibility = resolveDocumentVisibility(doc);
  if (visibility === 'interno') return false;
  if (visibility === 'aguardando_aprovacao' && doc.origem !== 'cliente') return false;
  return true;
};

export interface SanitizedClientForPortal {
  id: string;
  nome: string;
  doc?: string;
  tel?: string;
  email?: string;
  end?: string;
  regime?: Client['regime'];
  cnae?: string;
  st?: Client['st'];
  naturezaJuridica?: string;
  dataAbertura?: string;
  capitalSocial?: number;
  socios?: Client['socios'];
  responsavelContabil?: string;
  atualizadoEm?: string;
  atualizadoPor?: string;
  conferenciaCadastro?: ReviewConferenceStatus;
}

/**
 * Removes internal office notes (`obs`), internal tokens, and office-only flags
 * before exposing client metadata inside the isolated Client Area.
 */
export const sanitizeClientForPortal = (client: Client): SanitizedClientForPortal => ({
  id: client.id,
  nome: client.nome,
  doc: client.doc,
  tel: client.tel,
  email: client.email,
  end: client.end,
  regime: client.regime,
  cnae: client.cnae,
  st: client.st,
  naturezaJuridica: client.naturezaJuridica,
  dataAbertura: client.dataAbertura,
  capitalSocial: client.capitalSocial,
  socios: client.socios,
  responsavelContabil: client.responsavelContabil,
  atualizadoEm: client.atualizadoEm,
  atualizadoPor: client.atualizadoPor,
  conferenciaCadastro: client.conferenciaCadastro,
});

export const VISIBILITY_LABELS: Record<InformationVisibility, string> = {
  interno: 'Interno (escritório)',
  aguardando_aprovacao: 'Aguardando liberação',
  compartilhado: 'Compartilhado com cliente',
};

export const CONFERENCE_LABELS: Record<ReviewConferenceStatus, string> = {
  pendente_conferencia: 'Aguardando conferência',
  conferido: 'Conferido',
  aprovado: 'Aprovado',
};
