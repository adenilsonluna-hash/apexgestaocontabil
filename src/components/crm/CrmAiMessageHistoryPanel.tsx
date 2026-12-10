import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  Bot,
  Check,
  CheckCircle2,
  Code2,
  Copy,
  Download,
  FileText,
  MessageSquare,
  RotateCcw,
  ScrollText,
  Search,
  Users,
  WifiOff,
  XCircle,
  Zap,
} from 'lucide-react';
import type { CrmApexState, CrmApexSubView } from '../../types/crmApex';
import {
  buildAiInteractionLogs,
  computeAiHistorySummary,
  exportAiHistoryToCsv,
  filterAiInteractionLogs,
  getContactFilterKey,
  type AiHistoryDeliveryStatus,
  type AiHistoryOrigin,
  type AiInteractionLogEntry,
} from '../../utils/crmAiHistory';

interface CrmAiMessageHistoryPanelProps {
  crmState: CrmApexState;
  onOpenContactChat: (contactId: string) => void;
  onNavigateSubView: (sub: CrmApexSubView) => void;
  onNotify: (msg: string, isOk?: boolean) => void;
}

function formatDateTimePtBr(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return date.toLocaleString('pt-BR', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  });
}

function formatShortTimePtBr(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return date.toLocaleString('pt-BR', {
    day: '2-digit',
    month: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  });
}

function buildJsonPayload(entry: AiInteractionLogEntry): string {
  return JSON.stringify(
    {
      id: entry.id,
      createdAtIso: entry.createdAtIso,
      deliveryStatus: entry.deliveryStatus,
      origin: entry.origin,
      contact: {
        id: entry.contactId || null,
        name: entry.contactName,
        company: entry.contactCompany || null,
        phone: entry.contactPhone || null,
      },
      agentName: entry.agentName,
      ruleId: entry.ruleId || null,
      ruleName: entry.ruleName || null,
      matchedKeywords: entry.matchedKeywords,
      incomingMessage: entry.incomingMessage || null,
      rawReplyBody: entry.rawReplyBody,
      errorMessage: entry.errorMessage || null,
      metrics: {
        charCount: entry.charCount,
        wordCount: entry.wordCount,
        lineCount: entry.lineCount,
        estimatedTokens: entry.estimatedTokens,
      },
    },
    null,
    2,
  );
}

