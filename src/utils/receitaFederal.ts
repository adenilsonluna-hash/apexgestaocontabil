import type { AppState, StructuredAddress, TaxRegime } from '../types/apex.ts';
import { formatCep } from './address.ts';
import {
  formatBrPhone,
  formatCnae,
  formatCnpj,
  formatCpf,
  getCpfFiscalRegion,
  inferTaxRegimeFromRfb,
  onlyDigits,
  validateCnpj,
  validateCpf,
} from './brDocuments.ts';

export interface RfbPartner {
  nome: string;
  qualificacao: string;
}

export interface RfbCnpjData {
  cnpj: string;
  razaoSocial: string;
  nomeFantasia: string;
  situacaoCadastral: string;
  statusSistema: 'ativo' | 'inativo';
  dataAbertura: string;
  porte: string;
  naturezaJuridica: string;
  capitalSocial: number;
  cnaeCodigo: string;
  cnaeDescricao: string;
  regimeSugerido: TaxRegime;
  opcaoSimples: boolean | null;
  opcaoMei: boolean | null;
  telefone: string;
  email: string;
  endereco: StructuredAddress;
  qsa: RfbPartner[];
  fonte: string;
  consultadoEm: string;
}

export interface RfbCnpjLookupResponse {
  ok: true;
  data: RfbCnpjData;
}

export interface RfbLookupError {
  ok: false;
  message: string;
}

export interface RfbCpfLocalMatch {
  sourceLabel: string;
  nome: string;
  email?: string;
  tel?: string;
  endereco?: StructuredAddress;
}

export interface RfbCpfLookupData {
  cpfFormatado: string;
  valid: boolean;
  regiaoFiscal: {
    code: number;
    states: string;
    description: string;
  };
  nome?: string;
  situacaoCadastral?: string;
  dataNascimento?: string;
  fonte: string;
  lgpdRestricted: boolean;
  consultaOficialUrl: string;
  message: string;
  localMatch?: RfbCpfLocalMatch;
  consultadoEm: string;
}

export interface RfbCpfLookupResponse {
  ok: true;
  data: RfbCpfLookupData;
}

export const RFB_CPF_OFFICIAL_URL =
  'https://servicos.receita.fazenda.gov.br/servicos/cpf/consultasituacao/consultapublica.asp';

const cleanText = (val: unknown): string => String(val ?? '').trim();

const formatRfbDate = (raw: unknown): string => {
  const s = cleanText(raw);
  if (!s) return '';
  if (/^\d{4}-\d{2}-\d{2}/.test(s)) return s.slice(0, 10);
  return s;
};

const composeLogradouro = (tipoLogradouro: unknown, logradouro: unknown): string => {
  const tipo = cleanText(tipoLogradouro);
  const log = cleanText(logradouro);
  if (!tipo) return log;
  if (!log) return tipo;
  if (log.toUpperCase().startsWith(tipo.toUpperCase())) return log;
  return `${tipo} ${log}`.trim();
};

