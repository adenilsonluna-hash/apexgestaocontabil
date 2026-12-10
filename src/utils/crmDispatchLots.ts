import type { Client, ProviderConfig } from '../types/apex';
import type {
  CrmApexState,
  CrmAttendanceContextIds,
  CrmBroadcastDispatchMode,
  CrmBusinessNicheId,
  CrmDispatchLot,
  CrmDispatchLotHistoryEvent,
  CrmDispatchLotRecipient,
  CrmDispatchLotStatus,
  CrmFlowSessionState,
  CrmIsolatedAttendanceThread,
  CrmIsolatedMemoryEntry,
  CrmLeadFlow,
  CrmMessageButton,
} from '../types/crmApex';
import type { ResolvedBroadcastRecipient } from './crmScheduledBroadcasts';
import { interpolateBroadcastTemplate } from './crmScheduledBroadcasts';
import { canonicalPhoneMatchKey } from './crmContactsSync';
import { getNichePreset } from './crmNiches';
import { uid } from './format';

export interface CrmCompanyOption {
  id: string;
  code: string;
  name: string;
  active: boolean;
  cnae?: string;
  isOffice?: boolean;
}

export interface PreDispatchValidationIssue {
  field:
    | 'empresa'
    | 'nicho'
    | 'fluxo'
    | 'mensagens'
    | 'condicoes'
    | 'contatos'
    | 'configuracoes';
  message: string;
}

export interface PreDispatchCheckItem {
  id: string;
  label: string;
  ok: boolean;
  detail: string;
}

export interface PreDispatchValidationResult {
  valid: boolean;
  errors: PreDispatchValidationIssue[];
  warnings: string[];
  checks: PreDispatchCheckItem[];
}

export const OFFICE_FALLBACK_COMPANY_ID = 'emp-escritorio-padrao';

/**
 * Builds the list of selectable companies (empresa_id) from ERP clients + office profile.
 * Preserves existing records and guarantees at least one valid active company.
 */
export function buildCrmCompanyOptions(
  erpClients: Client[] = [],
  officeProfile?: Partial<ProviderConfig>,
  fallbackBusinessName = 'APEX Inteligência Empresarial',
): CrmCompanyOption[] {
  const options: CrmCompanyOption[] = [];
  const seen = new Set<string>();

  for (const client of erpClients || []) {
    if (!client?.id || seen.has(client.id)) continue;
    seen.add(client.id);
    const active = client.st !== 'inativo';
    options.push({
      id: client.id,
      code: client.codigo || client.id.slice(0, 8).toUpperCase(),
      name: client.nome?.trim() || 'Empresa sem nome',
      active,
      cnae: client.cnae,
      isOffice: Boolean(client.isSelfOffice),
    });
  }

  const officeName = officeProfile?.nome?.trim() || fallbackBusinessName;
  const hasOffice = options.some((o) => o.isOffice);
  if (!hasOffice && officeName) {
    options.unshift({
      id: OFFICE_FALLBACK_COMPANY_ID,
      code: 'CLI-000',
      name: officeName,
      active: true,
      cnae: 'Escritório Principal',
      isOffice: true,
    });
  }

  return options;
}

/**
 * Deterministic unique key tying every conversation/memory strictly to:
 * empresa_id + nicho_id + fluxo_id + campanha_id + lote_id + contato_id.
 */
export function buildAttendanceContextKey(ids: {
  empresa_id: string;
  nicho_id: CrmBusinessNicheId | string;
  fluxo_id: string;
  campanha_id: string;
  lote_id: string;
  contato_id: string;
}): string {
  const clean = (v: string) =>
    String(v || 'none')
      .trim()
      .replace(/[|\s]+/g, '_');
  return [
    `emp:${clean(ids.empresa_id)}`,
    `nic:${clean(ids.nicho_id)}`,
    `flw:${clean(ids.fluxo_id)}`,
    `cmp:${clean(ids.campanha_id)}`,
    `lot:${clean(ids.lote_id)}`,
    `cnt:${clean(ids.contato_id)}`,
  ].join('|');
}

/**
 * Generates a human-readable unique batch code with date/time + random suffix.
 */
export function buildDispatchLotCode(nowDate: Date = new Date()): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  const y = nowDate.getFullYear();
  const m = pad(nowDate.getMonth() + 1);
  const d = pad(nowDate.getDate());
  const hh = pad(nowDate.getHours());
  const mm = pad(nowDate.getMinutes());
  const suffix = uid().replace(/[^a-zA-Z0-9]/g, '').slice(-4).toUpperCase().padStart(4, '0');
  return `LOT-${y}${m}${d}-${hh}${mm}-${suffix}`;
}

/**
 * Validates that Company, Niche, Flow, Messages, Conditions, Contacts and Settings
 * are properly linked, active and consistent BEFORE allowing any dispatch to start.
 */
