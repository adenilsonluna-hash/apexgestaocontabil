import test from 'node:test';
import assert from 'node:assert/strict';
import {
  extractInfosimplesCertidaoMetadata,
  getCertidoesApiStatus,
  isAllowedOfficialReceiptUrl,
  isPdfBuffer,
  normalizeBrazilianOrIsoDate,
  resolveInfosimplesEndpoint,
} from './certidoesApiProviders.ts';

test('getCertidoesApiStatus reports configured providers without exposing secret values', () => {
  const none = getCertidoesApiStatus({});
  assert.equal(none.serproCndConfigured, false);
  assert.equal(none.infosimplesConfigured, false);
  assert.equal(none.anyApiConfigured, false);
  assert.deepEqual(none.activeProviders, []);
  assert.deepEqual(none.supportedCertidaoIds, []);

  const serproOnly = getCertidoesApiStatus({
    SERPRO_CONSUMER_KEY: 'key-secret-value',
    SERPRO_CONSUMER_SECRET: 'secret-secret-value',
  });
  assert.equal(serproOnly.serproCndConfigured, true);
  assert.equal(serproOnly.infosimplesConfigured, false);
  assert.deepEqual(serproOnly.activeProviders, ['serpro']);
  assert.deepEqual(serproOnly.supportedCertidaoIds, ['cnd_federal']);
  assert.equal(JSON.stringify(serproOnly).includes('key-secret-value'), false);
  assert.equal(JSON.stringify(serproOnly).includes('secret-secret-value'), false);

  const both = getCertidoesApiStatus({
    SERPRO_CONSUMER_KEY: 'k',
    SERPRO_CONSUMER_SECRET: 's',
    INFOSIMPLES_API_TOKEN: 'tok-123',
  });
  assert.equal(both.serproCndConfigured, true);
  assert.equal(both.infosimplesConfigured, true);
  assert.equal(both.anyApiConfigured, true);
  assert.ok(both.supportedCertidaoIds.includes('crf_fgts'));
  assert.ok(both.supportedCertidaoIds.includes('cndt_trabalhista'));
  assert.ok(both.supportedCertidaoIds.includes('cnd_estadual'));
  assert.equal(JSON.stringify(both).includes('tok-123'), false);
});

test('resolveInfosimplesEndpoint maps Brazilian official certificate types accurately', () => {
  const cndFed = resolveInfosimplesEndpoint({
    certidaoId: 'cnd_federal',
    searchKind: 'cnpj',
    cleanDigits: '00000000000191',
  });
  assert.equal(cndFed?.endpointPath, 'receita-federal/pgfn/nova');
  assert.equal(cndFed?.bodyParams.cnpj, '00000000000191');

  const fgts = resolveInfosimplesEndpoint({
    certidaoId: 'crf_fgts',
    searchKind: 'cnpj',
    cleanDigits: '00000000000191',
  });
  assert.equal(fgts?.endpointPath, 'caixa/regularidade');
  assert.equal(fgts?.bodyParams.cnpj, '00000000000191');

  const cndt = resolveInfosimplesEndpoint({
    certidaoId: 'cndt_trabalhista',
    searchKind: 'cpf',
    cleanDigits: '12345678909',
  });
  assert.equal(cndt?.endpointPath, 'tribunal/tst-cndt');
  assert.equal(cndt?.bodyParams.cpf, '12345678909');

  const sefazSp = resolveInfosimplesEndpoint({
    certidaoId: 'cnd_estadual',
    searchKind: 'ie',
    cleanDigits: '110042490114',
    uf: 'sp',
  });
  assert.equal(sefazSp?.endpointPath, 'sefaz/sp/certidao-debitos');
  assert.equal(sefazSp?.bodyParams.ie, '110042490114');

  const sefazMissingUf = resolveInfosimplesEndpoint({
    certidaoId: 'cnd_estadual',
    searchKind: 'cnpj',
    cleanDigits: '00000000000191',
  });
  assert.equal(sefazMissingUf, null);

  const sintegra = resolveInfosimplesEndpoint({
    certidaoId: 'sintegra_ccc',
    searchKind: 'cnpj',
    cleanDigits: '00000000000191',
    uf: 'MG',
  });
  assert.equal(sintegra?.endpointPath, 'sintegra-unificada');
  assert.equal(sintegra?.bodyParams.uf, 'MG');

  const municipalSp = resolveInfosimplesEndpoint({
    certidaoId: 'cnd_municipal',
    searchKind: 'cnpj',
    cleanDigits: '00000000000191',
    uf: 'SP',
    municipio: 'São Paulo',
  });
  assert.equal(municipalSp?.endpointPath, 'prefeitura/sp/sao-paulo/cnd');
});

