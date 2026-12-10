import test from 'node:test';
import assert from 'node:assert/strict';
import {
  appendIsolatedAttendanceMessage,
  buildAttendanceContextKey,
  buildCrmCompanyOptions,
  buildStrictlyIsolatedFlowAiContext,
  createIndependentDispatchLot,
  finalizeLotIfFinished,
  getIsolatedAttendanceHistory,
  markLotExecutionStarted,
  markLotRecipientReplied,
  pauseDispatchLot,
  recordLotRecipientDelivery,
  resolveActiveAttendanceContextForIncomingPhone,
  resumeDispatchLot,
  terminateDispatchLot,
  validatePreDispatchConfiguration,
} from './crmDispatchLots';
import { evaluateIncomingMessageWithFlows } from './crmFlowEngine';
import { createInitialCrmApexState } from './crmApexEngine';
import { getNichePreset } from './crmNiches';
import type { CrmLeadFlow } from '../types/crmApex';
import type { ResolvedBroadcastRecipient } from './crmScheduledBroadcasts';

const SAMPLE_RECIPIENTS: ResolvedBroadcastRecipient[] = [
  {
    contactId: 'ct-101',
    name: 'Mariana Souza',
    phone: '(11) 98888-1001',
    phoneDigits: '5511988881001',
    company: 'Souza Comércio',
  },
  {
    contactId: 'ct-102',
    name: 'Ricardo Lima',
    phone: '(11) 97777-2002',
    phoneDigits: '5511977772002',
    company: 'Lima Engenharia',
  },
];

function makeFlow(overrides: Partial<CrmLeadFlow> = {}): CrmLeadFlow {
  const base = getNichePreset(overrides.nicheId || 'contabilidade').buildFlagshipFlow(
    'ai-sdr',
    '2026-12-02T12:00:00.000Z',
  );
  return {
    ...base,
    enabled: true,
    empresa_id: 'emp-A',
    empresaNome: 'Contabilidade Alfa Ltda',
    companyOfferSummary: 'Consultoria tributária e BPO financeiro exclusivo da Contabilidade Alfa.',
    knowledgeItems: [
      {
        id: 'ki-alfa-1',
        category: 'servico',
        title: 'Plano Contábil Alfa',
        details: 'Contabilidade completa com BPO e revisão fiscal mensal.',
        priceText: 'R$ 990/mês',
        active: true,
      },
    ],
    ...overrides,
  };
}

test('creates completely independent dispatch lots even when reusing the same campaign and flow', () => {
  const lot1 = createIndependentDispatchLot({
    campanha_id: 'camp-01',
    campanhaTitulo: 'Reativação Q4',
    empresa_id: 'emp-A',
    empresaNome: 'Contabilidade Alfa Ltda',
    nicho_id: 'contabilidade',
    nichoLabel: 'Contabilidade',
    fluxo_id: 'flow-alfa',
    fluxoNome: 'Fluxo Tributário Alfa',
    dispatchMode: 'imediato',
    createdBy: 'Admin',
    intervalSeconds: 4,
    messageTemplate: 'Olá {{primeiro_nome}}! Mensagem da Alfa.',
    recipients: SAMPLE_RECIPIENTS,
    nowIso: '2026-12-02T14:00:00.000Z',
  });

  const lot2 = createIndependentDispatchLot({
    campanha_id: 'camp-01',
    campanhaTitulo: 'Reativação Q4',
    empresa_id: 'emp-A',
    empresaNome: 'Contabilidade Alfa Ltda',
    nicho_id: 'contabilidade',
    nichoLabel: 'Contabilidade',
    fluxo_id: 'flow-alfa',
    fluxoNome: 'Fluxo Tributário Alfa',
    dispatchMode: 'imediato',
    createdBy: 'Admin',
    intervalSeconds: 4,
    messageTemplate: 'Olá {{primeiro_nome}}! Segunda onda da Alfa.',
    recipients: SAMPLE_RECIPIENTS,
    nowIso: '2026-12-02T15:30:00.000Z',
  });

  assert.notEqual(lot1.id, lot2.id);
  assert.notEqual(lot1.codigo, lot2.codigo);
  assert.notEqual(lot1.recipients[0].contextKey, lot2.recipients[0].contextKey);

  // Mutating lot1 via delivery must never affect lot2
  const lot1Delivered = recordLotRecipientDelivery(lot1, 'ct-101', {
    delivered: true,
    nowIso: '2026-12-02T14:01:00.000Z',
  });
  assert.equal(lot1Delivered.sentCount, 1);
  assert.equal(lot1Delivered.pendingCount, 1);
  assert.equal(lot2.sentCount, 0);
  assert.equal(lot2.pendingCount, 2);
});

