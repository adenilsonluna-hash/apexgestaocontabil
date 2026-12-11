import React, { useEffect, useState } from 'react';
import { Eye, KeyRound, ShieldCheck, UserCheck, UserPlus, Users } from 'lucide-react';
import {
  AppState,
  LocalUser,
  PasswordRevocationRequest,
  PortalRequest,
  StaffPermissions,
  SystemModuleKey,
  TeamMember,
  UserRole,
  UsersSubView,
} from '../types/apex';
import { AuditWorkspace } from '../components/AuditWorkspace';
import { useConfirmAction } from '../components/ConfirmDialogContext';
import { ExternalUserApprovalsPanel } from '../components/ExternalUserApprovalsPanel';
import { PasswordRevocationPanel } from '../components/PasswordRevocationPanel';
import { UnifiedPermissionsTable } from '../components/UnifiedPermissionsTable';
import { UnifiedUserFormModal } from '../components/UnifiedUserFormModal';
import {
  appendPortalRequestDeliveryLogs,
  approveExternalUserRequest,
  countPendingExternalUserRequests,
  rejectExternalUserRequest,
  requestExternalComplementaryData,
  startExternalRequestAnalysis,
} from '../utils/externalUserOnboarding';
import { DEFAULT_FIRST_ACCESS_PASSWORD } from '../utils/firstAccessSecurity';
import { unlockUserByAuditorMaster } from '../utils/authSecurity';
import { uid } from '../utils/format';
import {
  applyRevocationDecision,
  canActorRevokePassword,
  countPendingRevocationRequests,
  generateTemporaryPassword,
} from '../utils/passwordRecovery';
import { hashPassword } from '../utils/storage';
import {
  canManageTeamPermissions,
  guardMasterTeamMutation,
  resolveUserCompanyBinding,
  ROLE_SELECT_OPTIONS,
  ROLE_SHORT_LABELS,
} from '../utils/teamAccess';
import {
  mergeMemberIntoAuthUsers,
  normalizeDocIdentifier,
  syncAccountantsFromUsers,
  UnifiedUserDraft,
  validateAndBuildUnifiedUser,
} from '../utils/users';
import {
  buildUserManualSignatureAuditMessage,
  detectUserSignatureChange,
} from '../utils/userManualSignature';

interface UsersViewProps {
  state: AppState;
  currentRole: UserRole;
  currentUserName: string;
  canSwitchSessionRole: boolean;
  simulatedRole: UserRole | null;
  requestedSubTab?: UsersSubView;
  effectivePerms: StaffPermissions;
  authUsers: LocalUser[];
  onSyncAuthUsers: (updater: (prev: LocalUser[]) => LocalUser[]) => void;
  onSwitchSessionRole: (role: UserRole | null) => void;
  onOpenCompanyRegistrationLink?: (clientId: string, token?: string) => void;
  onUpdateState: (
    updater: (prev: AppState) => AppState,
    auditAction?: string,
    auditCompany?: { empresaId?: string; empresaNome?: string },
  ) => void;
  onNotify: (msg: string, isOk?: boolean) => void;
}

type CleanUsersTab = 'equipe' | 'liberacoes' | 'revogacoes' | 'audit';