test('isAllowedOfficialReceiptUrl enforces strict HTTPS allowlist and blocks SSRF targets', () => {
  assert.equal(
    isAllowedOfficialReceiptUrl(
      'https://infosimples-api-storage.s3.amazonaws.com/receipts/cnd-123.pdf',
    ),
    true,
  );
  assert.equal(
    isAllowedOfficialReceiptUrl('https://api.infosimples.com/receipts/abc.pdf'),
    true,
  );
  assert.equal(
    isAllowedOfficialReceiptUrl('https://solucoes.receita.fazenda.gov.br/cnd.pdf'),
    true,
  );

  // Blocked targets
  assert.equal(isAllowedOfficialReceiptUrl('http://api.infosimples.com/file.pdf'), false);
  assert.equal(isAllowedOfficialReceiptUrl('https://127.0.0.1/secret'), false);
  assert.equal(isAllowedOfficialReceiptUrl('https://169.254.169.254/latest/meta-data'), false);
  assert.equal(isAllowedOfficialReceiptUrl('https://localhost:3000/api/health'), false);
  assert.equal(isAllowedOfficialReceiptUrl('https://evil.example.com/fake.pdf'), false);
  assert.equal(
    isAllowedOfficialReceiptUrl('https://user:pass@api.infosimples.com/file.pdf'),
    false,
  );
});

test('normalizeBrazilianOrIsoDate and extractInfosimplesCertidaoMetadata parse real payloads', () => {
  assert.equal(normalizeBrazilianOrIsoDate('24/11/2026'), '2026-11-24');
  assert.equal(normalizeBrazilianOrIsoDate('2026-11-24T12:00:00Z'), '2026-11-24');
  assert.equal(normalizeBrazilianOrIsoDate('invalid-date'), undefined);

  const meta = extractInfosimplesCertidaoMetadata({
    code: 200,
    data: [
      {
        certidao_codigo: 'ABCD.1234.EF56.7890',
        emissao_data: '24/11/2026',
        validade_data: '23/05/2027',
        situacao: 'Certidão Negativa de Débitos',
      },
    ],
    site_receipts: [
      'https://infosimples-api-storage.s3.amazonaws.com/cnd/receipt.html',
      'https://infosimples-api-storage.s3.amazonaws.com/cnd/certidao-oficial.pdf',
    ],
  });

  assert.equal(meta.codigoControle, 'ABCD.1234.EF56.7890');
  assert.equal(meta.emitidaEmIso, '2026-11-24');
  assert.equal(meta.validaAteIso, '2027-05-23');
  assert.equal(meta.situacaoOficial, 'Certidão Negativa de Débitos');
  assert.equal(
    meta.pdfReceiptUrl,
    'https://infosimples-api-storage.s3.amazonaws.com/cnd/certidao-oficial.pdf',
  );
  assert.equal(
    meta.htmlReceiptUrl,
    'https://infosimples-api-storage.s3.amazonaws.com/cnd/receipt.html',
  );
});

test('isPdfBuffer verifies authentic PDF magic signature', () => {
  assert.equal(isPdfBuffer(Buffer.from('%PDF-1.7\n1 0 obj\n<<>>\nendobj\n')), true);
  assert.equal(isPdfBuffer(Buffer.from('<html><body>Not a PDF</body></html>')), false);
});
