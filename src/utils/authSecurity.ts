import {
  LocalUser,
  PasswordRecoveryChannel,
  TeamMember,
  UserRole,
} from '../types/apex';
import {
  isValidBrPhone,
  isValidRecoveryEmail,
  maskEmailForRecovery,
  maskPhoneForRecovery,
  normalizeBrPhoneDigits,
  normalizeRecoveryEmail,
} from './passwordRecovery';

export const MAX_FAILED_LOGIN_ATTEMPTS = 5;

export interface TwoFactorChallengeConfig {
  enabled: boolean;
  channel: PasswordRecoveryChannel;
  destination: string;
  maskedDestination: string;
}

export const isUserLockedByFailedAttempts = (
  authUser?: Pick<LocalUser, 'lockedByFailedAttempts' | 'failedLoginAttempts'> | null,
  teamMember?: Pick<TeamMember, 'lockedByFailedAttempts' | 'failedLoginAttempts'> | null,
): boolean => {
  return Boolean(
    authUser?.lockedByFailedAttempts ||
      teamMember?.lockedByFailedAttempts ||
      (authUser?.failedLoginAttempts || 0) >= MAX_FAILED_LOGIN_ATTEMPTS ||
      (teamMember?.failedLoginAttempts || 0) >= MAX_FAILED_LOGIN_ATTEMPTS,
  );
};

export const getRemainingLoginAttempts = (
  authUser?: Pick<LocalUser, 'failedLoginAttempts' | 'lockedByFailedAttempts'> | null,
): number => {
  if (!authUser || authUser.lockedByFailedAttempts) return 0;
  return Math.max(0, MAX_FAILED_LOGIN_ATTEMPTS - (authUser.failedLoginAttempts || 0));
};

export const recordFailedLoginAttempt = (opts: {
  authUsers: readonly LocalUser[];
  team: readonly TeamMember[];
  userId: string;
  nowMs?: number;
}): {
  nextAuthUsers: LocalUser[];
  nextTeam: TeamMember[];
  attempts: number;
  remainingAttempts: number;
  locked: boolean;
} => {
  const nowMs = opts.nowMs ?? Date.now();
  const target = opts.authUsers.find((u) => u.id === opts.userId);
  const currentAttempts = target?.failedLoginAttempts || 0;
  const attempts = currentAttempts + 1;
  const locked = Boolean(target?.lockedByFailedAttempts || attempts >= MAX_FAILED_LOGIN_ATTEMPTS);
  const lockedAt = locked ? target?.lockedAt || nowMs : undefined;

  const nextAuthUsers = opts.authUsers.map((u) =>
    u.id === opts.userId
      ? {
          ...u,
          failedLoginAttempts: attempts,
          lockedByFailedAttempts: locked,
          lockedAt,
        }
      : u,
  );

  const nextTeam = opts.team.map((m) =>
    m.id === opts.userId ||
    (target && m.user.trim().toLowerCase() === target.user.trim().toLowerCase())
      ? {
          ...m,
          failedLoginAttempts: attempts,
          lockedByFailedAttempts: locked,
          lockedAt,
        }
      : m,
  );

  return {
    nextAuthUsers,
    nextTeam,
    attempts,
    remainingAttempts: Math.max(0, MAX_FAILED_LOGIN_ATTEMPTS - attempts),
    locked,
  };
};

export const resetFailedLoginAttemptsOnSuccess = (opts: {
  authUsers: readonly LocalUser[];
  team: readonly TeamMember[];
  userId: string;
}): { nextAuthUsers: LocalUser[]; nextTeam: TeamMember[]; changed: boolean } => {
  const target = opts.authUsers.find((u) => u.id === opts.userId);
  const needsReset = Boolean(
    target &&
      ((target.failedLoginAttempts || 0) > 0 || target.lockedByFailedAttempts || target.lockedAt),
  );
  if (!needsReset) {
    return {
      nextAuthUsers: [...opts.authUsers],
      nextTeam: [...opts.team],
      changed: false,
    };
  }

  const nextAuthUsers = opts.authUsers.map((u) =>
    u.id === opts.userId
      ? {
          ...u,
          failedLoginAttempts: 0,
          lockedByFailedAttempts: false,
          lockedAt: undefined,
        }
      : u,
  );

  const nextTeam = opts.team.map((m) =>
    m.id === opts.userId ||
    (target && m.user.trim().toLowerCase() === target.user.trim().toLowerCase())
      ? {
          ...m,
          failedLoginAttempts: 0,
          lockedByFailedAttempts: false,
          lockedAt: undefined,
        }
      : m,
  );

  return { nextAuthUsers, nextTeam, changed: true };
};