export const normalizeBrasilApiCnpj = (
  raw: Record<string, unknown>,
  fonte = 'Receita Federal (BrasilAPI)',
): RfbCnpjData => {
  const cnpj = formatCnpj(cleanText(raw.cnpj));
  const situacaoRaw = cleanText(
    raw.descricao_situacao_cadastral || raw.situacao_cadastral || 'ATIVA',
  ).toUpperCase();
  const statusSistema: 'ativo' | 'inativo' =
    situacaoRaw.includes('ATIVA') || situacaoRaw === '2' ? 'ativo' : 'inativo';

  const opcaoSimples =
    typeof raw.opcao_pelo_simples === 'boolean' ? raw.opcao_pelo_simples : null;
  const opcaoMei = typeof raw.opcao_pelo_mei === 'boolean' ? raw.opcao_pelo_mei : null;
  const porte = cleanText(raw.porte || raw.descricao_porte);
  const naturezaJuridica = cleanText(raw.natureza_juridica);
  const cnaeCodigo = formatCnae(raw.cnae_fiscal as string | number | undefined);
  const cnaeDescricao = cleanText(raw.cnae_fiscal_descricao);

  const rawPhone = cleanText(raw.ddd_telefone_1) || cleanText(raw.ddd_telefone_2);
  const telefone = rawPhone ? formatBrPhone(rawPhone, 'auto') : '';

  const endereco: StructuredAddress = {
    cep: formatCep(cleanText(raw.cep)),
    logradouro: composeLogradouro(raw.descricao_tipo_de_logradouro, raw.logradouro),
    numero: cleanText(raw.numero),
    complemento: cleanText(raw.complemento) || undefined,
    bairro: cleanText(raw.bairro),
    cidade: cleanText(raw.municipio),
    uf: cleanText(raw.uf).toUpperCase().slice(0, 2),
  };

  const qsaArr = Array.isArray(raw.qsa) ? raw.qsa : [];
  const qsa: RfbPartner[] = qsaArr
    .map((item) => {
      const obj = (item && typeof item === 'object' ? item : {}) as Record<string, unknown>;
      return {
        nome: cleanText(obj.nome_socio),
        qualificacao: cleanText(obj.qualificacao_socio),
      };
    })
    .filter((p) => Boolean(p.nome));

  return {
    cnpj,
    razaoSocial: cleanText(raw.razao_social),
    nomeFantasia: cleanText(raw.nome_fantasia),
    situacaoCadastral: situacaoRaw || 'ATIVA',
    statusSistema,
    dataAbertura: formatRfbDate(raw.data_inicio_atividade),
    porte,
    naturezaJuridica,
    capitalSocial: Number(raw.capital_social) || 0,
    cnaeCodigo,
    cnaeDescricao,
    regimeSugerido: inferTaxRegimeFromRfb({
      opcaoMei,
      opcaoSimples,
      porte,
      naturezaJuridica,
    }),
    opcaoSimples,
    opcaoMei,
    telefone,
    email: cleanText(raw.email).toLowerCase(),
    endereco,
    qsa,
    fonte,
    consultadoEm: new Date().toISOString(),
  };
};

export const normalizeCnpjWsResponse = (
  raw: Record<string, unknown>,
  fonte = 'Receita Federal (CNPJ.ws)',
): RfbCnpjData => {
  const est = (raw.estabelecimento && typeof raw.estabelecimento === 'object'
    ? raw.estabelecimento
    : {}) as Record<string, unknown>;
  const simples = (raw.simples && typeof raw.simples === 'object'
    ? raw.simples
    : {}) as Record<string, unknown>;
  const porteObj = (raw.porte && typeof raw.porte === 'object'
    ? raw.porte
    : {}) as Record<string, unknown>;
  const natObj = (raw.natureza_juridica && typeof raw.natureza_juridica === 'object'
    ? raw.natureza_juridica
    : {}) as Record<string, unknown>;
  const ativObj = (est.atividade_principal && typeof est.atividade_principal === 'object'
    ? est.atividade_principal
    : {}) as Record<string, unknown>;
  const cidadeObj = (est.cidade && typeof est.cidade === 'object'
    ? est.cidade
    : {}) as Record<string, unknown>;
  const estadoObj = (est.estado && typeof est.estado === 'object'
    ? est.estado
    : {}) as Record<string, unknown>;

  const cnpj = formatCnpj(cleanText(est.cnpj || raw.cnpj_raiz));
  const situacaoRaw = cleanText(est.situacao_cadastral || 'ATIVA').toUpperCase();
  const statusSistema: 'ativo' | 'inativo' = situacaoRaw.includes('ATIVA')
    ? 'ativo'
    : 'inativo';

  const opcaoSimples =
    simples.simples === 'Sim' ? true : simples.simples === 'Não' ? false : null;
  const opcaoMei = simples.mei === 'Sim' ? true : simples.mei === 'Não' ? false : null;
  const porte = cleanText(porteObj.descricao);
  const naturezaJuridica = cleanText(natObj.descricao);

  const ddd1 = cleanText(est.ddd1);
  const tel1 = cleanText(est.telefone1);
  const telefone = ddd1 || tel1 ? formatBrPhone(`${ddd1}${tel1}`, 'auto') : '';

  const endereco: StructuredAddress = {
    cep: formatCep(cleanText(est.cep)),
    logradouro: composeLogradouro(est.tipo_logradouro, est.logradouro),
    numero: cleanText(est.numero),
    complemento: cleanText(est.complemento) || undefined,
    bairro: cleanText(est.bairro),
    cidade: cleanText(cidadeObj.nome),
    uf: cleanText(estadoObj.sigla).toUpperCase().slice(0, 2),
  };

  const sociosArr = Array.isArray(raw.socios) ? raw.socios : [];
  const qsa: RfbPartner[] = sociosArr
    .map((item) => {
      const obj = (item && typeof item === 'object' ? item : {}) as Record<string, unknown>;
      const qual = (obj.qualificacao_socio && typeof obj.qualificacao_socio === 'object'
        ? obj.qualificacao_socio
        : {}) as Record<string, unknown>;
      return {
        nome: cleanText(obj.nome),
        qualificacao: cleanText(qual.descricao),
      };
    })
    .filter((p) => Boolean(p.nome));

  return {
    cnpj,
    razaoSocial: cleanText(raw.razao_social),
    nomeFantasia: cleanText(est.nome_fantasia),
    situacaoCadastral: situacaoRaw || 'ATIVA',
    statusSistema,
    dataAbertura: formatRfbDate(est.data_inicio_atividade),
    porte,
    naturezaJuridica,
    capitalSocial: Number(raw.capital_social) || 0,
    cnaeCodigo: formatCnae(cleanText(ativObj.subclasse || ativObj.id)),
    cnaeDescricao: cleanText(ativObj.descricao),
    regimeSugerido: inferTaxRegimeFromRfb({
      opcaoMei,
      opcaoSimples,
      porte,
      naturezaJuridica,
    }),
    opcaoSimples,
    opcaoMei,
    telefone,
    email: cleanText(est.email).toLowerCase(),
    endereco,
    qsa,
    fonte,
    consultadoEm: new Date().toISOString(),
  };
};

