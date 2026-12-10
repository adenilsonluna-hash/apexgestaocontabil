import React, { useEffect, useRef, useState } from 'react';
import {
  Activity,
  ArrowDown,
  ArrowUp,
  Bot,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  ClipboardList,
  Copy,
  GitBranch,
  GripVertical,
  Headphones,
  Image as ImageIcon,
  KanbanSquare,
  ListOrdered,
  Loader2,
  MessageSquare,
  Plus,
  Power,
  Rocket,
  Send,
  SlidersHorizontal,
  Timer,
  Trash2,
  Zap,
} from 'lucide-react';
import type {
  CrmApexState,
  CrmAutoResponderMatchMode,
  CrmFlowStep,
  CrmFlowStepType,
  CrmFlowTriggerType,
  CrmLeadFlow,
} from '../../types/crmApex';
import { getFlowStepTypeMeta } from '../../utils/crmFlowEngine';
import { getNichePreset } from '../../utils/crmNiches';
import { parseKeywordsInput } from '../../utils/crmAutoResponder';
import {
  FLOW_BLOCK_CATEGORIES,
  getFlowBlockCategoryForStepType,
  summarizeFlowStepForCanvas,
  type CrmFlowBlockCategoryId,
} from '../../utils/crmFlowCanvas';
import {
  formatWhatsappPhoneDisplay,
  normalizeWhatsappLines,
  resolveHandoffWhatsappLine,
} from '../../utils/crmWhatsappMulti';
import type { CrmFlowNodeTestLog } from '../../utils/crmFlowNodeTest';
import { CrmFlowNodeTestPanel } from './CrmFlowNodeTestPanel';

const STEP_ICONS: Record<
  CrmFlowStepType,
  React.FC<{ className?: string; style?: React.CSSProperties }>
> = {
  mensagem: MessageSquare,
  menu_opcoes: ListOrdered,
  coleta_dados: ClipboardList,
  condicao: GitBranch,
  midia: ImageIcon,
  temporizador: Timer,
  resposta_ia: Bot,
  acao_crm: KanbanSquare,
  transferir_humano: Headphones,
};

const CATEGORY_ICONS: Record<
  CrmFlowBlockCategoryId,
  React.FC<{ className?: string }>
> = {
  mensagem: MessageSquare,
  pergunta: ClipboardList,
  condicao: GitBranch,
  acao: Zap,
};

const TRIGGER_META: Record<CrmFlowTriggerType, { label: string }> = {
  qualquer_mensagem: { label: 'Qualquer mensagem recebida' },
  palavras_chave: { label: 'Palavras-chave específicas' },
  fora_horario: { label: 'Fora do horário comercial' },
};

const DRAG_EXISTING_MIME = 'application/x-apex-step-index';
const DRAG_PALETTE_MIME = 'application/x-apex-new-step';

const QUICK_INSERT_STEP_TYPES: CrmFlowStepType[] = [
  'mensagem',
  'menu_opcoes',
  'coleta_dados',
  'resposta_ia',
  'condicao',
  'acao_crm',
  'transferir_humano',
];

interface CrmFlowCanvasWorkspaceProps {
  crmState: CrmApexState;
  flows: CrmLeadFlow[];
  selectedFlow: CrmLeadFlow;
  selectedStep: CrmFlowStep | null;
  whatsappConnected: boolean;
  lastAutoSaveTime: string;
  simVisitedIds: string[];
  stagesById: Map<string, { id: string; name: string }>;
  nodeTestPhone: string;
  nodeTestOpenStepId: string | null;
  nodeTestSendingStepId: string | null;
  nodeTestErrorByStepId: Record<string, string>;
  nodeTestLogsByStepId: Record<string, CrmFlowNodeTestLog[]>;
  onSelectFlow: (flowId: string) => void;
  onSelectStep: (stepId: string) => void;
  onUpdateSelectedFlow: (updater: (flow: CrmLeadFlow) => CrmLeadFlow) => void;
  onAddStep: (type: CrmFlowStepType, insertAtIndex?: number) => void;
  onMoveStepByDrag: (fromIndex: number, targetInsertionIndex: number) => void;
  onReorderStep: (stepId: string, direction: 'up' | 'down') => void;
  onDuplicateStep: (stepId: string) => void;
  onDeleteStep: (stepId: string) => void;
  onToggleFlowEnabled: () => void;
  onCreateBlankFlow: () => void;
  onDuplicateFlow: () => void;
  onDeleteFlow: () => void;
  onOpenPublishModal: () => void;
  onOpenSimulator: () => void;
  onOpenWhatsappConnect: () => void;
  onChangeNodeTestPhone: (phone: string) => void;
  onClearNodeTestError: (stepId?: string) => void;
  onTestStepNow: (step: CrmFlowStep, overridePhone?: string) => void;
  onCloseNodeTestComposer: () => void;
  onClearNodeTestLogs: (stepId: string) => void;
}

