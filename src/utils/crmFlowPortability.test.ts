import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildFlowExportFilename,
  CRM_FLOW_EXPORT_SCHEMA,
  mergeImportedFlowIntoState,
  parseAndValidateImportedFlowJson,
  serializeFlowToJson,
} from './crmFlowPortability';
import { getNichePreset } from './crmNiches';
import { createInitialCrmApexState } from './crmApexEngine';
import { evaluateIncomingMessageWithFlows } from './crmFlowEngine';

test('serializeFlowToJson and parseAndValidateImportedFlowJson round-trip preserves branching jumps with fresh unique IDs', () => {
  const clinicFlow = getNichePreset('saude_estetica').buildFlagshipFlow(
    'ai-sdr',
    '2026-11-27T12:00:00.000Z',
  );

  const json = serializeFlowToJson(clinicFlow, '2026-11-27T15:00:00.000Z');
  const rawParsed = JSON.parse(json) as { schema: string; flow: { id: string } };
  assert.equal(rawParsed.schema, CRM_FLOW_EXPORT_SCHEMA);
  assert.equal(rawParsed.flow.id, clinicFlow.id);

  const res1 = parseAndValidateImportedFlowJson(json, {
    validStageIds: ['st-novo', 'st-atendimento', 'st-proposta', 'st-negociacao'],
    existingFlowNames: [],
  });
  assert.equal(res1.ok, true);
  if (!res1.ok) return;

  assert.equal(res1.warnings.length, 0);
  assert.equal(res1.flow.name, clinicFlow.name);
  assert.equal(res1.flow.steps.length, clinicFlow.steps.length);
  assert.notEqual(res1.flow.id, clinicFlow.id);
  assert.notEqual(res1.flow.steps[0].id, clinicFlow.steps[0].id);

  // Verify internal menu option nextStepId still points to the remapped target step!
  const remappedStepIds = new Set(res1.flow.steps.map((s) => s.id));
  const menuOpt1Next = res1.flow.steps[0].options?.[0]?.nextStepId;
  assert.ok(menuOpt1Next && remappedStepIds.has(menuOpt1Next));
  assert.equal(menuOpt1Next, res1.flow.steps[1].id);

  // Verify CRM step jump to handoff still points to the remapped handoff step!
  assert.equal(res1.flow.steps[2].nextStepId, res1.flow.steps[4].id);

  // Re-importing the exact same JSON deduplicates name and generates fresh IDs
  const res2 = parseAndValidateImportedFlowJson(json, {
    validStageIds: ['st-novo', 'st-atendimento', 'st-proposta'],
    existingFlowNames: [res1.flow.name],
  });
  assert.equal(res2.ok, true);
  if (!res2.ok) return;
  assert.notEqual(res2.flow.id, res1.flow.id);
  assert.equal(res2.flow.name, `${clinicFlow.name} (Importado)`);
});

test('parseAndValidateImportedFlowJson rejects malformed JSON, empty steps, and invalid step types with clear messages', () => {
  const badSyntax = parseAndValidateImportedFlowJson('{ invalid json');
  assert.equal(badSyntax.ok, false);
  if (!badSyntax.ok) {
    assert.ok(badSyntax.error.includes('JSON válido'));
  }

  const noSteps = parseAndValidateImportedFlowJson(
    JSON.stringify({ name: 'Fluxo Vazio', steps: [] }),
  );
  assert.equal(noSteps.ok, false);
  if (!noSteps.ok) {
    assert.ok(noSteps.error.includes('pelo menos 1 etapa'));
  }

  const invalidType = parseAndValidateImportedFlowJson(
    JSON.stringify({
      name: 'Fluxo Tipo Inválido',
      steps: [{ id: 's1', type: 'desconhecido', title: 'X' }],
    }),
  );
  assert.equal(invalidType.ok, false);
  if (!invalidType.ok) {
    assert.ok(invalidType.error.includes('não suportado'));
  }
});

test('parseAndValidateImportedFlowJson handles unknown stages/niche gracefully with warnings and supports raw CrmLeadFlow JSON', () => {
  const rawFlow = {
    name: 'Fluxo Compartilhado Externo',
    nicheId: 'nicho_inexistente',
    triggerType: 'palavras_chave',
    triggerKeywords: ['proposta', 'valor'],
    matchMode: 'any',
    initialStageId: 'st-custom-ext',
    steps: [
      {
        id: 'orig-1',
        type: 'mensagem',
        title: 'Boas-vindas',
        message: 'Olá {{primeiro_nome}}!',
      },
      {
        id: 'orig-2',
        type: 'acao_crm',
        title: 'Mover Kanban',
        targetStageId: 'st-custom-ext',
      },
    ],
  };

  const parsed = parseAndValidateImportedFlowJson(JSON.stringify(rawFlow), {
    validStageIds: ['st-novo', 'st-atendimento'],
  });

  assert.equal(parsed.ok, true);
  if (!parsed.ok) return;
  assert.equal(parsed.flow.nicheId, 'personalizado');
  assert.equal(parsed.flow.initialStageId, 'st-novo');
  assert.equal(parsed.flow.steps[1].targetStageId, 'st-atendimento');
  assert.ok(parsed.warnings.length >= 2);
});

test('mergeImportedFlowIntoState preserves contacts/deals and executes cleanly in evaluateIncomingMessageWithFlows', () => {
  const initialState = createInitialCrmApexState();
  const originalContactCount = initialState.contacts.length;
  const originalDealCount = initialState.deals.length;
  const originalFlowCount = (initialState.flows || []).length;

  const lawFlow = getNichePreset('advocacia').buildFlagshipFlow(
    'nonexistent-agent',
    '2026-11-27T12:00:00.000Z',
  );
  const json = serializeFlowToJson(lawFlow);
  const parsed = parseAndValidateImportedFlowJson(json, {
    validStageIds: initialState.stages.map((s) => s.id),
    existingFlowNames: (initialState.flows || []).map((f) => f.name),
  });
  assert.equal(parsed.ok, true);
  if (!parsed.ok) return;

  const merged = mergeImportedFlowIntoState(initialState, parsed.flow, {
    activateImmediately: true,
  });

  assert.equal(merged.nextState.contacts.length, originalContactCount);
  assert.equal(merged.nextState.deals.length, originalDealCount);
  assert.equal((merged.nextState.flows || []).length, originalFlowCount + 1);
  assert.equal(merged.importedFlow.enabled, true);
  assert.equal(merged.importedFlow.agentId, initialState.aiAgents[0].id);

  // Immediately executable in the flow engine
  const evalTurn = evaluateIncomingMessageWithFlows({
    messageText: 'Preciso de um advogado trabalhista',
    flows: merged.nextState.flows || [],
    contactName: 'Marcos Silva',
    businessName: 'Silva Advogados',
    forcedFlowId: merged.importedFlow.id,
  });
  assert.equal(evalTurn.matched, true);
  assert.ok(evalTurn.replies.length > 0);
});

test('buildFlowExportFilename builds clean accent-free dated filename', () => {
  const filename = buildFlowExportFilename(
    { name: 'Qualificação Contábil & Troca de Contador!' },
    new Date(2026, 10, 27),
  );
  assert.equal(
    filename,
    'fluxo-qualificacao-contabil-troca-de-contador-2026-11-27.json',
  );
});
