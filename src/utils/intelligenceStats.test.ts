import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildIntelligenceStatsSummary,
  type IntelligenceStatsInputItem,
} from './intelligenceStats.ts';

const sampleItems: IntelligenceStatsInputItem[] = [
  {
    id: 1,
    mediaType: 'artigo',
    title: 'Reforma Tributária: novas regras para o Simples Nacional',
    url: 'https://portal.example.com/reforma',
    sourceName: 'Exame',
    primaryCategory: 'Contabilidade',
    accessCount: 14,
    lastAccessedAtIso: '2026-11-24T15:00:00.000Z',
    publishedAtIso: '2026-11-24T12:00:00.000Z',
  },
  {
    id: 2,
    mediaType: 'artigo',
    title: 'TST atualiza súmula sobre horas extras e escala',
    url: 'https://portal.example.com/tst-horas',
    sourceName: 'TST',
    primaryCategory: 'Trabalhista',
    accessCount: 9,
    lastAccessedAtIso: '2026-11-24T14:00:00.000Z',
    publishedAtIso: '2026-11-24T11:00:00.000Z',
  },
  {
    id: 3,
    mediaType: 'artigo',
    title: 'Copom avalia trajetória da Selic',
    url: 'https://portal.example.com/selic',
    sourceName: 'Agência Brasil',
    primaryCategory: 'Economia',
    accessCount: 0,
    publishedAtIso: '2026-11-24T13:00:00.000Z',
  },
  {
    id: 4,
    mediaType: 'video',
    title: 'TV Receita explica Malha Fina PJ',
    url: 'https://www.youtube.com/watch?v=abcDEF12345',
    sourceName: 'TV Receita Federal',
    primaryCategory: 'Contabilidade',
    youtubeVideoId: 'abcDEF12345',
    duration: '10:15',
    accessCount: 22,
    lastAccessedAtIso: '2026-11-24T16:00:00.000Z',
    publishedAtIso: '2026-11-24T10:00:00.000Z',
  },
  {
    id: 5,
    mediaType: 'video',
    title: 'Fluxo de caixa para PMEs no Sebrae',
    url: 'https://www.youtube.com/watch?v=xyz98765432',
    sourceName: 'Sebrae',
    primaryCategory: 'Negócios',
    youtubeVideoId: 'xyz98765432',
    duration: '08:40',
    accessCount: 5,
    publishedAtIso: '2026-11-24T14:30:00.000Z',
  },
];

test('buildIntelligenceStatsSummary ranks top articles and featured videos by accessCount descending', () => {
  const stats = buildIntelligenceStatsSummary(sampleItems, 3);
  assert.equal(stats.totalItems, 5);
  assert.equal(stats.totalArticles, 3);
  assert.equal(stats.totalVideos, 2);
  assert.equal(stats.totalAccesses, 50);
  assert.equal(stats.hasRecordedAccesses, true);
  assert.equal(stats.topCategoryName, 'Contabilidade');

  assert.equal(stats.topArticles[0].id, 1);
  assert.equal(stats.topArticles[0].accessCount, 14);
  assert.equal(stats.topArticles[1].id, 2);
  assert.equal(stats.topArticles[2].id, 3);

  assert.equal(stats.topVideos[0].id, 4);
  assert.equal(stats.topVideos[0].accessCount, 22);
  assert.equal(stats.topVideos[1].id, 5);

  const contabSeries = stats.categorySeries.find((c) => c.category === 'Contabilidade');
  assert.ok(contabSeries);
  assert.equal(contabSeries.artigos, 1);
  assert.equal(contabSeries.videos, 1);
  assert.equal(contabSeries.total, 2);
  assert.equal(contabSeries.acessos, 36);
});

test('buildIntelligenceStatsSummary falls back cleanly to most recent items when zero accesses exist', () => {
  const freshItems: IntelligenceStatsInputItem[] = [
    {
      id: 10,
      mediaType: 'artigo',
      title: 'Artigo mais antigo',
      url: 'https://portal.example.com/old',
      sourceName: 'InfoMoney',
      primaryCategory: 'Investimentos',
      accessCount: 0,
      publishedAtIso: '2026-11-20T10:00:00.000Z',
    },
    {
      id: 11,
      mediaType: 'artigo',
      title: 'Artigo mais recente',
      url: 'https://portal.example.com/new',
      sourceName: 'InfoMoney',
      primaryCategory: 'Investimentos',
      accessCount: -5, // invalid negative sanitized to 0
      publishedAtIso: '2026-11-24T17:00:00.000Z',
    },
  ];

  const stats = buildIntelligenceStatsSummary(freshItems, 3);
  assert.equal(stats.hasRecordedAccesses, false);
  assert.equal(stats.totalAccesses, 0);
  assert.equal(stats.topArticles[0].id, 11);
  assert.equal(stats.topArticles[0].accessCount, 0);
  assert.equal(stats.topCategoryName, 'Investimentos');
});
