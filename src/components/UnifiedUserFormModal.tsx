import React, { ChangeEvent, useEffect, useId, useMemo, useState } from 'react';
import {
  Building2,
  CheckCircle2,
  CheckSquare,
  KeyRound,
  PenTool,
  ShieldCheck,
  Square,
  Trash2,
  Upload,
  UserCheck,
  X,
} from 'lucide-react';
import {
  Client,
  StaffPermissions,
  SystemModuleKey,
  TeamMember,
  UserDocType,
  UserRole,
} from '../types/apex';
import { useMatchedSignatureUrl } from '../hooks/useMatchedSignatureUrl';
import { readImageFileAsPngDataUrl } from '../utils/documentSignaturePipeline';
import { validateSignatureImageFile } from '../utils/userManualSignature';
import { DEFAULT_STAFF_PERMISSIONS, resolveStaffPermissions } from '../utils/finance';
import { SELF_OFFICE_CLIENT_ID } from '../utils/selfOfficeClient';
import {
  ACTION_PERMISSIONS,
  ALL_SYSTEM_MODULE_KEYS,
  DEFAULT_MODULES_BY_ROLE,
  MODULE_GROUP_LABELS,
  ModuleGroupId,
  normalizeAllowedModules,
  resolveUserAllowedModules,
  ROLE_SELECT_OPTIONS,
  syncStaffPermissionsFromAccess,
  SYSTEM_MODULES,
} from '../utils/teamAccess';
import {
  buildSuggestedLogin,
  formatDocIdentifier,
  UnifiedUserDraft,
  USER_DOC_TYPE_LABELS,
} from '../utils/users';

interface UnifiedUserFormModalProps {
  open: boolean;
  editingMember: TeamMember | null;
  clients: Client[];
  officeName: string;
  hasPasswordRegistered: boolean;
  onClose: () => void;
  onSave: (draft: UnifiedUserDraft, newPassword: string) => Promise<boolean> | boolean;
}

const MODULE_GROUPS_ORDER: ModuleGroupId[] = ['gestao', 'financeiro', 'tecnico', 'governanca'];

const createInitialDraft = (member: TeamMember | null): UnifiedUserDraft => {
  if (!member) {
    const defaultRole: UserRole = 'funcionario';
    const defaultModules = [...DEFAULT_MODULES_BY_ROLE[defaultRole]];
    return {
      nome: '',
      docTipo: 'cpf',
      documento: '',
      user: '',
      email: '',
      telefone: '',
      cargo: '',
      papel: defaultRole,
      empresaId: SELF_OFFICE_CLIENT_ID,
      allowedModules: defaultModules,
      ativo: true,
      isAccountant: false,
      crc: '',
      accountantDefault: false,
      twoFactorEnabled: false,
      twoFactorChannel: 'email',
      assinaturaManualUrl: '',
      assinaturaManualNome: '',
      assinaturaManualAtualizadaEm: undefined,
      permissions: syncStaffPermissionsFromAccess(
        defaultRole,
        defaultModules,
        DEFAULT_STAFF_PERMISSIONS[defaultRole],
        false,
      ),
    };
  }

  const resolvedPerms = resolveStaffPermissions(member.papel, member.permissions);
  const empresaId = member.empresaId || SELF_OFFICE_CLIENT_ID;
  const resolvedModules = resolveUserAllowedModules(member, member.papel, resolvedPerms, false);

  return {
    id: member.id,
    codigo: member.codigo,
    nome: member.nome || '',
    docTipo: member.docTipo || 'cpf',
    documento: member.documento || '',
    user: member.user || '',
    email: member.email || '',
    telefone: member.telefone || '',
    cargo: member.cargo || '',
    papel: member.papel === 'comum' ? 'basico' : member.papel,
    empresaId,
    allowedModules: resolvedModules,
    ativo: member.ativo !== false,
    isAccountant: Boolean(
      member.isAccountant || member.papel === 'contador' || resolvedPerms.assinarDocumentos,
    ),
    crc: member.crc || '',
    accountantDefault: Boolean(member.accountantDefault),
    twoFactorEnabled: Boolean(member.twoFactorEnabled),
    twoFactorChannel: member.twoFactorChannel || 'email',
    assinaturaManualUrl: member.assinaturaManualUrl || '',
    assinaturaManualNome: member.assinaturaManualNome || '',
    assinaturaManualAtualizadaEm: member.assinaturaManualAtualizadaEm,
    permissions: resolvedPerms,
  };
};

