import assert from 'node:assert/strict';
import test from 'node:test';
import { createDefaultWhatsappLines } from './crmWhatsappMulti';
import { createDefaultOverflowRules } from './crmWhatsappOverflow';
import {
  parseKeywordList,
  testKeywordRoutingMatch,
  upsertKeywordRoutingRule,
} from './crmWhatsappKeywordRouting';

test('parseKeywordList splits, trims, and deduplicates Portuguese keywords cleanly', () => {
  const parsed = parseKeywordList('Boleto, 2ª via; PIX\nboleto,  , a, Fatura');
  assert.deepEqual(parsed, ['Boleto', '2ª via', 'PIX', 'Fatura']);
});

test('upsertKeywordRoutingRule maps distinct keywords to distinct Atendimento and Suporte/Financeiro WhatsApp numbers', () => {
  const lines = createDefaultWhatsappLines();
  const baseRules = createDefaultOverflowRules(lines);

  const finResult = upsertKeywordRoutingRule(baseRules, lines, {
    name: 'Financeiro · Reembolso & Nota',
    keywords: ['reembolso', 'estorno', 'nota fiscal'],
    targetCategory: 'suporte_financeiro',
    targetLineId: 'wa-line-suporte-fin',
  });

  const salesResult = upsertKeywordRoutingRule(finResult.rules, lines, {
    name: 'Comercial · Franquia & Parceria',
    keywords: ['franquia', 'parceria'],
    targetCategory: 'atendimento',
    targetLineId: 'wa-line-atendente',
  });

  // Test message hitting Suporte/Financeiro keyword -> distinct WhatsApp line 3
  const finMatch = testKeywordRoutingMatch({
    messageText: 'Preciso solicitar um reembolso da última fatura',
    lines,
    rules: salesResult.rules,
  });
  assert.equal(finMatch.matched, true);
  assert.equal(finMatch.targetCategory, 'suporte_financeiro');
  assert.equal(finMatch.targetLineId, 'wa-line-suporte-fin');
  assert.ok(finMatch.matchedKeywords.includes('reembolso'));

  // Test message hitting Atendimento keyword -> distinct WhatsApp line 2
  const salesMatch = testKeywordRoutingMatch({
    messageText: 'Olá, quero saber sobre parceria comercial para minha rede',
    lines,
    rules: salesResult.rules,
  });
  assert.equal(salesMatch.matched, true);
  assert.equal(salesMatch.targetCategory, 'atendimento');
  assert.equal(salesMatch.targetLineId, 'wa-line-atendente');
  assert.ok(salesMatch.matchedKeywords.includes('parceria'));
});
