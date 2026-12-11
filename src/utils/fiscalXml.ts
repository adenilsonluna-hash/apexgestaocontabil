import {
  FiscalInvoice,
  FiscalInvoiceDirection,
  TaxRegime,
} from '../types/apex.js';
import { brl, todayIso, uid } from './format.js';

const roundCurrency = (v: number): number =>
  Math.round((Number(v) || 0) * 100) / 100;

const getFirstTagBlock = (xml: string, tag: string): string => {
  const re = new RegExp(`<(?:[\\w-]+:)?${tag}\\b[^>]*>([\\s\\S]*?)</(?:[\\w-]+:)?${tag}>`, 'i');
  const m = xml.match(re);
  return m ? m[1] : '';
};

const getTagText = (xml: string, tag: string): string => {
  const raw = getFirstTagBlock(xml, tag);
  return raw.replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1').replace(/<[^>]+>/g, '').trim();
};

const getTagNumber = (xml: string, tag: string): number => {
  const txt = getTagText(xml, tag).replace(',', '.');
  const n = Number(txt);
  return Number.isFinite(n) ? roundCurrency(n) : 0;
};

const normalizeDateIso = (raw: string, fallback = todayIso()): string => {
  const clean = (raw || '').trim();
  const isoMatch = clean.match(/(\d{4}-\d{2}-\d{2})/);
  if (isoMatch) return isoMatch[1];
  const digits = clean.replace(/\D/g, '');
  if (digits.length >= 8) {
    return `${digits.slice(0, 4)}-${digits.slice(4, 6)}-${digits.slice(6, 8)}`;
  }
  return fallback;
};

const onlyDigits = (v: string): string => (v || '').replace(/\D/g, '');

