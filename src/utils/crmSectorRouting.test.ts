import test from 'node:test';
import assert from 'node:assert/strict';
import {
  createDefaultSectorRoutingRules,
  evaluateSectorRoutingRule,
  normalizeSectorRoutingRules,
  parseSectorKeywords,
} from './crmSectorRouting';
import { createDefaultWhatsappLines } from './crmWhatsappMulti';
import type { CrmSectorRoutingRule } from '../types/crmApex';

test('createDefaultSectorRoutingRules seeds Financeiro, Fiscal, and Atendimento rules with valid WhatsApp links', () => {
  const lines = createDefaultWhatsappLines('(11) 91111-0001');
  const rules = createDefaultSectorRoutingRules(lines);

  assert.equal(rules.length, 3);
  assert.deepEqual(
    rules.map((r) => r.sectorName),
    ['Financeiro', 'Fiscal', 'Atendimento'],
  );
  assert.equal(rules[2].isFallback, true);
  assert.ok(rules[0].whatsappLineIds.length >= 1);
  assert.ok(rules[0].routingDirective.length > 10);
});

test('parseSectorKeywords splits commas/semicolons/newlines and deduplicates accent-insensitively', () => {
  const parsed = parseSectorKeywords('boleto, PIX; Boleto\nSegunda via, pix');
  assert.deepEqual(parsed, ['boleto', 'PIX', 'Segunda via']);
});

test('evaluateSectorRoutingRule matches by priority, supports multiple associated numbers with balanced load, and respects business-hours filter', () => {
  const lines = createDefaultWhatsappLines('(11) 91111-0001');
  lines[1] = {
    ...lines[1],
    id: 'wa-fin-a',
    label: 'WhatsApp Financeiro A',
    connectionStatus: 'connected',
    attendantStatus: 'disponivel',
    active: true,
  };
  lines[2] = {
    ...lines[2],
    id: 'wa-fin-b',
    label: 'WhatsApp Financeiro B',
    connectionStatus: 'connected',
    attendantStatus: 'disponivel',
    active: true,
  };

  const rules: CrmSectorRoutingRule[] = [
    {
      id: 'r-fin',
      sectorName: 'Financeiro',
      keywords: ['boleto', 'fatura'],
      matchMode: 'any',
      whatsappLineIds: ['wa-fin-a', 'wa-fin-b'],
      routingStrategy: 'distribuicao_equilibrada',
      routingDirective: 'Encaminhar boletos para cobrança.',
      priority: 1,
      onlyBusinessHours: true,
      autoAssignNewAttendances: true,
      isFallback: false,
      active: true,
      createdAtIso: '2026-01-01T00:00:00.000Z',
      updatedAtIso: '2026-01-01T00:00:00.000Z',
    },
    {
      id: 'r-atend',
      sectorName: 'Atendimento',
      keywords: ['ajuda'],
      matchMode: 'any',
      whatsappLineIds: [lines[0].id],
      routingStrategy: 'manter_mesmo_whatsapp',
      routingDirective: 'Manter no WhatsApp de entrada.',
      priority: 2,
      onlyBusinessHours: false,
      autoAssignNewAttendances: true,
      isFallback: true,
      active: true,
      createdAtIso: '2026-01-01T00:00:00.000Z',
      updatedAtIso: '2026-01-01T00:00:00.000Z',
    },
  ];

  // During business hours: matches Financeiro and picks less loaded line (wa-fin-b)
  const resInHours = evaluateSectorRoutingRule({
    messageText: 'Preciso da segunda via do BOLETO por favor',
    rules,
    lines,
    incomingLineId: lines[0].id,
    isBusinessHours: true,
    currentLoadsByLineId: { 'wa-fin-a': 5, 'wa-fin-b': 1 },
  });
  assert.equal(resInHours.matched, true);
  assert.equal(resInHours.matchedBy, 'keywords');
  assert.equal(resInHours.sectorName, 'Financeiro');
  assert.equal(resInHours.targetLine?.id, 'wa-fin-b');
  assert.equal(resInHours.linkedLines.length, 2);

  // Outside business hours: skips Financeiro (onlyBusinessHours=true) and falls back to Atendimento on same WhatsApp
  const resAfterHours = evaluateSectorRoutingRule({
    messageText: 'Preciso do boleto agora',
    rules,
    lines,
    incomingLineId: lines[0].id,
    isBusinessHours: false,
  });
  assert.equal(resAfterHours.matched, true);
  assert.equal(resAfterHours.matchedBy, 'fallback');
  assert.equal(resAfterHours.sectorName, 'Atendimento');
  assert.equal(resAfterHours.sameWhatsapp, true);
  assert.equal(resAfterHours.targetLine?.id, lines[0].id);
});

test('normalizeSectorRoutingRules preserves explicit empty array and drops unknown line IDs', () => {
  const lines = createDefaultWhatsappLines('(11) 91111-0001');
  assert.deepEqual(normalizeSectorRoutingRules([], lines), []);

  const normalized = normalizeSectorRoutingRules(
    [
      {
        id: 'r-custom',
        sectorName: 'Fiscal',
        keywords: ['darf'],
        matchMode: 'any',
        whatsappLineIds: [lines[0].id, 'deleted-line-id'],
        routingStrategy: 'numero_principal',
        routingDirective: 'Guia DARF',
        priority: 5,
        autoAssignNewAttendances: true,
        active: true,
        createdAtIso: '2026-01-01T00:00:00.000Z',
        updatedAtIso: '2026-01-01T00:00:00.000Z',
      },
    ],
    lines,
  );
  assert.equal(normalized.length, 1);
  assert.deepEqual(normalized[0].whatsappLineIds, [lines[0].id]);
});
