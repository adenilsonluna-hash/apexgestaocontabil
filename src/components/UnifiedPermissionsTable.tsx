import React, { useMemo, useState } from 'react';
import {
  Building2,
  Lock,
  Power,
  Search,
  ShieldCheck,
  SlidersHorizontal,
  Trash2,
  Unlock,
} from 'lucide-react';
import { Client, LocalUser, TeamMember, UserRole } from '../types/apex';
import { isUserLockedByFailedAttempts } from '../utils/authSecurity';
import { SELF_OFFICE_CLIENT_ID } from '../utils/selfOfficeClient';
import {
  resolveUserCompanyBinding,
  ROLE_SELECT_OPTIONS,
  ROLE_SHORT_LABELS,
  summarizeUserAccess,
} from '../utils/teamAccess';

interface UnifiedPermissionsTableProps {
  team: TeamMember[];
  authUsers?: LocalUser[];
  clients: Client[];
  officeName: string;
  canManage: boolean;
  isRealMaster?: boolean;
  onEditUser: (member: TeamMember) => void;
  onToggleUserActive: (member: TeamMember) => void;
  onUnlockUser?: (member: TeamMember) => void;
  onDeleteUser: (member: TeamMember) => void;
}

export const UnifiedPermissionsTable: React.FC<UnifiedPermissionsTableProps> = ({
  team,
  authUsers = [],
  clients,
  officeName,
  canManage,
  isRealMaster = false,
  onEditUser,
  onToggleUserActive,
  onUnlockUser,
  onDeleteUser,
}) => {
  const [search, setSearch] = useState('');
  const [companyFilter, setCompanyFilter] = useState('');
  const [roleFilter, setRoleFilter] = useState<'' | UserRole>('');
  const [statusFilter, setStatusFilter] = useState<'all' | 'active' | 'inactive'>('all');

  const officeClient = useMemo(
    () => clients.find((c) => c.id === SELF_OFFICE_CLIENT_ID || c.isSelfOffice) || null,
    [clients],
  );
  const officeId = officeClient?.id || SELF_OFFICE_CLIENT_ID;
  const resolvedOfficeName = officeClient?.nome || officeName || 'APEX Inteligência Empresarial';

  const enrichedRows = useMemo(
    () =>
      team.map((member) => {
        const binding = resolveUserCompanyBinding(member, clients, resolvedOfficeName);
        const summary = summarizeUserAccess(member);
        return { member, binding, summary };
      }),
    [team, clients, resolvedOfficeName],
  );

  const metrics = useMemo(() => {
    const total = enrichedRows.length;
    const officeCount = enrichedRows.filter((r) => r.binding.isOfficeUser).length;
    const clientBoundCount = total - officeCount;
    const masterCount = enrichedRows.filter(
      (r) => r.member.papel === 'auditor' && r.member.ativo !== false,
    ).length;
    return { total, officeCount, clientBoundCount, masterCount };
  }, [enrichedRows]);

  const companyOptions = useMemo(() => {
    const others = clients
      .filter((c) => c.id !== SELF_OFFICE_CLIENT_ID && !c.isSelfOffice)
      .sort((a, b) => a.nome.localeCompare(b.nome, 'pt-BR'));
    return [
      { id: officeId, label: `${resolvedOfficeName} (Escritório)` },
      ...others.map((c) => ({
        id: c.id,
        label: c.codigo ? `${c.codigo} · ${c.nome}` : c.nome,
      })),
    ];
  }, [clients, officeId, resolvedOfficeName]);

  const filteredRows = useMemo(() => {
    const q = search.trim().toLowerCase();
    return enrichedRows.filter(({ member, binding }) => {
      if (companyFilter && binding.empresaId !== companyFilter) return false;
      if (roleFilter) {
        const normalizedRole = member.papel === 'comum' ? 'basico' : member.papel;
        if (normalizedRole !== roleFilter) return false;
      }
      if (statusFilter === 'active' && member.ativo === false) return false;
      if (statusFilter === 'inactive' && member.ativo !== false) return false;
      if (q) {
        const hay = `${member.codigo || ''} ${member.nome} ${member.user} ${member.documento || ''} ${member.email || ''} ${member.cargo || ''} ${binding.empresaNome}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [enrichedRows, search, companyFilter, roleFilter, statusFilter]);

  const activeMasterCount = metrics.masterCount;

  return (
    <div className="space-y-4">
      {/* Compact hairline KPI strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F1A2E] divide-y lg:divide-y-0 lg:divide-x divide-slate-200 dark:divide-slate-800">
        <div className="px-4 py-3">
          <div className="text-[11px] font-semibold text-slate-500 dark:text-slate-400">
            Usuários cadastrados
          </div>
          <div className="mt-0.5 text-xl font-extrabold font-mono-num tabular-nums text-slate-900 dark:text-white">
            {metrics.total}
          </div>
        </div>
        <div className="px-4 py-3">
          <div className="text-[11px] font-semibold text-slate-500 dark:text-slate-400">
            Equipe do escritório
          </div>
          <div className="mt-0.5 text-xl font-extrabold font-mono-num tabular-nums text-teal-700 dark:text-teal-400">
            {metrics.officeCount}
          </div>
        </div>
        <div className="px-4 py-3">
          <div className="text-[11px] font-semibold text-slate-500 dark:text-slate-400">
            Vinculados a clientes
          </div>
          <div className="mt-0.5 text-xl font-extrabold font-mono-num tabular-nums text-slate-900 dark:text-white">
            {metrics.clientBoundCount}
          </div>
        </div>
        <div className="px-4 py-3">
          <div className="text-[11px] font-semibold text-slate-500 dark:text-slate-400">
            Auditores Master ativos
          </div>
          <div className="mt-0.5 text-xl font-extrabold font-mono-num tabular-nums text-slate-900 dark:text-white">
            {metrics.masterCount}
          </div>
        </div>
      </div>

      {/* Single unified filter bar */}
      <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F1A2E] overflow-hidden">
        <div className="p-3.5 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center gap-2.5">
          <div className="relative flex-1 min-w-[220px]">
            <Search className="h-3.5 w-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              data-testid="users-search-input"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Buscar por nome, código, login, CPF/CNPJ ou empresa..."
              className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50/70 dark:bg-slate-900/70 pl-8 pr-3 py-1.5 text-xs font-medium focus:border-teal-500"
            />
          </div>

          <select
            aria-label="Filtrar por empresa"
            data-testid="users-company-filter"
            value={companyFilter}
            onChange={(e) => setCompanyFilter(e.target.value)}
            className="rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-1.5 text-xs font-semibold max-w-[240px] truncate"
          >
            <option value="">Todas as empresas</option>
            {companyOptions.map((opt) => (
              <option key={opt.id} value={opt.id}>
                {opt.label}
              </option>
            ))}
          </select>

          <select
            aria-label="Filtrar por perfil"
            data-testid="users-role-filter"
            value={roleFilter}
            onChange={(e) => setRoleFilter(e.target.value as '' | UserRole)}
            className="rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-1.5 text-xs font-semibold"
          >
            <option value="">Todos os perfis</option>
            {ROLE_SELECT_OPTIONS.map((opt) => (
              <option key={opt.value} value={opt.value}>
                {opt.label}
              </option>
            ))}
          </select>

          <select
            aria-label="Filtrar por status"
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value as 'all' | 'active' | 'inactive')}
            className="rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-1.5 text-xs font-semibold"
          >
            <option value="all">Todos os status</option>
            <option value="active">Somente ativos</option>
            <option value="inactive">Somente inativos</option>
          </select>
        </div>

        {/* Clean 6-column table */}
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/50 text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                <th className="py-2.5 px-4">Usuário</th>
                <th className="py-2.5 px-3">Empresa vinculada</th>
                <th className="py-2.5 px-3">Perfil</th>
                <th className="py-2.5 px-3">Módulos e permissões</th>
                <th className="py-2.5 px-3">Status</th>
                {canManage && <th className="py-2.5 px-4 text-right">Ações</th>}
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200 dark:divide-slate-800 text-xs">
              {filteredRows.length === 0 ? (
                <tr>
                  <td
                    colSpan={canManage ? 6 : 5}
                    className="py-10 px-4 text-center text-slate-500 dark:text-slate-400"
                  >
                    Nenhum usuário encontrado com os filtros aplicados.
                  </td>
                </tr>
              ) : (
                filteredRows.map(({ member, binding, summary }) => {
                  const isActive = member.ativo !== false;
                  const isMaster = member.papel === 'auditor';
                  const isLastActiveMaster = isMaster && isActive && activeMasterCount <= 1;
                  const linkedAuth = authUsers.find(
                    (u) =>
                      u.id === member.id ||
                      u.user.trim().toLowerCase() === member.user.trim().toLowerCase(),
                  );
                  const isLockedByAttempts = isUserLockedByFailedAttempts(linkedAuth, member);

                  return (
                    <tr
                      key={member.id}
                      data-testid={`user-row-${member.user}`}
                      className={`hover:bg-slate-50/80 dark:hover:bg-slate-800/40 transition ${
                        !isActive ? 'opacity-65' : ''
                      }`}
                    >
                      <td className="py-3 px-4 align-top">
                        <div className="flex items-center gap-2">
                          <span className="font-mono-num text-[11px] font-bold text-slate-400 dark:text-slate-500">
                            {member.codigo || 'USR'}
                          </span>
                          <span className="font-bold text-slate-900 dark:text-white">
                            {member.nome}
                          </span>
                        </div>
                        <div className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400 flex flex-wrap items-center gap-x-2">
                          <span>@{member.user}</span>
                          {member.cargo && <span>· {member.cargo}</span>}
                          {member.crc && (
                            <span className="font-mono-num text-teal-700 dark:text-teal-400 font-semibold">
                              · {member.crc}
                            </span>
                          )}
                        </div>
                      </td>

                      <td className="py-3 px-3 align-top">
                        <div className="flex items-center gap-1.5 font-semibold text-slate-800 dark:text-slate-200">
                          <Building2 className="h-3.5 w-3.5 text-slate-400 shrink-0" />
                          <span className="truncate max-w-[220px]" title={binding.empresaNome}>
                            {binding.empresaNome}
                          </span>
                        </div>
                        <div className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">
                          {binding.isOfficeUser
                            ? 'Equipe interna do escritório'
                            : 'Restrito a esta empresa'}
                        </div>
                      </td>

                      <td className="py-3 px-3 align-top whitespace-nowrap">
                        <div
                          className={`inline-flex items-center gap-1 font-bold ${
                            isMaster
                              ? 'text-teal-700 dark:text-teal-300'
                              : 'text-slate-800 dark:text-slate-200'
                          }`}
                        >
                          {isMaster && <ShieldCheck className="h-3.5 w-3.5 shrink-0" />}
                          <span>{ROLE_SHORT_LABELS[member.papel] || member.papel}</span>
                        </div>
                      </td>

                      <td className="py-3 px-3 align-top">
                        <div className="font-semibold text-slate-800 dark:text-slate-200">
                          {summary.modulesLabel}
                        </div>
                        <div className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">
                          {summary.actionsLabel}
                        </div>
                      </td>

                      <td className="py-3 px-3 align-top whitespace-nowrap">
                        <div className="flex flex-col gap-1">
                          <span className="inline-flex items-center gap-1.5 text-[11px] font-bold">
                            <span
                              className={`h-2 w-2 rounded-full ${
                                isLockedByAttempts
                                  ? 'bg-rose-600'
                                  : isActive
                                    ? 'bg-emerald-500'
                                    : 'bg-slate-400'
                              }`}
                            />
                            <span
                              className={
                                isLockedByAttempts
                                  ? 'text-rose-700 dark:text-rose-400'
                                  : isActive
                                    ? 'text-emerald-700 dark:text-emerald-400'
                                    : 'text-slate-500 dark:text-slate-400'
                              }
                            >
                              {isLockedByAttempts
                                ? 'Bloqueado (5 tentativas)'
                                : isActive
                                  ? 'Ativo'
                                  : 'Inativo'}
                            </span>
                          </span>
                          {member.twoFactorEnabled && (
                            <span className="text-[10px] font-bold text-[#9A6F10] dark:text-[#E5BD59] inline-flex items-center gap-1">
                              <Lock className="h-2.5 w-2.5" />
                              2FA ativo
                            </span>
                          )}
                        </div>
                      </td>

                      {canManage && (
                        <td className="py-3 px-4 align-top text-right whitespace-nowrap">
                          <div className="inline-flex items-center gap-1.5">
                            {isLockedByAttempts && isRealMaster && onUnlockUser && (
                              <button
                                type="button"
                                data-testid={`btn-unlock-user-${member.user}`}
                                onClick={() => onUnlockUser(member)}
                                className="inline-flex items-center gap-1 rounded-lg border border-amber-400/70 bg-amber-50 dark:bg-amber-950/40 px-2.5 py-1 text-[11px] font-bold text-amber-900 dark:text-amber-300 hover:bg-amber-100 dark:hover:bg-amber-900/50 transition cursor-pointer whitespace-nowrap"
                              >
                                <Unlock className="h-3 w-3" />
                                <span>Desbloquear</span>
                              </button>
                            )}
                            <button
                              type="button"
                              data-testid={`user-edit-${member.user}`}
                              onClick={() => onEditUser(member)}
                              className="inline-flex items-center gap-1 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-1 text-[11px] font-bold text-slate-700 dark:text-slate-200 hover:border-teal-500 hover:text-teal-700 dark:hover:text-teal-300 transition cursor-pointer whitespace-nowrap"
                            >
                              <SlidersHorizontal className="h-3 w-3" />
                              <span>Acessos</span>
                            </button>
                            <button
                              type="button"
                              disabled={isLastActiveMaster}
                              onClick={() => onToggleUserActive(member)}
                              title={
                                isLastActiveMaster
                                  ? 'Único Auditor Master ativo não pode ser desativado'
                                  : isActive
                                    ? 'Desativar usuário'
                                    : 'Reativar usuário'
                              }
                              className="p-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-40 disabled:cursor-not-allowed transition cursor-pointer"
                            >
                              <Power className="h-3.5 w-3.5" />
                            </button>
                            <button
                              type="button"
                              disabled={isLastActiveMaster}
                              onClick={() => onDeleteUser(member)}
                              title={
                                isLastActiveMaster
                                  ? 'Único Auditor Master ativo não pode ser excluído'
                                  : 'Excluir usuário'
                              }
                              className="p-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-500/10 disabled:opacity-40 disabled:cursor-not-allowed transition cursor-pointer"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          </div>
                        </td>
                      )}
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};