test('supports full lot lifecycle: start -> deliver -> pause -> resume -> reply -> finalize & terminate', () => {
  let lot = createIndependentDispatchLot({
    campanha_id: 'camp-02',
    campanhaTitulo: 'Campanha Clínica',
    empresa_id: 'emp-B',
    empresaNome: 'Clínica Vida Plena',
    nicho_id: 'saude_estetica',
    nichoLabel: 'Saúde & Estética',
    fluxo_id: 'flow-vida',
    fluxoNome: 'Agendamento Vida Plena',
    dispatchMode: 'imediato',
    createdBy: 'Gestor',
    intervalSeconds: 3,
    messageTemplate: 'Olá {{primeiro_nome}}, temos agenda aberta!',
    recipients: SAMPLE_RECIPIENTS,
    nowIso: '2026-12-02T10:00:00.000Z',
  });

  lot = markLotExecutionStarted(lot, '2026-12-02T10:00:05.000Z');
  assert.equal(lot.status, 'em_execucao');

  lot = recordLotRecipientDelivery(lot, 'ct-101', {
    delivered: true,
    nowIso: '2026-12-02T10:00:10.000Z',
  });
  assert.equal(lot.sentCount, 1);
  assert.equal(lot.pendingCount, 1);

  // Pause preserves the 1 pending contact
  lot = pauseDispatchLot(lot, '2026-12-02T10:00:15.000Z');
  assert.equal(lot.status, 'pausado');
  assert.equal(lot.pendingCount, 1);

  // Resume puts lot back to em_execucao with pending contact intact
  lot = resumeDispatchLot(lot, '2026-12-02T10:01:00.000Z');
  assert.equal(lot.status, 'em_execucao');
  assert.equal(lot.pendingCount, 1);

  // Incoming reply marks ct-101 as respondido without touching pending ct-102
  const replyOutcome = markLotRecipientReplied([lot], {
    phoneKey: '11988881001',
    contactId: 'ct-101',
    replyBody: 'Quero agendar para quinta!',
    nowIso: '2026-12-02T10:01:20.000Z',
  });
  assert.ok(replyOutcome.matchedLot);
  assert.equal(replyOutcome.matchedLot.repliedCount, 1);
  assert.equal(replyOutcome.matchedLot.sentCount, 1);
  assert.equal(replyOutcome.matchedLot.pendingCount, 1);

  // Second recipient fails -> finalize gives 'parcial'
  let afterFail = recordLotRecipientDelivery(replyOutcome.matchedLot, 'ct-102', {
    delivered: false,
    errorMessage: 'Número fora de área',
    nowIso: '2026-12-02T10:01:30.000Z',
  });
  afterFail = finalizeLotIfFinished(afterFail, '2026-12-02T10:01:35.000Z');
  assert.equal(afterFail.status, 'parcial');
  assert.equal(afterFail.failedCount, 1);
  assert.equal(afterFail.sentCount, 1);
  assert.equal(afterFail.repliedCount, 1);

  // Separate lot terminated mid-flight cancels remaining pending contacts cleanly
  const lotToStop = createIndependentDispatchLot({
    campanha_id: 'camp-03',
    campanhaTitulo: 'Campanha Interrompida',
    empresa_id: 'emp-B',
    empresaNome: 'Clínica Vida Plena',
    nicho_id: 'saude_estetica',
    nichoLabel: 'Saúde & Estética',
    fluxo_id: 'flow-vida',
    fluxoNome: 'Agendamento Vida Plena',
    dispatchMode: 'imediato',
    createdBy: 'Gestor',
    intervalSeconds: 3,
    messageTemplate: 'Oi {{primeiro_nome}}',
    recipients: SAMPLE_RECIPIENTS,
  });
  const terminated = terminateDispatchLot(lotToStop);
  assert.equal(terminated.status, 'encerrado');
  assert.equal(terminated.pendingCount, 0);
  assert.equal(terminated.recipients.every((r) => r.status === 'cancelado'), true);
});

