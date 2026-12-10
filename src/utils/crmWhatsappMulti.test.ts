import assert from 'node:assert/strict';
import test from 'node:test';
import {
  buildAttendantHandoffSummary,
  buildCustomerHandoffLinkMessage,
  buildWhatsappDirectLink,
  createDefaultWhatsappLines,
  detectHumanHandoffRequest,
  normalizeBrazilianWhatsappDigits,
  normalizeWhatsappLines,
  resolveEntryWhatsappLine,
  resolveHandoffWhatsappLine,
} from './crmWhatsappMulti';
import type { CrmLeadFlow } from '../types/crmApex';

test('createDefaultWhatsappLines seeds 3 simultaneous numbers (Atendimento + Suporte/Financeiro)', () => {
  const lines = createDefaultWhatsappLines('(11) 98765-4321');
  assert.equal(lines.length, 3);
  assert.equal(lines[0].role, 'triagem_automatica');
  assert.equal(lines[0].category, 'atendimento');
  assert.equal(lines[0].phoneNumber, '(11) 98765-4321');
  assert.equal(lines[1].role, 'atendimento_humano');
  assert.equal(lines[1].category, 'atendimento');
  assert.equal(lines[2].category, 'suporte_financeiro');
  assert.equal(lines[1].active, true);
});

test('normalizeBrazilianWhatsappDigits and buildWhatsappDirectLink produce valid wa.me links', () => {
  assert.equal(normalizeBrazilianWhatsappDigits('(11) 99876-5432'), '5511998765432');
  assert.equal(normalizeBrazilianWhatsappDigits('+55 21 98888-7777'), '5521988887777');

  const link = buildWhatsappDirectLink('(11) 99876-5432', 'Olá equipe!');
  assert.ok(link.startsWith('https://wa.me/5511998765432?text='));
  assert.ok(link.includes(encodeURIComponent('Olá equipe!')));
});

test('resolveHandoffWhatsappLine prioritizes step override > flow default > active human line', () => {
  const lines = [
    ...createDefaultWhatsappLines(),
    {
      id: 'wa-financeiro',
      label: 'WhatsApp 3 · Financeiro',
      phoneNumber: '(11) 97777-3333',
      role: 'atendimento_humano' as const,
      department: 'Financeiro',
      active: true,
    },
  ];

  const baseFlow = {
    id: 'f1',
    entryWhatsappLineId: 'wa-line-triagem',
    defaultHandoffWhatsappLineId: 'wa-line-atendente',
  } as CrmLeadFlow;

  const entry = resolveEntryWhatsappLine(baseFlow, lines);
  assert.equal(entry?.id, 'wa-line-triagem');

  const viaFlowDefault = resolveHandoffWhatsappLine({ flow: baseFlow, lines });
  assert.equal(viaFlowDefault?.id, 'wa-line-atendente');

  const viaStepOverride = resolveHandoffWhatsappLine({
    flow: baseFlow,
    step: { id: 's1', type: 'transferir_humano', title: 'Financeiro', handoffWhatsappLineId: 'wa-financeiro' },
    lines,
  });
  assert.equal(viaStepOverride?.id, 'wa-financeiro');
});

test('detectHumanHandoffRequest matches natural Portuguese requests for a human attendant', () => {
  assert.equal(detectHumanHandoffRequest('Quero falar com um atendente por favor'), true);
  assert.equal(detectHumanHandoffRequest('Pode me transferir para um humano?'), true);
  assert.equal(detectHumanHandoffRequest('Preciso falar com alguém agora'), true);
  assert.equal(detectHumanHandoffRequest('Qual o horário de funcionamento?'), false);
  assert.equal(detectHumanHandoffRequest('Quero falar com a Dra Ana', ['dra ana']), true);
});

test('buildCustomerHandoffLinkMessage and buildAttendantHandoffSummary include link, target phone, and triage summary', () => {
  const lines = normalizeWhatsappLines(null);
  const linkInfo = buildCustomerHandoffLinkMessage({
    contactName: 'Mariana Souza',
    targetLine: lines[1],
    department: 'Comercial',
    collectedData: { assunto: 'Abertura de MEI' },
  });

  assert.ok(linkInfo.directLink.includes('https://wa.me/5511990002002'));
  assert.ok(linkInfo.customerAppendText.includes('WhatsApp 2'));
  assert.ok(linkInfo.customerAppendText.includes(linkInfo.directLink));

  const summary = buildAttendantHandoffSummary({
    contactName: 'Mariana Souza',
    contactPhone: '(11) 91234-5678',
    flowName: 'Atendimento Inicial',
    department: 'Comercial',
    sourceLine: lines[0],
    targetLine: lines[1],
    lastMessageText: 'Quero falar com um atendente',
    collectedData: { assunto: 'Abertura de MEI' },
  });

  assert.ok(summary.includes('Mariana Souza'));
  assert.ok(summary.includes('Abertura de MEI'));
  assert.ok(summary.includes('WhatsApp 1'));
});