export const buildRfbSummaryNote = (data: RfbCnpjData): string => {
  const parts: string[] = [];
  if (data.nomeFantasia) parts.push(`Fantasia: ${data.nomeFantasia}`);
  if (data.situacaoCadastral) parts.push(`Situação RFB: ${data.situacaoCadastral}`);
  if (data.porte) parts.push(`Porte: ${data.porte}`);
  if (data.naturezaJuridica) parts.push(`Natureza: ${data.naturezaJuridica}`);
  if (data.cnaeDescricao) parts.push(`Atividade: ${data.cnaeDescricao}`);
  return parts.join(' | ');
};

export const findCpfInAppState = (
  cpfDigits: string,
  state?: AppState,
): RfbCpfLocalMatch | undefined => {
  if (!state || cpfDigits.length !== 11) return undefined;

  const clientMatch = state.c.find((c) => onlyDigits(c.doc) === cpfDigits);
  if (clientMatch) {
    return {
      sourceLabel: 'Cadastro de Clientes',
      nome: clientMatch.nome,
      email: clientMatch.email,
      tel: clientMatch.tel,
      endereco: clientMatch.enderecoDetalhado,
    };
  }

  const reqMatch = state.portalRequests.find((r) => onlyDigits(r.doc) === cpfDigits);
  if (reqMatch) {
    return {
      sourceLabel: 'Solicitações do Portal',
      nome: reqMatch.nome,
      email: reqMatch.email,
      tel: reqMatch.tel,
      endereco: reqMatch.enderecoDetalhado,
    };
  }

  const empMatch = (state.hrEmployees || []).find((e) => onlyDigits(e.cpf) === cpfDigits);
  if (empMatch) {
    return {
      sourceLabel: 'Departamento Pessoal',
      nome: empMatch.nome,
      email: empMatch.email,
      tel: empMatch.telefone,
    };
  }

  const teamMatch = (state.team || []).find((t) => onlyDigits(t.documento) === cpfDigits);
  if (teamMatch) {
    return {
      sourceLabel: 'Equipe do Escritório',
      nome: teamMatch.nome,
      email: teamMatch.email,
      tel: teamMatch.telefone,
    };
  }

  return undefined;
};