test('pre-dispatch validation blocks every inconsistency with clear actionable errors', () => {
  const companyA = { id: 'emp-A', code: 'EMP-001', name: 'Contabilidade Alfa', active: true };
  const companyB = { id: 'emp-B', code: 'EMP-002', name: 'Clínica Vida', active: true };
  const inactiveCompany = { id: 'emp-X', code: 'EMP-009', name: 'Empresa Baixada', active: false };

  const flowAlfa = makeFlow({
    id: 'flow-alfa',
    empresa_id: 'emp-A',
    empresaNome: 'Contabilidade Alfa',
    nicheId: 'contabilidade',
    enabled: true,
  });

  // 1. Valid configuration passes
  const okRes = validatePreDispatchConfiguration({
    company: companyA,
    nicheId: 'contabilidade',
    flow: flowAlfa,
    messageTemplate: 'Olá {{primeiro_nome}}!',
    recipients: SAMPLE_RECIPIENTS,
    intervalSeconds: 4,
    dispatchMode: 'imediato',
  });
  assert.equal(okRes.valid, true);
  assert.equal(okRes.errors.length, 0);

  // 2. Cross-company mismatch MUST be blocked
  const crossCompany = validatePreDispatchConfiguration({
    company: companyB,
    nicheId: 'contabilidade',
    flow: flowAlfa,
    messageTemplate: 'Olá {{primeiro_nome}}!',
    recipients: SAMPLE_RECIPIENTS,
    intervalSeconds: 4,
    dispatchMode: 'imediato',
  });
  assert.equal(crossCompany.valid, false);
  assert.ok(crossCompany.errors.some((e) => e.field === 'fluxo' && e.message.includes('Inconsistência de empresa')));

  // 3. Niche mismatch MUST be blocked
  const crossNiche = validatePreDispatchConfiguration({
    company: companyA,
    nicheId: 'saude_estetica',
    flow: flowAlfa,
    messageTemplate: 'Olá!',
    recipients: SAMPLE_RECIPIENTS,
    intervalSeconds: 4,
    dispatchMode: 'imediato',
  });
  assert.equal(crossNiche.valid, false);
  assert.ok(crossNiche.errors.some((e) => e.field === 'nicho'));

  // 4. Inactive flow & inactive company & empty recipients MUST be blocked
  const multiErrors = validatePreDispatchConfiguration({
    company: inactiveCompany,
    nicheId: 'contabilidade',
    flow: { ...flowAlfa, enabled: false, empresa_id: 'emp-X' },
    messageTemplate: '   ',
    recipients: [],
    intervalSeconds: 0,
    dispatchMode: 'imediato',
  });
  assert.equal(multiErrors.valid, false);
  assert.ok(multiErrors.errors.some((e) => e.field === 'empresa'));
  assert.ok(multiErrors.errors.some((e) => e.field === 'fluxo'));
  assert.ok(multiErrors.errors.some((e) => e.field === 'mensagens'));
  assert.ok(multiErrors.errors.some((e) => e.field === 'contatos'));
  assert.ok(multiErrors.errors.some((e) => e.field === 'configuracoes'));
});

