import { OfxBankTransaction } from '../types/apex';
import { roundCurrency } from './finance';
import { todayIso } from './format';

export interface ParsedOfxResult {
  bankId?: string;
  accountId?: string;
  currency?: string;
  ledgerBalance?: number;
  transactions: OfxBankTransaction[];
}

const normalizeOfxDate = (raw: string): string => {
  const digits = (raw || '').replace(/\D/g, '');
  if (digits.length >= 8) {
    return `${digits.slice(0, 4)}-${digits.slice(4, 6)}-${digits.slice(6, 8)}`;
  }
  return todayIso();
};

const extractTagValue = (block: string, tagName: string): string => {
  const xmlRegex = new RegExp(`<${tagName}>([\\s\\S]*?)</${tagName}>`, 'i');
  const xmlMatch = block.match(xmlRegex);
  if (xmlMatch) return xmlMatch[1].trim();

  const sgmlRegex = new RegExp(`<${tagName}>([^\\r\\n<]+)`, 'i');
  const sgmlMatch = block.match(sgmlRegex);
  return sgmlMatch ? sgmlMatch[1].trim() : '';
};

export const parseOfxContent = (rawText: string): ParsedOfxResult => {
  const text = String(rawText || '').replace(/\r\n/g, '\n');
  const bankId = extractTagValue(text, 'BANKID') || undefined;
  const accountId = extractTagValue(text, 'ACCTID') || undefined;
  const currency = extractTagValue(text, 'CURDEF') || 'BRL';

  const balRaw = extractTagValue(text, 'BALAMT');
  const ledgerBalance = balRaw
    ? roundCurrency(Number(balRaw.replace(',', '.')))
    : undefined;

  const blocks: string[] = [];
  const trnRegex = /<STMTTRN>([\s\S]*?)(?:<\/STMTTRN>|(?=<STMTTRN>)|(?=<\/BANKTRANLIST>))/gi;
  let match: RegExpExecArray | null;
  while ((match = trnRegex.exec(text)) !== null) {
    if (match[1]?.trim()) {
      blocks.push(match[1]);
    }
  }

  const transactions: OfxBankTransaction[] = blocks
    .map((block, index) => {
      const trnType = extractTagValue(block, 'TRNTYPE') || 'OTHER';
      const dtPosted = normalizeOfxDate(extractTagValue(block, 'DTPOSTED'));
      const amountRaw = extractTagValue(block, 'TRNAMT').replace(',', '.');
      const valor = roundCurrency(Number(amountRaw) || 0);
      const fitid =
        extractTagValue(block, 'FITID') ||
        `ofx-${dtPosted}-${index}-${Math.round(valor * 100)}`;
      const nome = extractTagValue(block, 'NAME') || '';
      const memo = extractTagValue(block, 'MEMO') || '';
      const checknum = extractTagValue(block, 'CHECKNUM') || undefined;

      return {
        fitid,
        type: trnType,
        data: dtPosted,
        valor,
        nome: nome || memo || 'Lançamento bancário',
        memo,
        checknum,
      };
    })
    .filter((tx) => tx.valor !== 0);

  return {
    bankId,
    accountId,
    currency,
    ledgerBalance: Number.isFinite(ledgerBalance) ? ledgerBalance : undefined,
    transactions,
  };
};

export const buildSampleOfxContent = (refDate = todayIso()): string => {
  const yyyymm = refDate.slice(0, 7).replace('-', '');
  return `OFXHEADER:100
DATA:OFXSGML
VERSION:102
ENCODING:UTF-8
<OFX>
<BANKMSGSRSV1>
<STMTTRNRS>
<STMTRS>
<CURDEF>BRL
<BANKACCTFROM>
<BANKID>0341
<ACCTID>12345-6
<ACCTTYPE>CHECKING
</BANKACCTFROM>
<BANKTRANLIST>
<STMTTRN>
<TRNTYPE>CREDIT
<DTPOSTED>${yyyymm}06120000
<TRNAMT>9200.00
<FITID>${yyyymm}06001
<NAME>PIX RECEBIDO CLIENTE ALFA
<MEMO>Recebimento honorarios / servicos NFSe 1045
</STMTTRN>
<STMTTRN>
<TRNTYPE>DEBIT
<DTPOSTED>${yyyymm}08120000
<TRNAMT>-49.90
<FITID>${yyyymm}08002
<NAME>TARIFA MANUTENCAO CONTA
<MEMO>Cesta servicos bancarios
</STMTTRN>
<STMTTRN>
<TRNTYPE>DEBIT
<DTPOSTED>${yyyymm}14120000
<TRNAMT>-1250.00
<FITID>${yyyymm}14003
<NAME>PAGTO FORNECEDOR TECH LTDA
<MEMO>Licenca software ERP e nuvem
</STMTTRN>
</BANKTRANLIST>
<LEDGERBAL>
<BALAMT>42190.10
<DTASOF>${yyyymm}15120000
</LEDGERBAL>
</STMTRS>
</STMTTRNRS>
</BANKMSGSRSV1>
</OFX>`;
};
