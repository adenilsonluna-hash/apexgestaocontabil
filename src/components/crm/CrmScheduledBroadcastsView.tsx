import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Building2,
  CalendarClock,
  Check,
  CheckCircle2,
  Clock,
  Copy,
  Edit3,
  GitBranch,
  Layers,
  Loader2,
  MessageSquare,
  Pause,
  Play,
  Plus,
  RefreshCw,
  Repeat,
  Search,
  Send,
  ShieldCheck,
  Trash2,
  X,
  XCircle,
  Zap,
} from 'lucide-react';
import type { Client, ProviderConfig } from '../../types/apex';
import type {
  CrmApexState,
  CrmBroadcastAudienceType,
  CrmBroadcastDispatchMode,
  CrmBroadcastRecurrence,
  CrmBusinessNicheId,
  CrmContactSource,
  CrmMessageButton,
  CrmScheduledBroadcast,
} from '../../types/crmApex';
import {
  BROADCAST_RECURRENCE_LABELS,
  computeBroadcastSummary,
  interpolateBroadcastTemplate,
  resolveBroadcastRecipients,
} from '../../utils/crmScheduledBroadcasts';
import {
  buildDispatchedContactsRegistry,
  buildInstantBroadcastTitle,
  clearDispatchedRecordForPhone,
  filterImportedContacts,
  filterRecipientsByResendPolicy,
  getContactDispatchRecord,
  partitionBroadcastsByMode,
} from '../../utils/crmBroadcastDispatch';
import {
  buildCrmCompanyOptions,
  validatePreDispatchConfiguration,
  type PreDispatchValidationResult,
} from '../../utils/crmDispatchLots';
import { CRM_NICHE_PRESETS, getNichePreset } from '../../utils/crmNiches';
import { canonicalPhoneMatchKey } from '../../utils/crmContactsSync';
import {
  countNeverMessagedContacts,
  normalizeMessageButtons,
} from '../../utils/crmMessageButtons';
import { CrmBroadcastContactPicker } from './CrmBroadcastContactPicker';
import { CrmBroadcastPreviewPanel } from './CrmBroadcastPreviewPanel';
import { CrmDispatchLotsPanel } from './CrmDispatchLotsPanel';
import {
  getInteractiveButtonClasses,
  renderButtonActionIcon,
} from './CrmMessageButtonsComposer';
import { sortStages } from '../../utils/crmKanban';
import { uid } from '../../utils/format';
import { useConfirmAction } from '../ConfirmDialogContext';

interface CrmScheduledBroadcastsViewProps {
  crmState: CrmApexState;
  erpClients: Client[];
  officeProfile?: Partial<ProviderConfig>;
  actorName: string;
  whatsappConnected: boolean;
  runningBroadcastId: string | null;
  runningLotId?: string | null;
  initialStageFilter?: string | null;
  onConsumeInitialStage?: () => void;
  onUpdateCrmState: (updater: (prev: CrmApexState) => CrmApexState) => void;
  onExecuteBroadcast: (
    broadcastId: string,
    options?: {
      simulatePreview?: boolean;
      inlineBroadcast?: CrmScheduledBroadcast;
    },
  ) => Promise<void>;
  onPauseLot?: (lotId: string) => void;
  onResumeLot?: (lotId: string) => Promise<void>;
  onTerminateLot?: (lotId: string) => void;
  onOpenFlowBuilder?: (flowId?: string) => void;
  onOpenContactChat: (contactId: string) => void;
  onOpenWhatsappConnect: () => void;
  onNotify: (msg: string, isOk?: boolean) => void;
}

interface BroadcastDraft {
  id?: string;
  title: string;
  empresa_id: string;
  nicho_id: CrmBusinessNicheId;
  fluxo_id: string;
  messageTemplate: string;
  audienceType: CrmBroadcastAudienceType;
  targetContactIds: string[];
  targetStageId: string;
  targetSource: CrmContactSource;
  importedSourceFilter: 'todos_importados' | CrmContactSource;
  allowResendToDispatched: boolean;
  buttons: CrmMessageButton[];
  scheduledLocal: string;
  recurrence: CrmBroadcastRecurrence;
  intervalSeconds: number;
}

