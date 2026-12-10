import test from 'node:test';
import assert from 'node:assert/strict';
import {
  computeWhatsappPerformanceReport,
  formatDurationCompact,
} from './crmWhatsappPerformance';
import { normalizeCrmApexState } from './crmApexEngine';

test('formatDurationCompact formats seconds, minutes, and hours cleanly', () => {
  assert.equal(formatDurationCompact(42), '42s');
  assert.equal(formatDurationCompact(135), '2m 15s');
  assert.equal(formatDurationCompact(3660), '1h 01m');
});

test('computeWhatsappPerformanceReport aggregates volume by WhatsApp number, average response time, and sector routing distribution', () => {
  const nowIso = '2026-05-15T15:00:00.000Z';
  const base = normalizeCrmApexState(undefined);
  const line1 = base.whatsappLines![0];
  const line2 = base.whatsappLines![1];

  const customState = {
    ...base,
    conversations: [
      {
        id: 'conv-perf-1',
        contactId: base.contacts[0].id,
        channel: 'whatsapp' as const,
        status: 'aberta' as const,
        unreadCount: 0,
        lastMessageAtIso: '2026-05-15T14:05:00.000Z',
        aiAutoReplyEnabled: true,
        whatsappAccountId: line1.id,
        assignedSector: 'Fiscal',
        messages: [
          {
            id: 'm1',
            conversationId: 'conv-perf-1',
            sender: 'cliente' as const,
            senderName: 'Cliente 1',
            body: 'Preciso da guia DARF',
            createdAtIso: '2026-05-15T14:00:00.000Z',
            whatsappAccountId: line1.id,
          },
          {
            id: 'm2',
            conversationId: 'conv-perf-1',
            sender: 'humano' as const,
            senderName: 'Consultor Fiscal',
            body: 'Enviando a guia agora!',
            createdAtIso: '2026-05-15T14:02:00.000Z', // 120s response
            whatsappAccountId: line1.id,
          },
        ],
      },
      {
        id: 'conv-perf-2',
        contactId: base.contacts[1]?.id || base.contacts[0].id,
        channel: 'whatsapp' as const,
        status: 'aberta' as const,
        unreadCount: 1,
        lastMessageAtIso: '2026-05-15T14:31:00.000Z',
        aiAutoReplyEnabled: false,
        whatsappAccountId: line2.id,
        assignedSector: 'Financeiro',
        messages: [
          {
            id: 'm3',
            conversationId: 'conv-perf-2',
            sender: 'cliente' as const,
            senderName: 'Cliente 2',
            body: 'Segunda via do boleto por favor',
            createdAtIso: '2026-05-15T14:30:00.000Z',
            whatsappAccountId: line2.id,
          },
          {
            id: 'm4',
            conversationId: 'conv-perf-2',
            sender: 'ia' as const,
            senderName: 'Agente IA',
            body: 'Já encaminhei para o Financeiro.',
            createdAtIso: '2026-05-15T14:31:00.000Z', // 60s response
            whatsappAccountId: line2.id,
          },
          {
            id: 'm5',
            conversationId: 'conv-perf-2',
            sender: 'humano' as const,
            senderName: 'Ana Financeiro',
            body: 'Segue o link do boleto atualizado.',
            createdAtIso: '2026-05-15T14:31:30.000Z',
            whatsappAccountId: line2.id,
          },
        ],
      },
    ],
    overflowAssignments: [],
  };

  const report = computeWhatsappPerformanceReport({
    crmState: customState,
    period: '7d',
    nowIso,
  });

  assert.equal(report.summary.totalReceived, 2);
  assert.equal(report.summary.totalSent, 3);
  assert.equal(report.summary.totalMessages, 5);
  assert.equal(report.summary.avgResponseSeconds, 90); // (120 + 60) / 2
  assert.equal(report.summary.totalRoutedAttendances, 2);

  const row1 = report.messagesByNumber.find((r) => r.lineId === line1.id);
  const row2 = report.messagesByNumber.find((r) => r.lineId === line2.id);
  assert.equal(row1?.received, 1);
  assert.equal(row1?.sent, 1);
  assert.equal(row1?.avgResponseSeconds, 120);
  assert.equal(row2?.received, 1);
  assert.equal(row2?.sent, 2);
  assert.equal(row2?.avgResponseSeconds, 60);

  const fiscalRow = report.attendancesBySector.find((s) => s.sectorName === 'Fiscal');
  const finRow = report.attendancesBySector.find((s) => s.sectorName === 'Financeiro');
  assert.equal(fiscalRow?.routedCount, 1);
  assert.equal(fiscalRow?.sharePercent, 50);
  assert.equal(finRow?.routedCount, 1);
  assert.equal(finRow?.sharePercent, 50);

  // Filter by single WhatsApp line
  const filtered = computeWhatsappPerformanceReport({
    crmState: customState,
    period: '7d',
    selectedLineId: line2.id,
    nowIso,
  });
  assert.equal(filtered.messagesByNumber.length, 1);
  assert.equal(filtered.summary.totalMessages, 3);
  assert.equal(filtered.summary.avgResponseSeconds, 60);
});
