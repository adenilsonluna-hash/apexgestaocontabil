import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  Building2,
  CheckCircle2,
  CheckSquare,
  Clock,
  Copy,
  ExternalLink,
  FileSearch,
  History,
  KeyRound,
  Link2,
  Mail,
  MessageSquareMore,
  Search,
  Send,
  ShieldAlert,
  ShieldCheck,
  Square,
  UserCheck,
  XCircle,
} from 'lucide-react';
import { Client, LocalUser, PortalRequest, SystemModuleKey, UserRole } from '../types/apex';
import {
  CanonicalPortalRequestStatus,
  EXTERNAL_USER_ALLOWED_ROLES,
  getPortalRequestCategoryLabel,
  isExternalClientCompany,
  normalizePortalRequestStatus,
  PORTAL_REQUEST_STATUS_META,
  resolveTargetCompanyForExternalRequest,
} from '../utils/externalUserOnboarding';
import { formatDate } from '../utils/format';
import {
  DEFAULT_MODULES_BY_ROLE,
  normalizeAllowedModules,
  SYSTEM_MODULES,
} from '../utils/teamAccess';

interface ExternalUserApprovalsPanelProps {
  requests: PortalRequest[];
  clients: Client[];
  authUsers?: LocalUser[];
  isRealMaster: boolean;
  onStartAnalysis: (request: PortalRequest) => void;
  onRequestComplementation: (request: PortalRequest, detalhes: string) => boolean;
  onApproveExternalUser: (opts: {
    request: PortalRequest;
    targetCompanyId: string;
    assignedRole: Exclude<UserRole, 'auditor'>;
    assignedModules: SystemModuleKey[];
    observacaoMaster?: string;
  }) => Promise<boolean> | boolean;
  onRejectExternalUser: (request: PortalRequest, justificativa: string) => boolean;
  onIssueMasterFirstAccessCode?: (
    request: PortalRequest,
  ) => Promise<{ ok: true; code: string; expiresAt: number } | { ok: false; error: string }>;
  onOpenPublicRegistrationLink?: () => void;
  onNotify: (msg: string, isOk?: boolean) => void;
}

const CLIENT_ALLOWED_MODULES = SYSTEM_MODULES.filter((m) => !m.officeOnly);

const STATUS_FILTER_OPTIONS: Array<{
  value: 'todos' | CanonicalPortalRequestStatus;
  label: string;
}> = [
  { value: 'todos', label: 'Todas' },
  { value: 'pendente', label: 'Pendente de análise' },
  { value: 'em_analise', label: 'Em análise' },
  { value: 'aguardando_complementacao', label: 'Aguardando dados complementares' },
  { value: 'aprovado', label: 'Aprovada' },
  { value: 'indeferido', label: 'Indeferida' },
];