export function validatePreDispatchConfiguration(params: {
  company: CrmCompanyOption | null | undefined;
  nicheId: CrmBusinessNicheId | '' | null | undefined;
  flow: CrmLeadFlow | null | undefined;
  messageTemplate: string;
  recipients: ResolvedBroadcastRecipient[];
  intervalSeconds: number;
  dispatchMode: CrmBroadcastDispatchMode;
  scheduledForIso?: string;
}): PreDispatchValidationResult {
  const {
    company,
    nicheId,
    flow,
    messageTemplate,
    recipients,
    intervalSeconds,
    dispatchMode,
    scheduledForIso,
  } = params;

  const errors: PreDispatchValidationIssue[] = [];
  const warnings: string[] = [];

  // 1. Company validation
  const companyOk = Boolean(company && company.id && company.active);
  if (!company) {
    errors.push({
      field: 'empresa',
      message: 'Selecione uma empresa responsável antes de iniciar o disparo.',
    });
  } else if (!company.active) {
    errors.push({
      field: 'empresa',
      message: `A empresa "${company.name}" está inativa. Ative o cadastro ou selecione outra empresa ativa.`,
    });
  }

  // 2. Niche validation
  const nichePreset = nicheId ? getNichePreset(nicheId) : null;
  const nicheOk = Boolean(nicheId && nichePreset);
  if (!nicheOk) {
    errors.push({
      field: 'nicho',
      message: 'Selecione o nicho da campanha para garantir o isolamento do atendimento.',
    });
  }

  // 3. Flow validation & linkage to company and niche
  let flowOk = true;
  if (!flow) {
    flowOk = false;
    errors.push({
      field: 'fluxo',
      message: 'Selecione um fluxo de atendimento ativo vinculado à empresa e ao nicho.',
    });
  } else {
    if (!flow.enabled) {
      flowOk = false;
      errors.push({
        field: 'fluxo',
        message: `O fluxo "${flow.name}" está inativo. Ative o fluxo na área de Fluxos antes de disparar.`,
      });
    }
    if (company && flow.empresa_id && flow.empresa_id !== company.id) {
      flowOk = false;
      errors.push({
        field: 'fluxo',
        message: `Inconsistência de empresa: o fluxo "${flow.name}" pertence à empresa "${flow.empresaNome || flow.empresa_id}" e não pode ser usado pela empresa "${company.name}".`,
      });
    }
    if (company && !flow.empresa_id) {
      warnings.push(
        `O fluxo "${flow.name}" ainda não tinha empresa fixa e será vinculado isoladamente à "${company.name}" neste lote.`,
      );
    }
    if (nicheId && flow.nicheId !== nicheId) {
      flowOk = false;
      const flowNicheLabel = getNichePreset(flow.nicheId).shortLabel;
      const selectedNicheLabel = getNichePreset(nicheId).shortLabel;
      errors.push({
        field: 'nicho',
        message: `Inconsistência de nicho: o fluxo "${flow.name}" é do nicho "${flowNicheLabel}", diferente do nicho selecionado ("${selectedNicheLabel}").`,
      });
    }
  }

  // 4. Flow steps, messages and conditions integrity
  let messagesOk = Boolean(messageTemplate && messageTemplate.trim().length > 0);
  if (!messagesOk) {
    errors.push({
      field: 'mensagens',
      message: 'Escreva a mensagem inicial do disparo antes de confirmar o envio.',
    });
  }

  let conditionsOk = true;
  if (flow) {
    const steps = flow.steps || [];
    if (steps.length === 0) {
      messagesOk = false;
      errors.push({
        field: 'mensagens',
        message: `O fluxo "${flow.name}" não possui etapas configuradas.`,
      });
    } else {
      const stepIds = new Set(steps.map((s) => s.id));
      for (const step of steps) {
        if (
          (step.type === 'mensagem' || step.type === 'coleta_dados') &&
          !step.message?.trim()
        ) {
          messagesOk = false;
          errors.push({
            field: 'mensagens',
            message: `A etapa "${step.title}" do fluxo "${flow.name}" está sem mensagem configurada.`,
          });
        }
        if (step.type === 'menu_opcoes') {
          if (!step.options || step.options.length === 0) {
            conditionsOk = false;
            errors.push({
              field: 'condicoes',
              message: `O menu "${step.title}" do fluxo "${flow.name}" não possui opções configuradas.`,
            });
          }
        }
        if (step.type === 'condicao') {
          if (!step.conditionField?.trim()) {
            conditionsOk = false;
            errors.push({
              field: 'condicoes',
              message: `A condição "${step.title}" do fluxo "${flow.name}" não define o campo avaliado.`,
            });
          }
          if (step.trueNextStepId && !stepIds.has(step.trueNextStepId)) {
            conditionsOk = false;
            errors.push({
              field: 'condicoes',
              message: `A condição "${step.title}" aponta para uma etapa positiva inexistente.`,
            });
          }
          if (step.falseNextStepId && !stepIds.has(step.falseNextStepId)) {
            conditionsOk = false;
            errors.push({
              field: 'condicoes',
              message: `A condição "${step.title}" aponta para uma etapa alternativa inexistente.`,
            });
          }
        }
      }
    }
  }

  // 5. Contacts validation
  const validRecipients = (recipients || []).filter(
    (r) => r.phoneDigits && r.phoneDigits.replace(/\D/g, '').length >= 10,
  );
  const contactsOk = validRecipients.length > 0;
  if (!contactsOk) {
    errors.push({
      field: 'contatos',
      message: 'Selecione pelo menos um contato elegível com número de WhatsApp válido.',
    });
  } else if (validRecipients.length < recipients.length) {
    warnings.push(
      `${recipients.length - validRecipients.length} contato(s) com telefone incompleto serão ignorados.`,
    );
  }

  // 6. Execution settings validation
  let settingsOk = true;
  if (!Number.isFinite(intervalSeconds) || intervalSeconds < 1 || intervalSeconds > 60) {
    settingsOk = false;
    errors.push({
      field: 'configuracoes',
      message: 'Configure um intervalo válido entre envios (de 1 a 60 segundos).',
    });
  }
  if (dispatchMode === 'agendado') {
    const parsedTime = scheduledForIso ? Date.parse(scheduledForIso) : Number.NaN;
    if (Number.isNaN(parsedTime)) {
      settingsOk = false;
      errors.push({
        field: 'configuracoes',
        message: 'Informe uma data e horário válidos para o disparo agendado.',
      });
    }
  }

  const checks: PreDispatchCheckItem[] = [
    {
      id: 'empresa',
      label: 'Empresa vinculada e ativa',
      ok: companyOk,
      detail: company ? `${company.name} (${company.code})` : 'Nenhuma empresa selecionada',
    },
    {
      id: 'nicho',
      label: 'Nicho compatível',
      ok: nicheOk && (!flow || flow.nicheId === nicheId),
      detail: nichePreset ? nichePreset.shortLabel : 'Não selecionado',
    },
    {
      id: 'fluxo',
      label: 'Fluxo ativo e exclusivo',
      ok: flowOk,
      detail: flow
        ? `${flow.name} · ${flow.enabled ? 'Ativo' : 'Inativo'}`
        : 'Nenhum fluxo selecionado',
    },
    {
      id: 'mensagens',
      label: 'Mensagens e condições íntegras',
      ok: messagesOk && conditionsOk,
      detail: flow ? `${flow.steps.length} etapa(s) válidas` : 'Aguardando fluxo',
    },
    {
      id: 'contatos',
      label: 'Contatos elegíveis',
      ok: contactsOk,
      detail: `${validRecipients.length} contato(s) pronto(s)`,
    },
    {
      id: 'configuracoes',
      label: 'Configurações de envio',
      ok: settingsOk,
      detail: `Intervalo ${intervalSeconds}s`,
    },
  ];

  return {
    valid: errors.length === 0,
    errors,
    warnings,
    checks,
  };
}

