import test from 'node:test';
import assert from 'node:assert/strict';
import {
  ACCOUNTANT_PORTALS_CATALOG,
  buildDeclarationText,
  buildMonthlyTaxAgenda,
  calculateLateTaxGuide,
  calculateProLabore,
  calculateSimplesNacional,
  filterAccountantPortals,
  isValidCustomPortalUrl,
} from './solutionsHub';

test('ACCOUNTANT_PORTALS_CATALOG contains verified HTTPS portals across all accounting areas', () => {
  assert.ok(ACCOUNTANT_PORTALS_CATALOG.length >= 25);
  for (const portal of ACCOUNTANT_PORTALS_CATALOG) {
    assert.ok(portal.url.startsWith('https://'), `Expected HTTPS for ${portal.id}`);
    assert.ok(portal.nome.trim().length > 3);
    assert.ok(portal.sigla.trim().length > 1);
  }
  assert.ok(ACCOUNTANT_PORTALS_CATALOG.some((p) => p.id === 'rfb_ecac'));
  assert.ok(ACCOUNTANT_PORTALS_CATALOG.some((p) => p.id === 'dp_fgts_digital'));
  assert.ok(ACCOUNTANT_PORTALS_CATALOG.some((p) => p.id === 'fiscal_sped'));
  assert.ok(ACCOUNTANT_PORTALS_CATALOG.some((p) => p.id === 'soc_redesim'));
  assert.ok(ACCOUNTANT_PORTALS_CATALOG.some((p) => p.id === 'norm_cfc'));
});

test('isValidCustomPortalUrl accepts valid HTTPS URLs and blocks insecure or invalid ones', () => {
  const okWithScheme = isValidCustomPortalUrl('https://www.fazenda.sp.gov.br/cnd');
  assert.equal(okWithScheme.ok, true);
  assert.equal(okWithScheme.normalizedUrl, 'https://www.fazenda.sp.gov.br/cnd');

  const okAutoHttps = isValidCustomPortalUrl('nfse.prefeitura.sp.gov.br');
  assert.equal(okAutoHttps.ok, true);
  assert.ok(okAutoHttps.normalizedUrl.startsWith('https://'));

  assert.equal(isValidCustomPortalUrl('http://inseguro.gov.br').ok, false);
  assert.equal(isValidCustomPortalUrl('https://localhost:3000').ok, false);
  assert.equal(isValidCustomPortalUrl('').ok, false);
});

test('filterAccountantPortals sorts pinned favorites first and filters by search/category', () => {
  const filtered = filterAccountantPortals({
    allPortals: ACCOUNTANT_PORTALS_CATALOG,
    favoriteIds: ['dp_fgts_digital'],
    category: 'todos',
    search: '',
  });
  assert.equal(filtered[0].id, 'dp_fgts_digital');

  const favOnly = filterAccountantPortals({
    allPortals: ACCOUNTANT_PORTALS_CATALOG,
    favoriteIds: ['dp_fgts_digital'],
    category: 'favoritos',
    search: '',
  });
  assert.equal(favOnly.length, 1);
  assert.equal(favOnly[0].id, 'dp_fgts_digital');

  const ecacSearch = filterAccountantPortals({
    allPortals: ACCOUNTANT_PORTALS_CATALOG,
    favoriteIds: [],
    category: 'todos',
    search: 'e-CAC',
  });
  assert.ok(ecacSearch.some((p) => p.id === 'rfb_ecac'));
});

test('calculateSimplesNacional computes progressive effective rate and applies Fator R >= 28%', () => {
  // Anexo III, Faixa 2 (RBT12 = 360.000): ((360000 * 0.112) - 9360) / 360000 = 8.6%
  const res = calculateSimplesNacional({
    rbt12: 360000,
    faturamentoMes: 30000,
    anexo: 'III',
  });
  assert.equal(res.faixa, 2);
  assert.equal(res.aliquotaNominal, 11.2);
  assert.equal(res.aliquotaEfetiva, 8.6);
  assert.equal(res.dasEstimado, 2580);

  // Anexo V with Folha 12m >= 28% switches to Anexo III automatically
  const fatorR = calculateSimplesNacional({
    rbt12: 300000,
    faturamentoMes: 25000,
    anexo: 'V',
    folha12Meses: 90000, // 30%
  });
  assert.equal(fatorR.enquadradoFatorR, true);
  assert.equal(fatorR.fatorRPercent, 30);
  assert.equal(fatorR.anexoAplicado, 'III');
});

