import test from 'node:test';
import assert from 'node:assert/strict';
import type { Client } from '../types/apex';
import {
  DEFAULT_RADAR_NICHES,
  addRadarNiche,
  buildRadarConsumptionReport,
  parseRadarKeywordsInput,
  pruneRemovedRadarNicheFromClients,
  pruneRemovedRadarNicheFromTags,
  recordRadarConsumptionEvent,
  removeRadarNiche,
  renameRadarNiche,
  resolveRadarNiches,
  slugifyRadarNicheId,
} from './radarNiches';
import {
  DEFAULT_RADAR_CURATION_CATALOG,
  getEffectiveRadarItemNiches,
  getRadarNicheShortLabel,
  resolveClientVisibleRadarItems,
} from './documentTemplates';

const makeClient = (overrides: Partial<Client> = {}): Client => ({
  id: 'cli-1',
  nome: 'Clínica Vida Ltda',
  doc: '12.345.678/0001-90',
  regime: 'simples_nacional',
  cnae: '8630-5/03',
  st: 'ativo',
  pt: {
    on: true,
    token: 'tok-1',
    p: { parc: true, rec: true, doc: true, gui: true, up: true, rh: false, radar: true },
  },
  ...overrides,
});

test('addRadarNiche creates a unique custom niche and prevents case/accent duplicates', () => {
  const base = resolveRadarNiches();
  const added = addRadarNiche(base, {
    label: 'Energia Solar',
    keywords: parseRadarKeywordsInput('solar, fotovoltaica, GD'),
  });
  assert.equal(added.ok, true);
  if (!added.ok) return;
  assert.equal(added.created.id, 'energia_solar');
  assert.equal(added.created.label, 'Energia Solar');
  assert.deepEqual(added.created.keywords, ['solar', 'fotovoltaica', 'GD']);
  assert.equal(added.nextNiches.length, base.length + 1);

  const duplicate = addRadarNiche(added.nextNiches, { label: '  energia solar  ' });
  assert.equal(duplicate.ok, false);
});

test('renameRadarNiche updates label and keywords while keeping ID and preventing collisions', () => {
  const base = resolveRadarNiches();
  const renamed = renameRadarNiche(base, 'saude', 'Saúde & Medicina', ['clinica', 'hospital', 'odonto']);
  assert.equal(renamed.ok, true);
  if (!renamed.ok) return;
  assert.equal(getRadarNicheShortLabel('saude', renamed.nextNiches), 'Saúde & Medicina');
  assert.deepEqual(renamed.updated.keywords, ['clinica', 'hospital', 'odonto']);

  const collision = renameRadarNiche(renamed.nextNiches, 'tecnologia', 'saúde & medicina');
  assert.equal(collision.ok, false);
});

test('removeRadarNiche enforces at least one remaining niche and prunes client/tag references', () => {
  const base = resolveRadarNiches();
  const removed = removeRadarNiche(base, 'educacao');
  assert.equal(removed.ok, true);
  if (!removed.ok) return;
  assert.equal(removed.nextNiches.some((n) => n.id === 'educacao'), false);

  const prunedTags = pruneRemovedRadarNicheFromTags(
    { 'https://a.test': ['educacao', 'contabilidade'] },
    'educacao',
  );
  assert.deepEqual(prunedTags['https://a.test'], ['contabilidade']);

  const clients = [
    makeClient({
      id: 'c-edu',
      radarConfig: {
        enabled: true,
        curationMode: 'nicho',
        preferredNiches: ['educacao'],
        selectedUrls: [],
      },
    }),
  ];
  const prunedClients = pruneRemovedRadarNicheFromClients(clients, 'educacao', 'contabilidade');
  assert.deepEqual(prunedClients[0].radarConfig?.preferredNiches, ['contabilidade']);

  const singleOnly = removeRadarNiche([DEFAULT_RADAR_NICHES[0]], DEFAULT_RADAR_NICHES[0].id);
  assert.equal(singleOnly.ok, false);
});