/**
 * Recomputes all lot counters strictly from the recipients list.
 */
export function recomputeLotCounters(lot: CrmDispatchLot): CrmDispatchLot {
  let sentCount = 0;
  let pendingCount = 0;
  let repliedCount = 0;
  let failedCount = 0;

  for (const r of lot.recipients) {
    if (r.status === 'pendente') {
      pendingCount += 1;
    } else if (r.status === 'enviado') {
      sentCount += 1;
    } else if (r.status === 'respondido') {
      sentCount += 1;
      repliedCount += 1;
    } else if (r.status === 'falha') {
      failedCount += 1;
    }
  }

  return {
    ...lot,
    totalContacts: lot.recipients.length,
    sentCount,
    pendingCount,
    repliedCount,
    failedCount,
  };
}

/**
 * Always creates a brand-new, independent Dispatch Lot (lote_id) with isolated recipient contexts,
 * even when reusing the exact same campaign or flow.
 */
export function createIndependentDispatchLot(params: {
  campanha_id: string;
  campanhaTitulo: string;
  empresa_id: string;
  empresaNome: string;
  nicho_id: CrmBusinessNicheId;
  nichoLabel: string;
  fluxo_id: string;
  fluxoNome: string;
  dispatchMode: CrmBroadcastDispatchMode;
  isPreviewRun?: boolean;
  createdBy: string;
  intervalSeconds: number;
  messageTemplate: string;
  buttons?: CrmMessageButton[];
  recipients: ResolvedBroadcastRecipient[];
  nowIso?: string;
}): CrmDispatchLot {
  const nowIso = params.nowIso || new Date().toISOString();
  const nowDate = new Date(nowIso);
  const loteId = `lote-${uid()}`;
  const codigo = buildDispatchLotCode(nowDate);

  const lotRecipients: CrmDispatchLotRecipient[] = params.recipients.map((rec, idx) => {
    const contatoId = rec.contactId || `ct-phone-${rec.phoneDigits || idx}`;
    const phoneKey = canonicalPhoneMatchKey(rec.phoneDigits || rec.phone) || rec.phoneDigits;
    const contextKey = buildAttendanceContextKey({
      empresa_id: params.empresa_id,
      nicho_id: params.nicho_id,
      fluxo_id: params.fluxo_id,
      campanha_id: params.campanha_id,
      lote_id: loteId,
      contato_id: contatoId,
    });
    return {
      contato_id: contatoId,
      contactName: rec.name,
      contactPhone: rec.phone,
      phoneDigits: rec.phoneDigits,
      phoneKey,
      whatsappJid: rec.whatsappJid,
      company: rec.company,
      status: 'pendente',
      renderedBody: interpolateBroadcastTemplate(params.messageTemplate, rec),
      contextKey,
    };
  });

  const createdEvent: CrmDispatchLotHistoryEvent = {
    id: `ev-${uid()}`,
    timestampIso: nowIso,
    action: 'lote_criado',
    detail: `Lote ${codigo} criado com ${lotRecipients.length} contato(s) · Empresa: ${params.empresaNome} · Nicho: ${params.nichoLabel} · Fluxo: ${params.fluxoNome}.`,
  };

  return recomputeLotCounters({
    id: loteId,
    codigo,
    campanha_id: params.campanha_id,
    campanhaTitulo: params.campanhaTitulo,
    empresa_id: params.empresa_id,
    empresaNome: params.empresaNome,
    nicho_id: params.nicho_id,
    nichoLabel: params.nichoLabel,
    fluxo_id: params.fluxo_id,
    fluxoNome: params.fluxoNome,
    dispatchMode: params.dispatchMode,
    isPreviewRun: params.isPreviewRun,
    status: 'aguardando',
    createdAtIso: nowIso,
    updatedAtIso: nowIso,
    createdBy: params.createdBy || 'Equipe APEX',
    intervalSeconds: Math.max(1, Math.min(60, Number(params.intervalSeconds) || 4)),
    messageTemplate: params.messageTemplate,
    buttons: params.buttons && params.buttons.length > 0 ? params.buttons : undefined,
    totalContacts: lotRecipients.length,
    sentCount: 0,
    pendingCount: lotRecipients.length,
    repliedCount: 0,
    failedCount: 0,
    recipients: lotRecipients,
    history: [createdEvent],
  });
}

