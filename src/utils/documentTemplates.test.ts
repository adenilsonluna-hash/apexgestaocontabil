import assert from 'node:assert/strict';
import test from 'node:test';
import { Client } from '../types/apex';
import {
  DEFAULT_CONFIGURABLE_PAYMENT_METHODS,
  DEFAULT_RADAR_CURATION_CATALOG,
  detectCompanyNiche,
  filterRadarItemsByNiche,
  formatPixKeyInputValue,
  generateRandomPixKeyUuid,
  getEffectiveRadarItemNiches,
  getQuoteDescriptionTemplates,
  getReceiptDescriptionTemplates,
  isClientRadarEnabled,
  listConfiguredPixKeys,
  mergeRadarFeedItems,
  resolveClientTargetNiches,
  resolveClientVisibleRadarItems,
  resolveConfiguredPaymentMethods,
  resolveDefaultOfficePixSelection,
  resolvePixKeyForType,
  toggleClientRadarNewsSelection,
  toggleRadarItemNicheTag,
} from './documentTemplates';

test('detectCompanyNiche detects business activity from CNAE, name, and selfOffice flag', () => {
  assert.equal(
    detectCompanyNiche({ nome: 'Escritório Modelo', isSelfOffice: true }),
    'contabilidade',
  );
  assert.equal(
    detectCompanyNiche({ nome: 'Clínica Vida Odontologia Ltda', cnae: '8630-5/04' }),
    'saude',
  );
  assert.equal(
    detectCompanyNiche({ nome: 'Supermercado Estrela', cnae: '4711-3/02' }),
    'comercio',
  );
  assert.equal(
    detectCompanyNiche({ nome: 'NovaSoft Sistemas e Tecnologia' }),
    'tecnologia',
  );
  assert.equal(
    detectCompanyNiche({ nome: 'Construtora Horizonte Engenharia' }),
    'construcao',
  );
  assert.equal(
    detectCompanyNiche({ nome: 'Empresa Genérica XYZ' }, 'servicos_gerais'),
    'servicos_gerais',
  );
});

test('getReceiptDescriptionTemplates and getQuoteDescriptionTemplates return tailored templates per niche', () => {
  const healthRecs = getReceiptDescriptionTemplates('saude', {
    companyName: 'Clínica Vida',
    competencia: '2026-04',
  });
  assert.ok(healthRecs.length >= 3);
  assert.ok(healthRecs[0].text.includes('04/2026'));

  const techQuotes = getQuoteDescriptionTemplates('tecnologia', 'NovaSoft');
  assert.ok(techQuotes.length >= 2);
  assert.ok(techQuotes[0].titulo.includes('NovaSoft'));
  assert.ok(techQuotes[0].itens.length >= 1);
  assert.ok(techQuotes[0].itens[0].valorUnitario > 0);
});

test('resolvePixKeyForType resolves registered keys by type and returns editable fallback when missing', () => {
  const source = {
    pixTipo: 'CNPJ',
    pixChave: '12.345.678/0001-90',
    pixChaves: {
      celular: '(68) 99988-7766',
    },
    doc: '12.345.678/0001-90',
    email: 'financeiro@empresa.com.br',
  };

  assert.deepEqual(resolvePixKeyForType('celular', source), {
    value: '(68) 99988-7766',
    foundInRegistration: true,
  });
  assert.deepEqual(resolvePixKeyForType('cnpj', source), {
    value: '12.345.678/0001-90',
    foundInRegistration: true,
  });
  assert.deepEqual(resolvePixKeyForType('email', source), {
    value: 'financeiro@empresa.com.br',
    foundInRegistration: true,
  });
  assert.deepEqual(resolvePixKeyForType('cpf', source), {
    value: '',
    foundInRegistration: false,
  });
  assert.deepEqual(resolvePixKeyForType('aleatoria', source), {
    value: '',
    foundInRegistration: false,
  });
});

test('Office PIX defaults resolve preferred nature, fallback to populated keys, and format inputs', () => {
  const office = {
    pixTipo: 'celular',
    pixChaves: {
      cnpj: '12.345.678/0001-90',
      cpf: '123.456.789-01',
      celular: '(11) 98765-4321',
      aleatoria: '550e8400-e29b-41d4-a716-446655440000',
    },
  };

  assert.deepEqual(resolveDefaultOfficePixSelection(office), {
    type: 'celular',
    value: '(11) 98765-4321',
    foundInRegistration: true,
  });

  // Fallback to first configured key when preferred nature has no key
  assert.deepEqual(
    resolveDefaultOfficePixSelection({
      pixTipo: 'email',
      pixChaves: { aleatoria: '550e8400-e29b-41d4-a716-446655440000' },
    }),
    {
      type: 'aleatoria',
      value: '550e8400-e29b-41d4-a716-446655440000',
      foundInRegistration: true,
    },
  );

  const listed = listConfiguredPixKeys(office);
  assert.equal(listed.length, 4);
  assert.equal(listed.find((k) => k.isDefault)?.type, 'celular');

  assert.equal(formatPixKeyInputValue('12345678000190', 'cnpj'), '12.345.678/0001-90');
  assert.equal(formatPixKeyInputValue('12345678901', 'cpf'), '123.456.789-01');
  assert.equal(formatPixKeyInputValue('11987654321', 'celular'), '(11) 98765-4321');
  assert.match(
    generateRandomPixKeyUuid(),
    /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i,
  );
});

