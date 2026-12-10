import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { createStepTemplate, FLOW_STEP_TYPES } from './crmFlowEngine';
import {
  FLOW_BLOCK_CATEGORIES,
  getFlowBlockCategoryForStepType,
  insertFlowStepAtIndex,
  moveFlowStepByIndex,
  summarizeFlowStepForCanvas,
} from './crmFlowCanvas';

describe('crmFlowCanvas (block categories & drag-and-drop ordering)', () => {
  it('organizes every flow step type under one of the 4 categories: Mensagem, Pergunta, Condição, Ação', () => {
    const labels = FLOW_BLOCK_CATEGORIES.map((c) => c.label);
    assert.deepEqual(labels, ['Mensagem', 'Pergunta', 'Condição', 'Ação']);

    for (const meta of FLOW_STEP_TYPES) {
      const cat = getFlowBlockCategoryForStepType(meta.type);
      assert.ok(
        cat.stepTypes.includes(meta.type),
        `Step type ${meta.type} must belong to a category`,
      );
    }
  });

  it('reorders steps accurately when dragging downward or upward and handles no-op drops', () => {
    const s1 = { ...createStepTemplate('mensagem'), id: 's1', title: 'S1' };
    const s2 = { ...createStepTemplate('menu_opcoes'), id: 's2', title: 'S2' };
    const s3 = { ...createStepTemplate('acao_crm'), id: 's3', title: 'S3' };
    const initial = [s1, s2, s3];

    // Drag s1 (index 0) after s2 (insertion slot 2 -> becomes [s2, s1, s3])
    const down = moveFlowStepByIndex(initial, 0, 2);
    assert.deepEqual(
      down.map((s) => s.id),
      ['s2', 's1', 's3'],
    );

    // Drag s3 (index 2) to top (insertion slot 0 -> becomes [s3, s1, s2])
    const up = moveFlowStepByIndex(initial, 2, 0);
    assert.deepEqual(
      up.map((s) => s.id),
      ['s3', 's1', 's2'],
    );

    // No-op drops (same slot or immediately after self)
    assert.equal(moveFlowStepByIndex(initial, 1, 1), initial);
    assert.equal(moveFlowStepByIndex(initial, 1, 2), initial);
  });

  it('inserts dragged palette blocks at exact canvas index and builds concise summaries', () => {
    const s1 = { ...createStepTemplate('mensagem'), id: 's1', title: 'Boas-vindas' };
    const s2 = { ...createStepTemplate('acao_crm'), id: 's2', title: 'Mover Kanban', targetStageId: 'st-proposta' };
    const cond = { ...createStepTemplate('condicao'), id: 's-cond', title: 'Filtro Urgência' };

    const inserted = insertFlowStepAtIndex([s1, s2], cond, 1);
    assert.deepEqual(
      inserted.map((s) => s.id),
      ['s1', 's-cond', 's2'],
    );

    const summary = summarizeFlowStepForCanvas(s2, (id) =>
      id === 'st-proposta' ? 'Proposta Enviada' : id,
    );
    assert.ok(summary.primaryLine.includes('Proposta Enviada'));
    assert.ok(summary.metaLine.includes('Ação'));
  });
});