function appendLotEvent(
  lot: CrmDispatchLot,
  action: CrmDispatchLotHistoryEvent['action'],
  detail: string,
  timestampIso: string,
): CrmDispatchLotHistoryEvent[] {
  const ev: CrmDispatchLotHistoryEvent = {
    id: `ev-${uid()}`,
    timestampIso,
    action,
    detail,
  };
  return [ev, ...(lot.history || [])].slice(0, 80);
}

export function markLotExecutionStarted(
  lot: CrmDispatchLot,
  nowIso: string = new Date().toISOString(),
): CrmDispatchLot {
  return recomputeLotCounters({
    ...lot,
    status: 'em_execucao',
    startedAtIso: lot.startedAtIso || nowIso,
    updatedAtIso: nowIso,
    history: appendLotEvent(
      lot,
      'execucao_iniciada',
      `Execução do lote ${lot.codigo} iniciada (${lot.pendingCount} pendente(s)).`,
      nowIso,
    ),
  });
}

export function pauseDispatchLot(
  lot: CrmDispatchLot,
  nowIso: string = new Date().toISOString(),
  reason?: string,
): CrmDispatchLot {
  if (lot.status === 'encerrado' || lot.status === 'concluido') return lot;
  const recomputed = recomputeLotCounters(lot);
  return {
    ...recomputed,
    status: 'pausado',
    pausedAtIso: nowIso,
    updatedAtIso: nowIso,
    history: appendLotEvent(
      recomputed,
      'lote_pausado',
      reason ||
        `Lote ${lot.codigo} pausado com ${recomputed.pendingCount} contato(s) pendente(s).`,
      nowIso,
    ),
  };
}

export function resumeDispatchLot(
  lot: CrmDispatchLot,
  nowIso: string = new Date().toISOString(),
): CrmDispatchLot {
  if (lot.status !== 'pausado') return lot;
  const recomputed = recomputeLotCounters(lot);
  if (recomputed.pendingCount === 0) {
    return finalizeLotIfFinished(recomputed, nowIso);
  }
  return {
    ...recomputed,
    status: 'em_execucao',
    resumedAtIso: nowIso,
    updatedAtIso: nowIso,
    history: appendLotEvent(
      recomputed,
      'lote_retomado',
      `Lote ${lot.codigo} retomado a partir de ${recomputed.pendingCount} contato(s) pendente(s).`,
      nowIso,
    ),
  };
}

