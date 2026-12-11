import type {
  AccountantPortalCategory,
  AccountantPortalLink,
  Client,
} from '../types/apex.js';

export interface PortalCategoryMeta {
  id: AccountantPortalCategory;
  label: string;
  shortLabel: string;
}

export const PORTAL_CATEGORY_META: PortalCategoryMeta[] = [
  { id: 'receita_ecac', label: 'Receita Federal & e-CAC', shortLabel: 'Receita & e-CAC' },
  { id: 'trabalhista_dp', label: 'Trabalhista & Previdência (DP)', shortLabel: 'Trabalhista & DP' },
  { id: 'fiscal_sped', label: 'Fiscal, SPED & Notas Eletrônicas', shortLabel: 'Fiscal & SPED' },
  { id: 'societario_redesim', label: 'Societário, REDESIM & Licitações', shortLabel: 'Societário' },
  { id: 'conselhos_indices', label: 'Conselhos, Legislação & Índices', shortLabel: 'Conselhos & Índices' },
  { id: 'personalizados', label: 'Links do Escritório', shortLabel: 'Meus Links' },
];

export const ACCOUNTANT_PORTALS_CATALOG: AccountantPortalLink[] = [
  // 1. Receita Federal & e-CAC
  {
    id: 'rfb_ecac',
    sigla: 'e-CAC',
    nome: 'Portal e-CAC — Receita Federal',
    orgao: 'Receita Federal do Brasil',
    categoria: 'receita_ecac',
    url: 'https://cav.receita.fazenda.gov.br/autenticacao/login',
    descricao: 'Situação fiscal, caixa postal, DCTFWeb, PER/DCOMP Web, procurações e parcelamentos federais.',
    exigeCertificado: true,
  },
  {
    id: 'rfb_simples',
    sigla: 'PGDAS-D',
    nome: 'Portal do Simples Nacional (PGDAS-D / DEFIS)',
    orgao: 'Receita Federal / CGSN',
    categoria: 'receita_ecac',
    url: 'https://www8.receita.fazenda.gov.br/SimplesNacional/',
    descricao: 'Apuração mensal do DAS, DEFIS anual, parcelamentos, consulta de optantes e exclusões.',
    exigeCertificado: true,
  },
  {
    id: 'rfb_pgmei',
    sigla: 'PGMEI',
    nome: 'PGMEI & DASN-SIMEI (Microempreendedor)',
    orgao: 'Receita Federal do Brasil',
    categoria: 'receita_ecac',
    url: 'https://www8.receita.fazenda.gov.br/SimplesNacional/Aplicacoes/ATSPO/pgmei.app/Identificacao',
    descricao: 'Emissão mensal do DAS-MEI, consulta de pendências e entrega da declaração anual DASN-SIMEI.',
  },
  {
    id: 'pgfn_regularize',
    sigla: 'REGULARIZE',
    nome: 'Portal REGULARIZE — Dívida Ativa (PGFN)',
    orgao: 'Procuradoria-Geral da Fazenda Nacional',
    categoria: 'receita_ecac',
    url: 'https://www.regularize.pgfn.gov.br/',
    descricao: 'Consulta de inscrições em Dívida Ativa da União, transações tributárias, parcelamentos e emissão de DARF.',
    exigeCertificado: true,
  },
  {
    id: 'rfb_sicalc',
    sigla: 'Sicalc Web',
    nome: 'Sicalc Web — Cálculo e Emissão de DARF',
    orgao: 'Receita Federal do Brasil',
    categoria: 'receita_ecac',
    url: 'https://sicalc.receita.economia.gov.br/sicalc/principal',
    descricao: 'Cálculo oficial de acréscimos legais (multa e juros SELIC) e geração de DARF com código de barras.',
  },
  {
    id: 'rfb_cnpj',
    sigla: 'Cartão CNPJ',
    nome: 'Comprovante de Inscrição e Situação Cadastral CNPJ',
    orgao: 'Receita Federal do Brasil',
    categoria: 'receita_ecac',
    url: 'https://solucoes.receita.fazenda.gov.br/Servicos/cnpjreva/Cnpjreva_Solicitacao.asp',
    descricao: 'Emissão oficial do Cartão CNPJ e consulta ao Quadro de Sócios e Administradores (QSA).',
  },
  {
    id: 'rfb_carne_leao',
    sigla: 'IRPF / CL',
    nome: 'Meu Imposto de Renda & Carnê-Leão Web',
    orgao: 'Receita Federal do Brasil',
    categoria: 'receita_ecac',
    url: 'https://www.gov.br/receitafederal/pt-br/assuntos/meu-imposto-de-renda',
    descricao: 'Escrituração do Carnê-Leão, consulta de malha fina, restituição e declaração pré-preenchida.',
  },

  // 2. Trabalhista & Previdência (DP)
  {
    id: 'dp_esocial',
    sigla: 'eSocial',
    nome: 'Portal eSocial Web (Empresas e Doméstico)',
    orgao: 'Governo Federal / MTE / RFB',
    categoria: 'trabalhista_dp',
    url: 'https://login.esocial.gov.br/login.aspx',
    descricao: 'Eventos periódicos e não periódicos de folha, admissões, desligamentos, SST e fechamento mensal.',
    exigeCertificado: true,
  },
  {
    id: 'dp_fgts_digital',
    sigla: 'FGTS Digital',
    nome: 'FGTS Digital — Emissão de Guias GFD (PIX)',
    orgao: 'Ministério do Trabalho e Emprego',
    categoria: 'trabalhista_dp',
    url: 'https://fgtsdigital.sistema.gov.br/portal/login',
    descricao: 'Geração de guias mensais e rescisórias do FGTS via PIX, histórico de remunerações e procurações.',
    exigeCertificado: true,
  },
  {
    id: 'dp_conectividade',
    sigla: 'CNS ICP v2',
    nome: 'Conectividade Social ICP v2 — Caixa',
    orgao: 'Caixa Econômica Federal',
    categoria: 'trabalhista_dp',
    url: 'https://conectividadesocialv2.caixa.gov.br/sicns/',
    descricao: 'Extrato para fins rescisórios, comunicação de movimentação de trabalhador e serviços históricos de FGTS.',
    exigeCertificado: true,
  },
  {
    id: 'dp_det',
    sigla: 'DET',
    nome: 'DET — Domicílio Eletrônico Trabalhista',
    orgao: 'Ministério do Trabalho e Emprego',
    categoria: 'trabalhista_dp',
    url: 'https://det.sit.trabalho.gov.br/',
    descricao: 'Caixa postal oficial de notificações da Inspeção do Trabalho, cadastro de contatos e prazos administrativos.',
    exigeCertificado: true,
  },
  {
    id: 'dp_empregador_web',
    sigla: 'Empregador Web',
    nome: 'Empregador Web — Seguro-Desemprego',
    orgao: 'Ministério do Trabalho e Emprego',
    categoria: 'trabalhista_dp',
    url: 'https://sd.mte.gov.br/sdweb/empregadorweb/index.jsf',
    descricao: 'Requerimento eletrônico de Seguro-Desemprego individual ou em lote para desligamentos sem justa causa.',
    exigeCertificado: true,
  },
  {
    id: 'dp_meu_inss',
    sigla: 'Meu INSS',
    nome: 'Meu INSS — CNIS, Benefícios e GPS',
    orgao: 'INSS / Previdência Social',
    categoria: 'trabalhista_dp',
    url: 'https://meu.inss.gov.br/',
    descricao: 'Consulta de CNIS, benefícios por incapacidade (B31/B91), CAT e simulação previdenciária.',
  },

  // 3. Fiscal, SPED & Notas Eletrônicas
  {
    id: 'fiscal_nfe',
    sigla: 'Portal NF-e',
    nome: 'Portal Nacional da NF-e (Modelo 55)',
    orgao: 'SEFAZ / ENCAT',
    categoria: 'fiscal_sped',
    url: 'https://www.nfe.fazenda.gov.br/portal/principal.aspx',
    descricao: 'Consulta por chave de acesso, disponibilidade de webservices estaduais, notas técnicas e schemas XML.',
  },
  {
    id: 'fiscal_nfse_nacional',
    sigla: 'NFS-e Nacional',
    nome: 'Portal Nacional da NFS-e (Padrão Nacional)',
    orgao: 'Receita Federal / Municípios',
    categoria: 'fiscal_sped',
    url: 'https://www.nfse.gov.br/EmissorNacional/Login',
    descricao: 'Emissão e consulta de Nota Fiscal de Serviços Eletrônica padrão nacional (MEI e municípios conveniados).',
  },
  {
    id: 'fiscal_sped',
    sigla: 'SPED',
    nome: 'Portal SPED — ECD, ECF, EFD-ICMS, Reinf e Contribuições',
    orgao: 'Receita Federal do Brasil',
    categoria: 'fiscal_sped',
    url: 'http://sped.rfb.gov.br/'.replace('http://', 'https://'),
    descricao: 'Download de programas validadores (PVA), manuais práticos, tabelas dinâmicas e guias de escrituração.',
  },
  {
    id: 'fiscal_ccc',
    sigla: 'CCC / SINTEGRA',
    nome: 'Cadastro Centralizado de Contribuintes (CCC / SVRS)',
    orgao: 'SEFAZ Virtual RS / CONFAZ',
    categoria: 'fiscal_sped',
    url: 'https://dfe-portal.svrs.rs.gov.br/NFE/CCC',
    descricao: 'Consulta nacional de Inscrição Estadual habilitada para emissão de NF-e, NFC-e e CT-e em todas as UFs.',
  },
  {
    id: 'fiscal_cte',
    sigla: 'Portal CT-e',
    nome: 'Portal Nacional CT-e e MDF-e',
    orgao: 'SEFAZ / ENCAT',
    categoria: 'fiscal_sped',
    url: 'https://www.cte.fazenda.gov.br/portal/',
    descricao: 'Consulta de Conhecimento de Transporte Eletrônico, tabelas CFOP/CST e notas técnicas de transporte.',
  },
  {
    id: 'fiscal_confaz',
    sigla: 'CONFAZ',
    nome: 'CONFAZ — Convênios, Protocolos ICMS e DIFAL',
    orgao: 'Conselho Nacional de Política Fazendária',
    categoria: 'fiscal_sped',
    url: 'https://www.confaz.fazenda.gov.br/',
    descricao: 'Legislação interestadual de ICMS, substituição tributária (CEST), convênios e portal DIFAL.',
  },

  // 4. Societário, REDESIM & Licitações
  {
    id: 'soc_redesim',
    sigla: 'REDESIM',
    nome: 'Portal Empresas & Negócios (REDESIM / Coletor DBE)',
    orgao: 'Governo Federal / DREI',
    categoria: 'societario_redesim',
    url: 'https://www.gov.br/empresas-e-negocios/pt-br/redesim',
    descricao: 'Consulta de viabilidade, preenchimento do DBE, abertura, alteração contratual e baixa de empresas.',
  },
  {
    id: 'soc_cnae',
    sigla: 'CONCLA CNAE',
    nome: 'Consulta Oficial CNAE 2.3 — IBGE',
    orgao: 'IBGE / CONCLA',
    categoria: 'societario_redesim',
    url: 'https://concla.ibge.gov.br/busca-online-cnae.html',
    descricao: 'Pesquisa de códigos de atividades econômicas, notas explicativas e compreensões para contratos sociais.',
  },
  {
    id: 'soc_drei',
    sigla: 'DREI',
    nome: 'DREI — Manuais de Registro Empresarial e Juntas',
    orgao: 'Ministério do Desenvolvimento (MDIC)',
    categoria: 'societario_redesim',
    url: 'https://www.gov.br/empresas-e-negocios/pt-br/drei',
    descricao: 'Instruções normativas vigentes para LTDA, SLU, S/A, Empresário Individual e modelos padronizados.',
  },
  {
    id: 'soc_pncp',
    sigla: 'PNCP',
    nome: 'Portal Nacional de Contratações Públicas (Licitações)',
    orgao: 'Governo Federal',
    categoria: 'societario_redesim',
    url: 'https://pncp.gov.br/app/editais',
    descricao: 'Editais de licitação pública (Lei 14.133/2021) e conferência de requisitos de habilitação fiscal.',
  },
  {
    id: 'soc_inpi',
    sigla: 'INPI',
    nome: 'INPI — Busca e Registro de Marcas',
    orgao: 'Instituto Nacional da Propriedade Industrial',
    categoria: 'societario_redesim',
    url: 'https://busca.inpi.gov.br/pePI/',
    descricao: 'Verificação prévia de anterioridade de nome fantasia e registro de marcas empresariais.',
  },

  // 5. Conselhos, Legislação & Índices
  {
    id: 'norm_cfc',
    sigla: 'CFC / NBC',
    nome: 'Conselho Federal de Contabilidade (Normas Brasileiras)',
    orgao: 'CFC',
    categoria: 'conselhos_indices',
    url: 'https://cfc.org.br/tecnica/normas-brasileiras-de-contabilidade/',
    descricao: 'NBC TG, ITG 1000, NBC PG, DECORE eletrônico e educação profissional continuada (EPC).',
  },
  {
    id: 'norm_bcb_selic',
    sigla: 'SELIC / BCB',
    nome: 'Banco Central — Taxa SELIC, PTAX e Calculadora do Cidadão',
    orgao: 'Banco Central do Brasil',
    categoria: 'conselhos_indices',
    url: 'https://www.bcb.gov.br/estabilidadefinanceira/selicdadosdiarios',
    descricao: 'Histórico oficial da taxa SELIC, câmbio PTAX para fechamento contábil e correção monetária.',
  },
  {
    id: 'norm_planalto',
    sigla: 'Legislação',
    nome: 'Portal da Legislação Federal (Leis Complementares e Decretos)',
    orgao: 'Presidência da República',
    categoria: 'conselhos_indices',
    url: 'https://www4.planalto.gov.br/legislacao/',
    descricao: 'Consulta atualizada da LC 123/2006 (Simples), CLT, Código Civil, CTN e Reforma Tributária (EC 132).',
  },
  {
    id: 'norm_ibge_ipca',
    sigla: 'IPCA / INPC',
    nome: 'IBGE — Índices Oficiais de Inflação (IPCA / INPC)',
    orgao: 'IBGE',
    categoria: 'conselhos_indices',
    url: 'https://www.ibge.gov.br/indicadores',
    descricao: 'Índices oficiais usados em reajustes de contratos, dissídios coletivos e correções financeiras.',
  },
];

