import test from 'node:test';
import assert from 'node:assert/strict';
import { createSeededState } from './finance';
import { isolatePortalAppState, scopeAppStateToClient } from './companyScope';
import {
  formatEmissionDateTimeBr,
  generateReportValidationCode,
  resolveEmissionContext,
  resolveReportIdentity,
} from './reportIdentity';
import {
  buildReportEmissionHistoryRecord,
  buildUnifiedReportSpec,
  UNIFIED_REPORT_CATALOG,
} from './unifiedReportCatalog';
import {
  buildUnifiedReportCsvBlob,
  buildUnifiedReportExcelBlob,
  generateUnifiedReportPdf,
} from './unifiedReportEngine';
import { SELF_OFFICE_CLIENT_ID } from './selfOfficeClient';

test('resolveReportIdentity respects all 4 emission contexts and never substitutes APEX logo for client logo', () => {
  const state = createSeededState();
  const externalClient = state.c.find((c) => !c.isSelfOffice)!;
  const selfOfficeClient = state.c.find((c) => c.id === SELF_OFFICE_CLIENT_ID || c.isSelfOffice)!;
  assert.ok(externalClient, 'Seeded state must include an external client');
  assert.ok(selfOfficeClient, 'Seeded state must include APEX self-office client');

  // 1. area_cliente: strictly client company identity, NO APEX attribution, NO APEX logo fallback
  const clientWithoutCustomLogo = {
    ...externalClient,
    brand: {
      ...externalClient.brand,
      logoUrl: '',
    },
  };
  const portalIdentity = resolveReportIdentity({
    context: 'area_cliente',
    provider: state.config.prest,
    client: clientWithoutCustomLogo,
    state,
  });
  assert.equal(portalIdentity.isExternalClient, true);
  assert.equal(portalIdentity.razaoSocial, externalClient.nome);
  assert.equal(portalIdentity.cnpj, externalClient.doc);
  assert.equal(portalIdentity.logoUrl, '');
  assert.equal(portalIdentity.logoFallbackUrl, '');
  assert.equal(portalIdentity.officeAttribution, undefined);

  // 2. escritorio_em_nome_cliente: client company titular + APEX accounting attribution
  const officeForClient = resolveReportIdentity({
    context: 'escritorio_em_nome_cliente',
    provider: state.config.prest,
    client: externalClient,
    state,
  });
  assert.equal(officeForClient.razaoSocial, externalClient.nome);
  assert.ok(officeForClient.officeAttribution, 'Must include APEX office attribution');
  assert.match(officeForClient.officeAttribution.summaryLine, /APEX/i);

  // 3. escritorio_interno: APEX corporate identity
  const officeInternal = resolveReportIdentity({
    context: 'escritorio_interno',
    provider: state.config.prest,
    client: null,
    state,
  });
  assert.equal(officeInternal.isExternalClient, false);
  assert.equal(officeInternal.razaoSocial, state.config.prest.nome);
  assert.ok(officeInternal.logoFallbackUrl.length > 0);

  // 4. apex_proprio: APEX own company identity
  const apexOwn = resolveReportIdentity({
    context: 'apex_proprio',
    provider: state.config.prest,
    client: selfOfficeClient,
    state,
  });
  assert.match(apexOwn.razaoSocial, /APEX/i);
  assert.equal(apexOwn.isExternalClient, false);
  assert.ok(apexOwn.logoFallbackUrl.length > 0);
});

test('resolveEmissionContext maps area/office/self-office combinations accurately', () => {
  const state = createSeededState();
  const externalClient = state.c.find((c) => !c.isSelfOffice)!;
  const selfOfficeClient = state.c.find((c) => c.id === SELF_OFFICE_CLIENT_ID || c.isSelfOffice)!;

  assert.equal(
    resolveEmissionContext({ sourceArea: 'portal', client: externalClient }),
    'area_cliente',
  );
  assert.equal(
    resolveEmissionContext({ sourceArea: 'portal', client: selfOfficeClient }),
    'apex_proprio',
  );
  assert.equal(
    resolveEmissionContext({ sourceArea: 'office', client: externalClient }),
    'escritorio_em_nome_cliente',
  );
  assert.equal(
    resolveEmissionContext({ sourceArea: 'office', client: null }),
    'escritorio_interno',
  );
});

