import assert from 'node:assert/strict';
import test from 'node:test';
import {
  QUICK_RESEARCH_TOPICS,
  buildExternalSearchLinks,
  normalizeSearchQuery,
} from './webSearchLinks';

test('normalizeSearchQuery collapses extra whitespace and trims ends', () => {
  assert.equal(normalizeSearchQuery('   Simples   Nacional \n 2026  '), 'Simples Nacional 2026');
  assert.equal(normalizeSearchQuery('   '), '');
});

test('buildExternalSearchLinks builds safe https Google, YouTube, News and Gov.br URLs for custom query', () => {
  const result = buildExternalSearchLinks('  Reforma Tributária IBS/CBS  ', 'Contabilidade');
  assert.equal(result.hasCustomQuery, true);
  assert.equal(result.effectiveQuery, 'Reforma Tributária IBS/CBS');
  assert.equal(result.links.length, 4);

  const byId = Object.fromEntries(result.links.map((l) => [l.id, l]));
  assert.equal(
    byId.google.href,
    `https://www.google.com/search?q=${encodeURIComponent('Reforma Tributária IBS/CBS')}`,
  );
  assert.equal(
    byId.youtube.href,
    `https://www.youtube.com/results?search_query=${encodeURIComponent('Reforma Tributária IBS/CBS')}`,
  );
  assert.ok(byId.google_news.href.startsWith('https://news.google.com/search?q='));
  assert.ok(byId.gov_br.href.includes(encodeURIComponent('site:gov.br OR site:planalto.gov.br')));

  for (const link of result.links) {
    assert.ok(link.href.startsWith('https://'), `Link ${link.id} must use https://`);
  }
});

test('buildExternalSearchLinks falls back to category-specific Portuguese query when input is empty', () => {
  const trabalhista = buildExternalSearchLinks('   ', 'Trabalhista');
  assert.equal(trabalhista.hasCustomQuery, false);
  assert.ok(trabalhista.effectiveQuery.includes('eSocial'));
  assert.ok(trabalhista.links[0].href.includes(encodeURIComponent('eSocial')));

  const unknown = buildExternalSearchLinks('', 'Categoria Inexistente');
  assert.equal(unknown.hasCustomQuery, false);
  assert.equal(unknown.effectiveQuery, 'contabilidade tributário empresarial');
});

test('QUICK_RESEARCH_TOPICS provides concise Portuguese accounting topics', () => {
  assert.ok(QUICK_RESEARCH_TOPICS.length >= 4);
  assert.ok(QUICK_RESEARCH_TOPICS.includes('Simples Nacional'));
  assert.ok(QUICK_RESEARCH_TOPICS.includes('Reforma Tributária'));
});
