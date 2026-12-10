import test from 'node:test';
import assert from 'node:assert/strict';
import {
  addDaysToIsoDate,
  BRAZIL_STATE_PORTALS,
  BRAZIL_UF_OPTIONS,
  buildCertidaoProtocol,
  buildCertidaoVerificationCode,
  buildRequiredCertidoesCatalog,
  computeCertidaoExpirationStatus,
  detectCertidaoSearchKind,
  parseOfficialCertidaoText,
  validateCertidaoQuery,
} from './certidoes.ts';

test('BRAZIL_STATE_PORTALS covers all 27 Brazilian UFs with HTTPS SEFAZ, SINTEGRA, Junta & TJ URLs', () => {
  assert.equal(BRAZIL_UF_OPTIONS.length, 27);
  for (const { uf } of BRAZIL_UF_OPTIONS) {
    const portal = BRAZIL_STATE_PORTALS[uf];
    assert.ok(portal, `Missing portal for ${uf}`);
    assert.ok(portal.cndUrl.startsWith('https://'), `CND URL must be HTTPS for ${uf}`);
    assert.ok(portal.sintegraUrl.startsWith('https://'), `SINTEGRA URL must be HTTPS for ${uf}`);
    assert.ok(portal.juntaUrl.startsWith('https://'), `Junta URL must be HTTPS for ${uf}`);
    assert.ok(portal.tjUrl.startsWith('https://') && portal.tjUrl.includes('.jus.br'), `TJ URL must be HTTPS .jus.br for ${uf}`);
    assert.ok(portal.ieMinDigits >= 8 && portal.ieMaxDigits <= 14);
  }
});

test('detectCertidaoSearchKind detects CNPJ (14 digits), CPF (11 digits), and preserves IE mode', () => {
  assert.equal(detectCertidaoSearchKind('00.000.000/0001-91'), 'cnpj');
  assert.equal(detectCertidaoSearchKind('529.982.247-25'), 'cpf');
  assert.equal(detectCertidaoSearchKind('110042490114', 'ie'), 'ie');
});

test('validateCertidaoQuery enforces valid CNPJ/CPF check digits and mandatory UF for Inscrição Estadual', () => {
  const validCnpj = validateCertidaoQuery({
    searchKind: 'cnpj',
    documentValue: '00000000000191',
    uf: 'DF',
  });
  assert.equal(validCnpj.ok, true);
  assert.equal(validCnpj.formattedDoc, '00.000.000/0001-91');
  assert.equal(validCnpj.uf, 'DF');

  const badCnpj = validateCertidaoQuery({
    searchKind: 'cnpj',
    documentValue: '11.111.111/1111-11',
  });
  assert.equal(badCnpj.ok, false);
  assert.match(badCnpj.error || '', /CNPJ inválido/i);

  const validCpf = validateCertidaoQuery({
    searchKind: 'cpf',
    documentValue: '52998224725',
    uf: 'RJ',
  });
  assert.equal(validCpf.ok, true);
  assert.equal(validCpf.formattedDoc, '529.982.247-25');

  const ieWithoutUf = validateCertidaoQuery({
    searchKind: 'ie',
    documentValue: '110042490114',
    uf: '',
  });
  assert.equal(ieWithoutUf.ok, false);
  assert.match(ieWithoutUf.error || '', /Estado \(UF\)/i);

  const ieWithUf = validateCertidaoQuery({
    searchKind: 'ie',
    documentValue: '110.042.490.114',
    uf: 'SP',
  });
  assert.equal(ieWithUf.ok, true);
  assert.equal(ieWithUf.uf, 'SP');
  assert.equal(ieWithUf.cleanDigits, '110042490114');
});

