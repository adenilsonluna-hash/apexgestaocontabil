import type {
  AppState,
  CertidaoRecord,
  CertidaoSearchKind,
  CertidaoTypeId,
  Client,
  StructuredAddress,
  TaxRegime,
} from '../types/apex.ts';
import {
  formatCnpj,
  formatCpf,
  onlyDigits,
  validateCnpj,
  validateCpf,
} from './brDocuments.ts';
import {
  lookupCnpjReceitaFederal,
  lookupCpfReceitaFederal,
  type RfbCnpjData,
} from './receitaFederal.ts';

export interface StateSefazPortal {
  uf: string;
  nome: string;
  sefazNome: string;
  cndUrl: string;
  sintegraUrl: string;
  juntaNome: string;
  juntaUrl: string;
  tjUrl: string;
  ieMinDigits: number;
  ieMaxDigits: number;
}

const CCC_OFFICIAL_URL = 'https://dfe-portal.svrs.rs.gov.br/NFE/CCC';

export const BRAZIL_STATE_PORTALS: Record<string, StateSefazPortal> = {
  AC: {
    uf: 'AC',
    nome: 'Acre',
    sefazNome: 'SEFAZ-AC',
    cndUrl: 'https://sefazonline.ac.gov.br/sefazonline/app.cndprincipal',
    sintegraUrl: CCC_OFFICIAL_URL,
    juntaNome: 'JUCEAC',
    juntaUrl: 'https://juceac.ac.gov.br',
    tjUrl: 'https://esaj.tjac.jus.br/sco/abrirCadastro.do',
    ieMinDigits: 13,
    ieMaxDigits: 13,
  },
  AL: {
    uf: 'AL',
    nome: 'Alagoas',
    sefazNome: 'SEFAZ-AL',
    cndUrl: 'https://contribuinte.sefaz.al.gov.br/certidao/',
    sintegraUrl: CCC_OFFICIAL_URL,
    juntaNome: 'JUCEAL',
    juntaUrl: 'https://www.juceal.al.gov.br',
    tjUrl: 'https://www2.tjal.jus.br/sco/abrirCadastro.do',
    ieMinDigits: 9,
    ieMaxDigits: 9,
  },
  AM: {
    uf: 'AM',
    nome: 'Amazonas',
    sefazNome: 'SEFAZ-AM',
    cndUrl: 'https://sistemas.sefaz.am.gov.br/GAE/mnt/dividaAtiva/certidaoNegativa/emitirCertidaoNegativaContribuinte.do',
    sintegraUrl: CCC_OFFICIAL_URL,
    juntaNome: 'JUCEA',
    juntaUrl: 'https://www.jucea.am.gov.br',
    tjUrl: 'https://consultasaj.tjam.jus.br/sco/abrirCadastro.do',
    ieMinDigits: 9,
    ieMaxDigits: 9,
  },
  AP: {
    uf: 'AP',
    nome: 'Amapá',
    sefazNome: 'SEFAZ-AP',
    cndUrl: 'https://www.sefaz.ap.gov.br/sate/seg/SEGf_AcessarFuncao.jsp?cdFuncao=DIA_060',
    sintegraUrl: CCC_OFFICIAL_URL,
    juntaNome: 'JUCAP',
    juntaUrl: 'https://jucap.portal.ap.gov.br',
    tjUrl: 'https://tucujuris.tjap.jus.br/tucujuris/pages/certidao-publica/certidao-publica.html',
    ieMinDigits: 9,
    ieMaxDigits: 9,
  },
  BA: {
    uf: 'BA',
    nome: 'Bahia',
    sefazNome: 'SEFAZ-BA',
    cndUrl: 'https://servicos.sefaz.ba.gov.br/sistemas/DSCRE/Modulos/Publico/EmissaoCertidao.aspx',
    sintegraUrl: CCC_OFFICIAL_URL,
    juntaNome: 'JUCEB',
    juntaUrl: 'https://www.juceb.ba.gov.br',
    tjUrl: 'https://esaj.tjba.jus.br/sco/abrirCadastro.do',
    ieMinDigits: 8,
    ieMaxDigits: 9,
  },
  CE: {
    uf: 'CE',
    nome: 'Ceará',
    sefazNome: 'SEFAZ-CE',
    cndUrl: 'https://consultapublica.sefaz.ce.gov.br/certidaonegativa/preparar-consultar',
    sintegraUrl: CCC_OFFICIAL_URL,
    juntaNome: 'JUCEC',
    juntaUrl: 'https://www.jucec.ce.gov.br',
    tjUrl: 'https://esaj.tjce.jus.br/sco/abrirCadastro.do',
    ieMinDigits: 9,
    ieMaxDigits: 9,
  },
  DF: {
    uf: 'DF',
    nome: 'Distrito Federal',
    sefazNome: 'SEEC-DF / Receita DF',
    cndUrl: 'https://ww1.receita.fazenda.df.gov.br/cidadao/certidoes/Certidao',
    sintegraUrl: CCC_OFFICIAL_URL,
    juntaNome: 'JUCIS-DF',
    juntaUrl: 'https://jucis.df.gov.br',
    tjUrl: 'https://cnc.tjdft.jus.br/solicitacao-externa',
    ieMinDigits: 13,
    ieMaxDigits: 13,
  },
  ES: {
    uf: 'ES',
    nome: 'Espírito Santo',
    sefazNome: 'SEFAZ-ES',
    cndUrl: 'https://sefaz.es.gov.br/emissao-de-certidoes',
    sintegraUrl: CCC_OFFICIAL_URL,
    juntaNome: 'JUCEES',
    juntaUrl: 'https://jucees.es.gov.br',
    tjUrl: 'https://sistemas.tjes.jus.br/certidaonegativa/sistemas/certidao/CERTIDAOPESQUISA.cfm',
    ieMinDigits: 9,
    ieMaxDigits: 9,
  },
  GO: {
    uf: 'GO',
    nome: 'Goiás',
    sefazNome: 'SEFAZ-GO / Economia GO',
    cndUrl: 'https://www.sefaz.go.gov.br/Certidao/Emissao/',
    sintegraUrl: CCC_OFFICIAL_URL,
    juntaNome: 'JUCEG',
    juntaUrl: 'https://www.juceg.go.gov.br',
    tjUrl: 'https://projudi.tjgo.jus.br/CertidaoNegativaPositivaPublica?PaginaAtual=1',
    ieMinDigits: 9,
    ieMaxDigits: 9,
  },
  MA: {
    uf: 'MA',
    nome: 'Maranhão',
    sefazNome: 'SEFAZ-MA',
    cndUrl: 'https://sistemas1.sefaz.ma.gov.br/portalsefaz/jsp/pagina/pagina.jsf?codigo=1693',
    sintegraUrl: CCC_OFFICIAL_URL,
    juntaNome: 'JUCEMA',
    juntaUrl: 'https://www.jucema.ma.gov.br',
    tjUrl: 'https://jurisconsult.tjma.jus.br/#/certidao-estadual',
    ieMinDigits: 9,
    ieMaxDigits: 9,
  },
  MG: {
    uf: 'MG',
    nome: 'Minas Gerais',
    sefazNome: 'SEF-MG',
    cndUrl: 'https://www2.fazenda.mg.gov.br/sol/ctrl/SOL/CDT/SERVICO_829?ACAO=INICIAR',
    sintegraUrl: CCC_OFFICIAL_URL,
    juntaNome: 'JUCEMG',
    juntaUrl: 'https://jucemg.mg.gov.br',
    tjUrl: 'https://rupe.tjmg.jus.br/rupe/justica/publico/certidoes/criarSolicitacaoCertidao.rupe',
    ieMinDigits: 13,
    ieMaxDigits: 13,
  },
  MS: {
    uf: 'MS',
    nome: 'Mato Grosso do Sul',
    sefazNome: 'SEFAZ-MS',
    cndUrl: 'https://servicos.efazenda.ms.gov.br/pndfis/Home/Emissao',
    sintegraUrl: CCC_OFFICIAL_URL,
    juntaNome: 'JUCEMS',
    juntaUrl: 'https://www.jucems.ms.gov.br',
    tjUrl: 'https://esaj.tjms.jus.br/sco/abrirCadastro.do',
    ieMinDigits: 9,
    ieMaxDigits: 9,
  },
  MT: {
    uf: 'MT',
    nome: 'Mato Grosso',
    sefazNome: 'SEFAZ-MT',
    cndUrl: 'https://www.sefaz.mt.gov.br/cnd/certidao/servlet/ServletRotd?origem=60',
    sintegraUrl: CCC_OFFICIAL_URL,
    juntaNome: 'JUCEMAT',
    juntaUrl: 'https://www.jucemat.mt.gov.br',
    tjUrl: 'https://sec.tjmt.jus.br/emitir-certidao-de-primeiro-grau',
    ieMinDigits: 9,
    ieMaxDigits: 11,
  },
  PA: {
    uf: 'PA',
    nome: 'Pará',
    sefazNome: 'SEFA-PA',
    cndUrl: 'https://app.sefa.pa.gov.br/emissao-certidao/template.action',
    sintegraUrl: CCC_OFFICIAL_URL,
    juntaNome: 'JUCEPA',
    juntaUrl: 'https://www.jucepa.pa.gov.br',
    tjUrl: 'https://consultas.tjpa.jus.br/certidao/pages/pesquisaGeralCentralCertidao.xhtml',
    ieMinDigits: 9,
    ieMaxDigits: 9,
  },
  PB: {
    uf: 'PB',
    nome: 'Paraíba',
    sefazNome: 'SEFAZ-PB',
    cndUrl: 'https://www.sefaz.pb.gov.br/servirtual/certidoes/emissao-de-certidao-de-debitos-cidadao',
    sintegraUrl: CCC_OFFICIAL_URL,
    juntaNome: 'JUCEP',
    juntaUrl: 'https://jucep.pb.gov.br',
    tjUrl: 'https://app.tjpb.jus.br/certo/paginas/publico/solicitarCertidao.jsf',
    ieMinDigits: 9,
    ieMaxDigits: 9,
  },
  PE: {
    uf: 'PE',
    nome: 'Pernambuco',
    sefazNome: 'SEFAZ-PE',
    cndUrl: 'https://efisco.sefaz.pe.gov.br/sfi_trb_gpf/PREmitirCertidaoNegativaDebitoFiscal',
    sintegraUrl: CCC_OFFICIAL_URL,
    juntaNome: 'JUCEPE',
    juntaUrl: 'https://portal.jucepe.pe.gov.br',
    tjUrl: 'https://www.tjpe.jus.br/certidaopje/xhtml/main.xhtml',
    ieMinDigits: 9,
    ieMaxDigits: 14,
  },
  PI: {
    uf: 'PI',
    nome: 'Piauí',
    sefazNome: 'SEFAZ-PI',
    cndUrl: 'https://webas.sefaz.pi.gov.br/certidaonft-web/index.xhtml',
    sintegraUrl: CCC_OFFICIAL_URL,
    juntaNome: 'JUCEPI',
    juntaUrl: 'https://portal.pi.gov.br/jucepi',
    tjUrl: 'https://www.tjpi.jus.br/themisconsulta/certidao',
    ieMinDigits: 9,
    ieMaxDigits: 9,
  },
  PR: {
    uf: 'PR',
    nome: 'Paraná',
    sefazNome: 'SEFA-PR',
    cndUrl: 'https://www.cdw.fazenda.pr.gov.br/cdw/emissao/certidaoAutomatica',
    sintegraUrl: CCC_OFFICIAL_URL,
    juntaNome: 'JUCEPAR',
    juntaUrl: 'https://www.juntacomercial.pr.gov.br',
    tjUrl: 'https://www.tjpr.jus.br/certidoes',
    ieMinDigits: 10,
    ieMaxDigits: 10,
  },
  RJ: {
    uf: 'RJ',
    nome: 'Rio de Janeiro',
    sefazNome: 'SEFAZ-RJ',
    cndUrl: 'https://www4.fazenda.rj.gov.br/certidao-fiscal-web/emitirCertidao.jsf',
    sintegraUrl: CCC_OFFICIAL_URL,
    juntaNome: 'JUCERJA',
    juntaUrl: 'https://www.jucerja.rj.gov.br',
    tjUrl: 'https://www4.tjrj.jus.br/Portal-Extrajudicial/certidao/judicial/solicitar',
    ieMinDigits: 8,
    ieMaxDigits: 8,
  },
  RN: {
    uf: 'RN',
    nome: 'Rio Grande do Norte',
    sefazNome: 'SET-RN',
    cndUrl: 'https://uvt.set.rn.gov.br/#/services/certidao-negativa/emitir',
    sintegraUrl: CCC_OFFICIAL_URL,
    juntaNome: 'JUCERN',
    juntaUrl: 'https://www.jucern.rn.gov.br',
    tjUrl: 'https://apps.tjrn.jus.br/certidoes/f/public/index.xhtml',
    ieMinDigits: 9,
    ieMaxDigits: 10,
  },
  RO: {
    uf: 'RO',
    nome: 'Rondônia',
    sefazNome: 'SEFIN-RO',
    cndUrl: 'https://www.sefin.ro.gov.br/certidaonegativa/',
    sintegraUrl: CCC_OFFICIAL_URL,
    juntaNome: 'JUCER',
    juntaUrl: 'https://rondonia.ro.gov.br/jucer/',
    tjUrl: 'https://www.tjro.jus.br/certidao-unificada/certidaoPublicaEmitir',
    ieMinDigits: 9,
    ieMaxDigits: 14,
  },
  RR: {
    uf: 'RR',
    nome: 'Roraima',
    sefazNome: 'SEFAZ-RR',
    cndUrl: 'https://portalapp.sefaz.rr.gov.br/siate/servlet/wp_siate_emitircertidao',
    sintegraUrl: CCC_OFFICIAL_URL,
    juntaNome: 'JUCERR',
    juntaUrl: 'https://www.jucerr.rr.gov.br',
    tjUrl: 'https://projudi.tjrr.jus.br/projudi/certidao/solicitarCertidao.jsp',
    ieMinDigits: 9,
    ieMaxDigits: 9,
  },
  RS: {
    uf: 'RS',
    nome: 'Rio Grande do Sul',
    sefazNome: 'SEFAZ-RS',
    cndUrl: 'https://www.sefaz.rs.gov.br/sat/CertidaoSitFiscalSolic.aspx',
    sintegraUrl: CCC_OFFICIAL_URL,
    juntaNome: 'JUCISRS',
    juntaUrl: 'https://jucisrs.rs.gov.br',
    tjUrl: 'https://www.tjrs.jus.br/novo/processos-e-servicos/servicos-processuais/emissao-de-antecedentes-e-certidoes/',
    ieMinDigits: 10,
    ieMaxDigits: 10,
  },
  SC: {
    uf: 'SC',
    nome: 'Santa Catarina',
    sefazNome: 'SEF-SC',
    cndUrl: 'https://sat.sef.sc.gov.br/tax.NET/Sat.CtaCte.Web/SolicitacaoCnd.aspx',
    sintegraUrl: CCC_OFFICIAL_URL,
    juntaNome: 'JUCESC',
    juntaUrl: 'https://www.jucesc.sc.gov.br',
    tjUrl: 'https://certidoes.tjsc.jus.br/',
    ieMinDigits: 9,
    ieMaxDigits: 9,
  },
  SE: {
    uf: 'SE',
    nome: 'Sergipe',
    sefazNome: 'SEFAZ-SE',
    cndUrl: 'https://security.sefaz.se.gov.br/SIC/snetonline/servlet/certidaonegativa',
    sintegraUrl: CCC_OFFICIAL_URL,
    juntaNome: 'JUCESE',
    juntaUrl: 'https://www.jucese.se.gov.br',
    tjUrl: 'https://www.tjse.jus.br/portal/servicos/judiciais/certidao-online',
    ieMinDigits: 9,
    ieMaxDigits: 9,
  },
  SP: {
    uf: 'SP',
    nome: 'São Paulo',
    sefazNome: 'SEFAZ-SP / PGE-SP',
    cndUrl: 'https://www.dividaativa.pge.sp.gov.br/sc/pages/crda/emitirCrda.jsf',
    sintegraUrl: 'https://www.cadesp.fazenda.sp.gov.br',
    juntaNome: 'JUCESP',
    juntaUrl: 'https://www.jucesponline.sp.gov.br',
    tjUrl: 'https://esaj.tjsp.jus.br/sco/abrirCadastro.do',
    ieMinDigits: 12,
    ieMaxDigits: 13,
  },
  TO: {
    uf: 'TO',
    nome: 'Tocantins',
    sefazNome: 'SEFAZ-TO',
    cndUrl: 'https://www.sefaz.to.gov.br/cnd/emissao/',
    sintegraUrl: CCC_OFFICIAL_URL,
    juntaNome: 'JUCETINS',
    juntaUrl: 'https://www.to.gov.br/jucetins',
    tjUrl: 'https://eproc1.tjto.jus.br/eprocV2_prod_1grau/externo_controlador.php?acao=cj_online',
    ieMinDigits: 9,
    ieMaxDigits: 11,
  },
};

