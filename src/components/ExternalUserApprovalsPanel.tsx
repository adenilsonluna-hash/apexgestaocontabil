import React, { useMemo, useState } from 'react';
import {
  Building2,
  CheckCircle2,
  CheckSquare,
  Copy,
  ExternalLink,
  Link2,
  ShieldAlert,
  ShieldCheck,
  Square,
  UserCheck,
  XCircle,
} from 'lucide-react';
import { Client, PortalRequest, SystemModuleKey, UserRole } from '../types/apex';
import {
  EXTERNAL_USER_ALLOWED_ROLES,
  isExternalClientCompany,
  resolveTargetCompanyForExternalRequest,
} from '../utils/externalUserOnboarding';
import { formatDate } from '../utils/format';
import {
  buildCompanyUserRegistrationLink,
  ensurePortalToken,
  getClientPortalToken,
} from '../utils/portalAccess';
import {
  DEFAULT_MODULES_BY_ROLE,
  normalizeAllowedModules,
  SYSTEM_MODULES,
} from '../utils/teamAccess';

interface ExternalUserApprovalsPanelProps {
  requests: PortalRequest[];
  clients: Client[];
  isRealMaster: boolean;
  onApproveExternalUser: (opts: {
    request: PortalRequest;
    targetCompanyId: string;
    assignedRole: Exclude<UserRole, 'auditor'>;
    assignedModules: SystemModuleKey[];
    observacaoMaster?: string;
  }) => Promise<boolean> | boolean;
  onBlockExternalUser: (request: PortalRequest, observacaoMaster?: string) => void;
  onOpenCompanyRegistrationLink?: (clientId: string, token?: string) => void;
  onNotify: (msg: string, isOk?: boolean) => void;
}

const CLIENT_ALLOWED_MODULES = SYSTEM_MODULES.filter((m) => !m.officeOnly);