export const UsersView: React.FC<UsersViewProps> = ({
  state,
  currentRole,
  currentUserName,
  canSwitchSessionRole,
  simulatedRole,
  requestedSubTab,
  effectivePerms,
  authUsers,
  onSyncAuthUsers,
  onSwitchSessionRole,
  onOpenCompanyRegistrationLink,
  onUpdateState,
  onNotify,
}) => {
  const canManage = canManageTeamPermissions(currentRole);
  const isRealMaster = canManage && canSwitchSessionRole && !simulatedRole;
  const canSeeAudit = canManage || effectivePerms.verAuditoria;
  const revocationRequests = state.passwordRevocationRequests || [];
  const pendingRevocationCount = countPendingRevocationRequests(revocationRequests);
  const externalRequests = state.portalRequests || [];
  const pendingExternalCount = countPendingExternalUserRequests(externalRequests);

  const [subTab, setSubTab] = useState<CleanUsersTab>(() => {
    if (!canManage) return 'audit';
    if (requestedSubTab === 'audit' || requestedSubTab === 'audit_detalhada') return 'audit';
    return 'equipe';
  });

  const { confirmDelete } = useConfirmAction();
  const [userModalOpen, setUserModalOpen] = useState(false);
  const [editingMember, setEditingMember] = useState<TeamMember | null>(null);

  useEffect(() => {
    if (!canManage) {
      setSubTab('audit');
      return;
    }
    if (requestedSubTab === 'audit' || requestedSubTab === 'audit_detalhada') {
      setSubTab('audit');
    } else if (requestedSubTab === 'equipe' || requestedSubTab === 'config') {
      setSubTab('equipe');
    }
  }, [requestedSubTab, canManage]);

  const officeName = state.config.prest.nome || 'APEX Inteligência Empresarial';

  const hasPasswordForMember = (member: TeamMember | null): boolean => {
    if (!member) return false;
    const normDoc = normalizeDocIdentifier(member.documento, member.docTipo);
    return authUsers.some(
      (u) =>
        u.id === member.id ||
        u.user.toLowerCase() === member.user.toLowerCase() ||
        (normDoc && u.documento && normalizeDocIdentifier(u.documento, u.docTipo) === normDoc),
    );
  };

  const openCreateModal = () => {
    if (!canManage) {
      onNotify('Apenas o Auditor Master pode cadastrar ou alterar usuários.');
      return;
    }
    setEditingMember(null);
    setUserModalOpen(true);
  };

  const openEditModal = (member: TeamMember) => {
    if (!canManage) {
      onNotify('Apenas o Auditor Master pode alterar permissões de usuários.');
      return;
    }
    setEditingMember(member);
    setUserModalOpen(true);
  };

  const handleSaveUnifiedUser = async (
    draft: UnifiedUserDraft,
    newPassword: string,
  ): Promise<boolean> => {
    const isEdit = Boolean(draft.id);
    const guard = guardMasterTeamMutation({
      actorRole: currentRole,
      team: state.team,
      targetId: draft.id,
      nextRole: draft.papel,
      nextActive: draft.ativo,
      action: isEdit ? 'update' : 'create',
    });
    if (!guard.allowed) {
      onNotify(guard.error || 'Ação não permitida.');
      return false;
    }

    const result = validateAndBuildUnifiedUser(draft, state.team);
    if (!result.ok) {
      onNotify(result.error);
      return false;
    }

    const { member, nextTeam } = result;
    const binding = resolveUserCompanyBinding(member, state.c, officeName);

    let passwordCredentials: { salt: string; h: string; mustChangePassword?: boolean } | undefined;
    if (newPassword.trim()) {
      const existingHasPass = isEdit && hasPasswordForMember(editingMember);
      if (existingHasPass) {
        onNotify(
          'A senha de um usuário existente só pode ser revogada pelo Auditor Master através de solicitação na aba Revogações de Senha.',
        );
        return false;
      }
      const salt = uid() + uid();
      const h = await hashPassword(newPassword.trim(), salt);
      passwordCredentials = { salt, h, mustChangePassword: false };
    }

    onSyncAuthUsers((prevAuth) => mergeMemberIntoAuthUsers(prevAuth, member, passwordCredentials));

    const previousMember = isEdit ? state.team.find((m) => m.id === member.id) : undefined;
    const signatureChange = detectUserSignatureChange(previousMember, member);
    const modCount = member.papel === 'auditor' ? 'acesso total' : `${member.allowedModules?.length || 0} módulo(s)`;
    const baseAuditMsg = isEdit
      ? `Atualizou usuário ${member.nome} (${member.codigo || member.user}) · Perfil ${ROLE_SHORT_LABELS[member.papel]} · ${modCount} · Empresa: ${binding.empresaNome}`
      : `Cadastrou usuário ${member.nome} (${member.codigo || member.user}) · Perfil ${ROLE_SHORT_LABELS[member.papel]} · ${modCount} · Empresa: ${binding.empresaNome}`;
    const auditMsg =
      signatureChange !== 'none'
        ? `${baseAuditMsg} · ${buildUserManualSignatureAuditMessage({
            action: signatureChange,
            targetUserName: member.nome,
            targetUserLogin: member.user,
            companyName: binding.empresaNome,
          })}`
        : baseAuditMsg;

    onUpdateState(
      (prev) => {
        const synced = syncAccountantsFromUsers(nextTeam, prev.accountants || [], prev.config.prest);
        return {
          ...prev,
          team: nextTeam,
          accountants: synced.accountants,
          config: synced.defaultAccountant
            ? {
                ...prev.config,
                prest: {
                  ...prev.config.prest,
                  contador: synced.defaultAccountant.nome,
                  cpf: synced.defaultAccountant.cpf || prev.config.prest.cpf,
                },
              }
            : prev.config,
        };
      },
      auditMsg,
      { empresaId: binding.empresaId, empresaNome: binding.empresaNome },
    );

    onNotify(
      isEdit
        ? `Permissões e cadastro de ${member.nome} atualizados.`
        : `Usuário ${member.nome} cadastrado com sucesso.`,
      true,
    );
    return true;
  };

  const handleToggleUserActive = (member: TeamMember) => {
    const nextActive = member.ativo === false;
    const guard = guardMasterTeamMutation({
      actorRole: currentRole,
      team: state.team,
      targetId: member.id,
      nextActive,
      action: 'toggle_active',
    });
    if (!guard.allowed) {
      onNotify(guard.error || 'Ação não permitida.');
      return;
    }

    const updatedMember: TeamMember = { ...member, ativo: nextActive };
    const binding = resolveUserCompanyBinding(member, state.c, officeName);

    onSyncAuthUsers((prev) => mergeMemberIntoAuthUsers(prev, updatedMember));
    onUpdateState(
      (prev) => {
        const nextTeam = prev.team.map((m) => (m.id === member.id ? updatedMember : m));
        const synced = syncAccountantsFromUsers(nextTeam, prev.accountants || [], prev.config.prest);
        return {
          ...prev,
          team: nextTeam,
          accountants: synced.accountants,
        };
      },
      `${nextActive ? 'Reativou' : 'Desativou'} acesso do usuário ${member.nome} (${member.codigo || member.user})`,
      { empresaId: binding.empresaId, empresaNome: binding.empresaNome },
    );
    onNotify(`Usuário ${member.nome} ${nextActive ? 'reativado' : 'desativado'}.`, true);
  };

  const handleUnlockUser = (member: TeamMember) => {
    const res = unlockUserByAuditorMaster({
      actorRole: currentRole,
      isOriginalMaster: canSwitchSessionRole && !simulatedRole,
      authUsers,
      team: state.team,
      targetUserId: member.id,
    });
    if (!res.ok) {
      onNotify(res.error || 'Somente o Auditor Master pode desbloquear usuários.');
      return;
    }
    const binding = resolveUserCompanyBinding(member, state.c, officeName);
    onSyncAuthUsers(() => res.nextAuthUsers);
    onUpdateState(
      (prev) => ({
        ...prev,
        team: res.nextTeam,
      }),
      `Desbloqueou acesso do usuário ${member.nome} (@${member.user}) após bloqueio por tentativas incorretas`,
      { empresaId: binding.empresaId, empresaNome: binding.empresaNome },
    );
    onNotify(`Acesso de ${member.nome} (@${member.user}) desbloqueado pelo Auditor Master.`, true);
  };

  const handleDeleteUser = async (member: TeamMember) => {
    const guard = guardMasterTeamMutation({
      actorRole: currentRole,
      team: state.team,
      targetId: member.id,
      action: 'delete',
    });
    if (!guard.allowed) {
      onNotify(guard.error || 'Ação não permitida.');
      return;
    }

    const binding = resolveUserCompanyBinding(member, state.c, officeName);
    const confirmed = await confirmDelete({
      entityKind: 'usuário',
      entityName: `${member.nome} (${member.codigo || member.user})`,
      extraDetail: `Perfil: ${ROLE_SHORT_LABELS[member.papel]} · Empresa: ${binding.empresaNome}. O acesso ao sistema será revogado permanentemente.`,
    });
    if (!confirmed) return;

    const normDoc = normalizeDocIdentifier(member.documento, member.docTipo);

    onSyncAuthUsers((prev) =>
      prev.filter(
        (u) =>
          u.id !== member.id &&
          u.user.toLowerCase() !== member.user.toLowerCase() &&
          !(normDoc && u.documento && normalizeDocIdentifier(u.documento, u.docTipo) === normDoc),
      ),
    );
    onUpdateState(
      (prev) => {
        const nextTeam = prev.team.filter((m) => m.id !== member.id);
        const synced = syncAccountantsFromUsers(nextTeam, prev.accountants || [], prev.config.prest);
        return {
          ...prev,
          team: nextTeam,
          accountants: synced.accountants,
        };
      },
      `Removeu usuário ${member.nome} (${member.codigo || member.user})`,
      { empresaId: binding.empresaId, empresaNome: binding.empresaNome },
    );
    onNotify(`Usuário ${member.nome} removido.`, true);
  };

  const handleApproveRevocation = async (
    request: PasswordRevocationRequest,
    tempPassword: string,
    observacaoMaster?: string,
  ): Promise<boolean> => {
    const check = canActorRevokePassword({
      actorRole: currentRole,
      isOriginalMaster: canSwitchSessionRole,
      simulatedRole,
      requests: revocationRequests,
      requestId: request.id,
      targetUserId: request.targetUserId,
    });
    if (!check.allowed) {
      onNotify(check.error || 'Ação não autorizada.');
      return false;
    }

    const cleanTemp = tempPassword.trim();
    if (cleanTemp.length < 6) {
      onNotify('A senha temporária deve ter no mínimo 6 caracteres.');
      return false;
    }

    const salt = uid() + uid();
    const h = await hashPassword(cleanTemp, salt);

    onSyncAuthUsers((prevAuth) =>
      prevAuth.map((u) => {
        const matches =
          (request.targetUserId && u.id === request.targetUserId) ||
          u.user.trim().toLowerCase() === request.targetLogin.trim().toLowerCase();
        return matches ? { ...u, salt, h, mustChangePassword: true } : u;
      }),
    );

    onUpdateState(
      (prev) => ({
        ...prev,
        passwordRevocationRequests: applyRevocationDecision(
          prev.passwordRevocationRequests || [],
          {
            requestId: request.id,
            decision: 'revogada',
            resolvedBy: currentUserName,
            observacaoMaster,
          },
        ),
      }),
      `Revogou senha do usuário ${request.targetUserName} (${request.targetLogin}) mediante solicitação ${request.protocolo}`,
      {
        empresaId: request.empresaId,
        empresaNome: request.empresaNome || officeName,
      },
    );

    onNotify(
      `Senha de ${request.targetUserName} revogada (${request.protocolo}). Entregue a senha temporária ao usuário.`,
      true,
    );
    return true;
  };

  const handleRejectRevocation = (
    request: PasswordRevocationRequest,
    observacaoMaster?: string,
  ) => {
    const check = canActorRevokePassword({
      actorRole: currentRole,
      isOriginalMaster: canSwitchSessionRole,
      simulatedRole,
      requests: revocationRequests,
      requestId: request.id,
      targetUserId: request.targetUserId,
    });
    if (!check.allowed) {
      onNotify(check.error || 'Ação não autorizada.');
      return;
    }

    onUpdateState(
      (prev) => ({
        ...prev,
        passwordRevocationRequests: applyRevocationDecision(
          prev.passwordRevocationRequests || [],
          {
            requestId: request.id,
            decision: 'recusada',
            resolvedBy: currentUserName,
            observacaoMaster,
          },
        ),
      }),
      `Recusou solicitação de revogação de senha ${request.protocolo} (${request.targetUserName})`,
      {
        empresaId: request.empresaId,
        empresaNome: request.empresaNome || officeName,
      },
    );

    onNotify(`Solicitação ${request.protocolo} recusada e registrada em auditoria.`, true);
  };

  const handleStartExternalAnalysis = (request: PortalRequest) => {
    const result = startExternalRequestAnalysis({
      actorRole: currentRole,
      isOriginalMaster: canSwitchSessionRole,
      simulatedRole,
      masterName: currentUserName,
      request,
      portalRequests: externalRequests,
    });
    if (!result.ok) {
      onNotify(result.error);
      return;
    }
    onUpdateState(
      (prev) => ({
        ...prev,
        portalRequests: result.nextPortalRequests,
      }),
      `Iniciou análise da solicitação ${request.protocolo || request.id} (${request.nome})`,
    );
    onNotify(`Solicitação ${request.protocolo || ''} marcada como "Em análise".`, true);
  };

  const handleRequestExternalComplementation = (
    request: PortalRequest,
    detalhesSolicitados: string,
  ): boolean => {
    const result = requestExternalComplementaryData({
      actorRole: currentRole,
      isOriginalMaster: canSwitchSessionRole,
      simulatedRole,
      masterName: currentUserName,
      request,
      detalhesSolicitados,
      portalRequests: externalRequests,
    });
    if (!result.ok) {
      onNotify(result.error);
      return false;
    }
    onUpdateState(
      (prev) => ({
        ...prev,
        portalRequests: result.nextPortalRequests,
      }),
      `Solicitou dados complementares para ${request.nome} (${request.protocolo || request.id}): ${detalhesSolicitados.trim().slice(0, 120)}`,
    );
    onNotify(
      `Solicitação ${request.protocolo || ''} atualizada para "Aguardando dados complementares".`,
      true,
    );
    return true;
  };

  const handleApproveExternalUser = async (opts: {
    request: PortalRequest;
    targetCompanyId: string;
    assignedRole: Exclude<UserRole, 'auditor'>;
    assignedModules: SystemModuleKey[];
    observacaoMaster?: string;
  }): Promise<boolean> => {
    // Always hash the standard initial first-access password ("123456") with a per-user random salt
    // and enforce mandatory first-access identity verification + password replacement.
    const salt = uid() + uid();
    const h = await hashPassword(DEFAULT_FIRST_ACCESS_PASSWORD, salt);
    const fallbackCredentials = {
      salt,
      h,
      mustChangePassword: true,
      firstAccessPending: true,
    };

    const result = approveExternalUserRequest({
      actorRole: currentRole,
      isOriginalMaster: canSwitchSessionRole,
      simulatedRole,
      masterName: currentUserName,
      request: opts.request,
      targetCompanyId: opts.targetCompanyId,
      assignedRole: opts.assignedRole,
      assignedModules: opts.assignedModules,
      observacaoMaster: opts.observacaoMaster,
      fallbackCredentials,
      clients: state.c,
      team: state.team,
      authUsers,
      portalRequests: externalRequests,
    });

    if (!result.ok) {
      onNotify(result.error);
      return false;
    }

    onSyncAuthUsers(() => result.nextAuthUsers);
    onUpdateState(
      (prev) => ({
        ...prev,
        c: result.nextClients,
        team: result.nextTeam,
        portalRequests: result.nextPortalRequests,
      }),
      `Aprovou solicitação ${opts.request.protocolo || opts.request.id}, criou usuário ${result.member.nome} (${result.member.codigo || result.member.user}) vinculado à empresa ${result.company.nome} com senha inicial padrão e troca obrigatória no primeiro acesso`,
      { empresaId: result.company.id, empresaNome: result.company.nome },
    );

    // Dispatch honest backend approval notifications (Email / SMS) and persist real delivery status
    try {
      const notifRes = await fetch('/api/notifications/access-approved', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Requested-With': 'apex-ui',
        },
        body: JSON.stringify({
          requestId: opts.request.id,
          protocolo: opts.request.protocolo,
          userName: result.member.nome,
          username: result.member.user,
          companyName: result.company.nome,
          email: result.member.email,
          phone: result.member.telefone,
          officeName,
        }),
      });
      if (notifRes.ok) {
        const payload = await notifRes.json();
        if (Array.isArray(payload.deliveries) && payload.deliveries.length > 0) {
          onUpdateState((prev) => ({
            ...prev,
            portalRequests: appendPortalRequestDeliveryLogs(
              prev.portalRequests,
              opts.request.id,
              payload.deliveries,
              currentUserName,
            ),
          }));
        }
      }
    } catch {
      // Non-blocking: approval succeeded; delivery attempt failure is safely ignored if offline
    }

    onNotify(
      `Acesso aprovado para ${result.member.nome} na empresa ${result.company.nome}. Primeiro acesso exigirá confirmação por SMS ou e-mail e criação de nova senha pessoal.`,
      true,
    );
    return true;
  };

  const handleIssueMasterFirstAccessCode = async (
    request: PortalRequest,
  ): Promise<{ ok: true; code: string; expiresAt: number } | { ok: false; error: string }> => {
    if (!isRealMaster) {
      const err = 'Somente o Auditor Master (em sessão real) pode emitir código de confirmação de 1º acesso.';
      onNotify(err);
      return { ok: false, error: err };
    }
    const targetUser = authUsers.find(
      (u) =>
        (request.approvedUserId && u.id === request.approvedUserId) ||
        (request.loginDesejado &&
          u.user.trim().toLowerCase() === request.loginDesejado.trim().toLowerCase()),
    );
    if (!targetUser) {
      const err = 'Usuário vinculado à solicitação não encontrado na base de autenticação.';
      onNotify(err);
      return { ok: false, error: err };
    }
    try {
      const res = await fetch('/api/auth/first-access/master-code', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Requested-With': 'apex-ui',
        },
        body: JSON.stringify({ userId: targetUser.id }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        code?: string;
        challengeToken?: string;
        expiresAt?: number;
        error?: string;
      };
      if (!res.ok || !data.ok || !data.code || !data.challengeToken) {
        const err = data.error || 'Não foi possível gerar o código de confirmação de 1º acesso.';
        onNotify(err);
        return { ok: false, error: err };
      }

      // Persist ONLY the signed non-plaintext HMAC token on LocalUser (NEVER the 6-digit code)
      onSyncAuthUsers((prev) =>
        prev.map((u) =>
          u.id === targetUser.id
            ? {
                ...u,
                firstAccessPending: true,
                mustChangePassword: true,
                firstAccessMasterToken: data.challengeToken,
                firstAccessMasterTokenExpiresAt: data.expiresAt,
              }
            : u,
        ),
      );
      onUpdateState(
        (prev) => prev,
        `Emitiu código temporário de confirmação de 1º acesso (validade 10 min) para ${targetUser.nome} (${targetUser.user})`,
        request.cli ? { empresaId: request.cli, empresaNome: request.empresa } : undefined,
      );
      onNotify(`Código de confirmação de 1º acesso gerado para ${targetUser.nome} (válido por 10 minutos).`, true);
      return { ok: true, code: data.code, expiresAt: data.expiresAt || Date.now() + 600_000 };
    } catch {
      const err = 'Falha de comunicação ao gerar o código de confirmação de 1º acesso.';
      onNotify(err);
      return { ok: false, error: err };
    }
  };

  const handleRejectExternalUser = (request: PortalRequest, justificativa: string): boolean => {
    const result = rejectExternalUserRequest({
      actorRole: currentRole,
      isOriginalMaster: canSwitchSessionRole,
      simulatedRole,
      masterName: currentUserName,
      request,
      justificativa,
      team: state.team,
      authUsers,
      portalRequests: externalRequests,
    });
    if (!result.ok) {
      onNotify(result.error);
      return false;
    }

    onSyncAuthUsers(() => result.nextAuthUsers);
    onUpdateState(
      (prev) => ({
        ...prev,
        team: result.nextTeam,
        portalRequests: result.nextPortalRequests,
      }),
      `Indeferiu solicitação ${request.protocolo || request.id} de ${request.nome} (${request.empresaInformada || request.empresa}) — Justificativa: ${justificativa.trim().slice(0, 140)}`,
      { empresaId: request.cli, empresaNome: request.empresaInformada || request.empresa },
    );
    onNotify(`Solicitação de ${request.nome} indeferida e registrada em auditoria.`, true);
    return true;
  };

  return (
    <div className="space-y-4">
      {/* Single clean page header */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0">
          <h2 className="text-lg font-extrabold tracking-tight text-slate-900 dark:text-white">
            Equipe e Auditoria
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Controle centralizado de usuários, vínculo por empresa, permissões por módulo e trilha de auditoria.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {canSwitchSessionRole && (
            <div className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0F1A2E] px-2.5 py-1.5">
              <Eye className="h-3.5 w-3.5 text-teal-600 dark:text-teal-400 shrink-0" />
              <select
                aria-label="Simular visualização de perfil"
                data-testid="master-simulate-role-select"
                value={simulatedRole || ''}
                onChange={(e) => {
                  const val = e.target.value as UserRole | '';
                  onSwitchSessionRole(val || null);
                }}
                className="bg-transparent text-xs font-bold text-slate-700 dark:text-slate-200 focus:outline-none cursor-pointer"
              >
                <option value="">Visualizar como: Auditor Master (real)</option>
                {ROLE_SELECT_OPTIONS.filter((r) => r.value !== 'auditor').map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    Simular perfil: {opt.label}
                  </option>
                ))}
              </select>
            </div>
          )}

          {canManage && (
            <button
              type="button"
              data-testid="btn-new-user"
              onClick={openCreateModal}
              className="inline-flex items-center gap-1.5 rounded-xl bg-teal-600 hover:bg-teal-700 px-3.5 py-2 text-xs font-extrabold text-white transition cursor-pointer whitespace-nowrap shrink-0"
            >
              <UserPlus className="h-3.5 w-3.5" />
              <span>Novo usuário</span>
            </button>
          )}
        </div>
      </div>

      {/* Simulation notice when Master is previewing another role */}
      {canSwitchSessionRole && simulatedRole && (
        <div className="rounded-xl border border-amber-300 dark:border-amber-500/40 bg-amber-50/80 dark:bg-amber-500/10 px-4 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs">
          <span className="font-semibold text-amber-900 dark:text-amber-200">
            Modo simulação ativo: exibindo o menu e permissões do perfil{' '}
            <strong>{ROLE_SHORT_LABELS[simulatedRole]}</strong>.
          </span>
          <button
            type="button"
            onClick={() => onSwitchSessionRole(null)}
            className="font-extrabold text-amber-900 dark:text-amber-200 underline cursor-pointer whitespace-nowrap"
          >
            Voltar para Auditor Master
          </button>
        </div>
      )}

      {/* Pending external user approval alert for Auditor Master */}
      {isRealMaster && pendingExternalCount > 0 && subTab !== 'liberacoes' && (
        <div
          data-testid="master-pending-external-users-alert"
          className="rounded-xl border border-teal-300 dark:border-teal-500/40 bg-teal-50/90 dark:bg-teal-500/10 px-4 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs"
        >
          <span className="font-semibold text-teal-950 dark:text-teal-200">
            Há <strong>{pendingExternalCount}</strong> usuário(s) externo(s) cadastrado(s) pelo link
            do Portal do Cliente aguardando liberação e vínculo à empresa.
          </span>
          <button
            type="button"
            onClick={() => setSubTab('liberacoes')}
            className="font-extrabold text-teal-950 dark:text-teal-200 underline cursor-pointer whitespace-nowrap"
          >
            Analisar liberações
          </button>
        </div>
      )}

      {/* Pending revocation alert for Auditor Master */}
      {isRealMaster && pendingRevocationCount > 0 && subTab !== 'revogacoes' && (
        <div
          data-testid="master-pending-revocations-alert"
          className="rounded-xl border border-amber-300 dark:border-amber-500/40 bg-amber-50/90 dark:bg-amber-500/10 px-4 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs"
        >
          <span className="font-semibold text-amber-950 dark:text-amber-200">
            Há <strong>{pendingRevocationCount}</strong> solicitação(ões) pendente(s) de revogação de
            senha aguardando análise exclusiva do Auditor Master.
          </span>
          <button
            type="button"
            onClick={() => setSubTab('revogacoes')}
            className="font-extrabold text-amber-950 dark:text-amber-200 underline cursor-pointer whitespace-nowrap"
          >
            Analisar solicitações
          </button>
        </div>
      )}

      {/* Clean tab underline navigation */}
      {(canManage || canSeeAudit) ? (
        <div
          role="tablist"
          aria-label="Seções de Equipe e Auditoria"
          className="flex flex-wrap items-center gap-6 border-b border-slate-200 dark:border-slate-800"
        >
          {canManage && (
            <button
              type="button"
              role="tab"
              aria-selected={subTab === 'equipe'}
              data-testid="users-tab-equipe"
              onClick={() => setSubTab('equipe')}
              className={`inline-flex items-center gap-2 pb-2.5 text-xs font-extrabold border-b-2 transition cursor-pointer whitespace-nowrap ${
                subTab === 'equipe'
                  ? 'border-teal-600 text-teal-700 dark:border-teal-400 dark:text-teal-300'
                  : 'border-transparent text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200'
              }`}
            >
              <Users className="h-3.5 w-3.5" />
              <span>Usuários e Permissões</span>
              <span className="font-mono-num text-[11px] opacity-75">({state.team.length})</span>
            </button>
          )}

          {canManage && (
            <button
              type="button"
              role="tab"
              aria-selected={subTab === 'liberacoes'}
              data-testid="users-tab-liberacoes"
              onClick={() => setSubTab('liberacoes')}
              className={`inline-flex items-center gap-2 pb-2.5 text-xs font-extrabold border-b-2 transition cursor-pointer whitespace-nowrap ${
                subTab === 'liberacoes'
                  ? 'border-teal-600 text-teal-700 dark:border-teal-400 dark:text-teal-300'
                  : 'border-transparent text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200'
              }`}
            >
              <UserCheck className="h-3.5 w-3.5" />
              <span>Liberações Externas</span>
              <span
                className={`font-mono-num text-[11px] ${
                  pendingExternalCount > 0
                    ? 'text-teal-700 dark:text-teal-300 font-extrabold'
                    : 'opacity-75'
                }`}
              >
                ({pendingExternalCount})
              </span>
            </button>
          )}

          {canManage && (
            <button
              type="button"
              role="tab"
              aria-selected={subTab === 'revogacoes'}
              data-testid="users-tab-revogacoes"
              onClick={() => setSubTab('revogacoes')}
              className={`inline-flex items-center gap-2 pb-2.5 text-xs font-extrabold border-b-2 transition cursor-pointer whitespace-nowrap ${
                subTab === 'revogacoes'
                  ? 'border-teal-600 text-teal-700 dark:border-teal-400 dark:text-teal-300'
                  : 'border-transparent text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200'
              }`}
            >
              <KeyRound className="h-3.5 w-3.5" />
              <span>Revogações de Senha</span>
              <span
                className={`font-mono-num text-[11px] ${
                  pendingRevocationCount > 0
                    ? 'text-amber-700 dark:text-amber-300 font-extrabold'
                    : 'opacity-75'
                }`}
              >
                ({pendingRevocationCount})
              </span>
            </button>
          )}

          {canSeeAudit && (
            <button
              type="button"
              role="tab"
              aria-selected={subTab === 'audit'}
              data-testid="users-tab-audit"
              onClick={() => setSubTab('audit')}
              className={`inline-flex items-center gap-2 pb-2.5 text-xs font-extrabold border-b-2 transition cursor-pointer whitespace-nowrap ${
                subTab === 'audit'
                  ? 'border-teal-600 text-teal-700 dark:border-teal-400 dark:text-teal-300'
                  : 'border-transparent text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200'
              }`}
            >
              <ShieldCheck className="h-3.5 w-3.5" />
              <span>Auditoria e Segurança</span>
              <span className="font-mono-num text-[11px] opacity-75">({state.audit.length})</span>
            </button>
          )}
        </div>
      ) : (
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F1A2E] p-6 text-center space-y-2">
          <ShieldCheck className="h-6 w-6 text-slate-400 mx-auto" />
          <div className="text-sm font-bold text-slate-900 dark:text-white">
            Módulo restrito ao Auditor Master
          </div>
          <p className="text-xs text-slate-500 dark:text-slate-400 max-w-md mx-auto">
            O perfil <strong>{ROLE_SHORT_LABELS[currentRole]}</strong> não possui acesso à gestão de
            equipe ou auditoria. Utilize o menu lateral para testar os módulos liberados para este
            perfil.
          </p>
        </div>
      )}

      {/* Tab Content */}
      {subTab === 'equipe' && canManage && (
        <UnifiedPermissionsTable
          team={state.team}
          authUsers={authUsers}
          clients={state.c}
          officeName={officeName}
          canManage={canManage}
          isRealMaster={isRealMaster}
          onEditUser={openEditModal}
          onToggleUserActive={handleToggleUserActive}
          onUnlockUser={handleUnlockUser}
          onDeleteUser={handleDeleteUser}
        />
      )}

      {subTab === 'liberacoes' && canManage && (
        <ExternalUserApprovalsPanel
          requests={externalRequests}
          clients={state.c}
          authUsers={authUsers}
          isRealMaster={isRealMaster}
          onStartAnalysis={handleStartExternalAnalysis}
          onRequestComplementation={handleRequestExternalComplementation}
          onApproveExternalUser={handleApproveExternalUser}
          onRejectExternalUser={handleRejectExternalUser}
          onIssueMasterFirstAccessCode={handleIssueMasterFirstAccessCode}
          onOpenPublicRegistrationLink={
            onOpenCompanyRegistrationLink ? () => onOpenCompanyRegistrationLink('') : undefined
          }
          onNotify={onNotify}
        />
      )}

      {subTab === 'revogacoes' && canManage && (
        <PasswordRevocationPanel
          requests={revocationRequests}
          isRealMaster={isRealMaster}
          onApproveRevocation={handleApproveRevocation}
          onRejectRevocation={handleRejectRevocation}
          onNotify={onNotify}
        />
      )}

      {subTab === 'audit' && canSeeAudit && (
        <AuditWorkspace
          logs={state.audit}
          clients={state.c}
          officeName={officeName}
          onNotify={onNotify}
        />
      )}

      <UnifiedUserFormModal
        open={userModalOpen}
        editingMember={editingMember}
        clients={state.c}
        officeName={officeName}
        hasPasswordRegistered={hasPasswordForMember(editingMember)}
        onClose={() => {
          setUserModalOpen(false);
          setEditingMember(null);
        }}
        onSave={handleSaveUnifiedUser}
      />
    </div>
  );
};