export const UnifiedUserFormModal: React.FC<UnifiedUserFormModalProps> = ({
  open,
  editingMember,
  clients,
  officeName,
  hasPasswordRegistered,
  onClose,
  onSave,
}) => {
  const sigUploadId = useId();
  const [draft, setDraft] = useState<UnifiedUserDraft>(() => createInitialDraft(editingMember));
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [loginManuallyEdited, setLoginManuallyEdited] = useState(Boolean(editingMember));
  const [uploadingSignature, setUploadingSignature] = useState(false);
  const [signatureError, setSignatureError] = useState('');
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);

  const matchedSignaturePreviewUrl = useMatchedSignatureUrl(
    draft.assinaturaManualUrl || undefined,
    [255, 255, 255],
  );

  useEffect(() => {
    if (!open) return;
    setDraft(createInitialDraft(editingMember));
    setPassword('');
    setConfirmPassword('');
    setLoginManuallyEdited(Boolean(editingMember));
    setUploadingSignature(false);
    setSignatureError('');
    setError('');
    setSaving(false);
  }, [open, editingMember]);

  const officeClient = useMemo(
    () => clients.find((c) => c.id === SELF_OFFICE_CLIENT_ID || c.isSelfOffice) || null,
    [clients],
  );
  const otherClients = useMemo(
    () =>
      clients
        .filter((c) => c.id !== SELF_OFFICE_CLIENT_ID && !c.isSelfOffice)
        .sort((a, b) => a.nome.localeCompare(b.nome, 'pt-BR')),
    [clients],
  );

  if (!open) return null;

  const isCompanyRestricted = Boolean(
    draft.empresaId && draft.empresaId !== SELF_OFFICE_CLIENT_ID && draft.empresaId !== officeClient?.id,
  );
  const isMaster = draft.papel === 'auditor' && !isCompanyRestricted;
  const activeModules = draft.allowedModules || [];

  const applyAccessChange = (
    nextRole: UserRole,
    nextModules: SystemModuleKey[],
    nextActions: Partial<Pick<StaffPermissions, 'editar' | 'baixar' | 'excluir' | 'assinarDocumentos'>>,
    nextCompanyRestricted: boolean,
  ) => {
    const safeRole: UserRole =
      nextCompanyRestricted && nextRole === 'auditor' ? 'admin' : nextRole;
    const normalizedMods = normalizeAllowedModules(nextModules, safeRole, nextCompanyRestricted);
    const syncedPerms = syncStaffPermissionsFromAccess(
      safeRole,
      normalizedMods,
      nextActions,
      nextCompanyRestricted,
    );
    setDraft((prev) => ({
      ...prev,
      papel: safeRole,
      allowedModules: normalizedMods,
      permissions: syncedPerms,
      isAccountant: safeRole === 'contador' ? true : prev.isAccountant,
    }));
  };

  const handleCompanyChange = (nextEmpresaId: string) => {
    const nextRestricted =
      nextEmpresaId !== SELF_OFFICE_CLIENT_ID && nextEmpresaId !== officeClient?.id;
    const nextRole: UserRole =
      nextRestricted && draft.papel === 'auditor' ? 'financeiro' : draft.papel;
    const nextModules = normalizeAllowedModules(activeModules, nextRole, nextRestricted);
    const syncedPerms = syncStaffPermissionsFromAccess(
      nextRole,
      nextModules,
      {
        editar: draft.permissions.editar,
        baixar: draft.permissions.baixar,
        excluir: draft.permissions.excluir,
        assinarDocumentos: draft.permissions.assinarDocumentos,
      },
      nextRestricted,
    );
    setDraft((prev) => ({
      ...prev,
      empresaId: nextEmpresaId,
      papel: nextRole,
      allowedModules: nextModules,
      permissions: syncedPerms,
    }));
  };

  const handleRoleChange = (nextRole: UserRole) => {
    const defaultMods = normalizeAllowedModules(
      DEFAULT_MODULES_BY_ROLE[nextRole] || DEFAULT_MODULES_BY_ROLE.basico,
      nextRole,
      isCompanyRestricted,
    );
    const roleDefaults = DEFAULT_STAFF_PERMISSIONS[nextRole] || DEFAULT_STAFF_PERMISSIONS.basico;
    applyAccessChange(nextRole, defaultMods, roleDefaults, isCompanyRestricted);
  };

  const handleToggleModule = (modKey: SystemModuleKey) => {
    const exists = activeModules.includes(modKey);
    const nextMods = exists
      ? activeModules.filter((k) => k !== modKey)
      : [...activeModules, modKey];
    applyAccessChange(
      draft.papel,
      nextMods,
      {
        editar: draft.permissions.editar,
        baixar: draft.permissions.baixar,
        excluir: draft.permissions.excluir,
        assinarDocumentos: draft.permissions.assinarDocumentos,
      },
      isCompanyRestricted,
    );
  };

  const handleToggleAction = (key: 'editar' | 'baixar' | 'excluir' | 'assinarDocumentos') => {
    const nextActions = {
      editar: draft.permissions.editar,
      baixar: draft.permissions.baixar,
      excluir: draft.permissions.excluir,
      assinarDocumentos: draft.permissions.assinarDocumentos,
      [key]: !draft.permissions[key],
    };
    const nextSynced = syncStaffPermissionsFromAccess(
      draft.papel,
      activeModules,
      nextActions,
      isCompanyRestricted,
    );
    setDraft((prev) => ({
      ...prev,
      permissions: nextSynced,
      ...(key === 'assinarDocumentos' ? { isAccountant: nextActions.assinarDocumentos } : {}),
    }));
  };

  const handleSignatureFileChange = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setSignatureError('');
    const validation = validateSignatureImageFile(file);
    if (!validation.ok) {
      setSignatureError(validation.error);
      return;
    }
    setUploadingSignature(true);
    try {
      const cleanedPng = await readImageFileAsPngDataUrl(file);
      setDraft((prev) => ({
        ...prev,
        assinaturaManualUrl: cleanedPng,
        assinaturaManualNome: prev.assinaturaManualNome?.trim() || prev.nome.trim(),
        assinaturaManualAtualizadaEm: new Date().toISOString(),
      }));
    } catch (err) {
      setSignatureError(
        err instanceof Error ? err.message : 'Não foi possível processar a imagem da assinatura.',
      );
    } finally {
      setUploadingSignature(false);
    }
  };

  const handleRemoveSignature = () => {
    setSignatureError('');
    setDraft((prev) => ({
      ...prev,
      assinaturaManualUrl: '',
      assinaturaManualNome: '',
      assinaturaManualAtualizadaEm: undefined,
    }));
  };

  const handleDocChange = (value: string) => {
    setDraft((prev) => {
      const next = { ...prev, documento: value };
      if (!loginManuallyEdited) {
        next.user = buildSuggestedLogin(prev.nome, value, prev.docTipo);
      }
      return next;
    });
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');

    const trimmedPass = password.trim();
    const trimmedConfirm = confirmPassword.trim();

    if (!editingMember && !trimmedPass) {
      setError('Defina uma senha inicial (mínimo de 6 caracteres) para o usuário.');
      return;
    }
    if (trimmedPass && trimmedPass.length < 6) {
      setError('A senha deve ter pelo menos 6 caracteres.');
      return;
    }
    if (trimmedPass && trimmedPass !== trimmedConfirm) {
      setError('A confirmação de senha não confere.');
      return;
    }

    const finalNormalizedModules = normalizeAllowedModules(
      activeModules,
      draft.papel,
      isCompanyRestricted,
    );
    const finalPerms = syncStaffPermissionsFromAccess(
      draft.papel,
      finalNormalizedModules,
      {
        editar: draft.permissions.editar,
        baixar: draft.permissions.baixar,
        excluir: draft.permissions.excluir,
        assinarDocumentos: Boolean(draft.permissions.assinarDocumentos || draft.isAccountant),
      },
      isCompanyRestricted,
    );

    const payload: UnifiedUserDraft = {
      ...draft,
      allowedModules: finalNormalizedModules,
      permissions: finalPerms,
    };

    setSaving(true);
    try {
      const ok = await onSave(payload, trimmedPass);
      if (ok) {
        onClose();
      }
    } finally {
      setSaving(false);
    }
  };

  const availableRoleOptions = isCompanyRestricted
    ? ROLE_SELECT_OPTIONS.filter((r) => r.value !== 'auditor')
    : ROLE_SELECT_OPTIONS;

  const visibleModuleGroups = MODULE_GROUPS_ORDER.map((groupId) => ({
    groupId,
    label: MODULE_GROUP_LABELS[groupId],
    items: SYSTEM_MODULES.filter(
      (m) => m.group === groupId && (!isCompanyRestricted || !m.officeOnly),
    ),
  })).filter((g) => g.items.length > 0);

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 backdrop-blur-[2px] p-3 sm:p-5 overflow-y-auto"
      role="dialog"
      aria-modal="true"
      aria-labelledby="unified-user-modal-title"
    >
      <div className="w-full max-w-3xl max-h-[92vh] flex flex-col rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F1A2E] text-slate-900 dark:text-slate-100 shadow-2xl overflow-hidden">
        {/* Header */}
        <div className="flex items-center justify-between gap-3 px-5 py-4 border-b border-slate-200 dark:border-slate-800">
          <div className="min-w-0">
            <h2
              id="unified-user-modal-title"
              className="text-base font-extrabold tracking-tight text-slate-900 dark:text-white truncate"
            >
              {editingMember ? `Editar usuário · ${editingMember.nome}` : 'Novo usuário'}
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Defina identificação, empresa vinculada e os módulos autorizados pelo Auditor Master.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Fechar janela"
            className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800 transition cursor-pointer shrink-0"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Form Body */}
        <form onSubmit={handleSubmit} className="flex-1 overflow-y-auto px-5 py-4 space-y-5">
          {error && (
            <div className="rounded-xl border border-rose-300 dark:border-rose-500/40 bg-rose-50 dark:bg-rose-500/10 px-3.5 py-2.5 text-xs font-semibold text-rose-800 dark:text-rose-200">
              {error}
            </div>
          )}

          {/* Section 1: Identificação e Vínculo Empresarial */}
          <section className="space-y-3">
            <div className="flex items-center justify-between border-b border-slate-200 dark:border-slate-800 pb-1.5">
              <h3 className="text-xs font-extrabold uppercase tracking-wider text-slate-600 dark:text-slate-300">
                1. Identificação e vínculo empresarial
              </h3>
              <label className="inline-flex items-center gap-2 text-xs font-semibold text-slate-700 dark:text-slate-200 cursor-pointer">
                <input
                  type="checkbox"
                  checked={draft.ativo}
                  onChange={(e) => setDraft((prev) => ({ ...prev, ativo: e.target.checked }))}
                  className="h-3.5 w-3.5 rounded accent-teal-600"
                />
                <span>Usuário ativo</span>
              </label>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="sm:col-span-2">
                <label className="block text-[11px] font-bold text-slate-600 dark:text-slate-300 mb-1">
                  Empresa vinculada *
                </label>
                <div className="relative">
                  <Building2 className="h-3.5 w-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <select
                    data-testid="user-modal-company-select"
                    value={draft.empresaId || SELF_OFFICE_CLIENT_ID}
                    onChange={(e) => handleCompanyChange(e.target.value)}
                    className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 pl-8 pr-3 py-2 text-xs font-semibold focus:border-teal-500"
                  >
                    <option value={officeClient?.id || SELF_OFFICE_CLIENT_ID}>
                      {officeClient?.nome || officeName} — Escritório (Equipe Interna)
                    </option>
                    {otherClients.map((client) => (
                      <option key={client.id} value={client.id}>
                        {client.codigo ? `${client.codigo} · ` : ''}
                        {client.nome} (Acesso restrito a esta empresa)
                      </option>
                    ))}
                  </select>
                </div>
                <p className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">
                  {isCompanyRestricted
                    ? 'Acesso isolado: este usuário visualizará exclusivamente os dados e módulos liberados para a empresa selecionada.'
                    : 'Integrante interno da APEX: acessará apenas os módulos da carteira liberados pelo Auditor Master.'}
                </p>
              </div>

              <div className="sm:col-span-2">
                <label className="block text-[11px] font-bold text-slate-600 dark:text-slate-300 mb-1">
                  Nome completo *
                </label>
                <input
                  type="text"
                  required
                  data-testid="user-modal-name"
                  value={draft.nome}
                  onChange={(e) => setDraft((prev) => ({ ...prev, nome: e.target.value }))}
                  placeholder="Ex.: Ana Paula Silva"
                  className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-xs font-medium focus:border-teal-500"
                />
              </div>

              <div>
                <label className="block text-[11px] font-bold text-slate-600 dark:text-slate-300 mb-1">
                  Tipo de documento
                </label>
                <select
                  value={draft.docTipo}
                  onChange={(e) =>
                    setDraft((prev) => ({ ...prev, docTipo: e.target.value as UserDocType }))
                  }
                  className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-xs font-medium focus:border-teal-500"
                >
                  {Object.entries(USER_DOC_TYPE_LABELS).map(([k, label]) => (
                    <option key={k} value={k}>
                      {label}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-[11px] font-bold text-slate-600 dark:text-slate-300 mb-1">
                  CPF / CNPJ / Documento *
                </label>
                <input
                  type="text"
                  required
                  data-testid="user-modal-doc"
                  value={draft.documento}
                  onChange={(e) => handleDocChange(e.target.value)}
                  onBlur={() =>
                    setDraft((prev) => ({
                      ...prev,
                      documento: formatDocIdentifier(prev.documento, prev.docTipo),
                    }))
                  }
                  placeholder={draft.docTipo === 'cnpj' ? '00.000.000/0001-00' : '000.000.000-00'}
                  className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-xs font-mono-num focus:border-teal-500"
                />
              </div>

              <div>
                <label className="block text-[11px] font-bold text-slate-600 dark:text-slate-300 mb-1">
                  Login de acesso *
                </label>
                <input
                  type="text"
                  required
                  data-testid="user-modal-login"
                  value={draft.user}
                  onChange={(e) => {
                    setLoginManuallyEdited(true);
                    setDraft((prev) => ({ ...prev, user: e.target.value }));
                  }}
                  placeholder="Ex.: ana.silva"
                  className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-xs font-medium focus:border-teal-500"
                />
              </div>

              <div>
                <label className="block text-[11px] font-bold text-slate-600 dark:text-slate-300 mb-1">
                  Cargo / Função
                </label>
                <input
                  type="text"
                  value={draft.cargo}
                  onChange={(e) => setDraft((prev) => ({ ...prev, cargo: e.target.value }))}
                  placeholder="Ex.: Analista Fiscal, Assistente DP..."
                  className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-xs font-medium focus:border-teal-500"
                />
              </div>

              <div>
                <label className="block text-[11px] font-bold text-slate-600 dark:text-slate-300 mb-1">
                  E-mail (recuperação de senha)
                </label>
                <input
                  type="email"
                  value={draft.email}
                  onChange={(e) => setDraft((prev) => ({ ...prev, email: e.target.value }))}
                  placeholder="usuario@empresa.com.br"
                  className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-xs font-medium focus:border-teal-500"
                />
                <p className="mt-0.5 text-[10.5px] text-slate-500 dark:text-slate-400">
                  Usado para envio de código quando o usuário esquecer a senha.
                </p>
              </div>

              <div>
                <label className="block text-[11px] font-bold text-slate-600 dark:text-slate-300 mb-1">
                  Celular / WhatsApp (recuperação de senha)
                </label>
                <input
                  type="text"
                  value={draft.telefone}
                  onChange={(e) => setDraft((prev) => ({ ...prev, telefone: e.target.value }))}
                  placeholder="(68) 99999-0000"
                  className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-xs font-medium focus:border-teal-500"
                />
                <p className="mt-0.5 text-[10.5px] text-slate-500 dark:text-slate-400">
                  Permite receber código de recuperação no celular cadastrado.
                </p>
              </div>

              {editingMember && hasPasswordRegistered ? (
                <div className="sm:col-span-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50/80 dark:bg-slate-900/60 px-3.5 py-2.5 text-[11px] text-slate-600 dark:text-slate-300">
                  <div className="inline-flex items-center gap-1.5 font-bold text-slate-800 dark:text-slate-100">
                    <KeyRound className="h-3.5 w-3.5 text-teal-600 dark:text-teal-400" />
                    <span>Política de revogação de senha ativa</span>
                  </div>
                  <p className="mt-1">
                    Este usuário já possui senha cadastrada. Em caso de esquecimento, o usuário deve
                    recuperar pelo e-mail ou celular cadastrado; caso não consiga, somente o{' '}
                    <strong>Auditor Master</strong> poderá revogar a senha mediante solicitação
                    registrada na aba <strong>Revogações de Senha</strong>.
                  </p>
                </div>
              ) : (
                <>
                  <div>
                    <label className="block text-[11px] font-bold text-slate-600 dark:text-slate-300 mb-1">
                      <span className="inline-flex items-center gap-1">
                        <KeyRound className="h-3 w-3" />
                        Senha inicial de acesso *
                      </span>
                    </label>
                    <input
                      type="password"
                      data-testid="user-modal-password"
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      placeholder="Mínimo 6 caracteres"
                      className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-xs font-medium focus:border-teal-500"
                    />
                  </div>

                  <div>
                    <label className="block text-[11px] font-bold text-slate-600 dark:text-slate-300 mb-1">
                      Confirmar senha *
                    </label>
                    <input
                      type="password"
                      data-testid="user-modal-password-confirm"
                      value={confirmPassword}
                      onChange={(e) => setConfirmPassword(e.target.value)}
                      placeholder="Repita a senha"
                      className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-xs font-medium focus:border-teal-500"
                    />
                  </div>
                </>
              )}
              {/* Two-factor authentication (2FA) optional security toggle */}
              <div className="sm:col-span-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50/70 dark:bg-slate-900/50 px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-3">
                <label className="inline-flex items-center gap-2 text-xs font-semibold text-slate-700 dark:text-slate-200 cursor-pointer">
                  <input
                    type="checkbox"
                    data-testid="user-modal-2fa-checkbox"
                    checked={Boolean(draft.twoFactorEnabled)}
                    onChange={(e) =>
                      setDraft((prev) => ({ ...prev, twoFactorEnabled: e.target.checked }))
                    }
                    className="h-3.5 w-3.5 rounded accent-[#0B1F3A] dark:accent-[#D4AF37]"
                  />
                  <span>Exigir verificação em 2 etapas (2FA) no login</span>
                </label>
                {draft.twoFactorEnabled && (
                  <select
                    aria-label="Canal de envio do código 2FA"
                    value={draft.twoFactorChannel || 'email'}
                    onChange={(e) =>
                      setDraft((prev) => ({
                        ...prev,
                        twoFactorChannel: e.target.value as 'email' | 'phone',
                      }))
                    }
                    className="rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-1 text-xs font-semibold"
                  >
                    <option value="email">Código por e-mail</option>
                    <option value="phone">Código por celular / SMS</option>
                  </select>
                )}
              </div>
            </div>

            {/* Optional Accountant CRC row */}
            {!isCompanyRestricted && (
              <div className="pt-1 space-y-2">
                <label className="inline-flex items-center gap-2 text-xs font-semibold text-slate-700 dark:text-slate-200 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={draft.isAccountant}
                    onChange={(e) => {
                      const checked = e.target.checked;
                      setDraft((prev) => ({
                        ...prev,
                        isAccountant: checked,
                        permissions: { ...prev.permissions, assinarDocumentos: checked },
                      }));
                    }}
                    className="h-3.5 w-3.5 rounded accent-teal-600"
                  />
                  <span>Contador responsável (habilita registro CRC para assinatura de documentos)</span>
                </label>
                {draft.isAccountant && (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pl-5">
                    <div>
                      <label className="block text-[11px] font-bold text-slate-600 dark:text-slate-300 mb-1">
                        Registro CRC *
                      </label>
                      <input
                        type="text"
                        value={draft.crc}
                        onChange={(e) => setDraft((prev) => ({ ...prev, crc: e.target.value }))}
                        placeholder="Ex.: CRC/AC 001234/O-5"
                        className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-xs font-medium focus:border-teal-500"
                      />
                    </div>
                    <div className="flex items-end pb-2">
                      <label className="inline-flex items-center gap-2 text-xs font-semibold text-slate-700 dark:text-slate-200 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={draft.accountantDefault}
                          onChange={(e) =>
                            setDraft((prev) => ({ ...prev, accountantDefault: e.target.checked }))
                          }
                          className="h-3.5 w-3.5 rounded accent-teal-600"
                        />
                        <span>Definir como contador padrão nas emissões</span>
                      </label>
                    </div>
                  </div>
                )}
              </div>
            )}
            {/* Individual Manual Signature Section */}
            <div
              data-testid="user-modal-signature-section"
              className="rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50/75 dark:bg-slate-900/50 p-3.5 space-y-3"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2 min-w-0">
                  <PenTool className="h-4 w-4 text-teal-600 dark:text-teal-400 shrink-0" />
                  <div className="min-w-0">
                    <div className="text-xs font-extrabold text-slate-900 dark:text-white">
                      Imagem de Assinatura Manual Individual
                    </div>
                    <p className="text-[11px] text-slate-500 dark:text-slate-400">
                      Assinatura exclusiva deste usuário vinculada à empresa selecionada (separada da assinatura institucional da empresa).
                    </p>
                  </div>
                </div>
                <div className="flex items-center gap-2">
                  <label
                    htmlFor={sigUploadId}
                    data-testid="user-modal-signature-upload-btn"
                    className={`inline-flex items-center gap-1.5 rounded-xl border border-teal-600/35 bg-white dark:bg-slate-900 px-3 py-1.5 text-xs font-bold text-teal-800 dark:text-teal-300 hover:bg-teal-50 dark:hover:bg-teal-950/40 transition ${
                      uploadingSignature ? 'opacity-60 pointer-events-none' : 'cursor-pointer'
                    }`}
                  >
                    <Upload className="h-3.5 w-3.5" />
                    <span>
                      {uploadingSignature
                        ? 'Processando...'
                        : draft.assinaturaManualUrl
                          ? 'Substituir assinatura'
                          : 'Enviar assinatura'}
                    </span>
                  </label>
                  <input
                    id={sigUploadId}
                    data-testid="user-modal-signature-input"
                    type="file"
                    accept="image/png,image/jpeg,image/webp"
                    onChange={(e) => void handleSignatureFileChange(e)}
                    className="sr-only"
                  />
                  {draft.assinaturaManualUrl && (
                    <button
                      type="button"
                      data-testid="user-modal-signature-remove-btn"
                      onClick={handleRemoveSignature}
                      className="inline-flex items-center gap-1 rounded-xl border border-rose-200 dark:border-rose-500/40 bg-white dark:bg-slate-900 px-2.5 py-1.5 text-xs font-bold text-rose-700 dark:text-rose-300 hover:bg-rose-50 dark:hover:bg-rose-950/30 transition cursor-pointer"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                      <span>Remover</span>
                    </button>
                  )}
                </div>
              </div>

              {signatureError && (
                <div className="rounded-lg border border-rose-300 dark:border-rose-500/40 bg-rose-50 dark:bg-rose-500/10 px-3 py-1.5 text-[11px] font-semibold text-rose-800 dark:text-rose-200">
                  {signatureError}
                </div>
              )}

              {draft.assinaturaManualUrl ? (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 items-center">
                  <div className="rounded-xl bg-white px-4 py-3 border border-slate-200 flex flex-col items-center justify-center">
                    <img
                      data-testid="user-modal-signature-preview"
                      src={matchedSignaturePreviewUrl || draft.assinaturaManualUrl}
                      alt={`Assinatura manual de ${draft.nome || 'usuário'}`}
                      className="h-14 max-w-[220px] object-contain mx-auto border-0 shadow-none bg-transparent mix-blend-multiply"
                    />
                    <div className="w-40 border-t border-slate-400/70 mt-1" />
                    <span className="mt-1 text-[10px] font-bold text-emerald-700 inline-flex items-center gap-1">
                      <CheckCircle2 className="h-3 w-3" />
                      Assinatura pronta (fundo limpo e sem borda)
                    </span>
                  </div>
                  <div className="space-y-1.5">
                    <label className="block text-[11px] font-bold text-slate-600 dark:text-slate-300">
                      Nome exibido na assinatura
                      <input
                        type="text"
                        data-testid="user-modal-signature-name"
                        value={draft.assinaturaManualNome || ''}
                        onChange={(e) =>
                          setDraft((prev) => ({ ...prev, assinaturaManualNome: e.target.value }))
                        }
                        placeholder={draft.nome || 'Nome do usuário responsável'}
                        className="mt-1 w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-1.5 text-xs font-medium focus:border-teal-500"
                      />
                    </label>
                    <p className="text-[10.5px] text-slate-500 dark:text-slate-400 leading-relaxed">
                      Identifica automaticamente o usuário responsável em recibos, declarações e documentos autorizados. Alterações são registradas no Relatório de Auditoria e Segurança.
                    </p>
                  </div>
                </div>
              ) : (
                <p className="text-[11px] text-slate-500 dark:text-slate-400">
                  Nenhuma assinatura individual cadastrada. Aceita PNG, JPG ou WebP com remoção automática de fundo.
                </p>
              )}
            </div>
          </section>

          {/* Section 2: Perfil e Controle de Acessos */}
          <section className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 dark:border-slate-800 pb-1.5">
              <h3 className="text-xs font-extrabold uppercase tracking-wider text-slate-600 dark:text-slate-300">
                2. Perfil e permissões de acesso
              </h3>
              {!isMaster && (
                <div className="flex items-center gap-2 text-[11px] font-bold">
                  <button
                    type="button"
                    onClick={() => handleRoleChange(draft.papel)}
                    className="text-teal-700 dark:text-teal-400 hover:underline cursor-pointer whitespace-nowrap"
                  >
                    Padrão do perfil
                  </button>
                  <span className="text-slate-300 dark:text-slate-700">·</span>
                  <button
                    type="button"
                    onClick={() =>
                      applyAccessChange(
                        draft.papel,
                        [...ALL_SYSTEM_MODULE_KEYS],
                        {
                          editar: true,
                          baixar: true,
                          excluir: false,
                          assinarDocumentos: draft.permissions.assinarDocumentos,
                        },
                        isCompanyRestricted,
                      )
                    }
                    className="text-slate-600 dark:text-slate-300 hover:underline cursor-pointer whitespace-nowrap"
                  >
                    Marcar todos
                  </button>
                  <span className="text-slate-300 dark:text-slate-700">·</span>
                  <button
                    type="button"
                    onClick={() =>
                      applyAccessChange(
                        draft.papel,
                        ['painel'],
                        { editar: false, baixar: false, excluir: false, assinarDocumentos: false },
                        isCompanyRestricted,
                      )
                    }
                    className="text-slate-500 dark:text-slate-400 hover:underline cursor-pointer whitespace-nowrap"
                  >
                    Mínimo
                  </button>
                </div>
              )}
            </div>

            <div>
              <label className="block text-[11px] font-bold text-slate-600 dark:text-slate-300 mb-1">
                Perfil base
              </label>
              <select
                data-testid="user-modal-role-select"
                value={draft.papel}
                onChange={(e) => handleRoleChange(e.target.value as UserRole)}
                className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-xs font-semibold focus:border-teal-500"
              >
                {availableRoleOptions.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label} — {opt.summary}
                  </option>
                ))}
              </select>
            </div>

            {isMaster ? (
              <div className="rounded-xl border border-teal-200 dark:border-teal-500/30 bg-teal-50/70 dark:bg-teal-950/30 p-3.5 flex items-start gap-2.5">
                <ShieldCheck className="h-4 w-4 text-teal-600 dark:text-teal-400 shrink-0 mt-0.5" />
                <div className="text-xs leading-relaxed text-teal-900 dark:text-teal-100">
                  <span className="font-extrabold">Auditor Master</span> possui acesso completo a
                  todos os módulos e é a autoridade responsável por conceder ou revogar permissões
                  dos demais usuários do escritório.
                </div>
              </div>
            ) : (
              <div className="space-y-4">
                {/* Modules grouped cleanly */}
                <div className="space-y-3">
                  {visibleModuleGroups.map((group) => (
                    <div key={group.groupId} className="space-y-1.5">
                      <div className="text-[11px] font-bold text-slate-500 dark:text-slate-400">
                        {group.label}
                      </div>
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
                        {group.items.map((mod) => {
                          const checked = activeModules.includes(mod.key);
                          return (
                            <button
                              key={mod.key}
                              type="button"
                              data-testid={`user-modal-module-${mod.key}`}
                              onClick={() => handleToggleModule(mod.key)}
                              className={`flex items-start gap-2 rounded-xl border px-3 py-2 text-left transition cursor-pointer ${
                                checked
                                  ? 'border-teal-500/60 bg-teal-50/60 dark:bg-teal-500/10 text-slate-900 dark:text-white'
                                  : 'border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900/60 text-slate-600 dark:text-slate-400 hover:border-slate-300 dark:hover:border-slate-700'
                              }`}
                            >
                              {checked ? (
                                <CheckSquare className="h-4 w-4 text-teal-600 dark:text-teal-400 shrink-0 mt-0.5" />
                              ) : (
                                <Square className="h-4 w-4 text-slate-400 shrink-0 mt-0.5" />
                              )}
                              <div className="min-w-0">
                                <div className="text-xs font-bold leading-snug">{mod.label}</div>
                                <div className="text-[11px] text-slate-500 dark:text-slate-400 leading-tight mt-0.5">
                                  {mod.description}
                                </div>
                              </div>
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  ))}
                </div>

                {/* Operational Actions */}
                <div className="space-y-1.5 pt-1 border-t border-slate-200 dark:border-slate-800">
                  <div className="text-[11px] font-bold text-slate-500 dark:text-slate-400">
                    Ações permitidas nos módulos liberados
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
                    {ACTION_PERMISSIONS.filter(
                      (a) => !isCompanyRestricted || a.key !== 'assinarDocumentos',
                    ).map((action) => {
                      const checked = Boolean(draft.permissions[action.key]);
                      return (
                        <button
                          key={action.key}
                          type="button"
                          data-testid={`user-modal-action-${action.key}`}
                          onClick={() => handleToggleAction(action.key)}
                          className={`flex items-start gap-2 rounded-xl border px-3 py-2 text-left transition cursor-pointer ${
                            checked
                              ? 'border-slate-900/25 dark:border-teal-500/50 bg-slate-50 dark:bg-slate-800/80 text-slate-900 dark:text-white'
                              : 'border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900/60 text-slate-600 dark:text-slate-400 hover:border-slate-300 dark:hover:border-slate-700'
                          }`}
                        >
                          {checked ? (
                            <CheckSquare className="h-4 w-4 text-teal-600 dark:text-teal-400 shrink-0 mt-0.5" />
                          ) : (
                            <Square className="h-4 w-4 text-slate-400 shrink-0 mt-0.5" />
                          )}
                          <div className="min-w-0">
                            <div className="text-xs font-bold leading-snug">{action.label}</div>
                            <div className="text-[11px] text-slate-500 dark:text-slate-400 leading-tight mt-0.5">
                              {action.description}
                            </div>
                          </div>
                        </button>
                      );
                    })}
                  </div>
                </div>
              </div>
            )}
          </section>

          {/* Footer Actions */}
          <div className="flex items-center justify-end gap-2 pt-3 border-t border-slate-200 dark:border-slate-800">
            <button
              type="button"
              onClick={onClose}
              className="rounded-xl border border-slate-200 dark:border-slate-700 px-4 py-2 text-xs font-bold text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 transition cursor-pointer whitespace-nowrap"
            >
              Cancelar
            </button>
            <button
              type="submit"
              disabled={saving}
              data-testid="user-modal-submit"
              className="inline-flex items-center gap-1.5 rounded-xl bg-teal-600 hover:bg-teal-700 disabled:opacity-60 px-4 py-2 text-xs font-extrabold text-white transition cursor-pointer whitespace-nowrap"
            >
              <UserCheck className="h-3.5 w-3.5" />
              <span>{saving ? 'Salvando...' : editingMember ? 'Salvar alterações' : 'Cadastrar usuário'}</span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