export function isValidCustomPortalUrl(rawUrl: string): { ok: boolean; normalizedUrl: string; error?: string } {
  const trimmed = String(rawUrl || '').trim();
  if (!trimmed) {
    return { ok: false, normalizedUrl: '', error: 'Informe o endereço do site (URL).' };
  }
  const withScheme = /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
  try {
    const parsed = new URL(withScheme);
    if (parsed.protocol !== 'https:') {
      return {
        ok: false,
        normalizedUrl: '',
        error: 'Por segurança, informe apenas endereços seguros iniciados por https://.',
      };
    }
    const host = parsed.hostname.toLowerCase();
    if (!host.includes('.') || host === 'localhost') {
      return {
        ok: false,
        normalizedUrl: '',
        error: 'Informe um domínio válido (ex.: https://www.fazenda.sp.gov.br).',
      };
    }
    return { ok: true, normalizedUrl: parsed.toString() };
  } catch {
    return {
      ok: false,
      normalizedUrl: '',
      error: 'Endereço de site inválido. Exemplo: https://www.gov.br/receitafederal',
    };
  }
}

export function filterAccountantPortals(params: {
  allPortals: AccountantPortalLink[];
  favoriteIds: string[];
  category: AccountantPortalCategory | 'todos' | 'favoritos';
  search: string;
}): AccountantPortalLink[] {
  const favSet = new Set(params.favoriteIds);
  const q = params.search.trim().toLowerCase();

  return params.allPortals
    .filter((portal) => {
      if (params.category === 'favoritos') {
        if (!favSet.has(portal.id)) return false;
      } else if (params.category !== 'todos' && portal.categoria !== params.category) {
        return false;
      }

      if (!q) return true;
      const haystack = [portal.sigla, portal.nome, portal.orgao, portal.descricao, portal.url]
        .join(' ')
        .toLowerCase();
      return haystack.includes(q);
    })
    .sort((a, b) => {
      const aFav = favSet.has(a.id) ? 1 : 0;
      const bFav = favSet.has(b.id) ? 1 : 0;
      if (aFav !== bFav) return bFav - aFav;
      const aCustom = a.isCustom ? 1 : 0;
      const bCustom = b.isCustom ? 1 : 0;
      if (aCustom !== bCustom) return bCustom - aCustom;
      return 0;
    });
}