export function terminateDispatchLot(
  lot: CrmDispatchLot,
  nowIso: string = new Date().toISOString(),
  reason?: string,
): CrmDispatchLot {
  if (lot.status === 'encerrado') return lot;
  let cancelledCount = 0;
  const nextRecipients = lot.recipients.map((r) => {
    if (r.status === 'pendente') {
      cancelledCount += 1;
      return {
        ...r,
        status: 'cancelado' as const,
      };
    }
    return r;
  });

  const recomputed = recomputeLotCounters({
    ...lot,
    recipients: nextRecipients,
  });

  return {
    ...recomputed,
    status: 'encerrado',
    endedAtIso: nowIso,
    updatedAtIso: nowIso,
    history: appendLotEvent(
      recomputed,
      'lote_encerrado',
      reason ||
        `Lote ${lot.codigo} encerrado manualmente (${recomputed.sentCount} enviada(s), ${cancelledCount} cancelada(s)).`,
      nowIso,
    ),
  };
}

export function recordLotRecipientDelivery(
  lot: CrmDispatchLot,
  contatoId: string,
  outcome: {
    delivered: boolean;
    renderedBody?: string;
    errorMessage?: string;
    nowIso?: string;
  },
): CrmDispatchLot {
  const nowIso = outcome.nowIso || new Date().toISOString();
  let targetName = '';
  const nextRecipients = lot.recipients.map((r) => {
    if (r.contato_id !== contatoId) return r;
    targetName = r.contactName;
    if (r.status === 'respondido') return r;
    return {
      ...r,
      status: outcome.delivered ? ('enviado' as const) : ('falha' as const),
      renderedBody: outcome.renderedBody ?? r.renderedBody,
      sentAtIso: nowIso,
      errorMessage: outcome.delivered ? undefined : outcome.errorMessage,
    };
  });

  const recomputed = recomputeLotCounters({
    ...lot,
    recipients: nextRecipients,
    updatedAtIso: nowIso,
  });

  if (!outcome.delivered) {
    return {
      ...recomputed,
      history: appendLotEvent(
        recomputed,
        'falha_envio',
        `Falha ao enviar para ${targetName || contatoId}: ${outcome.errorMessage || 'erro desconhecido'}.`,
        nowIso,
      ),
    };
  }

  return recomputed;
}

export function finalizeLotIfFinished(
  lot: CrmDispatchLot,
  nowIso: string = new Date().toISOString(),
): CrmDispatchLot {
  const recomputed = recomputeLotCounters(lot);
  if (recomputed.status === 'pausado' || recomputed.status === 'encerrado') {
    return recomputed;
  }
  if (recomputed.pendingCount > 0) {
    return recomputed;
  }

  const finalStatus: CrmDispatchLotStatus =
    recomputed.failedCount === 0
      ? 'concluido'
      : recomputed.sentCount > 0
        ? 'parcial'
        : 'falha';

  return {
    ...recomputed,
    status: finalStatus,
    endedAtIso: recomputed.endedAtIso || nowIso,
    updatedAtIso: nowIso,
    history: appendLotEvent(
      recomputed,
      'lote_concluido',
      `Lote ${lot.codigo} finalizado (${finalStatus}): ${recomputed.sentCount} enviada(s), ${recomputed.failedCount} falha(s), ${recomputed.repliedCount} respondida(s).`,
      nowIso,
    ),
  };
}

/**
 * Records an incoming customer reply on the exact isolated lot recipient without affecting any other lot.
 */
export function markLotRecipientReplied(
  lots: CrmDispatchLot[],
  params: {
    phoneKey: string;
    contactId?: string;
    replyBody: string;
    preferredLotId?: string;
    nowIso?: string;
  },
): {
  updatedLots: CrmDispatchLot[];
  matchedLot: CrmDispatchLot | null;
  matchedRecipient: CrmDispatchLotRecipient | null;
} {
  const nowIso = params.nowIso || new Date().toISOString();
  const cleanPhoneKey = canonicalPhoneMatchKey(params.phoneKey) || params.phoneKey;

  const findRecipientInLot = (lot: CrmDispatchLot) =>
    lot.recipients.find(
      (r) =>
        (r.status === 'enviado' || r.status === 'respondido') &&
        ((params.contactId && r.contato_id === params.contactId) ||
          (cleanPhoneKey && r.phoneKey === cleanPhoneKey)),
    );

  // Sort candidates: preferredLotId first, then most recently updated active/executed lot
  let targetLot: CrmDispatchLot | null = null;
  let targetRecipient: CrmDispatchLotRecipient | null = null;

  if (params.preferredLotId) {
    const pref = lots.find((l) => l.id === params.preferredLotId);
    const rec = pref ? findRecipientInLot(pref) : undefined;
    if (pref && rec) {
      targetLot = pref;
      targetRecipient = rec;
    }
  }

  if (!targetLot) {
    const ordered = [...lots].sort(
      (a, b) => Date.parse(b.updatedAtIso || b.createdAtIso) - Date.parse(a.updatedAtIso || a.createdAtIso),
    );
    for (const lot of ordered) {
      if (lot.status === 'encerrado') continue;
      const rec = findRecipientInLot(lot);
      if (rec) {
        targetLot = lot;
        targetRecipient = rec;
        break;
      }
    }
  }

  if (!targetLot || !targetRecipient) {
    return { updatedLots: lots, matchedLot: null, matchedRecipient: null };
  }

  let updatedMatchedLot: CrmDispatchLot | null = null;
  let updatedMatchedRec: CrmDispatchLotRecipient | null = null;

  const updatedLots = lots.map((lot) => {
    if (lot.id !== targetLot!.id) return lot;
    const wasAlreadyReplied = targetRecipient!.status === 'respondido';
    const nextRecipients = lot.recipients.map((r) => {
      if (r.contato_id !== targetRecipient!.contato_id) return r;
      const nextRec: CrmDispatchLotRecipient = {
        ...r,
        status: 'respondido',
        repliedAtIso: r.repliedAtIso || nowIso,
        replyExcerpt: params.replyBody.trim().slice(0, 140),
      };
      updatedMatchedRec = nextRec;
      return nextRec;
    });

    const recomputed = recomputeLotCounters({
      ...lot,
      recipients: nextRecipients,
      updatedAtIso: nowIso,
    });

    updatedMatchedLot = wasAlreadyReplied
      ? recomputed
      : {
          ...recomputed,
          history: appendLotEvent(
            recomputed,
            'contato_respondido',
            `${targetRecipient!.contactName} respondeu ao lote ${lot.codigo}: "${params.replyBody.trim().slice(0, 80)}".`,
            nowIso,
          ),
        };
    return updatedMatchedLot;
  });

  return {
    updatedLots,
    matchedLot: updatedMatchedLot,
    matchedRecipient: updatedMatchedRec,
  };
}

