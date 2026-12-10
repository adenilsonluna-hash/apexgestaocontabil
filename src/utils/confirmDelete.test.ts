import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildDeleteConfirmationCopy,
  buildPdfPreviewTarget,
  normalizePreviewTarget,
} from './confirmDelete';

test('buildDeleteConfirmationCopy formats user deletion confirmation with name and warning', () => {
  const copy = buildDeleteConfirmationCopy({
    entityKind: 'usuário',
    entityName: 'Ana Paula Silva',
    extraDetail: 'O acesso ao sistema será revogado imediatamente.',
  });
  assert.equal(copy.title, 'Confirmar exclusão — Usuário');
  assert.match(copy.description, /Deseja realmente excluir usuário "Ana Paula Silva"\?/);
  assert.match(copy.description, /acesso ao sistema será revogado/);
  assert.equal(copy.confirmLabel, 'Confirmar exclusão');
  assert.equal(copy.cancelLabel, 'Cancelar');
  assert.equal(copy.amountLabel, undefined);
});

test('buildDeleteConfirmationCopy includes formatted BRL value for financial deletions', () => {
  const copy = buildDeleteConfirmationCopy({
    entityKind: 'lançamento financeiro',
    entityName: 'Honorários Contábeis 04/2026',
    amount: 1850.5,
    verb: 'estornar',
  });
  assert.equal(copy.title, 'Confirmar estorno — Lançamento financeiro');
  assert.match(copy.description, /estornar lançamento financeiro "Honorários Contábeis 04\/2026"/);
  assert.match(copy.description, /1\.850,50/);
  assert.equal(copy.confirmLabel, 'Confirmar estorno');
  assert.ok(copy.amountLabel?.includes('1.850,50'));
});

test('buildPdfPreviewTarget enforces .pdf extension, application/pdf MIME, and empty url to avoid dead blob URLs', () => {
  const rawBlob = new Blob(['%PDF-1.4 sample'], { type: 'application/octet-stream' });
  const target = buildPdfPreviewTarget({
    name: 'relatorio-dre-2026',
    blob: rawBlob,
    aid: 'aid-123',
  });
  assert.equal(target.mode, 'preview');
  assert.equal(target.name, 'relatorio-dre-2026.pdf');
  assert.equal(target.url, '');
  assert.equal(target.blob?.type, 'application/pdf');
  assert.equal(target.aid, 'aid-123');
});

test('normalizePreviewTarget strips ephemeral blob: URLs when blob is present', () => {
  const pdfBlob = new Blob(['%PDF-1.4'], { type: 'application/pdf' });
  const normalized = normalizePreviewTarget({
    mode: 'preview',
    name: 'holerite-abril',
    url: 'blob:http://localhost:3000/dead-id',
    blob: pdfBlob,
  });
  assert.equal(normalized.name, 'holerite-abril.pdf');
  assert.equal(normalized.url, '');
  assert.equal(normalized.blob?.type, 'application/pdf');
});