// ============================================================================
// 2. PURE ACCOUNTING CALCULATORS (Simples Nacional, Guia em Atraso, Pró-Labore)
// ============================================================================

export type SimplesAnexoId = 'I' | 'II' | 'III' | 'IV' | 'V';

interface SimplesBracket {
  faixa: number;
  limite: number;
  aliquotaNominal: number; // %
  parcelaDeduzir: number; // R$
}

export const SIMPLES_TABLES: Record<SimplesAnexoId, { label: string; brackets: SimplesBracket[] }> = {
  I: {
    label: 'Anexo I — Comércio',
    brackets: [
      { faixa: 1, limite: 180000, aliquotaNominal: 4.0, parcelaDeduzir: 0 },
      { faixa: 2, limite: 360000, aliquotaNominal: 7.3, parcelaDeduzir: 5940 },
      { faixa: 3, limite: 720000, aliquotaNominal: 9.5, parcelaDeduzir: 13860 },
      { faixa: 4, limite: 1800000, aliquotaNominal: 10.7, parcelaDeduzir: 22500 },
      { faixa: 5, limite: 3600000, aliquotaNominal: 14.3, parcelaDeduzir: 87300 },
      { faixa: 6, limite: 4800000, aliquotaNominal: 19.0, parcelaDeduzir: 378000 },
    ],
  },
  II: {
    label: 'Anexo II — Indústria',
    brackets: [
      { faixa: 1, limite: 180000, aliquotaNominal: 4.5, parcelaDeduzir: 0 },
      { faixa: 2, limite: 360000, aliquotaNominal: 7.8, parcelaDeduzir: 5940 },
      { faixa: 3, limite: 720000, aliquotaNominal: 10.0, parcelaDeduzir: 13860 },
      { faixa: 4, limite: 1800000, aliquotaNominal: 11.2, parcelaDeduzir: 22500 },
      { faixa: 5, limite: 3600000, aliquotaNominal: 14.7, parcelaDeduzir: 85500 },
      { faixa: 6, limite: 4800000, aliquotaNominal: 30.0, parcelaDeduzir: 720000 },
    ],
  },
  III: {
    label: 'Anexo III — Serviços (ou Fator R ≥ 28%)',
    brackets: [
      { faixa: 1, limite: 180000, aliquotaNominal: 6.0, parcelaDeduzir: 0 },
      { faixa: 2, limite: 360000, aliquotaNominal: 11.2, parcelaDeduzir: 9360 },
      { faixa: 3, limite: 720000, aliquotaNominal: 13.5, parcelaDeduzir: 17640 },
      { faixa: 4, limite: 1800000, aliquotaNominal: 16.0, parcelaDeduzir: 35640 },
      { faixa: 5, limite: 3600000, aliquotaNominal: 21.0, parcelaDeduzir: 125640 },
      { faixa: 6, limite: 4800000, aliquotaNominal: 33.0, parcelaDeduzir: 648000 },
    ],
  },
  IV: {
    label: 'Anexo IV — Serviços (CPP fora do DAS)',
    brackets: [
      { faixa: 1, limite: 180000, aliquotaNominal: 4.5, parcelaDeduzir: 0 },
      { faixa: 2, limite: 360000, aliquotaNominal: 9.0, parcelaDeduzir: 8100 },
      { faixa: 3, limite: 720000, aliquotaNominal: 10.2, parcelaDeduzir: 12420 },
      { faixa: 4, limite: 1800000, aliquotaNominal: 14.0, parcelaDeduzir: 39780 },
      { faixa: 5, limite: 3600000, aliquotaNominal: 22.0, parcelaDeduzir: 183780 },
      { faixa: 6, limite: 4800000, aliquotaNominal: 33.0, parcelaDeduzir: 828000 },
    ],
  },
  V: {
    label: 'Anexo V — Serviços Intelectuais (Fator R < 28%)',
    brackets: [
      { faixa: 1, limite: 180000, aliquotaNominal: 15.5, parcelaDeduzir: 0 },
      { faixa: 2, limite: 360000, aliquotaNominal: 18.0, parcelaDeduzir: 4500 },
      { faixa: 3, limite: 720000, aliquotaNominal: 19.5, parcelaDeduzir: 9900 },
      { faixa: 4, limite: 1800000, aliquotaNominal: 20.5, parcelaDeduzir: 17100 },
      { faixa: 5, limite: 3600000, aliquotaNominal: 23.0, parcelaDeduzir: 62100 },
      { faixa: 6, limite: 4800000, aliquotaNominal: 30.5, parcelaDeduzir: 540000 },
    ],
  },
};

