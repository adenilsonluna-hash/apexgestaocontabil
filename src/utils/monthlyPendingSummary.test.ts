import assert from 'node:assert/strict';
import test from 'node:test';
import { createSeededState } from './finance';
import { buildRawMimeEmail, encodeBase64UrlUtf8, encodeMimeHeaderUtf8 } from './gmailClient';
import {
  appendMonthlyPendingEmailHistory,
  buildMonthlyPendingClientSummaries,
  buildMonthlyPendingEmailContent,
  isMonthlyPendingDispatchDue,
  normalizeMonthlyPendingEmailConfig,
} from './monthlyPendingSummary';

test('buildMonthlyPendingClientSummaries aggregates open receivables and pending docs per external client', () => {
  const state = createSeededState();
  state.c.push({
    id: 'cli-test',
    nome: 'Comércio Sol Nascente Ltda',
    doc: '22.333.444/0001-55',
    email: 'financeiro@solnascente.com.br',
    st: 'ativo',
    regime: 'simples_nacional',
  });
  state.l.push(
    {
      id: 'rec-overdue',
      tipo: 'r',
      desc: 'Honorários Outubro/2026',
      valor: 850,
      venc: '2026-10-10',
      pago: null,
      cli: 'cli-test',
    },
    {
      id: 'rec-paid',
      tipo: 'r',
      desc: 'Honorários Setembro/2026',
      valor: 850,
      venc: '2026-09-10',
      pago: '2026-09-09',
      cli: 'cli-test',
    },
  );
  state.docRequests.push({
    id: 'req-1',
    cli: 'cli-test',
    titulo: 'Extrato Bancário Outubro',
    prazo: '2026-11-15',
    status: 'pendente',
    criadoEm: '2026-11-01',
  });
  state.d.push({
    id: 'guia-1',
    cli: 'cli-test',
    nome: 'DAS_Outubro_2026.pdf',
    aid: 'a1',
    url: 'blob:1',
    tam: 500,
    cat: 'guia',
    gst: 'p',
    venc: '2026-11-20',
    valor: 420.5,
    data: '2026-11-05',
  });

  const summaries = buildMonthlyPendingClientSummaries(state, '2026-11', '2026-11-22');
  // Self-office client must not appear in external client email summaries
  assert.equal(summaries.some((s) => s.clientId === 'self-office-apex'), false);

  const sol = summaries.find((s) => s.clientId === 'cli-test');
  assert.ok(sol);
  assert.equal(sol.hasValidEmail, true);
  assert.equal(sol.receivables.length, 1);
  assert.equal(sol.receivablesTotal, 850);
  assert.equal(sol.overdueReceivablesCount, 1);
  assert.ok(sol.pendingDocuments.some((d) => d.kind === 'solicitacao' && d.label.includes('Extrato')));
  assert.ok(sol.pendingDocuments.some((d) => d.kind === 'guia_pendente' && d.label.includes('DAS')));
});

test('buildMonthlyPendingEmailContent generates Portuguese subject, text, and HTML with receivables & PIX', () => {
  const state = createSeededState();
  const externalClient = state.c.find((c) => !c.isSelfOffice && c.st !== 'inativo');
  assert.ok(externalClient);
  state.l.push({
    id: 'rec-nov-2026-deterministic',
    tipo: 'r',
    desc: 'Honorários Novembro/2026',
    valor: 950,
    venc: '2026-11-15',
    pago: null,
    cli: externalClient.id,
  });

  const summaries = buildMonthlyPendingClientSummaries(state, '2026-11', '2026-11-22');
  const first = summaries.find((s) => s.clientId === externalClient.id);
  assert.ok(first);
  assert.ok(first.receivables.length >= 1);

  const email = buildMonthlyPendingEmailContent(first, state.config.prest, '2026-11');
  assert.match(email.subject, /Resumo Mensal de Pendências/);
  assert.match(email.subject, new RegExp(first.clientName.slice(0, 8)));
  assert.match(email.textBody, new RegExp(first.clientName.slice(0, 8)));
  assert.match(email.htmlBody, /<html/i);
  assert.match(email.htmlBody, /PIX/i);
});

test('isMonthlyPendingDispatchDue checks enabled flag, day of month, and lastSentMonth', () => {
  const cfg = normalizeMonthlyPendingEmailConfig({ enabled: true, dayOfMonth: 10 });
  assert.equal(isMonthlyPendingDispatchDue(cfg, '2026-11-09'), false);
  assert.equal(isMonthlyPendingDispatchDue(cfg, '2026-11-10'), true);
  assert.equal(
    isMonthlyPendingDispatchDue({ ...cfg, lastSentMonth: '2026-11' }, '2026-11-15'),
    false,
  );
  assert.equal(isMonthlyPendingDispatchDue({ ...cfg, enabled: false }, '2026-11-20'), false);

  const updated = appendMonthlyPendingEmailHistory(
    cfg,
    [
      {
        id: 'log-1',
        competencia: '2026-11',
        sentAtIso: '2026-11-22T10:00:00.000Z',
        clientId: 'c1',
        clientName: 'Cliente 1',
        recipientEmail: 'cli@empresa.com',
        receivablesCount: 1,
        receivablesTotal: 500,
        pendingDocsCount: 2,
        status: 'enviado',
      },
    ],
    '2026-11',
  );
  assert.equal(updated.lastSentMonth, '2026-11');
  assert.equal(updated.history?.length, 1);
});

test('Gmail MIME helpers encode UTF-8 headers and base64url payloads properly', () => {
  const encodedSubject = encodeMimeHeaderUtf8('Resumo Mensal de Pendências — Nov/2026');
  assert.ok(encodedSubject.startsWith('=?UTF-8?B?'));
  assert.ok(encodedSubject.endsWith('?='));

  const mime = buildRawMimeEmail({
    to: 'cliente@empresa.com',
    subject: 'Resumo Mensal de Pendências',
    textBody: 'Olá cliente, confira suas pendências.',
    htmlBody: '<p>Olá cliente</p>',
    replyTo: 'adenilsonluna@gmail.com',
  });
  assert.match(mime, /^To: cliente@empresa\.com/m);
  assert.match(mime, /^Reply-To: adenilsonluna@gmail\.com/m);
  assert.match(mime, /Content-Type: multipart\/alternative;/);

  const b64url = encodeBase64UrlUtf8(mime);
  assert.equal(/[+/=]/.test(b64url), false);
  assert.ok(b64url.length > 50);
});