test('evaluateIncomingMessageWithFlows routes WhatsApp 1 triage to WhatsApp 2 immediately when customer asks for an attendant', async () => {
  const { buildQuickAutoFlowRecipe } = await import('./crmFlowAutopilot');
  const { evaluateIncomingMessageWithFlows } = await import('./crmFlowEngine');

  const lines = createDefaultWhatsappLines('(11) 91111-0001');
  lines[1] = {
    ...lines[1],
    label: 'WhatsApp 2 · Vendas Diretas',
    phoneNumber: '(11) 92222-0002',
    department: 'Vendas Diretas',
  };

  const flow = buildQuickAutoFlowRecipe('triagem_multi_whatsapp', {
    nicheId: 'contabilidade',
    businessName: 'APEX Contábil',
    agentId: 'ai-sdr',
    entryWhatsappLineId: lines[0].id,
    defaultHandoffWhatsappLineId: lines[1].id,
  });

  // Turn 1: Customer says hello -> receives automated 1st attendance menu from WhatsApp 1
  const turn1 = evaluateIncomingMessageWithFlows({
    messageText: 'Olá, boa tarde!',
    flows: [flow],
    contactName: 'Carlos Mendes',
    contactPhone: '(11) 98888-1234',
    businessName: 'APEX Contábil',
    forcedFlowId: flow.id,
    whatsappLines: lines,
  });
  assert.equal(turn1.matched, true);
  assert.equal(turn1.handoffTriggered, false);
  assert.ok(turn1.nextSession?.waitingFor === 'menu');

  // Turn 2: Customer asks in plain language to talk to an attendant -> immediate transfer to WhatsApp 2
  const turn2 = evaluateIncomingMessageWithFlows({
    messageText: 'Quero falar com um atendente agora',
    flows: [flow],
    existingSession: turn1.nextSession,
    contactName: 'Carlos Mendes',
    contactPhone: '(11) 98888-1234',
    businessName: 'APEX Contábil',
    forcedFlowId: flow.id,
    whatsappLines: lines,
  });

  assert.equal(turn2.matched, true);
  assert.equal(turn2.handoffTriggered, true);
  assert.equal(turn2.handoffTargetLine?.id, lines[1].id);
  assert.ok(turn2.handoffDirectLink?.includes('https://wa.me/5511922220002'));
  assert.ok(turn2.replies.some((r) => r.includes('https://wa.me/5511922220002')));
  assert.ok(turn2.handoffAttendantSummary?.includes('Carlos Mendes'));
  assert.ok(turn2.handoffAttendantSummary?.includes('WhatsApp 1'));
  assert.equal(turn2.nextSession, null);
});

test('sem_direcionamento mode keeps handoff in the same WhatsApp without forcing a 2nd WhatsApp link', async () => {
  const { evaluateIncomingMessageWithFlows } = await import('./crmFlowEngine');
  const lines = createDefaultWhatsappLines('(11) 91111-0001');

  const freeFlow: CrmLeadFlow = {
    id: 'flow-free',
    name: 'Atendimento Livre',
    description: 'Sem transferência obrigatória entre WhatsApps',
    nicheId: 'contabilidade',
    enabled: true,
    triggerType: 'qualquer_mensagem',
    triggerKeywords: [],
    matchMode: 'any',
    agentId: 'ai-sdr',
    autoCreateDeal: false,
    initialStageId: 'st-novo',
    executionCount: 0,
    qualifiedCount: 0,
    routingMode: 'sem_direcionamento',
    steps: [
      {
        id: 'st-menu',
        type: 'menu_opcoes',
        title: 'Menu Inicial',
        message: 'Olá! Como podemos ajudar?',
        options: [
          {
            id: 'opt-1',
            key: '1',
            label: 'Falar com equipe',
            keywords: ['equipe', 'atendimento'],
            nextStepId: 'st-human',
          },
        ],
      },
      {
        id: 'st-human',
        type: 'transferir_humano',
        title: 'Atendimento Humano',
        message: 'Nossa equipe vai responder aqui mesmo neste WhatsApp.',
        handoffDepartment: 'Atendimento Geral',
      },
    ],
    updatedAtIso: '2026-01-01T00:00:00.000Z',
  };

  const t1 = evaluateIncomingMessageWithFlows({
    messageText: 'Oi',
    flows: [freeFlow],
    contactName: 'Ana Paula',
    contactPhone: '(11) 95555-1234',
    businessName: 'APEX',
    forcedFlowId: freeFlow.id,
    whatsappLines: lines,
  });
  assert.equal(t1.matched, true);

  const t2 = evaluateIncomingMessageWithFlows({
    messageText: '1',
    flows: [freeFlow],
    existingSession: t1.nextSession,
    contactName: 'Ana Paula',
    contactPhone: '(11) 95555-1234',
    businessName: 'APEX',
    forcedFlowId: freeFlow.id,
    whatsappLines: lines,
  });
  assert.equal(t2.matched, true);
  assert.equal(t2.handoffTriggered, true);
  assert.equal(t2.handoffTargetLine ?? null, null);
  assert.equal(t2.handoffDirectLink, undefined);
  assert.equal(t2.replies.some((r) => r.includes('https://wa.me/')), false);
});

