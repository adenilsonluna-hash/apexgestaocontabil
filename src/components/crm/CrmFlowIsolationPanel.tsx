import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  Building2,
  CheckCircle2,
  Clock,
  GitBranch,
  Power,
  ShieldCheck,
  Tag,
} from 'lucide-react';
import type { CrmBusinessNicheId, CrmLeadFlow } from '../../types/crmApex';
import type { CrmCompanyOption } from '../../utils/crmDispatchLots';
import { CRM_NICHE_PRESETS, getNichePreset } from '../../utils/crmNiches';

interface CrmFlowIsolationPanelProps {
  flows: CrmLeadFlow[];
  selectedFlow: CrmLeadFlow | null;
  companyOptions: CrmCompanyOption[];
  onSelectFlow: (flowId: string) => void;
  onToggleFlowEnabledById: (flowId: string) => void;
  onUpdateSelectedFlow: (updater: (flow: CrmLeadFlow) => CrmLeadFlow) => void;
}

export const CrmFlowIsolationPanel: React.FC<CrmFlowIsolationPanelProps> = ({
  flows,
  selectedFlow,
  companyOptions,
  onSelectFlow,
  onToggleFlowEnabledById,
  onUpdateSelectedFlow,
}) => {
  const [statusFilter, setStatusFilter] = useState<'todos' | 'ativos' | 'inativos'>('todos');
  const [companyFilter, setCompanyFilter] = useState<string>('todas');

  const activeCount = useMemo(() => flows.filter((f) => f.enabled).length, [flows]);
  const inactiveCount = flows.length - activeCount;

  const filteredFlows = useMemo(
    () =>
      flows.filter((f) => {
        if (statusFilter === 'ativos' && !f.enabled) return false;
        if (statusFilter === 'inativos' && f.enabled) return false;
        if (companyFilter !== 'todas' && f.empresa_id !== companyFilter) return false;
        return true;
      }),
    [flows, statusFilter, companyFilter],
  );

  const selectedCompany = useMemo(
    () =>
      selectedFlow?.empresa_id
        ? companyOptions.find((c) => c.id === selectedFlow.empresa_id) || null
        : null,
    [companyOptions, selectedFlow?.empresa_id],
  );

  return (
    <section
      className="apex-crm-card rounded-2xl overflow-hidden divide-y divide-slate-200/80 dark:divide-slate-800"
      data-testid="crm-flow-isolation-panel"
    >
      {/* Top Row: Flows Overview & Status/Company Filter */}
      <div className="px-5 py-4 space-y-3 bg-white dark:bg-[#0F172A]">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="text-sm font-extrabold text-slate-900 dark:text-white flex items-center gap-2">
              <ShieldCheck className="h-4 w-4 text-teal-600 dark:text-teal-400" />
              <span>Fluxos por Empresa, Nicho e Regras de Isolamento</span>
            </h3>
            <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5 font-mono-num tabular-nums">
              {activeCount} ativo(s) · {inactiveCount} inativo(s) · {flows.length} no total
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="inline-flex items-center rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0B1120] p-0.5">
              {(
                [
                  { id: 'todos', label: 'Todos' },
                  { id: 'ativos', label: `Ativos (${activeCount})` },
                  { id: 'inativos', label: `Inativos (${inactiveCount})` },
                ] as const
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setStatusFilter(tab.id)}
                  data-testid={`flow-overview-filter-${tab.id}`}
                  className={`px-2.5 py-1 rounded-md text-[11px] font-bold transition cursor-pointer ${
                    statusFilter === tab.id
                      ? 'bg-white dark:bg-teal-500/20 text-teal-800 dark:text-teal-200 shadow-2xs'
                      : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>

            <select
              value={companyFilter}
              onChange={(e) => setCompanyFilter(e.target.value)}
              aria-label="Filtrar fluxos por empresa"
              data-testid="flow-overview-company-filter"
              className="rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0B1120] px-2.5 py-1.5 text-xs text-slate-800 dark:text-slate-200 focus:border-teal-500 focus:outline-none"
            >
              <option value="todas">Todas as empresas</option>
              {companyOptions.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
          </div>
        </div>

        {/* Scannable Flows Table */}
        <div className="overflow-x-auto rounded-xl border border-slate-200/80 dark:border-slate-800">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="bg-slate-50/90 dark:bg-[#0B1120] text-[11px] font-bold text-slate-500 dark:text-slate-400 border-b border-slate-200/80 dark:border-slate-800">
                <th className="px-3.5 py-2">Status</th>
                <th className="px-3.5 py-2">Fluxo</th>
                <th className="px-3.5 py-2">Empresa Vinculada</th>
                <th className="px-3.5 py-2">Nicho</th>
                <th className="px-3.5 py-2">Mensagens · Etapas · Condições</th>
                <th className="px-3.5 py-2 text-right">Ação</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80">
              {filteredFlows.length === 0 ? (
                <tr>
                  <td
                    colSpan={6}
                    className="px-4 py-6 text-center text-xs text-slate-500 dark:text-slate-400"
                  >
                    Nenhum fluxo encontrado neste filtro.
                  </td>
                </tr>
              ) : (
                filteredFlows.map((flow) => {
                  const isSelected = selectedFlow?.id === flow.id;
                  const nicheShort = getNichePreset(flow.nicheId).shortLabel;
                  const msgSteps = flow.steps.filter(
                    (s) =>
                      s.type === 'mensagem' ||
                      s.type === 'menu_opcoes' ||
                      s.type === 'coleta_dados',
                  ).length;
                  const condSteps = flow.steps.filter((s) => s.type === 'condicao').length;
                  const hoursLabel = flow.timing
                    ? `${flow.timing.businessHoursStart}–${flow.timing.businessHoursEnd}`
                    : 'Padrão';
                  const boundComp = flow.empresa_id
                    ? companyOptions.find((c) => c.id === flow.empresa_id)
                    : null;
                  const empresaLabel = flow.empresaNome || boundComp?.name || '';

                  return (
                    <tr
                      key={flow.id}
                      data-testid={`flow-overview-row-${flow.id}`}
                      className={`transition-colors ${
                        isSelected
                          ? 'bg-teal-50/60 dark:bg-teal-500/10'
                          : 'hover:bg-slate-50/70 dark:hover:bg-slate-800/30'
                      }`}
                    >
                      <td className="px-3.5 py-2.5 whitespace-nowrap">
                        <button
                          type="button"
                          onClick={() => onToggleFlowEnabledById(flow.id)}
                          data-testid={`flow-overview-toggle-${flow.id}`}
                          className={`inline-flex items-center gap-1 font-bold text-[11px] cursor-pointer ${
                            flow.enabled
                              ? 'text-emerald-700 dark:text-emerald-400'
                              : 'text-slate-500 dark:text-slate-400'
                          }`}
                          title={flow.enabled ? 'Clique para pausar fluxo' : 'Clique para ativar fluxo'}
                        >
                          <Power className="h-3.5 w-3.5" />
                          <span>{flow.enabled ? 'Ativo' : 'Inativo'}</span>
                        </button>
                      </td>

                      <td className="px-3.5 py-2.5">
                        <button
                          type="button"
                          onClick={() => onSelectFlow(flow.id)}
                          className="text-left font-bold text-slate-900 dark:text-white hover:text-teal-700 dark:hover:text-teal-300 cursor-pointer"
                        >
                          {flow.name}
                        </button>
                      </td>

                      <td className="px-3.5 py-2.5 whitespace-nowrap">
                        {empresaLabel ? (
                          <span className="inline-flex items-center gap-1 text-slate-800 dark:text-slate-200 font-semibold">
                            <Building2 className="h-3.5 w-3.5 text-teal-600 dark:text-teal-400" />
                            <span>{empresaLabel}</span>
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1 text-amber-700 dark:text-amber-400 font-semibold">
                            <AlertTriangle className="h-3.5 w-3.5" />
                            <span>Definir empresa</span>
                          </span>
                        )}
                      </td>

                      <td className="px-3.5 py-2.5 whitespace-nowrap text-slate-700 dark:text-slate-300">
                        <span className="inline-flex items-center gap-1">
                          <Tag className="h-3 w-3 text-slate-400" />
                          {nicheShort}
                        </span>
                      </td>

                      <td className="px-3.5 py-2.5 whitespace-nowrap font-mono-num tabular-nums text-[11px] text-slate-600 dark:text-slate-400">
                        {msgSteps} msg · {flow.steps.length} etapas · {condSteps} cond ·{' '}
                        <span className="inline-flex items-center gap-0.5">
                          <Clock className="h-3 w-3 inline" /> {hoursLabel}
                        </span>
                      </td>

                      <td className="px-3.5 py-2.5 text-right whitespace-nowrap">
                        <button
                          type="button"
                          onClick={() => onSelectFlow(flow.id)}
                          className={`text-[11px] font-bold cursor-pointer ${
                            isSelected
                              ? 'text-teal-700 dark:text-teal-300'
                              : 'text-slate-600 dark:text-slate-300 hover:text-teal-700 dark:hover:text-teal-300'
                          }`}
                        >
                          {isSelected ? 'Selecionado' : 'Editar'}
                        </button>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Bottom Row: Selected Flow Exclusive Company & Niche Binding */}
      {selectedFlow && (
        <div
          className="px-5 py-4 bg-slate-50/70 dark:bg-[#0B1120]/70 space-y-3"
          data-testid="flow-selected-binding-bar"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="text-xs font-extrabold text-slate-900 dark:text-white inline-flex items-center gap-1.5">
              <GitBranch className="h-3.5 w-3.5 text-teal-600 dark:text-teal-400" />
              <span>Vínculo Exclusivo do Fluxo: {selectedFlow.name}</span>
            </div>
            <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-emerald-700 dark:text-emerald-400">
              <CheckCircle2 className="h-3.5 w-3.5" />
              <span>IA isolada exclusivamente nesta empresa, nicho e memória do atendimento</span>
            </span>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-12 gap-3">
            <label className="md:col-span-4 text-[11px] font-semibold text-slate-600 dark:text-slate-400">
              Empresa responsável (empresa_id)
              <select
                value={selectedFlow.empresa_id || ''}
                onChange={(e) => {
                  const chosenId = e.target.value;
                  const chosenComp = companyOptions.find((c) => c.id === chosenId) || null;
                  onUpdateSelectedFlow((f) => ({
                    ...f,
                    empresa_id: chosenId || undefined,
                    empresaNome: chosenComp?.name || undefined,
                  }));
                }}
                data-testid="flow-binding-company-select"
                className="mt-1 w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0F172A] px-2.5 py-2 text-xs text-slate-900 dark:text-slate-100 focus:border-teal-500 focus:outline-none"
              >
                <option value="">Selecionar empresa exclusiva...</option>
                {companyOptions.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name} ({c.code}){!c.active ? ' · Inativa' : ''}
                  </option>
                ))}
              </select>
            </label>

            <label className="md:col-span-3 text-[11px] font-semibold text-slate-600 dark:text-slate-400">
              Nicho do fluxo (nicho_id)
              <select
                value={selectedFlow.nicheId}
                onChange={(e) =>
                  onUpdateSelectedFlow((f) => ({
                    ...f,
                    nicheId: e.target.value as CrmBusinessNicheId,
                  }))
                }
                data-testid="flow-binding-niche-select"
                className="mt-1 w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0F172A] px-2.5 py-2 text-xs text-slate-900 dark:text-slate-100 focus:border-teal-500 focus:outline-none"
              >
                {CRM_NICHE_PRESETS.map((n) => (
                  <option key={n.id} value={n.id}>
                    {n.shortLabel}
                  </option>
                ))}
              </select>
            </label>

            <label className="md:col-span-5 text-[11px] font-semibold text-slate-600 dark:text-slate-400">
              Oferta exclusiva desta empresa (usada pela IA deste fluxo)
              <input
                type="text"
                value={selectedFlow.companyOfferSummary || ''}
                onChange={(e) =>
                  onUpdateSelectedFlow((f) => ({
                    ...f,
                    companyOfferSummary: e.target.value,
                  }))
                }
                placeholder={
                  selectedCompany
                    ? `Produtos, serviços e oferta oficial da ${selectedCompany.name}...`
                    : 'Descreva apenas produtos/serviços desta empresa...'
                }
                data-testid="flow-binding-offer-input"
                className="mt-1 w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0F172A] px-2.5 py-2 text-xs text-slate-900 dark:text-slate-100 focus:border-teal-500 focus:outline-none"
              />
            </label>
          </div>
        </div>
      )}
    </section>
  );
};