test('strictly isolates AI prompts, knowledge bases, and conversation memory across simultaneous companies/lots for the same phone', () => {
  const flowAlfa = makeFlow({
    id: 'flow-alfa',
    name: 'Atendimento Fiscal Alfa',
    empresa_id: 'emp-A',
    empresaNome: 'Contabilidade Alfa',
    nicheId: 'contabilidade',
    companyOfferSummary: 'Exclusivo: Planejamento Tributário e Lucro Presumido.',
    knowledgeItems: [
      {
        id: 'k-a',
        category: 'servico',
        title: 'Revisão Fiscal Alfa',
        details: 'Recuperação de créditos tributários para empresas.',
        priceText: 'R$ 1.200',
        active: true,
      },
    ],
  });

  const flowVida = makeFlow({
    id: 'flow-vida',
    name: 'Agendamento Estética Vida',
    empresa_id: 'emp-B',
    empresaNome: 'Clínica Vida Estética',
    nicheId: 'saude_estetica',
    companyOfferSummary: 'Exclusivo: Harmonização Facial e Botox.',
    knowledgeItems: [
      {
        id: 'k-b',
        category: 'servico',
        title: 'Harmonização Facial Vida',
        details: 'Avaliação estética personalizada com dermatologista.',
        priceText: 'R$ 650',
        active: true,
      },
    ],
  });

  const ctxAlfa = {
    empresa_id: 'emp-A',
    nicho_id: 'contabilidade' as const,
    fluxo_id: 'flow-alfa',
    campanha_id: 'cmp-alfa',
    lote_id: 'lote-alfa-1',
    contato_id: 'ct-same-phone',
    empresaNome: 'Contabilidade Alfa',
    nichoLabel: 'Contabilidade',
    fluxoNome: flowAlfa.name,
    contextKey: buildAttendanceContextKey({
      empresa_id: 'emp-A',
      nicho_id: 'contabilidade',
      fluxo_id: 'flow-alfa',
      campanha_id: 'cmp-alfa',
      lote_id: 'lote-alfa-1',
      contato_id: 'ct-same-phone',
    }),
  };

  const ctxVida = {
    empresa_id: 'emp-B',
    nicho_id: 'saude_estetica' as const,
    fluxo_id: 'flow-vida',
    campanha_id: 'cmp-vida',
    lote_id: 'lote-vida-1',
    contato_id: 'ct-same-phone',
    empresaNome: 'Clínica Vida Estética',
    nichoLabel: 'Saúde & Estética',
    fluxoNome: flowVida.name,
    contextKey: buildAttendanceContextKey({
      empresa_id: 'emp-B',
      nicho_id: 'saude_estetica',
      fluxo_id: 'flow-vida',
      campanha_id: 'cmp-vida',
      lote_id: 'lote-vida-1',
      contato_id: 'ct-same-phone',
    }),
  };

  assert.notEqual(ctxAlfa.contextKey, ctxVida.contextKey);

  // Append messages simultaneously for the SAME phone across two distinct companies/lots
  let memory = appendIsolatedAttendanceMessage({}, ctxAlfa, '11988881001', {
    sender: 'cliente',
    senderName: 'Mariana',
    body: 'Preciso revisar meu Lucro Presumido.',
    createdAtIso: '2026-12-02T14:00:00.000Z',
  });
  memory = appendIsolatedAttendanceMessage(memory, ctxVida, '11988881001', {
    sender: 'cliente',
    senderName: 'Mariana',
    body: 'Quero saber o valor da harmonização facial.',
    createdAtIso: '2026-12-02T14:00:05.000Z',
  });

  const histAlfa = getIsolatedAttendanceHistory(memory, ctxAlfa.contextKey);
  const histVida = getIsolatedAttendanceHistory(memory, ctxVida.contextKey);

  assert.equal(histAlfa.length, 1);
  assert.equal(histVida.length, 1);
  assert.ok(histAlfa[0].body.includes('Lucro Presumido'));
  assert.equal(histAlfa[0].body.includes('harmonização'), false);
  assert.ok(histVida[0].body.includes('harmonização'));
  assert.equal(histVida[0].body.includes('Lucro Presumido'), false);

  // Build isolated AI context for Alfa -> must NEVER contain Vida's company, niche, services, or history
  const aiAlfa = buildStrictlyIsolatedFlowAiContext({
    flow: flowAlfa,
    companyName: 'Contabilidade Alfa',
    attendanceContext: ctxAlfa,
    stepTitle: 'Consultoria Tributária',
    stepGuidance: 'Responder apenas sobre a Revisão Fiscal Alfa.',
    isolatedHistory: histAlfa,
  });

  assert.ok(aiAlfa.agentPrompt.includes('Contabilidade Alfa'));
  assert.ok(aiAlfa.knowledgeBase.includes('Revisão Fiscal Alfa'));
  assert.equal(aiAlfa.agentPrompt.includes('Clínica Vida'), false);
  assert.equal(aiAlfa.knowledgeBase.includes('Harmonização'), false);
  assert.equal(aiAlfa.messages.length, 1);
  assert.ok(aiAlfa.messages[0].body.includes('Lucro Presumido'));
});