export interface SimplesCalculationResult {
  anexoAplicado: SimplesAnexoId;
  faixa: number;
  aliquotaNominal: number;
  parcelaDeduzir: number;
  aliquotaEfetiva: number;
  dasEstimado: number;
  fatorRPercent: number | null;
  enquadradoFatorR: boolean;
  excedeSublimiteIcmsIss: boolean;
  excedeTetoSimples: boolean;
}

export function calculateSimplesNacional(params: {
  rbt12: number;
  faturamentoMes: number;
  anexo: SimplesAnexoId;
  folha12Meses?: number;
}): SimplesCalculationResult {
  const rbt12 = Math.max(0, Number(params.rbt12) || 0);
  const faturamentoMes = Math.max(0, Number(params.faturamentoMes) || 0);
  const folha12 = Math.max(0, Number(params.folha12Meses) || 0);

  let fatorRPercent: number | null = null;
  let enquadradoFatorR = false;
  let anexoAplicado: SimplesAnexoId = params.anexo;

  if ((params.anexo === 'V' || params.anexo === 'III') && folha12 > 0 && rbt12 > 0) {
    fatorRPercent = Number(((folha12 / rbt12) * 100).toFixed(2));
    enquadradoFatorR = fatorRPercent >= 28;
    if (params.anexo === 'V' && enquadradoFatorR) {
      anexoAplicado = 'III';
    }
  }

  const table = SIMPLES_TABLES[anexoAplicado].brackets;
  const bracket = table.find((b) => rbt12 <= b.limite) || table[table.length - 1];

  let aliquotaEfetiva = bracket.aliquotaNominal;
  if (rbt12 > 0) {
    const rawRate = ((rbt12 * (bracket.aliquotaNominal / 100) - bracket.parcelaDeduzir) / rbt12) * 100;
    aliquotaEfetiva = Math.max(0, Number(rawRate.toFixed(4)));
  }

  const dasEstimado = Number(((faturamentoMes * aliquotaEfetiva) / 100).toFixed(2));

  return {
    anexoAplicado,
    faixa: bracket.faixa,
    aliquotaNominal: bracket.aliquotaNominal,
    parcelaDeduzir: bracket.parcelaDeduzir,
    aliquotaEfetiva: Number(aliquotaEfetiva.toFixed(2)),
    dasEstimado,
    fatorRPercent,
    enquadradoFatorR,
    excedeSublimiteIcmsIss: rbt12 > 3600000,
    excedeTetoSimples: rbt12 > 4800000,
  };
}

export interface LateTaxGuideResult {
  diasAtraso: number;
  principal: number;
  multaPercent: number;
  multaValor: number;
  jurosPercent: number;
  jurosValor: number;
  totalAtualizado: number;
}

/**
 * Official Receita Federal / DARF / DAS delay calculation:
 * - Multa de mora: 0.33% per calendar day of delay, capped at 20%.
 * - Juros SELIC: cumulative SELIC percentage for full months + 1% in payment month (or user-provided %).
 */