/**
 * Appends a message strictly inside the isolated memory thread identified by context.contextKey.
 * Never touches or leaks into any other attendance context.
 */
export function appendIsolatedAttendanceMessage(
  memoryMap: Record<string, CrmIsolatedAttendanceThread> | undefined,
  context: CrmAttendanceContextIds,
  contactPhoneKey: string,
  entry: Omit<CrmIsolatedMemoryEntry, 'id'> & { id?: string },
): Record<string, CrmIsolatedAttendanceThread> {
  const prevMap = memoryMap || {};
  const existing = prevMap[context.contextKey];
  const msgEntry: CrmIsolatedMemoryEntry = {
    id: entry.id || `imem-${uid()}`,
    sender: entry.sender,
    senderName: entry.senderName,
    body: entry.body,
    createdAtIso: entry.createdAtIso,
  };

  const nextThread: CrmIsolatedAttendanceThread = existing
    ? {
        ...existing,
        messages: [...existing.messages, msgEntry].slice(-40),
        updatedAtIso: entry.createdAtIso,
      }
    : {
        contextKey: context.contextKey,
        empresa_id: context.empresa_id,
        nicho_id: context.nicho_id,
        fluxo_id: context.fluxo_id,
        campanha_id: context.campanha_id,
        lote_id: context.lote_id,
        contato_id: context.contato_id,
        contactPhoneKey,
        empresaNome: context.empresaNome,
        nichoLabel: context.nichoLabel,
        fluxoNome: context.fluxoNome,
        campanhaTitulo: context.campanhaTitulo,
        loteCodigo: context.loteCodigo,
        status: 'ativo',
        messages: [msgEntry],
        createdAtIso: entry.createdAtIso,
        updatedAtIso: entry.createdAtIso,
      };

  return {
    ...prevMap,
    [context.contextKey]: nextThread,
  };
}

/**
 * Reads ONLY the isolated message history belonging to a single attendance contextKey.
 */
export function getIsolatedAttendanceHistory(
  memoryMap: Record<string, CrmIsolatedAttendanceThread> | undefined,
  contextKey: string,
): CrmIsolatedMemoryEntry[] {
  if (!memoryMap || !contextKey) return [];
  const thread = memoryMap[contextKey];
  return thread ? [...thread.messages] : [];
}

/**
 * Resolves the active isolated attendance context (empresa_id, nicho_id, fluxo_id, campanha_id, lote_id, contato_id)
 * for an incoming WhatsApp message so simultaneous dispatches across companies/lots never collide.
 */