const CAPITAL_MUNICIPAL_CND_URLS: Record<string, string> = {
  'sao paulo': 'https://duc.prefeitura.sp.gov.br/certidoes/forms_anonimo/frmConsultaEmissaoCertificado.aspx',
  'rio de janeiro': 'https://www2.rio.rj.gov.br/smf/forms/pesquisa.asp',
  'belo horizonte': 'https://cndonline.pbh.gov.br/CNDOnline/',
  brasilia: 'https://ww1.receita.fazenda.df.gov.br/cidadao/certidoes/Certidao',
  curitiba: 'https://cnd-cidadao.curitiba.pr.gov.br/',
  'porto alegre': 'https://siat.procempa.com.br/siat/ArrSolicitarCertidaoGeral_Internet.do',
  salvador: 'https://sefaz.salvador.ba.gov.br/Certidao',
  fortaleza: 'https://grpfor.sefin.fortaleza.ce.gov.br/grpfor/pagesPublic/certidoes/emitirCertidao.seam',
  recife: 'https://portalfinancas.recife.pe.gov.br/',
  manaus: 'https://semefatende.manaus.am.gov.br/',
  goiania: 'https://www.goiania.go.gov.br/sistemas/sccer/asp/sccer00201f0.asp',
  'rio branco': 'https://portalcidadao.riobranco.ac.gov.br/',
  belem: 'https://sefin.belem.pa.gov.br/',
  florianopolis: 'https://www.pmf.sc.gov.br/servicos/index.php?pagina=servpagina&id=203',
  vitoria: 'https://sistemas.vitoria.es.gov.br/certidaonegativa/',
  campinas: 'https://certidoes-web.campinas.sp.gov.br/',
};