export function calculateLateTaxGuide(params: {
  valorPrincipal: number;
  dataVencimentoIso: string;
  dataPagamentoIso: string;
  selicAcumuladaPercent?: number;
}): LateTaxGuideResult {
  const principal = Math.max(0, Number(params.valorPrincipal) || 0);
  const dueParts = String(params.dataVencimentoIso || '').slice(0, 10).split('-').map(Number);
  const payParts = String(params.dataPagamentoIso || '').slice(0, 10).split('-').map(Number);

  let diasAtraso = 0;
  let sameMonth = true;
  if (dueParts.length === 3 && payParts.length === 3 && !dueParts.some(Number.isNaN) && !payParts.some(Number.isNaN)) {
    const dueMs = Date.UTC(dueParts[0], dueParts[1] - 1, dueParts[2]);
    const payMs = Date.UTC(payParts[0], payParts[1] - 1, payParts[2]);
    diasAtraso = Math.max(0, Math.round((payMs - dueMs) / (24 * 60 * 60 * 1000)));
    sameMonth = dueParts[0] === payParts[0] && dueParts[1] === payParts[1];
  }

  if (diasAtraso === 0 || principal === 0) {
    return {
      diasAtraso: 0,
      principal: Number(principal.toFixed(2)),
      multaPercent: 0,
      multaValor: 0,
      jurosPercent: 0,
      jurosValor: 0,
      totalAtualizado: Number(principal.toFixed(2)),
    };
  }

  const multaPercent = Math.min(20, Number((diasAtraso * 0.33).toFixed(2)));
  const multaValor = Number(((principal * multaPercent) / 100).toFixed(2));

  // If paid in a subsequent month, RFB charges accumulated SELIC + 1% for payment month
  const providedSelic = Math.max(0, Number(params.selicAcumuladaPercent) || 0);
  const jurosPercent = sameMonth ? 0 : Number((providedSelic + 1).toFixed(2));
  const jurosValor = Number(((principal * jurosPercent) / 100).toFixed(2));
  const totalAtualizado = Number((principal + multaValor + jurosValor).toFixed(2));

  return {
    diasAtraso,
    principal: Number(principal.toFixed(2)),
    multaPercent,
    multaValor,
    jurosPercent,
    jurosValor,
    totalAtualizado,
  };
}

export interface ProLaboreCalculationResult {
  bruto: number;
  inssRetido: number;
  baseIrrf: number;
  metodoIrrf: 'simplificado' | 'legal';
  irrfRetido: number;
  liquidoSocio: number;
  cppPatronal: number;
  custoTotalEmpresa: number;
}

const INSS_TETO_2025_2026 = 8157.41;
const IRRF_DEDUCAO_DEPENDENTE = 189.59;
const IRRF_DESCONTO_SIMPLIFICADO = 607.2;

function computeMonthlyIrrfFromBase(base: number): number {
  if (base <= 2428.8) return 0;
  if (base <= 2826.65) return Math.max(0, base * 0.075 - 182.16);
  if (base <= 3751.05) return Math.max(0, base * 0.15 - 394.16);
  if (base <= 4664.68) return Math.max(0, base * 0.225 - 675.49);
  return Math.max(0, base * 0.275 - 908.73);
}

export function calculateProLabore(params: {
  valorBruto: number;
  dependentes?: number;
  incideCppPatronal20?: boolean;
}): ProLaboreCalculationResult {
  const bruto = Math.max(0, Number(params.valorBruto) || 0);
  const dependentes = Math.max(0, Math.floor(Number(params.dependentes) || 0));

  const baseInss = Math.min(bruto, INSS_TETO_2025_2026);
  const inssRetido = Number((baseInss * 0.11).toFixed(2));

  const deducoesLegais = inssRetido + dependentes * IRRF_DEDUCAO_DEPENDENTE;
  const usarSimplificado = IRRF_DESCONTO_SIMPLIFICADO > deducoesLegais;
  const baseIrrf = Math.max(0, Number((bruto - (usarSimplificado ? IRRF_DESCONTO_SIMPLIFICADO : deducoesLegais)).toFixed(2)));
  const irrfRetido = Number(computeMonthlyIrrfFromBase(baseIrrf).toFixed(2));

  const liquidoSocio = Number(Math.max(0, bruto - inssRetido - irrfRetido).toFixed(2));
  const cppPatronal = params.incideCppPatronal20 ? Number((bruto * 0.2).toFixed(2)) : 0;
  const custoTotalEmpresa = Number((bruto + cppPatronal).toFixed(2));

  return {
    bruto: Number(bruto.toFixed(2)),
    inssRetido,
    baseIrrf,
    metodoIrrf: usarSimplificado ? 'simplificado' : 'legal',
    irrfRetido,
    liquidoSocio,
    cppPatronal,
    custoTotalEmpresa,
  };
}

// ============================================================================
// 3. ACCOUNTING DECLARATIONS & DOCUMENT TEMPLATES
// ============================================================================

export type AccountingDeclarationId =
  | 'faturamento_12m'
  | 'rendimentos_socio'
  | 'procuracao_contabil'
  | 'carta_responsabilidade'
  | 'enquadramento_me_epp'
  | 'termo_entrega_docs';

export interface AccountingDeclarationTemplateMeta {
  id: AccountingDeclarationId;
  titulo: string;
  categoria: 'Financeiro / Bancos' | 'Societário / Legal' | 'Compliance / CFC' | 'Atendimento';
  resumo: string;
  assinaturaSugerida: string;
}

export const ACCOUNTING_DECLARATION_TEMPLATES: AccountingDeclarationTemplateMeta[] = [
  {
    id: 'faturamento_12m',
    titulo: 'Declaração de Faturamento (Últimos 12 Meses)',
    categoria: 'Financeiro / Bancos',
    resumo: 'Exigida por bancos, cooperativas de crédito, fornecedores e locadores para comprovação de receita bruta.',
    assinaturaSugerida: 'Contador Responsável (CRC) + Representante Legal',
  },
  {
    id: 'rendimentos_socio',
    titulo: 'Declaração de Rendimentos de Sócio (Pró-Labore / Lucros)',
    categoria: 'Financeiro / Bancos',
    resumo: 'Declaração formal de retiradas mensais (pró-labore e/ou distribuição de lucros escriturada).',
    assinaturaSugerida: 'Contador Responsável (CRC)',
  },
  {
    id: 'procuracao_contabil',
    titulo: 'Procuração Contábil e Outorga de Poderes Fiscais',
    categoria: 'Societário / Legal',
    resumo: 'Autoriza o escritório a representar a empresa junto à RFB, SEFAZ, Prefeituras, Juntas e órgãos trabalhistas.',
    assinaturaSugerida: 'Representante Legal da Outorgante',
  },
  {
    id: 'carta_responsabilidade',
    titulo: 'Carta de Responsabilidade da Administração (NBC / CFC)',
    categoria: 'Compliance / CFC',
    resumo: 'Obrigatória no encerramento do exercício contábil conforme ITG 1000 / NBC TG para resguardo técnico.',
    assinaturaSugerida: 'Administrador / Sócio Titular',
  },
  {
    id: 'enquadramento_me_epp',
    titulo: 'Declaração de Enquadramento ME / EPP / Simples Nacional',
    categoria: 'Societário / Legal',
    resumo: 'Utilizada em editais de licitação (LC 123/2006) e homologação cadastral de fornecedores.',
    assinaturaSugerida: 'Representante Legal + Contador (CRC)',
  },
  {
    id: 'termo_entrega_docs',
    titulo: 'Termo de Entrega e Protocolo de Documentos',
    categoria: 'Atendimento',
    resumo: 'Protocolo formal de entrega de livros fiscais, contratos registrados, certidões ou pastas contábeis.',
    assinaturaSugerida: 'Recebedor (Cliente) + Responsável do Escritório',
  },
];