test('calculateLateTaxGuide applies 0.33%/day capped at 20% plus SELIC for subsequent months', () => {
  const onTime = calculateLateTaxGuide({
    valorPrincipal: 1000,
    dataVencimentoIso: '2026-11-20',
    dataPagamentoIso: '2026-11-20',
  });
  assert.equal(onTime.diasAtraso, 0);
  assert.equal(onTime.totalAtualizado, 1000);

  const late10DaysSameMonth = calculateLateTaxGuide({
    valorPrincipal: 1000,
    dataVencimentoIso: '2026-11-10',
    dataPagamentoIso: '2026-11-20',
  });
  assert.equal(late10DaysSameMonth.diasAtraso, 10);
  assert.equal(late10DaysSameMonth.multaPercent, 3.3);
  assert.equal(late10DaysSameMonth.jurosPercent, 0);
  assert.equal(late10DaysSameMonth.totalAtualizado, 1033);

  const late90DaysCapped = calculateLateTaxGuide({
    valorPrincipal: 1000,
    dataVencimentoIso: '2026-08-20',
    dataPagamentoIso: '2026-11-20',
    selicAcumuladaPercent: 2.5,
  });
  assert.equal(late90DaysCapped.multaPercent, 20);
  assert.equal(late90DaysCapped.jurosPercent, 3.5); // 2.5% + 1% payment month
  assert.equal(late90DaysCapped.totalAtualizado, 1235);
});

test('calculateProLabore enforces INSS ceiling and calculates IRRF and optional 20% CPP', () => {
  const high = calculateProLabore({
    valorBruto: 10000,
    dependentes: 0,
    incideCppPatronal20: true,
  });
  assert.equal(high.inssRetido, 897.32); // 11% of 8157.41 ceiling
  assert.equal(high.cppPatronal, 2000);
  assert.equal(high.custoTotalEmpresa, 12000);
  assert.ok(high.irrfRetido > 0);
  assert.equal(high.liquidoSocio, Number((10000 - high.inssRetido - high.irrfRetido).toFixed(2)));
});

test('buildDeclarationText populates company and accountant metadata cleanly', () => {
  const doc = buildDeclarationText({
    templateId: 'faturamento_12m',
    officeName: 'APEX Contabilidade',
    accountantName: 'Adenilson Luna',
    accountantCrc: 'CRC/SP 123456/O-0',
    companyName: 'Alfa Comércio Ltda',
    companyDoc: '12.345.678/0001-95',
    totalRevenue12m: 1200000,
    issueDateBr: '24/11/2026',
  });
  assert.equal(doc.title, 'DECLARAÇÃO DE FATURAMENTO');
  assert.ok(doc.body.includes('Alfa Comércio Ltda'));
  assert.ok(doc.body.includes('12.345.678/0001-95'));
  assert.ok(doc.body.includes('Adenilson Luna'));
  assert.ok(doc.body.includes('1.200.000,00'));
});

test('buildMonthlyTaxAgenda filters by regime/area and computes due statuses accurately', () => {
  const simples = buildMonthlyTaxAgenda({
    yearMonth: '2026-11',
    todayIso: '2026-11-20',
    regimeFilter: 'Simples Nacional',
  });
  assert.ok(simples.some((i) => i.id === 'das_simples' && i.status === 'hoje'));
  assert.equal(simples.some((i) => i.id === 'das_mei'), false);
  assert.ok(simples.some((i) => i.id === 'esocial_fechamento' && i.status === 'vencida'));
});