test('custom added niche automatically classifies matching news and filters Client Portal content', () => {
  const added = addRadarNiche(resolveRadarNiches(), {
    label: 'Energia Solar',
    keywords: ['fotovoltaica', 'energia solar'],
  });
  assert.equal(added.ok, true);
  if (!added.ok) return;

  const customArticle = {
    url: 'https://news.test/solar-2026',
    title: 'Incentivos fiscais para energia solar fotovoltaica em empresas',
    summary: 'Novas regras de crédito tributário para geração distribuída.',
    sourceName: 'Portal Energia',
    primaryCategory: 'Negócios',
    mediaType: 'artigo' as const,
    publishedAtIso: '2026-12-01T12:00:00.000Z',
  };

  const inferred = getEffectiveRadarItemNiches(customArticle, undefined, added.nextNiches);
  assert.equal(inferred.includes('energia_solar'), true);

  const solarClient = makeClient({
    id: 'c-solar',
    nome: 'SolTech Ltda',
    radarConfig: {
      enabled: true,
      curationMode: 'nicho',
      preferredNiches: ['energia_solar'],
      selectedUrls: [],
    },
  });

  const visible = resolveClientVisibleRadarItems(
    solarClient,
    [customArticle, ...DEFAULT_RADAR_CURATION_CATALOG],
    undefined,
    added.nextNiches,
  );
  assert.equal(visible.length, 1);
  assert.equal(visible[0].url, customArticle.url);
});

test('recordRadarConsumptionEvent and buildRadarConsumptionReport rank top niches and reflect renames', () => {
  const renamedRes = renameRadarNiche(resolveRadarNiches(), 'saude', 'Saúde & Medicina');
  assert.equal(renamedRes.ok, true);
  if (!renamedRes.ok) return;
  const niches = renamedRes.nextNiches;

  const clients = [
    makeClient({
      id: 'c1',
      nome: 'Clínica A',
      radarConfig: { enabled: true, curationMode: 'nicho', preferredNiches: ['saude'], selectedUrls: [] },
    }),
    makeClient({
      id: 'c2',
      nome: 'Loja B',
      radarConfig: { enabled: true, curationMode: 'nicho', preferredNiches: ['comercio'], selectedUrls: [] },
    }),
  ];

  let logs = recordRadarConsumptionEvent([], {
    clientId: 'c1',
    clientName: 'Clínica A',
    url: 'https://n.test/1',
    title: 'Notícia Saúde 1',
    niches: ['saude'],
    mediaType: 'artigo',
    consumedAtIso: '2026-12-01T10:00:00.000Z',
  });
  logs = recordRadarConsumptionEvent(logs, {
    clientId: 'c1',
    clientName: 'Clínica A',
    url: 'https://n.test/2',
    title: 'Notícia Saúde 2',
    niches: ['saude', 'contabilidade'],
    mediaType: 'artigo',
    consumedAtIso: '2026-12-02T10:00:00.000Z',
  });
  logs = recordRadarConsumptionEvent(logs, {
    clientId: 'c2',
    clientName: 'Loja B',
    url: 'https://n.test/3',
    title: 'Notícia Varejo 1',
    niches: ['comercio'],
    mediaType: 'video',
    consumedAtIso: '2026-12-02T11:00:00.000Z',
  });
  // Old event outside 30-day window
  logs = recordRadarConsumptionEvent(logs, {
    clientId: 'c2',
    clientName: 'Loja B',
    url: 'https://n.test/old',
    title: 'Notícia Antiga',
    niches: ['comercio'],
    mediaType: 'artigo',
    consumedAtIso: '2026-08-01T11:00:00.000Z',
  });

  const report30d = buildRadarConsumptionReport({
    logs,
    clients,
    niches,
    periodDays: 30,
    todayIsoStr: '2026-12-02',
  });

  assert.equal(report30d.totalReads, 3);
  assert.equal(report30d.uniqueReadersCount, 2);
  assert.equal(report30d.topNiche?.id, 'saude');
  assert.equal(report30d.topNiche?.label, 'Saúde & Medicina');
  assert.equal(report30d.topNiche?.reads, 2);

  const reportAll = buildRadarConsumptionReport({
    logs,
    clients,
    niches,
    periodDays: 'all',
    todayIsoStr: '2026-12-02',
  });
  assert.equal(reportAll.totalReads, 4);

  assert.equal(slugifyRadarNicheId('Saúde & Clínicas', ['saude_clinicas']), 'saude_clinicas_2');
});