export const ExternalUserApprovalsPanel: React.FC<ExternalUserApprovalsPanelProps> = ({
  requests,
  clients,
  authUsers = [],
  isRealMaster,
  onStartAnalysis,
  onRequestComplementation,
  onApproveExternalUser,
  onRejectExternalUser,
  onIssueMasterFirstAccessCode,
  onOpenPublicRegistrationLink,
  onNotify,
}) => {
  const externalCompanies = useMemo(
    () =>
      clients
        .filter((c) => isExternalClientCompany(c) && c.st !== 'inativo')
        .sort((a, b) => a.nome.localeCompare(b.nome, 'pt-BR')),
    [clients],
  );

  const [statusFilter, setStatusFilter] = useState<'todos' | CanonicalPortalRequestStatus>('todos');
  const [searchTerm, setSearchTerm] = useState('');

  // Inline action states
  const [activeAction, setActiveAction] = useState<{
    reqId: string;
    kind: 'approve' | 'complement' | 'reject';
  } | null>(null);
  const [companySearch, setCompanySearch] = useState('');
  const [targetCompanyId, setTargetCompanyId] = useState<string>('');
  const [assignedRole, setAssignedRole] = useState<Exclude<UserRole, 'auditor'>>('basico');
  const [assignedModules, setAssignedModules] = useState<SystemModuleKey[]>(
    normalizeAllowedModules(DEFAULT_MODULES_BY_ROLE.basico, 'basico', true),
  );
  const [masterNote, setMasterNote] = useState('');
  const [complementationText, setComplementationText] = useState('');
  const [rejectReason, setRejectReason] = useState('');
  const [processing, setProcessing] = useState(false);
  const [expandedHistoryId, setExpandedHistoryId] = useState<string | null>(null);
  const [issuedMasterCodes, setIssuedMasterCodes] = useState<
    Record<string, { code: string; expiresAt: number }>
  >({});
  const [issuingMasterCodeId, setIssuingMasterCodeId] = useState<string | null>(null);

  const publicRegUrl = useMemo(() => {
    const base = typeof window !== 'undefined' ? window.location.origin : '';
    return `${base}/?portal=cadastro`;
  }, []);

  const statusCounts = useMemo(() => {
    const counts: Record<'todos' | CanonicalPortalRequestStatus, number> = {
      todos: requests.length,
      pendente: 0,
      em_analise: 0,
      aguardando_complementacao: 0,
      aprovado: 0,
      indeferido: 0,
    };
    for (const r of requests) {
      const norm = normalizePortalRequestStatus(r.status);
      counts[norm] += 1;
    }
    return counts;
  }, [requests]);

  const filteredRequests = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    return [...requests]
      .filter((r) => {
        const norm = normalizePortalRequestStatus(r.status);
        if (statusFilter !== 'todos' && norm !== statusFilter) return false;
        if (!q) return true;
        return [
          r.protocolo,
          r.nome,
          r.doc,
          r.email,
          r.tel,
          r.loginDesejado,
          r.empresa,
          r.empresaInformada,
        ]
          .filter(Boolean)
          .some((val) => String(val).toLowerCase().includes(q));
      })
      .sort((a, b) => {
        // Prioritize open requests first, then newest first
        const order: Record<CanonicalPortalRequestStatus, number> = {
          pendente: 0,
          em_analise: 1,
          aguardando_complementacao: 2,
          aprovado: 3,
          indeferido: 4,
        };
        const sa = order[normalizePortalRequestStatus(a.status)];
        const sb = order[normalizePortalRequestStatus(b.status)];
        if (sa !== sb) return sa - sb;
        return (b.criado || '').localeCompare(a.criado || '');
      });
  }, [requests, statusFilter, searchTerm]);

  const filteredCompaniesForApproval = useMemo(() => {
    const q = companySearch.trim().toLowerCase();
    if (!q) return externalCompanies;
    return externalCompanies.filter(
      (c) =>
        c.nome.toLowerCase().includes(q) ||
        (c.codigo || '').toLowerCase().includes(q) ||
        (c.doc || '').toLowerCase().includes(q),
    );
  }, [externalCompanies, companySearch]);

  const handleCopyPublicLink = async () => {
    try {
      await navigator.clipboard.writeText(publicRegUrl);
      onNotify('Link público de solicitação de acesso ao Portal do Cliente copiado.', true);
    } catch {
      onNotify(`Link pronto: ${publicRegUrl}`, true);
    }
  };

  const openApproveForm = (req: PortalRequest) => {
    setActiveAction({ reqId: req.id, kind: 'approve' });
    setCompanySearch('');
    const matchedCompany = resolveTargetCompanyForExternalRequest(req, clients);
    setTargetCompanyId(matchedCompany?.id || '');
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
      onNotify('Pesquise e selecione a empresa cadastrada no APEX para vincular este usuário.');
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
        setActiveAction(null);
        setMasterNote('');
        setCompanySearch('');
      }
    } finally {
      setProcessing(false);
    }
  };

  const handleConfirmComplementation = (req: PortalRequest) => {
    const ok = onRequestComplementation(req, complementationText);
    if (ok) {
      setActiveAction(null);
      setComplementationText('');
    }
  };

  const handleConfirmReject = (req: PortalRequest) => {
    const ok = onRejectExternalUser(req, rejectReason);
    if (ok) {
      setActiveAction(null);
      setRejectReason('');
    }
  };

  if (!isRealMaster) {
    return (
      <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F1A2E] p-6 text-center space-y-2">
        <ShieldAlert className="h-6 w-6 text-amber-500 mx-auto" />
        <div className="text-sm font-bold text-slate-900 dark:text-white">
          Liberação exclusiva do Auditor Master (sessão real)
        </div>
        <p className="text-xs text-slate-500 dark:text-slate-400 max-w-md mx-auto">
          Somente o Auditor Master autenticado em sessão real pode analisar, solicitar dados
          complementares, aprovar e vincular empresas ou indeferir solicitações de acesso ao Portal
          do Cliente.
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-4" data-testid="external-user-approvals-panel">
      {/* Public Client Portal registration link */}
      <div className="rounded-xl border border-[#D4A437]/40 bg-white dark:bg-[#0F1A2E] p-4 space-y-2.5">
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div>
            <h3 className="text-xs font-extrabold uppercase tracking-wider text-[#0B1F40] dark:text-[#E5BD59] flex items-center gap-1.5">
              <Link2 className="h-3.5 w-3.5 text-[#D4A437]" />
              <span>Link público de solicitação de acesso — Portal do Cliente</span>
            </h3>
            <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
              O formulário público não expõe empresas cadastradas no APEX. O solicitante informa
              livremente o nome da empresa como referência e o pedido chega automaticamente aqui para
              análise e vínculo exclusivo pelo Auditor Master.
            </p>
          </div>
          <div className="inline-flex items-center gap-1.5 text-[11px] font-bold text-teal-700 dark:text-teal-300">
            <ShieldCheck className="h-3.5 w-3.5" />
            <span>Decisão exclusiva: Auditor Master</span>
          </div>
        </div>

        <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2">
          <input
            type="text"
            readOnly
            aria-label="Link público de solicitação de acesso ao Portal do Cliente"
            data-testid="external-public-reg-url"
            value={publicRegUrl}
            onFocus={(e) => e.currentTarget.select()}
            className="flex-1 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 px-3 py-2 text-[11px] font-mono"
          />
          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              data-testid="btn-copy-public-reg-link"
              onClick={() => void handleCopyPublicLink()}
              className="inline-flex items-center justify-center gap-1.5 rounded-lg bg-[#0B1F40] hover:bg-[#132E5B] text-white px-3 py-2 text-xs font-extrabold transition cursor-pointer whitespace-nowrap"
            >
              <Copy className="h-3.5 w-3.5 text-[#D4A437]" />
              <span>Copiar link</span>
            </button>
            {onOpenPublicRegistrationLink && (
              <button
                type="button"
                data-testid="btn-open-public-reg-link"
                onClick={onOpenPublicRegistrationLink}
                className="inline-flex items-center gap-1 rounded-lg border border-slate-200 dark:border-slate-700 px-2.5 py-2 text-xs font-bold hover:bg-slate-50 dark:hover:bg-slate-800 transition cursor-pointer whitespace-nowrap"
              >
                <ExternalLink className="h-3.5 w-3.5" />
                <span>Abrir formulário</span>
              </button>
            )}
          </div>
        </div>
      </div>

      {/* Filter & Search bar across all 5 statuses */}
      <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F1A2E] overflow-hidden">
        <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="text-xs font-extrabold uppercase tracking-wider text-slate-800 dark:text-slate-100">
                Fila de Liberações Externas ({filteredRequests.length})
              </h3>
              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                Solicitações de Cadastro de Usuário – Portal do Cliente com controle completo de
                análise, complementação, aprovação com vínculo empresarial e indeferimento auditado.
              </p>
            </div>
            <div className="relative w-full sm:w-64">
              <Search className="h-3.5 w-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                data-testid="external-requests-search"
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                placeholder="Buscar nome, CPF, protocolo, empresa..."
                className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 pl-8 pr-3 py-1.5 text-xs"
              />
            </div>
          </div>

          {/* 5-status filter tabs */}
          <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="Filtrar por status">
            {STATUS_FILTER_OPTIONS.map((opt) => {
              const active = statusFilter === opt.value;
              const count = statusCounts[opt.value];
              return (
                <button
                  key={opt.value}
                  type="button"
                  data-testid={`external-filter-${opt.value}`}
                  onClick={() => setStatusFilter(opt.value)}
                  className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1 text-[11px] font-bold transition cursor-pointer ${
                    active
                      ? 'border-[#0B1F40] bg-[#0B1F40] text-white dark:border-[#D4A437] dark:bg-[#D4A437] dark:text-[#1A1305]'
                      : 'border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-slate-600 dark:text-slate-300 hover:border-slate-300'
                  }`}
                >
                  <span>{opt.label}</span>
                  <span className="font-mono text-[10px] opacity-80">({count})</span>
                </button>
              );
            })}
          </div>
        </div>

        {filteredRequests.length === 0 ? (
          <div className="p-8 text-center text-xs text-slate-500 dark:text-slate-400">
            Nenhuma solicitação encontrada para os filtros selecionados.
          </div>
        ) : (
          <div className="divide-y divide-slate-200 dark:divide-slate-800">
            {filteredRequests.map((req) => {
              const normStatus = normalizePortalRequestStatus(req.status);
              const meta = PORTAL_REQUEST_STATUS_META[normStatus];
              const categoryLabel = getPortalRequestCategoryLabel(req);
              const linkedCompany = req.cli ? clients.find((c) => c.id === req.cli) : null;
              const isOpen =
                normStatus === 'pendente' ||
                normStatus === 'em_analise' ||
                normStatus === 'aguardando_complementacao';
              const isApproveOpen =
                activeAction?.reqId === req.id && activeAction.kind === 'approve';
              const isComplementOpen =
                activeAction?.reqId === req.id && activeAction.kind === 'complement';
              const isRejectOpen =
                activeAction?.reqId === req.id && activeAction.kind === 'reject';
              const historyItems = req.historicoEventos || [];
              const deliveryItems = req.notificacoesEntrega || [];
              const isHistoryExpanded = expandedHistoryId === req.id;

              const statusBadgeClasses =
                normStatus === 'aprovado'
                  ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-500/20 dark:text-emerald-200'
                  : normStatus === 'indeferido'
                    ? 'bg-rose-100 text-rose-800 dark:bg-rose-500/20 dark:text-rose-200'
                    : normStatus === 'em_analise'
                      ? 'bg-sky-100 text-sky-800 dark:bg-sky-500/20 dark:text-sky-200'
                      : 'bg-amber-100 text-amber-900 dark:bg-amber-500/20 dark:text-amber-200';

              return (
                <div
                  key={req.id}
                  data-testid={`external-user-request-row-${req.id}`}
                  className="p-4 space-y-3"
                >
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="space-y-1.5 min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2 text-xs">
                        <span
                          data-testid={`external-req-category-${req.id}`}
                          className="rounded-md bg-[#0B1F40]/10 dark:bg-[#D4A437]/20 text-[#0B1F40] dark:text-[#E5BD59] px-2 py-0.5 text-[10.5px] font-extrabold"
                        >
                          {categoryLabel}
                        </span>
                        <span
                          data-testid={`external-req-status-${req.id}`}
                          className={`rounded-md px-2 py-0.5 text-[10.5px] font-extrabold ${statusBadgeClasses}`}
                        >
                          {meta.label}
                        </span>
                        {req.protocolo && (
                          <span className="font-mono font-extrabold text-slate-700 dark:text-slate-200">
                            {req.protocolo}
                          </span>
                        )}
                      </div>

                      <div className="flex flex-wrap items-center gap-x-2.5 gap-y-0.5 text-xs">
                        <span className="font-extrabold text-slate-900 dark:text-white text-sm">
                          {req.nome}
                        </span>
                        {req.loginDesejado && (
                          <span className="font-mono text-[11px] text-teal-700 dark:text-teal-300">
                            usuário: {req.loginDesejado}
                          </span>
                        )}
                        {req.approvedUserCode && (
                          <span className="font-mono text-[11px] text-slate-500">
                            · {req.approvedUserCode}
                          </span>
                        )}
                        {req.cargo && (
                          <span className="text-[11px] text-slate-500 dark:text-slate-400">
                            · {req.cargo}
                          </span>
                        )}
                      </div>

                      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px] text-slate-600 dark:text-slate-300">
                        <span className="inline-flex items-center gap-1 font-bold text-slate-800 dark:text-slate-100">
                          <Building2 className="h-3.5 w-3.5 text-[#D4A437]" />
                          Empresa informada (referência):{' '}
                          <span className="underline decoration-dotted">
                            {req.empresaInformada || req.empresa}
                          </span>
                        </span>
                        {linkedCompany && (
                          <span className="inline-flex items-center gap-1 font-bold text-emerald-700 dark:text-emerald-300">
                            <CheckCircle2 className="h-3.5 w-3.5" />
                            Vínculo oficial APEX: {linkedCompany.nome}
                          </span>
                        )}
                      </div>

                      <div className="flex flex-wrap gap-x-4 gap-y-0.5 text-[11px] text-slate-500 dark:text-slate-400">
                        {req.doc && <span>CPF: <strong className="font-mono">{req.doc}</strong></span>}
                        {req.tel && <span>Celular: <strong className="font-mono">{req.tel}</strong></span>}
                        {req.email && <span>E-mail: <strong>{req.email}</strong></span>}
                        <span>Solicitado em {formatDate(req.criado)}</span>
                        {req.por && (
                          <span>
                            Última ação: <strong>{req.por}</strong> ({formatDate(req.em || req.criado)})
                          </span>
                        )}
                      </div>

                      {/* Complementation note or Rejection justification */}
                      {normStatus === 'aguardando_complementacao' && req.solicitacaoComplementacao && (
                        <div className="rounded-lg border border-amber-200 dark:border-amber-500/30 bg-amber-50/70 dark:bg-amber-500/10 px-3 py-2 text-[11px] text-amber-950 dark:text-amber-100">
                          <strong>Dados complementares solicitados:</strong> {req.solicitacaoComplementacao}
                        </div>
                      )}
                      {normStatus === 'indeferido' && (req.motivoIndeferimento || req.observacaoMaster) && (
                        <div className="rounded-lg border border-rose-200 dark:border-rose-500/30 bg-rose-50/70 dark:bg-rose-500/10 px-3 py-2 text-[11px] text-rose-900 dark:text-rose-200">
                          <strong>Justificativa do indeferimento:</strong>{' '}
                          {req.motivoIndeferimento || req.observacaoMaster}
                        </div>
                      )}

                      {/* Honest delivery logs */}
                      {deliveryItems.length > 0 && (
                        <div className="rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50/70 dark:bg-slate-900/40 px-3 py-2 text-[11px] space-y-1">
                          <div className="font-bold text-slate-700 dark:text-slate-200 flex items-center gap-1.5">
                            <Mail className="h-3 w-3 text-[#D4A437]" />
                            <span>Registro de notificações de aprovação</span>
                          </div>
                          {deliveryItems.map((d) => (
                            <div
                              key={d.id}
                              data-testid={`delivery-log-${d.canal}-${req.id}`}
                              className="flex flex-wrap items-center gap-2 text-slate-600 dark:text-slate-300"
                            >
                              <span className="font-mono uppercase font-bold">{d.canal}</span>
                              <span className="font-mono">{d.destinoMascarado}</span>
                              <span
                                className={`font-bold ${
                                  d.status === 'sent'
                                    ? 'text-emerald-700 dark:text-emerald-300'
                                    : d.status === 'provider_unconfigured'
                                      ? 'text-amber-700 dark:text-amber-300'
                                      : 'text-rose-700 dark:text-rose-300'
                                }`}
                              >
                                {d.status === 'sent'
                                  ? 'Enviado'
                                  : d.status === 'provider_unconfigured'
                                    ? 'Provedor não configurado'
                                    : 'Falha no envio'}
                              </span>
                              {d.detalhe && <span className="opacity-80">— {d.detalhe}</span>}
                            </div>
                          ))}
                        </div>
                      )}
                    </div>

                    {/* Master action buttons */}
                    <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                      {isOpen && normStatus !== 'em_analise' && (
                        <button
                          type="button"
                          data-testid={`btn-start-analysis-${req.id}`}
                          onClick={() => onStartAnalysis(req)}
                          className="inline-flex items-center gap-1.5 rounded-lg border border-sky-300 dark:border-sky-500/40 bg-sky-50 dark:bg-sky-500/10 text-sky-800 dark:text-sky-200 hover:bg-sky-100 px-2.5 py-1.5 text-xs font-bold transition cursor-pointer"
                        >
                          <FileSearch className="h-3.5 w-3.5" />
                          <span>Em análise</span>
                        </button>
                      )}
                      {isOpen && (
                        <button
                          type="button"
                          data-testid={`btn-request-complement-${req.id}`}
                          onClick={() => {
                            setActiveAction({ reqId: req.id, kind: 'complement' });
                            setComplementationText(req.solicitacaoComplementacao || '');
                          }}
                          className="inline-flex items-center gap-1.5 rounded-lg border border-amber-300 dark:border-amber-500/40 bg-amber-50 dark:bg-amber-500/10 text-amber-900 dark:text-amber-200 hover:bg-amber-100 px-2.5 py-1.5 text-xs font-bold transition cursor-pointer"
                        >
                          <MessageSquareMore className="h-3.5 w-3.5" />
                          <span>Solicitar dados</span>
                        </button>
                      )}
                      {isOpen && (
                        <button
                          type="button"
                          data-testid={`btn-review-external-user-${req.id}`}
                          onClick={() => openApproveForm(req)}
                          className="inline-flex items-center gap-1.5 rounded-lg bg-teal-600 hover:bg-teal-700 text-white px-3 py-1.5 text-xs font-extrabold transition cursor-pointer"
                        >
                          <UserCheck className="h-3.5 w-3.5" />
                          <span>Aprovar e vincular</span>
                        </button>
                      )}
                      {isOpen && (
                        <button
                          type="button"
                          data-testid={`btn-block-external-user-${req.id}`}
                          onClick={() => {
                            setActiveAction({ reqId: req.id, kind: 'reject' });
                            setRejectReason('');
                          }}
                          className="inline-flex items-center gap-1.5 rounded-lg border border-rose-300 dark:border-rose-500/40 bg-rose-50 dark:bg-rose-500/10 text-rose-700 dark:text-rose-200 hover:bg-rose-100 px-2.5 py-1.5 text-xs font-bold transition cursor-pointer"
                        >
                          <XCircle className="h-3.5 w-3.5" />
                          <span>Indeferir</span>
                        </button>
                      )}
                      {normStatus === 'aprovado' &&
                        isRealMaster &&
                        onIssueMasterFirstAccessCode && (() => {
                          const linkedAuth = authUsers.find(
                            (u) =>
                              (req.approvedUserId && u.id === req.approvedUserId) ||
                              (req.loginDesejado &&
                                u.user.trim().toLowerCase() ===
                                  req.loginDesejado.trim().toLowerCase()),
                          );
                          const needsFirstAccess = Boolean(
                            linkedAuth?.firstAccessPending || linkedAuth?.mustChangePassword,
                          );
                          if (!needsFirstAccess) return null;
                          return (
                            <button
                              type="button"
                              disabled={issuingMasterCodeId === req.id}
                              data-testid={`btn-issue-master-first-access-${req.id}`}
                              onClick={async () => {
                                setIssuingMasterCodeId(req.id);
                                try {
                                  const res = await onIssueMasterFirstAccessCode(req);
                                  if (res.ok) {
                                    setIssuedMasterCodes((prev) => ({
                                      ...prev,
                                      [req.id]: { code: res.code, expiresAt: res.expiresAt },
                                    }));
                                  }
                                } finally {
                                  setIssuingMasterCodeId(null);
                                }
                              }}
                              className="inline-flex items-center gap-1.5 rounded-lg border border-[#D4A437]/60 bg-[#FFF9EB] dark:bg-[#C89B3C]/15 text-[#7A560B] dark:text-[#F1CF7A] hover:bg-[#FEF1D0] px-2.5 py-1.5 text-xs font-extrabold transition cursor-pointer disabled:opacity-60"
                            >
                              <KeyRound className="h-3.5 w-3.5" />
                              <span>
                                {issuingMasterCodeId === req.id
                                  ? 'Gerando...'
                                  : 'Gerar código de 1º acesso'}
                              </span>
                            </button>
                          );
                        })()}
                      {historyItems.length > 0 && (
                        <button
                          type="button"
                          data-testid={`btn-history-external-user-${req.id}`}
                          onClick={() =>
                            setExpandedHistoryId(isHistoryExpanded ? null : req.id)
                          }
                          className="inline-flex items-center gap-1 rounded-lg border border-slate-200 dark:border-slate-700 px-2.5 py-1.5 text-xs font-bold text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
                        >
                          <History className="h-3.5 w-3.5" />
                          <span>Histórico ({historyItems.length})</span>
                        </button>
                      )}
                    </div>
                  </div>

                  {/* Temporary Auditor Master single-use 1st-access verification code card (in-memory only, never persisted) */}
                  {issuedMasterCodes[req.id] && (
                    <div
                      data-testid={`master-issued-code-card-${req.id}`}
                      className="rounded-xl border border-emerald-300 dark:border-emerald-600/50 bg-emerald-50/80 dark:bg-emerald-950/30 p-3.5 space-y-2 text-xs"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="font-extrabold text-emerald-950 dark:text-emerald-200 flex items-center gap-1.5">
                          <KeyRound className="h-4 w-4 text-emerald-700 dark:text-emerald-300" />
                          <span>Código de confirmação de 1º acesso (uso único · válido por 10 min)</span>
                        </div>
                        <span
                          data-testid={`master-issued-code-value-${req.id}`}
                          className="font-mono text-lg font-black tracking-[0.3em] text-[#0B1F3A] dark:text-white bg-white dark:bg-[#0D1A2E] border border-emerald-300 dark:border-emerald-700 rounded-lg px-3 py-1"
                        >
                          {issuedMasterCodes[req.id].code}
                        </span>
                      </div>
                      <p className="text-[11px] text-emerald-900 dark:text-emerald-200/90">
                        Envie este código diretamente ao usuário <strong>{req.nome}</strong> para que ele
                        confirme a identidade na tela de primeiro acesso e crie sua nova senha pessoal.
                      </p>
                      <div className="flex flex-wrap items-center gap-2">
                        <button
                          type="button"
                          onClick={async () => {
                            try {
                              await navigator.clipboard.writeText(issuedMasterCodes[req.id].code);
                              onNotify('Código copiado para a área de transferência.', true);
                            } catch {
                              onNotify('Copie o código exibido acima manualmente.');
                            }
                          }}
                          className="inline-flex items-center gap-1.5 rounded-lg bg-[#0B1F3A] text-white px-2.5 py-1.5 text-[11px] font-bold hover:bg-[#132E54] cursor-pointer"
                        >
                          <Copy className="h-3.5 w-3.5" />
                          <span>Copiar código</span>
                        </button>
                        {req.tel && req.tel.replace(/\D/g, '').length >= 10 && (
                          <a
                            href={`https://wa.me/55${req.tel.replace(/\D/g, '').replace(/^55/, '')}?text=${encodeURIComponent(
                              `Olá ${req.nome}, seu acesso ao Portal do Cliente APEX (${req.empresa}) foi aprovado! Seu código de confirmação de 1º acesso (uso único, válido por 10 min) é: ${issuedMasterCodes[req.id].code}`,
                            )}`}
                            target="_blank"
                            rel="noreferrer"
                            className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 text-white px-2.5 py-1.5 text-[11px] font-bold hover:bg-emerald-700"
                          >
                            <Send className="h-3.5 w-3.5" />
                            <span>Enviar via WhatsApp</span>
                          </a>
                        )}
                        {req.email && (
                          <a
                            href={`mailto:${encodeURIComponent(req.email)}?subject=${encodeURIComponent(
                              'APEX Portal do Cliente — Código de confirmação de 1º acesso',
                            )}&body=${encodeURIComponent(
                              `Olá ${req.nome},\n\nSeu cadastro no Portal do Cliente APEX (${req.empresa}) foi aprovado.\nSeu código de confirmação de 1º acesso (uso único, válido por 10 minutos) é: ${issuedMasterCodes[req.id].code}\n\nNa tela de primeiro acesso, selecione "Já recebi o código do Auditor Master", informe este código e crie sua nova senha pessoal.`,
                            )}`}
                            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 dark:border-slate-600 bg-white dark:bg-[#0D1A2E] text-slate-800 dark:text-slate-200 px-2.5 py-1.5 text-[11px] font-bold hover:bg-slate-50"
                          >
                            <Mail className="h-3.5 w-3.5" />
                            <span>Abrir e-mail</span>
                          </a>
                        )}
                      </div>
                    </div>
                  )}

                  {/* Audit history timeline */}
                  {isHistoryExpanded && historyItems.length > 0 && (
                    <div
                      data-testid={`external-req-history-${req.id}`}
                      className="rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50/70 dark:bg-slate-900/50 p-3 space-y-2"
                    >
                      <div className="text-[11px] font-extrabold uppercase tracking-wider text-slate-600 dark:text-slate-300 flex items-center gap-1.5">
                        <Clock className="h-3.5 w-3.5" />
                        <span>Histórico completo da solicitação</span>
                      </div>
                      <ul className="space-y-1.5 text-[11px]">
                        {historyItems.map((ev) => (
                          <li
                            key={ev.id}
                            className="flex flex-wrap items-baseline justify-between gap-2 border-l-2 border-[#D4A437] pl-2.5 py-0.5"
                          >
                            <span className="text-slate-700 dark:text-slate-200">
                              <strong>{ev.ator}:</strong> {ev.descricao}
                            </span>
                            <span className="font-mono text-[10px] text-slate-500">
                              {new Date(ev.emIso).toLocaleString('pt-BR')}
                            </span>
                          </li>
                        ))}
                      </ul>
                    </div>
                  )}

                  {/* Inline panel: Request complementary data */}
                  {isComplementOpen && (
                    <div
                      data-testid={`complement-panel-${req.id}`}
                      className="rounded-xl border border-amber-300 dark:border-amber-500/40 bg-amber-50/60 dark:bg-amber-500/5 p-4 space-y-3"
                    >
                      <div className="flex items-center gap-1.5 text-xs font-extrabold text-amber-950 dark:text-amber-100">
                        <AlertTriangle className="h-4 w-4 text-amber-600" />
                        <span>Solicitar dados complementares ao requerente</span>
                      </div>
                      <label className="block text-xs font-bold text-slate-700 dark:text-slate-200">
                        Descreva exatamente quais dados precisam ser corrigidos ou complementados *
                        <textarea
                          rows={3}
                          data-testid="complement-request-textarea"
                          value={complementationText}
                          onChange={(e) => setComplementationText(e.target.value)}
                          placeholder="Ex.: Informe a razão social completa da empresa e confirme seu e-mail corporativo."
                          className="mt-1 w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-xs font-normal"
                        />
                      </label>
                      <p className="text-[11px] text-slate-600 dark:text-slate-300">
                        O solicitante poderá atualizar a mesma solicitação usando o protocolo{' '}
                        <strong className="font-mono">{req.protocolo}</strong> e o CPF, sem gerar
                        duplicidade.
                      </p>
                      <div className="flex justify-end gap-2">
                        <button
                          type="button"
                          onClick={() => setActiveAction(null)}
                          className="rounded-lg border border-slate-200 dark:border-slate-700 px-3 py-1.5 text-xs font-bold text-slate-600 dark:text-slate-300 cursor-pointer"
                        >
                          Cancelar
                        </button>
                        <button
                          type="button"
                          data-testid="btn-confirm-request-complement"
                          onClick={() => handleConfirmComplementation(req)}
                          className="rounded-lg bg-amber-600 hover:bg-amber-700 text-white px-4 py-1.5 text-xs font-extrabold cursor-pointer"
                        >
                          Enviar para complementação
                        </button>
                      </div>
                    </div>
                  )}

                  {/* Inline panel: Approve & bind to registered APEX company */}
                  {isApproveOpen && (
                    <div
                      data-testid={`approve-panel-${req.id}`}
                      className="rounded-xl border border-teal-200 dark:border-teal-500/30 bg-teal-50/50 dark:bg-teal-500/5 p-4 space-y-3"
                    >
                      <div className="text-xs font-extrabold text-slate-900 dark:text-white">
                        Aprovar solicitação, vincular à empresa cadastrada no APEX e liberar acesso
                      </div>

                      <div className="rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900/70 p-3 space-y-2">
                        <div className="text-[11px] font-bold text-slate-600 dark:text-slate-300">
                          Empresa informada pelo solicitante (referência):{' '}
                          <strong className="text-slate-900 dark:text-white">
                            {req.empresaInformada || req.empresa}
                          </strong>
                        </div>
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                          <label className="block text-[11px] font-bold text-slate-700 dark:text-slate-200">
                            Pesquisar empresa cadastrada no APEX
                            <input
                              type="text"
                              data-testid="approve-external-company-search"
                              value={companySearch}
                              onChange={(e) => setCompanySearch(e.target.value)}
                              placeholder="Filtrar por razão social, código ou CNPJ..."
                              className="mt-1 w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3 py-1.5 text-xs font-normal"
                            />
                          </label>
                          <label className="block text-[11px] font-bold text-slate-700 dark:text-slate-200">
                            Empresa cliente vinculada (obrigatório) *
                            <select
                              data-testid="approve-external-company-select"
                              value={targetCompanyId}
                              onChange={(e) => setTargetCompanyId(e.target.value)}
                              className="mt-1 w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-1.5 text-xs font-bold"
                            >
                              <option value="">Selecione a empresa cadastrada no APEX...</option>
                              {filteredCompaniesForApproval.map((c) => (
                                <option key={c.id} value={c.id}>
                                  {c.codigo ? `${c.codigo} · ` : ''}
                                  {c.nome}
                                  {c.doc ? ` (${c.doc})` : ''}
                                </option>
                              ))}
                            </select>
                          </label>
                        </div>
                      </div>

                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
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

                        <label className="block text-[11px] font-bold text-slate-600 dark:text-slate-300">
                          Observação de auditoria (opcional)
                          <input
                            type="text"
                            value={masterNote}
                            onChange={(e) => setMasterNote(e.target.value)}
                            placeholder="Ex.: Vínculo validado com o representante legal"
                            className="mt-1 w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-xs font-normal"
                          />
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

                      <div className="rounded-lg border border-teal-200 dark:border-teal-500/30 bg-white/80 dark:bg-slate-900/60 px-3 py-2 text-[11px] text-slate-700 dark:text-slate-300">
                        <strong>Segurança automática de primeiro acesso:</strong> ao aprovar, o
                        sistema criará o acesso vinculado exclusivamente à empresa escolhida,
                        provisionará a senha inicial padrão (<span className="font-mono font-bold">123456</span>)
                        armazenada com hash criptográfico e exigirá confirmação de identidade (SMS ou
                        e-mail) e criação obrigatória de nova senha pessoal no primeiro login.
                      </div>

                      <div className="flex flex-wrap items-center justify-end gap-2">
                        <button
                          type="button"
                          onClick={() => setActiveAction(null)}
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
                            {processing ? 'Aprovando e vinculando...' : 'Aprovar e vincular empresa'}
                          </span>
                        </button>
                      </div>
                    </div>
                  )}

                  {/* Inline panel: Reject with mandatory justification */}
                  {isRejectOpen && (
                    <div
                      data-testid={`reject-panel-${req.id}`}
                      className="rounded-xl border border-rose-200 dark:border-rose-500/30 bg-rose-50/50 dark:bg-rose-500/5 p-4 space-y-3"
                    >
                      <label className="block text-xs font-bold text-slate-800 dark:text-slate-200">
                        Justificativa obrigatória do indeferimento *
                        <textarea
                          rows={2}
                          data-testid="reject-external-reason-textarea"
                          value={rejectReason}
                          onChange={(e) => setRejectReason(e.target.value)}
                          placeholder="Informe o motivo do indeferimento (mínimo 5 caracteres)..."
                          className="mt-1 w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-xs font-normal"
                        />
                      </label>
                      <div className="flex items-center justify-end gap-2">
                        <button
                          type="button"
                          onClick={() => setActiveAction(null)}
                          className="rounded-lg border border-slate-200 dark:border-slate-700 px-3 py-1.5 text-xs font-bold text-slate-600 dark:text-slate-300 cursor-pointer"
                        >
                          Cancelar
                        </button>
                        <button
                          type="button"
                          data-testid="btn-confirm-reject-external-user"
                          onClick={() => handleConfirmReject(req)}
                          className="rounded-lg bg-rose-600 hover:bg-rose-700 text-white px-4 py-1.5 text-xs font-extrabold transition cursor-pointer"
                        >
                          Confirmar indeferimento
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
    </div>
  );
};