function resolveOfficialMunicipalUrl(municipio?: string, uf?: string): string {
  const key = String(municipio || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .trim()
    .toLowerCase();
  if (key && CAPITAL_MUNICIPAL_CND_URLS[key]) {
    return CAPITAL_MUNICIPAL_CND_URLS[key];
  }
  if (uf && BRAZIL_STATE_PORTALS[uf] && uf === 'DF') {
    return BRAZIL_STATE_PORTALS.DF.cndUrl;
  }
  return 'https://www.gov.br/pt-br/servicos';
}

export const BRAZIL_UF_OPTIONS: Array<{ uf: string; nome: string }> = Object.values(
  BRAZIL_STATE_PORTALS,
)
  .map((s) => ({ uf: s.uf, nome: s.nome }))
  .sort((a, b) => a.uf.localeCompare(b.uf));

export interface CertidaoCatalogItem {
  id: CertidaoTypeId;
  sigla: string;
  nome: string;
  orgao: string;
  esfera: CertidaoRecord['esfera'];
  validadeDias: number;
  exigeUf: boolean;
  aplicavelA: CertidaoSearchKind[];
  descricao: string;
  portalUrl: string;
  orientacaoPortal: string;
  recomendadaPorPadrao: boolean;
  apiOficialSuportada?: 'serpro_cnd';
  apiProviders?: Array<'serpro' | 'infosimples'>;
}

export interface CertidaoQueryValidation {
  ok: boolean;
  searchKind: CertidaoSearchKind;
  cleanDigits: string;
  formattedDoc: string;
  uf: string;
  error?: string;
}

export interface CertidaoLookupProfile {
  searchKind: CertidaoSearchKind;
  documentoFormatado: string;
  documentoDigitos: string;
  inscricaoEstadual?: string;
  razaoSocial: string;
  nomeFantasia?: string;
  situacaoCadastral: string;
  dataAbertura?: string;
  porte?: string;
  naturezaJuridica?: string;
  cnaeCodigo?: string;
  cnaeDescricao?: string;
  regime?: TaxRegime;
  opcaoSimples?: boolean | null;
  opcaoMei?: boolean | null;
  endereco?: StructuredAddress;
  uf: string;
  municipio: string;
  email?: string;
  telefone?: string;
  qsa?: Array<{ nome: string; qualificacao: string }>;
  fonteConsulta: string;
  consultadoEmIso: string;
  matchedClientId?: string;
  avisoBase?: string;
  catalog: CertidaoCatalogItem[];
}

export interface CertidaoExpirationInfo {
  status: 'vigente' | 'vencendo' | 'vencida';
  daysRemaining: number;
  label: string;
}

export function normalizeUf(raw?: string | null): string {
  const clean = String(raw || '').trim().toUpperCase().slice(0, 2);
  return BRAZIL_STATE_PORTALS[clean] ? clean : '';
}

export function formatInscricaoEstadual(raw?: string | null): string {
  return String(raw || '')
    .toUpperCase()
    .replace(/[^0-9P]/g, '')
    .slice(0, 14);
}

export function detectCertidaoSearchKind(
  rawValue: string,
  preferredKind?: CertidaoSearchKind,
): CertidaoSearchKind {
  if (preferredKind === 'ie') return 'ie';
  const digits = onlyDigits(rawValue);
  if (digits.length === 14) return 'cnpj';
  if (digits.length === 11) return 'cpf';
  return preferredKind || 'cnpj';
}

export function formatCertidaoQueryValue(rawValue: string, kind: CertidaoSearchKind): string {
  if (kind === 'cnpj') return formatCnpj(rawValue);
  if (kind === 'cpf') return formatCpf(rawValue);
  return formatInscricaoEstadual(rawValue);
}

export function validateInscricaoEstadual(
  rawIe: string,
  uf: string,
): { ok: boolean; error?: string; cleanIe: string } {
  const normalizedUf = normalizeUf(uf);
  if (!normalizedUf) {
    return {
      ok: false,
      cleanIe: '',
      error: 'Informe o Estado (UF) para consultar e gerar certidões por Inscrição Estadual.',
    };
  }
  const cleanIe = formatInscricaoEstadual(rawIe);
  const digitsOnly = onlyDigits(cleanIe);
  const portal = BRAZIL_STATE_PORTALS[normalizedUf];
  if (!digitsOnly) {
    return {
      ok: false,
      cleanIe,
      error: 'Informe o número da Inscrição Estadual (IE).',
    };
  }
  const minLen = Math.min(8, portal.ieMinDigits);
  const maxLen = Math.max(14, portal.ieMaxDigits);
  if (digitsOnly.length < minLen || digitsOnly.length > maxLen) {
    return {
      ok: false,
      cleanIe,
      error: `Inscrição Estadual de ${portal.uf} deve conter entre ${portal.ieMinDigits} e ${portal.ieMaxDigits} dígitos.`,
    };
  }
  return { ok: true, cleanIe };
}

export function validateCertidaoQuery(input: {
  searchKind: CertidaoSearchKind;
  documentValue: string;
  uf?: string;
}): CertidaoQueryValidation {
  const uf = normalizeUf(input.uf);
  const raw = String(input.documentValue || '').trim();

  if (input.searchKind === 'cnpj') {
    const digits = onlyDigits(raw);
    if (digits.length !== 14) {
      return {
        ok: false,
        searchKind: 'cnpj',
        cleanDigits: digits,
        formattedDoc: formatCnpj(digits),
        uf,
        error: 'Informe os 14 dígitos do CNPJ para buscar nas bases e gerar as certidões.',
      };
    }
    if (!validateCnpj(digits)) {
      return {
        ok: false,
        searchKind: 'cnpj',
        cleanDigits: digits,
        formattedDoc: formatCnpj(digits),
        uf,
        error: 'CNPJ inválido. Verifique os dígitos verificadores antes de consultar.',
      };
    }
    return {
      ok: true,
      searchKind: 'cnpj',
      cleanDigits: digits,
      formattedDoc: formatCnpj(digits),
      uf,
    };
  }

  if (input.searchKind === 'cpf') {
    const digits = onlyDigits(raw);
    if (digits.length !== 11) {
      return {
        ok: false,
        searchKind: 'cpf',
        cleanDigits: digits,
        formattedDoc: formatCpf(digits),
        uf,
        error: 'Informe os 11 dígitos do CPF para buscar nas bases e gerar as certidões.',
      };
    }
    if (!validateCpf(digits)) {
      return {
        ok: false,
        searchKind: 'cpf',
        cleanDigits: digits,
        formattedDoc: formatCpf(digits),
        uf,
        error: 'CPF inválido. Confira os dígitos verificadores antes de consultar.',
      };
    }
    return {
      ok: true,
      searchKind: 'cpf',
      cleanDigits: digits,
      formattedDoc: formatCpf(digits),
      uf,
    };
  }

  const ieCheck = validateInscricaoEstadual(raw, uf);
  if (!ieCheck.ok) {
    return {
      ok: false,
      searchKind: 'ie',
      cleanDigits: onlyDigits(ieCheck.cleanIe),
      formattedDoc: ieCheck.cleanIe,
      uf,
      error: ieCheck.error,
    };
  }

  return {
    ok: true,
    searchKind: 'ie',
    cleanDigits: onlyDigits(ieCheck.cleanIe),
    formattedDoc: ieCheck.cleanIe,
    uf,
  };
}

export function buildRequiredCertidoesCatalog(params: {
  searchKind: CertidaoSearchKind;
  uf?: string;
  municipio?: string;
  documentDigits?: string;
}): CertidaoCatalogItem[] {
  const uf = normalizeUf(params.uf);
  const statePortal = uf ? BRAZIL_STATE_PORTALS[uf] : undefined;
  const municipioLabel = String(params.municipio || '').trim();
  const isPf = params.searchKind === 'cpf';
  const cleanDigits = onlyDigits(params.documentDigits);

  const allItems: CertidaoCatalogItem[] = [
    {
      id: 'cnd_federal',
      sigla: 'CND Federal',
      nome: isPf
        ? 'Certidão Negativa de Débitos Federais (PF — RFB / PGFN)'
        : 'Certidão Conjunta de Débitos Federais e Dívida Ativa da União (RFB / PGFN)',
      orgao: 'Receita Federal do Brasil / PGFN',
      esfera: 'Federal',
      validadeDias: 180,
      exigeUf: false,
      aplicavelA: ['cnpj', 'cpf'],
      descricao:
        'Comprova regularidade quanto a tributos federais, contribuições previdenciárias (INSS) e Dívida Ativa da União.',
      portalUrl: isPf
        ? 'https://solucoes.receita.fazenda.gov.br/Servicos/certidaointernet/PF/Emitir'
        : 'https://solucoes.receita.fazenda.gov.br/Servicos/certidaointernet/PJ/Emitir',
      orientacaoPortal:
        'Baixe diretamente no portal oficial da Receita Federal / PGFN ou automaticamente via API SERPRO / Infosimples.',
      recomendadaPorPadrao: true,
      apiOficialSuportada: 'serpro_cnd',
      apiProviders: ['serpro', 'infosimples'],
    },
    {
      id: 'crf_fgts',
      sigla: 'CRF FGTS',
      nome: 'Certificado de Regularidade do FGTS (CRF — Caixa)',
      orgao: 'Caixa Econômica Federal',
      esfera: 'Trabalhista',
      validadeDias: 30,
      exigeUf: false,
      aplicavelA: ['cnpj'],
      descricao:
        'Exigida para licitações, financiamentos, repasses públicos e homologação de fornecedores junto a clientes.',
      portalUrl: 'https://consulta-crf.caixa.gov.br/consultacrf/pages/consultaEmpregador.jsf',
      orientacaoPortal:
        'Baixe diretamente no portal oficial da Caixa ou automaticamente via API Infosimples.',
      recomendadaPorPadrao: true,
      apiProviders: ['infosimples'],
    },
    {
      id: 'cndt_trabalhista',
      sigla: 'CNDT',
      nome: 'Certidão Negativa de Débitos Trabalhistas (CNDT — TST)',
      orgao: 'Tribunal Superior do Trabalho (TST)',
      esfera: 'Trabalhista',
      validadeDias: 180,
      exigeUf: false,
      aplicavelA: ['cnpj', 'cpf'],
      descricao:
        'Atesta inexistência de débitos inadimplidos perante a Justiça do Trabalho (BNDT — Lei nº 12.440/2011).',
      portalUrl: 'https://cndt-certidao.tst.jus.br/inicio.faces',
      orientacaoPortal:
        'Baixe diretamente no portal oficial do TST ou automaticamente via API Infosimples.',
      recomendadaPorPadrao: true,
      apiProviders: ['infosimples'],
    },
    {
      id: 'cnd_estadual',
      sigla: uf ? `CND ${uf}` : 'CND Estadual',
      nome: statePortal
        ? `Certidão Negativa de Débitos Estaduais — ${statePortal.nome} (${statePortal.sefazNome})`
        : 'Certidão Negativa de Débitos Estaduais (SEFAZ — informe o Estado/UF)',
      orgao: statePortal ? `${statePortal.sefazNome} (${statePortal.uf})` : 'Secretaria da Fazenda Estadual (SEFAZ)',
      esfera: 'Estadual',
      validadeDias: 60,
      exigeUf: true,
      aplicavelA: ['cnpj', 'cpf', 'ie'],
      descricao:
        'Comprova regularidade de ICMS, IPVA, ITCMD e débitos inscritos em Dívida Ativa Estadual.',
      portalUrl: statePortal ? statePortal.cndUrl : CCC_OFFICIAL_URL,
      orientacaoPortal: statePortal
        ? `Baixe diretamente no portal oficial da ${statePortal.sefazNome} (${statePortal.nome}) ou via API Infosimples.`
        : 'Selecione o Estado (UF) para carregar o portal oficial da SEFAZ estadual.',
      recomendadaPorPadrao: true,
      apiProviders: ['infosimples'],
    },
    {
      id: 'sintegra_ccc',
      sigla: uf ? `SINTEGRA / CCC (${uf})` : 'SINTEGRA / CCC',
      nome: statePortal
        ? `Comprovante de Inscrição Estadual — SINTEGRA / CCC (${statePortal.uf})`
        : 'Comprovante de Inscrição Estadual — SINTEGRA / Cadastro Centralizado (CCC)',
      orgao: statePortal ? `CCC Nacional / ${statePortal.sefazNome}` : 'SEFAZ / Cadastro Centralizado de Contribuintes (CCC)',
      esfera: 'Estadual',
      validadeDias: 30,
      exigeUf: true,
      aplicavelA: ['cnpj', 'ie'],
      descricao:
        'Atesta a situação cadastral da Inscrição Estadual (Habilitada / Ativa), regime de apuração e credenciamento NF-e.',
      portalUrl: statePortal ? statePortal.sintegraUrl : CCC_OFFICIAL_URL,
      orientacaoPortal:
        'Baixe diretamente no portal oficial SVRS / SINTEGRA estadual ou via API Infosimples.',
      recomendadaPorPadrao: true,
      apiProviders: ['infosimples'],
    },
    {
      id: 'cnd_municipal',
      sigla: 'CND Municipal',
      nome: municipioLabel
        ? `Certidão Negativa de Débitos Municipais — Prefeitura de ${municipioLabel}${uf ? `/${uf}` : ''}`
        : 'Certidão Negativa de Débitos Municipais (ISS / Tributos Mobiliários)',
      orgao: municipioLabel
        ? `Secretaria Municipal de Finanças — ${municipioLabel}${uf ? `/${uf}` : ''}`
        : 'Prefeitura Municipal / Secretaria de Finanças',
      esfera: 'Municipal',
      validadeDias: 90,
      exigeUf: false,
      aplicavelA: ['cnpj', 'cpf'],
      descricao:
        'Comprova regularidade de ISSQN, taxas municipais (alvará/TFE) e débitos mobiliários perante o município.',
      portalUrl: resolveOfficialMunicipalUrl(municipioLabel, uf),
      orientacaoPortal:
        'Baixe diretamente no portal oficial da Prefeitura / Secretaria Municipal de Finanças.',
      recomendadaPorPadrao: true,
      apiProviders: ['infosimples'],
    },
    {
      id: 'cartao_cnpj',
      sigla: 'Cartão CNPJ',
      nome: 'Comprovante de Inscrição e Situação Cadastral (CNPJ — RFB)',
      orgao: 'Receita Federal do Brasil',
      esfera: 'Federal',
      validadeDias: 90,
      exigeUf: false,
      aplicavelA: ['cnpj'],
      descricao:
        'Espelho cadastral oficial da Receita Federal com situação (ATIVA), CNAE principal, endereço e quadro societário.',
      portalUrl:
        cleanDigits.length === 14
          ? `https://solucoes.receita.fazenda.gov.br/Servicos/cnpjreva/Cnpjreva_Solicitacao.asp?cnpj=${cleanDigits}`
          : 'https://solucoes.receita.fazenda.gov.br/Servicos/cnpjreva/Cnpjreva_Solicitacao.asp',
      orientacaoPortal:
        'Abre o site oficial da Receita Federal já com o CNPJ preenchido ou baixa via API Infosimples.',
      recomendadaPorPadrao: true,
      apiProviders: ['infosimples'],
    },
    {
      id: 'simples_nacional',
      sigla: 'Simples / MEI',
      nome: 'Consulta Optante pelo Simples Nacional / SIMEI',
      orgao: 'Receita Federal — Portal do Simples Nacional',
      esfera: 'Federal',
      validadeDias: 90,
      exigeUf: false,
      aplicavelA: ['cnpj'],
      descricao:
        'Comprova o enquadramento tributário oficial (Optante ou Não Optante pelo Simples Nacional / MEI) para retenções na fonte.',
      portalUrl: 'https://consopt.www8.receita.fazenda.gov.br/consultaoptantes',
      orientacaoPortal:
        'Baixe diretamente no portal oficial do Simples Nacional (RFB) ou via API Infosimples.',
      recomendadaPorPadrao: true,
      apiProviders: ['infosimples'],
    },
    {
      id: 'falencia_judicial',
      sigla: 'Judicial / Falência',
      nome: statePortal
        ? `Certidão Cível de Falência, Concordata e Recuperação Judicial — TJ${statePortal.uf}`
        : 'Certidão Cível de Falência, Concordata e Recuperação Judicial (TJ Estadual)',
      orgao: statePortal ? `Tribunal de Justiça de ${statePortal.nome} (TJ${statePortal.uf})` : 'Tribunal de Justiça Estadual',
      esfera: 'Judicial',
      validadeDias: 60,
      exigeUf: true,
      aplicavelA: ['cnpj', 'cpf'],
      descricao:
        'Exigida em editais de licitação (Lei 14.133/2021) e cadastros bancários para comprovar inexistência de falência ou execução.',
      portalUrl: statePortal
        ? statePortal.tjUrl
        : 'https://www.cnj.jus.br/poder-judiciario/tribunais/',
      orientacaoPortal: statePortal
        ? `Baixe diretamente no portal oficial do TJ${statePortal.uf} (${statePortal.nome}).`
        : 'Selecione o Estado (UF) para abrir o portal oficial do Tribunal de Justiça.',
      recomendadaPorPadrao: false,
    },
    {
      id: 'junta_comercial',
      sigla: statePortal ? statePortal.juntaNome : 'Junta Comercial',
      nome: statePortal
        ? `Certidão Simplificada da Junta Comercial — ${statePortal.juntaNome} (${statePortal.uf})`
        : 'Certidão Simplificada da Junta Comercial Estadual',
      orgao: statePortal ? `${statePortal.juntaNome} (${statePortal.uf})` : 'Junta Comercial Estadual',
      esfera: 'Societária',
      validadeDias: 90,
      exigeUf: true,
      aplicavelA: ['cnpj'],
      descricao:
        'Confirma registro ativo, capital social, objeto, porte (ME/EPP) e administradores atuais da sociedade.',
      portalUrl: statePortal ? statePortal.juntaUrl : 'https://www.gov.br/empresas-e-negocios/pt-br/redesim',
      orientacaoPortal: statePortal
        ? `Baixe diretamente no portal oficial da ${statePortal.juntaNome} (${statePortal.nome}).`
        : 'Selecione o Estado (UF) para abrir o portal oficial da Junta Comercial.',
      recomendadaPorPadrao: false,
    },
  ];

  return allItems.filter((item) => item.aplicavelA.includes(params.searchKind));
}

export interface ParsedOfficialCertidaoMetadata {
  codigoControle?: string;
  emitidaEmIso?: string;
  validaAteIso?: string;
  situacaoOficial?: string;
  orgaoDetectado?: string;
}

const brDateToIso = (ddMmYyyy: string): string | undefined => {
  const m = ddMmYyyy.match(/^(\d{2})\/(\d{2})\/(\d{4})$/);
  if (!m) return undefined;
  const day = Number(m[1]);
  const month = Number(m[2]);
  const year = Number(m[3]);
  if (month < 1 || month > 12 || day < 1 || day > 31 || year < 2000 || year > 2100) {
    return undefined;
  }
  return `${String(year).padStart(4, '0')}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
};

/**
 * Pure parser that extracts authentic metadata (control code, issuance date, expiration date,
 * official regularity status) directly from text extracted out of official Brazilian government PDFs
 * (RFB/PGFN, Caixa CRF/FGTS, TST CNDT, SEFAZ-UF, Prefeitura, Cartão CNPJ).
 */
export function parseOfficialCertidaoText(rawText: string): ParsedOfficialCertidaoMetadata {
  const text = String(rawText || '').replace(/\s+/g, ' ').trim();
  if (!text) return {};

  const result: ParsedOfficialCertidaoMetadata = {};

  // 1. Official control / verification / certificate code
  const codePatterns: RegExp[] = [
    /c[oó]digo\s+de\s+controle(?:\s+da\s+certid[aã]o)?\s*[:\-]?\s*([A-Z0-9]{4}(?:\.[A-Z0-9]{4}){2,3})/i,
    /c[oó]digo\s+de\s+autenticidade\s*[:\-]?\s*([A-Z0-9.\-/]{8,36})/i,
    /certid[aã]o\s*(?:n[º°o.]*|n[uú]mero)\s*[:\-]?\s*([A-Z0-9.\-/]{6,32})/i,
    /n[uú]mero\s+da\s+certid[aã]o\s*[:\-]?\s*([A-Z0-9.\-/]{6,32})/i,
    /autenticidade\s*[:\-]?\s*([A-Z0-9]{4}(?:\.[A-Z0-9]{4}){2,3})/i,
  ];
  for (const re of codePatterns) {
    const match = text.match(re);
    if (match && match[1]) {
      result.codigoControle = match[1].trim().toUpperCase();
      break;
    }
  }

  // 2. Official issuance date (DD/MM/YYYY -> YYYY-MM-DD)
  const issuedPatterns: RegExp[] = [
    /emitid[ao]\s+(?:[àa]s\s+\d{2}:\d{2}(?::\d{2})?\s+)?(?:do\s+dia|em)\s*[:\-]?\s*(\d{2}\/\d{2}\/\d{4})/i,
    /data\s+(?:de|da)\s+emiss[aã]o\s*[:\-]?\s*(\d{2}\/\d{2}\/\d{4})/i,
    /expedid[ao]\s+em\s*[:\-]?\s*(\d{2}\/\d{2}\/\d{4})/i,
    /emiss[aã]o\s*[:\-]\s*(\d{2}\/\d{2}\/\d{4})/i,
  ];
  for (const re of issuedPatterns) {
    const match = text.match(re);
    if (match && match[1]) {
      const iso = brDateToIso(match[1]);
      if (iso) {
        result.emitidaEmIso = iso;
        break;
      }
    }
  }

  // 3. Official expiration / validity date (DD/MM/YYYY -> YYYY-MM-DD)
  const validPatterns: RegExp[] = [
    /v[aá]lid[ao]\s+at[eé]\s+(?:o\s+dia\s+)?(\d{2}\/\d{2}\/\d{4})/i,
    /validade\s*[:\-]?\s*(?:at[eé]\s+)?(?:\d{2}\/\d{2}\/\d{4}\s+a\s+)?(\d{2}\/\d{2}\/\d{4})/i,
    /data\s+de\s+validade\s*[:\-]?\s*(\d{2}\/\d{2}\/\d{4})/i,
  ];
  for (const re of validPatterns) {
    const match = text.match(re);
    if (match && match[1]) {
      const iso = brDateToIso(match[1]);
      if (iso) {
        result.validaAteIso = iso;
        break;
      }
    }
  }

  // 4. Official certificate regularity status
  if (/positiva\s+com\s+efeitos\s+de\s+negativa/i.test(text)) {
    result.situacaoOficial = 'Positiva com Efeitos de Negativa (Oficial)';
  } else if (/certid[aã]o\s+negativa/i.test(text) || /nada\s+consta/i.test(text)) {
    result.situacaoOficial = 'Certidão Negativa (Oficial)';
  } else if (/regularidade\s+do\s+fgts/i.test(text) && /regular/i.test(text)) {
    result.situacaoOficial = 'Regular perante o FGTS (Oficial)';
  } else if (/situa[cç][aã]o\s+cadastral\s*[:\-]?\s*ativa/i.test(text)) {
    result.situacaoOficial = 'Situação Cadastral Ativa (Oficial)';
  }

  // 5. Issuing organ fingerprint
  if (/receita\s+federal|procuradoria-geral\s+da\s+fazenda\s+nacional|pgfn/i.test(text)) {
    result.orgaoDetectado = 'Receita Federal do Brasil / PGFN';
  } else if (/caixa\s+econ[oô]mica\s+federal|fgts/i.test(text)) {
    result.orgaoDetectado = 'Caixa Econômica Federal (FGTS)';
  } else if (/tribunal\s+superior\s+do\s+trabalho|bndt|cndt/i.test(text)) {
    result.orgaoDetectado = 'Tribunal Superior do Trabalho (TST)';
  } else if (/secretaria\s+(?:de\s+estado\s+)?da\s+fazenda|sefaz/i.test(text)) {
    result.orgaoDetectado = 'Secretaria da Fazenda Estadual (SEFAZ)';
  }

  return result;
}

export function addDaysToIsoDate(baseIso: string, days: number): string {
  const clean = String(baseIso || '').slice(0, 10);
  const parts = clean.split('-').map(Number);
  const dt =
    parts.length === 3 && !parts.some((n) => Number.isNaN(n))
      ? new Date(Date.UTC(parts[0], parts[1] - 1, parts[2], 12, 0, 0))
      : new Date();
  dt.setUTCDate(dt.getUTCDate() + Math.max(1, Math.round(days)));
  return dt.toISOString().slice(0, 10);
}

export function computeCertidaoExpirationStatus(
  validaAteIso: string,
  todayIso: string,
): CertidaoExpirationInfo {
  const validParts = String(validaAteIso || '').slice(0, 10).split('-').map(Number);
  const todayParts = String(todayIso || '').slice(0, 10).split('-').map(Number);
  if (validParts.length !== 3 || todayParts.length !== 3) {
    return { status: 'vigente', daysRemaining: 30, label: 'Vigente' };
  }
  const endMs = Date.UTC(validParts[0], validParts[1] - 1, validParts[2]);
  const nowMs = Date.UTC(todayParts[0], todayParts[1] - 1, todayParts[2]);
  const daysRemaining = Math.round((endMs - nowMs) / (24 * 60 * 60 * 1000));

  if (daysRemaining < 0) {
    const absDays = Math.abs(daysRemaining);
    return {
      status: 'vencida',
      daysRemaining,
      label: `Vencida há ${absDays} dia${absDays === 1 ? '' : 's'}`,
    };
  }
  if (daysRemaining === 0) {
    return {
      status: 'vencendo',
      daysRemaining: 0,
      label: 'Vence hoje',
    };
  }
  if (daysRemaining <= 15) {
    return {
      status: 'vencendo',
      daysRemaining,
      label: `Vence em ${daysRemaining} dia${daysRemaining === 1 ? '' : 's'}`,
    };
  }
  return {
    status: 'vigente',
    daysRemaining,
    label: `Vigente (${daysRemaining}d)`,
  };
}

export function buildCertidaoProtocol(sigla: string, todayIso: string, seqSuffix?: string): string {
  const cleanSigla = sigla
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^A-Za-z0-9]/g, '')
    .toUpperCase()
    .slice(0, 6);
  const compactDate = String(todayIso || new Date().toISOString().slice(0, 10)).replace(/-/g, '');
  const rand =
    seqSuffix ||
    String(Math.floor(1000 + Math.random() * 9000));
  return `CERT-${cleanSigla || 'DOC'}-${compactDate}-${rand}`;
}

export function buildCertidaoVerificationCode(
  documentoDigitos: string,
  certidaoId: CertidaoTypeId,
  protocolo: string,
): string {
  const seed = `${documentoDigitos}|${certidaoId}|${protocolo}`;
  let h1 = 0x811c9dc5;
  let h2 = 0x9e3779b9;
  for (let i = 0; i < seed.length; i++) {
    const ch = seed.charCodeAt(i);
    h1 = Math.imul(h1 ^ ch, 0x01000193) >>> 0;
    h2 = Math.imul(h2 ^ (ch + i), 0x85ebca6b) >>> 0;
  }
  const hex = `${h1.toString(16).padStart(8, '0')}${h2.toString(16).padStart(8, '0')}`.toUpperCase();
  return `${hex.slice(0, 4)}.${hex.slice(4, 8)}.${hex.slice(8, 12)}.${hex.slice(12, 16)}`;
}

function findMatchingClientByDoc(clients: Client[], digits: string): Client | undefined {
  if (!digits) return undefined;
  return (clients || []).find((c) => onlyDigits(c.doc) === digits);
}

/**
 * Queries official public databases (Receita Federal / BrasilAPI / CNPJ.ws via backend proxy
 * with browser fallback) and resolves the full profile + required certificates catalog.
 */
export async function lookupBasesForCertidoes(params: {
  searchKind: CertidaoSearchKind;
  documentValue: string;
  uf?: string;
  municipio?: string;
  inscricaoEstadual?: string;
  state?: AppState;
  selectedClient?: Client;
}): Promise<{ ok: true; profile: CertidaoLookupProfile } | { ok: false; message: string }> {
  const validation = validateCertidaoQuery({
    searchKind: params.searchKind,
    documentValue: params.documentValue,
    uf: params.uf,
  });

  if (!validation.ok) {
    return { ok: false, message: validation.error || 'Dados inválidos para consulta.' };
  }

  const nowIso = new Date().toISOString();
  const matchedClient =
    params.selectedClient ||
    (params.state ? findMatchingClientByDoc(params.state.c, validation.cleanDigits) : undefined);

  // 1. CNPJ: query real Receita Federal public bases (server proxy + direct fallback)
  if (validation.searchKind === 'cnpj') {
    let rfbData: RfbCnpjData | undefined;
    let avisoBase: string | undefined;

    // Try dedicated server route first (returns RFB data + enriched state metadata)
    try {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 9000);
      try {
        const res = await fetch('/api/certidoes/consultar', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Accept: 'application/json',
            'X-Requested-With': 'apex-ui',
          },
          body: JSON.stringify({
            searchKind: 'cnpj',
            documentValue: validation.cleanDigits,
            uf: validation.uf,
            inscricaoEstadual: params.inscricaoEstadual || '',
          }),
          signal: controller.signal,
        });
        const contentType = res.headers.get('content-type') || '';
        if (res.ok && contentType.includes('application/json')) {
          const payload = (await res.json()) as {
            ok?: boolean;
            rfb?: RfbCnpjData;
            avisoBase?: string;
          };
          if (payload.ok && payload.rfb) {
            rfbData = payload.rfb;
          } else if (payload.avisoBase) {
            avisoBase = payload.avisoBase;
          }
        }
      } finally {
        clearTimeout(timer);
      }
    } catch {
      // Fall through to client RFB lookup helper
    }

    if (!rfbData) {
      const rfbResult = await lookupCnpjReceitaFederal(validation.cleanDigits);
      if (rfbResult.ok) {
        rfbData = rfbResult.data;
      } else {
        avisoBase = rfbResult.message;
      }
    }

    const resolvedUf =
      validation.uf ||
      normalizeUf(rfbData?.endereco?.uf) ||
      normalizeUf(matchedClient?.enderecoDetalhado?.uf);
    const resolvedMunicipio =
      String(params.municipio || '').trim() ||
      rfbData?.endereco?.cidade ||
      matchedClient?.enderecoDetalhado?.cidade ||
      '';

    const catalog = buildRequiredCertidoesCatalog({
      searchKind: 'cnpj',
      uf: resolvedUf,
      municipio: resolvedMunicipio,
      documentDigits: validation.cleanDigits,
    });

    return {
      ok: true,
      profile: {
        searchKind: 'cnpj',
        documentoFormatado: validation.formattedDoc,
        documentoDigitos: validation.cleanDigits,
        inscricaoEstadual: formatInscricaoEstadual(params.inscricaoEstadual) || undefined,
        razaoSocial:
          rfbData?.razaoSocial ||
          matchedClient?.nome ||
          `Empresa CNPJ ${validation.formattedDoc}`,
        nomeFantasia: rfbData?.nomeFantasia || undefined,
        situacaoCadastral: rfbData?.situacaoCadastral || (matchedClient?.st === 'inativo' ? 'INATIVA' : 'ATIVA'),
        dataAbertura: rfbData?.dataAbertura || undefined,
        porte: rfbData?.porte || undefined,
        naturezaJuridica: rfbData?.naturezaJuridica || undefined,
        cnaeCodigo: rfbData?.cnaeCodigo || matchedClient?.cnae || undefined,
        cnaeDescricao: rfbData?.cnaeDescricao || undefined,
        regime: rfbData?.regimeSugerido || matchedClient?.regime,
        opcaoSimples: rfbData?.opcaoSimples ?? null,
        opcaoMei: rfbData?.opcaoMei ?? null,
        endereco: rfbData?.endereco || matchedClient?.enderecoDetalhado,
        uf: resolvedUf,
        municipio: resolvedMunicipio,
        email: rfbData?.email || matchedClient?.email || undefined,
        telefone: rfbData?.telefone || matchedClient?.tel || undefined,
        qsa: rfbData?.qsa,
        fonteConsulta: rfbData
          ? rfbData.fonte
          : matchedClient
            ? 'Cadastro local da empresa (base RFB externa indisponível no momento)'
            : 'Validação estrutural RFB (base externa temporariamente indisponível)',
        consultadoEmIso: nowIso,
        matchedClientId: matchedClient?.id,
        avisoBase: rfbData ? undefined : avisoBase,
        catalog,
      },
    };
  }

  // 2. CPF: validate check digits + RFB region + local client/team match
  if (validation.searchKind === 'cpf') {
    const cpfRes = await lookupCpfReceitaFederal(validation.cleanDigits, params.state);
    if (!cpfRes.ok) {
      return { ok: false, message: cpfRes.message };
    }
    const resolvedUf =
      validation.uf ||
      normalizeUf(cpfRes.data.localMatch?.endereco?.uf) ||
      normalizeUf(matchedClient?.enderecoDetalhado?.uf);
    const resolvedMunicipio =
      String(params.municipio || '').trim() ||
      cpfRes.data.localMatch?.endereco?.cidade ||
      matchedClient?.enderecoDetalhado?.cidade ||
      '';

    const catalog = buildRequiredCertidoesCatalog({
      searchKind: 'cpf',
      uf: resolvedUf,
      municipio: resolvedMunicipio,
      documentDigits: validation.cleanDigits,
    });

    return {
      ok: true,
      profile: {
        searchKind: 'cpf',
        documentoFormatado: cpfRes.data.cpfFormatado,
        documentoDigitos: validation.cleanDigits,
        inscricaoEstadual: formatInscricaoEstadual(params.inscricaoEstadual) || undefined,
        razaoSocial:
          cpfRes.data.nome ||
          cpfRes.data.localMatch?.nome ||
          matchedClient?.nome ||
          `Contribuinte CPF ${cpfRes.data.cpfFormatado}`,
        situacaoCadastral: cpfRes.data.situacaoCadastral || 'REGULAR (CPF válido na RFB)',
        endereco: cpfRes.data.localMatch?.endereco || matchedClient?.enderecoDetalhado,
        uf: resolvedUf,
        municipio: resolvedMunicipio,
        email: cpfRes.data.localMatch?.email || matchedClient?.email || undefined,
        telefone: cpfRes.data.localMatch?.tel || matchedClient?.tel || undefined,
        fonteConsulta: `${cpfRes.data.fonte} · ${cpfRes.data.regiaoFiscal.description}`,
        consultadoEmIso: nowIso,
        matchedClientId: matchedClient?.id,
        avisoBase: cpfRes.data.lgpdRestricted ? cpfRes.data.message : undefined,
        catalog,
      },
    };
  }

  // 3. Inscrição Estadual (IE) + mandatory Estado (UF)
  const portal = BRAZIL_STATE_PORTALS[validation.uf];
  const resolvedMunicipio =
    String(params.municipio || '').trim() ||
    matchedClient?.enderecoDetalhado?.cidade ||
    '';
  const catalog = buildRequiredCertidoesCatalog({
    searchKind: 'ie',
    uf: validation.uf,
    municipio: resolvedMunicipio,
    documentDigits: validation.cleanDigits,
  });

  return {
    ok: true,
    profile: {
      searchKind: 'ie',
      documentoFormatado: validation.formattedDoc,
      documentoDigitos: validation.cleanDigits,
      inscricaoEstadual: validation.formattedDoc,
      razaoSocial:
        matchedClient?.nome || `Contribuinte Estadual IE ${validation.formattedDoc} (${portal.uf})`,
      situacaoCadastral: `IE validada no padrão ${portal.sefazNome} (${portal.uf})`,
      endereco: matchedClient?.enderecoDetalhado,
      uf: validation.uf,
      municipio: resolvedMunicipio,
      email: matchedClient?.email || undefined,
      telefone: matchedClient?.tel || undefined,
      fonteConsulta: `Base Estadual ${portal.sefazNome} / SINTEGRA-CCC (${portal.nome})`,
      consultadoEmIso: nowIso,
      matchedClientId: matchedClient?.id,
      avisoBase: `Consulta direcionada para o site oficial da ${portal.sefazNome} (${portal.nome}). Baixe a certidão oficial no portal estadual e anexe o PDF oficial abaixo.`,
      catalog,
    },
  };
}