test('flow condition holds lead on current step when condition is NOT met and no fallback step is configured, and respects scopedEmpresaId', () => {
  const flowAlfa: CrmLeadFlow = {
    id: 'flow-cond-alfa',
    name: 'Qualificação Estrita Alfa',
    empresa_id: 'emp-A',
    empresaNome: 'Contabilidade Alfa',
    nicheId: 'contabilidade',
    description: 'Só avança quando o lead informar CNPJ ou orçamento.',
    enabled: true,
    triggerType: 'qualquer_mensagem',
    triggerKeywords: [],
    matchMode: 'any',
    agentId: 'ai-sdr',
    autoCreateDeal: false,
    initialStageId: 'st-novo',
    executionCount: 0,
    qualifiedCount: 0,
    updatedAtIso: '2026-12-02T12:00:00.000Z',
    steps: [
      {
        id: 'step-cond',
        type: 'condicao',
        title: 'Validar interesse em CNPJ',
        conditionField: 'mensagem',
        conditionOperator: 'contem',
        conditionValue: 'cnpj, abrir empresa',
        trueNextStepId: 'step-ok',
      },
      {
        id: 'step-ok',
        type: 'mensagem',
        title: 'Oferta Abertura CNPJ',
        message: 'Ótimo! Vamos iniciar sua abertura de CNPJ na {{empresa}}.',
      },
    ],
  };

  // Attempting to evaluate for Company B must NOT match Company A's flow
  const blockedCrossCompany = evaluateIncomingMessageWithFlows({
    messageText: 'Quero abrir empresa e tirar CNPJ',
    flows: [flowAlfa],
    contactName: 'Lucas',
    businessName: 'Outra Empresa',
    scopedEmpresaId: 'emp-B',
  });
  assert.equal(blockedCrossCompany.matched, false);

  // Condition NOT met -> must NOT advance to step-ok and must remain waiting at step-cond
  const unmet = evaluateIncomingMessageWithFlows({
    messageText: 'Só passando para dar oi',
    flows: [flowAlfa],
    contactName: 'Lucas',
    businessName: 'Contabilidade Alfa',
    scopedEmpresaId: 'emp-A',
  });
  assert.equal(unmet.matched, true);
  assert.equal(unmet.replies.length, 0);
  assert.equal(unmet.nextSession?.waitingFor, 'condition');
  assert.equal(unmet.nextSession?.currentStepId, 'step-cond');

  // Condition NOW met on follow-up message -> advances strictly to step-ok
  const met = evaluateIncomingMessageWithFlows({
    messageText: 'Quero abrir empresa com CNPJ',
    flows: [flowAlfa],
    existingSession: unmet.nextSession,
    contactName: 'Lucas',
    businessName: 'Contabilidade Alfa',
    scopedEmpresaId: 'emp-A',
  });
  assert.equal(met.matched, true);
  assert.equal(met.replies.length, 1);
  assert.ok(met.replies[0].includes('abertura de CNPJ na Contabilidade Alfa'));
});

test('resolveActiveAttendanceContextForIncomingPhone binds incoming reply to the exact active lot context and builds company options cleanly', () => {
  const crmState = createInitialCrmApexState();
  const flow = makeFlow({ id: 'flow-lot-test', empresa_id: 'emp-A', empresaNome: 'Empresa Teste A' });
  const lot = recordLotRecipientDelivery(
    createIndependentDispatchLot({
      campanha_id: 'cmp-test',
      campanhaTitulo: 'Campanha Teste',
      empresa_id: 'emp-A',
      empresaNome: 'Empresa Teste A',
      nicho_id: 'contabilidade',
      nichoLabel: 'Contabilidade',
      fluxo_id: flow.id,
      fluxoNome: flow.name,
      dispatchMode: 'imediato',
      createdBy: 'Admin',
      intervalSeconds: 4,
      messageTemplate: 'Olá {{primeiro_nome}}!',
      recipients: [SAMPLE_RECIPIENTS[0]],
    }),
    'ct-101',
    { delivered: true },
  );

  const enrichedState = {
    ...crmState,
    flows: [flow],
    dispatchLots: [lot],
  };

  const resolved = resolveActiveAttendanceContextForIncomingPhone({
    crmState: enrichedState,
    phoneKey: '11988881001',
    contactId: 'ct-101',
  });

  assert.ok(resolved.context);
  assert.equal(resolved.context.empresa_id, 'emp-A');
  assert.equal(resolved.context.lote_id, lot.id);
  assert.equal(resolved.context.fluxo_id, flow.id);
  assert.equal(resolved.boundFlow?.id, flow.id);

  const companyOptions = buildCrmCompanyOptions([], { nome: 'Escritório APEX' });
  assert.equal(companyOptions.length, 1);
  assert.equal(companyOptions[0].active, true);
  assert.equal(companyOptions[0].name, 'Escritório APEX');
});