export const unlockUserByAuditorMaster = (opts: {
  actorRole: UserRole;
  isOriginalMaster: boolean;
  simulatedRole?: UserRole | null;
  targetUserId: string;
  authUsers: readonly LocalUser[];
  team: readonly TeamMember[];
}):
  | { ok: true; nextAuthUsers: LocalUser[]; nextTeam: TeamMember[]; unlockedName: string }
  | { ok: false; error: string } => {
  if (opts.simulatedRole || !opts.isOriginalMaster || opts.actorRole !== 'auditor') {
    return {
      ok: false,
      error:
        'Somente o Auditor Master (em sessão real) pode desbloquear usuários bloqueados por tentativas incorretas.',
    };
  }

  const targetAuth = opts.authUsers.find((u) => u.id === opts.targetUserId);
  const targetMember = opts.team.find(
    (m) =>
      m.id === opts.targetUserId ||
      (targetAuth && m.user.trim().toLowerCase() === targetAuth.user.trim().toLowerCase()),
  );

  if (!targetAuth && !targetMember) {
    return { ok: false, error: 'Usuário não encontrado para desbloqueio.' };
  }

  const loginKey = (targetAuth?.user || targetMember?.user || '').trim().toLowerCase();

  const nextAuthUsers = opts.authUsers.map((u) =>
    u.id === opts.targetUserId || (loginKey && u.user.trim().toLowerCase() === loginKey)
      ? {
          ...u,
          failedLoginAttempts: 0,
          lockedByFailedAttempts: false,
          lockedAt: undefined,
        }
      : u,
  );

  const nextTeam = opts.team.map((m) =>
    m.id === opts.targetUserId || (loginKey && m.user.trim().toLowerCase() === loginKey)
      ? {
          ...m,
          failedLoginAttempts: 0,
          lockedByFailedAttempts: false,
          lockedAt: undefined,
        }
      : m,
  );

  return {
    ok: true,
    nextAuthUsers,
    nextTeam,
    unlockedName: targetMember?.nome || targetAuth?.nome || 'Usuário',
  };
};

export const resolveTwoFactorChallengeConfig = (
  authUser: LocalUser,
  teamMember?: TeamMember,
): TwoFactorChallengeConfig | null => {
  const enabled = Boolean(teamMember?.twoFactorEnabled ?? authUser.twoFactorEnabled);
  if (!enabled) return null;

  const preferredChannel: PasswordRecoveryChannel =
    teamMember?.twoFactorChannel || authUser.twoFactorChannel || 'email';
  const email = normalizeRecoveryEmail(teamMember?.email || authUser.email);
  const phone = normalizeBrPhoneDigits(teamMember?.telefone || authUser.telefone);

  if (preferredChannel === 'email' && isValidRecoveryEmail(email)) {
    return {
      enabled: true,
      channel: 'email',
      destination: email,
      maskedDestination: maskEmailForRecovery(email),
    };
  }
  if (preferredChannel === 'phone' && isValidBrPhone(phone)) {
    return {
      enabled: true,
      channel: 'phone',
      destination: phone,
      maskedDestination: maskPhoneForRecovery(phone),
    };
  }
  if (isValidRecoveryEmail(email)) {
    return {
      enabled: true,
      channel: 'email',
      destination: email,
      maskedDestination: maskEmailForRecovery(email),
    };
  }
  if (isValidBrPhone(phone)) {
    return {
      enabled: true,
      channel: 'phone',
      destination: phone,
      maskedDestination: maskPhoneForRecovery(phone),
    };
  }
  return null;
};