export function resolveActiveAttendanceContextForIncomingPhone(params: {
  crmState: CrmApexState;
  phoneKey: string;
  contactId: string;
  preferredLotId?: string;
}): {
  context: CrmAttendanceContextIds | null;
  sessionKey: string | null;
  existingSession: CrmFlowSessionState | null;
  boundFlow: CrmLeadFlow | null;
} {
  const { crmState, phoneKey, contactId, preferredLotId } = params;
  const cleanPhoneKey = canonicalPhoneMatchKey(phoneKey) || phoneKey;
  const flows = crmState.flows || [];
  const sessions = crmState.flowSessions || {};
  const lots = crmState.dispatchLots || [];

  // 1. If a specific lot is requested or matched from active lots for this contact, lock strictly to that lot's context!
  const candidateLots = preferredLotId
    ? lots.filter((l) => l.id === preferredLotId)
    : [...lots]
        .filter((l) => l.status !== 'encerrado')
        .sort(
          (a, b) =>
            Date.parse(b.updatedAtIso || b.createdAtIso) -
            Date.parse(a.updatedAtIso || a.createdAtIso),
        );

  for (const lot of candidateLots) {
    const rec = lot.recipients.find(
      (r) =>
        (r.status === 'enviado' || r.status === 'respondido') &&
        (r.contato_id === contactId || (cleanPhoneKey && r.phoneKey === cleanPhoneKey)),
    );
    if (rec) {
      const boundFlow = flows.find((f) => f.id === lot.fluxo_id) || null;
      const context: CrmAttendanceContextIds = {
        empresa_id: lot.empresa_id,
        nicho_id: lot.nicho_id,
        fluxo_id: lot.fluxo_id,
        campanha_id: lot.campanha_id,
        lote_id: lot.id,
        contato_id: rec.contato_id,
        contextKey: rec.contextKey,
        empresaNome: lot.empresaNome,
        nichoLabel: lot.nichoLabel,
        fluxoNome: lot.fluxoNome,
        campanhaTitulo: lot.campanhaTitulo,
        loteCodigo: lot.codigo,
      };
      const existingSession = sessions[rec.contextKey] || null;
      return {
        context,
        sessionKey: rec.contextKey,
        existingSession,
        boundFlow,
      };
    }
  }

  // 2. Otherwise check if there is an active isolated flowSession for this contact/phone
  const matchingSessionEntries = Object.entries(sessions)
    .filter(([key, sess]) => {
      if (!sess) return false;
      if (sess.contato_id && sess.contato_id === contactId) return true;
      if (key === cleanPhoneKey) return true;
      return false;
    })
    .sort(([, a], [, b]) => Date.parse(b.updatedAtIso || '') - Date.parse(a.updatedAtIso || ''));

  if (matchingSessionEntries.length > 0) {
    const [sessionKey, existingSession] = matchingSessionEntries[0];
    const boundFlow = flows.find((f) => f.id === existingSession.flowId) || null;
    if (boundFlow) {
      const empresaId = existingSession.empresa_id || boundFlow.empresa_id || OFFICE_FALLBACK_COMPANY_ID;
      const nichoId = existingSession.nicho_id || boundFlow.nicheId;
      const campanhaId = existingSession.campanha_id || 'organico';
      const loteId = existingSession.lote_id || 'organico';
      const contextKey =
        existingSession.contextKey ||
        buildAttendanceContextKey({
          empresa_id: empresaId,
          nicho_id: nichoId,
          fluxo_id: boundFlow.id,
          campanha_id: campanhaId,
          lote_id: loteId,
          contato_id: contactId,
        });
      return {
        context: {
          empresa_id: empresaId,
          nicho_id: nichoId,
          fluxo_id: boundFlow.id,
          campanha_id: campanhaId,
          lote_id: loteId,
          contato_id: contactId,
          contextKey,
          empresaNome: boundFlow.empresaNome,
          nichoLabel: getNichePreset(nichoId).shortLabel,
          fluxoNome: boundFlow.name,
        },
        sessionKey,
        existingSession,
        boundFlow,
      };
    }
  }

  return {
    context: null,
    sessionKey: null,
    existingSession: null,
    boundFlow: null,
  };
}

/**
 * Builds a 100% strictly isolated AI system prompt, knowledge base, and isolated conversation
 * transcript for a specific flow + company + niche + attendance context.
 * Guarantees ZERO cross-company, cross-niche, or cross-contact contamination.
 */