export interface DeclarationBuildInput {
  templateId: AccountingDeclarationId;
  officeName: string;
  officeCnpj?: string;
  officeCity?: string;
  accountantName: string;
  accountantCrc: string;
  client?: Client;
  companyName?: string;
  companyDoc?: string;
  companyAddress?: string;
  partnerName?: string;
  partnerCpf?: string;
  periodLabel?: string;
  totalRevenue12m?: number;
  monthlyIncomeValue?: number;
  extraNotes?: string;
  issueDateBr: string;
}

const formatBrl = (v: number): string =>
  new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(Number(v) || 0);

export function buildDeclarationText(input: DeclarationBuildInput): {
  title: string;
  body: string;
} {
  const companyName = (input.companyName || input.client?.nome || '[RAZÃO SOCIAL DA EMPRESA]').trim();
  const companyDoc = (input.companyDoc || input.client?.doc || '[CNPJ DA EMPRESA]').trim();
  const companyAddress = (
    input.companyAddress ||
    (input.client?.enderecoDetalhado
      ? [
          input.client.enderecoDetalhado.logradouro,
          input.client.enderecoDetalhado.numero,
          input.client.enderecoDetalhado.bairro,
          input.client.enderecoDetalhado.cidade,
          input.client.enderecoDetalhado.uf,
        ]
          .filter(Boolean)
          .join(', ')
      : '') ||
    '[ENDEREÇO COMPLETO]'
  ).trim();
  const city = (input.officeCity || input.client?.enderecoDetalhado?.cidade || 'Cidade/UF').trim();
  const partnerName = (input.partnerName || '[NOME COMPLETO DO SÓCIO / ADMINISTRADOR]').trim();
  const partnerCpf = (input.partnerCpf || '[CPF DO SÓCIO]').trim();
  const periodLabel = (input.periodLabel || 'últimos 12 (doze) meses').trim();
  const officeName = (input.officeName || 'APEX Contabilidade').trim();
  const accountantName = (input.accountantName || 'Contador Responsável').trim();
  const accountantCrc = (input.accountantCrc || 'CRC ativo').trim();
  const extra = input.extraNotes?.trim() ? `\nObservações adicionais: ${input.extraNotes.trim()}\n` : '';

  switch (input.templateId) {
    case 'faturamento_12m': {
      const total = Math.max(0, Number(input.totalRevenue12m) || 0);
      const media = total / 12;
      return {
        title: 'DECLARAÇÃO DE FATURAMENTO',
        body: [
          `Declaramos, para os devidos fins de comprovação junto a instituições financeiras, fornecedores e demais interessados, que a empresa ${companyName}, inscrita no CNPJ sob o nº ${companyDoc}, estabelecida em ${companyAddress}, apresentou no período de ${periodLabel} o faturamento bruto acumulado de ${formatBrl(total)}, correspondendo à média mensal de ${formatBrl(media)}, conforme registros constantes em sua escrituração fiscal e contábil sob nossa responsabilidade técnica.`,
          '',
          'A presente declaração é expressão da verdade, refletindo fielmente os documentos fiscais emitidos e escriturados pela pessoa jurídica no período informado.',
          extra,
          `${city}, ${input.issueDateBr}.`,
          '',
          '______________________________________________',
          `${accountantName} — ${accountantCrc}`,
          `${officeName}${input.officeCnpj ? ` · CNPJ ${input.officeCnpj}` : ''}`,
        ]
          .filter((line, idx, arr) => !(line === '' && arr[idx - 1] === ''))
          .join('\n'),
      };
    }

    case 'rendimentos_socio': {
      const renda = Math.max(0, Number(input.monthlyIncomeValue) || 0);
      return {
        title: 'DECLARAÇÃO DE RENDIMENTOS DE SÓCIO',
        body: [
          `Declaramos, para os fins que se fizerem necessários, que ${partnerName}, inscrito(a) no CPF sob o nº ${partnerCpf}, na condição de sócio(a)/administrador(a) da empresa ${companyName}, CNPJ nº ${companyDoc}, auferiu no período de ${periodLabel} rendimento médio mensal de ${formatBrl(renda)}, a título de pró-labore e/ou distribuição de lucros regularmente apurados na escrituração contábil.`,
          '',
          'Os valores acima declarados encontram respaldo nos livros contábeis, folha de pagamento e declarações fiscais transmitidas aos órgãos competentes.',
          extra,
          `${city}, ${input.issueDateBr}.`,
          '',
          '______________________________________________',
          `${accountantName} — ${accountantCrc}`,
          officeName,
        ]
          .filter((line, idx, arr) => !(line === '' && arr[idx - 1] === ''))
          .join('\n'),
      };
    }

    case 'procuracao_contabil':
      return {
        title: 'PROCURAÇÃO PARA REPRESENTAÇÃO CONTÁBIL E FISCAL',
        body: [
          `OUTORGANTE: ${companyName}, pessoa jurídica inscrita no CNPJ sob o nº ${companyDoc}, com sede em ${companyAddress}, neste ato representada por seu(sua) administrador(a) ${partnerName}, CPF nº ${partnerCpf}.`,
          '',
          `OUTORGADO: ${officeName}${input.officeCnpj ? `, CNPJ nº ${input.officeCnpj}` : ''}, representado tecnicamente por ${accountantName}, ${accountantCrc}.`,
          '',
          'PODERES: Pelo presente instrumento particular, a OUTORGANTE confere ao OUTORGADO amplos poderes para representá-la perante a Secretaria Especial da Receita Federal do Brasil (RFB), Procuradoria-Geral da Fazenda Nacional (PGFN), Secretarias de Fazenda Estaduais (SEFAZ), Prefeituras Municipais, Juntas Comerciais, Caixa Econômica Federal (FGTS) e Ministério do Trabalho e Emprego, podendo protocolar requerimentos, solicitar e retirar certidões negativas, transmitir declarações acessórias, consultar situação fiscal e praticar os demais atos necessários ao regular cumprimento das obrigações contábeis, fiscais e trabalhistas.',
          extra,
          `${city}, ${input.issueDateBr}.`,
          '',
          '______________________________________________',
          `${partnerName} — CPF ${partnerCpf}`,
          companyName,
        ]
          .filter((line, idx, arr) => !(line === '' && arr[idx - 1] === ''))
          .join('\n'),
      };

    case 'carta_responsabilidade':
      return {
        title: 'CARTA DE RESPONSABILIDADE DA ADMINISTRAÇÃO',
        body: [
          `À ${officeName} — A/C ${accountantName} (${accountantCrc})`,
          '',
          `Em atendimento às Normas Brasileiras de Contabilidade (NBC / CFC — ITG 1000 e NBC TG), confirmamos, na qualidade de representantes legais da empresa ${companyName}, CNPJ nº ${companyDoc}, referente ao exercício/período de ${periodLabel}, que:`,
          '',
          '1. Todas as informações, notas fiscais, extratos bancários, folhas de pagamento, contratos e movimentações financeiras relativas ao período foram integralmente disponibilizadas à contabilidade;',
          '2. Os controles internos adotados pela administração visam prevenir e detectar fraudes ou erros relevantes;',
          '3. Inexistem passivos contingentes, ações judiciais ou compromissos financeiros relevantes omitidos dos registros encaminhados ao escritório contábil.',
          extra,
          `${city}, ${input.issueDateBr}.`,
          '',
          '______________________________________________',
          `${partnerName} — CPF ${partnerCpf}`,
          `Representante Legal · ${companyName}`,
        ]
          .filter((line, idx, arr) => !(line === '' && arr[idx - 1] === ''))
          .join('\n'),
      };

    case 'enquadramento_me_epp':
      return {
        title: 'DECLARAÇÃO DE ENQUADRAMENTO ME / EPP (LC 123/2006)',
        body: [
          `A empresa ${companyName}, inscrita no CNPJ sob o nº ${companyDoc}, sediada em ${companyAddress}, por intermédio de seu representante legal ${partnerName}, CPF nº ${partnerCpf}, DECLARA, sob as penas da lei e para fins de participação em licitações públicas e cadastros comerciais, que se enquadra nos requisitos previstos na Lei Complementar nº 123/2006 como Microempresa (ME) ou Empresa de Pequeno Porte (EPP), não incorrendo em nenhum dos impedimentos legais previstos no § 4º do art. 3º da referida lei.`,
          extra,
          `${city}, ${input.issueDateBr}.`,
          '',
          '______________________________________________',
          `${partnerName} — Representante Legal`,
          '',
          '______________________________________________',
          `${accountantName} — ${accountantCrc}`,
        ]
          .filter((line, idx, arr) => !(line === '' && arr[idx - 1] === ''))
          .join('\n'),
      };

    case 'termo_entrega_docs':
    default:
      return {
        title: 'TERMO DE ENTREGA E PROTOCOLO DE DOCUMENTOS',
        body: [
          `Pelo presente termo, a ${officeName} realiza a entrega oficial dos documentos contábeis, fiscais e/ou societários referentes ao período de ${periodLabel} à empresa ${companyName}, CNPJ nº ${companyDoc}.`,
          '',
          `Relação / Detalhamento dos documentos entregues: ${input.extraNotes?.trim() || 'Livros fiscais/contábeis, certidões oficiais, contratos registrados e pastas mensais conferidas.'}`,
          '',
          `Recebido por ${partnerName} (CPF ${partnerCpf}), que declara ter conferido e recebido integralmente a documentação acima relacionada.`,
          '',
          `${city}, ${input.issueDateBr}.`,
          '',
          '______________________________________________          ______________________________________________',
          `Entregue por: ${accountantName}                         Recebido por: ${partnerName}`,
        ].join('\n'),
      };
  }
}

