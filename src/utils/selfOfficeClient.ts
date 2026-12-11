import {
  AppState,
  Client,
  ClientActionKey,
  ClientModuleKey,
  PortalPermissions,
  ProviderConfig,
} from '../types/apex.js';
import { generateNextClientCode } from './entityCodes.js';

export const SELF_OFFICE_CLIENT_ID = 'apex-proprio';

export const SELF_OFFICE_DEFAULT_PERMISSIONS: PortalPermissions = {
  parc: true,
  rec: true,
  doc: true,
  gui: true,
  up: true,
  rh: true,
  emitRec: true,
  emitOrc: true,
  entradaSaida: true,
  contasPagar: true,
  contasReceber: true,
  fornecedores: true,
  clientes: true,
  radar: true,
};

const REQUIRED_SELF_OFFICE_FINANCIAL_FLAGS: ReadonlyArray<keyof PortalPermissions> = [
  'parc',
  'rec',
  'doc',
  'gui',
  'up',
  'rh',
  'emitRec',
  'emitOrc',
  'entradaSaida',
  'contasPagar',
  'contasReceber',
  'fornecedores',
  'clientes',
  'radar',
];

const REQUIRED_SELF_OFFICE_GRANULAR_MODULES: ReadonlyArray<ClientModuleKey> = [
  'painel',
  'cadastro',
  'documentos',
  'financeiro',
  'entradas_saidas',
  'contas_pagar',
  'contas_receber',
  'fornecedores',
  'clientes',
  'contabilidade',
  'fiscal',
  'pessoal',
  'balancos',
  'obrigacoes',
  'relatorios',
  'emissoes',
];

const REQUIRED_SELF_OFFICE_GRANULAR_ACTIONS: ReadonlyArray<ClientActionKey> = [
  'visualizar',
  'cadastrar',
  'editar',
  'excluir',
  'enviarDocumentos',
  'baixarDocumentos',
  'aprovarInformacoes',
  'consultarRelatorios',
];

export const isSelfOfficeClient = (
  client?: Pick<Client, 'id' | 'isSelfOffice'> | null,
): boolean => Boolean(client && (client.isSelfOffice || client.id === SELF_OFFICE_CLIENT_ID));

export const findSelfOfficeClient = (clients: Client[]): Client | undefined =>
  clients.find((client) => isSelfOfficeClient(client));

/**
 * Ensures the APEX self-office client registration always has all financial and operational
 * Portal modules enabled (Entradas/Saídas, Contas a Pagar, Contas a Receber, Fornecedores,
 * Recibos, Orçamentos, Documentos, Guias, Pessoal).
 * Returns the exact same client reference when already compliant (strictly idempotent).
 */
export const ensureSelfOfficeFinancialPortalAccess = (client: Client): Client => {
  const existingPt = client.pt;
  const existingP: Partial<PortalPermissions> = existingPt?.p || {};
  const missingFlag = REQUIRED_SELF_OFFICE_FINANCIAL_FLAGS.some((flag) => !existingP[flag]);

  const existingGranular = existingPt?.granular;
  const missingGranularModule = existingGranular
    ? REQUIRED_SELF_OFFICE_GRANULAR_MODULES.some((mod) => !existingGranular.modules?.[mod])
    : false;
  const missingGranularAction = existingGranular
    ? REQUIRED_SELF_OFFICE_GRANULAR_ACTIONS.some((act) => !existingGranular.actions?.[act])
    : false;

  const needsUpdate =
    !client.isSelfOffice ||
    !existingPt ||
    !existingPt.on ||
    !existingPt.token ||
    missingFlag ||
    missingGranularModule ||
    missingGranularAction;

  if (!needsUpdate) {
    return client;
  }

  const nextP: PortalPermissions = {
    ...SELF_OFFICE_DEFAULT_PERMISSIONS,
    ...existingP,
    parc: true,
    rec: true,
    doc: true,
    gui: true,
    up: true,
    rh: true,
    emitRec: true,
    emitOrc: true,
    entradaSaida: true,
    contasPagar: true,
    contasReceber: true,
    fornecedores: true,
    clientes: true,
    radar: true,
  };

  let nextGranular = existingGranular;
  if (existingGranular && (missingGranularModule || missingGranularAction)) {
    const nextModules = { ...existingGranular.modules };
    for (const mod of REQUIRED_SELF_OFFICE_GRANULAR_MODULES) {
      nextModules[mod] = true;
    }
    const nextActions = { ...existingGranular.actions };
    for (const act of REQUIRED_SELF_OFFICE_GRANULAR_ACTIONS) {
      nextActions[act] = true;
    }
    nextGranular = {
      ...existingGranular,
      modules: nextModules,
      actions: nextActions,
    };
  }

  return {
    ...client,
    isSelfOffice: true,
    pt: {
      ...existingPt,
      on: true,
      token: existingPt?.token || 'ptk-apex-proprio',
      p: nextP,
      ...(nextGranular ? { granular: nextGranular } : {}),
    },
  };
};

