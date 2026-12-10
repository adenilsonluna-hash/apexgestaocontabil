import test from 'node:test';
import assert from 'node:assert/strict';
import {
  type CuratedIntelligenceItem,
  deduplicateIntelligenceItems,
  type IntelligenceSyncSummary,
} from './intelligenceClassifier.ts';
import {
  authorizeCronTriggerRequest,
  extractCronTokenFromHeaders,
  INTELLIGENCE_CRON_ENDPOINT_PATH,
  INTELLIGENCE_CRON_EXPRESSION,
  INTELLIGENCE_CRON_TIMEZONE,
  IntelligenceCronScheduler,
  verifyCronSecret,
} from './intelligenceCronJob.ts';

const baseArticle = (overrides: Partial<CuratedIntelligenceItem> = {}): CuratedIntelligenceItem => ({
  mediaType: 'artigo',
  title: 'Petrobras prevê investimentos de US$ 122 bilhões entre 2027 e 2031',
  summary: 'Conselho de Administração aprovou o plano de negócios para o quinquênio.',
  url: 'https://agenciabrasil.ebc.com.br/economia/noticia/2026-11/petrobras-plano',
  thumbnailUrl: 'https://imagens.ebc.com.br/petrobras.jpg',
  sourceName: 'Agência Brasil',
  sourceFeed: 'agencia_brasil',
  primaryCategory: 'Economia',
  tags: ['Economia', 'Negócios'],
  youtubeVideoId: null,
  duration: null,
  publishedAtIso: '2026-11-24T16:00:00.000Z',
  ...overrides,
});

const baseVideo = (overrides: Partial<CuratedIntelligenceItem> = {}): CuratedIntelligenceItem => ({
  mediaType: 'video',
  title: 'Reforma Tributária: guia prático para empresas do Simples Nacional',
  summary: 'Orientações oficiais da Receita Federal sobre IBS e CBS.',
  url: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ',
  thumbnailUrl: 'https://i.ytimg.com/vi/dQw4w9WgXcQ/hqdefault.jpg',
  sourceName: 'TV Receita Federal',
  sourceFeed: 'youtube_api',
  primaryCategory: 'Contabilidade',
  tags: ['Contabilidade'],
  youtubeVideoId: 'dQw4w9WgXcQ',
  duration: '12:34',
  publishedAtIso: '2026-11-24T15:00:00.000Z',
  ...overrides,
});

test('deduplicateIntelligenceItems prevents duplicates by canonical URL, YouTube video ID, and syndicated headline', () => {
  const googleNewsDuplicate = baseArticle({
    url: 'https://news.google.com/rss/articles/CBMiUniqueRedirectHash123',
    thumbnailUrl: null,
    sourceFeed: 'google_news_rss',
    summary: 'Cobertura atualizada de Google News sobre economia.',
  });
  const directPortalWithTrailingSlashAndUtm = baseArticle({
    url: 'https://agenciabrasil.ebc.com.br/economia/noticia/2026-11/petrobras-plano/?utm_source=rss',
  });
  const directPortalExact = baseArticle();

  const videoFromApi = baseVideo();
  const videoFromShortUrlRss = baseVideo({
    url: 'https://youtu.be/dQw4w9WgXcQ',
    sourceFeed: 'youtube_rss',
    duration: null,
  });

  const result = deduplicateIntelligenceItems([
    googleNewsDuplicate,
    directPortalWithTrailingSlashAndUtm,
    directPortalExact,
    videoFromShortUrlRss,
    videoFromApi,
  ]);

  assert.equal(result.uniqueItems.length, 2);
  assert.equal(result.skippedDuplicates, 3);

  const keptArticle = result.uniqueItems.find((i) => i.mediaType === 'artigo');
  assert.ok(keptArticle);
  assert.equal(keptArticle.sourceFeed, 'agencia_brasil');
  assert.equal(keptArticle.thumbnailUrl, 'https://imagens.ebc.com.br/petrobras.jpg');

  const keptVideo = result.uniqueItems.find((i) => i.mediaType === 'video');
  assert.ok(keptVideo);
  assert.equal(keptVideo.sourceFeed, 'youtube_api');
  assert.equal(keptVideo.duration, '12:34');
});

