import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  Building2,
  CheckCircle2,
  Clock,
  GitBranch,
  History,
  Layers,
  Loader2,
  MessageSquare,
  Pause,
  Play,
  Search,
  Square,
  Tag,
  Users,
  X,
  XCircle,
} from 'lucide-react';
import type {
  CrmDispatchLot,
  CrmDispatchLotRecipientStatus,
  CrmDispatchLotStatus,
} from '../../types/crmApex';
import type { CrmCompanyOption } from '../../utils/crmDispatchLots';

interface CrmDispatchLotsPanelProps {
  lots: CrmDispatchLot[];
  companyOptions: CrmCompanyOption[];
  runningLotId: string | null;
  onPauseLot: (lotId: string) => void;
  onResumeLot: (lotId: string) => Promise<void>;
  onTerminateLot: (lotId: string) => void;
  onOpenFlowBuilder?: (flowId: string) => void;
  onOpenContactChat: (contactId: string) => void;
  onGoToNewDispatch: () => void;
}

function formatDateTimeBr(iso?: string): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleString('pt-BR', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

function getLotStatusMeta(status: CrmDispatchLotStatus): {
  label: string;
  textClass: string;
  barClass: string;
} {
  switch (status) {
    case 'em_execucao':
      return {
        label: 'Em execução',
        textClass: 'text-teal-700 dark:text-teal-300',
        barClass: 'bg-teal-500',
      };
    case 'aguardando':
      return {
        label: 'Aguardando',
        textClass: 'text-sky-700 dark:text-sky-400',
        barClass: 'bg-sky-500',
      };
    case 'pausado':
      return {
        label: 'Pausado',
        textClass: 'text-amber-700 dark:text-amber-400',
        barClass: 'bg-amber-500',
      };
    case 'concluido':
      return {
        label: 'Concluído',
        textClass: 'text-emerald-700 dark:text-emerald-400',
        barClass: 'bg-emerald-500',
      };
    case 'parcial':
      return {
        label: 'Parcial',
        textClass: 'text-amber-700 dark:text-amber-400',
        barClass: 'bg-amber-500',
      };
    case 'falha':
      return {
        label: 'Falha',
        textClass: 'text-rose-700 dark:text-rose-400',
        barClass: 'bg-rose-500',
      };
    case 'encerrado':
      return {
        label: 'Encerrado',
        textClass: 'text-slate-600 dark:text-slate-400',
        barClass: 'bg-slate-400',
      };
  }
}

function getRecipientStatusMeta(status: CrmDispatchLotRecipientStatus): {
  label: string;
  textClass: string;
} {
  switch (status) {
    case 'pendente':
      return { label: 'Pendente', textClass: 'text-sky-700 dark:text-sky-400' };
    case 'enviado':
      return { label: 'Enviada', textClass: 'text-emerald-700 dark:text-emerald-400' };
    case 'respondido':
      return { label: 'Respondida', textClass: 'text-teal-700 dark:text-teal-300' };
    case 'falha':
      return { label: 'Falha', textClass: 'text-rose-700 dark:text-rose-400' };
    case 'cancelado':
      return { label: 'Cancelada', textClass: 'text-slate-500 dark:text-slate-400' };
  }
}

export const CrmDispatchLotsPanel: React.FC<CrmDispatchLotsPanelProps> = ({
  lots,
  companyOptions,
  runningLotId,
  onPauseLot,
  onResumeLot,
  onTerminateLot,
  onOpenFlowBuilder,
  onOpenContactChat,
  onGoToNewDispatch,
}) => {
  const [search, setSearch] = useState('');
  const [companyFilter, setCompanyFilter] = useState<string>('todas');
  const [statusFilter, setStatusFilter] = useState<'todos' | CrmDispatchLotStatus>('todos');
  const [selectedLotId, setSelectedLotId] = useState<string | null>(lots[0]?.id || null);
  const [detailTab, setDetailTab] = useState<'resultados' | 'historico' | 'contexto'>('resultados');

  const totals = useMemo(() => {
    let sent = 0;
    let pending = 0;
    let replied = 0;
    let failed = 0;
    let activeCount = 0;
    for (const lot of lots) {
      sent += lot.sentCount;
      pending += lot.pendingCount;
      replied += lot.repliedCount;
      failed += lot.failedCount;
      if (lot.status === 'em_execucao' || lot.status === 'pausado' || lot.status === 'aguardando') {
        activeCount += 1;
      }
    }
    return { sent, pending, replied, failed, activeCount };
  }, [lots]);

  const filteredLots = useMemo(() => {
    const q = search.trim().toLowerCase();
    return lots.filter((lot) => {
      if (companyFilter !== 'todas' && lot.empresa_id !== companyFilter) return false;
      if (statusFilter !== 'todos' && lot.status !== statusFilter) return false;
      if (q) {
        const hay = [
          lot.codigo,
          lot.campanhaTitulo,
          lot.empresaNome,
          lot.nichoLabel,
          lot.fluxoNome,
          lot.createdBy,
        ]
          .join(' ')
          .toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [lots, companyFilter, statusFilter, search]);

  const selectedLot = useMemo(() => {
    if (filteredLots.length === 0) return null;
    if (selectedLotId) {
      const found = filteredLots.find((l) => l.id === selectedLotId);
      if (found) return found;
    }
    return filteredLots[0];
  }, [filteredLots, selectedLotId]);

  const selectedProgressPct = useMemo(() => {
    if (!selectedLot || selectedLot.totalContacts === 0) return 0;
    const processed = selectedLot.totalContacts - selectedLot.pendingCount;
    return Math.min(100, Math.round((processed / selectedLot.totalContacts) * 100));
  }, [selectedLot]);

  return (
    <div className="space-y-4" data-testid="crm-dispatch-lots-panel">
      {/* Unboxed Tabular KPI Summary Strip */}
      <div className="apex-crm-card rounded-2xl px-5 py-3.5 flex flex-wrap items-center justify-between gap-4">
        <div className="flex flex-wrap items-center gap-x-6 gap-y-2 text-xs">
          <div>
            <div className="text-[11px] font-semibold text-slate-500 dark:text-slate-400">
              Lotes registrados
            </div>
            <div
              className="text-base font-extrabold font-mono-num tabular-nums text-slate-900 dark:text-white"
              data-testid="lots-total-count"
            >
              {lots.length}
            </div>
          </div>
          <div className="h-7 w-px bg-slate-200 dark:bg-slate-800 hidden sm:block" />
          <div>
            <div className="text-[11px] font-semibold text-slate-500 dark:text-slate-400">
              Enviadas
            </div>
            <div className="text-base font-extrabold font-mono-num tabular-nums text-emerald-700 dark:text-emerald-400">
              {totals.sent}
            </div>
          </div>
          <div>
            <div className="text-[11px] font-semibold text-slate-500 dark:text-slate-400">
              Pendentes
            </div>
            <div className="text-base font-extrabold font-mono-num tabular-nums text-sky-700 dark:text-sky-400">
              {totals.pending}
            </div>
          </div>
          <div>
            <div className="text-[11px] font-semibold text-slate-500 dark:text-slate-400">
              Respondidas
            </div>
            <div className="text-base font-extrabold font-mono-num tabular-nums text-teal-700 dark:text-teal-300">
              {totals.replied}
            </div>
          </div>
          <div>
            <div className="text-[11px] font-semibold text-slate-500 dark:text-slate-400">
              Falhas
            </div>
            <div className="text-base font-extrabold font-mono-num tabular-nums text-rose-700 dark:text-rose-400">
              {totals.failed}
            </div>
          </div>
        </div>

        <div className="text-[11px] text-slate-500 dark:text-slate-400">
          Cada disparo gera um lote independente por data/hora, empresa, nicho e fluxo.
        </div>
      </div>

      {/* Main Split-Screen Lot Workspace */}
      <div className="apex-crm-card rounded-2xl overflow-hidden grid grid-cols-1 lg:grid-cols-12 items-stretch">
        {/* Left Column: Filters + Independent Lots List */}
        <section className="lg:col-span-5 lg:border-r border-slate-200/80 dark:border-slate-800 flex flex-col bg-white dark:bg-[#0F172A]">
          <div className="px-4 pt-4 pb-3 border-b border-slate-100 dark:border-slate-800/80 space-y-2.5">
            <div className="relative">
              <Search className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-slate-400" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Buscar lote, empresa, nicho ou fluxo..."
                aria-label="Buscar lote de disparo"
                data-testid="lots-search-input"
                className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50/80 dark:bg-[#0B1120] pl-9 pr-8 py-2 text-xs text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:border-teal-500 focus:outline-none"
              />
              {search && (
                <button
                  type="button"
                  onClick={() => setSearch('')}
                  aria-label="Limpar busca de lotes"
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 cursor-pointer"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              )}
            </div>

            <div className="grid grid-cols-2 gap-2">
              <select
                value={companyFilter}
                onChange={(e) => setCompanyFilter(e.target.value)}
                aria-label="Filtrar lotes por empresa"
                data-testid="lots-company-filter"
                className="rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0B1120] px-2.5 py-1.5 text-xs text-slate-800 dark:text-slate-200 focus:border-teal-500 focus:outline-none"
              >
                <option value="todas">Todas as empresas</option>
                {companyOptions.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>

              <select
                value={statusFilter}
                onChange={(e) => setStatusFilter(e.target.value as 'todos' | CrmDispatchLotStatus)}
                aria-label="Filtrar lotes por status"
                data-testid="lots-status-filter"
                className="rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0B1120] px-2.5 py-1.5 text-xs text-slate-800 dark:text-slate-200 focus:border-teal-500 focus:outline-none"
              >
                <option value="todos">Todos os status</option>
                <option value="em_execucao">Em execução</option>
                <option value="pausado">Pausado</option>
                <option value="concluido">Concluído</option>
                <option value="parcial">Parcial</option>
                <option value="falha">Falha</option>
                <option value="encerrado">Encerrado</option>
              </select>
            </div>
          </div>

          <div
            className="flex-1 min-h-[360px] max-h-[580px] overflow-y-auto divide-y divide-slate-100 dark:divide-slate-800/80"
            data-testid="lots-list"
          >
            {filteredLots.length === 0 ? (
              <div className="px-5 py-12 text-center space-y-3 text-xs text-slate-500 dark:text-slate-400">
                <Layers className="h-7 w-7 mx-auto text-slate-400" />
                <p className="font-semibold text-slate-800 dark:text-slate-200">
                  {lots.length === 0
                    ? 'Nenhum lote de disparo gerado ainda'
                    : 'Nenhum lote encontrado neste filtro'}
                </p>
                <p className="max-w-xs mx-auto">
                  Ao confirmar um disparo imediato ou agendado, um novo lote independente será criado aqui automaticamente.
                </p>
                <button
                  type="button"
                  onClick={onGoToNewDispatch}
                  className="apex-btn-primary inline-flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-bold cursor-pointer"
                >
                  <span>Ir para Novo Disparo</span>
                </button>
              </div>
            ) : (
              filteredLots.map((lot) => {
                const isSelected = selectedLot?.id === lot.id;
                const isLive = runningLotId === lot.id || lot.status === 'em_execucao';
                const statusMeta = getLotStatusMeta(isLive ? 'em_execucao' : lot.status);
                const processed = lot.totalContacts - lot.pendingCount;
                const pct =
                  lot.totalContacts > 0
                    ? Math.min(100, Math.round((processed / lot.totalContacts) * 100))
                    : 0;

                return (
                  <button
                    key={lot.id}
                    type="button"
                    onClick={() => setSelectedLotId(lot.id)}
                    data-testid={`lot-row-${lot.id}`}
                    className={`w-full text-left px-4 py-3.5 transition-colors cursor-pointer space-y-2 ${
                      isSelected
                        ? 'bg-teal-50/60 dark:bg-teal-500/10'
                        : 'hover:bg-slate-50/80 dark:hover:bg-slate-800/35'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2 text-xs">
                      <span className="font-mono-num font-extrabold text-slate-900 dark:text-white truncate">
                        {lot.codigo}
                      </span>
                      <span
                        className={`inline-flex items-center gap-1 font-bold shrink-0 ${statusMeta.textClass}`}
                      >
                        {isLive ? (
                          <Loader2 className="h-3 w-3 animate-spin" />
                        ) : lot.status === 'concluido' ? (
                          <CheckCircle2 className="h-3 w-3" />
                        ) : lot.status === 'pausado' ? (
                          <Pause className="h-3 w-3" />
                        ) : lot.status === 'falha' ? (
                          <XCircle className="h-3 w-3" />
                        ) : lot.status === 'parcial' ? (
                          <AlertTriangle className="h-3 w-3" />
                        ) : (
                          <Clock className="h-3 w-3" />
                        )}
                        <span>{statusMeta.label}</span>
                      </span>
                    </div>

                    <div className="text-xs font-bold text-slate-800 dark:text-slate-100 truncate">
                      {lot.empresaNome}
                      <span className="font-normal text-slate-400 mx-1.5">·</span>
                      <span className="font-semibold text-teal-700 dark:text-teal-300">
                        {lot.nichoLabel}
                      </span>
                    </div>

                    <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                      Fluxo: {lot.fluxoNome} · {formatDateTimeBr(lot.createdAtIso)}
                    </div>

                    <div className="h-1 w-full rounded-full bg-slate-200/80 dark:bg-slate-800 overflow-hidden">
                      <div
                        className={`h-full rounded-full transition-all ${statusMeta.barClass}`}
                        style={{ width: `${pct}%` }}
                      />
                    </div>

                    <div className="flex flex-wrap items-center gap-x-2.5 gap-y-0.5 text-[11px] font-mono-num tabular-nums text-slate-600 dark:text-slate-400">
                      <span>{lot.totalContacts} contatos</span>
                      <span>·</span>
                      <span className="text-emerald-700 dark:text-emerald-400">
                        {lot.sentCount} env
                      </span>
                      <span>·</span>
                      <span className="text-sky-700 dark:text-sky-400">
                        {lot.pendingCount} pend
                      </span>
                      <span>·</span>
                      <span className="text-teal-700 dark:text-teal-300">
                        {lot.repliedCount} resp
                      </span>
                      {lot.failedCount > 0 && (
                        <>
                          <span>·</span>
                          <span className="text-rose-700 dark:text-rose-400">
                            {lot.failedCount} falha(s)
                          </span>
                        </>
                      )}
                    </div>
                  </button>
                );
              })
            )}
          </div>
        </section>

        {/* Right Column: Selected Lot Control & Audit Inspector */}
        <section
          className="lg:col-span-7 flex flex-col bg-slate-50/50 dark:bg-[#0B1120]/50"
          data-testid="lot-detail-pane"
        >
          {!selectedLot ? (
            <div className="flex-1 flex flex-col items-center justify-center p-10 text-center text-xs text-slate-500 dark:text-slate-400">
              Selecione um lote à esquerda para acompanhar progresso, histórico e resultados isolados.
            </div>
          ) : (
            <>
              {/* Header & Execution Controls */}
              <div className="px-5 py-4 border-b border-slate-200/80 dark:border-slate-800 bg-white/80 dark:bg-[#0F172A]/80 space-y-3">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="min-w-0 space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span
                        className="font-mono-num text-sm font-extrabold text-slate-900 dark:text-white"
                        data-testid="lot-detail-code"
                      >
                        {selectedLot.codigo}
                      </span>
                      <span className="text-slate-300 dark:text-slate-700">·</span>
                      <span
                        className={`text-xs font-bold ${getLotStatusMeta(selectedLot.status).textClass}`}
                        data-testid="lot-detail-status"
                      >
                        {getLotStatusMeta(selectedLot.status).label}
                      </span>
                      {selectedLot.isPreviewRun && (
                        <>
                          <span className="text-slate-300 dark:text-slate-700">·</span>
                          <span className="text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                            Modo prévia
                          </span>
                        </>
                      )}
                    </div>

                    <div className="text-xs font-bold text-slate-800 dark:text-slate-200">
                      {selectedLot.campanhaTitulo}
                    </div>

                    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-slate-500 dark:text-slate-400">
                      <span className="inline-flex items-center gap-1">
                        <Building2 className="h-3 w-3 text-slate-400" />
                        <strong className="text-slate-700 dark:text-slate-200">
                          {selectedLot.empresaNome}
                        </strong>
                      </span>
                      <span className="inline-flex items-center gap-1">
                        <Tag className="h-3 w-3 text-slate-400" />
                        {selectedLot.nichoLabel}
                      </span>
                      <span className="inline-flex items-center gap-1">
                        <GitBranch className="h-3 w-3 text-slate-400" />
                        {selectedLot.fluxoNome}
                      </span>
                      <span className="font-mono-num">{formatDateTimeBr(selectedLot.createdAtIso)}</span>
                    </div>
                  </div>

                  {/* Pause / Resume / Terminate Controls */}
                  <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                    {(selectedLot.status === 'em_execucao' ||
                      selectedLot.status === 'aguardando') && (
                      <button
                        type="button"
                        onClick={() => onPauseLot(selectedLot.id)}
                        data-testid="lot-pause-btn"
                        className="inline-flex items-center gap-1.5 rounded-lg border border-amber-300 dark:border-amber-500/40 bg-amber-50 dark:bg-amber-500/15 px-3 py-1.5 text-xs font-bold text-amber-800 dark:text-amber-300 hover:bg-amber-100 dark:hover:bg-amber-500/25 transition cursor-pointer"
                      >
                        <Pause className="h-3.5 w-3.5" />
                        <span>Pausar</span>
                      </button>
                    )}

                    {selectedLot.status === 'pausado' && selectedLot.pendingCount > 0 && (
                      <button
                        type="button"
                        onClick={() => void onResumeLot(selectedLot.id)}
                        data-testid="lot-resume-btn"
                        className="inline-flex items-center gap-1.5 rounded-lg bg-teal-600 text-white dark:bg-teal-500 dark:text-slate-950 px-3 py-1.5 text-xs font-bold hover:opacity-95 transition cursor-pointer"
                      >
                        <Play className="h-3.5 w-3.5" />
                        <span>Retomar ({selectedLot.pendingCount})</span>
                      </button>
                    )}

                    {selectedLot.status !== 'encerrado' && selectedLot.status !== 'concluido' && (
                      <button
                        type="button"
                        onClick={() => onTerminateLot(selectedLot.id)}
                        data-testid="lot-terminate-btn"
                        className="inline-flex items-center gap-1.5 rounded-lg border border-rose-300 dark:border-rose-500/40 bg-rose-50 dark:bg-rose-500/15 px-3 py-1.5 text-xs font-bold text-rose-700 dark:text-rose-300 hover:bg-rose-100 dark:hover:bg-rose-500/25 transition cursor-pointer"
                      >
                        <Square className="h-3 w-3" />
                        <span>Encerrar Lote</span>
                      </button>
                    )}

                    {onOpenFlowBuilder && (
                      <button
                        type="button"
                        onClick={() => onOpenFlowBuilder(selectedLot.fluxo_id)}
                        className="inline-flex items-center gap-1 rounded-lg border border-slate-200 dark:border-slate-700 px-2.5 py-1.5 text-xs font-semibold text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 transition cursor-pointer"
                      >
                        <GitBranch className="h-3.5 w-3.5" />
                        <span>Ver Fluxo</span>
                      </button>
                    )}
                  </div>
                </div>

                {/* Tabular Lot Counters + Progress */}
                <div className="space-y-1.5">
                  <div className="flex flex-wrap items-center justify-between gap-2 text-xs font-mono-num tabular-nums">
                    <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
                      <span>
                        <strong className="text-slate-900 dark:text-white">
                          {selectedLot.totalContacts}
                        </strong>{' '}
                        <span className="font-sans text-slate-500">contatos</span>
                      </span>
                      <span>
                        <strong className="text-emerald-700 dark:text-emerald-400">
                          {selectedLot.sentCount}
                        </strong>{' '}
                        <span className="font-sans text-slate-500">enviadas</span>
                      </span>
                      <span>
                        <strong className="text-sky-700 dark:text-sky-400">
                          {selectedLot.pendingCount}
                        </strong>{' '}
                        <span className="font-sans text-slate-500">pendentes</span>
                      </span>
                      <span>
                        <strong className="text-teal-700 dark:text-teal-300">
                          {selectedLot.repliedCount}
                        </strong>{' '}
                        <span className="font-sans text-slate-500">respondidas</span>
                      </span>
                      <span>
                        <strong className="text-rose-700 dark:text-rose-400">
                          {selectedLot.failedCount}
                        </strong>{' '}
                        <span className="font-sans text-slate-500">falhas</span>
                      </span>
                    </div>
                    <span className="font-bold text-slate-700 dark:text-slate-300">
                      {selectedProgressPct}%
                    </span>
                  </div>
                  <div className="h-1.5 w-full rounded-full bg-slate-200 dark:bg-slate-800 overflow-hidden">
                    <div
                      className={`h-full rounded-full transition-all ${getLotStatusMeta(selectedLot.status).barClass}`}
                      style={{ width: `${selectedProgressPct}%` }}
                    />
                  </div>
                </div>

                {/* Inspector Sub-Tabs */}
                <div className="flex items-center gap-1 pt-1">
                  <button
                    type="button"
                    onClick={() => setDetailTab('resultados')}
                    data-testid="lot-tab-resultados"
                    className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-bold cursor-pointer transition ${
                      detailTab === 'resultados'
                        ? 'bg-[#0B1F40] dark:bg-[#E8C15A] text-white dark:text-[#0B1F40]'
                        : 'text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800'
                    }`}
                  >
                    <Users className="h-3.5 w-3.5" />
                    <span>Resultados ({selectedLot.recipients.length})</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setDetailTab('historico')}
                    data-testid="lot-tab-historico"
                    className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-bold cursor-pointer transition ${
                      detailTab === 'historico'
                        ? 'bg-[#0B1F40] dark:bg-[#E8C15A] text-white dark:text-[#0B1F40]'
                        : 'text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800'
                    }`}
                  >
                    <History className="h-3.5 w-3.5" />
                    <span>Histórico do Lote ({selectedLot.history.length})</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setDetailTab('contexto')}
                    data-testid="lot-tab-contexto"
                    className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-bold cursor-pointer transition ${
                      detailTab === 'contexto'
                        ? 'bg-[#0B1F40] dark:bg-[#E8C15A] text-white dark:text-[#0B1F40]'
                        : 'text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800'
                    }`}
                  >
                    <MessageSquare className="h-3.5 w-3.5" />
                    <span>Mensagem &amp; IDs</span>
                  </button>
                </div>
              </div>

              {/* Inspector Body */}
              <div className="flex-1 p-4 max-h-[460px] overflow-y-auto">
                {detailTab === 'resultados' && (
                  <div className="space-y-2" data-testid="lot-recipients-list">
                    {selectedLot.recipients.map((rec) => {
                      const recMeta = getRecipientStatusMeta(rec.status);
                      return (
                        <div
                          key={`${selectedLot.id}-${rec.contato_id}`}
                          className="rounded-xl border border-slate-200/80 dark:border-slate-800 bg-white dark:bg-[#0F172A] px-3.5 py-2.5 flex items-start justify-between gap-3"
                        >
                          <div className="min-w-0 space-y-1">
                            <div className="flex flex-wrap items-center gap-2 text-xs">
                              <span className="font-bold text-slate-900 dark:text-white">
                                {rec.contactName}
                              </span>
                              <span className="font-mono-num text-[11px] text-slate-500 dark:text-slate-400">
                                {rec.contactPhone}
                              </span>
                              <span className="text-slate-300 dark:text-slate-700">·</span>
                              <span className={`font-bold text-[11px] ${recMeta.textClass}`}>
                                {recMeta.label}
                              </span>
                            </div>

                            {rec.replyExcerpt && (
                              <div className="text-[11px] text-teal-700 dark:text-teal-300">
                                Resposta: &ldquo;{rec.replyExcerpt}&rdquo;
                              </div>
                            )}

                            {rec.errorMessage && (
                              <div className="text-[11px] text-rose-700 dark:text-rose-400">
                                Erro: {rec.errorMessage}
                              </div>
                            )}

                            <div className="text-[11px] text-slate-500 dark:text-slate-400 line-clamp-2">
                              {rec.renderedBody}
                            </div>
                          </div>

                          <div className="shrink-0 flex flex-col items-end gap-1">
                            <span className="text-[10px] font-mono-num text-slate-400">
                              {rec.sentAtIso ? formatDateTimeBr(rec.sentAtIso) : 'Na fila'}
                            </span>
                            {rec.contato_id && !rec.contato_id.startsWith('ct-phone-') && (
                              <button
                                type="button"
                                onClick={() => onOpenContactChat(rec.contato_id)}
                                className="text-[11px] font-semibold text-teal-700 dark:text-teal-300 hover:underline cursor-pointer"
                              >
                                Abrir conversa
                              </button>
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}

                {detailTab === 'historico' && (
                  <div className="space-y-2" data-testid="lot-history-list">
                    {selectedLot.history.map((ev) => (
                      <div
                        key={ev.id}
                        className="rounded-xl border border-slate-200/80 dark:border-slate-800 bg-white dark:bg-[#0F172A] px-3.5 py-2.5 flex items-start justify-between gap-3 text-xs"
                      >
                        <div className="text-slate-800 dark:text-slate-200 leading-relaxed">
                          {ev.detail}
                        </div>
                        <span className="shrink-0 font-mono-num text-[11px] text-slate-400">
                          {formatDateTimeBr(ev.timestampIso)}
                        </span>
                      </div>
                    ))}
                  </div>
                )}

                {detailTab === 'contexto' && (
                  <div className="space-y-3 text-xs">
                    <div className="rounded-xl border border-slate-200/80 dark:border-slate-800 bg-white dark:bg-[#0F172A] p-3.5 space-y-2">
                      <div className="font-bold text-slate-900 dark:text-white">
                        Mensagem configurada neste lote
                      </div>
                      <div className="whitespace-pre-wrap text-slate-700 dark:text-slate-300 leading-relaxed">
                        {selectedLot.messageTemplate}
                      </div>
                    </div>

                    <div className="rounded-xl border border-slate-200/80 dark:border-slate-800 bg-white dark:bg-[#0F172A] p-3.5 space-y-1.5 font-mono-num text-[11px] text-slate-600 dark:text-slate-400">
                      <div className="font-sans font-bold text-xs text-slate-900 dark:text-white mb-2">
                        Vínculos de Isolamento do Lote
                      </div>
                      <div>lote_id: {selectedLot.id}</div>
                      <div>campanha_id: {selectedLot.campanha_id}</div>
                      <div>empresa_id: {selectedLot.empresa_id} ({selectedLot.empresaNome})</div>
                      <div>nicho_id: {selectedLot.nicho_id} ({selectedLot.nichoLabel})</div>
                      <div>fluxo_id: {selectedLot.fluxo_id} ({selectedLot.fluxoNome})</div>
                      <div>intervalo: {selectedLot.intervalSeconds}s · responsável: {selectedLot.createdBy}</div>
                    </div>
                  </div>
                )}
              </div>
            </>
          )}
        </section>
      </div>
    </div>
  );
};