test('reportEmissionHistory is strictly isolated per company in scopeAppStateToClient and isolatePortalAppState', () => {
  const state = createSeededState();
  const clientA = state.c.find((c) => !c.isSelfOffice)!;
  const clientB = {
    ...clientA,
    id: 'cli_second_test',
    nome: 'Segunda Empresa Teste Ltda',
    doc: '99.888.777/0001-66',
  };
  state.c.push(clientB);

  const builtA = buildUnifiedReportSpec({
    state,
    reportKey: 'fin_fluxo_caixa',
    context: 'area_cliente',
    targetClientId: clientA.id,
  });
  const builtB = buildUnifiedReportSpec({
    state,
    reportKey: 'fin_fluxo_caixa',
    context: 'area_cliente',
    targetClientId: clientB.id,
  });
  const builtOffice = buildUnifiedReportSpec({
    state,
    reportKey: 'ger_caderno_executivo',
    context: 'escritorio_interno',
  });

  const baseState = {
    ...state,
    reportEmissionHistory: [
      buildReportEmissionHistoryRecord({
        spec: builtA.spec,
        identity: builtA.identity,
        actorName: 'Gestor A',
        format: 'pdf',
        detailLevel: 'completo',
        orientation: 'portrait',
        showLogo: true,
        validationCode: 'APEX-AAAA-1111',
        filename: 'fluxo-a.pdf',
        emittedAt: '2026-01-15T10:00:00.000Z',
      }),
      buildReportEmissionHistoryRecord({
        spec: builtB.spec,
        identity: builtB.identity,
        actorName: 'Gestor B',
        format: 'pdf',
        detailLevel: 'completo',
        orientation: 'portrait',
        showLogo: true,
        validationCode: 'APEX-BBBB-2222',
        filename: 'fluxo-b.pdf',
        emittedAt: '2026-01-15T11:00:00.000Z',
      }),
      buildReportEmissionHistoryRecord({
        spec: builtOffice.spec,
        identity: builtOffice.identity,
        actorName: 'Admin APEX',
        format: 'pdf',
        detailLevel: 'completo',
        orientation: 'portrait',
        showLogo: true,
        consolidated: true,
        validationCode: 'APEX-CCCC-3333',
        filename: 'interno.pdf',
        emittedAt: '2026-01-15T12:00:00.000Z',
      }),
    ],
  };

  const scopedA = scopeAppStateToClient(baseState, clientA.id);
  assert.equal(scopedA.reportEmissionHistory?.length, 1);
  assert.equal(scopedA.reportEmissionHistory?.[0].validationCode, 'APEX-AAAA-1111');

  const portalA = isolatePortalAppState(baseState, clientA.id);
  assert.equal(portalA.reportEmissionHistory?.length, 1);
  assert.equal(portalA.reportEmissionHistory?.[0].companyId, clientA.id);
  assert.equal(
    portalA.reportEmissionHistory?.some((r) => r.context === 'escritorio_interno'),
    false,
  );
});

test('buildUnifiedReportSpec builds valid non-mutating specs for all catalog reports', () => {
  const state = createSeededState();
  const snapshotBefore = JSON.stringify(state);
  const externalClient = state.c.find((c) => !c.isSelfOffice)!;

  for (const item of UNIFIED_REPORT_CATALOG) {
    const context = item.officeAvailable
      ? item.supportsConsolidated
        ? 'escritorio_interno'
        : 'escritorio_em_nome_cliente'
      : 'area_cliente';
    const targetClientId =
      context === 'escritorio_interno' ? undefined : externalClient.id;

    const { spec, identity } = buildUnifiedReportSpec({
      state,
      reportKey: item.key,
      context,
      targetClientId,
      consolidated: context === 'escritorio_interno',
    });

    assert.equal(spec.reportKey, item.key);
    assert.ok(spec.title.length > 0, `Title missing for ${item.key}`);
    assert.ok(spec.sections.length > 0, `Sections missing for ${item.key}`);
    assert.ok(identity.razaoSocial.length > 0, `Identity missing for ${item.key}`);
  }

  // Strictly read-only: state must not be mutated
  assert.equal(JSON.stringify(state), snapshotBefore);
});

