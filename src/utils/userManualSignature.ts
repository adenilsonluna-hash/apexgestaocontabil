import {
  Client,
  LocalUser,
  ProviderConfig,
  TeamMember,
  UserRole,
} from '../types/apex';
import {
  ResolvedManualSignature,
  resolveCompanyManualSignature,
} from './documentSignaturePipeline';
import { isSelfOfficeClient } from './selfOfficeClient';

export type ManualSignatureScope = 'user' | 'company';

export type UserSignatureChangeKind = 'created' | 'updated' | 'removed' | 'none';

export type SigningUserProfile = Pick<
  TeamMember,
  | 'id'
  | 'nome'
  | 'user'
  | 'documento'
  | 'cargo'
  | 'papel'
  | 'empresaId'
  | 'assinaturaManualUrl'
  | 'assinaturaManualNome'
  | 'assinaturaManualAtualizadaEm'
>;

export const MAX_MANUAL_SIGNATURE_BYTES = 4 * 1024 * 1024;
const ALLOWED_SIGNATURE_MIMES = new Set(['image/png', 'image/jpeg', 'image/jpg', 'image/webp']);

export const validateSignatureImageFile = (file: {
  type?: string;
  size?: number;
  name?: string;
}): { ok: true } | { ok: false; error: string } => {
  const mime = String(file.type || '').trim().toLowerCase();
  if (!ALLOWED_SIGNATURE_MIMES.has(mime)) {
    return {
      ok: false,
      error: 'Formato inválido. Envie uma imagem PNG, JPG ou WebP da assinatura manual.',
    };
  }
  if (typeof file.size === 'number' && file.size > MAX_MANUAL_SIGNATURE_BYTES) {
    return {
      ok: false,
      error: 'A imagem da assinatura excede o limite de 4 MB.',
    };
  }
  return { ok: true };
};

export const isValidSignatureDataUrl = (raw?: string | null): boolean => {
  const value = String(raw || '').trim();
  if (!value) return false;
  return /^data:image\/(?:png|jpeg|jpg|webp);base64,[A-Za-z0-9+/=\s]+$/i.test(value);
};

/**
 * Determines whether individual user manual signatures are authorized for a given company context.
 * - Internal office staff (APEX team) are always allowed to use their own registered signature.
 * - External client companies require explicit authorization by the Auditor Master
 *   (`company.pt.p.assinaturaManualUsuarios === true`).
 */
export const isUserManualSignatureAuthorizedForCompany = (params: {
  company?: Pick<Client, 'id' | 'isSelfOffice' | 'pt'> | null;
  isInternalOfficeUser?: boolean;
}): boolean => {
  if (params.isInternalOfficeUser) return true;
  if (!params.company) return false;
  if (isSelfOfficeClient(params.company as Client)) return true;
  return Boolean(params.company.pt?.p?.assinaturaManualUsuarios);
};

/**
 * Enforces strict per-user authorization for viewing, configuring, replacing, or removing
 * an individual manual signature:
 * - Only the real Auditor Master (non-simulated session) may manage other users' signatures.
 * - A user may manage ONLY their own signature, and only when their linked company is authorized.
 * - No user can access or modify another user's signature without Master authorization.
 */
export const canActorManageUserManualSignature = (params: {
  actorUserId?: string | null;
  actorRole?: UserRole | null;
  isOriginalMaster?: boolean;
  simulatedRole?: UserRole | null;
  targetUserId?: string | null;
  targetCompany?: Pick<Client, 'id' | 'isSelfOffice' | 'pt'> | null;
  isActorInternalOffice?: boolean;
}): boolean => {
  const isRealMaster = Boolean(
    params.isOriginalMaster && !params.simulatedRole && params.actorRole === 'auditor',
  );
  if (isRealMaster) return true;

  const actorId = String(params.actorUserId || '').trim();
  const targetId = String(params.targetUserId || '').trim();
  if (!actorId || !targetId || actorId !== targetId) {
    return false;
  }

  return isUserManualSignatureAuthorizedForCompany({
    company: params.targetCompany,
    isInternalOfficeUser: params.isActorInternalOffice,
  });
};

/**
 * Resolves ONLY the currently authenticated user's own manual signature when authorized.
 * Never resolves or exposes another user's signature.
 */
export const resolveUserManualSignature = (params: {
  currentUser?: SigningUserProfile | null;
  company?: Pick<Client, 'id' | 'isSelfOffice' | 'pt'> | null;
  isInternalOfficeUser?: boolean;
}): ResolvedManualSignature | null => {
  const user = params.currentUser;
  if (!user) return null;

  const authorized = isUserManualSignatureAuthorizedForCompany({
    company: params.company,
    isInternalOfficeUser: params.isInternalOfficeUser,
  });
  if (!authorized) return null;

  const imageUrl = String(user.assinaturaManualUrl || '').trim();
  if (!imageUrl) return null;

  return {
    imageUrl,
    signerName: (user.assinaturaManualNome || user.nome || 'Usuário Responsável').trim(),
    signerDoc: user.documento?.trim() || undefined,
    signerRole: user.cargo?.trim() || undefined,
    signerUserId: user.id,
    source: 'user',
  };
};