test('deduplicateIntelligenceItems skips items already stored in database/cache', () => {
  const existing = [
    {
      url: 'https://agenciabrasil.ebc.com.br/economia/noticia/2026-11/petrobras-plano/',
      title: 'Petrobras prevê investimentos de US$ 122 bilhões entre 2027 e 2031',
      youtubeVideoId: null,
      mediaType: 'artigo' as const,
    },
    {
      url: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ',
      title: 'Reforma Tributária',
      youtubeVideoId: 'dQw4w9WgXcQ',
      mediaType: 'video' as const,
    },
  ];

  const incoming = [
    baseArticle({ url: 'https://news.google.com/rss/articles/AnotherRedirectUrl' }),
    baseVideo({ url: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ&feature=share' }),
    baseArticle({
      title: 'TST divulga novas orientações sobre banco de horas e jornada CLT',
      url: 'https://www.tst.jus.br/noticias/banco-de-horas-2026',
      primaryCategory: 'Trabalhista',
    }),
  ];

  const { uniqueItems, skippedDuplicates } = deduplicateIntelligenceItems(incoming, existing);
  assert.equal(uniqueItems.length, 1);
  assert.equal(skippedDuplicates, 2);
  assert.equal(uniqueItems[0].url, 'https://www.tst.jus.br/noticias/banco-de-horas-2026');
});

test('IntelligenceCronScheduler starts/stops cleanly on 2-hour schedule and coalesces concurrent runs', async () => {
  let invocations = 0;
  const scheduler = new IntelligenceCronScheduler(async (trigger): Promise<IntelligenceSyncSummary> => {
    invocations += 1;
    await new Promise((resolve) => setTimeout(resolve, 40));
    const now = new Date().toISOString();
    return {
      trigger,
      status: 'sucesso',
      articlesFetched: 12,
      videosFetched: 6,
      insertedCount: 5,
      skippedDuplicates: 13,
      youtubeSource: 'youtube_api_v3',
      startedAtIso: now,
      finishedAtIso: now,
    };
  });

  // Start without network startup hydration for deterministic unit test
  assert.equal(scheduler.start({ runStartupHydration: false }), true);
  assert.equal(scheduler.start({ runStartupHydration: false }), false); // idempotent

  const statusRunning = scheduler.getStatus();
  assert.equal(statusRunning.active, true);
  assert.equal(statusRunning.cronExpression, INTELLIGENCE_CRON_EXPRESSION);
  assert.equal(statusRunning.timezone, INTELLIGENCE_CRON_TIMEZONE);
  assert.equal(statusRunning.intervalHours, 2);

  // Trigger two overlapping executions — mutex must coalesce into 1 real run
  const [r1, r2] = await Promise.all([
    scheduler.executeOnce('cron'),
    scheduler.executeOnce('manual'),
  ]);
  assert.equal(invocations, 1);
  assert.equal(r1.insertedCount, 5);
  assert.equal(r2.insertedCount, 5);
  assert.equal(scheduler.getStatus().totalCompletedRuns, 1);
  assert.equal(scheduler.getStatus().syncInProgress, false);

  assert.equal(scheduler.stop(), true);
  assert.equal(scheduler.getStatus().active, false);
});

test('verifyCronSecret enforces constant-time matching and rejects blank or mismatched tokens', () => {
  assert.equal(verifyCronSecret('super-secret-cron-token-123', 'super-secret-cron-token-123'), true);
  assert.equal(verifyCronSecret('wrong-secret', 'super-secret-cron-token-123'), false);
  assert.equal(verifyCronSecret('super-secret-cron-token-124', 'super-secret-cron-token-123'), false);
  assert.equal(verifyCronSecret('', ''), false);
  assert.equal(verifyCronSecret(undefined, 'secret'), false);
});

test('extractCronTokenFromHeaders parses Bearer and X-Cron-Secret headers accurately', () => {
  assert.equal(
    extractCronTokenFromHeaders({ authorization: 'Bearer meu-segredo-cron' }),
    'meu-segredo-cron',
  );
  assert.equal(
    extractCronTokenFromHeaders({ 'x-cron-secret': 'segredo-alternativo' }),
    'segredo-alternativo',
  );
  assert.equal(extractCronTokenFromHeaders({}), '');
});

test('authorizeCronTriggerRequest enforces INTELLIGENCE_CRON_SECRET and loopback-only internal fallback', () => {
  const configured = 'prod-cron-secret-999';
  const internal = 'ephemeral-runtime-secret-aaa';

  // When INTELLIGENCE_CRON_SECRET is configured: only matching secret succeeds
  assert.deepEqual(
    authorizeCronTriggerRequest({
      providedToken: configured,
      configuredSecret: configured,
      internalRuntimeSecret: internal,
      remoteAddress: '34.95.120.10',
    }),
    { authorized: true, statusCode: 200, source: 'configured_secret' },
  );
  assert.equal(
    authorizeCronTriggerRequest({
      providedToken: 'wrong',
      configuredSecret: configured,
      internalRuntimeSecret: internal,
      remoteAddress: '127.0.0.1',
    }).statusCode,
    401,
  );
  assert.equal(
    authorizeCronTriggerRequest({
      providedToken: internal,
      configuredSecret: configured,
      internalRuntimeSecret: internal,
      remoteAddress: '127.0.0.1',
    }).statusCode,
    401,
  );

  // When INTELLIGENCE_CRON_SECRET is unset: external callers fail closed; only raw loopback + internal token succeeds
  assert.equal(
    authorizeCronTriggerRequest({
      providedToken: '',
      configuredSecret: '',
      internalRuntimeSecret: internal,
      remoteAddress: '203.0.113.5',
    }).statusCode,
    503,
  );
  assert.equal(
    authorizeCronTriggerRequest({
      providedToken: internal,
      configuredSecret: '',
      internalRuntimeSecret: internal,
      remoteAddress: '203.0.113.5',
    }).statusCode,
    401,
  );
  assert.deepEqual(
    authorizeCronTriggerRequest({
      providedToken: internal,
      configuredSecret: '',
      internalRuntimeSecret: internal,
      remoteAddress: '::ffff:127.0.0.1',
    }),
    { authorized: true, statusCode: 200, source: 'internal_loopback' },
  );
});

test('IntelligenceCronScheduler.dispatchTriggerHttp invokes /api/intelligence/cron/trigger with Authorization Bearer header', async () => {
  const calls: Array<{ url: string; method?: string; auth?: string; trigger?: string }> = [];
  const fakeFetch = (async (input: string | URL | Request, init?: RequestInit) => {
    const headers = (init?.headers || {}) as Record<string, string>;
    calls.push({
      url: String(input),
      method: init?.method,
      auth: headers.Authorization,
      trigger: headers['X-Cron-Trigger'],
    });
    return new Response(JSON.stringify({ ok: true }), { status: 200 });
  }) as typeof fetch;

  const scheduler = new IntelligenceCronScheduler(async () => {
    throw new Error('direct runner should not bypass HTTP dispatch when port is set');
  }, fakeFetch);

  scheduler.start({ port: 3000, runStartupHydration: false });
  const dispatch = await scheduler.dispatchTriggerHttp('cron');
  scheduler.stop();

  assert.equal(dispatch.ok, true);
  assert.equal(dispatch.status, 200);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].url, `http://127.0.0.1:3000${INTELLIGENCE_CRON_ENDPOINT_PATH}`);
  assert.equal(calls[0].method, 'POST');
  assert.equal(calls[0].trigger, 'cron');
  assert.ok(calls[0].auth?.startsWith('Bearer '));
  assert.equal(scheduler.getStatus().lastDispatchStatus, 200);
});