test('generateUnifiedReportPdf renders valid PDF bytes in portrait, landscape, resumo, and multi-page modes', async () => {
  const state = createSeededState();
  const externalClient = state.c.find((c) => !c.isSelfOffice)!;

  // 1. Portrait Completo (Office)
  const { spec, identity } = buildUnifiedReportSpec({
    state,
    reportKey: 'fin_contas_receber',
    context: 'escritorio_interno',
    consolidated: true,
  });
  const resPortrait = await generateUnifiedReportPdf(spec, {
    identity,
    orientation: 'portrait',
    detailLevel: 'completo',
    showLogo: false,
    actorName: 'Auditor Teste',
    emittedAtIso: '2026-04-10T14:30:00.000Z',
  });
  assert.ok(resPortrait.blob.size > 1000);
  const portraitHeader = new TextDecoder().decode(
    new Uint8Array(await resPortrait.blob.slice(0, 8).arrayBuffer()),
  );
  assert.ok(portraitHeader.startsWith('%PDF-'), 'Must start with %PDF- signature');
  assert.match(resPortrait.validationCode, /^APEX-[A-Z0-9]{4}-[A-Z0-9]{4}$/);
  assert.ok(resPortrait.pageCount >= 1);

  // 2. Landscape Resumido (Client Area)
  const clientBuild = buildUnifiedReportSpec({
    state,
    reportKey: 'fin_fluxo_caixa',
    context: 'area_cliente',
    targetClientId: externalClient.id,
  });
  const resLandscape = await generateUnifiedReportPdf(clientBuild.spec, {
    identity: clientBuild.identity,
    orientation: 'landscape',
    detailLevel: 'resumido',
    showLogo: false,
    actorName: externalClient.nome,
  });
  assert.ok(resLandscape.blob.size > 800);
  assert.equal(clientBuild.identity.razaoSocial, externalClient.nome);

  // 3. Multi-page automatic pagination check (120 synthetic rows in a spec)
  const manyRowsSpec = {
    ...spec,
    sections: [
      {
        id: 'multi_page_test',
        title: 'Listagem Extensa para Teste de Paginação',
        columns: [
          { key: 'idx', header: '#', weight: 1, align: 'center' as const },
          { key: 'desc', header: 'Descrição', weight: 4 },
          { key: 'data', header: 'Data', weight: 1.5, align: 'center' as const },
          { key: 'valor', header: 'Valor', weight: 1.5, align: 'right' as const },
        ],
        rows: Array.from({ length: 120 }, (_, i) => ({
          idx: String(i + 1),
          desc: `Lançamento de conferência número ${i + 1} para validação de quebra automática`,
          data: '15/04/2026',
          valor: 'R$ 1.250,00',
        })),
        totalsRow: {
          idx: '',
          desc: 'Total Consolidado (120 itens)',
          data: '',
          valor: 'R$ 150.000,00',
        },
      },
    ],
  };
  const multiPage = await generateUnifiedReportPdf(manyRowsSpec, {
    identity,
    orientation: 'portrait',
    detailLevel: 'completo',
    showLogo: false,
    actorName: 'Auditor Teste',
  });
  assert.ok(multiPage.pageCount >= 3, `Expected >= 3 pages, got ${multiPage.pageCount}`);
});

test('buildUnifiedReportExcelBlob and buildUnifiedReportCsvBlob generate non-empty valid files', async () => {
  const state = createSeededState();
  const { spec, identity } = buildUnifiedReportSpec({
    state,
    reportKey: 'cad_carteira_clientes',
    context: 'escritorio_interno',
    consolidated: true,
  });

  const xlsxRes = buildUnifiedReportExcelBlob(spec, {
    identity,
    actorName: 'Gestor APEX',
    orientation: 'landscape',
    detailLevel: 'completo',
  });
  assert.ok(xlsxRes.blob.size > 500);
  assert.ok(xlsxRes.filename.endsWith('.xlsx'));
  // ZIP signature PK\x03\x04 for .xlsx
  const zipSig = new Uint8Array(await xlsxRes.blob.slice(0, 2).arrayBuffer());
  assert.equal(zipSig[0], 0x50);
  assert.equal(zipSig[1], 0x4b);

  const csvRes = buildUnifiedReportCsvBlob(spec, {
    identity,
    actorName: 'Gestor APEX',
    detailLevel: 'completo',
  });
  assert.ok(csvRes.blob.size > 100);
  assert.ok(csvRes.filename.endsWith('.csv'));
  const csvText = await csvRes.blob.text();
  assert.ok(csvText.includes(identity.razaoSocial));
});

test('formatEmissionDateTimeBr and generateReportValidationCode produce deterministic Brazilian formats', () => {
  const dt = formatEmissionDateTimeBr('2026-06-15T14:05:00.000Z');
  assert.match(dt, /^\d{2}\/\d{2}\/\d{4} \d{2}:\d{2}$/);

  const code1 = generateReportValidationCode(['fin_dre', 'cli_1', '2026-06']);
  const code2 = generateReportValidationCode(['fin_dre', 'cli_1', '2026-06']);
  assert.equal(code1, code2);
  assert.match(code1, /^APEX-[A-Z0-9]{4}-[A-Z0-9]{4}$/);
});