function toDatetimeLocalValue(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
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

function getStatusDisplay(status: CrmScheduledBroadcast['status']): {
  label: string;
  textClass: string;
  icon: 'clock' | 'spin' | 'ok' | 'warn' | 'err' | 'pause';
} {
  switch (status) {
    case 'agendado':
      return { label: 'Agendado', textClass: 'text-sky-700 dark:text-sky-400', icon: 'clock' };
    case 'enviando':
      return { label: 'Enviando...', textClass: 'text-teal-700 dark:text-teal-300', icon: 'spin' };
    case 'concluido':
      return { label: 'Concluído', textClass: 'text-emerald-700 dark:text-emerald-400', icon: 'ok' };
    case 'parcial':
      return { label: 'Parcial', textClass: 'text-amber-700 dark:text-amber-400', icon: 'warn' };
    case 'falha':
      return { label: 'Falha', textClass: 'text-rose-700 dark:text-rose-400', icon: 'err' };
    case 'pausado':
      return { label: 'Pausado', textClass: 'text-slate-600 dark:text-slate-400', icon: 'pause' };
    case 'cancelado':
      return { label: 'Cancelado', textClass: 'text-slate-500 dark:text-slate-400', icon: 'err' };
  }
}

export const CrmScheduledBroadcastsView: React.FC<CrmScheduledBroadcastsViewProps> = ({
  crmState,
  erpClients,
  officeProfile,
  actorName,
  whatsappConnected,
  runningBroadcastId,
  runningLotId = null,
  initialStageFilter,
  onConsumeInitialStage,
  onUpdateCrmState,
  onExecuteBroadcast,
  onPauseLot,
  onResumeLot,
  onTerminateLot,
  onOpenFlowBuilder,
  onOpenContactChat,
  onOpenWhatsappConnect,
  onNotify,
}) => {
  const { confirmDelete } = useConfirmAction();
  const broadcasts = crmState.scheduledBroadcasts || [];
  const dispatchLots = crmState.dispatchLots || [];
  const flows = crmState.flows || [];
  const orderedStages = useMemo(() => sortStages(crmState.stages), [crmState.stages]);
  const companyOptions = useMemo(
    () =>
      buildCrmCompanyOptions(
        erpClients,
        officeProfile,
        crmState.businessProfile?.businessName,
      ),
    [erpClients, officeProfile, crmState.businessProfile?.businessName],
  );
  const defaultCompany = useMemo(
    () => companyOptions.find((c) => c.active) || companyOptions[0] || null,
    [companyOptions],
  );
  const defaultNicheId: CrmBusinessNicheId =
    crmState.businessProfile?.nicheId || flows[0]?.nicheId || 'contabilidade';
  const defaultFlow = useMemo(
    () =>
      flows.find(
        (f) =>
          f.enabled &&
          (!defaultCompany || !f.empresa_id || f.empresa_id === defaultCompany.id) &&
          f.nicheId === defaultNicheId,
      ) ||
      flows.find((f) => f.enabled) ||
      flows[0] ||
      null,
    [flows, defaultCompany, defaultNicheId],
  );

  const neverMessagedCount = useMemo(
    () => countNeverMessagedContacts(crmState.contacts, crmState.conversations),
    [crmState.contacts, crmState.conversations],
  );
  const dispatchedRegistry = useMemo(
    () => buildDispatchedContactsRegistry(crmState.dispatchedRegistry, broadcasts),
    [crmState.dispatchedRegistry, broadcasts],
  );
  const importedContacts = useMemo(
    () => filterImportedContacts(crmState.contacts, 'todos_importados'),
    [crmState.contacts],
  );
  const { instant: instantHistory, scheduled: scheduledCampaigns } = useMemo(
    () => partitionBroadcastsByMode(broadcasts),
    [broadcasts],
  );
  const scheduledSummary = useMemo(
    () => computeBroadcastSummary(scheduledCampaigns),
    [scheduledCampaigns],
  );

  // Three clear views: Disparo | Disparo Agendado | Lotes de Disparo
  const [activeMode, setActiveMode] = useState<CrmBroadcastDispatchMode | 'lotes'>(
    initialStageFilter ? 'agendado' : 'imediato',
  );

  // Mode 1: Instant Split-Screen Draft
  const [instantDraft, setInstantDraft] = useState<BroadcastDraft>(() => ({
    title: '',
    empresa_id: defaultCompany?.id || '',
    nicho_id: defaultFlow?.nicheId || defaultNicheId,
    fluxo_id: defaultFlow?.id || '',
    messageTemplate:
      'Olá, {{primeiro_nome}}! Tudo bem?\n\nPassando com uma atualização importante para a {{empresa}}. Posso te ajudar com algo hoje?',
    audienceType: importedContacts.length > 0 ? 'lista_importada' : 'todos_contatos',
    targetContactIds: importedContacts.map((c) => c.id),
    targetStageId: orderedStages[0]?.id || 'st-proposta',
    targetSource: 'csv',
    importedSourceFilter: 'todos_importados',
    allowResendToDispatched: false,
    buttons: [],
    scheduledLocal: '',
    recurrence: 'unico',
    intervalSeconds: 4,
  }));

  // Mode 2: Scheduled Split-Screen State
  const [statusFilter, setStatusFilter] = useState<'todas' | 'agendado' | 'concluido' | 'pausado'>(
    'todas',
  );
  const [search, setSearch] = useState('');
  const [selectedId, setSelectedId] = useState<string | null>(
    scheduledCampaigns[0]?.id || null,
  );
  const [scheduleComposerOpen, setScheduleComposerOpen] = useState<boolean>(
    Boolean(initialStageFilter),
  );
  const [scheduleDraft, setScheduleDraft] = useState<BroadcastDraft>(() => ({
    title: initialStageFilter
      ? `Follow-up — ${orderedStages.find((s) => s.id === initialStageFilter)?.name || 'Funil'}`
      : '',
    empresa_id: defaultCompany?.id || '',
    nicho_id: defaultFlow?.nicheId || defaultNicheId,
    fluxo_id: defaultFlow?.id || '',
    messageTemplate:
      'Olá, {{primeiro_nome}}! Tudo bem?\n\nPassando com um lembrete da {{empresa}}.',
    audienceType: initialStageFilter ? 'etapa_kanban' : 'lista_importada',
    targetContactIds: importedContacts.map((c) => c.id),
    targetStageId: initialStageFilter || orderedStages[0]?.id || 'st-proposta',
    targetSource: 'whatsapp',
    importedSourceFilter: 'todos_importados',
    allowResendToDispatched: false,
    buttons: [],
    scheduledLocal: toDatetimeLocalValue(new Date(Date.now() + 60 * 60_000).toISOString()),
    recurrence: 'unico',
    intervalSeconds: 4,
  }));

  useEffect(() => {
    if (initialStageFilter) {
      const stageName = orderedStages.find((s) => s.id === initialStageFilter)?.name || 'Funil';
      setActiveMode('agendado');
      setScheduleDraft((prev) => ({
        ...prev,
        id: undefined,
        title: `Follow-up — ${stageName}`,
        audienceType: 'etapa_kanban',
        targetStageId: initialStageFilter,
        scheduledLocal: toDatetimeLocalValue(new Date(Date.now() + 30 * 60_000).toISOString()),
      }));
      setScheduleComposerOpen(true);
      onConsumeInitialStage?.();
    }
  }, [initialStageFilter, orderedStages, onConsumeInitialStage]);

  // Resolved recipients & resend policy
  const instantResolved = useMemo(
    () =>
      resolveBroadcastRecipients(
        {
          audienceType: instantDraft.audienceType,
          targetContactIds: instantDraft.targetContactIds,
          targetStageId: instantDraft.targetStageId,
          targetSource: instantDraft.targetSource,
          importedSourceFilter: instantDraft.importedSourceFilter,
        },
        crmState,
        erpClients,
      ),
    [instantDraft, crmState, erpClients],
  );

  const instantPolicy = useMemo(
    () =>
      filterRecipientsByResendPolicy(
        instantResolved,
        dispatchedRegistry,
        instantDraft.allowResendToDispatched,
      ),
    [instantResolved, dispatchedRegistry, instantDraft.allowResendToDispatched],
  );

  const scheduleResolved = useMemo(
    () =>
      resolveBroadcastRecipients(
        {
          audienceType: scheduleDraft.audienceType,
          targetContactIds: scheduleDraft.targetContactIds,
          targetStageId: scheduleDraft.targetStageId,
          targetSource: scheduleDraft.targetSource,
          importedSourceFilter: scheduleDraft.importedSourceFilter,
        },
        crmState,
        erpClients,
      ),
    [scheduleDraft, crmState, erpClients],
  );

  const schedulePolicy = useMemo(
    () =>
      filterRecipientsByResendPolicy(
        scheduleResolved,
        dispatchedRegistry,
        scheduleDraft.allowResendToDispatched,
      ),
    [scheduleResolved, dispatchedRegistry, scheduleDraft.allowResendToDispatched],
  );

  // Live pre-dispatch validations (strict isolation gate)
  const instantCompany = useMemo(
    () => companyOptions.find((c) => c.id === instantDraft.empresa_id) || null,
    [companyOptions, instantDraft.empresa_id],
  );
  const instantFlow = useMemo(
    () => flows.find((f) => f.id === instantDraft.fluxo_id) || null,
    [flows, instantDraft.fluxo_id],
  );
  const instantValidation = useMemo(
    () =>
      validatePreDispatchConfiguration({
        company: instantCompany,
        nicheId: instantDraft.nicho_id,
        flow: instantFlow,
        messageTemplate: instantDraft.messageTemplate,
        recipients: instantPolicy.eligibleRecipients,
        intervalSeconds: instantDraft.intervalSeconds,
        dispatchMode: 'imediato',
      }),
    [
      instantCompany,
      instantDraft.nicho_id,
      instantFlow,
      instantDraft.messageTemplate,
      instantPolicy.eligibleRecipients,
      instantDraft.intervalSeconds,
    ],
  );

  const scheduleCompany = useMemo(
    () => companyOptions.find((c) => c.id === scheduleDraft.empresa_id) || null,
    [companyOptions, scheduleDraft.empresa_id],
  );
  const scheduleFlow = useMemo(
    () => flows.find((f) => f.id === scheduleDraft.fluxo_id) || null,
    [flows, scheduleDraft.fluxo_id],
  );
  const scheduleValidation = useMemo(() => {
    const parsed = scheduleDraft.scheduledLocal
      ? new Date(scheduleDraft.scheduledLocal)
      : null;
    const iso = parsed && !Number.isNaN(parsed.getTime()) ? parsed.toISOString() : '';
    return validatePreDispatchConfiguration({
      company: scheduleCompany,
      nicheId: scheduleDraft.nicho_id,
      flow: scheduleFlow,
      messageTemplate: scheduleDraft.messageTemplate,
      recipients: schedulePolicy.eligibleRecipients,
      intervalSeconds: scheduleDraft.intervalSeconds,
      dispatchMode: 'agendado',
      scheduledForIso: iso,
    });
  }, [
    scheduleCompany,
    scheduleDraft.nicho_id,
    scheduleFlow,
    scheduleDraft.messageTemplate,
    schedulePolicy.eligibleRecipients,
    scheduleDraft.intervalSeconds,
    scheduleDraft.scheduledLocal,
  ]);

  const filteredScheduled = useMemo(() => {
    const q = search.trim().toLowerCase();
    return scheduledCampaigns.filter((b) => {
      if (statusFilter === 'agendado' && b.status !== 'agendado' && b.status !== 'enviando') {
        return false;
      }
      if (
        statusFilter === 'concluido' &&
        b.status !== 'concluido' &&
        b.status !== 'parcial' &&
        b.status !== 'falha'
      ) {
        return false;
      }
      if (statusFilter === 'pausado' && b.status !== 'pausado' && b.status !== 'cancelado') {
        return false;
      }
      if (q) {
        const hay = `${b.title} ${b.messageTemplate} ${b.createdBy}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [scheduledCampaigns, statusFilter, search]);

  const selectedCampaign = useMemo(() => {
    if (filteredScheduled.length === 0) return null;
    if (selectedId) {
      const found = filteredScheduled.find((b) => b.id === selectedId);
      if (found) return found;
    }
    return filteredScheduled[0];
  }, [filteredScheduled, selectedId]);

  const selectedResolved = useMemo(() => {
    if (!selectedCampaign) return [];
    return resolveBroadcastRecipients(selectedCampaign, crmState, erpClients);
  }, [selectedCampaign, crmState, erpClients]);

  const selectedPolicy = useMemo(() => {
    if (!selectedCampaign) return null;
    return filterRecipientsByResendPolicy(
      selectedResolved,
      dispatchedRegistry,
      Boolean(selectedCampaign.allowResendToDispatched),
    );
  }, [selectedCampaign, selectedResolved, dispatchedRegistry]);

  // Handlers
  const handleClearDispatchedMark = (phone: string, contactName: string) => {
    const targetKey = canonicalPhoneMatchKey(phone);
    onUpdateCrmState((prev) => ({
      ...prev,
      dispatchedRegistry: clearDispatchedRecordForPhone(prev.dispatchedRegistry, phone),
      scheduledBroadcasts: (prev.scheduledBroadcasts || []).map((b) => ({
        ...b,
        results: (b.results || []).filter(
          (r) => canonicalPhoneMatchKey(r.contactPhone) !== targetKey,
        ),
      })),
    }));
    onNotify(`Marca de disparo removida para ${contactName}.`);
  };

  const handleInstantDispatch = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!instantValidation.valid || !instantCompany || !instantFlow) {
      onNotify(
        instantValidation.errors[0]?.message ||
          'Corrija as inconsistências antes de iniciar o disparo.',
        false,
      );
      return;
    }

    const now = new Date();
    const nowIso = now.toISOString();
    const nichePreset = getNichePreset(instantDraft.nicho_id);
    const cleanButtons = normalizeMessageButtons(instantDraft.buttons);
    const instantItem: CrmScheduledBroadcast = {
      id: `bcast-now-${uid()}`,
      dispatchMode: 'imediato',
      title: buildInstantBroadcastTitle(
        instantDraft.audienceType,
        instantPolicy.eligibleRecipients.length,
        now,
      ),
      empresa_id: instantCompany.id,
      empresaNome: instantCompany.name,
      nicho_id: instantDraft.nicho_id,
      nichoLabel: nichePreset.shortLabel,
      fluxo_id: instantFlow.id,
      fluxoNome: instantFlow.name,
      messageTemplate: instantDraft.messageTemplate.trim(),
      audienceType: instantDraft.audienceType,
      targetContactIds: instantDraft.targetContactIds,
      targetStageId:
        instantDraft.audienceType === 'etapa_kanban' ? instantDraft.targetStageId : undefined,
      importedSourceFilter:
        instantDraft.audienceType === 'lista_importada'
          ? instantDraft.importedSourceFilter
          : undefined,
      allowResendToDispatched: instantDraft.allowResendToDispatched,
      buttons: cleanButtons.length > 0 ? cleanButtons : undefined,
      onlyFirstContact: instantDraft.audienceType === 'nunca_enviei',
      scheduledForIso: nowIso,
      recurrence: 'unico',
      intervalSeconds: Math.max(1, Math.min(60, instantDraft.intervalSeconds)),
      status: 'agendado',
      createdBy: actorName || 'Equipe APEX',
      createdAtIso: nowIso,
      updatedAtIso: nowIso,
      totalRecipients: instantPolicy.eligibleRecipients.length,
      sentCount: 0,
      failedCount: 0,
      results: [],
    };

    await onExecuteBroadcast(instantItem.id, {
      simulatePreview: !whatsappConnected,
      inlineBroadcast: instantItem,
    });
  };

  const openNewSchedule = () => {
    setScheduleDraft({
      title: '',
      empresa_id: defaultCompany?.id || '',
      nicho_id: defaultFlow?.nicheId || defaultNicheId,
      fluxo_id: defaultFlow?.id || '',
      messageTemplate:
        'Olá, {{primeiro_nome}}! Tudo bem?\n\nPassando com um lembrete da {{empresa}}.',
      audienceType: importedContacts.length > 0 ? 'lista_importada' : 'todos_contatos',
      targetContactIds: importedContacts.map((c) => c.id),
      targetStageId: orderedStages[0]?.id || 'st-proposta',
      targetSource: 'csv',
      importedSourceFilter: 'todos_importados',
      allowResendToDispatched: false,
      buttons: [],
      scheduledLocal: toDatetimeLocalValue(new Date(Date.now() + 60 * 60_000).toISOString()),
      recurrence: 'unico',
      intervalSeconds: 4,
    });
    setScheduleComposerOpen(true);
  };

  const openEditSchedule = (item: CrmScheduledBroadcast) => {
    setScheduleDraft({
      id: item.id,
      title: item.title,
      empresa_id: item.empresa_id || defaultCompany?.id || '',
      nicho_id: item.nicho_id || defaultFlow?.nicheId || defaultNicheId,
      fluxo_id: item.fluxo_id || defaultFlow?.id || '',
      messageTemplate: item.messageTemplate,
      audienceType: item.audienceType,
      targetContactIds: item.targetContactIds || [],
      targetStageId: item.targetStageId || orderedStages[0]?.id || 'st-proposta',
      targetSource: item.targetSource || 'whatsapp',
      importedSourceFilter: item.importedSourceFilter || 'todos_importados',
      allowResendToDispatched: Boolean(item.allowResendToDispatched),
      buttons: item.buttons ? item.buttons.map((b) => ({ ...b })) : [],
      scheduledLocal: toDatetimeLocalValue(item.scheduledForIso),
      recurrence: item.recurrence,
      intervalSeconds: item.intervalSeconds || 4,
    });
    setScheduleComposerOpen(true);
  };

  const handleSaveSchedule = (e: React.FormEvent) => {
    e.preventDefault();
    if (!scheduleValidation.valid || !scheduleCompany || !scheduleFlow) {
      onNotify(
        scheduleValidation.errors[0]?.message ||
          'Corrija as inconsistências antes de salvar o agendamento.',
        false,
      );
      return;
    }

    const scheduledDate = new Date(scheduleDraft.scheduledLocal);
    const scheduledForIso = Number.isNaN(scheduledDate.getTime())
      ? new Date(Date.now() + 60 * 60_000).toISOString()
      : scheduledDate.toISOString();
    const resolvedTitle =
      scheduleDraft.title.trim() ||
      buildInstantBroadcastTitle(
        scheduleDraft.audienceType,
        schedulePolicy.eligibleRecipients.length,
        new Date(scheduledForIso),
      ).replace(/^Disparo/, 'Agendamento');
    const nowIso = new Date().toISOString();
    const nichePreset = getNichePreset(scheduleDraft.nicho_id);
    const cleanButtons = normalizeMessageButtons(scheduleDraft.buttons);

    if (scheduleDraft.id) {
      onUpdateCrmState((prev) => ({
        ...prev,
        scheduledBroadcasts: (prev.scheduledBroadcasts || []).map((b) =>
          b.id === scheduleDraft.id
            ? {
                ...b,
                dispatchMode: 'agendado',
                title: resolvedTitle,
                empresa_id: scheduleCompany.id,
                empresaNome: scheduleCompany.name,
                nicho_id: scheduleDraft.nicho_id,
                nichoLabel: nichePreset.shortLabel,
                fluxo_id: scheduleFlow.id,
                fluxoNome: scheduleFlow.name,
                messageTemplate: scheduleDraft.messageTemplate.trim(),
                audienceType: scheduleDraft.audienceType,
                targetContactIds: scheduleDraft.targetContactIds,
                targetStageId:
                  scheduleDraft.audienceType === 'etapa_kanban'
                    ? scheduleDraft.targetStageId
                    : undefined,
                importedSourceFilter:
                  scheduleDraft.audienceType === 'lista_importada'
                    ? scheduleDraft.importedSourceFilter
                    : undefined,
                allowResendToDispatched: scheduleDraft.allowResendToDispatched,
                buttons: cleanButtons.length > 0 ? cleanButtons : undefined,
                onlyFirstContact: scheduleDraft.audienceType === 'nunca_enviei',
                scheduledForIso,
                recurrence: scheduleDraft.recurrence,
                intervalSeconds: Math.max(1, Math.min(60, scheduleDraft.intervalSeconds)),
                totalRecipients: schedulePolicy.eligibleRecipients.length,
                status: b.status === 'pausado' ? 'pausado' : 'agendado',
                updatedAtIso: nowIso,
              }
            : b,
        ),
      }));
      setSelectedId(scheduleDraft.id);
      onNotify(`Agendamento "${resolvedTitle}" atualizado.`);
    } else {
      const newItem: CrmScheduledBroadcast = {
        id: `bcast-${uid()}`,
        dispatchMode: 'agendado',
        title: resolvedTitle,
        empresa_id: scheduleCompany.id,
        empresaNome: scheduleCompany.name,
        nicho_id: scheduleDraft.nicho_id,
        nichoLabel: nichePreset.shortLabel,
        fluxo_id: scheduleFlow.id,
        fluxoNome: scheduleFlow.name,
        messageTemplate: scheduleDraft.messageTemplate.trim(),
        audienceType: scheduleDraft.audienceType,
        targetContactIds: scheduleDraft.targetContactIds,
        targetStageId:
          scheduleDraft.audienceType === 'etapa_kanban' ? scheduleDraft.targetStageId : undefined,
        importedSourceFilter:
          scheduleDraft.audienceType === 'lista_importada'
            ? scheduleDraft.importedSourceFilter
            : undefined,
        allowResendToDispatched: scheduleDraft.allowResendToDispatched,
        buttons: cleanButtons.length > 0 ? cleanButtons : undefined,
        onlyFirstContact: scheduleDraft.audienceType === 'nunca_enviei',
        scheduledForIso,
        recurrence: scheduleDraft.recurrence,
        intervalSeconds: Math.max(1, Math.min(60, scheduleDraft.intervalSeconds)),
        status: 'agendado',
        createdBy: actorName || 'Equipe APEX',
        createdAtIso: nowIso,
        updatedAtIso: nowIso,
        totalRecipients: schedulePolicy.eligibleRecipients.length,
        sentCount: 0,
        failedCount: 0,
        results: [],
      };
      onUpdateCrmState((prev) => ({
        ...prev,
        scheduledBroadcasts: [newItem, ...(prev.scheduledBroadcasts || [])],
      }));
      setSelectedId(newItem.id);
      onNotify(
        `Disparo "${newItem.title}" agendado para ${schedulePolicy.eligibleRecipients.length} contato(s) (${scheduleCompany.name}).`,
      );
    }

    setScheduleComposerOpen(false);
  };

  const handleTogglePause = (item: CrmScheduledBroadcast) => {
    const nextStatus = item.status === 'pausado' ? 'agendado' : 'pausado';
    onUpdateCrmState((prev) => ({
      ...prev,
      scheduledBroadcasts: (prev.scheduledBroadcasts || []).map((b) =>
        b.id === item.id
          ? { ...b, status: nextStatus, updatedAtIso: new Date().toISOString() }
          : b,
      ),
    }));
    onNotify(
      nextStatus === 'pausado'
        ? `Disparo "${item.title}" pausado.`
        : `Disparo "${item.title}" reativado.`,
    );
  };

  const handleToggleCampaignResend = (item: CrmScheduledBroadcast) => {
    const nextAllow = !item.allowResendToDispatched;
    onUpdateCrmState((prev) => ({
      ...prev,
      scheduledBroadcasts: (prev.scheduledBroadcasts || []).map((b) =>
        b.id === item.id
          ? { ...b, allowResendToDispatched: nextAllow, updatedAtIso: new Date().toISOString() }
          : b,
      ),
    }));
    onNotify(
      nextAllow
        ? `Reenvio liberado em "${item.title}".`
        : `Proteção ativa em "${item.title}": números já disparados serão pulados.`,
    );
  };

  const handleDuplicate = (item: CrmScheduledBroadcast) => {
    const nowIso = new Date().toISOString();
    const copyItem: CrmScheduledBroadcast = {
      ...item,
      id: `bcast-${uid()}`,
      dispatchMode: 'agendado',
      title: `${item.title} (Cópia)`,
      status: 'agendado',
      scheduledForIso: new Date(Date.now() + 2 * 60 * 60_000).toISOString(),
      createdAtIso: nowIso,
      updatedAtIso: nowIso,
      lastRunAtIso: undefined,
      sentCount: 0,
      failedCount: 0,
      results: [],
    };
    onUpdateCrmState((prev) => ({
      ...prev,
      scheduledBroadcasts: [copyItem, ...(prev.scheduledBroadcasts || [])],
    }));
    setSelectedId(copyItem.id);
    onNotify(`Agendamento duplicado como "${copyItem.title}".`);
  };

  const handleDelete = async (item: CrmScheduledBroadcast) => {
    const ok = await confirmDelete({
      entityLabel: 'disparo agendado',
      itemName: item.title,
    });
    if (!ok) return;
    onUpdateCrmState((prev) => ({
      ...prev,
      scheduledBroadcasts: (prev.scheduledBroadcasts || []).filter((b) => b.id !== item.id),
    }));
    onNotify(`"${item.title}" removido.`);
  };

  const isRunningAny = Boolean(runningBroadcastId || runningLotId);

  const renderContextSelector = (
    draft: BroadcastDraft,
    setDraft: React.Dispatch<React.SetStateAction<BroadcastDraft>>,
    prefix: 'instant' | 'schedule',
  ) => (
    <div className="space-y-2" data-testid={`bcast-${prefix}-context-selectors`}>
      <div className="flex items-center justify-between gap-2">
        <span className="text-[11px] font-bold text-slate-700 dark:text-slate-300 inline-flex items-center gap-1.5">
          <Building2 className="h-3.5 w-3.5 text-teal-600 dark:text-teal-400" />
          <span>Vínculo isolado do lote (Empresa · Nicho · Fluxo)</span>
        </span>
        {onOpenFlowBuilder && (
          <button
            type="button"
            onClick={() => onOpenFlowBuilder(draft.fluxo_id || undefined)}
            className="text-[11px] font-semibold text-teal-700 dark:text-teal-300 hover:underline cursor-pointer inline-flex items-center gap-1"
          >
            <GitBranch className="h-3 w-3" />
            <span>Gerenciar Fluxos</span>
          </button>
        )}
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
        <label className="text-[11px] font-semibold text-slate-600 dark:text-slate-400">
          Empresa
          <select
            value={draft.empresa_id}
            onChange={(e) => {
              const nextCompanyId = e.target.value;
              setDraft((d) => {
                const currentFlow = flows.find((f) => f.id === d.fluxo_id);
                const compatible =
                  currentFlow &&
                  (!currentFlow.empresa_id || currentFlow.empresa_id === nextCompanyId);
                const fallback = compatible
                  ? currentFlow
                  : flows.find(
                      (f) =>
                        f.enabled &&
                        (!f.empresa_id || f.empresa_id === nextCompanyId) &&
                        f.nicheId === d.nicho_id,
                    ) || currentFlow;
                return {
                  ...d,
                  empresa_id: nextCompanyId,
                  fluxo_id: fallback?.id || d.fluxo_id,
                };
              });
            }}
            data-testid={`bcast-${prefix}-company-select`}
            className="mt-1 w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0B1120] px-2 py-1.5 text-xs text-slate-900 dark:text-slate-100 focus:border-teal-500 focus:outline-none"
          >
            <option value="">Selecionar empresa...</option>
            {companyOptions.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name} ({c.code}){!c.active ? ' · Inativa' : ''}
              </option>
            ))}
          </select>
        </label>

        <label className="text-[11px] font-semibold text-slate-600 dark:text-slate-400">
          Nicho
          <select
            value={draft.nicho_id}
            onChange={(e) => {
              const nextNiche = e.target.value as CrmBusinessNicheId;
              setDraft((d) => {
                const currentFlow = flows.find((f) => f.id === d.fluxo_id);
                const compatible = currentFlow && currentFlow.nicheId === nextNiche;
                const fallback = compatible
                  ? currentFlow
                  : flows.find(
                      (f) =>
                        f.enabled &&
                        f.nicheId === nextNiche &&
                        (!f.empresa_id || f.empresa_id === d.empresa_id),
                    ) || currentFlow;
                return {
                  ...d,
                  nicho_id: nextNiche,
                  fluxo_id: fallback?.id || d.fluxo_id,
                };
              });
            }}
            data-testid={`bcast-${prefix}-niche-select`}
            className="mt-1 w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0B1120] px-2 py-1.5 text-xs text-slate-900 dark:text-slate-100 focus:border-teal-500 focus:outline-none"
          >
            {CRM_NICHE_PRESETS.map((n) => (
              <option key={n.id} value={n.id}>
                {n.shortLabel}
              </option>
            ))}
          </select>
        </label>

        <label className="text-[11px] font-semibold text-slate-600 dark:text-slate-400">
          Fluxo ativo
          <select
            value={draft.fluxo_id}
            onChange={(e) => setDraft((d) => ({ ...d, fluxo_id: e.target.value }))}
            data-testid={`bcast-${prefix}-flow-select`}
            className="mt-1 w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0B1120] px-2 py-1.5 text-xs text-slate-900 dark:text-slate-100 focus:border-teal-500 focus:outline-none"
          >
            <option value="">Selecionar fluxo...</option>
            {flows.map((f) => {
              const nicheShort = getNichePreset(f.nicheId).shortLabel;
              const statusTag = f.enabled ? 'Ativo' : 'Inativo';
              const empTag = f.empresaNome ? ` · ${f.empresaNome}` : '';
              return (
                <option key={f.id} value={f.id}>
                  {f.name} ({statusTag} · {nicheShort}
                  {empTag})
                </option>
              );
            })}
          </select>
        </label>
      </div>
    </div>
  );

  const renderValidationBanner = (
    validation: PreDispatchValidationResult,
    prefix: 'instant' | 'schedule',
  ) => {
    if (validation.valid) {
      return (
        <div
          data-testid={`bcast-${prefix}-validation-ok`}
          className="rounded-xl border border-emerald-200/80 dark:border-emerald-500/30 bg-emerald-50/70 dark:bg-emerald-500/10 px-3 py-2 flex items-center justify-between gap-2 text-[11px] text-emerald-800 dark:text-emerald-300"
        >
          <span className="inline-flex items-center gap-1.5 font-semibold">
            <ShieldCheck className="h-3.5 w-3.5 shrink-0" />
            <span>
              Validação pré-disparo aprovada · Gerará um novo lote independente
            </span>
          </span>
          {dispatchLots.length > 0 && (
            <button
              type="button"
              onClick={() => setActiveMode('lotes')}
              className="font-bold underline shrink-0 cursor-pointer"
            >
              Ver lotes ({dispatchLots.length})
            </button>
          )}
        </div>
      );
    }

    return (
      <div
        data-testid={`bcast-${prefix}-validation-errors`}
        role="alert"
        className="rounded-xl border border-rose-200 dark:border-rose-500/35 bg-rose-50/85 dark:bg-rose-500/10 px-3 py-2.5 space-y-1 text-[11px] text-rose-800 dark:text-rose-200"
      >
        <div className="font-bold inline-flex items-center gap-1.5">
          <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
          <span>Disparo bloqueado — corrija antes de enviar:</span>
        </div>
        <ul className="list-disc pl-5 space-y-0.5">
          {validation.errors.map((err, idx) => (
            <li key={`${err.field}-${idx}`}>{err.message}</li>
          ))}
        </ul>
      </div>
    );
  };

  return (
    <div className="space-y-4" data-testid="crm-scheduled-broadcasts-view">
      {/* Minimal Single-Row Mode Bar: Disparo | Disparo Agendado | Lotes de Disparo */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div
          className="inline-flex flex-wrap items-center rounded-xl bg-slate-100 dark:bg-[#0B1120] p-1 border border-slate-200/80 dark:border-slate-800"
          role="tablist"
          aria-label="Modo de disparos e lotes"
        >
          <button
            type="button"
            role="tab"
            aria-selected={activeMode === 'imediato'}
            data-testid="bcast-mode-disparo"
            onClick={() => setActiveMode('imediato')}
            className={`inline-flex items-center gap-2 rounded-lg px-4 py-1.5 text-xs font-bold transition cursor-pointer whitespace-nowrap ${
              activeMode === 'imediato'
                ? 'bg-teal-600 text-white dark:bg-teal-500 dark:text-slate-950 shadow-2xs'
                : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
            }`}
          >
            <Zap className="h-3.5 w-3.5" />
            <span>Disparo</span>
          </button>

          <button
            type="button"
            role="tab"
            aria-selected={activeMode === 'agendado'}
            data-testid="bcast-mode-agendado"
            onClick={() => setActiveMode('agendado')}
            className={`inline-flex items-center gap-2 rounded-lg px-4 py-1.5 text-xs font-bold transition cursor-pointer whitespace-nowrap ${
              activeMode === 'agendado'
                ? 'bg-teal-600 text-white dark:bg-teal-500 dark:text-slate-950 shadow-2xs'
                : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
            }`}
          >
            <CalendarClock className="h-3.5 w-3.5" />
            <span>Disparo Agendado</span>
            <span
              className={`font-mono-num text-[11px] ${
                activeMode === 'agendado' ? 'opacity-90' : 'text-slate-400 dark:text-slate-500'
              }`}
            >
              ({scheduledSummary.scheduledActiveCount})
            </span>
          </button>

          <button
            type="button"
            role="tab"
            aria-selected={activeMode === 'lotes'}
            data-testid="bcast-mode-lotes"
            onClick={() => setActiveMode('lotes')}
            className={`inline-flex items-center gap-2 rounded-lg px-4 py-1.5 text-xs font-bold transition cursor-pointer whitespace-nowrap ${
              activeMode === 'lotes'
                ? 'bg-teal-600 text-white dark:bg-teal-500 dark:text-slate-950 shadow-2xs'
                : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
            }`}
          >
            <Layers className="h-3.5 w-3.5" />
            <span>Lotes de Disparo</span>
            <span
              className={`font-mono-num text-[11px] ${
                activeMode === 'lotes' ? 'opacity-90' : 'text-slate-400 dark:text-slate-500'
              }`}
              data-testid="bcast-lots-tab-count"
            >
              ({dispatchLots.length})
            </span>
          </button>
        </div>

        {/* Quiet Unboxed Summary */}
        <div className="flex items-center gap-2 text-xs text-slate-500 dark:text-slate-400 font-mono-num tabular-nums">
          <span>
            <strong className="text-teal-700 dark:text-teal-300">{dispatchLots.length}</strong>{' '}
            <span className="font-sans">lote(s)</span>
          </span>
          <span className="text-slate-300 dark:text-slate-700" aria-hidden="true">
            ·
          </span>
          <span>
            <strong className="text-emerald-700 dark:text-emerald-400">
              {Object.keys(dispatchedRegistry).length}
            </strong>{' '}
            <span className="font-sans">já disparado(s)</span>
          </span>
          <span className="text-slate-300 dark:text-slate-700" aria-hidden="true">
            ·
          </span>
          <span>
            <strong className="text-slate-900 dark:text-white">{crmState.contacts.length}</strong>{' '}
            <span className="font-sans">contatos</span>
          </span>
          {whatsappConnected && (
            <>
              <span className="text-slate-300 dark:text-slate-700" aria-hidden="true">
                ·
              </span>
              <span className="font-sans font-semibold text-emerald-700 dark:text-emerald-400">
                WhatsApp ativo
              </span>
            </>
          )}
        </div>
      </div>

      {/* ===================================================================== */}
      {/* MODE 3: LOTES DE DISPARO — INDEPENDENT BATCH MANAGER                  */}
      {/* ===================================================================== */}
      {activeMode === 'lotes' && (
        <CrmDispatchLotsPanel
          lots={dispatchLots}
          companyOptions={companyOptions}
          runningLotId={runningLotId}
          onPauseLot={(id) => onPauseLot?.(id)}
          onResumeLot={async (id) => {
            if (onResumeLot) await onResumeLot(id);
          }}
          onTerminateLot={(id) => onTerminateLot?.(id)}
          onOpenFlowBuilder={onOpenFlowBuilder}
          onOpenContactChat={onOpenContactChat}
          onGoToNewDispatch={() => setActiveMode('imediato')}
        />
      )}

      {/* ===================================================================== */}
      {/* MODE 1: DISPARO — MINIMALIST SPLIT-SCREEN (50% Contatos | 50% Preview)*/}
      {/* ===================================================================== */}
      {activeMode === 'imediato' && (
        <form
          onSubmit={handleInstantDispatch}
          data-testid="bcast-instant-workspace"
          className="apex-crm-card rounded-2xl overflow-hidden grid grid-cols-1 lg:grid-cols-12 items-stretch"
        >
          <div className="lg:col-span-6 lg:border-r border-slate-200/80 dark:border-slate-800">
            <CrmBroadcastContactPicker
              crmState={crmState}
              orderedStages={orderedStages}
              dispatchedRegistry={dispatchedRegistry}
              neverMessagedCount={neverMessagedCount}
              audienceType={instantDraft.audienceType}
              targetContactIds={instantDraft.targetContactIds}
              targetStageId={instantDraft.targetStageId}
              importedSourceFilter={instantDraft.importedSourceFilter}
              allowResendToDispatched={instantDraft.allowResendToDispatched}
              eligibleCount={instantPolicy.eligibleRecipients.length}
              skippedCount={instantPolicy.skippedAlreadyDispatched.length}
              onChangeAudienceType={(audienceType) =>
                setInstantDraft((d) => ({ ...d, audienceType }))
              }
              onChangeTargetContactIds={(targetContactIds) =>
                setInstantDraft((d) => ({ ...d, targetContactIds }))
              }
              onChangeTargetStageId={(targetStageId) =>
                setInstantDraft((d) => ({ ...d, targetStageId }))
              }
              onChangeImportedSourceFilter={(importedSourceFilter) =>
                setInstantDraft((d) => ({ ...d, importedSourceFilter }))
              }
              onToggleAllowResend={(allowResendToDispatched) =>
                setInstantDraft((d) => ({ ...d, allowResendToDispatched }))
              }
              onClearDispatchedMark={handleClearDispatchedMark}
              onUpdateCrmState={onUpdateCrmState}
              onNotify={onNotify}
            />
          </div>

          <div className="lg:col-span-6">
            <CrmBroadcastPreviewPanel
              mode="instant"
              policy={instantPolicy}
              totalSelectedCount={instantResolved.length}
              messageTemplate={instantDraft.messageTemplate}
              buttons={instantDraft.buttons}
              intervalSeconds={instantDraft.intervalSeconds}
              whatsappConnected={whatsappConnected}
              isRunning={isRunningAny}
              lastInstantRun={instantHistory[0] || null}
              instantHistory={instantHistory}
              contextHeaderSlot={renderContextSelector(instantDraft, setInstantDraft, 'instant')}
              validationBlockSlot={renderValidationBanner(instantValidation, 'instant')}
              submitBlocked={!instantValidation.valid}
              submitLabel={
                whatsappConnected
                  ? `Confirmar e Gerar Lote (${instantPolicy.eligibleRecipients.length})`
                  : `Gerar Lote em Prévia (${instantPolicy.eligibleRecipients.length})`
              }
              submitTestId="bcast-instant-send-btn"
              messageTestId="bcast-instant-message-input"
              onChangeMessage={(messageTemplate) =>
                setInstantDraft((d) => ({ ...d, messageTemplate }))
              }
              onChangeButtons={(buttons) => setInstantDraft((d) => ({ ...d, buttons }))}
              onChangeIntervalSeconds={(intervalSeconds) =>
                setInstantDraft((d) => ({ ...d, intervalSeconds }))
              }
              onReuseHistoryItem={(item) =>
                setInstantDraft((d) => ({
                  ...d,
                  messageTemplate: item.messageTemplate,
                  buttons: item.buttons ? item.buttons.map((b) => ({ ...b })) : [],
                }))
              }
            />
          </div>
        </form>
      )}

      {/* ===================================================================== */}
      {/* MODE 2: DISPARO AGENDADO — SPLIT-SCREEN COMPOSER OR QUEUE INSPECTOR   */}
      {/* ===================================================================== */}
      {activeMode === 'agendado' && (
        <div data-testid="bcast-scheduled-workspace">
          {scheduleComposerOpen ? (
            <form
              onSubmit={handleSaveSchedule}
              data-testid="bcast-composer-form"
              className="apex-crm-card rounded-2xl overflow-hidden grid grid-cols-1 lg:grid-cols-12 items-stretch"
            >
              {/* Left Pane: Contact Picker */}
              <div className="lg:col-span-6 lg:border-r border-slate-200/80 dark:border-slate-800">
                <CrmBroadcastContactPicker
                  crmState={crmState}
                  orderedStages={orderedStages}
                  dispatchedRegistry={dispatchedRegistry}
                  neverMessagedCount={neverMessagedCount}
                  audienceType={scheduleDraft.audienceType}
                  targetContactIds={scheduleDraft.targetContactIds}
                  targetStageId={scheduleDraft.targetStageId}
                  importedSourceFilter={scheduleDraft.importedSourceFilter}
                  allowResendToDispatched={scheduleDraft.allowResendToDispatched}
                  eligibleCount={schedulePolicy.eligibleRecipients.length}
                  skippedCount={schedulePolicy.skippedAlreadyDispatched.length}
                  onChangeAudienceType={(audienceType) =>
                    setScheduleDraft((d) => ({ ...d, audienceType }))
                  }
                  onChangeTargetContactIds={(targetContactIds) =>
                    setScheduleDraft((d) => ({ ...d, targetContactIds }))
                  }
                  onChangeTargetStageId={(targetStageId) =>
                    setScheduleDraft((d) => ({ ...d, targetStageId }))
                  }
                  onChangeImportedSourceFilter={(importedSourceFilter) =>
                    setScheduleDraft((d) => ({ ...d, importedSourceFilter }))
                  }
                  onToggleAllowResend={(allowResendToDispatched) =>
                    setScheduleDraft((d) => ({ ...d, allowResendToDispatched }))
                  }
                  onClearDispatchedMark={handleClearDispatchedMark}
                  onUpdateCrmState={onUpdateCrmState}
                  onNotify={onNotify}
                />
              </div>

              {/* Right Pane: Minimal Schedule Controls + Live Preview & Status */}
              <div className="lg:col-span-6">
                <CrmBroadcastPreviewPanel
                  mode="schedule"
                  policy={schedulePolicy}
                  totalSelectedCount={scheduleResolved.length}
                  messageTemplate={scheduleDraft.messageTemplate}
                  buttons={scheduleDraft.buttons}
                  intervalSeconds={scheduleDraft.intervalSeconds}
                  whatsappConnected={whatsappConnected}
                  isRunning={isRunningAny}
                  contextHeaderSlot={renderContextSelector(
                    scheduleDraft,
                    setScheduleDraft,
                    'schedule',
                  )}
                  validationBlockSlot={renderValidationBanner(scheduleValidation, 'schedule')}
                  submitBlocked={!scheduleValidation.valid}
                  submitLabel={scheduleDraft.id ? 'Salvar Alterações' : 'Agendar Disparo'}
                  cancelLabel="Voltar"
                  submitTestId="bcast-save-btn"
                  messageTestId="bcast-message-input"
                  onChangeMessage={(messageTemplate) =>
                    setScheduleDraft((d) => ({ ...d, messageTemplate }))
                  }
                  onChangeButtons={(buttons) => setScheduleDraft((d) => ({ ...d, buttons }))}
                  onChangeIntervalSeconds={(intervalSeconds) =>
                    setScheduleDraft((d) => ({ ...d, intervalSeconds }))
                  }
                  onCancel={() => setScheduleComposerOpen(false)}
                  scheduleHeaderSlot={
                    <div className="grid grid-cols-1 sm:grid-cols-12 gap-2.5">
                      <label className="sm:col-span-4 text-[11px] font-semibold text-slate-600 dark:text-slate-400">
                        Título (opcional)
                        <input
                          type="text"
                          value={scheduleDraft.title}
                          onChange={(e) =>
                            setScheduleDraft((d) => ({ ...d, title: e.target.value }))
                          }
                          placeholder="Ex: Lembrete Mensal"
                          data-testid="bcast-title-input"
                          className="mt-1 w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0B1120] px-2.5 py-1.5 text-xs text-slate-900 dark:text-slate-100 focus:border-teal-500 focus:outline-none"
                        />
                      </label>

                      <label className="sm:col-span-5 text-[11px] font-semibold text-slate-600 dark:text-slate-400">
                        Data e horário
                        <input
                          type="datetime-local"
                          required
                          value={scheduleDraft.scheduledLocal}
                          onChange={(e) =>
                            setScheduleDraft((d) => ({ ...d, scheduledLocal: e.target.value }))
                          }
                          data-testid="bcast-datetime-input"
                          className="mt-1 w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0B1120] px-2.5 py-1.5 text-xs font-mono-num text-slate-900 dark:text-slate-100 focus:border-teal-500 focus:outline-none"
                        />
                      </label>

                      <label className="sm:col-span-3 text-[11px] font-semibold text-slate-600 dark:text-slate-400">
                        Repetir
                        <select
                          value={scheduleDraft.recurrence}
                          onChange={(e) =>
                            setScheduleDraft((d) => ({
                              ...d,
                              recurrence: e.target.value as CrmBroadcastRecurrence,
                            }))
                          }
                          className="mt-1 w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0B1120] px-2 py-1.5 text-xs text-slate-900 dark:text-slate-100 focus:border-teal-500 focus:outline-none"
                        >
                          {(
                            Object.keys(BROADCAST_RECURRENCE_LABELS) as CrmBroadcastRecurrence[]
                          ).map((k) => (
                            <option key={k} value={k}>
                              {BROADCAST_RECURRENCE_LABELS[k]}
                            </option>
                          ))}
                        </select>
                      </label>
                    </div>
                  }
                />
              </div>
            </form>
          ) : (
            /* Unified Split-Screen Scheduled Queue (Left) & Preview + Dispatch Status (Right) */
            <div className="apex-crm-card rounded-2xl overflow-hidden grid grid-cols-1 lg:grid-cols-12 items-stretch">
              {/* Left Pane: Search, Status Filter & Scheduled List */}
              <section className="lg:col-span-6 lg:border-r border-slate-200/80 dark:border-slate-800 flex flex-col bg-white dark:bg-[#0F172A]">
                <div className="px-5 pt-4 pb-3 border-b border-slate-100 dark:border-slate-800/80 space-y-3">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-baseline gap-2">
                      <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                        Fila de Agendamentos
                      </h3>
                      <span className="text-xs font-mono-num text-slate-500 dark:text-slate-400">
                        · {filteredScheduled.length}
                      </span>
                    </div>

                    <button
                      type="button"
                      onClick={openNewSchedule}
                      data-testid="bcast-new-schedule-btn"
                      className="apex-btn-primary inline-flex items-center gap-1.5 rounded-xl px-3.5 py-1.5 text-xs font-bold cursor-pointer whitespace-nowrap"
                    >
                      <Plus className="h-3.5 w-3.5" />
                      <span>Novo Agendamento</span>
                    </button>
                  </div>

                  <div className="relative">
                    <Search className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-slate-400" />
                    <input
                      type="text"
                      value={search}
                      onChange={(e) => setSearch(e.target.value)}
                      placeholder="Buscar agendamento..."
                      aria-label="Buscar agendamento"
                      data-testid="bcast-search-input"
                      className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50/80 dark:bg-[#0B1120] pl-9 pr-8 py-2 text-xs text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:border-teal-500 focus:bg-white dark:focus:bg-[#0B1120] focus:outline-none transition"
                    />
                    {search && (
                      <button
                        type="button"
                        onClick={() => setSearch('')}
                        aria-label="Limpar busca de agendamentos"
                        className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 cursor-pointer"
                      >
                        <X className="h-3.5 w-3.5" />
                      </button>
                    )}
                  </div>

                  <div
                    className="inline-flex items-center rounded-lg border border-slate-200/80 dark:border-slate-800 bg-slate-100 dark:bg-[#0B1120] p-0.5"
                    role="tablist"
                    aria-label="Filtrar status dos agendamentos"
                  >
                    {(
                      [
                        { id: 'todas', label: 'Todas' },
                        { id: 'agendado', label: 'Agendadas' },
                        { id: 'concluido', label: 'Executadas' },
                        { id: 'pausado', label: 'Pausadas' },
                      ] as const
                    ).map((tab) => {
                      const active = statusFilter === tab.id;
                      return (
                        <button
                          key={tab.id}
                          type="button"
                          role="tab"
                          aria-selected={active}
                          onClick={() => setStatusFilter(tab.id)}
                          className={`px-2.5 py-1 rounded-md text-xs font-semibold transition cursor-pointer whitespace-nowrap ${
                            active
                              ? 'bg-white dark:bg-teal-500/20 text-teal-800 dark:text-teal-200 shadow-2xs'
                              : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                          }`}
                        >
                          {tab.label}
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* Scrollable Campaign List */}
                <div className="flex-1 min-h-[340px] max-h-[520px] overflow-y-auto">
                  {filteredScheduled.length === 0 ? (
                    <div className="px-5 py-12 text-center space-y-3 text-xs text-slate-500 dark:text-slate-400">
                      <CalendarClock className="h-7 w-7 mx-auto text-slate-400" />
                      <p className="font-semibold text-slate-800 dark:text-slate-200">
                        Nenhum disparo agendado neste filtro
                      </p>
                      <button
                        type="button"
                        onClick={openNewSchedule}
                        className="apex-btn-primary inline-flex items-center gap-1.5 rounded-lg px-3.5 py-2 text-xs font-bold cursor-pointer"
                      >
                        <Plus className="h-3.5 w-3.5" />
                        <span>Criar Primeiro Agendamento</span>
                      </button>
                    </div>
                  ) : (
                    <div
                      className="divide-y divide-slate-100 dark:divide-slate-800/80"
                      data-testid="bcast-list"
                    >
                      {filteredScheduled.map((item) => {
                        const isSelected = selectedCampaign?.id === item.id;
                        const isRunning =
                          runningBroadcastId === item.id || item.status === 'enviando';
                        const statusInfo = getStatusDisplay(isRunning ? 'enviando' : item.status);
                        const resolvedCount = resolveBroadcastRecipients(
                          item,
                          crmState,
                          erpClients,
                        ).length;

                        return (
                          <div
                            key={item.id}
                            data-testid={`bcast-row-${item.id}`}
                            className={`px-5 py-3.5 transition-colors ${
                              isSelected
                                ? 'bg-teal-50/55 dark:bg-teal-500/10'
                                : 'hover:bg-slate-50/80 dark:hover:bg-slate-800/35'
                            }`}
                          >
                            <div className="flex items-start justify-between gap-3">
                              <button
                                type="button"
                                onClick={() => setSelectedId(item.id)}
                                className="min-w-0 flex-1 text-left cursor-pointer"
                              >
                                <div className="flex items-center gap-2 text-xs">
                                  <span
                                    className={`inline-flex items-center gap-1 font-bold shrink-0 ${statusInfo.textClass}`}
                                  >
                                    {statusInfo.icon === 'spin' ? (
                                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                                    ) : statusInfo.icon === 'ok' ? (
                                      <CheckCircle2 className="h-3.5 w-3.5" />
                                    ) : statusInfo.icon === 'err' ? (
                                      <XCircle className="h-3.5 w-3.5" />
                                    ) : statusInfo.icon === 'warn' ? (
                                      <AlertTriangle className="h-3.5 w-3.5" />
                                    ) : statusInfo.icon === 'pause' ? (
                                      <Pause className="h-3.5 w-3.5" />
                                    ) : (
                                      <Clock className="h-3.5 w-3.5" />
                                    )}
                                    <span>{statusInfo.label}</span>
                                  </span>
                                  <span className="text-slate-300 dark:text-slate-700">·</span>
                                  <span className="font-bold text-slate-900 dark:text-white truncate">
                                    {item.title}
                                  </span>
                                </div>

                                <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] text-slate-500 dark:text-slate-400">
                                  <span className="font-mono-num">
                                    {formatDateTimeBr(item.scheduledForIso)}
                                  </span>
                                  <span>·</span>
                                  <span className="inline-flex items-center gap-1">
                                    <Repeat className="h-3 w-3" />
                                    {BROADCAST_RECURRENCE_LABELS[item.recurrence]}
                                  </span>
                                  <span>·</span>
                                  <span className="font-mono-num font-semibold text-slate-700 dark:text-slate-300">
                                    {resolvedCount} contato(s)
                                  </span>
                                </div>

                                <p className="mt-1 text-xs text-slate-600 dark:text-slate-400 line-clamp-1">
                                  {item.messageTemplate}
                                </p>
                              </button>

                              <div className="flex items-center gap-1 shrink-0">
                                {(item.status === 'agendado' || item.status === 'pausado') && (
                                  <button
                                    type="button"
                                    onClick={() => handleTogglePause(item)}
                                    title={item.status === 'pausado' ? 'Retomar' : 'Pausar'}
                                    aria-label={`${item.status === 'pausado' ? 'Retomar' : 'Pausar'} ${item.title}`}
                                    className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-200/70 dark:hover:bg-slate-800 hover:text-slate-900 dark:hover:text-white cursor-pointer"
                                  >
                                    {item.status === 'pausado' ? (
                                      <Play className="h-3.5 w-3.5" />
                                    ) : (
                                      <Pause className="h-3.5 w-3.5" />
                                    )}
                                  </button>
                                )}

                                <button
                                  type="button"
                                  onClick={() => openEditSchedule(item)}
                                  title={`Editar ${item.title}`}
                                  aria-label={`Editar ${item.title}`}
                                  className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-200/70 dark:hover:bg-slate-800 hover:text-slate-900 dark:hover:text-white cursor-pointer"
                                >
                                  <Edit3 className="h-3.5 w-3.5" />
                                </button>

                                <button
                                  type="button"
                                  onClick={() => handleDuplicate(item)}
                                  title={`Duplicar ${item.title}`}
                                  aria-label={`Duplicar ${item.title}`}
                                  className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-200/70 dark:hover:bg-slate-800 hover:text-slate-900 dark:hover:text-white cursor-pointer"
                                >
                                  <Copy className="h-3.5 w-3.5" />
                                </button>

                                <button
                                  type="button"
                                  onClick={() => handleDelete(item)}
                                  title={`Excluir ${item.title}`}
                                  aria-label={`Excluir ${item.title}`}
                                  className="rounded-lg p-1.5 text-slate-500 hover:bg-rose-50 dark:hover:bg-rose-500/15 hover:text-rose-600 dark:hover:text-rose-400 cursor-pointer"
                                >
                                  <Trash2 className="h-3.5 w-3.5" />
                                </button>
                              </div>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              </section>

              {/* Right Pane: Live Message Preview & Dispatch Status */}
              <aside
                className="lg:col-span-6 flex flex-col bg-slate-50/55 dark:bg-[#0B1120]/55"
                data-testid="bcast-detail-inspector"
              >
                {!selectedCampaign ? (
                  <div className="flex-1 flex items-center justify-center p-10 text-center text-xs text-slate-500 dark:text-slate-400">
                    Selecione um agendamento à esquerda para visualizar o preview e o status de disparo.
                  </div>
                ) : (() => {
                  const isRunning =
                    runningBroadcastId === selectedCampaign.id ||
                    selectedCampaign.status === 'enviando';
                  const statusInfo = getStatusDisplay(
                    isRunning ? 'enviando' : selectedCampaign.status,
                  );
                  const totalTarget =
                    selectedCampaign.results.length || selectedResolved.length || 0;
                  const deliveryPct =
                    totalTarget > 0
                      ? Math.min(100, Math.round((selectedCampaign.sentCount / totalTarget) * 100))
                      : 0;
                  const previewRecipient = selectedResolved[0] || {
                    name: 'Cliente',
                    company: 'Empresa',
                    phone: '',
                  };

                  return (
                    <>
                      {/* Dispatch Status Header */}
                      <div className="px-5 pt-4 pb-3 border-b border-slate-200/70 dark:border-slate-800/80 space-y-3">
                        <div className="flex flex-wrap items-start justify-between gap-3">
                          <div className="min-w-0 flex-1">
                            <div className={`text-xs font-bold ${statusInfo.textClass}`}>
                              {statusInfo.label}
                              <span className="font-mono-num font-normal text-slate-500 dark:text-slate-400">
                                {' '}
                                · {formatDateTimeBr(selectedCampaign.scheduledForIso)}
                              </span>
                            </div>
                            <h4 className="mt-0.5 text-sm font-bold text-slate-900 dark:text-white truncate">
                              {selectedCampaign.title}
                            </h4>
                            {(selectedCampaign.empresaNome ||
                              selectedCampaign.nichoLabel ||
                              selectedCampaign.fluxoNome) && (
                              <div className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400 truncate">
                                {[
                                  selectedCampaign.empresaNome,
                                  selectedCampaign.nichoLabel,
                                  selectedCampaign.fluxoNome
                                    ? `Fluxo: ${selectedCampaign.fluxoNome}`
                                    : null,
                                ]
                                  .filter(Boolean)
                                  .join(' · ')}
                              </div>
                            )}
                          </div>

                          <button
                            type="button"
                            disabled={isRunningAny}
                            onClick={() =>
                              void onExecuteBroadcast(selectedCampaign.id, {
                                simulatePreview: !whatsappConnected,
                              })
                            }
                            data-testid={`bcast-run-now-${selectedCampaign.id}`}
                            className="apex-btn-primary inline-flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-bold cursor-pointer disabled:opacity-50 whitespace-nowrap shrink-0"
                          >
                            {isRunning ? (
                              <Loader2 className="h-3.5 w-3.5 animate-spin" />
                            ) : (
                              <Send className="h-3.5 w-3.5" />
                            )}
                            <span>{whatsappConnected ? 'Disparar Agora' : 'Simular Envio'}</span>
                          </button>
                        </div>

                        {/* Unboxed 3-Metric Row + Progress Bar */}
                        <div className="grid grid-cols-3 divide-x divide-slate-200/80 dark:divide-slate-800 py-1.5 text-center">
                          <div>
                            <div className="text-[11px] text-slate-500 dark:text-slate-400">
                              Destinatários
                            </div>
                            <div className="text-sm font-bold text-slate-900 dark:text-white font-mono-num tabular-nums">
                              {totalTarget}
                            </div>
                          </div>
                          <div>
                            <div className="text-[11px] text-slate-500 dark:text-slate-400">
                              Enviadas
                            </div>
                            <div className="text-sm font-bold text-emerald-700 dark:text-emerald-400 font-mono-num tabular-nums">
                              {selectedCampaign.sentCount}
                            </div>
                          </div>
                          <div>
                            <div className="text-[11px] text-slate-500 dark:text-slate-400">
                              Falhas
                            </div>
                            <div className="text-sm font-bold text-rose-600 dark:text-rose-400 font-mono-num tabular-nums">
                              {selectedCampaign.failedCount}
                            </div>
                          </div>
                        </div>

                        <div className="h-1 w-full rounded-full bg-slate-200/80 dark:bg-slate-800 overflow-hidden">
                          <div
                            className={`h-full rounded-full transition-all duration-300 ${
                              isRunning
                                ? 'w-2/3 animate-pulse bg-teal-500'
                                : deliveryPct > 0
                                  ? 'bg-emerald-500'
                                  : 'bg-sky-500/70'
                            }`}
                            style={
                              !isRunning
                                ? { width: `${deliveryPct > 0 ? deliveryPct : 12}%` }
                                : undefined
                            }
                          />
                        </div>

                        <div className="flex items-center justify-between gap-2 text-xs">
                          <span className="text-slate-600 dark:text-slate-400">
                            {selectedCampaign.allowResendToDispatched
                              ? 'Reenvio liberado para já disparados'
                              : `Pula já disparados${selectedPolicy && selectedPolicy.skippedAlreadyDispatched.length > 0 ? ` (${selectedPolicy.skippedAlreadyDispatched.length})` : ''}`}
                          </span>
                          <button
                            type="button"
                            onClick={() => handleToggleCampaignResend(selectedCampaign)}
                            data-testid="bcast-inspector-resend-toggle"
                            className="inline-flex items-center gap-1 font-semibold text-teal-700 dark:text-teal-300 hover:underline cursor-pointer whitespace-nowrap"
                          >
                            {selectedCampaign.allowResendToDispatched ? (
                              <>
                                <ShieldCheck className="h-3.5 w-3.5" />
                                <span>Ativar proteção</span>
                              </>
                            ) : (
                              <>
                                <RefreshCw className="h-3.5 w-3.5" />
                                <span>Liberar reenvio</span>
                              </>
                            )}
                          </button>
                        </div>
                      </div>

                      {/* Live Message Preview + Highlighted Recipients */}
                      <div className="flex-1 px-5 py-4 space-y-4 overflow-y-auto max-h-[420px]">
                        <div className="space-y-1.5">
                          <span className="text-xs font-bold text-slate-900 dark:text-white">
                            Preview da mensagem
                          </span>
                          <div className="rounded-2xl bg-teal-50/85 dark:bg-[#0E2A2D] border border-teal-200/75 dark:border-teal-500/25 p-3.5 space-y-2">
                            <div className="text-xs text-slate-900 dark:text-slate-100 whitespace-pre-wrap leading-relaxed">
                              {interpolateBroadcastTemplate(
                                selectedCampaign.messageTemplate,
                                previewRecipient,
                              )}
                            </div>
                            {selectedCampaign.buttons && selectedCampaign.buttons.length > 0 && (
                              <div className="pt-2 border-t border-teal-200/70 dark:border-white/10 flex flex-wrap gap-1.5">
                                {selectedCampaign.buttons.map((btn) => (
                                  <span
                                    key={btn.id}
                                    className={`inline-flex items-center gap-1 rounded-lg border px-2.5 py-1 text-[11px] font-bold ${getInteractiveButtonClasses(btn)}`}
                                  >
                                    {renderButtonActionIcon(btn.action, 'h-3 w-3')}
                                    <span>{btn.label}</span>
                                  </span>
                                ))}
                              </div>
                            )}
                          </div>
                        </div>

                        <div className="space-y-2">
                          <div className="text-xs font-bold text-slate-700 dark:text-slate-300">
                            {selectedCampaign.results.length > 0
                              ? `Status por contato (${selectedCampaign.results.length})`
                              : `Na fila (${selectedResolved.length})`}
                          </div>

                          <div className="divide-y divide-slate-200/70 dark:divide-slate-800/80 rounded-xl border border-slate-200/80 dark:border-slate-800 bg-white dark:bg-[#0F172A] overflow-hidden">
                            {selectedCampaign.results.length > 0 ? (
                              selectedCampaign.results.map((res, idx) => {
                                const rec = getContactDispatchRecord(
                                  res.contactPhone,
                                  dispatchedRegistry,
                                );
                                const highlighted = res.status === 'enviado' || Boolean(rec);
                                return (
                                  <div
                                    key={`${res.contactPhone}-${idx}`}
                                    data-testid={`bcast-inspector-result-${idx}`}
                                    data-highlighted={highlighted ? 'true' : 'false'}
                                    className={`px-3.5 py-2.5 flex items-center justify-between gap-2 text-xs ${
                                      highlighted ? 'bg-emerald-50/75 dark:bg-emerald-500/10' : ''
                                    }`}
                                  >
                                    <div className="flex items-center gap-2 min-w-0">
                                      {res.status === 'enviado' ? (
                                        <Check className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400 shrink-0" />
                                      ) : (
                                        <XCircle className="h-3.5 w-3.5 text-rose-600 dark:text-rose-400 shrink-0" />
                                      )}
                                      <div className="min-w-0">
                                        <div className="font-semibold text-slate-900 dark:text-white truncate">
                                          {res.contactName}
                                          {rec && (
                                            <span className="ml-1.5 text-[11px] font-bold text-emerald-700 dark:text-emerald-300">
                                              · Disparado {rec.dispatchCount}×
                                            </span>
                                          )}
                                        </div>
                                        <div className="text-[11px] font-mono-num text-slate-500 dark:text-slate-400 truncate">
                                          {res.contactPhone}
                                        </div>
                                      </div>
                                    </div>
                                    {res.contactId && (
                                      <button
                                        type="button"
                                        onClick={() => onOpenContactChat(res.contactId!)}
                                        className="inline-flex items-center gap-1 text-[11px] font-semibold text-teal-700 dark:text-teal-300 hover:underline cursor-pointer shrink-0"
                                      >
                                        <MessageSquare className="h-3 w-3" />
                                        <span>Chat</span>
                                      </button>
                                    )}
                                  </div>
                                );
                              })
                            ) : selectedResolved.length > 0 ? (
                              selectedResolved.map((rec) => {
                                const dispatchRec = getContactDispatchRecord(
                                  rec.phone,
                                  dispatchedRegistry,
                                );
                                const isDispatched = Boolean(dispatchRec);
                                return (
                                  <div
                                    key={rec.phoneDigits}
                                    data-highlighted={isDispatched ? 'true' : 'false'}
                                    className={`px-3.5 py-2.5 flex items-center justify-between gap-2 text-xs ${
                                      isDispatched ? 'bg-emerald-50/75 dark:bg-emerald-500/10' : ''
                                    }`}
                                  >
                                    <div className="min-w-0">
                                      <div className="font-semibold text-slate-900 dark:text-white truncate">
                                        {rec.name}
                                        {isDispatched && (
                                          <span className="ml-1.5 text-[11px] font-bold text-emerald-700 dark:text-emerald-300">
                                            · Já disparado ({dispatchRec!.dispatchCount}×)
                                          </span>
                                        )}
                                      </div>
                                      <div className="text-[11px] font-mono-num text-slate-500 dark:text-slate-400 truncate">
                                        {rec.phone}
                                      </div>
                                    </div>
                                    <span
                                      className={`text-[11px] font-semibold shrink-0 ${
                                        isDispatched
                                          ? selectedCampaign.allowResendToDispatched
                                            ? 'text-amber-700 dark:text-amber-300'
                                            : 'text-emerald-700 dark:text-emerald-300'
                                          : 'text-slate-500 dark:text-slate-400'
                                      }`}
                                    >
                                      {isDispatched
                                        ? selectedCampaign.allowResendToDispatched
                                          ? 'Reenvio'
                                          : 'Pulado'
                                        : 'Aguardando'}
                                    </span>
                                  </div>
                                );
                              })
                            ) : (
                              <div className="p-4 text-center text-xs text-slate-500 dark:text-slate-400">
                                Nenhum contato resolvido.
                              </div>
                            )}
                          </div>
                        </div>
                      </div>
                    </>
                  );
                })()}
              </aside>
            </div>
          )}
        </div>
      )}
    </div>
  );
};
