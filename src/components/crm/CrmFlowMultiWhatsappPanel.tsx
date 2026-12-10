import React, { useMemo, useState } from 'react';
import {
  ArrowRight,
  ChevronDown,
  ChevronUp,
  GitBranch,
  Headphones,
  Plus,
  Power,
  QrCode,
  Smartphone,
  Sparkles,
  Trash2,
} from 'lucide-react';
import type {
  CrmFlowRoutingMode,
  CrmFlowSectorRoute,
  CrmLeadFlow,
  CrmWhatsappLine,
  CrmWhatsappLineCategory,
  CrmWhatsappLineRole,
} from '../../types/crmApex';
import {
  createDefaultSectorRoutes,
  FLOW_ROUTING_MODE_META,
  formatWhatsappPhoneDisplay,
  inferWhatsappLineCategory,
  resolveEffectiveFlowRoutingMode,
  WHATSAPP_LINE_CATEGORY_LABELS,
  WHATSAPP_LINE_ROLE_LABELS,
} from '../../utils/crmWhatsappMulti';
import { parseKeywordsInput } from '../../utils/crmAutoResponder';
import { uid } from '../../utils/format';
import { useConfirmAction } from '../ConfirmDialogContext';

interface CrmFlowMultiWhatsappPanelProps {
  lines: CrmWhatsappLine[];
  selectedFlow: CrmLeadFlow | null;
  onUpdateLines: (updater: (prev: CrmWhatsappLine[]) => CrmWhatsappLine[]) => void;
  onUpdateFlowRouting: (patch: {
    entryWhatsappLineId?: string;
    defaultHandoffWhatsappLineId?: string;
    routingMode?: CrmFlowRoutingMode;
    sectorRoutes?: CrmFlowSectorRoute[];
  }) => void;
  onInstallMultiWhatsappRecipe: () => void;
  onOpenWhatsappConnect?: () => void;
  onNotify: (msg: string, isOk?: boolean) => void;
}