export const parseFiscalXmlContent = (
  xmlText: string,
  options: {
    clientId: string;
    clientDoc?: string;
    filename?: string;
    today?: string;
  },
): FiscalInvoice | null => {
  const xml = String(xmlText || '').trim();
  if (!xml || !xml.includes('<')) return null;

  const refToday = options.today || todayIso();
  const cleanClientDoc = onlyDigits(options.clientDoc || '');

  // Detect NF-e (modelo 55)
  const infNFeBlock = getFirstTagBlock(xml, 'infNFe');
  if (infNFeBlock || /<(?:[\w-]+:)?NFe\b/i.test(xml)) {
    const ide = getFirstTagBlock(xml, 'ide');
    const emit = getFirstTagBlock(xml, 'emit');
    const dest = getFirstTagBlock(xml, 'dest');
    const icmsTot = getFirstTagBlock(xml, 'ICMSTot');
    const issqnTot = getFirstTagBlock(xml, 'ISSQNtot');

    const idAttrMatch = xml.match(/<infNFe[^>]*Id=["'](?:NFe)?(\d{44})["']/i);
    const chaveAcesso = getTagText(xml, 'chNFe') || idAttrMatch?.[1] || undefined;

    const numero = getTagText(ide, 'nNF') || getTagText(xml, 'nNF') || 'S/N';
    const serie = getTagText(ide, 'serie') || undefined;
    const dataEmissao = normalizeDateIso(
      getTagText(ide, 'dhEmi') || getTagText(ide, 'dEmi'),
      refToday,
    );
    const tpNF = getTagText(ide, 'tpNF');

    const emitenteNome = getTagText(emit, 'xNome') || 'Emitente não identificado';
    const emitenteDoc = getTagText(emit, 'CNPJ') || getTagText(emit, 'CPF') || '';
    const destinatarioNome = getTagText(dest, 'xNome') || 'Destinatário não identificado';
    const destinatarioDoc = getTagText(dest, 'CNPJ') || getTagText(dest, 'CPF') || '';

    let direcao: FiscalInvoiceDirection = tpNF === '0' ? 'entrada' : 'saida';
    if (cleanClientDoc) {
      if (onlyDigits(destinatarioDoc) === cleanClientDoc && onlyDigits(emitenteDoc) !== cleanClientDoc) {
        direcao = 'entrada';
      } else if (onlyDigits(emitenteDoc) === cleanClientDoc) {
        direcao = 'saida';
      }
    }

    const cfop = getTagText(xml, 'CFOP') || undefined;
    const valorProdutos = getTagNumber(icmsTot, 'vProd');
    const valorServicos = getTagNumber(issqnTot, 'vServ');
    const valorTotal = getTagNumber(icmsTot, 'vNF') || roundCurrency(valorProdutos + valorServicos);

    return {
      id: uid(),
      cli: options.clientId,
      modeloXml: 'NFe',
      direcao,
      numero,
      serie,
      chaveAcesso,
      dataEmissao,
      competencia: dataEmissao.slice(0, 7),
      emitenteNome,
      emitenteDoc,
      destinatarioNome,
      destinatarioDoc,
      naturezaOperacao: getTagText(ide, 'natOp') || undefined,
      cfop,
      valorProdutos,
      valorServicos,
      valorTotal,
      vICMS: getTagNumber(icmsTot, 'vICMS'),
      vIPI: getTagNumber(icmsTot, 'vIPI'),
      vPIS: getTagNumber(icmsTot, 'vPIS'),
      vCOFINS: getTagNumber(icmsTot, 'vCOFINS'),
      vISS: getTagNumber(issqnTot, 'vISS'),
      vIR: 0,
      vCSLL: 0,
      vINSS: 0,
      arquivoNome: options.filename,
      criadoEm: refToday,
    };
  }

  // Detect NFS-e (ABRASF / Padrão Nacional)
  if (/<(?:[\w-]+:)?(?:CompNfse|Nfse|InfNfse|NFSe|infNFSe)\b/i.test(xml)) {
    const prestador =
      getFirstTagBlock(xml, 'PrestadorServico') ||
      getFirstTagBlock(xml, 'Prestador') ||
      getFirstTagBlock(xml, 'emit');
    const tomador =
      getFirstTagBlock(xml, 'TomadorServico') ||
      getFirstTagBlock(xml, 'Tomador') ||
      getFirstTagBlock(xml, 'toma');
    const valores = getFirstTagBlock(xml, 'Valores') || getFirstTagBlock(xml, 'valores') || xml;

    const numero =
      getTagText(xml, 'Numero') || getTagText(xml, 'nNFSe') || getTagText(xml, 'nDFSe') || 'S/N';
    const dataEmissao = normalizeDateIso(
      getTagText(xml, 'DataEmissao') || getTagText(xml, 'dhEmi') || getTagText(xml, 'dCompet'),
      refToday,
    );

    const emitenteNome =
      getTagText(prestador, 'RazaoSocial') ||
      getTagText(prestador, 'xNome') ||
      'Prestador de Serviço';
    const emitenteDoc =
      getTagText(prestador, 'Cnpj') ||
      getTagText(prestador, 'CNPJ') ||
      getTagText(prestador, 'Cpf') ||
      '';
    const destinatarioNome =
      getTagText(tomador, 'RazaoSocial') ||
      getTagText(tomador, 'xNome') ||
      'Tomador do Serviço';
    const destinatarioDoc =
      getTagText(tomador, 'Cnpj') ||
      getTagText(tomador, 'CNPJ') ||
      getTagText(tomador, 'Cpf') ||
      getTagText(tomador, 'CPF') ||
      '';

    let direcao: FiscalInvoiceDirection = 'saida';
    if (cleanClientDoc && onlyDigits(destinatarioDoc) === cleanClientDoc && onlyDigits(emitenteDoc) !== cleanClientDoc) {
      direcao = 'entrada';
    }

    const valorServicos =
      getTagNumber(valores, 'ValorServicos') || getTagNumber(valores, 'vServ');
    const valorTotal =
      getTagNumber(valores, 'ValorLiquidoNfse') || valorServicos;

    return {
      id: uid(),
      cli: options.clientId,
      modeloXml: 'NFSe',
      direcao,
      numero,
      chaveAcesso: getTagText(xml, 'CodigoVerificacao') || undefined,
      dataEmissao,
      competencia: dataEmissao.slice(0, 7),
      emitenteNome,
      emitenteDoc,
      destinatarioNome,
      destinatarioDoc,
      naturezaOperacao:
        getTagText(xml, 'Discriminacao') || getTagText(xml, 'xDescServ') || 'Prestação de Serviços',
      valorProdutos: 0,
      valorServicos: valorServicos || valorTotal,
      valorTotal: valorServicos || valorTotal,
      vICMS: 0,
      vIPI: 0,
      vPIS: getTagNumber(valores, 'ValorPis') || getTagNumber(valores, 'vPIS'),
      vCOFINS: getTagNumber(valores, 'ValorCofins') || getTagNumber(valores, 'vCOFINS'),
      vISS: getTagNumber(valores, 'ValorIss') || getTagNumber(valores, 'vISS'),
      vIR: getTagNumber(valores, 'ValorIr') || getTagNumber(valores, 'vRetIRRF'),
      vCSLL: getTagNumber(valores, 'ValorCsll') || getTagNumber(valores, 'vRetCSLL'),
      vINSS: getTagNumber(valores, 'ValorInss'),
      arquivoNome: options.filename,
      criadoEm: refToday,
    };
  }

  return null;
};

export interface MonthlyTaxApuracaoLine {
  tributo: string;
  baseCalculo: number;
  aliquotaLabel: string;
  valorDebito: number;
  valorCredito: number;
  valorAPagar: number;
  observacao: string;
}

export interface MonthlyTaxApuracaoSummary {
  competencia: string;
  regime: TaxRegime;
  totalFaturamentoSaida: number;
  totalComprasEntrada: number;
  notasSaidaCount: number;
  notasEntradaCount: number;
  totalTributosEstimados: number;
  lines: MonthlyTaxApuracaoLine[];
}

export const calculateMonthlyTaxApuracao = (
  invoices: FiscalInvoice[],
  clientId: string,
  regime: TaxRegime = 'simples_nacional',
  competencia: string,
): MonthlyTaxApuracaoSummary => {
  const scoped = (invoices || []).filter(
    (inv) => inv.cli === clientId && inv.competencia === competencia,
  );
  const saidas = scoped.filter((i) => i.direcao === 'saida');
  const entradas = scoped.filter((i) => i.direcao === 'entrada');

  const faturamentoServicos = roundCurrency(
    saidas.reduce((acc, i) => acc + (i.modeloXml === 'NFSe' ? i.valorTotal : i.valorServicos), 0),
  );
  const faturamentoMercadorias = roundCurrency(
    saidas.reduce((acc, i) => acc + (i.modeloXml === 'NFe' ? i.valorProdutos : 0), 0),
  );
  const totalFaturamentoSaida = roundCurrency(
    saidas.reduce((acc, i) => acc + i.valorTotal, 0),
  );
  const totalComprasEntrada = roundCurrency(
    entradas.reduce((acc, i) => acc + i.valorTotal, 0),
  );

  const issDestacado = roundCurrency(saidas.reduce((acc, i) => acc + i.vISS, 0));
  const icmsSaida = roundCurrency(saidas.reduce((acc, i) => acc + i.vICMS, 0));
  const icmsEntrada = roundCurrency(entradas.reduce((acc, i) => acc + i.vICMS, 0));
  const pisSaidaXml = roundCurrency(saidas.reduce((acc, i) => acc + i.vPIS, 0));
  const cofinsSaidaXml = roundCurrency(saidas.reduce((acc, i) => acc + i.vCOFINS, 0));
  const pisEntradaXml = roundCurrency(entradas.reduce((acc, i) => acc + i.vPIS, 0));
  const cofinsEntradaXml = roundCurrency(entradas.reduce((acc, i) => acc + i.vCOFINS, 0));

  const lines: MonthlyTaxApuracaoLine[] = [];

  if (regime === 'simples_nacional') {
    const dasServ = roundCurrency(faturamentoServicos * 0.06);
    const dasCom = roundCurrency(faturamentoMercadorias * 0.04);
    const dasTotal = roundCurrency(dasServ + dasCom);
    lines.push({
      tributo: 'DAS (Simples Nacional)',
      baseCalculo: totalFaturamentoSaida,
      aliquotaLabel: 'Ref. 6% Serv. / 4% Com.',
      valorDebito: dasTotal,
      valorCredito: 0,
      valorAPagar: dasTotal,
      observacao: `Serviços: ${brl(faturamentoServicos)} · Mercadorias: ${brl(faturamentoMercadorias)}`,
    });
  } else if (regime === 'mei') {
    const dasMei = 75.9;
    lines.push({
      tributo: 'DAS-MEI (Fixo Mensal)',
      baseCalculo: totalFaturamentoSaida,
      aliquotaLabel: 'Valor fixo',
      valorDebito: dasMei,
      valorCredito: 0,
      valorAPagar: dasMei,
      observacao: 'Teto anual MEI: R$ 81.000,00',
    });
  } else if (regime === 'lucro_presumido') {
    const pis = pisSaidaXml > 0 ? pisSaidaXml : roundCurrency(totalFaturamentoSaida * 0.0065);
    const cofins = cofinsSaidaXml > 0 ? cofinsSaidaXml : roundCurrency(totalFaturamentoSaida * 0.03);
    const iss = issDestacado > 0 ? issDestacado : roundCurrency(faturamentoServicos * 0.03);
    const icms = Math.max(0, roundCurrency(icmsSaida - icmsEntrada));
    const irpjEst = roundCurrency(
      (faturamentoServicos * 0.32 + faturamentoMercadorias * 0.08) * 0.15,
    );
    const csllEst = roundCurrency(
      (faturamentoServicos * 0.32 + faturamentoMercadorias * 0.12) * 0.09,
    );

    lines.push(
      {
        tributo: 'PIS (Cumulativo)',
        baseCalculo: totalFaturamentoSaida,
        aliquotaLabel: '0,65%',
        valorDebito: pis,
        valorCredito: 0,
        valorAPagar: pis,
        observacao: 'DARF 8109 — vencimento dia 25',
      },
      {
        tributo: 'COFINS (Cumulativo)',
        baseCalculo: totalFaturamentoSaida,
        aliquotaLabel: '3,00%',
        valorDebito: cofins,
        valorCredito: 0,
        valorAPagar: cofins,
        observacao: 'DARF 2172 — vencimento dia 25',
      },
      {
        tributo: 'ISS Municipal',
        baseCalculo: faturamentoServicos,
        aliquotaLabel: issDestacado > 0 ? 'Conforme XML' : 'Est. 3,00%',
        valorDebito: iss,
        valorCredito: 0,
        valorAPagar: iss,
        observacao: 'Apuração sobre NFS-e de serviços prestados',
      },
    );
    if (icmsSaida > 0 || icmsEntrada > 0) {
      lines.push({
        tributo: 'ICMS (Apuração Débito x Crédito)',
        baseCalculo: faturamentoMercadorias,
        aliquotaLabel: 'Destacado NF-e',
        valorDebito: icmsSaida,
        valorCredito: icmsEntrada,
        valorAPagar: icms,
        observacao: 'Confronto NF-es de saída x NF-es de entrada',
      });
    }
    lines.push(
      {
        tributo: 'IRPJ (Provisão Trimestral)',
        baseCalculo: totalFaturamentoSaida,
        aliquotaLabel: '15% s/ base pres.',
        valorDebito: irpjEst,
        valorCredito: 0,
        valorAPagar: irpjEst,
        observacao: '32% Serviços / 8% Comércio',
      },
      {
        tributo: 'CSLL (Provisão Trimestral)',
        baseCalculo: totalFaturamentoSaida,
        aliquotaLabel: '9% s/ base pres.',
        valorDebito: csllEst,
        valorCredito: 0,
        valorAPagar: csllEst,
        observacao: '32% Serviços / 12% Comércio',
      },
    );
  } else {
    // Lucro Real
    const pisDeb = pisSaidaXml > 0 ? pisSaidaXml : roundCurrency(totalFaturamentoSaida * 0.0165);
    const pisCred = pisEntradaXml > 0 ? pisEntradaXml : roundCurrency(totalComprasEntrada * 0.0165);
    const cofinsDeb = cofinsSaidaXml > 0 ? cofinsSaidaXml : roundCurrency(totalFaturamentoSaida * 0.076);
    const cofinsCred = cofinsEntradaXml > 0 ? cofinsEntradaXml : roundCurrency(totalComprasEntrada * 0.076);
    const icms = Math.max(0, roundCurrency(icmsSaida - icmsEntrada));

    lines.push(
      {
        tributo: 'PIS Não Cumulativo',
        baseCalculo: totalFaturamentoSaida,
        aliquotaLabel: '1,65%',
        valorDebito: pisDeb,
        valorCredito: pisCred,
        valorAPagar: Math.max(0, roundCurrency(pisDeb - pisCred)),
        observacao: 'Créditos apurados pelas NF-es de entrada',
      },
      {
        tributo: 'COFINS Não Cumulativo',
        baseCalculo: totalFaturamentoSaida,
        aliquotaLabel: '7,60%',
        valorDebito: cofinsDeb,
        valorCredito: cofinsCred,
        valorAPagar: Math.max(0, roundCurrency(cofinsDeb - cofinsCred)),
        observacao: 'Créditos apurados pelas NF-es de entrada',
      },
      {
        tributo: 'ISS / ICMS',
        baseCalculo: totalFaturamentoSaida,
        aliquotaLabel: 'Conforme XML',
        valorDebito: roundCurrency(issDestacado + icmsSaida),
        valorCredito: icmsEntrada,
        valorAPagar: roundCurrency(issDestacado + icms),
        observacao: 'Soma ISS destacado + saldo devedor de ICMS',
      },
    );
  }

  const totalTributosEstimados = roundCurrency(
    lines.reduce((acc, l) => acc + l.valorAPagar, 0),
  );

  return {
    competencia,
    regime,
    totalFaturamentoSaida,
    totalComprasEntrada,
    notasSaidaCount: saidas.length,
    notasEntradaCount: entradas.length,
    totalTributosEstimados,
    lines,
  };
};

export const createSampleFiscalXmlFiles = (
  clientName: string,
  clientDoc = '12.345.678/0001-90',
  refDate = todayIso(),
): Array<{ filename: string; content: string }> => {
  const cleanDoc = onlyDigits(clientDoc) || '12345678000190';
  const nfseXml = `<?xml version="1.0" encoding="UTF-8"?>
<CompNfse>
  <Nfse>
    <InfNfse>
      <Numero>1045</Numero>
      <CodigoVerificacao>A9B8C7D6</CodigoVerificacao>
      <DataEmissao>${refDate}T10:15:00</DataEmissao>
      <Valores>
        <ValorServicos>9200.00</ValorServicos>
        <ValorPis>59.80</ValorPis>
        <ValorCofins>276.00</ValorCofins>
        <ValorIss>276.00</ValorIss>
        <ValorLiquidoNfse>9200.00</ValorLiquidoNfse>
      </Valores>
      <Discriminacao>Servicos de consultoria e assessoria empresarial mensal</Discriminacao>
      <PrestadorServico>
        <IdentificacaoPrestador><Cnpj>${cleanDoc}</Cnpj></IdentificacaoPrestador>
        <RazaoSocial>${clientName}</RazaoSocial>
      </PrestadorServico>
      <TomadorServico>
        <IdentificacaoTomador><CpfCnpj><Cnpj>98765432000110</Cnpj></CpfCnpj></IdentificacaoTomador>
        <RazaoSocial>Cliente Corporativo Alfa Ltda</RazaoSocial>
      </TomadorServico>
    </InfNfse>
  </Nfse>
</CompNfse>`;

  const nfeXml = `<?xml version="1.0" encoding="UTF-8"?>
<nfeProc>
  <NFe>
    <infNFe Id="NFe12261198765432000110550010000041201123456789">
      <ide>
        <natOp>Compra de mercadoria e equipamentos para escritorio</natOp>
        <nNF>4120</nNF>
        <serie>1</serie>
        <dhEmi>${refDate}T14:20:00-03:00</dhEmi>
        <tpNF>1</tpNF>
      </ide>
      <emit>
        <CNPJ>44555666000188</CNPJ>
        <xNome>Distribuidora Tech Brasil Ltda</xNome>
      </emit>
      <dest>
        <CNPJ>${cleanDoc}</CNPJ>
        <xNome>${clientName}</xNome>
      </dest>
      <det nItem="1">
        <prod>
          <CFOP>5102</CFOP>
          <vProd>3400.00</vProd>
        </prod>
      </det>
      <total>
        <ICMSTot>
          <vProd>3400.00</vProd>
          <vICMS>612.00</vICMS>
          <vIPI>0.00</vIPI>
          <vPIS>56.10</vPIS>
          <vCOFINS>258.40</vCOFINS>
          <vNF>3400.00</vNF>
        </ICMSTot>
      </total>
    </infNFe>
  </NFe>
</nfeProc>`;

  return [
    { filename: `NFSe-1045-${refDate}.xml`, content: nfseXml },
    { filename: `NFe-4120-${refDate}.xml`, content: nfeXml },
  ];
};
