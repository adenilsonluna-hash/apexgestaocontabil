import test from 'node:test';
import assert from 'node:assert/strict';
import { createSeededState } from './finance';
import { resolveOrRecoverDocument } from './documentRecovery';
import {
  cacheBlobInMemory,
  dataUrlToBlob,
  resolveStoredBlob,
  sanitizeDownloadFilename,
} from './storage';

test('dataUrlToBlob decodes base64 and plain text data URLs accurately', async () => {
  const b64 = Buffer.from('APEX-PDF-TEST', 'utf8').toString('base64');
  const blob = dataUrlToBlob(`data:application/pdf;base64,${b64}`);
  assert.ok(blob);
  assert.equal(blob.type, 'application/pdf');
  assert.equal(await blob.text(), 'APEX-PDF-TEST');

  const plain = dataUrlToBlob('data:text/plain;charset=utf-8,Ol%C3%A1%20APEX');
  assert.ok(plain);
  assert.equal(await plain.text(), 'Olá APEX');

  assert.equal(dataUrlToBlob('https://example.com/file.pdf'), null);
});

test('sanitizeDownloadFilename strips illegal path characters safely', () => {
  assert.equal(sanitizeDownloadFilename('Guia / DAS: 11*2026?.pdf'), 'Guia - DAS- 11-2026-.pdf');
  assert.equal(sanitizeDownloadFilename('   '), 'documento-apex.pdf');
});

test('resolveStoredBlob resolves memory cache and data URLs, and rejects dead blob URLs cleanly', async () => {
  const sample = new Blob(['conteudo-valido'], { type: 'text/plain' });
  cacheBlobInMemory('aid-mem-test', sample);
  const fromMem = await resolveStoredBlob('aid-mem-test', '');
  assert.ok(fromMem);
  assert.equal(await fromMem.blob.text(), 'conteudo-valido');

  const dead = await resolveStoredBlob('aid-inexistente', 'blob:http://localhost:3000/expired-uuid');
  assert.equal(dead, null);
});

test('resolveOrRecoverDocument automatically regenerates previously launched contracts, quotes, and archived documents when cache expired', async () => {
  const state = createSeededState();

  // 1. Simulate a previously saved contract doc in state.d whose old blob: URL died
  const seededContract = state.generatedContracts?.[0];
  assert.ok(seededContract);
  seededContract.docId = 'doc-contract-legacy';
  state.d.push({
    id: 'doc-contract-legacy',
    cli: 'modelo-c1',
    nome: `${seededContract.numero}.pdf`,
    aid: 'aid-expired-contract',
    url: 'blob:https://old-session.example/dead-contract',
    tam: 25000,
    cat: 'doc',
    tp: 'altcontratual',
    dir: 'e',
    data: '2026-11-20',
    vis: true,
  });

  const recoveredContract = await resolveOrRecoverDocument(state, {
    name: `${seededContract.numero}.pdf`,
    aid: 'aid-expired-contract',
    url: 'blob:https://old-session.example/dead-contract',
    docId: 'doc-contract-legacy',
  });
  assert.ok(recoveredContract);
  assert.equal(recoveredContract.recoveredSource, 'contract');
  assert.equal(recoveredContract.mimeType, 'application/pdf');
  assert.ok(recoveredContract.blob.size > 1000);

  // 2. Simulate a previously launched tax guide whose old blob: URL expired
  state.d.push({
    id: 'doc-guide-legacy',
    cli: 'modelo-c1',
    nome: 'Guia DAS 10-2026.pdf',
    aid: 'aid-expired-guide',
    url: 'blob:https://old-session.example/dead-guide',
    tam: 18000,
    cat: 'guia',
    tp: 'das',
    dir: 'e',
    data: '2026-10-15',
    venc: '2026-10-20',
    valor: 890,
    gst: 'p',
    desc: 'Guia DAS competência 10/2026 lançada anteriormente',
    vis: true,
  });

  const recoveredGuide = await resolveOrRecoverDocument(state, {
    name: 'Guia DAS 10-2026.pdf',
    aid: 'aid-expired-guide',
    url: 'blob:https://old-session.example/dead-guide',
    docId: 'doc-guide-legacy',
  });
  assert.ok(recoveredGuide);
  assert.equal(recoveredGuide.recoveredSource, 'registry_mirror');
  assert.equal(recoveredGuide.mimeType, 'application/pdf');
  assert.ok(recoveredGuide.blob.size > 500);

  // 3. Simulate a previously saved quote whose old blob: URL died
  const seededQuote = state.quotes?.[0];
  if (seededQuote) {
    seededQuote.docAreaClienteId = 'doc-quote-legacy';
    state.d.push({
      id: 'doc-quote-legacy',
      cli: 'modelo-c1',
      nome: `Orcamento-${seededQuote.numero}.pdf`,
      aid: 'aid-expired-quote',
      url: 'blob:https://old-session.example/dead-quote',
      tam: 15000,
      cat: 'doc',
      tp: 'outros',
      dir: 'e',
      data: '2026-11-18',
      vis: true,
    });

    const recoveredQuote = await resolveOrRecoverDocument(state, {
      name: `Orcamento-${seededQuote.numero}.pdf`,
      aid: 'aid-expired-quote',
      url: 'blob:https://old-session.example/dead-quote',
      docId: 'doc-quote-legacy',
    });
    assert.ok(recoveredQuote);
    assert.equal(recoveredQuote.recoveredSource, 'quote');
    assert.ok(recoveredQuote.blob.size > 1000);
  }
});