export const CrmFlowCanvasWorkspace: React.FC<CrmFlowCanvasWorkspaceProps> = ({
  crmState,
  flows,
  selectedFlow,
  selectedStep,
  whatsappConnected,
  lastAutoSaveTime,
  simVisitedIds,
  stagesById,
  nodeTestPhone,
  nodeTestOpenStepId,
  nodeTestSendingStepId,
  nodeTestErrorByStepId,
  nodeTestLogsByStepId,
  onSelectFlow,
  onSelectStep,
  onUpdateSelectedFlow,
  onAddStep,
  onMoveStepByDrag,
  onReorderStep,
  onDuplicateStep,
  onDeleteStep,
  onToggleFlowEnabled,
  onCreateBlankFlow,
  onDuplicateFlow,
  onDeleteFlow,
  onOpenPublishModal,
  onOpenSimulator,
  onOpenWhatsappConnect,
  onChangeNodeTestPhone,
  onClearNodeTestError,
  onTestStepNow,
  onCloseNodeTestComposer,
  onClearNodeTestLogs,
}) => {
  // Collapse state for advanced details (collapsed by default for a clean minimalist canvas)
  const [advancedExpanded, setAdvancedExpanded] = useState<boolean>(false);
  const [triggerExpanded, setTriggerExpanded] = useState<boolean>(false);
  const [expandedNodeIds, setExpandedNodeIds] = useState<Record<string, boolean>>({});
  const [quickInsertSlot, setQuickInsertSlot] = useState<number | null>(null);

  useEffect(() => {
    setQuickInsertSlot(null);
  }, [selectedFlow.id]);

  // Categorized block palette state
  const [activePaletteCategory, setActivePaletteCategory] =
    useState<CrmFlowBlockCategoryId>('mensagem');

  // Drag-and-drop visual state + synchronous refs (prevents synthetic/rapid drag races)
  const [draggingFromIndex, setDraggingFromIndex] = useState<number | null>(null);
  const [draggingNewStepType, setDraggingNewStepType] =
    useState<CrmFlowStepType | null>(null);
  const [activeDropSlot, setActiveDropSlot] = useState<number | null>(null);
  const draggingFromIndexRef = useRef<number | null>(null);
  const draggingNewStepTypeRef = useRef<CrmFlowStepType | null>(null);
  const isDraggingAnything =
    draggingFromIndex !== null || draggingNewStepType !== null;

  const activeCategoryMeta =
    FLOW_BLOCK_CATEGORIES.find((c) => c.id === activePaletteCategory) ||
    FLOW_BLOCK_CATEGORIES[0];

  const clearDragState = () => {
    draggingFromIndexRef.current = null;
    draggingNewStepTypeRef.current = null;
    setDraggingFromIndex(null);
    setDraggingNewStepType(null);
    setActiveDropSlot(null);
  };

  const resolveDraggedNewType = (e: React.DragEvent): CrmFlowStepType | null => {
    const fromData = e.dataTransfer?.getData(DRAG_PALETTE_MIME) as CrmFlowStepType;
    return fromData || draggingNewStepTypeRef.current || draggingNewStepType || null;
  };

  const resolveDraggedExistingIndex = (e: React.DragEvent): number | null => {
    const fromRaw = e.dataTransfer?.getData(DRAG_EXISTING_MIME);
    if (fromRaw !== undefined && fromRaw !== '') {
      const parsed = Number.parseInt(fromRaw, 10);
      if (!Number.isNaN(parsed)) return parsed;
    }
    if (draggingFromIndexRef.current !== null) return draggingFromIndexRef.current;
    return draggingFromIndex;
  };

  const handleDropAtSlot = (e: React.DragEvent, slotIndex: number) => {
    e.preventDefault();
    e.stopPropagation();

    const newTypeRaw = resolveDraggedNewType(e);
    if (newTypeRaw) {
      onAddStep(newTypeRaw, slotIndex);
      clearDragState();
      return;
    }

    const parsedFrom = resolveDraggedExistingIndex(e);
    if (parsedFrom !== null && !Number.isNaN(parsedFrom)) {
      onMoveStepByDrag(parsedFrom, slotIndex);
    }
    clearDragState();
  };

  const computeCardDropSlot = (
    e: React.DragEvent,
    cardIndex: number,
  ): number => {
    const fromIndex = resolveDraggedExistingIndex(e);
    if (fromIndex !== null && fromIndex !== cardIndex) {
      // Intuitive reorder: dragging down places AFTER target card; dragging up places BEFORE target card
      return fromIndex < cardIndex ? cardIndex + 1 : cardIndex;
    }
    const rect = e.currentTarget.getBoundingClientRect();
    return e.clientY - rect.top < rect.height / 2 ? cardIndex : cardIndex + 1;
  };

  const toggleNodeExpanded = (stepId: string) => {
    setExpandedNodeIds((prev) => ({ ...prev, [stepId]: !prev[stepId] }));
  };

  const showTriggerBody = advancedExpanded || triggerExpanded;
  const initialStageName =
    stagesById.get(selectedFlow.initialStageId)?.name || 'Funil Kanban';

  return (
    <div className="space-y-3" data-testid="flow-canvas-workspace">
      {/* Minimalist Top Flow Control Bar */}
      <div
        className="apex-crm-card rounded-2xl px-4 py-2.5 flex flex-wrap items-center justify-between gap-2.5"
        data-testid="flow-canvas-toolbar"
      >
        <div className="flex flex-wrap items-center gap-2.5 min-w-0">
          <GitBranch className="h-4 w-4 text-teal-600 dark:text-teal-400 shrink-0" />
          <select
            value={selectedFlow.id}
            data-testid="flow-switcher-select"
            onChange={(e) => onSelectFlow(e.target.value)}
            aria-label="Selecionar fluxo de atendimento"
            className="rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0B1120] pl-3 pr-7 py-1.5 text-xs font-bold text-slate-900 dark:text-slate-100 focus:border-teal-500 dark:focus:border-teal-400 focus:outline-none cursor-pointer max-w-[300px]"
          >
            {flows.map((f) => (
              <option key={f.id} value={f.id}>
                {f.enabled ? '● ' : '○ '}
                {f.name} ({getNichePreset(f.nicheId).shortLabel})
              </option>
            ))}
          </select>

          <div className="hidden sm:flex items-center gap-1.5 text-[11px] text-slate-600 dark:text-slate-400 font-mono-num">
            <span>{selectedFlow.steps.length} nós</span>
            <span className="text-slate-500 dark:text-slate-400">·</span>
            <span className="text-teal-700 dark:text-teal-300">
              {selectedFlow.publishStatus === 'publicado'
                ? `v${selectedFlow.publishedVersion || 1}`
                : 'Rascunho'}
            </span>
            <span className="text-slate-500 dark:text-slate-400">·</span>
            <span>Salvo {lastAutoSaveTime}</span>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-1.5 shrink-0">
          <button
            type="button"
            onClick={() => setAdvancedExpanded((v) => !v)}
            aria-expanded={advancedExpanded}
            data-testid="flow-canvas-advanced-toggle"
            className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-1.5 text-xs font-bold transition cursor-pointer whitespace-nowrap ${
              advancedExpanded
                ? 'border-[#38BDF8]/60 bg-slate-100/90 dark:bg-[#111F36] text-sky-700 dark:text-[#BAE6FD]'
                : 'border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0E1729] text-slate-600 dark:text-slate-300 hover:border-[#38BDF8] hover:text-white'
            }`}
          >
            <SlidersHorizontal className="h-3.5 w-3.5" />
            <span>Detalhes Avançados</span>
            {advancedExpanded ? (
              <ChevronUp className="h-3 w-3" />
            ) : (
              <ChevronDown className="h-3 w-3" />
            )}
          </button>

          <button
            type="button"
            onClick={onToggleFlowEnabled}
            data-testid="flow-toggle-enabled"
            className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-1.5 text-xs font-extrabold transition cursor-pointer whitespace-nowrap ${
              selectedFlow.enabled
                ? 'border-teal-300 dark:border-teal-500/50 bg-teal-50 dark:bg-teal-500/16 text-teal-700 dark:text-teal-300'
                : 'border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0E1729] text-slate-600 dark:text-slate-300'
            }`}
          >
            <Power className="h-3.5 w-3.5" />
            <span>{selectedFlow.enabled ? 'Ativo' : 'Pausado'}</span>
          </button>

          <button
            type="button"
            onClick={onCreateBlankFlow}
            data-testid="flow-new-btn"
            className="inline-flex items-center gap-1 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0E1729] px-2.5 py-1.5 text-xs font-bold text-slate-800 dark:text-slate-100 hover:border-teal-500 dark:hover:border-teal-400 transition cursor-pointer whitespace-nowrap"
          >
            <Plus className="h-3.5 w-3.5 text-teal-600 dark:text-teal-400" />
            <span>Novo</span>
          </button>

          <button
            type="button"
            onClick={onDuplicateFlow}
            title="Duplicar fluxo"
            aria-label="Duplicar fluxo"
            className="rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0E1729] p-1.5 text-slate-700 dark:text-slate-200 hover:border-teal-500 dark:hover:border-teal-400 hover:text-white transition cursor-pointer"
          >
            <Copy className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={onDeleteFlow}
            title="Excluir fluxo"
            aria-label="Excluir fluxo"
            className="rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0E1729] p-1.5 text-slate-700 dark:text-slate-200 hover:border-rose-500/50 hover:text-rose-300 transition cursor-pointer"
          >
            <Trash2 className="h-3.5 w-3.5" />
          </button>

          <button
            type="button"
            onClick={onOpenSimulator}
            data-testid="flow-open-simulation-btn"
            className="inline-flex items-center gap-1.5 rounded-xl border border-teal-300 dark:border-teal-500/45 bg-teal-50/60 dark:bg-[#0F242A] px-3 py-1.5 text-xs font-extrabold text-teal-700 dark:text-teal-300 hover:bg-teal-100 dark:hover:bg-teal-500/20 transition cursor-pointer whitespace-nowrap"
          >
            <Activity className="h-3.5 w-3.5" />
            <span>Simular</span>
          </button>

          <button
            type="button"
            onClick={onOpenPublishModal}
            data-testid="flow-safe-publish-btn"
            className="inline-flex items-center gap-1.5 rounded-xl apex-btn-primary px-3.5 py-1.5 text-xs font-extrabold transition cursor-pointer whitespace-nowrap"
          >
            <Rocket className="h-3.5 w-3.5" />
            <span>Publicar</span>
          </button>
        </div>
      </div>

      {/* Categorized Draggable Block Palette (Mensagem, Pergunta, Condição, Ação) */}
      <div
        className="apex-crm-card rounded-2xl p-3 space-y-2.5"
        data-testid="flow-block-palette"
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div
            className="inline-flex flex-wrap items-center gap-1 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#0B1120] p-1"
            role="tablist"
            aria-label="Categorias de blocos do fluxo"
          >
            {FLOW_BLOCK_CATEGORIES.map((category) => {
              const CatIcon = CATEGORY_ICONS[category.id];
              const isSelected = activePaletteCategory === category.id;
              return (
                <button
                  key={category.id}
                  type="button"
                  role="tab"
                  aria-selected={isSelected}
                  onClick={() => setActivePaletteCategory(category.id)}
                  data-testid={`palette-cat-${category.id}`}
                  className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-extrabold transition cursor-pointer whitespace-nowrap ${
                    isSelected
                      ? 'bg-slate-100/90 dark:bg-[#111F36] text-slate-900 dark:text-slate-100 border border-[#2D5E86]'
                      : 'text-slate-600 dark:text-slate-400 hover:text-white border border-transparent'
                  }`}
                >
                  <CatIcon className="h-3.5 w-3.5" />
                  <span>{category.label}</span>
                  <span className="text-[10px] font-mono-num opacity-70">
                    {category.stepTypes.length}
                  </span>
                </button>
              );
            })}
          </div>

          <span className="text-[11px] text-slate-500 dark:text-slate-400">
            Arraste um bloco para o canvas ou clique para adicionar
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {activeCategoryMeta.stepTypes.map((stepType) => {
            const meta = getFlowStepTypeMeta(stepType);
            const IconComp = STEP_ICONS[stepType];
            return (
              <button
                key={stepType}
                type="button"
                draggable
                onDragStart={(e) => {
                  draggingNewStepTypeRef.current = stepType;
                  draggingFromIndexRef.current = null;
                  setDraggingNewStepType(stepType);
                  setDraggingFromIndex(null);
                  e.dataTransfer.effectAllowed = 'copy';
                  e.dataTransfer.setData(DRAG_PALETTE_MIME, stepType);
                  e.dataTransfer.setData('text/plain', stepType);
                }}
                onDragEnd={clearDragState}
                onClick={() => onAddStep(stepType)}
                data-testid={`flow-add-step-${stepType}`}
                className="group inline-flex items-center gap-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0B1120] px-3 py-2 text-xs font-bold text-slate-800 dark:text-slate-100 hover:border-teal-500 dark:hover:border-teal-400 hover:text-white transition cursor-grab active:cursor-grabbing whitespace-nowrap"
                title={`${meta.description} (Clique ou arraste para o canvas)`}
              >
                <GripVertical className="h-3.5 w-3.5 text-[#547696] group-hover:text-[#9AB8D3] shrink-0" />
                <IconComp
                  className="h-3.5 w-3.5 shrink-0"
                  style={{ color: meta.accentHex }}
                />
                <span>{meta.shortLabel}</span>
                <Plus className="h-3 w-3 text-teal-700 dark:text-teal-300 opacity-75 group-hover:opacity-100" />
              </button>
            );
          })}
        </div>
      </div>

      {/* Collapsible Global Test Phone Strip (only shown when Detalhes Avançados is expanded) */}
      {advancedExpanded && (
        <div
          className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#0B1120]/90 px-4 py-2.5 flex flex-wrap items-center justify-between gap-2.5"
          data-testid="flow-node-test-phone-bar"
        >
          <div className="flex items-center gap-2 min-w-0">
            <Send className="h-3.5 w-3.5 text-teal-600 dark:text-teal-400 shrink-0" />
            <label
              htmlFor="crm-flow-global-test-phone"
              className="text-xs font-bold text-slate-800 dark:text-slate-100 whitespace-nowrap"
            >
              Número de teste (WhatsApp):
            </label>
          </div>
          <div className="flex flex-wrap items-center gap-2 flex-1 justify-end min-w-[220px]">
            <input
              id="crm-flow-global-test-phone"
              type="tel"
              value={nodeTestPhone}
              onChange={(e) => {
                onChangeNodeTestPhone(e.target.value);
                onClearNodeTestError();
              }}
              placeholder="Ex: (11) 99999-8888"
              data-testid="flow-global-test-phone-input"
              className="w-full sm:w-48 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0B1120] px-2.5 py-1.5 text-xs text-slate-900 dark:text-slate-100 font-mono-num focus:border-teal-500 dark:focus:border-teal-400 focus:outline-none"
            />
            {crmState.contacts.some((c) => Boolean(c.phone?.trim())) && (
              <select
                value=""
                onChange={(e) => {
                  if (e.target.value) {
                    onChangeNodeTestPhone(e.target.value);
                    onClearNodeTestError();
                  }
                }}
                aria-label="Preencher número de teste a partir de um contato do CRM"
                className="rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0B1120] px-2 py-1.5 text-[11px] text-slate-700 dark:text-slate-200 focus:border-teal-500 dark:focus:border-teal-400 focus:outline-none cursor-pointer max-w-[180px]"
              >
                <option value="">Contato salvo...</option>
                {crmState.contacts
                  .filter((c) => Boolean(c.phone?.trim()))
                  .slice(0, 12)
                  .map((c) => (
                    <option key={c.id} value={c.phone}>
                      {c.name} ({c.phone})
                    </option>
                  ))}
              </select>
            )}
          </div>
        </div>
      )}

      {/* Minimalist Dot-Grid Visual Canvas */}
      <div
        className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#0B1120] px-4 py-6 sm:px-6 overflow-hidden"
        style={{
          backgroundImage:
            'radial-gradient(rgba(148, 163, 184, 0.14) 1px, transparent 1px)',
          backgroundSize: '20px 20px',
        }}
        data-testid="flow-visual-canvas"
      >
        <div className="max-w-2xl mx-auto">
          {/* Minimalist Entry Trigger Node (00) */}
          <div
            className="rounded-2xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0B1120]/95 overflow-hidden"
            data-testid="flow-trigger-card"
          >
            <div className="px-4 py-3 flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2.5 min-w-0">
                <span className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-lg bg-teal-50 dark:bg-teal-500/16 border border-teal-200 dark:border-teal-500/35 text-[11px] font-extrabold text-teal-700 dark:text-teal-300 font-mono-num">
                  00
                </span>
                <div className="min-w-0">
                  <div className="text-xs font-extrabold text-slate-900 dark:text-slate-100 truncate">
                    {selectedFlow.name}
                  </div>
                  <div className="text-[11px] text-slate-600 dark:text-slate-400 truncate">
                    Gatilho: {TRIGGER_META[selectedFlow.triggerType].label}
                    {selectedFlow.autoCreateDeal
                      ? ` · Kanban (${initialStageName})`
                      : ''}
                  </div>
                </div>
              </div>

              <div className="flex items-center gap-2 shrink-0">
                {!whatsappConnected && advancedExpanded && (
                  <button
                    type="button"
                    onClick={onOpenWhatsappConnect}
                    className="text-[11px] font-bold text-sky-600 dark:text-sky-400 hover:text-[#6EE7B7] cursor-pointer"
                  >
                    Conectar WhatsApp
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setTriggerExpanded((v) => !v)}
                  aria-expanded={showTriggerBody}
                  data-testid="flow-trigger-expand-btn"
                  className="inline-flex items-center gap-1 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0B1120] px-2.5 py-1 text-[11px] font-bold text-slate-600 dark:text-slate-300 hover:border-[#38BDF8] hover:text-white cursor-pointer"
                >
                  <span>{showTriggerBody ? 'Recolher' : 'Configurar'}</span>
                  {showTriggerBody ? (
                    <ChevronUp className="h-3 w-3" />
                  ) : (
                    <ChevronDown className="h-3 w-3" />
                  )}
                </button>
              </div>
            </div>

            {showTriggerBody && (
              <div className="p-4 space-y-3 border-t border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#0B1120]">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <label className="block text-xs font-semibold text-slate-700 dark:text-slate-200">
                    Nome do Fluxo
                    <input
                      type="text"
                      value={selectedFlow.name}
                      data-testid="flow-name-input"
                      onChange={(e) =>
                        onUpdateSelectedFlow((f) => ({ ...f, name: e.target.value }))
                      }
                      className="mt-1 w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0B1120] px-3 py-1.5 text-xs text-slate-900 dark:text-slate-100 focus:border-teal-500 dark:focus:border-teal-400 focus:outline-none"
                    />
                  </label>

                  <label className="block text-xs font-semibold text-slate-700 dark:text-slate-200">
                    Quando iniciar este fluxo?
                    <select
                      value={selectedFlow.triggerType}
                      data-testid="flow-trigger-type-select"
                      onChange={(e) =>
                        onUpdateSelectedFlow((f) => ({
                          ...f,
                          triggerType: e.target.value as CrmFlowTriggerType,
                        }))
                      }
                      className="mt-1 w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0B1120] px-3 py-1.5 text-xs text-slate-900 dark:text-slate-100 focus:border-teal-500 dark:focus:border-teal-400 focus:outline-none cursor-pointer"
                    >
                      {(Object.keys(TRIGGER_META) as CrmFlowTriggerType[]).map(
                        (key) => (
                          <option key={key} value={key}>
                            {TRIGGER_META[key].label}
                          </option>
                        ),
                      )}
                    </select>
                  </label>
                </div>

                {selectedFlow.triggerType === 'palavras_chave' && (
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                    <label className="sm:col-span-2 block text-xs font-semibold text-slate-700 dark:text-slate-200">
                      Palavras-chave gatilho (separadas por vírgula)
                      <input
                        type="text"
                        value={selectedFlow.triggerKeywords.join(', ')}
                        data-testid="flow-trigger-keywords-input"
                        onChange={(e) =>
                          onUpdateSelectedFlow((f) => ({
                            ...f,
                            triggerKeywords: parseKeywordsInput(e.target.value),
                          }))
                        }
                        placeholder="Ex: orçamento, preço, agendar, consulta"
                        className="mt-1 w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0B1120] px-3 py-1.5 text-xs text-slate-900 dark:text-slate-100 focus:border-teal-500 dark:focus:border-teal-400 focus:outline-none"
                      />
                    </label>
                    <label className="block text-xs font-semibold text-slate-700 dark:text-slate-200">
                      Correspondência
                      <select
                        value={selectedFlow.matchMode}
                        onChange={(e) =>
                          onUpdateSelectedFlow((f) => ({
                            ...f,
                            matchMode: e.target.value as CrmAutoResponderMatchMode,
                          }))
                        }
                        className="mt-1 w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0B1120] px-3 py-1.5 text-xs text-slate-900 dark:text-slate-100 focus:border-teal-500 dark:focus:border-teal-400 focus:outline-none cursor-pointer"
                      >
                        <option value="any">Qualquer palavra</option>
                        <option value="all">Todas</option>
                        <option value="exact">Exata</option>
                      </select>
                    </label>
                  </div>
                )}

                <div className="flex flex-wrap items-center justify-between gap-3 pt-1.5 border-t border-slate-200/80 dark:border-slate-800/80">
                  <label className="inline-flex items-center gap-2 text-xs font-semibold text-slate-700 dark:text-slate-200 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={selectedFlow.autoCreateDeal}
                      onChange={(e) =>
                        onUpdateSelectedFlow((f) => ({
                          ...f,
                          autoCreateDeal: e.target.checked,
                        }))
                      }
                      className="accent-[#10B981]"
                    />
                    <span>Criar/Atualizar card automático no Funil Kanban</span>
                  </label>

                  {selectedFlow.autoCreateDeal && (
                    <div className="flex items-center gap-2 text-xs">
                      <span className="text-slate-600 dark:text-slate-300">Etapa inicial:</span>
                      <select
                        value={selectedFlow.initialStageId}
                        onChange={(e) =>
                          onUpdateSelectedFlow((f) => ({
                            ...f,
                            initialStageId: e.target.value,
                          }))
                        }
                        className="rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0B1120] px-2.5 py-1 text-xs text-slate-900 dark:text-slate-100 focus:border-teal-500 dark:focus:border-teal-400 focus:outline-none cursor-pointer"
                      >
                        {crmState.stages.map((st) => (
                          <option key={st.id} value={st.id}>
                            {st.name}
                          </option>
                        ))}
                      </select>
                    </div>
                  )}
                </div>
              </div>
            )}
          </div>

          {/* Draggable Step Nodes + Insertion Drop Zones */}
          <div data-testid="flow-steps-list">
            {selectedFlow.steps.map((step, index) => {
              const meta = getFlowStepTypeMeta(step.type);
              const categoryMeta = getFlowBlockCategoryForStepType(step.type);
              const StepIcon = STEP_ICONS[step.type];
              const isSelected = selectedStep?.id === step.id;
              const isVisitedInSim = simVisitedIds.includes(step.id);
              const isDraggingThis = draggingFromIndex === index;
              const isNodeExpanded =
                advancedExpanded || Boolean(expandedNodeIds[step.id]);
              const whatsappLines = normalizeWhatsappLines(
                crmState.whatsappLines,
                crmState.connection.phoneNumber,
              );
              const summary = summarizeFlowStepForCanvas(
                step,
                (id) => stagesById.get(id)?.name || id,
                (lineId, fallbackPhone) => {
                  const target = resolveHandoffWhatsappLine({
                    step: { ...step, handoffWhatsappLineId: lineId },
                    flow: selectedFlow,
                    lines: whatsappLines,
                  });
                  if (target) {
                    const fmt = formatWhatsappPhoneDisplay(target.phoneNumber);
                    return fmt ? `${target.label} (${fmt})` : target.label;
                  }
                  if (fallbackPhone) {
                    return `WhatsApp ${formatWhatsappPhoneDisplay(fallbackPhone)}`;
                  }
                  return undefined;
                },
              );
              const stepTestLogs = nodeTestLogsByStepId[step.id] || [];
              const isTestingThisStep = nodeTestSendingStepId === step.id;
              const isTestComposerOpen = nodeTestOpenStepId === step.id;
              const isSlotActive = activeDropSlot === index;

              return (
                <React.Fragment key={step.id}>
                  {/* Fixed-Height Drop Zone + Inline Quick-Insert (+) BEFORE node `index` */}
                  <div
                    data-testid={`flow-drop-zone-${index}`}
                    onDragOver={(e) => {
                      e.preventDefault();
                      e.dataTransfer.dropEffect = draggingNewStepTypeRef.current
                        ? 'copy'
                        : 'move';
                      if (activeDropSlot !== index) setActiveDropSlot(index);
                    }}
                    onDragLeave={() => {
                      if (activeDropSlot === index) setActiveDropSlot(null);
                    }}
                    onDrop={(e) => handleDropAtSlot(e, index)}
                    className="min-h-[30px] flex flex-col items-center justify-center py-0.5"
                  >
                    {isSlotActive ? (
                      <div className="w-full h-6 rounded-lg border border-dashed border-teal-500 dark:border-teal-400 bg-teal-50 dark:bg-teal-500/16 flex items-center justify-center text-[11px] font-extrabold text-teal-700 dark:text-teal-300">
                        Soltar aqui (posição {String(index + 1).padStart(2, '0')})
                      </div>
                    ) : (
                      <div className="group/conn relative flex flex-col items-center">
                        <div className="w-px h-2 bg-slate-100/90 dark:bg-[#111F36]" aria-hidden="true" />
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            setQuickInsertSlot((prev) => (prev === index ? null : index));
                          }}
                          data-testid={`flow-quick-insert-trigger-${index}`}
                          aria-expanded={quickInsertSlot === index}
                          aria-label={`Inserir bloco na posição ${index + 1}`}
                          title="Inserir bloco aqui com 1 clique"
                          className={`inline-flex h-5 w-5 items-center justify-center rounded-full border transition cursor-pointer ${
                            quickInsertSlot === index
                              ? 'border-teal-500 dark:border-teal-400 bg-teal-50 dark:bg-teal-500/20 text-teal-700 dark:text-teal-300'
                              : 'border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0E1729] text-slate-500 dark:text-slate-400 hover:border-teal-500 dark:hover:border-teal-400 hover:text-[#6EE7B7]'
                          }`}
                        >
                          <Plus className="h-3 w-3" aria-hidden="true" />
                        </button>
                        <div className="w-px h-2 bg-gradient-to-b from-[#1E4366] to-[#10B981]/65" aria-hidden="true" />
                      </div>
                    )}

                    {quickInsertSlot === index && (
                      <div
                        data-testid={`flow-quick-insert-menu-${index}`}
                        className="mt-1 mb-1.5 w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0E1729] p-2 flex flex-wrap items-center justify-center gap-1.5"
                      >
                        {QUICK_INSERT_STEP_TYPES.map((stType) => {
                          const stMeta = getFlowStepTypeMeta(stType);
                          const StIcon = STEP_ICONS[stType];
                          return (
                            <button
                              key={stType}
                              type="button"
                              onClick={() => {
                                onAddStep(stType, index);
                                setQuickInsertSlot(null);
                              }}
                              data-testid={`flow-quick-insert-${index}-${stType}`}
                              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#0B1120] px-2.5 py-1 text-[11px] font-bold text-slate-800 dark:text-slate-100 hover:border-teal-500 dark:hover:border-teal-400 hover:text-white transition cursor-pointer whitespace-nowrap"
                            >
                              <StIcon
                                className="h-3 w-3 shrink-0"
                                style={{ color: stMeta.accentHex }}
                              />
                              <span>{stMeta.shortLabel}</span>
                            </button>
                          );
                        })}
                      </div>
                    )}
                  </div>

                  {/* Minimalist Draggable Node Card */}
                  <div
                    draggable
                    onDragStart={(e) => {
                      draggingFromIndexRef.current = index;
                      draggingNewStepTypeRef.current = null;
                      setDraggingFromIndex(index);
                      setDraggingNewStepType(null);
                      e.dataTransfer.effectAllowed = 'move';
                      e.dataTransfer.setData(DRAG_EXISTING_MIME, String(index));
                      e.dataTransfer.setData('text/plain', String(index));
                    }}
                    onDragOver={(e) => {
                      e.preventDefault();
                      const dropTarget = computeCardDropSlot(e, index);
                      if (activeDropSlot !== dropTarget) {
                        setActiveDropSlot(dropTarget);
                      }
                    }}
                    onDrop={(e) => {
                      const dropTarget = computeCardDropSlot(e, index);
                      handleDropAtSlot(e, dropTarget);
                    }}
                    onDragEnd={clearDragState}
                    onClick={() => onSelectStep(step.id)}
                    data-testid={`flow-step-card-${step.id}`}
                    data-step-index={index}
                    className={`group rounded-2xl border transition cursor-pointer ${
                      isDraggingThis
                        ? 'opacity-40 border-dashed border-sky-400 dark:border-sky-400 bg-slate-50 dark:bg-[#0E1729]'
                        : isSelected
                          ? 'border-teal-500 dark:border-teal-400 bg-slate-100/90 dark:bg-[#111F36]'
                          : isVisitedInSim
                            ? 'border-[#38BDF8]/65 bg-slate-100/90 dark:bg-[#111F36]'
                            : 'border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#0B1120]/95 hover:border-[#2C5B85]'
                    }`}
                  >
                    <div className="px-3.5 py-3 flex items-start justify-between gap-2.5">
                      {/* Left: Drag Handle + Icon + Minimalist Title/Summary */}
                      <div className="flex items-start gap-2.5 min-w-0 flex-1">
                        <div
                          data-testid={`flow-step-drag-handle-${step.id}`}
                          title="Arraste para reorganizar esta etapa"
                          className="mt-1.5 text-[#547696] group-hover:text-[#9AB8D3] cursor-grab active:cursor-grabbing shrink-0"
                        >
                          <GripVertical className="h-4 w-4" />
                        </div>

                        <div
                          className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-xl border border-white/10"
                          style={{
                            backgroundColor: `${meta.accentHex}1A`,
                            color: meta.accentHex,
                          }}
                        >
                          <StepIcon className="h-4 w-4" />
                        </div>

                        <div className="min-w-0 flex-1">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span className="text-[11px] font-extrabold font-mono-num text-slate-500 dark:text-slate-400">
                              {String(index + 1).padStart(2, '0')}
                            </span>
                            <h5 className="text-sm font-extrabold text-slate-900 dark:text-slate-100 truncate">
                              {step.title}
                            </h5>
                            <span className="text-[11px] text-slate-500 dark:text-slate-400">·</span>
                            <span
                              className="text-[11px] font-semibold"
                              style={{ color: categoryMeta.accentHex }}
                            >
                              {summary.metaLine}
                            </span>
                            {isVisitedInSim && (
                              <>
                                <span className="text-[11px] text-slate-500 dark:text-slate-400">·</span>
                                <span className="inline-flex items-center gap-1 text-[11px] font-bold text-teal-600 dark:text-teal-400">
                                  <CheckCircle2 className="h-3 w-3" />
                                  <span>Executada</span>
                                </span>
                              </>
                            )}
                          </div>

                          <p className="mt-1 text-xs text-slate-600 dark:text-slate-300 line-clamp-1">
                            {summary.primaryLine}
                          </p>
                        </div>
                      </div>

                      {/* Right: Clean Compact Controls */}
                      <div
                        className="flex items-center gap-1 shrink-0"
                        onClick={(e) => e.stopPropagation()}
                      >
                        <button
                          type="button"
                          onClick={() => toggleNodeExpanded(step.id)}
                          aria-expanded={isNodeExpanded}
                          aria-label={`Alternar detalhes da etapa ${step.title}`}
                          title="Detalhes da etapa"
                          data-testid={`flow-step-expand-${step.id}`}
                          className="rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0B1120] p-1.5 text-slate-600 dark:text-slate-300 hover:border-[#38BDF8] hover:text-white cursor-pointer"
                        >
                          {isNodeExpanded ? (
                            <ChevronUp className="h-3.5 w-3.5" />
                          ) : (
                            <ChevronDown className="h-3.5 w-3.5" />
                          )}
                        </button>
                        <button
                          type="button"
                          disabled={index === 0}
                          onClick={() => onReorderStep(step.id, 'up')}
                          aria-label={`Mover etapa ${step.title} para cima`}
                          className="rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0B1120] p-1.5 text-slate-600 dark:text-slate-300 hover:text-white disabled:opacity-30 cursor-pointer"
                        >
                          <ArrowUp className="h-3.5 w-3.5" />
                        </button>
                        <button
                          type="button"
                          disabled={index === selectedFlow.steps.length - 1}
                          onClick={() => onReorderStep(step.id, 'down')}
                          aria-label={`Mover etapa ${step.title} para baixo`}
                          className="rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0B1120] p-1.5 text-slate-600 dark:text-slate-300 hover:text-white disabled:opacity-30 cursor-pointer"
                        >
                          <ArrowDown className="h-3.5 w-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => onDuplicateStep(step.id)}
                          data-testid={`flow-step-duplicate-${step.id}`}
                          aria-label={`Duplicar etapa ${step.title}`}
                          title="Duplicar etapa"
                          className="rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0B1120] p-1.5 text-slate-600 dark:text-slate-300 hover:border-[#38BDF8] hover:text-white cursor-pointer"
                        >
                          <Copy className="h-3.5 w-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => onDeleteStep(step.id)}
                          aria-label={`Remover etapa ${step.title}`}
                          title="Remover etapa"
                          className="rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0B1120] p-1.5 text-slate-600 dark:text-slate-300 hover:border-rose-500/50 hover:text-rose-300 cursor-pointer"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </div>

                    {/* Collapsible Advanced Node Details (hidden by default for clean minimalist canvas) */}
                    {isNodeExpanded && (
                      <div
                        className="border-t border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#0B1120]/90 px-4 py-3 space-y-2.5"
                        onClick={(e) => e.stopPropagation()}
                        data-testid={`flow-step-details-${step.id}`}
                      >
                        {step.message && (
                          <p className="text-xs leading-relaxed text-slate-700 dark:text-slate-200 whitespace-pre-line">
                            {step.message}
                          </p>
                        )}

                        {step.type === 'menu_opcoes' &&
                          step.options &&
                          step.options.length > 0 && (
                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
                              {step.options.map((opt) => (
                                <div
                                  key={opt.id}
                                  className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#0B1120] px-2.5 py-1.5 text-[11px] text-slate-800 dark:text-slate-100 flex items-center justify-between gap-2"
                                >
                                  <span className="truncate">
                                    <strong className="text-teal-600 dark:text-teal-400 font-mono-num">
                                      {opt.key}
                                    </strong>{' '}
                                    · {opt.label}
                                  </span>
                                  {opt.targetStageId && (
                                    <span className="text-[10px] text-slate-500 dark:text-slate-400 shrink-0">
                                      → {stagesById.get(opt.targetStageId)?.name || opt.targetStageId}
                                    </span>
                                  )}
                                </div>
                              ))}
                            </div>
                          )}

                        <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                          <span className="text-[11px] text-slate-500 dark:text-slate-400 font-mono-num">
                            ID: {step.id}
                            {step.nextStepId ? ` · Próximo: ${step.nextStepId}` : ''}
                          </span>
                          <div className="flex items-center gap-2">
                            <button
                              type="button"
                              onClick={() => onSelectStep(step.id)}
                              data-testid={`flow-step-select-${step.id}`}
                              className="rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0B1120] px-2.5 py-1 text-[11px] font-bold text-slate-800 dark:text-slate-100 hover:border-[#38BDF8] cursor-pointer whitespace-nowrap"
                            >
                              Editar no Inspetor
                            </button>
                            <button
                              type="button"
                              disabled={isTestingThisStep}
                              onClick={() => onTestStepNow(step)}
                              data-testid={`flow-step-test-btn-${step.id}`}
                              aria-label={`Testar agora a etapa ${step.title}`}
                              className="inline-flex items-center gap-1 rounded-lg border border-teal-300 dark:border-teal-500/50 bg-teal-50/60 dark:bg-[#0F242A] px-2.5 py-1 text-[11px] font-extrabold text-teal-700 dark:text-teal-300 hover:bg-teal-100 dark:hover:bg-teal-500/20 disabled:opacity-50 transition cursor-pointer whitespace-nowrap"
                            >
                              {isTestingThisStep ? (
                                <Loader2 className="h-3 w-3 animate-spin" />
                              ) : (
                                <Send className="h-3 w-3" />
                              )}
                              <span>
                                {isTestingThisStep ? 'Testando...' : 'Testar agora'}
                              </span>
                            </button>
                          </div>
                        </div>
                      </div>
                    )}
                  </div>

                  {/* Inline Node Test Composer & Send Logs directly below the node */}
                  <CrmFlowNodeTestPanel
                    step={step}
                    testPhone={nodeTestPhone}
                    contacts={crmState.contacts}
                    whatsappConnected={whatsappConnected}
                    isSending={isTestingThisStep}
                    isComposerOpen={isTestComposerOpen}
                    validationError={nodeTestErrorByStepId[step.id]}
                    logs={stepTestLogs}
                    onChangeTestPhone={(val) => {
                      onChangeNodeTestPhone(val);
                      onClearNodeTestError(step.id);
                    }}
                    onDispatchTest={(overridePhone) =>
                      onTestStepNow(step, overridePhone)
                    }
                    onCloseComposer={onCloseNodeTestComposer}
                    onClearLogs={() => onClearNodeTestLogs(step.id)}
                    onOpenWhatsappConnect={onOpenWhatsappConnect}
                  />
                </React.Fragment>
              );
            })}

            {/* Final Tail Drop Zone (after last node) */}
            <div
              data-testid={`flow-drop-zone-${selectedFlow.steps.length}`}
              onDragOver={(e) => {
                e.preventDefault();
                e.dataTransfer.dropEffect = draggingNewStepType ? 'copy' : 'move';
                if (activeDropSlot !== selectedFlow.steps.length) {
                  setActiveDropSlot(selectedFlow.steps.length);
                }
              }}
              onDragLeave={() => {
                if (activeDropSlot === selectedFlow.steps.length) {
                  setActiveDropSlot(null);
                }
              }}
              onDrop={(e) => handleDropAtSlot(e, selectedFlow.steps.length)}
              className="pt-3"
            >
              <div
                className={`rounded-xl border border-dashed py-2.5 px-4 text-center text-[11px] font-bold transition ${
                  activeDropSlot === selectedFlow.steps.length
                    ? 'border-teal-500 dark:border-teal-400 bg-teal-50 dark:bg-teal-500/16 text-teal-700 dark:text-teal-300'
                    : isDraggingAnything
                      ? 'border-[#2D5E86] bg-slate-100/90 dark:bg-[#111F36]/80 text-slate-600 dark:text-slate-300'
                      : 'border-slate-200/80 dark:border-slate-800/80 bg-transparent text-[#6E8FAE]'
                }`}
              >
                {activeDropSlot === selectedFlow.steps.length
                  ? 'Soltar bloco no final do fluxo'
                  : 'Arraste um bloco da paleta acima ou reorganize os nós arrastando pela alça'}
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