test('por_setor mode supports both same-WhatsApp sector routing and optional dedicated sector WhatsApp', async () => {
  const { evaluateIncomingMessageWithFlows } = await import('./crmFlowEngine');
  const lines = createDefaultWhatsappLines('(11) 91111-0001');
  lines[2] = {
    ...lines[2],
    label: 'WhatsApp 3 · Financeiro',
    phoneNumber: '(11) 93333-0003',
    department: 'Financeiro',
    active: true,
  };

  const sectorFlow: CrmLeadFlow = {
    id: 'flow-sector',
    name: 'Triagem por Setor Opcional',
    description: 'Setor Fiscal no mesmo WhatsApp, Financeiro com WhatsApp dedicado',
    nicheId: 'contabilidade',
    enabled: true,
    triggerType: 'qualquer_mensagem',
    triggerKeywords: [],
    matchMode: 'any',
    agentId: 'ai-sdr',
    autoCreateDeal: false,
    initialStageId: 'st-novo',
    executionCount: 0,
    qualifiedCount: 0,
    routingMode: 'por_setor',
    entryWhatsappLineId: lines[0].id,
    sectorRoutes: [
      {
        id: 'sec-fiscal',
        sectorName: 'Fiscal',
        keywords: ['darf', 'imposto', 'nota fiscal'],
        targetWhatsappLineId: '',
        greetingMessage: 'Encaminhado para o setor Fiscal neste mesmo atendimento.',
        active: true,
      },
      {
        id: 'sec-fin',
        sectorName: 'Financeiro',
        keywords: ['boleto', 'fatura', 'pix'],
        targetWhatsappLineId: lines[2].id,
        greetingMessage: 'Conectando com o Financeiro.',
        active: true,
      },
    ],
    steps: [
      {
        id: 'st-menu',
        type: 'menu_opcoes',
        title: 'Escolha o setor',
        message: 'Qual assunto deseja tratar?',
        options: [
          {
            id: 'opt-fiscal',
            key: '1',
            label: 'Fiscal',
            keywords: ['fiscal', 'imposto'],
            targetSectorId: 'sec-fiscal',
            nextStepId: 'st-handoff',
          },
          {
            id: 'opt-fin',
            key: '2',
            label: 'Financeiro',
            keywords: ['financeiro', 'cobranca'],
            targetSectorId: 'sec-fin',
            nextStepId: 'st-handoff',
          },
        ],
      },
      {
        id: 'st-handoff',
        type: 'transferir_humano',
        title: 'Direcionar Setor',
        message: 'Recebemos sua solicitação.',
      },
    ],
    updatedAtIso: '2026-01-01T00:00:00.000Z',
  };

  // Case A: Choose option 1 (Fiscal -> same WhatsApp, NO wa.me redirect link)
  const startA = evaluateIncomingMessageWithFlows({
    messageText: 'Olá',
    flows: [sectorFlow],
    contactName: 'Lucas',
    contactPhone: '(11) 94444-1111',
    businessName: 'APEX',
    forcedFlowId: sectorFlow.id,
    whatsappLines: lines,
  });
  const resFiscal = evaluateIncomingMessageWithFlows({
    messageText: '1',
    flows: [sectorFlow],
    existingSession: startA.nextSession,
    contactName: 'Lucas',
    contactPhone: '(11) 94444-1111',
    businessName: 'APEX',
    forcedFlowId: sectorFlow.id,
    whatsappLines: lines,
  });
  assert.equal(resFiscal.handoffTriggered, true);
  assert.equal(resFiscal.handoffDepartment, 'Fiscal');
  assert.equal(resFiscal.handoffSectorId, 'sec-fiscal');
  assert.equal(resFiscal.handoffTargetLine ?? null, null);
  assert.equal(resFiscal.handoffDirectLink, undefined);

  // Case B: Reply with keyword "boleto" -> Financeiro dedicated WhatsApp with wa.me link
  const resFin = evaluateIncomingMessageWithFlows({
    messageText: 'Preciso da segunda via do boleto',
    flows: [sectorFlow],
    existingSession: startA.nextSession,
    contactName: 'Lucas',
    contactPhone: '(11) 94444-1111',
    businessName: 'APEX',
    forcedFlowId: sectorFlow.id,
    whatsappLines: lines,
  });
  assert.equal(resFin.handoffTriggered, true);
  assert.equal(resFin.handoffDepartment, 'Financeiro');
  assert.equal(resFin.handoffTargetLine?.id, lines[2].id);
  assert.ok(resFin.handoffDirectLink?.includes('https://wa.me/5511933330003'));
});