// ============================================================================
// 4. MONTHLY BRAZILIAN TAX & DP OBLIGATIONS AGENDA
// ============================================================================

export type AgendaArea = 'Fiscal' | 'Trabalhista / DP' | 'Contábil / Societário';

export type AgendaRegimeLabel =
  | 'Todos'
  | 'Simples Nacional'
  | 'MEI'
  | 'Lucro Presumido'
  | 'Lucro Real';

export interface MonthlyTaxAgendaItem {
  id: string;
  sigla: string;
  titulo: string;
  area: AgendaArea;
  regimes: AgendaRegimeLabel[];
  diaVencimento: number;
  regraVencimento: string;
  orgao: string;
  dueIso: string;
  daysUntilDue: number;
  status: 'vencida' | 'hoje' | 'proxima' | 'futura';
}

interface AgendaBlueprint {
  id: string;
  sigla: string;
  titulo: string;
  area: AgendaArea;
  regimes: AgendaRegimeLabel[];
  diaVencimento: number;
  regraVencimento: string;
  orgao: string;
}

const MONTHLY_AGENDA_BLUEPRINTS: AgendaBlueprint[] = [
  {
    id: 'esocial_fechamento',
    sigla: 'eSocial',
    titulo: 'Transmissão de Eventos Periódicos da Folha (eSocial)',
    area: 'Trabalhista / DP',
    regimes: ['Todos'],
    diaVencimento: 15,
    regraVencimento: 'Até o dia 15 do mês seguinte',
    orgao: 'eSocial / RFB / MTE',
  },
  {
    id: 'efd_reinf',
    sigla: 'EFD-Reinf',
    titulo: 'Entrega da EFD-Reinf (Retenções e Lucros)',
    area: 'Fiscal',
    regimes: ['Simples Nacional', 'Lucro Presumido', 'Lucro Real'],
    diaVencimento: 15,
    regraVencimento: 'Até o dia 15 do mês seguinte',
    orgao: 'Receita Federal (SPED)',
  },
  {
    id: 'efd_contrib',
    sigla: 'EFD-Contrib.',
    titulo: 'Escrituração Fiscal Digital — PIS/COFINS (10º dia útil)',
    area: 'Fiscal',
    regimes: ['Lucro Presumido', 'Lucro Real'],
    diaVencimento: 14,
    regraVencimento: 'Até o 10º dia útil do 2º mês subsequente',
    orgao: 'Receita Federal (SPED)',
  },
  {
    id: 'das_simples',
    sigla: 'DAS Simples',
    titulo: 'Apuração PGDAS-D e Vencimento do DAS (Simples Nacional)',
    area: 'Fiscal',
    regimes: ['Simples Nacional'],
    diaVencimento: 20,
    regraVencimento: 'Dia 20 do mês subsequente',
    orgao: 'Receita Federal / CGSN',
  },
  {
    id: 'das_mei',
    sigla: 'DAS-MEI',
    titulo: 'Guia Mensal DAS-MEI (INSS + ICMS/ISS)',
    area: 'Fiscal',
    regimes: ['MEI'],
    diaVencimento: 20,
    regraVencimento: 'Dia 20 de cada mês',
    orgao: 'Receita Federal / PGMEI',
  },
  {
    id: 'fgts_digital_gfd',
    sigla: 'FGTS Digital',
    titulo: 'Recolhimento da Guia FGTS Digital (GFD via PIX)',
    area: 'Trabalhista / DP',
    regimes: ['Todos'],
    diaVencimento: 20,
    regraVencimento: 'Até o dia 20 do mês seguinte',
    orgao: 'MTE / Caixa',
  },
  {
    id: 'dctfweb_inss',
    sigla: 'DCTFWeb / INSS',
    titulo: 'Confissão DCTFWeb e Recolhimento DARF Previdenciário (INSS)',
    area: 'Trabalhista / DP',
    regimes: ['Todos'],
    diaVencimento: 20,
    regraVencimento: 'Dia 20 do mês seguinte',
    orgao: 'Receita Federal (e-CAC)',
  },
  {
    id: 'irrf_csrf',
    sigla: 'IRRF / CSRF',
    titulo: 'DARF de IRRF (Folha / Serviços) e Retenções 4,65% (PIS/COFINS/CSLL)',
    area: 'Fiscal',
    regimes: ['Simples Nacional', 'Lucro Presumido', 'Lucro Real'],
    diaVencimento: 20,
    regraVencimento: 'Dia 20 do mês seguinte',
    orgao: 'Receita Federal',
  },
  {
    id: 'pis_cofins_proprio',
    sigla: 'PIS / COFINS',
    titulo: 'Recolhimento Mensal de PIS e COFINS Próprios',
    area: 'Fiscal',
    regimes: ['Lucro Presumido', 'Lucro Real'],
    diaVencimento: 25,
    regraVencimento: 'Dia 25 do mês seguinte',
    orgao: 'Receita Federal',
  },
  {
    id: 'efd_icms_ipi',
    sigla: 'SPED Fiscal',
    titulo: 'EFD ICMS/IPI e Conferência de Apuração Estadual',
    area: 'Fiscal',
    regimes: ['Lucro Presumido', 'Lucro Real'],
    diaVencimento: 20,
    regraVencimento: 'Conforme calendário SEFAZ estadual (média dia 15–20)',
    orgao: 'SEFAZ Estadual',
  },
  {
    id: 'fechamento_contabil',
    sigla: 'Balancete',
    titulo: 'Conciliação Bancária (OFX) e Fechamento do Balancete Mensal',
    area: 'Contábil / Societário',
    regimes: ['Todos'],
    diaVencimento: 28,
    regraVencimento: 'Rotina interna mensal recomendada',
    orgao: 'Escrituração Contábil',
  },
];