export interface DocumentManualSignatureResolution {
  active: ResolvedManualSignature | null;
  userSignature: ResolvedManualSignature | null;
  institutionalSignature: ResolvedManualSignature | null;
  userAuthorizedForCompany: boolean;
  effectiveScope: ManualSignatureScope;
}

/**
 * Resolves manual signature options for documents while strictly separating:
 * 1) Individual user manual signature (`source: 'user'`) — bound to `currentUser` and gated by company Master authorization
 * 2) Institutional company/office signature (`source: 'company' | 'office'`) — preserved independently
 */
export const resolveDocumentManualSignature = (params: {
  currentUser?: SigningUserProfile | null;
  company?: Pick<
    Client,
    'id' | 'nome' | 'doc' | 'isSelfOffice' | 'pt' | 'assinaturaManualUrl' | 'assinaturaManualNome'
  > | null;
  provider?: Pick<
    ProviderConfig,
    'nome' | 'contador' | 'cpf' | 'assinaturaManualUrl' | 'assinaturaManualNome'
  > | null;
  isInternalOfficeUser?: boolean;
  preferredScope?: ManualSignatureScope;
}): DocumentManualSignatureResolution => {
  const userAuthorizedForCompany = isUserManualSignatureAuthorizedForCompany({
    company: params.company,
    isInternalOfficeUser: params.isInternalOfficeUser,
  });

  const userSignature = resolveUserManualSignature({
    currentUser: params.currentUser,
    company: params.company,
    isInternalOfficeUser: params.isInternalOfficeUser,
  });

  const institutionalSignature = resolveCompanyManualSignature(params.company, params.provider);

  if (params.preferredScope === 'user') {
    return {
      active: userSignature,
      userSignature,
      institutionalSignature,
      userAuthorizedForCompany,
      effectiveScope: 'user',
    };
  }

  if (params.preferredScope === 'company') {
    return {
      active: institutionalSignature,
      userSignature,
      institutionalSignature,
      userAuthorizedForCompany,
      effectiveScope: 'company',
    };
  }

  // Auto-selection: prioritize the authenticated user's own authorized manual signature when configured;
  // otherwise preserve seamless fallback to the institutional company/office signature.
  if (userSignature) {
    return {
      active: userSignature,
      userSignature,
      institutionalSignature,
      userAuthorizedForCompany,
      effectiveScope: 'user',
    };
  }

  return {
    active: institutionalSignature,
    userSignature: null,
    institutionalSignature,
    userAuthorizedForCompany,
    effectiveScope: 'company',
  };
};

/**
 * Strips individual manual signature images from other users when scoping state
 * for a non-Master session so no user can ever access another user's signature image.
 */
export const stripOtherUsersManualSignatures = (
  team: TeamMember[],
  viewerUserId?: string | null,
  canManageAllUsers = false,
): TeamMember[] => {
  if (canManageAllUsers) return team;
  const cleanViewerId = String(viewerUserId || '').trim();
  return (team || []).map((member) => {
    if (cleanViewerId && member.id === cleanViewerId) {
      return member;
    }
    if (!member.assinaturaManualUrl) {
      return member;
    }
    const { assinaturaManualUrl: _removed, ...rest } = member;
    return rest;
  });
};

export const detectUserSignatureChange = (
  previous?: Pick<TeamMember, 'assinaturaManualUrl' | 'assinaturaManualNome'> | null,
  next?: Pick<TeamMember, 'assinaturaManualUrl' | 'assinaturaManualNome'> | null,
): UserSignatureChangeKind => {
  const prevUrl = String(previous?.assinaturaManualUrl || '').trim();
  const nextUrl = String(next?.assinaturaManualUrl || '').trim();
  const prevName = String(previous?.assinaturaManualNome || '').trim();
  const nextName = String(next?.assinaturaManualNome || '').trim();

  if (!prevUrl && nextUrl) return 'created';
  if (prevUrl && !nextUrl) return 'removed';
  if (prevUrl && nextUrl && (prevUrl !== nextUrl || prevName !== nextName)) return 'updated';
  return 'none';
};

