import React from 'react';
import { ArrowRight } from 'lucide-react';
import { CrmApexSubView } from '../../types/crmApex';
import { CrmCommandSummary } from '../../utils/crmHubNavigation';

interface CrmOverviewStripProps {
  summary: CrmCommandSummary;
  whatsappConnected: boolean;
  onNavigateSubView: (sub: CrmApexSubView) => void;
  onOpenQuickLead: () => void;
}

export const CrmOverviewStrip: React.FC<CrmOverviewStripProps> = ({
  summary,
  whatsappConnected,
  onNavigateSubView,
  onOpenQuickLead,
}) => {
  const formattedPipeline = summary.openDealsValue.toLocaleString('pt-BR', {
    style: 'currency',
    currency: 'BRL',
    maximumFractionDigits: 0,
  });

  return (
    <section
      aria-label="Resumo operacional do CRM"
      data-testid="crm-overview-command-strip"
      className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0D1B33] overflow-hidden"
    >
      <div className="grid grid-cols-2 lg:grid-cols-4 divide-y lg:divide-y-0 lg:divide-x divide-slate-200 dark:divide-slate-800">
        <button
          type="button"
          onClick={() => onNavigateSubView('conversas')}
          className="px-4 py-3.5 text-left hover:bg-slate-50 dark:hover:bg-slate-800/40 transition cursor-pointer group"
        >
          <div className="text-[11px] font-semibold text-slate-500 dark:text-slate-400">
            Conversas não lidas
          </div>
          <div className="mt-1 flex items-baseline justify-between gap-2">
            <span className="text-xl font-extrabold font-mono-num tabular-nums text-slate-900 dark:text-white">
              {summary.unreadConversationsCount}
            </span>
            <span className="text-[11px] font-semibold text-teal-700 dark:text-teal-300 inline-flex items-center gap-1 whitespace-nowrap">
              <span>Abrir inbox</span>
              <ArrowRight className="h-3 w-3 transition-transform group-hover:translate-x-0.5" />
            </span>
          </div>
          <div className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400 font-mono-num tabular-nums">
            {summary.unreadMessagesTotal} mensagem(ns) pendente(s)
          </div>
        </button>

        <button
          type="button"
          onClick={() => onNavigateSubView('kanban')}
          className="px-4 py-3.5 text-left hover:bg-slate-50 dark:hover:bg-slate-800/40 transition cursor-pointer group"
        >
          <div className="text-[11px] font-semibold text-slate-500 dark:text-slate-400">
            Funil em aberto
          </div>
          <div className="mt-1 flex items-baseline justify-between gap-2">
            <span className="text-xl font-extrabold font-mono-num tabular-nums text-slate-900 dark:text-white truncate">
              {formattedPipeline}
            </span>
            <span className="text-[11px] font-semibold text-teal-700 dark:text-teal-300 inline-flex items-center gap-1 whitespace-nowrap shrink-0">
              <span>Ver funil</span>
              <ArrowRight className="h-3 w-3 transition-transform group-hover:translate-x-0.5" />
            </span>
          </div>
          <div className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400 font-mono-num tabular-nums">
            {summary.openDealsCount} negócio(s) · {summary.contactsCount} contato(s)
          </div>
        </button>

        <button
          type="button"
          onClick={() => onNavigateSubView('disparos_agendados')}
          className="px-4 py-3.5 text-left hover:bg-slate-50 dark:hover:bg-slate-800/40 transition cursor-pointer group"
        >
          <div className="text-[11px] font-semibold text-slate-500 dark:text-slate-400">
            Disparos programados
          </div>
          <div className="mt-1 flex items-baseline justify-between gap-2">
            <span className="text-xl font-extrabold font-mono-num tabular-nums text-slate-900 dark:text-white">
              {summary.scheduledBroadcastsPendingCount}
            </span>
            <span className="text-[11px] font-semibold text-teal-700 dark:text-teal-300 inline-flex items-center gap-1 whitespace-nowrap">
              <span>Novo disparo</span>
              <ArrowRight className="h-3 w-3 transition-transform group-hover:translate-x-0.5" />
            </span>
          </div>
          <div className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">
            Disparo imediato ou agendado
          </div>
        </button>

        <button
          type="button"
          onClick={() => onNavigateSubView('auto_responder')}
          className="px-4 py-3.5 text-left hover:bg-slate-50 dark:hover:bg-slate-800/40 transition cursor-pointer group"
        >
          <div className="text-[11px] font-semibold text-slate-500 dark:text-slate-400">
            Automações ativas
          </div>
          <div className="mt-1 flex items-baseline justify-between gap-2">
            <span className="text-xl font-extrabold font-mono-num tabular-nums text-slate-900 dark:text-white">
              {summary.activeAutomationsCount}
            </span>
            <span className="text-[11px] font-semibold text-teal-700 dark:text-teal-300 inline-flex items-center gap-1 whitespace-nowrap">
              <span>Gerenciar</span>
              <ArrowRight className="h-3 w-3 transition-transform group-hover:translate-x-0.5" />
            </span>
          </div>
          <div className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400 font-mono-num tabular-nums">
            {summary.activeRulesCount} gatilho(s) · {summary.activeFlowsCount} fluxo(s)
          </div>
        </button>
      </div>

      {/* Contextual Single-Line Action Footer (only shows real operational actions) */}
      <div className="px-4 py-2 border-t border-slate-100 dark:border-slate-800 bg-slate-50/70 dark:bg-[#091326] flex flex-wrap items-center justify-between gap-2 text-xs">
        <div className="flex flex-wrap items-center gap-3 text-slate-600 dark:text-slate-300">
          {!whatsappConnected ? (
            <button
              type="button"
              onClick={() => onNavigateSubView('whatsapp')}
              className="font-bold text-amber-700 dark:text-amber-300 hover:underline cursor-pointer"
            >
              WhatsApp desconectado — ler QR Code para ativar envios ao vivo →
            </button>
          ) : (
            <span className="font-semibold text-teal-700 dark:text-teal-300">
              WhatsApp conectado e pronto para envios em tempo real
            </span>
          )}
          {summary.waitingOverflowCount > 0 && (
            <>
              <span aria-hidden="true" className="text-slate-300 dark:text-slate-700">·</span>
              <button
                type="button"
                onClick={() => onNavigateSubView('monitoramento_whatsapp')}
                className="font-bold text-amber-700 dark:text-amber-300 hover:underline cursor-pointer font-mono-num tabular-nums"
              >
                {summary.waitingOverflowCount} aguardando transbordo →
              </button>
            </>
          )}
        </div>

        <button
          type="button"
          onClick={onOpenQuickLead}
          className="font-bold text-slate-800 dark:text-slate-100 hover:text-teal-700 dark:hover:text-teal-300 transition cursor-pointer whitespace-nowrap"
        >
          + Cadastrar novo lead
        </button>
      </div>
    </section>
  );
};