export const ExternalUserApprovalsPanel: React.FC<ExternalUserApprovalsPanelProps> = ({
  requests,
  clients,
  isRealMaster,
  onApproveExternalUser,
  onBlockExternalUser,
  onOpenCompanyRegistrationLink,
  onNotify,
}) => {
  const externalCompanies = useMemo(
    () =>
      clients
        .filter((c) => isExternalClientCompany(c) && c.st !== 'inativo')
        .sort((a, b) => a.nome.localeCompare(b.nome, 'pt-BR')),
    [clients],
  );

  const [selectedLinkCompanyId, setSelectedLinkCompanyId] = useState<string>(
    () => externalCompanies[0]?.id || '',
  );
  const [activeApproveId, setActiveApproveId] = useState<string | null>(null);
  const [targetCompanyId, setTargetCompanyId] = useState<string>('');
  const [assignedRole, setAssignedRole] = useState<Exclude<UserRole, 'auditor'>>('basico');
  const [assignedModules, setAssignedModules] = useState<SystemModuleKey[]>(
    normalizeAllowedModules(DEFAULT_MODULES_BY_ROLE.basico, 'basico', true),
  );
  const [masterNote, setMasterNote] = useState('');
  const [processing, setProcessing] = useState(false);

  const [activeBlockId, setActiveBlockId] = useState<string | null>(null);
  const [blockReason, setBlockReason] = useState('');

  const pendingRequests = useMemo(
    () => requests.filter((r) => r.status === 'pendente'),
    [requests],
  );
  const resolvedRequests = useMemo(
    () => requests.filter((r) => r.status !== 'pendente'),
    [requests],
  );

  const effectiveLinkCompany = useMemo(
    () =>
      externalCompanies.find((c) => c.id === selectedLinkCompanyId) || externalCompanies[0] || null,
    [externalCompanies, selectedLinkCompanyId],
  );

  const companyRegUrl = useMemo(() => {
    if (!effectiveLinkCompany) return '';
    const token =
      getClientPortalToken(effectiveLinkCompany, requests) ||
      effectiveLinkCompany.pt?.token ||
      undefined;
    return buildCompanyUserRegistrationLink(
      window.location.origin,
      effectiveLinkCompany.id,
      token,
    );
  }, [effectiveLinkCompany, requests]);

  const handleCopyCompanyLink = async () => {
    if (!companyRegUrl || !effectiveLinkCompany) return;
    try {
      await navigator.clipboard.writeText(companyRegUrl);
      onNotify(
        `Link de cadastro de usuários de ${effectiveLinkCompany.nome} copiado.`,
        true,
      );
    } catch {
      onNotify(`Link pronto: ${companyRegUrl}`, true);
    }
  };

  const openApproveForm = (req: PortalRequest) => {
    setActiveBlockId(null);
    setActiveApproveId(req.id);
    const matchedCompany = resolveTargetCompanyForExternalRequest(req, clients);
    setTargetCompanyId(matchedCompany?.id || externalCompanies[0]?.id || '');
    const initialRole: Exclude<UserRole, 'auditor'> = req.papelSugerido || 'basico';
    setAssignedRole(initialRole);
    const initialBase =
      req.allowedModulesSugeridos && req.allowedModulesSugeridos.length > 0
        ? req.allowedModulesSugeridos
        : [...(DEFAULT_MODULES_BY_ROLE[initialRole] || DEFAULT_MODULES_BY_ROLE.basico), 'area' as SystemModuleKey];
    setAssignedModules(normalizeAllowedModules(initialBase, initialRole, true));
    setMasterNote('');
  };

  const handleRoleChange = (nextRole: Exclude<UserRole, 'auditor'>) => {
    setAssignedRole(nextRole);
    setAssignedModules(
      normalizeAllowedModules(
        [...(DEFAULT_MODULES_BY_ROLE[nextRole] || DEFAULT_MODULES_BY_ROLE.basico), 'area' as SystemModuleKey],
        nextRole,
        true,
      ),
    );
  };

  const handleToggleModule = (modKey: SystemModuleKey) => {
    setAssignedModules((prev) => {
      const next = prev.includes(modKey) ? prev.filter((k) => k !== modKey) : [...prev, modKey];
      return normalizeAllowedModules(next, assignedRole, true);
    });
  };

  const handleConfirmApprove = async (req: PortalRequest) => {
    if (!targetCompanyId) {
      onNotify('Selecione a empresa cliente para vincular este usuário externo.');
      return;
    }
    setProcessing(true);
    try {
      const ok = await onApproveExternalUser({
        request: req,
        targetCompanyId,
        assignedRole,
        assignedModules,
        observacaoMaster: masterNote,
      });
      if (ok) {
        setActiveApproveId(null);
        setMasterNote('');
      }
    } finally {
      setProcessing(false);
    }
  };

  const handleConfirmBlock = (req: PortalRequest) => {
    onBlockExternalUser(
      req,
      blockReason.trim() || 'Solicitação recusada pelo Auditor Master.',
    );
    setActiveBlockId(null);
    setBlockReason('');
  };

  if (!isRealMaster) {
    return (
      <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F1A2E] p-6 text-center space-y-2">
        <ShieldAlert className="h-6 w-6 text-amber-500 mx-auto" />
        <div className="text-sm font-bold text-slate-900 dark:text-white">
          Liberação exclusiva do Auditor Master (sessão real)
        </div>
        <p className="text-xs text-slate-500 dark:text-slate-400 max-w-md mx-auto">
          Somente o Auditor Master autenticado em sessão real pode aprovar usuários externos
          cadastrados pelo link do Portal do Cliente e vinculá-los à empresa solicitante.
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-4" data-testid="external-user-approvals-panel">
      {/* Quick company registration link generator */}
      <div className="rounded-xl border border-teal-200 dark:border-teal-500/30 bg-white dark:bg-[#0F1A2E] p-4 space-y-3">
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div>
            <h3 className="text-xs font-extrabold uppercase tracking-wider text-teal-700 dark:text-teal-300 flex items-center gap-1.5">
              <Link2 className="h-3.5 w-3.5" />
              <span>Link do Portal para a empresa cadastrar seus usuários externos</span>
            </h3>
            <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
              Envie o link da empresa cliente. Cada usuário cadastrado pela empresa aparecerá abaixo
              para sua liberação exclusiva e vínculo automático à empresa solicitante.
            </p>
          </div>
        </div>

        {externalCompanies.length === 0 ? (
          <div className="text-xs text-slate-500 dark:text-slate-400">
            Cadastre primeiro uma empresa cliente em <strong>Clientes</strong> para gerar o link de
            cadastro de usuários externos.
          </div>
        ) : (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-2.5 items-center">
            <div className="lg:col-span-4">
              <select
                aria-label="Selecionar empresa cliente para gerar link"
                data-testid="external-link-company-select"
                value={effectiveLinkCompany?.id || ''}
                onChange={(e) => setSelectedLinkCompanyId(e.target.value)}
                className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 px-3 py-2 text-xs font-bold"
              >
                {externalCompanies.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.codigo ? `${c.codigo} · ` : ''}
                    {c.nome}
                  </option>
                ))}
              </select>
            </div>
            <div className="lg:col-span-5">
              <input
                type="text"
                readOnly
                aria-label="Link de cadastro de usuário externo da empresa"
                data-testid="external-company-reg-url"
                value={companyRegUrl}
                onFocus={(e) => e.currentTarget.select()}
                className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 px-3 py-2 text-[11px] font-mono"
              />
            </div>
            <div className="lg:col-span-3 flex flex-wrap items-center gap-1.5">
              <button
                type="button"
                data-testid="btn-copy-company-reg-link"
                onClick={() => void handleCopyCompanyLink()}
                className="flex-1 inline-flex items-center justify-center gap-1.5 rounded-lg bg-teal-600 hover:bg-teal-700 text-white px-3 py-2 text-xs font-extrabold transition cursor-pointer whitespace-nowrap"
              >
                <Copy className="h-3.5 w-3.5" />
                <span>Copiar link</span>
              </button>
              {onOpenCompanyRegistrationLink && effectiveLinkCompany && (
                <button
                  type="button"
                  data-testid="btn-open-company-reg-link"
                  onClick={() =>
                    onOpenCompanyRegistrationLink(
                      effectiveLinkCompany.id,
                      getClientPortalToken(effectiveLinkCompany, requests) ||
                        effectiveLinkCompany.pt?.token,
                    )
                  }
                  className="inline-flex items-center gap-1 rounded-lg border border-slate-200 dark:border-slate-700 px-2.5 py-2 text-xs font-bold hover:bg-slate-50 dark:hover:bg-slate-800 transition cursor-pointer whitespace-nowrap"
                >
                  <ExternalLink className="h-3.5 w-3.5" />
                  <span>Abrir</span>
                </button>
              )}
            </div>
          </div>
        )}
      </div>

      {/* Pending external user requests */}
      <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F1A2E] overflow-hidden">
        <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-xs font-extrabold uppercase tracking-wider text-slate-800 dark:text-slate-100">
              Usuários externos aguardando liberação ({pendingRequests.length})
            </h3>
            <p className="text-[11px] text-slate-500 dark:text-slate-400">
              Cada usuário cadastrado via link do Portal do Cliente só entra no sistema após sua
              aprovação e vínculo à empresa solicitante.
            </p>
          </div>
          <div className="inline-flex items-center gap-1.5 text-[11px] font-bold text-teal-700 dark:text-teal-300">
            <ShieldCheck className="h-3.5 w-3.5" />
            <span>Liberação exclusiva: Auditor Master</span>
          </div>
        </div>

        {pendingRequests.length === 0 ? (
          <div className="p-6 text-center text-xs text-slate-500 dark:text-slate-400">
            Nenhum usuário externo aguardando liberação no momento.
          </div>
        ) : (
          <div className="divide-y divide-slate-200 dark:divide-slate-800">
            {pendingRequests.map((req) => {
              const matchedCompany = resolveTargetCompanyForExternalRequest(req, clients);
              return (
                <div
                  key={req.id}
                  data-testid={`external-user-request-row-${req.id}`}
                  className="p-4 space-y-3"
                >
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="space-y-1 min-w-0">
                      <div className="flex flex-wrap items-center gap-2 text-xs">
                        {req.protocolo && (
                          <span className="font-mono font-extrabold text-amber-700 dark:text-amber-300">
                            {req.protocolo}
                          </span>
                        )}
                        <span className="font-bold text-slate-900 dark:text-white">
                          {req.nome}
                        </span>
                        {req.loginDesejado && (
                          <span className="font-mono text-[11px] text-teal-700 dark:text-teal-300">
                            login: {req.loginDesejado}
                          </span>
                        )}
                        {req.cargo && (
                          <span className="text-[11px] text-slate-500 dark:text-slate-400">
                            · {req.cargo}
                          </span>
                        )}
                      </div>

                      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-slate-600 dark:text-slate-300">
                        <span className="inline-flex items-center gap-1 font-bold text-slate-800 dark:text-slate-100">
                          <Building2 className="h-3 w-3 text-teal-600 dark:text-teal-400" />
                          Empresa solicitante: {matchedCompany?.nome || req.empresa}
                          {req.empresaOrigemLinkId && (
                            <span className="text-teal-700 dark:text-teal-300 font-semibold">
                              (via link oficial do portal)
                            </span>
                          )}
                        </span>
                        <span>Solicitado em {formatDate(req.criado)}</span>
                      </div>

                      <div className="flex flex-wrap gap-x-4 gap-y-0.5 text-[11px] text-slate-500 dark:text-slate-400">
                        {req.doc && <span>CPF: {req.doc}</span>}
                        {req.email && <span>E-mail: {req.email}</span>}
                        {req.tel && <span>Celular: {req.tel}</span>}
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-2 shrink-0">
                      <button
                        type="button"
                        data-testid={`btn-review-external-user-${req.id}`}
                        onClick={() => openApproveForm(req)}
                        className="inline-flex items-center gap-1.5 rounded-lg bg-teal-600 hover:bg-teal-700 text-white px-3 py-1.5 text-xs font-extrabold transition cursor-pointer"
                      >
                        <UserCheck className="h-3.5 w-3.5" />
                        <span>Liberar e vincular</span>
                      </button>
                      <button
                        type="button"
                        data-testid={`btn-block-external-user-${req.id}`}
                        onClick={() => {
                          setActiveApproveId(null);
                          setActiveBlockId(req.id);
                          setBlockReason('');
                        }}
                        className="inline-flex items-center gap-1.5 rounded-lg border border-rose-300 dark:border-rose-500/40 bg-rose-50 dark:bg-rose-500/10 text-rose-700 dark:text-rose-200 hover:bg-rose-100 px-3 py-1.5 text-xs font-bold transition cursor-pointer"
                      >
                        <XCircle className="h-3.5 w-3.5" />
                        <span>Recusar</span>
                      </button>
                    </div>
                  </div>

                  {activeApproveId === req.id && (
                    <div className="rounded-xl border border-teal-200 dark:border-teal-500/30 bg-teal-50/50 dark:bg-teal-500/5 p-4 space-y-3">
                      <div className="text-xs font-extrabold text-slate-900 dark:text-white">
                        Confirmar vínculo empresarial e permissões do usuário externo
                      </div>

                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                        <label className="block text-[11px] font-bold text-slate-700 dark:text-slate-200">
                          Empresa cliente vinculada *
                          <select
                            data-testid="approve-external-company-select"
                            value={targetCompanyId}
                            onChange={(e) => setTargetCompanyId(e.target.value)}
                            className="mt-1 w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-xs font-bold"
                          >
                            <option value="">Selecione a empresa solicitante...</option>
                            {externalCompanies.map((c) => (
                              <option key={c.id} value={c.id}>
                                {c.codigo ? `${c.codigo} · ` : ''}
                                {c.nome}
                              </option>
                            ))}
                          </select>
                        </label>

                        <label className="block text-[11px] font-bold text-slate-700 dark:text-slate-200">
                          Perfil de acesso na empresa *
                          <select
                            data-testid="approve-external-role-select"
                            value={assignedRole}
                            onChange={(e) =>
                              handleRoleChange(e.target.value as Exclude<UserRole, 'auditor'>)
                            }
                            className="mt-1 w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-xs font-bold"
                          >
                            {EXTERNAL_USER_ALLOWED_ROLES.map((opt) => (
                              <option key={opt.value} value={opt.value}>
                                {opt.label}
                              </option>
                            ))}
                          </select>
                        </label>
                      </div>

                      <div className="space-y-1.5">
                        <div className="text-[11px] font-bold text-slate-600 dark:text-slate-300">
                          Módulos liberados (isolados exclusivamente à empresa vinculada)
                        </div>
                        <div className="grid grid-cols-2 sm:grid-cols-3 gap-1.5">
                          {CLIENT_ALLOWED_MODULES.map((mod) => {
                            const checked = assignedModules.includes(mod.key);
                            return (
                              <button
                                key={mod.key}
                                type="button"
                                onClick={() => handleToggleModule(mod.key)}
                                className={`flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-left text-[11px] font-semibold transition cursor-pointer ${
                                  checked
                                    ? 'border-teal-500 bg-white dark:bg-slate-900 text-teal-800 dark:text-teal-200'
                                    : 'border-slate-200 dark:border-slate-700 bg-slate-50/70 dark:bg-slate-900/40 text-slate-500 dark:text-slate-400'
                                }`}
                              >
                                {checked ? (
                                  <CheckSquare className="h-3.5 w-3.5 text-teal-600 shrink-0" />
                                ) : (
                                  <Square className="h-3.5 w-3.5 text-slate-400 shrink-0" />
                                )}
                                <span className="truncate">{mod.shortLabel}</span>
                              </button>
                            );
                          })}
                        </div>
                      </div>

                      <label className="block text-[11px] font-bold text-slate-600 dark:text-slate-300">
                        Observação de auditoria (opcional)
                        <input
                          type="text"
                          value={masterNote}
                          onChange={(e) => setMasterNote(e.target.value)}
                          placeholder="Ex.: Liberação confirmada com o sócio administrador da empresa"
                          className="mt-1 w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-1.5 text-xs font-normal"
                        />
                      </label>

                      <div className="flex flex-wrap items-center justify-end gap-2">
                        <button
                          type="button"
                          onClick={() => setActiveApproveId(null)}
                          className="rounded-lg border border-slate-200 dark:border-slate-700 px-3 py-1.5 text-xs font-bold text-slate-600 dark:text-slate-300 cursor-pointer"
                        >
                          Cancelar
                        </button>
                        <button
                          type="button"
                          disabled={processing}
                          data-testid="btn-confirm-approve-external-user"
                          onClick={() => void handleConfirmApprove(req)}
                          className="inline-flex items-center gap-1.5 rounded-lg bg-teal-600 hover:bg-teal-700 text-white px-4 py-1.5 text-xs font-extrabold transition cursor-pointer disabled:opacity-60"
                        >
                          <CheckCircle2 className="h-3.5 w-3.5" />
                          <span>
                            {processing ? 'Liberando...' : 'Confirmar liberação e vincular'}
                          </span>
                        </button>
                      </div>
                    </div>
                  )}

                  {activeBlockId === req.id && (
                    <div className="rounded-xl border border-rose-200 dark:border-rose-500/30 bg-rose-50/50 dark:bg-rose-500/5 p-3.5 space-y-2.5">
                      <label className="block text-xs font-bold text-slate-800 dark:text-slate-200">
                        Motivo da recusa / bloqueio
                        <input
                          type="text"
                          value={blockReason}
                          onChange={(e) => setBlockReason(e.target.value)}
                          placeholder="Ex.: Pessoa não autorizada pela administração da empresa"
                          className="mt-1 w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-1.5 text-xs font-normal"
                        />
                      </label>
                      <div className="flex items-center justify-end gap-2">
                        <button
                          type="button"
                          onClick={() => setActiveBlockId(null)}
                          className="rounded-lg border border-slate-200 dark:border-slate-700 px-3 py-1.5 text-xs font-bold text-slate-600 dark:text-slate-300 cursor-pointer"
                        >
                          Cancelar
                        </button>
                        <button
                          type="button"
                          onClick={() => handleConfirmBlock(req)}
                          className="rounded-lg bg-rose-600 hover:bg-rose-700 text-white px-4 py-1.5 text-xs font-extrabold transition cursor-pointer"
                        >
                          Confirmar recusa
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Resolved history */}
      {resolvedRequests.length > 0 && (
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F1A2E] overflow-hidden">
          <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800">
            <h3 className="text-xs font-extrabold uppercase tracking-wider text-slate-700 dark:text-slate-200">
              Histórico de usuários externos analisados ({resolvedRequests.length})
            </h3>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/50 text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                  <th className="py-2 px-4">Usuário / Login</th>
                  <th className="py-2 px-3">Empresa vinculada</th>
                  <th className="py-2 px-3">Decisão</th>
                  <th className="py-2 px-3">Auditor Master</th>
                  <th className="py-2 px-3">Data</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                {resolvedRequests.map((req) => {
                  const linked = req.cli ? clients.find((c) => c.id === req.cli) : null;
                  return (
                    <tr key={req.id}>
                      <td className="py-2.5 px-4">
                        <div className="font-bold text-slate-900 dark:text-white">{req.nome}</div>
                        <div className="text-[11px] font-mono text-slate-500 dark:text-slate-400">
                          {req.approvedUserCode ? `${req.approvedUserCode} · ` : ''}
                          {req.loginDesejado || req.email || '—'}
                        </div>
                      </td>
                      <td className="py-2.5 px-3 font-semibold text-slate-700 dark:text-slate-200">
                        {linked?.nome || req.empresa}
                      </td>
                      <td className="py-2.5 px-3">
                        <span
                          className={`font-bold ${
                            req.status === 'aprovado'
                              ? 'text-teal-700 dark:text-teal-300'
                              : 'text-rose-700 dark:text-rose-300'
                          }`}
                        >
                          {req.status === 'aprovado' ? 'Liberado e vinculado' : 'Bloqueado / Recusado'}
                        </span>
                        {req.observacaoMaster && (
                          <div className="text-[11px] text-slate-500 dark:text-slate-400">
                            {req.observacaoMaster}
                          </div>
                        )}
                      </td>
                      <td className="py-2.5 px-3 text-slate-700 dark:text-slate-300">
                        {req.por || 'Auditor Master'}
                      </td>
                      <td className="py-2.5 px-3 font-mono text-[11px] text-slate-500 dark:text-slate-400">
                        {formatDate(req.em || req.criado)}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
};