export const buildUserManualSignatureAuditMessage = (params: {
  action:
    | 'created'
    | 'updated'
    | 'removed'
    | 'company_authorized'
    | 'company_revoked'
    | 'document_signed';
  targetUserName?: string;
  targetUserLogin?: string;
  companyName?: string;
  documentLabel?: string;
  signatureSource?: 'user' | 'company' | 'office';
}): string => {
  const userTag = params.targetUserName
    ? params.targetUserLogin
      ? `${params.targetUserName} (@${params.targetUserLogin})`
      : params.targetUserName
    : 'usuário';
  const companySuffix = params.companyName ? ` · Empresa: ${params.companyName}` : '';

  switch (params.action) {
    case 'created':
      return `Cadastrou assinatura manual individual do usuário ${userTag}${companySuffix}`;
    case 'updated':
      return `Atualizou/substituiu assinatura manual individual do usuário ${userTag}${companySuffix}`;
    case 'removed':
      return `Removeu assinatura manual individual do usuário ${userTag}${companySuffix}`;
    case 'company_authorized':
      return `Autorizou uso da assinatura manual individual para a empresa ${params.companyName || 'selecionada'} e todos os usuários vinculados`;
    case 'company_revoked':
      return `Revogou autorização da assinatura manual individual para a empresa ${params.companyName || 'selecionada'} e usuários vinculados`;
    case 'document_signed': {
      const sourceLabel =
        params.signatureSource === 'user'
          ? `assinatura manual individual de ${userTag}`
          : params.signatureSource === 'company'
            ? 'assinatura manual institucional da empresa'
            : 'assinatura manual institucional do escritório';
      return `Aplicou ${sourceLabel} no documento ${params.documentLabel || 'emitido'}${companySuffix}`;
    }
  }
};

export const applyOwnManualSignatureUpdate = (params: {
  actorUserId: string;
  actorRole: UserRole;
  isOriginalMaster: boolean;
  simulatedRole?: UserRole | null;
  isActorInternalOffice: boolean;
  company?: Pick<Client, 'id' | 'nome' | 'isSelfOffice' | 'pt'> | null;
  team: TeamMember[];
  authUsers: LocalUser[];
  imageUrl: string | null;
  signerName?: string;
  nowIso?: string;
}):
  | {
      ok: true;
      changeKind: UserSignatureChangeKind;
      updatedMember?: TeamMember;
      nextTeam: TeamMember[];
      nextAuthUsers: LocalUser[];
      auditMessage: string;
    }
  | { ok: false; error: string } => {
  const cleanActorId = String(params.actorUserId || '').trim();
  if (!cleanActorId) {
    return { ok: false, error: 'Sessão de usuário inválida para gerenciar assinatura manual.' };
  }

  const allowed = canActorManageUserManualSignature({
    actorUserId: cleanActorId,
    actorRole: params.actorRole,
    isOriginalMaster: params.isOriginalMaster,
    simulatedRole: params.simulatedRole,
    targetUserId: cleanActorId,
    targetCompany: params.company,
    isActorInternalOffice: params.isActorInternalOffice,
  });

  if (!allowed) {
    return {
      ok: false,
      error:
        'A assinatura manual individual dos usuários não está autorizada para esta empresa. Solicite a liberação ao Auditor Master.',
    };
  }

  const cleanImage = params.imageUrl ? params.imageUrl.trim() : '';
  if (cleanImage && !isValidSignatureDataUrl(cleanImage)) {
    return {
      ok: false,
      error: 'Imagem de assinatura inválida. Envie um arquivo PNG, JPG ou WebP válido.',
    };
  }

  const timestamp = params.nowIso || new Date().toISOString();
  const existingTeamMember = (params.team || []).find((m) => m.id === cleanActorId);
  const existingAuthUser = (params.authUsers || []).find((u) => u.id === cleanActorId);

  if (!existingTeamMember && !existingAuthUser) {
    return { ok: false, error: 'Cadastro do usuário autenticado não encontrado.' };
  }

  const baseName =
    params.signerName?.trim() ||
    existingTeamMember?.assinaturaManualNome ||
    existingAuthUser?.assinaturaManualNome ||
    existingTeamMember?.nome ||
    existingAuthUser?.nome ||
    'Usuário';

  const prevProfile = existingTeamMember || existingAuthUser;
  const nextProfileFields = cleanImage
    ? {
        assinaturaManualUrl: cleanImage,
        assinaturaManualNome: baseName,
        assinaturaManualAtualizadaEm: timestamp,
      }
    : {
        assinaturaManualUrl: undefined,
        assinaturaManualNome: undefined,
        assinaturaManualAtualizadaEm: undefined,
      };

  const changeKind = detectUserSignatureChange(prevProfile, nextProfileFields);

  const nextTeam = (params.team || []).map((m) =>
    m.id === cleanActorId ? { ...m, ...nextProfileFields } : m,
  );
  const nextAuthUsers = (params.authUsers || []).map((u) =>
    u.id === cleanActorId ? { ...u, ...nextProfileFields } : u,
  );

  const updatedMember = nextTeam.find((m) => m.id === cleanActorId);
  const targetUserName = updatedMember?.nome || existingAuthUser?.nome || 'Usuário';
  const targetUserLogin = updatedMember?.user || existingAuthUser?.user;

  const auditMessage = buildUserManualSignatureAuditMessage({
    action: changeKind === 'none' ? 'updated' : changeKind,
    targetUserName,
    targetUserLogin,
    companyName: params.company?.nome,
  });

  return {
    ok: true,
    changeKind,
    updatedMember,
    nextTeam,
    nextAuthUsers,
    auditMessage,
  };
};
