import { AppState, Client, PortalRequest } from '../types/apex';
import { uid } from './format';

export const ensurePortalToken = (existingToken?: string): string => {
  const cleaned = (existingToken || '').trim();
  if (cleaned.length >= 6) return cleaned;
  return `ptk-${uid()}`;
};

export const buildClientPortalLink = (
  origin: string,
  clientId: string,
  token?: string,
): string => {
  const cleanOrigin = (origin || '').replace(/\/+$/, '');
  const params = new URLSearchParams();
  params.set('portal', clientId);
  if (token?.trim()) {
    params.set('token', token.trim());
  }
  return cleanOrigin ? `${cleanOrigin}/?${params.toString()}` : `/?${params.toString()}`;
};

export const buildPortalRegistrationLink = (origin: string): string => {
  const cleanOrigin = (origin || '').replace(/\/+$/, '');
  return cleanOrigin ? `${cleanOrigin}/?portal=cadastro` : '/?portal=cadastro';
};

export const buildCompanyUserRegistrationLink = (
  origin: string,
  clientId: string,
  token?: string,
): string => {
  const cleanOrigin = (origin || '').replace(/\/+$/, '');
  const params = new URLSearchParams();
  params.set('portal', 'cadastro');
  params.set('empresa', clientId);
  if (token?.trim()) {
    params.set('token', token.trim());
  }
  return cleanOrigin ? `${cleanOrigin}/?${params.toString()}` : `/?${params.toString()}`;
};

export const buildPortalRequestLink = (
  origin: string,
  reqId: string,
  token?: string,
): string => {
  const cleanOrigin = (origin || '').replace(/\/+$/, '');
  const params = new URLSearchParams();
  params.set('portal', `req:${reqId}`);
  if (token?.trim()) {
    params.set('token', token.trim());
  }
  return cleanOrigin ? `${cleanOrigin}/?${params.toString()}` : `/?${params.toString()}`;
};

export const parsePortalQuery = (
  search: string,
): { portalClientId: string | null; portalToken: string | null; portalEmpresaId: string | null } => {
  const params = new URLSearchParams(search || '');
  const portalClientId = params.get('portal')?.trim() || null;
  const portalToken = params.get('token')?.trim() || null;
  const portalEmpresaId = params.get('empresa')?.trim() || null;
  return { portalClientId, portalToken, portalEmpresaId };
};

export interface PortalAccessValidation {
  mode: 'access' | 'register';
  allowed: boolean;
  client: Client | null;
  request?: PortalRequest | null;
  reason?: string;
}