export function buildMonthlyTaxAgenda(params: {
  yearMonth: string; // YYYY-MM
  todayIso: string; // YYYY-MM-DD
  regimeFilter?: AgendaRegimeLabel;
  areaFilter?: AgendaArea | 'Todas';
}): MonthlyTaxAgendaItem[] {
  const [yRaw, mRaw] = String(params.yearMonth || '').split('-').map(Number);
  const year = yRaw >= 2020 && yRaw <= 2100 ? yRaw : Number(params.todayIso.slice(0, 4)) || 2026;
  const month = mRaw >= 1 && mRaw <= 12 ? mRaw : Number(params.todayIso.slice(5, 7)) || 1;
  const daysInMonth = new Date(Date.UTC(year, month, 0)).getUTCDate();

  const todayParts = String(params.todayIso || '').slice(0, 10).split('-').map(Number);
  const todayMs =
    todayParts.length === 3 && !todayParts.some(Number.isNaN)
      ? Date.UTC(todayParts[0], todayParts[1] - 1, todayParts[2])
      : Date.now();

  return MONTHLY_AGENDA_BLUEPRINTS.filter((bp) => {
    if (params.areaFilter && params.areaFilter !== 'Todas' && bp.area !== params.areaFilter) {
      return false;
    }
    if (
      params.regimeFilter &&
      params.regimeFilter !== 'Todos' &&
      !bp.regimes.includes('Todos') &&
      !bp.regimes.includes(params.regimeFilter)
    ) {
      return false;
    }
    return true;
  })
    .map((bp) => {
      const clampedDay = Math.min(daysInMonth, bp.diaVencimento);
      const dueIso = `${String(year).padStart(4, '0')}-${String(month).padStart(2, '0')}-${String(clampedDay).padStart(2, '0')}`;
      const dueMs = Date.UTC(year, month - 1, clampedDay);
      const daysUntilDue = Math.round((dueMs - todayMs) / (24 * 60 * 60 * 1000));
      const status: MonthlyTaxAgendaItem['status'] =
        daysUntilDue < 0 ? 'vencida' : daysUntilDue === 0 ? 'hoje' : daysUntilDue <= 5 ? 'proxima' : 'futura';

      return {
        ...bp,
        dueIso,
        daysUntilDue,
        status,
      };
    })
    .sort((a, b) => a.diaVencimento - b.diaVencimento || a.sigla.localeCompare(b.sigla));
}
