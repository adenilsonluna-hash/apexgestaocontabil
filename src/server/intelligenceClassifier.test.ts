import test from 'node:test';
import assert from 'node:assert/strict';
import {
  categorizeContentItem,
  computeNextTwoHourCronIso,
  extractSafeYoutubeVideoId,
  matchesFilterCategory,
  normalizeContentUrl,
  parseIso8601Duration,
  sanitizePlainSummary,
} from './intelligenceClassifier.ts';

test('categorizeContentItem classifies accounting, labor (worker & employer), economy, investments, and business topics', () => {
  const acc = categorizeContentItem({
    title: 'Receita Federal atualiza regras do Simples Nacional e reforma tributária para 2026',
  });
  assert.equal(acc.primaryCategory, 'Contabilidade');
  assert.ok(acc.tags.includes('Contabilidade'));

  const labor = categorizeContentItem({
    title: 'TST define entendimento sobre horas extras e direitos do trabalhador e do empregador no eSocial',
  });
  assert.equal(labor.primaryCategory, 'Trabalhista');
  assert.ok(labor.tags.includes('Direitos do Trabalhador'));
  assert.ok(labor.tags.includes('Direitos do Empregador'));

  const inv = categorizeContentItem({
    title: 'Tesouro Direto e dividendos na B3: onde aplicar renda fixa com Selic em destaque',
  });
  assert.equal(inv.primaryCategory, 'Investimentos');
  assert.equal(matchesFilterCategory(inv, 'Economia & Investimentos'), true);

  const econ = categorizeContentItem({
    title: 'Copom e Banco Central avaliam IPCA e projeção do PIB brasileiro',
  });
  assert.equal(econ.primaryCategory, 'Economia');
  assert.equal(matchesFilterCategory(econ, 'Economia & Investimentos'), true);

  const biz = categorizeContentItem({
    title: 'Sebrae lança programa de gestão empresarial e fluxo de caixa para PMEs',
  });
  assert.equal(biz.primaryCategory, 'Negócios');
  assert.equal(matchesFilterCategory(biz, 'Negócios'), true);

  // Word-boundary guard: "vendas" or "irrestrito" must not match short acronyms like "das" or "iss"
  const offTopic = categorizeContentItem({
    title: 'Clubes do CFU/FFU pedem ao Cade aval irrestrito à venda de direitos do Brasileirão',
    summary: 'Negociação esportiva entre clubes para transmissão do campeonato.',
  });
  assert.equal(offTopic.matchedScore, 0);
});

test('sanitizePlainSummary strips HTML tags, script tags, RSS footers, and decorative dividers safely', () => {
  const dirty =
    '<p>Nova norma da <strong>Receita &amp; PGFN</strong><script>alert(1)</script> entra em vigor &quot;hoje&quot;. ______________ The post Nova norma appeared first on InfoMoney.</p>';
  const clean = sanitizePlainSummary(dirty);
  assert.equal(clean, 'Nova norma da Receita & PGFN entra em vigor "hoje".');
  assert.equal(clean.includes('<script>'), false);
  assert.equal(clean.includes('<p>'), false);
  assert.equal(clean.includes('The post'), false);
  assert.equal(clean.includes('____'), false);
});

test('parseIso8601Duration formats YouTube ISO-8601 video durations accurately', () => {
  assert.equal(parseIso8601Duration('PT14M8S'), '14:08');
  assert.equal(parseIso8601Duration('PT1H2M5S'), '1:02:05');
  assert.equal(parseIso8601Duration('PT45S'), '0:45');
  assert.equal(parseIso8601Duration('PT0S'), null);
  assert.equal(parseIso8601Duration('invalid'), null);
});

test('extractSafeYoutubeVideoId accepts valid 11-char IDs/URLs and blocks unsafe inputs', () => {
  assert.equal(extractSafeYoutubeVideoId('dQw4w9WgXcQ'), 'dQw4w9WgXcQ');
  assert.equal(
    extractSafeYoutubeVideoId('https://www.youtube.com/watch?v=abcDEF_1234&feature=share'),
    'abcDEF_1234',
  );
  assert.equal(extractSafeYoutubeVideoId('https://youtu.be/xyz987-6543'), 'xyz987-6543');
  assert.equal(extractSafeYoutubeVideoId('https://www.youtube.com/shorts/AbC12345678'), 'AbC12345678');
  assert.equal(extractSafeYoutubeVideoId('javascript:alert(1)'), null);
  assert.equal(extractSafeYoutubeVideoId('too-short'), null);
  assert.equal(extractSafeYoutubeVideoId('https://evil.com/watch?v=dQw4w9WgXcQ'), null);
});

test('normalizeContentUrl strips tracking params, trailing slashes, and rejects unsafe schemes or internal hosts', () => {
  assert.equal(
    normalizeContentUrl(
      'https://www.infomoney.com.br/economia/noticia/?utm_source=rss&utm_medium=feed&id=42#top',
    ),
    'https://www.infomoney.com.br/economia/noticia?id=42',
  );
  assert.equal(normalizeContentUrl('javascript:alert(1)'), null);
  assert.equal(normalizeContentUrl('data:text/html,<h1>x</h1>'), null);
  assert.equal(normalizeContentUrl('http://127.0.0.1:3000/secret'), null);
  assert.equal(normalizeContentUrl('http://169.254.169.254/latest/meta-data'), null);
});

test('computeNextTwoHourCronIso advances to next even hour cleanly', () => {
  const sample = new Date(2026, 10, 24, 9, 25, 0);
  const next = new Date(computeNextTwoHourCronIso(sample));
  assert.equal(next.getHours(), 10);
  assert.equal(next.getMinutes(), 0);
});