export const validatePortalLinkAccess = (
  state: Pick<AppState, 'c' | 'portalRequests'>,
  clientId: string | null,
  token: string | null,
  empresaId?: string | null,
): PortalAccessValidation => {
  if (!clientId) {
    return { mode: 'access', allowed: false, client: null, reason: 'Link de acesso inválido.' };
  }

  if (clientId.toLowerCase() === 'cadastro') {
    if (empresaId) {
      const targetCompany = state.c.find((c) => c.id === empresaId && !c.isSelfOffice) || null;
      if (!targetCompany) {
        return {
          mode: 'register',
          allowed: false,
          client: null,
          reason: 'Empresa não localizada para este link de cadastro do portal.',
        };
      }
      if (targetCompany.st === 'inativo') {
        return {
          mode: 'register',
          allowed: false,
          client: targetCompany,
          reason: 'O cadastro desta empresa está inativo. Solicite regularização ao escritório.',
        };
      }
      const expectedToken = targetCompany.pt?.token?.trim();
      if (expectedToken && token !== expectedToken) {
        return {
          mode: 'register',
          allowed: false,
          client: null,
          reason: 'Token de segurança inválido para cadastro nesta empresa.',
        };
      }
      return { mode: 'register', allowed: true, client: targetCompany };
    }
    return { mode: 'register', allowed: true, client: null };
  }

  if (clientId.startsWith('req:')) {
    const reqId = clientId.slice(4).trim();
    const request = (state.portalRequests || []).find((r) => r.id === reqId) || null;
    if (!request) {
      return {
        mode: 'access',
        allowed: false,
        client: null,
        reason: 'Cadastro de acesso não encontrado ou removido pelo escritório.',
      };
    }

    if (request.portalToken && token && request.portalToken !== token) {
      return {
        mode: 'access',
        allowed: false,
        client: null,
        request,
        reason: 'Token de acompanhamento inválido. Solicite o link atualizado ao contador.',
      };
    }

    if (request.status === 'bloqueado') {
      return {
        mode: 'access',
        allowed: false,
        client: null,
        request,
        reason: 'Solicitação de acesso bloqueada pelo contador responsável.',
      };
    }

    if (request.status !== 'aprovado' || !request.cli) {
      return {
        mode: 'access',
        allowed: false,
        client: null,
        request,
        reason:
          'Seu cadastro foi recebido com sucesso e está aguardando aceite e liberação de permissões pelo contador.',
      };
    }

    const linkedClient = state.c.find((c) => c.id === request.cli) || null;
    if (!linkedClient) {
      return {
        mode: 'access',
        allowed: false,
        client: null,
        request,
        reason: 'Empresa vinculada não encontrada.',
      };
    }
    if (linkedClient.st === 'inativo') {
      return {
        mode: 'access',
        allowed: false,
        client: linkedClient,
        request,
        reason: 'Cadastro da empresa inativo. Entre em contato com o escritório contábil.',
      };
    }
    if (!linkedClient.pt || !linkedClient.pt.on) {
      return {
        mode: 'access',
        allowed: false,
        client: linkedClient,
        request,
        reason: 'Acesso ao portal bloqueado pelo contador.',
      };
    }

    return { mode: 'access', allowed: true, client: linkedClient, request };
  }

  const client = state.c.find((c) => c.id === clientId) || null;
  if (!client) {
    return {
      mode: 'access',
      allowed: false,
      client: null,
      reason: 'Cliente não encontrado para este link de acesso.',
    };
  }

  if (client.st === 'inativo') {
    return {
      mode: 'access',
      allowed: false,
      client,
      reason: 'Cadastro da empresa inativo. Entre em contato com o escritório contábil.',
    };
  }

  if (!client.pt || !client.pt.on) {
    const pendingReq = (state.portalRequests || []).find(
      (r) => r.cli === client.id && r.status === 'pendente',
    );
    return {
      mode: 'access',
      allowed: false,
      client,
      reason: pendingReq
        ? 'Solicitação aguardando aceite e liberação pelo contador responsável.'
        : 'Acesso à Área do Cliente ainda não foi liberado pelo contador.',
    };
  }

  const expectedToken = client.pt.token?.trim();
  if (expectedToken && token !== expectedToken) {
    const matchingReq = (state.portalRequests || []).find(
      (r) => r.cli === client.id && r.status === 'aprovado' && r.portalToken === token,
    );
    if (!matchingReq) {
      return {
        mode: 'access',
        allowed: false,
        client,
        reason: 'Token de acesso inválido ou expirado. Solicite um novo link ao contador.',
      };
    }
  }

  return { mode: 'access', allowed: true, client };
};

export const getClientPortalToken = (
  client: Client | undefined,
  requests: PortalRequest[],
): string | undefined => {
  if (!client) return undefined;
  if (client.pt?.token) return client.pt.token;
  return requests.find((r) => r.cli === client.id && r.status === 'aprovado' && r.portalToken)
    ?.portalToken;
};

export const buildPortalInviteMessage = (
  clientName: string,
  portalUrl: string,
  officeName: string,
  accountantName?: string,
): string => {
  const sender = accountantName ? `${officeName} (${accountantName})` : officeName;
  return `Olá, ${clientName}! Seu acesso à Área do Cliente da ${sender} foi aprovado e liberado pelo contador. Acesse seus documentos, guias e envios pelo link seguro: ${portalUrl}`;
};