export const CrmAiMessageHistoryPanel: React.FC<CrmAiMessageHistoryPanelProps> = ({
  crmState,
  onOpenContactChat,
  onNavigateSubView,
  onNotify,
}) => {
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<'todos' | AiHistoryDeliveryStatus>('todos');
  const [originFilter, setOriginFilter] = useState<'todos' | AiHistoryOrigin>('todos');
  const [contactFilter, setContactFilter] = useState<string>('todos');
  const [selectedLogId, setSelectedLogId] = useState<string | null>(null);
  const [rawViewMode, setRawViewMode] = useState<'text' | 'json'>('text');
  const [copiedId, setCopiedId] = useState<string | null>(null);

  const allLogs = useMemo(() => buildAiInteractionLogs(crmState), [crmState]);

  const contactOptions = useMemo(() => {
    const map = new Map<string, { key: string; label: string; count: number }>();
    for (const log of allLogs) {
      const key = getContactFilterKey(log);
      const existing = map.get(key);
      if (existing) {
        existing.count += 1;
      } else {
        const suffix = log.contactPhone ? ` · ${log.contactPhone}` : '';
        map.set(key, {
          key,
          label: `${log.contactName}${suffix}`,
          count: 1,
        });
      }
    }
    return Array.from(map.values()).sort((a, b) => a.label.localeCompare(b.label, 'pt-BR'));
  }, [allLogs]);

  const filteredLogs = useMemo(
    () =>
      filterAiInteractionLogs(allLogs, {
        search,
        status: statusFilter,
        origin: originFilter,
        contactKey: contactFilter,
      }),
    [allLogs, search, statusFilter, originFilter, contactFilter],
  );

  const summary = useMemo(() => computeAiHistorySummary(filteredLogs), [filteredLogs]);

  const selectedEntry = useMemo(() => {
    if (filteredLogs.length === 0) return null;
    if (selectedLogId) {
      const found = filteredLogs.find((item) => item.id === selectedLogId);
      if (found) return found;
    }
    return filteredLogs[0];
  }, [filteredLogs, selectedLogId]);

  const hasActiveFilters =
    search.trim().length > 0 ||
    statusFilter !== 'todos' ||
    originFilter !== 'todos' ||
    contactFilter !== 'todos';

  const handleResetFilters = () => {
    setSearch('');
    setStatusFilter('todos');
    setOriginFilter('todos');
    setContactFilter('todos');
  };

  const handleCopyRaw = async () => {
    if (!selectedEntry) return;
    const content =
      rawViewMode === 'json' ? buildJsonPayload(selectedEntry) : selectedEntry.rawReplyBody;
    try {
      await navigator.clipboard.writeText(content);
      setCopiedId(`${selectedEntry.id}:${rawViewMode}`);
      onNotify(
        rawViewMode === 'json'
          ? 'Payload JSON da interação copiado para a área de transferência.'
          : 'Mensagem bruta copiada para a área de transferência.',
      );
      window.setTimeout(() => {
        setCopiedId((prev) => (prev === `${selectedEntry.id}:${rawViewMode}` ? null : prev));
      }, 2200);
    } catch {
      onNotify('Não foi possível copiar automaticamente. Selecione o texto no quadro.', false);
    }
  };

  const handleExportCsv = () => {
    if (filteredLogs.length === 0) {
      onNotify('Não há registros filtrados para exportar.', false);
      return;
    }
    const csvContent = exportAiHistoryToCsv(filteredLogs);
    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    const dateStamp = new Date().toISOString().slice(0, 10);
    link.href = url;
    link.download = `crm-apex-historico-ia-${dateStamp}.csv`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
    onNotify(`Histórico exportado com ${filteredLogs.length} registro(s) em CSV.`);
  };

  const failureRatePct =
    summary.totalInteractions > 0
      ? Math.round((summary.failureCount / summary.totalInteractions) * 1000) / 10
      : 0;

  return (
    <div className="space-y-4" data-testid="crm-ai-history-panel">
      {/* KPI Summary Strip */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-3.5">
        <div
          className="apex-crm-card rounded-xl p-4"
          data-testid="hist-kpi-total"
        >
          <div className="flex items-center justify-between gap-2">
            <span className="text-[11px] font-bold uppercase tracking-wider text-slate-600 dark:text-slate-300">
              Total de Interações IA
            </span>
            <ScrollText className="h-4 w-4 text-sky-600 dark:text-sky-400" />
          </div>
          <div className="mt-2 text-2xl font-extrabold text-slate-900 dark:text-slate-100 font-mono-num tabular-nums">
            {summary.totalInteractions}
          </div>
          <p className="mt-1 text-xs text-sky-700 dark:text-sky-300 truncate">
            {summary.autoResponderCount} Auto-Responder · {summary.directChatCount} Chat IA
          </p>
        </div>

        <div
          className="apex-crm-card rounded-xl p-4"
          data-testid="hist-kpi-success"
        >
          <div className="flex items-center justify-between gap-2">
            <span className="text-[11px] font-bold uppercase tracking-wider text-slate-600 dark:text-slate-300">
              Envios com Sucesso
            </span>
            <CheckCircle2 className="h-4 w-4 text-teal-600 dark:text-teal-400" />
          </div>
          <div className="mt-2 flex items-baseline gap-2">
            <span className="text-2xl font-extrabold text-teal-700 dark:text-teal-300 font-mono-num tabular-nums">
              {summary.successCount}
            </span>
            <span className="text-xs font-bold text-teal-600 dark:text-teal-400 font-mono-num tabular-nums">
              {summary.successRatePct.toFixed(1)}%
            </span>
          </div>
          <p className="mt-1 text-xs text-slate-600 dark:text-slate-300 truncate">
            Entregues via ponte WhatsApp
          </p>
        </div>

        <div
          className="apex-crm-card rounded-xl p-4"
          data-testid="hist-kpi-failure"
        >
          <div className="flex items-center justify-between gap-2">
            <span className="text-[11px] font-bold uppercase tracking-wider text-slate-600 dark:text-slate-300">
              Falhas de Envio
            </span>
            <XCircle
              className={`h-4 w-4 ${summary.failureCount > 0 ? 'text-rose-600 dark:text-rose-400' : 'text-[#64748B]'}`}
            />
          </div>
          <div className="mt-2 flex items-baseline gap-2">
            <span
              className={`text-2xl font-extrabold font-mono-num tabular-nums ${
                summary.failureCount > 0 ? 'text-rose-700 dark:text-rose-300' : 'text-slate-900 dark:text-slate-100'
              }`}
            >
              {summary.failureCount}
            </span>
            <span className="text-xs font-bold text-slate-600 dark:text-slate-300 font-mono-num tabular-nums">
              {failureRatePct.toFixed(1)}%
            </span>
          </div>
          <p className="mt-1 text-xs text-slate-600 dark:text-slate-300 truncate">
            {summary.failureCount > 0
              ? 'Verifique o motivo da falha no inspetor'
              : 'Nenhuma falha registrada no filtro'}
          </p>
        </div>

        <div
          className="apex-crm-card rounded-xl p-4"
          data-testid="hist-kpi-contacts"
        >
          <div className="flex items-center justify-between gap-2">
            <span className="text-[11px] font-bold uppercase tracking-wider text-slate-600 dark:text-slate-300">
              Contatos Impactados
            </span>
            <Users className="h-4 w-4 text-teal-700 dark:text-teal-300" />
          </div>
          <div className="mt-2 text-2xl font-extrabold text-slate-900 dark:text-slate-100 font-mono-num tabular-nums">
            {summary.uniqueContactsCount}
          </div>
          <p className="mt-1 text-xs text-slate-600 dark:text-slate-300 truncate">
            Destinatários únicos com log de IA
          </p>
        </div>
      </div>

      {/* Filter & Export Toolbar */}
      <div className="apex-crm-card rounded-xl p-3.5 space-y-3">
        <div className="flex flex-wrap items-center gap-2.5">
          {/* Search Input */}
          <div className="relative flex-1 min-w-[220px]">
            <Search className="h-4 w-4 text-[#6490B5] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Buscar por contato, telefone, regra, erro ou texto bruto enviado..."
              data-testid="hist-search-input"
              className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0B1120] pl-9 pr-3 py-2 text-xs text-slate-900 dark:text-slate-100 placeholder-[#6B8FAE] focus:outline-none focus:border-teal-500 dark:focus:border-teal-400"
            />
          </div>

          {/* Segmented Delivery Status Filter */}
          <div
            className="inline-flex items-center rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0B1120] p-0.5"
            role="group"
            aria-label="Filtrar por status de envio"
          >
            {(
              [
                { id: 'todos', label: 'Todos' },
                { id: 'sucesso', label: 'Sucesso' },
                { id: 'falha', label: 'Falha' },
              ] as const
            ).map((opt) => {
              const active = statusFilter === opt.id;
              return (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => setStatusFilter(opt.id)}
                  data-testid={`hist-status-${opt.id}`}
                  aria-pressed={active}
                  className={`px-3 py-1.5 rounded-md text-xs font-bold transition cursor-pointer ${
                    active
                      ? opt.id === 'falha'
                        ? 'bg-[#7F1D1D]/60 text-rose-700 dark:text-[#FECACA] border border-[#EF4444]/40'
                        : opt.id === 'sucesso'
                          ? 'bg-[#065F46]/60 text-teal-800 dark:text-teal-200 border border-teal-300 dark:border-teal-500/40'
                          : 'bg-gradient-to-r from-[#1D4ED8]/60 to-[#059669]/50 text-slate-900 dark:text-slate-100'
                      : 'text-slate-600 dark:text-slate-300 hover:text-[#F0F9FF]'
                  }`}
                >
                  {opt.label}
                </button>
              );
            })}
          </div>

          {/* Origin Select */}
          <select
            value={originFilter}
            onChange={(e) => setOriginFilter(e.target.value as 'todos' | AiHistoryOrigin)}
            aria-label="Filtrar por origem"
            data-testid="hist-origin-select"
            className="rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0B1120] px-3 py-2 text-xs font-semibold text-slate-800 dark:text-slate-100 focus:outline-none focus:border-teal-500 dark:focus:border-teal-400"
          >
            <option value="todos">Todas as origens</option>
            <option value="auto_responder">Auto-Responder</option>
            <option value="chat_ia">Chat IA</option>
          </select>

          {/* Contact Select */}
          <select
            value={contactFilter}
            onChange={(e) => setContactFilter(e.target.value)}
            aria-label="Filtrar por contato"
            data-testid="hist-contact-select"
            className="rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0B1120] px-3 py-2 text-xs font-semibold text-slate-800 dark:text-slate-100 max-w-[230px] focus:outline-none focus:border-teal-500 dark:focus:border-teal-400"
          >
            <option value="todos">Todos os contatos ({contactOptions.length})</option>
            {contactOptions.map((opt) => (
              <option key={opt.key} value={opt.key}>
                {opt.label} ({opt.count})
              </option>
            ))}
          </select>

          {hasActiveFilters && (
            <button
              type="button"
              onClick={handleResetFilters}
              data-testid="hist-clear-filters-btn"
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0E1729] px-3 py-2 text-xs font-bold text-sky-700 dark:text-sky-300 hover:text-white hover:border-[#3B82F6] transition cursor-pointer"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              <span>Limpar</span>
            </button>
          )}

          <button
            type="button"
            onClick={handleExportCsv}
            data-testid="hist-export-csv-btn"
            className="apex-btn-primary inline-flex items-center gap-1.5 rounded-lg px-3.5 py-2 text-xs font-bold cursor-pointer whitespace-nowrap ml-auto"
          >
            <Download className="h-3.5 w-3.5" />
            <span>Exportar CSV</span>
          </button>
        </div>
      </div>

      {/* Master-Detail Log List & Raw Message Inspector */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-4 items-start">
        {/* Left: Scrollable High-Density Log List */}
        <section className="xl:col-span-7 apex-crm-card rounded-xl overflow-hidden flex flex-col">
          <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 bg-slate-50/90 dark:bg-[#0E1729] flex items-center justify-between gap-2">
            <div>
              <h3 className="text-sm font-extrabold text-slate-900 dark:text-slate-100">
                Logs de Interação da IA
              </h3>
              <p className="text-xs text-slate-600 dark:text-slate-300">
                Selecione uma linha para inspecionar o status de envio e a mensagem bruta completa
              </p>
            </div>
            <span className="text-xs font-bold text-teal-700 dark:text-teal-300 font-mono-num tabular-nums whitespace-nowrap">
              {filteredLogs.length} de {allLogs.length}
            </span>
          </div>

          {filteredLogs.length === 0 ? (
            <div className="p-8 text-center space-y-3" data-testid="hist-empty-state">
              <ScrollText className="h-8 w-8 text-[#476B8A] mx-auto" />
              <div className="space-y-1">
                <p className="text-sm font-bold text-slate-900 dark:text-slate-100">
                  Nenhum log de interação encontrado
                </p>
                <p className="text-xs text-slate-600 dark:text-slate-300">
                  {hasActiveFilters
                    ? 'Ajuste ou limpe os filtros acima para visualizar todos os disparos da IA.'
                    : 'As próximas respostas do Auto-Responder e do Chat IA serão registradas automaticamente aqui.'}
                </p>
              </div>
              {hasActiveFilters && (
                <button
                  type="button"
                  onClick={handleResetFilters}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#111A2E] px-3.5 py-1.5 text-xs font-bold text-sky-700 dark:text-sky-300 hover:border-teal-500 dark:hover:border-teal-400 hover:text-white transition cursor-pointer"
                >
                  <RotateCcw className="h-3.5 w-3.5" />
                  <span>Limpar filtros</span>
                </button>
              )}
            </div>
          ) : (
            <div
              className="divide-y divide-slate-200 dark:divide-slate-800 max-h-[680px] overflow-y-auto"
              data-testid="hist-logs-list"
            >
              {filteredLogs.map((entry) => {
                const isSelected = selectedEntry?.id === entry.id;
                const isSuccess = entry.deliveryStatus === 'sucesso';
                return (
                  <button
                    key={entry.id}
                    type="button"
                    onClick={() => setSelectedLogId(entry.id)}
                    aria-pressed={isSelected}
                    data-testid={`hist-log-row-${entry.id}`}
                    className={`w-full text-left px-4 py-3.5 transition cursor-pointer border-l-[3px] ${
                      isSelected
                        ? 'bg-gradient-to-r from-[#1D4ED8]/22 via-[#0E2942]/65 to-[#064E3B]/20 border-l-[#10B981]'
                        : 'bg-transparent hover:bg-[#0B1D33]/75 border-l-transparent'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2 min-w-0">
                        {isSuccess ? (
                          <span className="inline-flex items-center gap-1 text-xs font-extrabold text-teal-600 dark:text-teal-400 shrink-0">
                            <CheckCircle2 className="h-3.5 w-3.5" />
                            <span>Sucesso</span>
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1 text-xs font-extrabold text-rose-600 dark:text-rose-400 shrink-0">
                            <XCircle className="h-3.5 w-3.5" />
                            <span>Falha</span>
                          </span>
                        )}
                        <span className="text-slate-400 dark:text-slate-500">·</span>
                        <span className="text-sm font-bold text-slate-900 dark:text-slate-100 truncate">
                          {entry.contactName}
                        </span>
                        {entry.contactPhone && (
                          <span className="hidden sm:inline text-xs text-slate-600 dark:text-slate-400 font-mono-num truncate">
                            {entry.contactPhone}
                          </span>
                        )}
                      </div>
                      <span className="text-[11px] font-semibold text-slate-600 dark:text-slate-400 font-mono-num tabular-nums shrink-0">
                        {formatShortTimePtBr(entry.createdAtIso)}
                      </span>
                    </div>

                    <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] text-sky-700 dark:text-sky-300">
                      <span className="inline-flex items-center gap-1 font-semibold">
                        {entry.origin === 'auto_responder' ? (
                          <Zap className="h-3 w-3 text-teal-600 dark:text-teal-400" />
                        ) : (
                          <Bot className="h-3 w-3 text-sky-600 dark:text-sky-400" />
                        )}
                        {entry.origin === 'auto_responder' ? 'Auto-Responder' : 'Chat IA'}
                      </span>
                      <span className="text-slate-400 dark:text-slate-500">·</span>
                      <span className="text-[#B8D3EC] truncate max-w-[200px]">
                        {entry.agentName}
                      </span>
                      {entry.ruleName && (
                        <>
                          <span className="text-slate-400 dark:text-slate-500">·</span>
                          <span className="text-teal-700 dark:text-teal-300 truncate max-w-[220px]">
                            Regra: {entry.ruleName}
                          </span>
                        </>
                      )}
                      <span className="text-slate-400 dark:text-slate-500">·</span>
                      <span className="text-slate-500 dark:text-slate-400 font-mono-num tabular-nums">
                        {entry.charCount} chars
                      </span>
                    </div>

                    <p className="mt-2 text-xs text-slate-700 dark:text-slate-200 line-clamp-2 leading-relaxed font-mono">
                      {entry.rawReplyBody || '(Mensagem sem conteúdo)'}
                    </p>

                    {!isSuccess && entry.errorMessage && (
                      <div className="mt-2 flex items-center gap-1.5 text-[11px] text-rose-700 dark:text-rose-300 truncate">
                        <AlertTriangle className="h-3.5 w-3.5 text-rose-600 dark:text-rose-400 shrink-0" />
                        <span className="truncate">{entry.errorMessage}</span>
                      </div>
                    )}
                  </button>
                );
              })}
            </div>
          )}
        </section>

        {/* Right: Sticky Detailed Inspector & Raw Message Viewer */}
        <aside
          className="xl:col-span-5 apex-crm-card rounded-xl overflow-hidden xl:sticky xl:top-4"
          data-testid="hist-detail-inspector"
        >
          <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 bg-slate-50/90 dark:bg-[#0E1729] flex items-center justify-between gap-2">
            <div className="min-w-0">
              <h3 className="text-sm font-extrabold text-slate-900 dark:text-slate-100 truncate">
                Detalhes da Interação e Mensagem Bruta
              </h3>
              <p className="text-xs text-slate-600 dark:text-slate-300 truncate">
                Auditoria completa de disparo por contato
              </p>
            </div>
            {selectedEntry?.contactId && (
              <button
                type="button"
                onClick={() => onOpenContactChat(selectedEntry.contactId!)}
                data-testid="hist-open-chat-btn"
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#111A2E] px-2.5 py-1.5 text-xs font-bold text-sky-700 dark:text-sky-300 hover:border-teal-500 dark:hover:border-teal-400 hover:text-[#F0F9FF] transition cursor-pointer shrink-0"
              >
                <MessageSquare className="h-3.5 w-3.5 text-teal-600 dark:text-teal-400" />
                <span>Abrir Conversa</span>
              </button>
            )}
          </div>

          {!selectedEntry ? (
            <div className="p-8 text-center text-xs text-slate-600 dark:text-slate-300">
              Nenhum log selecionado para inspeção.
            </div>
          ) : (
            <div className="p-4 space-y-4">
              {/* Contact & Timestamp Header */}
              <div className="flex items-start justify-between gap-3 pb-3 border-b border-slate-200 dark:border-slate-800">
                <div className="min-w-0 flex-1">
                  <div className="text-sm font-extrabold text-slate-900 dark:text-slate-100 truncate">
                    {selectedEntry.contactName}
                  </div>
                  <div className="text-xs text-slate-600 dark:text-slate-300 flex flex-wrap items-center gap-x-2 gap-y-0.5 mt-0.5">
                    {selectedEntry.contactCompany && (
                      <span className="truncate">{selectedEntry.contactCompany}</span>
                    )}
                    {selectedEntry.contactCompany && selectedEntry.contactPhone && (
                      <span className="text-slate-400 dark:text-slate-500">·</span>
                    )}
                    {selectedEntry.contactPhone && (
                      <span className="font-mono-num whitespace-nowrap">
                        {selectedEntry.contactPhone}
                      </span>
                    )}
                  </div>
                </div>
                <div className="text-right shrink-0">
                  <div className="text-[11px] font-bold text-slate-700 dark:text-slate-200 font-mono-num tabular-nums whitespace-nowrap">
                    {formatDateTimePtBr(selectedEntry.createdAtIso)}
                  </div>
                  <div className="text-[11px] text-slate-500 dark:text-slate-400 font-mono whitespace-nowrap">
                    ID: {selectedEntry.id}
                  </div>
                </div>
              </div>

              {/* Delivery Status Banner */}
              {selectedEntry.deliveryStatus === 'sucesso' ? (
                <div
                  className="rounded-lg border border-teal-300 dark:border-teal-500/40 bg-teal-50/80 dark:bg-[#0D282C]/55 px-3.5 py-2.5 flex items-start gap-2.5"
                  data-testid="hist-detail-status-banner"
                >
                  <CheckCircle2 className="h-4 w-4 text-teal-600 dark:text-teal-400 shrink-0 mt-0.5" />
                  <div className="min-w-0">
                    <div className="text-xs font-extrabold text-teal-700 dark:text-teal-300">
                      Sucesso no envio WhatsApp
                    </div>
                    <p className="text-xs text-teal-700 dark:text-[#A7F3D0]/85 mt-0.5">
                      Mensagem entregue ao destinatário via {selectedEntry.origin === 'auto_responder' ? 'Auto-Responder' : 'Chat IA'} ({selectedEntry.agentName}).
                    </p>
                  </div>
                </div>
              ) : (
                <div
                  className="rounded-lg border border-[#EF4444]/45 bg-rose-50 dark:bg-[#2A141A]/65 px-3.5 py-2.5 space-y-2"
                  data-testid="hist-detail-status-banner"
                >
                  <div className="flex items-start gap-2.5">
                    <XCircle className="h-4 w-4 text-rose-600 dark:text-rose-400 shrink-0 mt-0.5" />
                    <div className="min-w-0 flex-1">
                      <div className="text-xs font-extrabold text-rose-700 dark:text-rose-300">
                        Falha no envio WhatsApp
                      </div>
                      <p
                        className="text-xs text-rose-700 dark:text-[#FECACA] mt-0.5 leading-relaxed"
                        data-testid="hist-detail-error-msg"
                      >
                        {selectedEntry.errorMessage}
                      </p>
                    </div>
                  </div>
                  <div className="pt-1 flex justify-end">
                    <button
                      type="button"
                      onClick={() => onNavigateSubView('whatsapp')}
                      className="inline-flex items-center gap-1.5 rounded-md border border-[#F87171]/40 bg-rose-50 dark:bg-[#2A141A] px-2.5 py-1 text-[11px] font-bold text-rose-700 dark:text-[#FECACA] hover:bg-[#5E1A28] transition cursor-pointer"
                    >
                      <WifiOff className="h-3 w-3" />
                      <span>Verificar conexão WhatsApp</span>
                    </button>
                  </div>
                </div>
              )}

              {/* Context Metadata Grid */}
              <div className="grid grid-cols-2 gap-2.5 text-xs">
                <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#0B1120] px-3 py-2">
                  <div className="text-[10px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                    Origem
                  </div>
                  <div className="mt-0.5 font-bold text-slate-900 dark:text-slate-100">
                    {selectedEntry.origin === 'auto_responder' ? 'Auto-Responder' : 'Chat IA'}
                  </div>
                </div>
                <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#0B1120] px-3 py-2">
                  <div className="text-[10px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                    Agente de IA
                  </div>
                  <div className="mt-0.5 font-bold text-slate-900 dark:text-slate-100 truncate">
                    {selectedEntry.agentName}
                  </div>
                </div>
                {selectedEntry.ruleName && (
                  <div className="col-span-2 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#0B1120] px-3 py-2">
                    <div className="text-[10px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                      Regra / Gatilho Acionado
                    </div>
                    <div className="mt-0.5 font-bold text-teal-700 dark:text-teal-300">
                      {selectedEntry.ruleName}
                    </div>
                    {selectedEntry.matchedKeywords.length > 0 && (
                      <div className="mt-1 text-[11px] text-sky-700 dark:text-sky-300 font-mono">
                        Palavras-chave: {selectedEntry.matchedKeywords.join(', ')}
                      </div>
                    )}
                  </div>
                )}
              </div>

              {/* Incoming Trigger Message */}
              {selectedEntry.incomingMessage && (
                <div className="space-y-1.5">
                  <div className="text-[11px] font-bold uppercase tracking-wider text-slate-600 dark:text-slate-400">
                    Mensagem Recebida do Contato
                  </div>
                  <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#0B1120] px-3 py-2.5 text-xs text-slate-700 dark:text-slate-200 whitespace-pre-wrap break-words leading-relaxed">
                    {selectedEntry.incomingMessage}
                  </div>
                </div>
              )}

              {/* Raw Outgoing Message Section */}
              <div className="space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-[11px] font-extrabold uppercase tracking-wider text-teal-700 dark:text-teal-300">
                    Mensagem Bruta Enviada
                  </span>

                  <div className="flex items-center gap-1.5">
                    <div className="inline-flex rounded-md border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0B1120] p-0.5">
                      <button
                        type="button"
                        onClick={() => setRawViewMode('text')}
                        data-testid="hist-raw-mode-text"
                        aria-pressed={rawViewMode === 'text'}
                        className={`inline-flex items-center gap-1 px-2 py-1 rounded text-[11px] font-bold transition cursor-pointer ${
                          rawViewMode === 'text'
                            ? 'bg-[#1D4ED8]/50 text-slate-900 dark:text-slate-100'
                            : 'text-slate-600 dark:text-slate-400 hover:text-white'
                        }`}
                      >
                        <FileText className="h-3 w-3" />
                        <span>Texto Bruto</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => setRawViewMode('json')}
                        data-testid="hist-raw-mode-json"
                        aria-pressed={rawViewMode === 'json'}
                        className={`inline-flex items-center gap-1 px-2 py-1 rounded text-[11px] font-bold transition cursor-pointer ${
                          rawViewMode === 'json'
                            ? 'bg-[#059669]/45 text-slate-900 dark:text-slate-100'
                            : 'text-slate-600 dark:text-slate-400 hover:text-white'
                        }`}
                      >
                        <Code2 className="h-3 w-3" />
                        <span>Payload JSON</span>
                      </button>
                    </div>

                    <button
                      type="button"
                      onClick={() => void handleCopyRaw()}
                      data-testid="hist-copy-raw-btn"
                      className="inline-flex items-center gap-1 rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#111A2E] px-2.5 py-1 text-[11px] font-bold text-slate-700 dark:text-slate-200 hover:border-teal-500 dark:hover:border-teal-400 hover:text-white transition cursor-pointer"
                    >
                      {copiedId === `${selectedEntry.id}:${rawViewMode}` ? (
                        <>
                          <Check className="h-3 w-3 text-teal-600 dark:text-teal-400" />
                          <span>Copiado</span>
                        </>
                      ) : (
                        <>
                          <Copy className="h-3 w-3" />
                          <span>Copiar</span>
                        </>
                      )}
                    </button>
                  </div>
                </div>

                <pre
                  data-testid="hist-raw-message-box"
                  className="rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-100/80 dark:bg-[#090F1D] p-3.5 text-xs font-mono text-slate-900 dark:text-slate-100 whitespace-pre-wrap break-words max-h-[320px] overflow-y-auto leading-relaxed select-all"
                >
                  {rawViewMode === 'json'
                    ? buildJsonPayload(selectedEntry)
                    : selectedEntry.rawReplyBody || '(Sem conteúdo bruto registrado)'}
                </pre>

                <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-600 dark:text-slate-400 font-mono-num tabular-nums">
                  <span>
                    {selectedEntry.charCount} caracteres · {selectedEntry.wordCount} palavras ·{' '}
                    {selectedEntry.lineCount} linha(s)
                  </span>
                  <span>~{selectedEntry.estimatedTokens} tokens est.</span>
                </div>
              </div>
            </div>
          )}
        </aside>
      </div>
    </div>
  );
};