export const CrmFlowMultiWhatsappPanel: React.FC<CrmFlowMultiWhatsappPanelProps> = ({
  lines,
  selectedFlow,
  onUpdateLines,
  onUpdateFlowRouting,
  onInstallMultiWhatsappRecipe,
  onOpenWhatsappConnect,
  onNotify,
}) => {
  const { confirmDelete } = useConfirmAction();
  const [managerOpen, setManagerOpen] = useState(false);

  // Add WhatsApp line form
  const [newLabel, setNewLabel] = useState('');
  const [newPhone, setNewPhone] = useState('');
  const [newRole, setNewRole] = useState<CrmWhatsappLineRole>('misto');
  const [newCategory, setNewCategory] = useState<CrmWhatsappLineCategory>('atendimento');
  const [newDepartment, setNewDepartment] = useState('');
  const [formError, setFormError] = useState('');

  // Add Sector route form (optional)
  const [sectorName, setSectorName] = useState('');
  const [sectorKeywords, setSectorKeywords] = useState('');
  const [sectorTargetLineId, setSectorTargetLineId] = useState('');
  const [sectorAttendant, setSectorAttendant] = useState('');
  const [sectorError, setSectorError] = useState('');

  const activeLinesCount = useMemo(
    () => lines.filter((l) => l.active).length,
    [lines],
  );

  const effectiveRoutingMode = useMemo(
    () => resolveEffectiveFlowRoutingMode(selectedFlow),
    [selectedFlow],
  );

  const sectorRoutes = useMemo(
    () => (Array.isArray(selectedFlow?.sectorRoutes) ? selectedFlow!.sectorRoutes : []),
    [selectedFlow],
  );

  const handleChangeRoutingMode = (mode: CrmFlowRoutingMode) => {
    if (!selectedFlow) return;
    if (mode === 'sem_direcionamento') {
      onUpdateFlowRouting({
        routingMode: 'sem_direcionamento',
        defaultHandoffWhatsappLineId: '',
      });
      onNotify('Modo Livre ativado: atendimento direto no mesmo WhatsApp, sem sequência obrigatória.');
    } else if (mode === 'por_setor') {
      const nextSectors =
        sectorRoutes.length > 0 ? sectorRoutes : createDefaultSectorRoutes(lines);
      onUpdateFlowRouting({
        routingMode: 'por_setor',
        sectorRoutes: nextSectors,
      });
      onNotify(
        'Direcionamento por Setor habilitado (opcional). Você pode manter no mesmo WhatsApp ou vincular contas por setor.',
      );
    } else {
      const secondLine =
        lines.find((l) => l.active && l.id !== selectedFlow.entryWhatsappLineId) || lines[1];
      onUpdateFlowRouting({
        routingMode: 'multi_whatsapp',
        defaultHandoffWhatsappLineId:
          selectedFlow.defaultHandoffWhatsappLineId || secondLine?.id || '',
      });
      onNotify('Compartilhamento opcional entre 2 WhatsApps ativado para este fluxo.');
    }
  };

  const handleAddSectorRoute = (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedFlow) return;
    const name = sectorName.trim();
    if (!name) {
      setSectorError('Informe o nome do setor (ex: Comercial, Financeiro, Fiscal).');
      return;
    }
    const created: CrmFlowSectorRoute = {
      id: `sec-${uid()}`,
      sectorName: name,
      keywords: parseKeywordsInput(sectorKeywords),
      targetWhatsappLineId: sectorTargetLineId || '',
      attendantName: sectorAttendant.trim() || undefined,
      active: true,
    };
    onUpdateFlowRouting({
      routingMode: 'por_setor',
      sectorRoutes: [...sectorRoutes, created],
    });
    setSectorName('');
    setSectorKeywords('');
    setSectorTargetLineId('');
    setSectorAttendant('');
    setSectorError('');
    onNotify(`Setor "${created.sectorName}" adicionado ao fluxo.`);
  };

  const handleToggleSectorRoute = (sectorId: string) => {
    onUpdateFlowRouting({
      sectorRoutes: sectorRoutes.map((s) =>
        s.id === sectorId ? { ...s, active: !s.active } : s,
      ),
    });
  };

  const handleChangeSectorTargetLine = (sectorId: string, targetWhatsappLineId: string) => {
    onUpdateFlowRouting({
      sectorRoutes: sectorRoutes.map((s) =>
        s.id === sectorId ? { ...s, targetWhatsappLineId } : s,
      ),
    });
  };

  const handleDeleteSectorRoute = async (sectorId: string) => {
    const target = sectorRoutes.find((s) => s.id === sectorId);
    const ok = await confirmDelete({
      entityLabel: 'rota de setor',
      itemName: target?.sectorName || 'setor selecionado',
    });
    if (!ok) return;
    onUpdateFlowRouting({
      sectorRoutes: sectorRoutes.filter((s) => s.id !== sectorId),
    });
  };

  const handleAddLine = (e: React.FormEvent) => {
    e.preventDefault();
    const label = newLabel.trim();
    const phone = newPhone.trim();
    const digits = phone.replace(/\D+/g, '');

    if (!label) {
      setFormError('Informe um nome para identificar este WhatsApp (ex: WhatsApp Vendas).');
      return;
    }
    if (digits.length < 10) {
      setFormError('Informe um número de WhatsApp válido com DDD (ex: (11) 98888-7777).');
      return;
    }

    const created: CrmWhatsappLine = {
      id: `wa-line-${uid()}`,
      label,
      phoneNumber: formatWhatsappPhoneDisplay(phone),
      role: newRole,
      category: newCategory,
      department: newDepartment.trim() || WHATSAPP_LINE_CATEGORY_LABELS[newCategory].label,
      attendantName: newRole === 'triagem_automatica' ? 'Sofia IA (Triagem)' : 'Equipe Disponível',
      attendantStatus: 'disponivel',
      connectionStatus: 'disconnected',
      maxConcurrentChats: newRole === 'triagem_automatica' ? 25 : 10,
      lastHeartbeatIso: new Date().toISOString(),
      active: true,
      isPrimary: lines.length === 0,
    };

    onUpdateLines((prev) => [...prev, created]);
    setNewLabel('');
    setNewPhone('');
    setNewDepartment('');
    setNewRole('misto');
    setNewCategory('atendimento');
    setFormError('');
    onNotify(`WhatsApp "${created.label}" adicionado! Você pode logar via QR Code em Configurações → WhatsApp.`);
  };

  const handleToggleActive = (lineId: string) => {
    onUpdateLines((prev) =>
      prev.map((l) => (l.id === lineId ? { ...l, active: !l.active } : l)),
    );
  };

  const handleDeleteLine = async (lineId: string) => {
    if (lines.length <= 1) {
      onNotify('Mantenha pelo menos 1 conta de WhatsApp cadastrada.', false);
      return;
    }
    const target = lines.find((l) => l.id === lineId);
    const ok = await confirmDelete({
      entityLabel: 'conta de WhatsApp',
      itemName: target?.label || 'selecionada',
    });
    if (!ok) return;
    onUpdateLines((prev) => prev.filter((l) => l.id !== lineId));
    onNotify(`WhatsApp "${target?.label || 'selecionado'}" removido.`);
  };

  return (
    <section
      className="apex-crm-card rounded-2xl overflow-hidden"
      data-testid="crm-multi-whatsapp-panel"
    >
      {/* Header & Optional Routing Mode Selector */}
      <div className="px-4 sm:px-5 py-3.5 bg-slate-50 dark:bg-[#0B1120]/90 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2.5">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2 text-xs">
              <span className="font-extrabold text-slate-900 dark:text-slate-100">
                WhatsApps &amp; Direcionamento por Setor (Opcional)
              </span>
              <span className="text-slate-500 dark:text-slate-400" aria-hidden="true">
                ·
              </span>
              <span
                className="font-mono-num text-teal-700 dark:text-teal-300 font-bold"
                data-testid="multi-wa-active-count"
              >
                {activeLinesCount} de {lines.length} conta(s) ativa(s)
              </span>
            </div>
            <p className="text-[11px] text-slate-600 dark:text-slate-400 mt-0.5">
              {FLOW_ROUTING_MODE_META[effectiveRoutingMode].description}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            {onOpenWhatsappConnect && (
              <button
                type="button"
                onClick={onOpenWhatsappConnect}
                data-testid="multi-wa-open-qr-btn"
                className="inline-flex items-center gap-1.5 rounded-xl border border-teal-300 dark:border-teal-500/50 bg-teal-50/70 dark:bg-[#0F242A] px-3 py-1.5 text-xs font-extrabold text-teal-700 dark:text-teal-300 hover:bg-teal-100 dark:hover:bg-teal-500/20 transition cursor-pointer whitespace-nowrap"
              >
                <QrCode className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Logar WhatsApps (QR)</span>
              </button>
            )}

            <button
              type="button"
              onClick={() => setManagerOpen((v) => !v)}
              aria-expanded={managerOpen}
              data-testid="multi-wa-toggle-manager-btn"
              className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-1.5 text-xs font-bold transition cursor-pointer whitespace-nowrap ${
                managerOpen
                  ? 'border-[#38BDF8]/60 bg-slate-100/90 dark:bg-[#111F36] text-sky-700 dark:text-[#BAE6FD]'
                  : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0E1729] text-slate-800 dark:text-slate-100 hover:border-[#38BDF8]'
              }`}
            >
              <Smartphone className="h-3.5 w-3.5 text-sky-600 dark:text-sky-400" aria-hidden="true" />
              <span>Contas ({lines.length})</span>
              {managerOpen ? (
                <ChevronUp className="h-3.5 w-3.5" aria-hidden="true" />
              ) : (
                <ChevronDown className="h-3.5 w-3.5" aria-hidden="true" />
              )}
            </button>
          </div>
        </div>

        {/* Flexible 3-Mode Optional Routing Selector */}
        {selectedFlow && (
          <div className="pt-2.5 border-t border-slate-200/80 dark:border-slate-800 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div
                className="inline-flex flex-wrap rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0E1729] p-0.5 gap-0.5"
                role="tablist"
                aria-label="Modo de direcionamento do fluxo"
              >
                {(
                  [
                    { id: 'sem_direcionamento', label: 'Livre / Mesmo WhatsApp' },
                    { id: 'por_setor', label: 'Direcionar por Setor (Opcional)' },
                    { id: 'multi_whatsapp', label: '2 WhatsApps (Opcional)' },
                  ] as const
                ).map((modeOpt) => {
                  const active = effectiveRoutingMode === modeOpt.id;
                  return (
                    <button
                      key={modeOpt.id}
                      type="button"
                      role="tab"
                      aria-selected={active}
                      data-testid={`flow-routing-mode-${modeOpt.id}`}
                      onClick={() => handleChangeRoutingMode(modeOpt.id)}
                      className={`rounded-lg px-3 py-1.5 text-[11px] font-extrabold transition cursor-pointer whitespace-nowrap ${
                        active
                          ? 'bg-teal-600 dark:bg-teal-500 text-white dark:text-slate-950'
                          : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-slate-100'
                      }`}
                    >
                      {modeOpt.label}
                    </button>
                  );
                })}
              </div>

              <label className="flex items-center gap-2 text-[11px] font-semibold text-slate-600 dark:text-slate-300">
                <span className="whitespace-nowrap">WhatsApp de entrada:</span>
                <select
                  value={selectedFlow.entryWhatsappLineId || ''}
                  data-testid="multi-wa-entry-select"
                  onChange={(e) =>
                    onUpdateFlowRouting({ entryWhatsappLineId: e.target.value })
                  }
                  className="rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0E1729] px-2.5 py-1.5 text-xs font-semibold text-slate-900 dark:text-slate-100 focus:border-teal-500 focus:outline-none cursor-pointer"
                >
                  <option value="">Qualquer WhatsApp conectado (livre)</option>
                  {lines.map((line) => (
                    <option key={line.id} value={line.id}>
                      {line.active ? '● ' : '○ '}
                      {line.label}
                      {line.phoneNumber ? ` (${formatWhatsappPhoneDisplay(line.phoneNumber)})` : ''}
                    </option>
                  ))}
                </select>
              </label>
            </div>

            {/* Mode 1: Livre / Mesmo WhatsApp */}
            {effectiveRoutingMode === 'sem_direcionamento' && (
              <div
                data-testid="flow-routing-free-banner"
                className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0E1729] px-3.5 py-2.5 text-[11px] text-slate-600 dark:text-slate-300 flex flex-wrap items-center justify-between gap-2"
              >
                <span>
                  <strong className="text-slate-900 dark:text-slate-100">
                    Sem sequência obrigatória de compartilhamento:
                  </strong>{' '}
                  o fluxo responde e transfere para atendimento humano diretamente no mesmo WhatsApp.
                </span>
                <button
                  type="button"
                  onClick={() => handleChangeRoutingMode('por_setor')}
                  className="text-teal-700 dark:text-teal-300 font-bold hover:underline cursor-pointer whitespace-nowrap"
                >
                  Ativar direcionamento por setor →
                </button>
              </div>
            )}

            {/* Mode 2: Direcionamento Opcional por Setor */}
            {effectiveRoutingMode === 'por_setor' && (
              <div
                data-testid="flow-sector-routing-panel"
                className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0E1729] p-3.5 space-y-3"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5 text-xs font-extrabold text-slate-900 dark:text-slate-100">
                    <GitBranch className="h-3.5 w-3.5 text-teal-600 dark:text-teal-400" />
                    <span>Setores configurados neste fluxo ({sectorRoutes.length})</span>
                  </div>
                  <span className="text-[11px] text-slate-500 dark:text-slate-400">
                    Cada setor pode manter o cliente no mesmo WhatsApp ou enviar para outra conta logada.
                  </span>
                </div>

                {sectorRoutes.length > 0 && (
                  <div className="divide-y divide-slate-200/80 dark:divide-slate-800 rounded-xl border border-slate-200 dark:border-slate-800">
                    {sectorRoutes.map((sec) => (
                      <div
                        key={sec.id}
                        data-testid={`flow-sector-row-${sec.id}`}
                        className="px-3 py-2.5 flex flex-wrap items-center justify-between gap-2.5 text-xs"
                      >
                        <div className="min-w-0 flex-1">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span className="font-extrabold text-slate-900 dark:text-slate-100">
                              {sec.sectorName}
                            </span>
                            <span className="text-slate-400" aria-hidden="true">·</span>
                            <span className="text-[11px] text-slate-600 dark:text-slate-400">
                              {sec.keywords.length > 0
                                ? `Gatilhos: ${sec.keywords.join(', ')}`
                                : 'Acionado por escolha no menu'}
                            </span>
                          </div>
                        </div>

                        <div className="flex flex-wrap items-center gap-2 shrink-0">
                          <select
                            aria-label={`Destino do setor ${sec.sectorName}`}
                            value={sec.targetWhatsappLineId || ''}
                            onChange={(e) =>
                              handleChangeSectorTargetLine(sec.id, e.target.value)
                            }
                            className="rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0B1120] px-2.5 py-1 text-[11px] font-semibold text-slate-800 dark:text-slate-100 focus:border-teal-500 focus:outline-none cursor-pointer"
                          >
                            <option value="">Manter no mesmo WhatsApp (só classificar setor)</option>
                            {lines.map((line) => (
                              <option key={line.id} value={line.id}>
                                Encaminhar → {line.label}
                                {line.phoneNumber
                                  ? ` (${formatWhatsappPhoneDisplay(line.phoneNumber)})`
                                  : ''}
                              </option>
                            ))}
                          </select>

                          <button
                            type="button"
                            onClick={() => handleToggleSectorRoute(sec.id)}
                            className={`rounded-lg border px-2 py-1 text-[11px] font-bold transition cursor-pointer ${
                              sec.active
                                ? 'border-teal-300 dark:border-teal-500/40 bg-teal-50 dark:bg-teal-500/15 text-teal-700 dark:text-teal-300'
                                : 'border-slate-200 dark:border-slate-700 text-slate-500'
                            }`}
                          >
                            {sec.active ? 'Ativo' : 'Pausado'}
                          </button>

                          <button
                            type="button"
                            onClick={() => handleDeleteSectorRoute(sec.id)}
                            aria-label={`Remover setor ${sec.sectorName}`}
                            className="rounded-lg p-1 text-slate-400 hover:text-rose-600 dark:hover:text-rose-400 transition cursor-pointer"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                )}

                {/* Add New Optional Sector Form */}
                <form
                  onSubmit={handleAddSectorRoute}
                  data-testid="flow-sector-add-form"
                  className="grid grid-cols-1 sm:grid-cols-12 gap-2 items-end pt-1"
                >
                  <label className="sm:col-span-3 block text-[11px] font-semibold text-slate-700 dark:text-slate-200">
                    Novo setor
                    <input
                      type="text"
                      value={sectorName}
                      onChange={(e) => {
                        setSectorName(e.target.value);
                        setSectorError('');
                      }}
                      data-testid="flow-sector-name-input"
                      placeholder="Ex: Fiscal, DP/RH, Jurídico"
                      className="mt-1 w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0B1120] px-2.5 py-1.5 text-xs text-slate-900 dark:text-slate-100 focus:border-teal-500 focus:outline-none"
                    />
                  </label>

                  <label className="sm:col-span-4 block text-[11px] font-semibold text-slate-700 dark:text-slate-200">
                    Palavras-chave (opcional, vírgula)
                    <input
                      type="text"
                      value={sectorKeywords}
                      onChange={(e) => setSectorKeywords(e.target.value)}
                      data-testid="flow-sector-keywords-input"
                      placeholder="darf, nota fiscal, imposto"
                      className="mt-1 w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0B1120] px-2.5 py-1.5 text-xs text-slate-900 dark:text-slate-100 focus:border-teal-500 focus:outline-none"
                    />
                  </label>

                  <label className="sm:col-span-3 block text-[11px] font-semibold text-slate-700 dark:text-slate-200">
                    Destino do setor
                    <select
                      value={sectorTargetLineId}
                      onChange={(e) => setSectorTargetLineId(e.target.value)}
                      data-testid="flow-sector-target-select"
                      className="mt-1 w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0B1120] px-2 py-1.5 text-xs text-slate-900 dark:text-slate-100 focus:border-teal-500 focus:outline-none cursor-pointer"
                    >
                      <option value="">Mesmo WhatsApp</option>
                      {lines.map((line) => (
                        <option key={line.id} value={line.id}>
                          {line.label}
                        </option>
                      ))}
                    </select>
                  </label>

                  <div className="sm:col-span-2">
                    <button
                      type="submit"
                      data-testid="flow-sector-add-btn"
                      className="w-full inline-flex items-center justify-center gap-1 rounded-lg bg-slate-900 dark:bg-teal-500 px-3 py-1.5 text-xs font-extrabold text-white dark:text-slate-950 hover:bg-slate-800 dark:hover:bg-teal-400 transition cursor-pointer whitespace-nowrap"
                    >
                      <Plus className="h-3.5 w-3.5" />
                      <span>Adicionar</span>
                    </button>
                  </div>
                </form>

                {sectorError && (
                  <p className="text-xs font-semibold text-rose-600 dark:text-rose-300" role="alert">
                    {sectorError}
                  </p>
                )}
              </div>
            )}

            {/* Mode 3: Optional 2-WhatsApp Sharing Sequence */}
            {effectiveRoutingMode === 'multi_whatsapp' && (
              <div className="space-y-2.5">
                <div className="grid grid-cols-1 lg:grid-cols-11 gap-2.5 items-center">
                  <div className="lg:col-span-5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0E1729] px-3 py-2 text-xs">
                    <div className="text-[11px] font-bold text-sky-700 dark:text-sky-300">
                      1. WhatsApp do 1º Atendimento
                    </div>
                    <div className="mt-0.5 font-semibold text-slate-900 dark:text-slate-100 truncate">
                      {lines.find((l) => l.id === selectedFlow.entryWhatsappLineId)?.label ||
                        'Qualquer WhatsApp conectado'}
                    </div>
                  </div>

                  <div className="lg:col-span-1 flex items-center justify-center text-teal-600 dark:text-teal-400">
                    <ArrowRight className="h-4 w-4 shrink-0" aria-hidden="true" />
                  </div>

                  <label className="lg:col-span-5 block">
                    <span className="flex items-center gap-1.5 text-[11px] font-bold text-teal-700 dark:text-teal-300 mb-1">
                      <Headphones className="h-3.5 w-3.5 text-teal-600 dark:text-teal-400" aria-hidden="true" />
                      <span>2. Encaminhar para qual WhatsApp (opcional)?</span>
                    </span>
                    <select
                      value={selectedFlow.defaultHandoffWhatsappLineId || ''}
                      data-testid="multi-wa-handoff-select"
                      onChange={(e) =>
                        onUpdateFlowRouting({ defaultHandoffWhatsappLineId: e.target.value })
                      }
                      className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0E1729] px-3 py-2 text-xs font-semibold text-slate-900 dark:text-slate-100 focus:border-teal-500 focus:outline-none cursor-pointer"
                    >
                      <option value="">Não encaminhar (manter no mesmo WhatsApp)</option>
                      {lines.map((line) => (
                        <option key={line.id} value={line.id}>
                          {line.active ? '● ' : '○ '}
                          {line.label}
                          {line.phoneNumber
                            ? ` (${formatWhatsappPhoneDisplay(line.phoneNumber)})`
                            : ''}
                          {line.department ? ` · ${line.department}` : ''}
                        </option>
                      ))}
                    </select>
                  </label>
                </div>

                <div className="flex justify-end">
                  <button
                    type="button"
                    onClick={onInstallMultiWhatsappRecipe}
                    data-testid="multi-wa-install-recipe-btn"
                    className="inline-flex items-center gap-1.5 rounded-lg border border-teal-300 dark:border-teal-500/40 bg-teal-50/60 dark:bg-[#0F242A] px-2.5 py-1 text-[11px] font-bold text-teal-700 dark:text-teal-300 hover:bg-teal-100 dark:hover:bg-teal-500/20 transition cursor-pointer"
                  >
                    <Sparkles className="h-3 w-3" aria-hidden="true" />
                    <span>Aplicar receita pronta de 2 WhatsApps</span>
                  </button>
                </div>
              </div>
            )}
          </div>
        )}
      </div>

      {/* Collapsible Multi-WhatsApp Manager Drawer */}
      {managerOpen && (
        <div
          className="p-4 sm:p-5 border-t border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#0B1120]/85 space-y-4"
          data-testid="multi-wa-manager-drawer"
        >
          <div className="space-y-2">
            <h4 className="text-xs font-extrabold text-slate-900 dark:text-slate-100">
              WhatsApps cadastrados no CRM ({lines.length})
            </h4>
            <div className="divide-y divide-slate-200/80 dark:divide-slate-800 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0E1729]">
              {lines.map((line) => {
                const roleMeta = WHATSAPP_LINE_ROLE_LABELS[line.role];
                return (
                  <div
                    key={line.id}
                    data-testid={`multi-wa-line-row-${line.id}`}
                    className="px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2.5"
                  >
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2 text-xs">
                        <span className="font-extrabold text-slate-900 dark:text-slate-100 truncate">
                          {line.label}
                        </span>
                        <span className="text-slate-400" aria-hidden="true">·</span>
                        <span className="font-mono-num text-teal-700 dark:text-teal-300 font-semibold">
                          {line.phoneNumber
                            ? formatWhatsappPhoneDisplay(line.phoneNumber)
                            : 'Aguardando login QR'}
                        </span>
                      </div>
                      <div className="text-[11px] text-slate-600 dark:text-slate-400 mt-0.5">
                        {WHATSAPP_LINE_CATEGORY_LABELS[inferWhatsappLineCategory(line)].label} ·{' '}
                        {roleMeta.label}
                        {line.department ? ` · Setor: ${line.department}` : ''}
                        {!line.active ? ' · Pausado' : ''}
                      </div>
                    </div>

                    <div className="flex items-center gap-1.5 shrink-0">
                      <button
                        type="button"
                        onClick={() => handleToggleActive(line.id)}
                        className={`inline-flex items-center gap-1 rounded-lg border px-2.5 py-1 text-[11px] font-bold transition cursor-pointer whitespace-nowrap ${
                          line.active
                            ? 'border-teal-300 dark:border-teal-500/50 bg-teal-50 dark:bg-teal-500/16 text-teal-700 dark:text-teal-300'
                            : 'border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0B1120] text-slate-600 dark:text-slate-400'
                        }`}
                      >
                        <Power className="h-3 w-3" aria-hidden="true" />
                        <span>{line.active ? 'Ativo' : 'Pausado'}</span>
                      </button>

                      {lines.length > 1 && !line.isPrimary && (
                        <button
                          type="button"
                          onClick={() => handleDeleteLine(line.id)}
                          aria-label={`Remover ${line.label}`}
                          title="Remover WhatsApp"
                          className="rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0B1120] p-1.5 text-slate-600 dark:text-slate-400 hover:border-rose-500/50 hover:text-rose-500 transition cursor-pointer"
                        >
                          <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          <form
            onSubmit={handleAddLine}
            data-testid="multi-wa-add-form"
            className="pt-3 border-t border-slate-200/80 dark:border-slate-800/80 space-y-3"
          >
            <div className="text-xs font-extrabold text-slate-900 dark:text-slate-100">
              Cadastrar novo WhatsApp no CRM
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-12 gap-2.5 items-end">
              <label className="lg:col-span-3 block text-[11px] font-semibold text-slate-700 dark:text-slate-200">
                Nome / Identificação
                <input
                  type="text"
                  value={newLabel}
                  onChange={(e) => {
                    setNewLabel(e.target.value);
                    setFormError('');
                  }}
                  data-testid="multi-wa-new-label-input"
                  placeholder="Ex: WhatsApp 4 · Fiscal"
                  className="mt-1 w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0E1729] px-3 py-2 text-xs text-slate-900 dark:text-slate-100 focus:border-teal-500 focus:outline-none"
                />
              </label>

              <label className="lg:col-span-3 block text-[11px] font-semibold text-slate-700 dark:text-slate-200">
                Número com DDD
                <input
                  type="tel"
                  value={newPhone}
                  onChange={(e) => {
                    setNewPhone(e.target.value);
                    setFormError('');
                  }}
                  data-testid="multi-wa-new-phone-input"
                  placeholder="Ex: (11) 98888-7777"
                  className="mt-1 w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0E1729] px-3 py-2 text-xs font-mono-num text-slate-900 dark:text-slate-100 focus:border-teal-500 focus:outline-none"
                />
              </label>

              <label className="lg:col-span-2 block text-[11px] font-semibold text-slate-700 dark:text-slate-200">
                Categoria
                <select
                  value={newCategory}
                  onChange={(e) => setNewCategory(e.target.value as CrmWhatsappLineCategory)}
                  data-testid="multi-wa-new-category-select"
                  className="mt-1 w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0E1729] px-2.5 py-2 text-xs text-slate-900 dark:text-slate-100 focus:border-teal-500 focus:outline-none cursor-pointer"
                >
                  <option value="atendimento">Atendimento</option>
                  <option value="suporte_financeiro">Suporte/Financeiro</option>
                </select>
              </label>

              <label className="lg:col-span-2 block text-[11px] font-semibold text-slate-700 dark:text-slate-200">
                Setor (Opcional)
                <input
                  type="text"
                  value={newDepartment}
                  onChange={(e) => setNewDepartment(e.target.value)}
                  data-testid="multi-wa-new-dept-input"
                  placeholder="Ex: Fiscal"
                  className="mt-1 w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0E1729] px-3 py-2 text-xs text-slate-900 dark:text-slate-100 focus:border-teal-500 focus:outline-none"
                />
              </label>

              <div className="lg:col-span-2">
                <button
                  type="submit"
                  data-testid="multi-wa-add-submit-btn"
                  className="w-full inline-flex items-center justify-center gap-1.5 rounded-xl apex-btn-primary px-3 py-2 text-xs font-extrabold transition cursor-pointer whitespace-nowrap"
                >
                  <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Adicionar</span>
                </button>
              </div>
            </div>

            {formError && (
              <p className="text-xs font-semibold text-rose-600 dark:text-rose-300" role="alert">
                {formError}
              </p>
            )}
          </form>
        </div>
      )}
    </section>
  );
};