export const lookupCnpjReceitaFederal = async (
  rawCnpj: string,
): Promise<RfbCnpjLookupResponse | RfbLookupError> => {
  const digits = onlyDigits(rawCnpj);
  if (digits.length !== 14) {
    return { ok: false, message: 'Informe os 14 dígitos do CNPJ para consultar a Receita Federal.' };
  }
  if (!validateCnpj(digits)) {
    return { ok: false, message: 'CNPJ inválido. Confira os dígitos verificadores antes de consultar.' };
  }

  // 1. Primary path: server-side proxy (/api/rfb/cnpj/:cnpj) with multi-mirror fallback
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 10000);
    try {
      const res = await fetch(`/api/rfb/cnpj/${digits}`, {
        signal: controller.signal,
        headers: { Accept: 'application/json' },
      });
      const contentType = res.headers.get('content-type') || '';
      if (contentType.includes('application/json')) {
        const payload = (await res.json()) as { ok?: boolean; data?: RfbCnpjData; error?: string };
        if (res.ok && payload.ok && payload.data) {
          return { ok: true, data: payload.data };
        }
        if (res.status === 400 || res.status === 404) {
          return {
            ok: false,
            message: payload.error || 'CNPJ não encontrado na base da Receita Federal.',
          };
        }
      }
    } finally {
      clearTimeout(timer);
    }
  } catch {
    // Fallback to CORS-enabled public RFB mirror below
  }

  // 2. Fallback: direct BrasilAPI (CORS-enabled)
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 8000);
    try {
      const res = await fetch(`https://brasilapi.com.br/api/cnpj/v1/${digits}`, {
        signal: controller.signal,
        headers: { Accept: 'application/json' },
      });
      if (res.status === 404) {
        return { ok: false, message: 'CNPJ não localizado na Receita Federal.' };
      }
      if (!res.ok) {
        return {
          ok: false,
          message: 'Serviço da Receita Federal temporariamente indisponível. Tente novamente em instantes.',
        };
      }
      const raw = (await res.json()) as Record<string, unknown>;
      return { ok: true, data: normalizeBrasilApiCnpj(raw) };
    } finally {
      clearTimeout(timer);
    }
  } catch {
    return {
      ok: false,
      message: 'Não foi possível conectar à Receita Federal no momento. Preencha os campos manualmente.',
    };
  }
};

export const lookupCpfReceitaFederal = async (
  rawCpf: string,
  state?: AppState,
): Promise<RfbCpfLookupResponse | RfbLookupError> => {
  const digits = onlyDigits(rawCpf);
  if (digits.length !== 11) {
    return { ok: false, message: 'Informe os 11 dígitos do CPF para validar e consultar.' };
  }
  if (!validateCpf(digits)) {
    return { ok: false, message: 'CPF inválido. Confira os dígitos verificadores.' };
  }

  const localMatch = findCpfInAppState(digits, state);

  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 8000);
    try {
      const res = await fetch(`/api/rfb/cpf/${digits}`, {
        signal: controller.signal,
        headers: { Accept: 'application/json' },
      });
      const contentType = res.headers.get('content-type') || '';
      if (res.ok && contentType.includes('application/json')) {
        const payload = (await res.json()) as {
          ok?: boolean;
          data?: RfbCpfLookupData;
          error?: string;
        };
        if (payload.ok && payload.data) {
          return {
            ok: true,
            data: {
              ...payload.data,
              localMatch,
            },
          };
        }
      }
    } finally {
      clearTimeout(timer);
    }
  } catch {
    // Use local RFB validation fallback below
  }

  const region = getCpfFiscalRegion(digits) || {
    code: Number(digits[8]),
    states: 'BR',
    description: 'Região Fiscal RFB',
  };

  return {
    ok: true,
    data: {
      cpfFormatado: formatCpf(digits),
      valid: true,
      regiaoFiscal: region,
      fonte: localMatch ? `Validação RFB + ${localMatch.sourceLabel}` : 'Validação RFB',
      lgpdRestricted: true,
      consultaOficialUrl: RFB_CPF_OFFICIAL_URL,
      message: localMatch
        ? `CPF válido (${region.description}). Dados localizados automaticamente em ${localMatch.sourceLabel}.`
        : `CPF válido na regra da Receita Federal (${region.description}). Por proteção da LGPD, a consulta pública de nome/situação do CPF exige verificação no portal oficial da Receita Federal.`,
      localMatch,
      consultadoEm: new Date().toISOString(),
    },
  };
};
