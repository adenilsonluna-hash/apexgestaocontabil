import test from 'node:test';
import assert from 'node:assert/strict';
import { buildSampleOfxContent, parseOfxContent } from './ofxParser';

test('parseOfxContent parses SGML OFX statements accurately including dates, signs, and FITIDs', () => {
  const sample = buildSampleOfxContent('2026-11-19');
  const parsed = parseOfxContent(sample);

  assert.equal(parsed.bankId, '0341');
  assert.equal(parsed.accountId, '12345-6');
  assert.equal(parsed.currency, 'BRL');
  assert.equal(parsed.ledgerBalance, 42190.1);
  assert.equal(parsed.transactions.length, 3);
  assert.equal(parsed.transactions[0].data, '2026-11-06');
  assert.equal(parsed.transactions[0].valor, 9200);
  assert.equal(parsed.transactions[1].valor, -49.9);
  assert.equal(parsed.transactions[2].fitid, '20261114003');
});

test('parseOfxContent handles XML-style closing tags and comma decimals', () => {
  const xmlOfx = `<OFX><BANKTRANLIST>
    <STMTTRN><TRNTYPE>DEBIT</TRNTYPE><DTPOSTED>20261118</DTPOSTED><TRNAMT>-320,50</TRNAMT><FITID>TX-99</FITID><NAME>ENERGIA ELETRICA</NAME></STMTTRN>
  </BANKTRANLIST></OFX>`;
  const parsed = parseOfxContent(xmlOfx);
  assert.equal(parsed.transactions.length, 1);
  assert.equal(parsed.transactions[0].valor, -320.5);
  assert.equal(parsed.transactions[0].data, '2026-11-18');
  assert.equal(parsed.transactions[0].fitid, 'TX-99');
});