test('resolveConfiguredPaymentMethods uses custom configured methods and preserves current value', () => {
  assert.deepEqual(
    resolveConfiguredPaymentMethods(null, null),
    DEFAULT_CONFIGURABLE_PAYMENT_METHODS,
  );
  assert.deepEqual(
    resolveConfiguredPaymentMethods({ meiosPagamento: ['Pix', 'Boleto'] }, null, 'Permuta'),
    ['Pix', 'Boleto', 'Permuta'],
  );
});

test('Client RADAR permission and per-client manual news curation isolate selected items accurately', () => {
  const client: Client = {
    id: 'cli-1',
    nome: 'Cliente Teste',
  };

  // Disabled by default
  assert.equal(isClientRadarEnabled(client), false);
  assert.deepEqual(
    resolveClientVisibleRadarItems(client, DEFAULT_RADAR_CURATION_CATALOG),
    [],
  );

  // Toggle selection on item 0 and enable permission
  const firstItem = DEFAULT_RADAR_CURATION_CATALOG[0];
  const secondItem = DEFAULT_RADAR_CURATION_CATALOG[1];
  const cfg1 = toggleClientRadarNewsSelection(
    { enabled: true, selectedUrls: [] },
    firstItem,
    'Contador',
  );
  const cfg2 = toggleClientRadarNewsSelection(cfg1, secondItem, 'Contador');

  const enabledClient: Client = { ...client, radarConfig: cfg2 };
  assert.equal(isClientRadarEnabled(enabledClient), true);

  const visible = resolveClientVisibleRadarItems(enabledClient, mergeRadarFeedItems([]));
  assert.equal(visible.length, 2);
  assert.equal(visible[0].url, secondItem.url);
  assert.equal(visible[1].url, firstItem.url);

  // Toggling again removes item
  const cfg3 = toggleClientRadarNewsSelection(cfg2, firstItem, 'Contador');
  assert.deepEqual(cfg3.selectedUrls, [secondItem.url]);

  // Disabling hides all items in client portal even if selections remain stored
  const disabledClient: Client = {
    ...enabledClient,
    radarConfig: { ...cfg3, enabled: false },
  };
  assert.equal(isClientRadarEnabled(disabledClient), false);
  assert.deepEqual(
    resolveClientVisibleRadarItems(disabledClient, DEFAULT_RADAR_CURATION_CATALOG),
    [],
  );
});

test('RADAR niche tagging filters news by sector and isolates client portal content by niche', () => {
  const healthClient: Client = {
    id: 'cli-saude',
    nome: 'Clínica Odonto Sorriso',
    cnae: '8630-5/04',
    radarConfig: {
      enabled: true,
      curationMode: 'nicho',
      selectedUrls: [],
    },
  };

  assert.deepEqual(resolveClientTargetNiches(healthClient), ['saude']);

  // Initially only 'saude' tagged items from catalog appear for health client
  const initialVisible = resolveClientVisibleRadarItems(
    healthClient,
    DEFAULT_RADAR_CURATION_CATALOG,
  );
  assert.ok(initialVisible.length >= 1);
  assert.ok(
    initialVisible.every((item) => getEffectiveRadarItemNiches(item).includes('saude')),
  );

  // Classify a non-health news item (transport item) as 'saude' in RADAR
  const transportItem = DEFAULT_RADAR_CURATION_CATALOG.find((i) =>
    i.niches?.includes('transporte'),
  )!;
  assert.ok(transportItem);
  assert.equal(
    initialVisible.some((i) => i.url === transportItem.url),
    false,
  );

  const updatedNicheMap = toggleRadarItemNicheTag({}, transportItem, 'saude');
  assert.ok(
    getEffectiveRadarItemNiches(transportItem, updatedNicheMap).includes('saude'),
  );

  // Filtering RADAR by 'saude' now includes the reclassified item
  const filteredSaude = filterRadarItemsByNiche(
    DEFAULT_RADAR_CURATION_CATALOG,
    'saude',
    updatedNicheMap,
  );
  assert.ok(filteredSaude.some((i) => i.url === transportItem.url));

  // Client portal automatically exhibits the newly classified item for 'saude' client
  const afterTagVisible = resolveClientVisibleRadarItems(
    healthClient,
    DEFAULT_RADAR_CURATION_CATALOG,
    updatedNicheMap,
  );
  assert.ok(afterTagVisible.some((i) => i.url === transportItem.url));

  // Removing 'saude' tag removes it again from health client portal
  const removedNicheMap = toggleRadarItemNicheTag(updatedNicheMap, transportItem, 'saude');
  const afterRemoveVisible = resolveClientVisibleRadarItems(
    healthClient,
    DEFAULT_RADAR_CURATION_CATALOG,
    removedNicheMap,
  );
  assert.equal(
    afterRemoveVisible.some((i) => i.url === transportItem.url),
    false,
  );
});