export function buildStrictlyIsolatedFlowAiContext(params: {
  flow: CrmLeadFlow;
  companyName: string;
  nicheLabel?: string;
  attendanceContext: CrmAttendanceContextIds;
  stepTitle: string;
  stepGuidance: string;
  collectedData?: Record<string, string>;
  isolatedHistory: CrmIsolatedMemoryEntry[];
}): {
  companyName: string;
  agentPrompt: string;
  knowledgeBase: string;
  toneOfVoice: string;
  toneInstructions: string;
  messages: Array<{
    sender: string;
    senderName: string;
    body: string;
    createdAtIso: string;
  }>;
} {
  const {
    flow,
    attendanceContext,
    stepTitle,
    stepGuidance,
    collectedData = {},
    isolatedHistory,
  } = params;

  const resolvedCompanyName =
    flow.empresaNome?.trim() ||
    attendanceContext.empresaNome?.trim() ||
    params.companyName.trim() ||
    'Empresa Vinculada';

  const nichePreset = getNichePreset(flow.nicheId);
  const resolvedNicheLabel =
    params.nicheLabel?.trim() ||
    attendanceContext.nichoLabel?.trim() ||
    flow.subniche?.trim() ||
    nichePreset.segmentLabel;

  const activeKnowledge = (flow.knowledgeItems || []).filter((k) => k.active !== false);
  const knowledgeLines = activeKnowledge.map((item) => {
    const extras = [
      item.priceText ? `Preço: ${item.priceText}` : '',
      item.turnaroundText ? `Prazo: ${item.turnaroundText}` : '',
      item.linkUrl ? `Link: ${item.linkUrl}` : '',
    ]
      .filter(Boolean)
      .join(' | ');
    return `- [${item.category.toUpperCase()}] ${item.title}: ${item.details}${extras ? ` (${extras})` : ''}`;
  });

  const knowledgeBase =
    knowledgeLines.length > 0
      ? [
          `BASE OFICIAL EXCLUSIVA — ${resolvedCompanyName} (${resolvedNicheLabel})`,
          `FLUXO: ${flow.name}`,
          ...knowledgeLines,
        ].join('\n')
      : [
          `BASE OFICIAL EXCLUSIVA — ${resolvedCompanyName} (${resolvedNicheLabel})`,
          flow.companyOfferSummary || flow.description || nichePreset.defaultOfferSummary,
          'Não há outros produtos ou ofertas além das descritas neste fluxo.',
        ].join('\n');

  const collectedSummary = Object.entries(collectedData)
    .filter(([, v]) => Boolean(v && v.trim()))
    .map(([k, v]) => `- ${k}: ${v}`)
    .join('\n');

  const timingLine = flow.timing
    ? `Horário de atendimento configurado: ${flow.timing.businessHoursStart} às ${flow.timing.businessHoursEnd} (${(flow.timing.businessDays || []).join(', ')}).`
    : '';

  const humanization = flow.humanization;
  const toneOfVoice = humanization
    ? `${humanization.toneStyle} · linguagem ${humanization.languageStyle} · abordagem ${humanization.salesApproach}`
    : 'Consultivo, claro e objetivo';
  const toneInstructions = humanization
    ? `Persona: ${humanization.personalityName}. Tamanho da mensagem: ${humanization.messageLength}. Emojis: ${humanization.emojiLevel}. Regras de transbordo: ${humanization.handoffRules || 'encaminhar para atendente quando solicitado'}.`
    : 'Responda de forma clara, educada e objetiva, sem inventar dados.';

  const agentPrompt = [
    `=== IDENTIDADE E ISOLAMENTO ESTRITO ===`,
    `Você representa EXCLUSIVAMENTE a empresa "${resolvedCompanyName}" (empresa_id: ${attendanceContext.empresa_id}) no nicho "${resolvedNicheLabel}" (nicho_id: ${attendanceContext.nicho_id}).`,
    `Fluxo ativo: "${flow.name}" (fluxo_id: ${attendanceContext.fluxo_id}) | Campanha: ${attendanceContext.campanhaTitulo || attendanceContext.campanha_id} | Lote: ${attendanceContext.loteCodigo || attendanceContext.lote_id}.`,
    flow.companyOfferSummary ? `Oferta oficial desta empresa: ${flow.companyOfferSummary}` : '',
    flow.description ? `Objetivo deste fluxo: ${flow.description}` : '',
    timingLine,
    `=== REGRAS OBRIGATÓRIAS DE SEGURANÇA E CONTEXTO ===`,
    `1. Conheça e utilize APENAS os produtos, serviços, preços, prazos, ofertas e regras cadastrados neste fluxo para "${resolvedCompanyName}".`,
    `2. NUNCA utilize, cite ou misture informações, mensagens, ofertas ou instruções de outra empresa, outro nicho, outra campanha ou outro fluxo.`,
    `3. NUNCA invente informações, preços, promessas ou serviços que não constam na base oficial deste fluxo. Se algo não estiver informado, diga claramente que confirmará com a equipe da "${resolvedCompanyName}".`,
    `4. Consulte EXCLUSIVAMENTE o histórico isolado deste atendimento (contextKey: ${attendanceContext.contextKey}).`,
    `5. Siga rigorosamente a etapa atual ("${stepTitle}") e o objetivo da campanha sem pular etapas nem sair do contexto.`,
    flow.companyRestrictions ? `Restrições específicas da empresa: ${flow.companyRestrictions}` : '',
    `=== ORIENTAÇÃO DA ETAPA ATUAL ===`,
    stepGuidance || 'Responda ao cliente dentro do escopo exclusivo deste fluxo e conduza ao próximo passo configurado.',
    collectedSummary ? `=== DADOS COLETADOS NESTE ATENDIMENTO ===\n${collectedSummary}` : '',
  ]
    .filter(Boolean)
    .join('\n\n');

  const messages = isolatedHistory.slice(-20).map((m) => ({
    sender: m.sender,
    senderName: m.senderName,
    body: m.body,
    createdAtIso: m.createdAtIso,
  }));

  return {
    companyName: resolvedCompanyName,
    agentPrompt,
    knowledgeBase,
    toneOfVoice,
    toneInstructions,
    messages,
  };
}
