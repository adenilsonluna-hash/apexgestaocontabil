import assert from 'node:assert/strict';
import test from 'node:test';
import { createDefaultWhatsappLines } from './crmWhatsappMulti';
import {
  createDefaultOverflowRules,
  createSeededOverflowAssignments,
} from './crmWhatsappOverflow';
import {
  buildAttendanceReportCsv,
  computeAttendancePerformanceReport,
  formatResponseDuration,
} from './crmAttendanceReport';
import type { CrmContact } from '../types/crmApex';

test('formatResponseDuration formats seconds, minutes, and hours cleanly', () => {
  assert.equal(formatResponseDuration(0), '—');
  assert.equal(formatResponseDuration(42), '42s');
  assert.equal(formatResponseDuration(120), '2m');
  assert.equal(formatResponseDuration(135), '2m 15s');
  assert.equal(formatResponseDuration(3720), '1h 2m');
});

test('computeAttendancePerformanceReport calculates response time, overflow volume, resolution rate, and category filtering', () => {
  const nowMs = Date.UTC(2026, 11, 1, 12, 0, 0);
  const lines = createDefaultWhatsappLines();
  const rules = createDefaultOverflowRules(lines);
  const contacts: CrmContact[] = [
    {
      id: 'ct-1',
      name: 'Ana Paula',
      company: 'Alfa',
      phone: '(11) 99111-2222',
      email: 'ana@alfa.com',
      avatarInitials: 'AP',
      avatarTone: '#10B981',
      notes: '',
      createdAtIso: new Date(nowMs).toISOString(),
    },
    {
      id: 'ct-2',
      name: 'Bruno Lima',
      company: 'Beta',
      phone: '(11) 99333-4444',
      email: 'bruno@beta.com',
      avatarInitials: 'BL',
      avatarTone: '#38BDF8',
      notes: '',
      createdAtIso: new Date(nowMs).toISOString(),
    },
    {
      id: 'ct-3',
      name: 'Carla Dias',
      company: 'Gama',
      phone: '(11) 99555-6666',
      email: 'carla@gama.com',
      avatarInitials: 'CD',
      avatarTone: '#F59E0B',
      notes: '',
      createdAtIso: new Date(nowMs).toISOString(),
    },
  ];
  const assignments = createSeededOverflowAssignments({
    contacts,
    conversations: [],
    lines,
    rules,
    nowMs,
  });

  const report = computeAttendancePerformanceReport({
    lines,
    assignments,
    rules,
    nowMs,
  });

  assert.equal(report.totalOverflowVolume, 6);
  assert.equal(report.resolvedVolume, 3);
  assert.equal(report.overallResolutionRatePct, 50);
  assert.ok(report.avgResponseSeconds > 0);
  assert.equal(report.rows.length, 3);
  assert.equal(report.chartData.length, 3);

  const finOnly = computeAttendancePerformanceReport({
    lines,
    assignments,
    rules,
    categoryFilter: 'suporte_financeiro',
    nowMs,
  });
  assert.equal(finOnly.rows.length, 1);
  assert.equal(finOnly.rows[0].attendantName, 'Carlos Eduardo');
  assert.equal(finOnly.totalOverflowVolume, 3);
  assert.equal(finOnly.resolvedVolume, 2);
  assert.equal(finOnly.overallResolutionRatePct, 67);

  const csv = buildAttendanceReportCsv(report);
  assert.ok(csv.startsWith('\uFEFFAtendente;WhatsApp;'));
  assert.ok(csv.includes('Carlos Eduardo'));
  assert.ok(csv.includes('Marina Alves'));
});
