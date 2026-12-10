import test from 'node:test';
import assert from 'node:assert/strict';
import {
  calculateMonthlyTaxApuracao,
  createSampleFiscalXmlFiles,
  parseFiscalXmlContent,
} from './fiscalXml';

test('parseFiscalXmlContent parses both NF-e and NFS-e XMLs and detects entrada vs saida by CNPJ', () => {
  const clientCnpj = '12.345.678/0001-90';
  const samples = createSampleFiscalXmlFiles('Empresa Modelo Ltda', clientCnpj, '2026-11-15');

  const nfse = parseFiscalXmlContent(samples[0].content, {
    clientId: 'c1',
    clientDoc: clientCnpj,
    filename: samples[0].filename,
  });
  assert.ok(nfse);
  assert.equal(nfse.modeloXml, 'NFSe');
  assert.equal(nfse.direcao, 'saida');
  assert.equal(nfse.numero, '1045');
  assert.equal(nfse.valorTotal, 9200);
  assert.equal(nfse.vISS, 276);
  assert.equal(nfse.competencia, '2026-11');

  const nfe = parseFiscalXmlContent(samples[1].content, {
    clientId: 'c1',
    clientDoc: clientCnpj,
    filename: samples[1].filename,
  });
  assert.ok(nfe);
  assert.equal(nfe.modeloXml, 'NFe');
  assert.equal(nfe.direcao, 'entrada');
  assert.equal(nfe.numero, '4120');
  assert.equal(nfe.valorProdutos, 3400);
  assert.equal(nfe.vICMS, 612);
});

test('calculateMonthlyTaxApuracao computes Simples Nacional and Lucro Presumido taxes correctly', () => {
  const samples = createSampleFiscalXmlFiles('Empresa Modelo Ltda', '12.345.678/0001-90', '2026-11-15');
  const invoices = samples
    .map((s) =>
      parseFiscalXmlContent(s.content, {
        clientId: 'c1',
        clientDoc: '12.345.678/0001-90',
        filename: s.filename,
      }),
    )
    .filter((x): x is NonNullable<typeof x> => Boolean(x));

  const sn = calculateMonthlyTaxApuracao(invoices, 'c1', 'simples_nacional', '2026-11');
  assert.equal(sn.totalFaturamentoSaida, 9200);
  assert.equal(sn.totalComprasEntrada, 3400);
  assert.equal(sn.totalTributosEstimados, 552); // 6% of 9200

  const lp = calculateMonthlyTaxApuracao(invoices, 'c1', 'lucro_presumido', '2026-11');
  assert.ok(lp.lines.some((l) => l.tributo.includes('PIS')));
  assert.ok(lp.lines.some((l) => l.tributo.includes('COFINS')));
  assert.ok(lp.totalTributosEstimados > 552);
});