test('buildRequiredCertidoesCatalog returns direct official government URLs with prefilled CNPJ on RFB Cartão CNPJ', () => {
  const cnpjList = buildRequiredCertidoesCatalog({
    searchKind: 'cnpj',
    uf: 'SP',
    municipio: 'São Paulo',
    documentDigits: '00000000000191',
  });
  assert.equal(cnpjList.length, 10);
  const cndSp = cnpjList.find((c) => c.id === 'cnd_estadual');
  assert.ok(cndSp);
  assert.match(cndSp.orgao, /SEFAZ-SP/);
  assert.equal(cndSp.portalUrl, BRAZIL_STATE_PORTALS.SP.cndUrl);

  const cartao = cnpjList.find((c) => c.id === 'cartao_cnpj');
  assert.ok(cartao);
  assert.equal(
    cartao.portalUrl,
    'https://solucoes.receita.fazenda.gov.br/Servicos/cnpjreva/Cnpjreva_Solicitacao.asp?cnpj=00000000000191',
  );

  const judicial = cnpjList.find((c) => c.id === 'falencia_judicial');
  assert.ok(judicial);
  assert.equal(judicial.portalUrl, BRAZIL_STATE_PORTALS.SP.tjUrl);

  const municipal = cnpjList.find((c) => c.id === 'cnd_municipal');
  assert.ok(municipal);
  assert.ok(municipal.portalUrl.includes('prefeitura.sp.gov.br'));

  const cpfList = buildRequiredCertidoesCatalog({
    searchKind: 'cpf',
    uf: 'MG',
    municipio: 'Belo Horizonte',
  });
  assert.equal(cpfList.length, 5);
  assert.ok(cpfList.some((c) => c.id === 'cnd_federal'));
  assert.ok(cpfList.some((c) => c.id === 'cndt_trabalhista'));
  assert.ok(!cpfList.some((c) => c.id === 'crf_fgts'));

  const ieList = buildRequiredCertidoesCatalog({
    searchKind: 'ie',
    uf: 'MG',
  });
  assert.equal(ieList.length, 2);
  assert.ok(ieList.some((c) => c.id === 'cnd_estadual' && c.orgao.includes('SEF-MG')));
  assert.ok(ieList.some((c) => c.id === 'sintegra_ccc'));
});

test('parseOfficialCertidaoText extracts authentic RFB/PGFN control code, dates, and status from official PDF text', () => {
  const rfbSample = `
    MINISTÉRIO DA FAZENDA
    Secretaria Especial da Receita Federal do Brasil
    Procuradoria-Geral da Fazenda Nacional
    CERTIDÃO NEGATIVA DE DÉBITOS RELATIVOS AOS TRIBUTOS FEDERAIS E À DÍVIDA ATIVA DA UNIÃO
    Emitida às 14:32:10 do dia 24/11/2026 <hora e data de Brasília>.
    Válida até 23/05/2027.
    Código de controle da certidão: 9A2F.4B1C.8D3E.7F01
  `;
  const parsed = parseOfficialCertidaoText(rfbSample);
  assert.equal(parsed.codigoControle, '9A2F.4B1C.8D3E.7F01');
  assert.equal(parsed.emitidaEmIso, '2026-11-24');
  assert.equal(parsed.validaAteIso, '2027-05-23');
  assert.equal(parsed.situacaoOficial, 'Certidão Negativa (Oficial)');
  assert.equal(parsed.orgaoDetectado, 'Receita Federal do Brasil / PGFN');

  const fgtsSample = `
    CAIXA ECONÔMICA FEDERAL
    Certificado de Regularidade do FGTS - CRF
    Certidão nº: 2026112400123456789012
    Validade: 24/11/2026 a 23/12/2026
    Situação regular perante o FGTS.
  `;
  const parsedFgts = parseOfficialCertidaoText(fgtsSample);
  assert.equal(parsedFgts.codigoControle, '2026112400123456789012');
  assert.equal(parsedFgts.validaAteIso, '2026-12-23');
  assert.equal(parsedFgts.orgaoDetectado, 'Caixa Econômica Federal (FGTS)');
});

test('computeCertidaoExpirationStatus, addDaysToIsoDate, and protocol/verification helpers are deterministic', () => {
  assert.equal(addDaysToIsoDate('2026-11-24', 30), '2026-12-24');

  const expired = computeCertidaoExpirationStatus('2026-11-20', '2026-11-24');
  assert.equal(expired.status, 'vencida');
  assert.equal(expired.daysRemaining, -4);

  const soon = computeCertidaoExpirationStatus('2026-12-01', '2026-11-24');
  assert.equal(soon.status, 'vencendo');
  assert.equal(soon.daysRemaining, 7);

  const valid = computeCertidaoExpirationStatus('2027-03-01', '2026-11-24');
  assert.equal(valid.status, 'vigente');
  assert.ok(valid.daysRemaining > 15);

  const proto = buildCertidaoProtocol('CND SP', '2026-11-24', '4321');
  assert.equal(proto, 'CERT-CNDSP-20261124-4321');
  const code1 = buildCertidaoVerificationCode('00000000000191', 'cnd_federal', proto);
  const code2 = buildCertidaoVerificationCode('00000000000191', 'cnd_federal', proto);
  assert.equal(code1, code2);
  assert.match(code1, /^[0-9A-F]{4}\.[0-9A-F]{4}\.[0-9A-F]{4}\.[0-9A-F]{4}$/);
});