export const buildSelfOfficeClientFromProvider = (
  provider: ProviderConfig,
  existing?: Client,
  fallbackCode?: string,
): Client => {
  const base: Client = {
    id: existing?.id || SELF_OFFICE_CLIENT_ID,
    codigo: existing?.codigo || fallbackCode,
    nome: (provider.nome || existing?.nome || 'APEX Inteligência Empresarial Ltda.').trim(),
    doc: (provider.cpf || existing?.doc || '').trim(),
    tel: (provider.contato || existing?.tel || '').trim(),
    email: (provider.email || existing?.email || '').trim(),
    end: (provider.endereco || existing?.end || '').trim(),
    enderecoDetalhado: provider.enderecoDetalhado
      ? { ...provider.enderecoDetalhado }
      : existing?.enderecoDetalhado
        ? { ...existing.enderecoDetalhado }
        : undefined,
    regime: existing?.regime || 'simples_nacional',
    cnae: existing?.cnae || '6920-6/01',
    obs:
      existing?.obs ||
      'Cadastro empresarial da própria APEX Inteligência Empresarial Ltda. como cliente do escritório, com todos os módulos financeiros, contábeis, fiscais e de departamento pessoal ativos.',
    st: existing?.st || 'ativo',
    brand: provider.brand
      ? { ...provider.brand }
      : existing?.brand
        ? { ...existing.brand }
        : undefined,
    assinaturaManualUrl: provider.assinaturaManualUrl ?? existing?.assinaturaManualUrl,
    assinaturaManualNome: provider.assinaturaManualNome ?? existing?.assinaturaManualNome,
    driveFolder: existing?.driveFolder,
    pt: existing?.pt || {
      on: true,
      token: 'ptk-apex-proprio',
      p: { ...SELF_OFFICE_DEFAULT_PERMISSIONS },
    },
    isSelfOffice: true,
  };

  return ensureSelfOfficeFinancialPortalAccess(base);
};

export const ensureSelfOfficeClient = (
  clients: Client[],
  provider: ProviderConfig,
): Client[] => {
  const existingIndex = clients.findIndex((c) => isSelfOfficeClient(c));
  if (existingIndex >= 0) {
    const existing = clients[existingIndex];
    const upgraded = ensureSelfOfficeFinancialPortalAccess(existing);
    if (upgraded === existing) {
      return clients;
    }
    return clients.map((c, idx) => (idx === existingIndex ? upgraded : c));
  }

  return [
    buildSelfOfficeClientFromProvider(provider, undefined, generateNextClientCode(clients)),
    ...clients,
  ];
};

export const syncSelfOfficeClientWithProvider = (
  clients: Client[],
  provider: ProviderConfig,
): Client[] => {
  const existingIndex = clients.findIndex((c) => isSelfOfficeClient(c));
  if (existingIndex < 0) {
    return [
      buildSelfOfficeClientFromProvider(provider, undefined, generateNextClientCode(clients)),
      ...clients,
    ];
  }

  return clients.map((client, idx) =>
    idx === existingIndex ? buildSelfOfficeClientFromProvider(provider, client) : client,
  );
};

export const ensureSelfOfficeClientInState = (state: AppState): AppState => {
  const nextClients = ensureSelfOfficeClient(state.c || [], state.config.prest);
  if (nextClients === state.c) {
    return state;
  }
  return {
    ...state,
    c: nextClients,
  };
};
