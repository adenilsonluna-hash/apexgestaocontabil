import type { CertidaoSearchKind, CertidaoTypeId } from '../types/apex.js';
import { normalizeUf } from '../utils/certidoes.js';

export type OfficialApiProviderId = 'serpro' | 'infosimples';

export interface CertidaoProviderStatusItem {
  id: OfficialApiProviderId;
  nome: string;
  descricao: string;
  configured: boolean;
  envVars: string[];
  supportedCertidaoIds: CertidaoTypeId[];
  docsUrl: string;
}

export interface CertidoesApiStatusSummary {
  serproCndConfigured: boolean;
  infosimplesConfigured: boolean;
  anyApiConfigured: boolean;
  activeProviders: OfficialApiProviderId[];
  supportedCertidaoIds: CertidaoTypeId[];
  providers: CertidaoProviderStatusItem[];
}

export interface InfosimplesEndpointResolution {
  endpointPath: string;
  bodyParams: Record<string, string>;
  label: string;
}

export interface OfficialApiEmissionResult {
  ok: boolean;
  source?: 'serpro_oficial' | 'infosimples_oficial';
  providerLabel?: string;
  pdfBase64?: string;
  codigoControle?: string;
  emitidaEmIso?: string;
  validaAteIso?: string;
  situacaoOficial?: string;
  fileName?: string;
  portalUrl?: string;
  officialReceiptUrl?: string;
  requiresOfficialPortal?: boolean;
  reason?: string;
}

export interface ProviderLiveTestResult {
  id: OfficialApiProviderId;
  nome: string;
  status: 'ok' | 'nao_configurada' | 'erro_autenticacao' | 'erro_conexao';
  message: string;
  httpStatus?: number;
}

const SERPRO_SUPPORTED_CERTS: CertidaoTypeId[] = ['cnd_federal'];

const INFOSIMPLES_SUPPORTED_CERTS: CertidaoTypeId[] = [
  'cnd_federal',
  'crf_fgts',
  'cndt_trabalhista',
  'cnd_estadual',
  'sintegra_ccc',
  'cnd_municipal',
  'cartao_cnpj',
  'simples_nacional',
];

const INFOSIMPLES_MUNICIPAL_SLUGS: Record<string, { uf: string; slug: string }> = {
  'sao paulo': { uf: 'SP', slug: 'prefeitura/sp/sao-paulo/cnd' },
  'rio de janeiro': { uf: 'RJ', slug: 'prefeitura/rj/rio-de-janeiro/cnd' },
  'belo horizonte': { uf: 'MG', slug: 'prefeitura/mg/belo-horizonte/cnd' },
  curitiba: { uf: 'PR', slug: 'prefeitura/pr/curitiba/cnd' },
  brasilia: { uf: 'DF', slug: 'sefaz/df/certidao-debitos' },
};

const MAX_PDF_BYTES = 15 * 1024 * 1024;

export function getCertidoesApiStatus(
  env: Record<string, string | undefined>,
): CertidoesApiStatusSummary {
  const serproCndConfigured = Boolean(
    (env.SERPRO_CONSUMER_KEY || '').trim() && (env.SERPRO_CONSUMER_SECRET || '').trim(),
  );
  const infosimplesConfigured = Boolean((env.INFOSIMPLES_API_TOKEN || '').trim());

  const activeProviders: OfficialApiProviderId[] = [];
  const supportedSet = new Set<CertidaoTypeId>();

  if (serproCndConfigured) {
    activeProviders.push('serpro');
    for (const id of SERPRO_SUPPORTED_CERTS) supportedSet.add(id);
  }
  if (infosimplesConfigured) {
    activeProviders.push('infosimples');
    for (const id of INFOSIMPLES_SUPPORTED_CERTS) supportedSet.add(id);
  }

  return {
    serproCndConfigured,
    infosimplesConfigured,
    anyApiConfigured: activeProviders.length > 0,
    activeProviders,
    supportedCertidaoIds: Array.from(supportedSet),
    providers: [
      {
        id: 'serpro',
        nome: 'SERPRO — Consulta CND (Receita Federal / PGFN)',
        descricao:
          'API oficial do Governo Federal para emissão automática em PDF da Certidão Conjunta RFB/PGFN (CNPJ e CPF).',
        configured: serproCndConfigured,
        envVars: ['SERPRO_CONSUMER_KEY', 'SERPRO_CONSUMER_SECRET'],
        supportedCertidaoIds: [...SERPRO_SUPPORTED_CERTS],
        docsUrl: 'https://loja.serpro.gov.br/consultacnd',
      },
      {
        id: 'infosimples',
        nome: 'Infosimples API v2 — Certidões Oficiais Completas',
        descricao:
          'Emite e baixa os PDFs oficiais diretamente da RFB/PGFN, Caixa (FGTS), TST (CNDT), SEFAZ (27 UFs), SINTEGRA, Cartão CNPJ e Simples Nacional.',
        configured: infosimplesConfigured,
        envVars: ['INFOSIMPLES_API_TOKEN'],
        supportedCertidaoIds: [...INFOSIMPLES_SUPPORTED_CERTS],
        docsUrl: 'https://infosimples.com/consultas/',
      },
    ],
  };
}

export function normalizeBrazilianOrIsoDate(raw?: unknown): string | undefined {
  if (typeof raw !== 'string') return undefined;
  const trimmed = raw.trim();
  if (!trimmed) return undefined;

  const isoMatch = trimmed.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (isoMatch) {
    const year = Number(isoMatch[1]);
    const month = Number(isoMatch[2]);
    const day = Number(isoMatch[3]);
    if (year >= 2000 && year <= 2100 && month >= 1 && month <= 12 && day >= 1 && day <= 31) {
      return `${isoMatch[1]}-${isoMatch[2]}-${isoMatch[3]}`;
    }
  }

  const brMatch = trimmed.match(/^(\d{2})\/(\d{2})\/(\d{4})/);
  if (brMatch) {
    const day = Number(brMatch[1]);
    const month = Number(brMatch[2]);
    const year = Number(brMatch[3]);
    if (year >= 2000 && year <= 2100 && month >= 1 && month <= 12 && day >= 1 && day <= 31) {
      return `${brMatch[3]}-${brMatch[2]}-${brMatch[1]}`;
    }
  }

  return undefined;
}

export function isPdfBuffer(buf: Buffer): boolean {
  if (!buf || buf.length < 16 || buf.length > MAX_PDF_BYTES) return false;
  return buf.subarray(0, 5).toString('latin1') === '%PDF-';
}

export function isAllowedOfficialReceiptUrl(rawUrl: string): boolean {
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== 'https:') return false;
    if (parsed.username || parsed.password) return false;
    const host = parsed.hostname.toLowerCase();

    // Reject IP literals (IPv4/IPv6) and local/internal hostnames
    if (
      host === 'localhost' ||
      host.includes(':') ||
      /^\d{1,3}(?:\.\d{1,3}){3}$/.test(host) ||
      host.endsWith('.local') ||
      host.endsWith('.internal')
    ) {
      return false;
    }

    if (
      host === 'api.infosimples.com' ||
      host.endsWith('.infosimples.com') ||
      host === 'infosimples-api-storage.s3.amazonaws.com' ||
      host === 'infosimples-api-storage.s3.sa-east-1.amazonaws.com' ||
      host === 'infosimples-api-storage.s3.us-east-1.amazonaws.com' ||
      host.endsWith('.gov.br') ||
      host.endsWith('.jus.br')
    ) {
      return true;
    }

    return false;
  } catch {
    return false;
  }
}

export function resolveInfosimplesEndpoint(params: {
  certidaoId: CertidaoTypeId;
  searchKind: CertidaoSearchKind;
  cleanDigits: string;
  uf?: string;
  municipio?: string;
  inscricaoEstadual?: string;
}): InfosimplesEndpointResolution | null {
  const { certidaoId, searchKind, cleanDigits } = params;
  const uf = normalizeUf(params.uf);
  const ufLower = uf.toLowerCase();
  const ieDigits = String(params.inscricaoEstadual || '').replace(/[^0-9A-Za-z]/g, '');

  switch (certidaoId) {
    case 'cnd_federal': {
      if (searchKind === 'cnpj') {
        return {
          endpointPath: 'receita-federal/pgfn/nova',
          bodyParams: { cnpj: cleanDigits },
          label: 'Receita Federal / PGFN (CND Federal PJ)',
        };
      }
      if (searchKind === 'cpf') {
        return {
          endpointPath: 'receita-federal/pgfn/nova',
          bodyParams: { cpf: cleanDigits },
          label: 'Receita Federal / PGFN (CND Federal PF)',
        };
      }
      return null;
    }

    case 'crf_fgts': {
      if (searchKind !== 'cnpj') return null;
      return {
        endpointPath: 'caixa/regularidade',
        bodyParams: { cnpj: cleanDigits },
        label: 'Caixa Econômica Federal (CRF FGTS)',
      };
    }

    case 'cndt_trabalhista': {
      if (searchKind === 'cnpj') {
        return {
          endpointPath: 'tribunal/tst-cndt',
          bodyParams: { cnpj: cleanDigits },
          label: 'Tribunal Superior do Trabalho (CNDT)',
        };
      }
      if (searchKind === 'cpf') {
        return {
          endpointPath: 'tribunal/tst-cndt',
          bodyParams: { cpf: cleanDigits },
          label: 'Tribunal Superior do Trabalho (CNDT)',
        };
      }
      return null;
    }

    case 'cartao_cnpj': {
      if (searchKind !== 'cnpj') return null;
      return {
        endpointPath: 'receita-federal/cnpj',
        bodyParams: { cnpj: cleanDigits },
        label: 'Receita Federal (Comprovante CNPJ)',
      };
    }

    case 'simples_nacional': {
      if (searchKind !== 'cnpj') return null;
      return {
        endpointPath: 'receita-federal/simples-nacional',
        bodyParams: { cnpj: cleanDigits },
        label: 'Receita Federal (Simples Nacional)',
      };
    }

    case 'cnd_estadual': {
      if (!uf) return null;
      const bodyParams: Record<string, string> = {};
      if (searchKind === 'cnpj') bodyParams.cnpj = cleanDigits;
      else if (searchKind === 'cpf') bodyParams.cpf = cleanDigits;
      else bodyParams.ie = cleanDigits;
      if (ieDigits && !bodyParams.ie) {
        bodyParams.ie = ieDigits;
      }
      return {
        endpointPath: `sefaz/${ufLower}/certidao-debitos`,
        bodyParams,
        label: `SEFAZ-${uf} (Certidão Negativa Estadual)`,
      };
    }

    case 'sintegra_ccc': {
      if (!uf) return null;
      const bodyParams: Record<string, string> = { uf };
      if (searchKind === 'ie') {
        bodyParams.ie = cleanDigits;
      } else {
        bodyParams.cnpj = cleanDigits;
        if (ieDigits) bodyParams.ie = ieDigits;
      }
      return {
        endpointPath: 'sintegra-unificada',
        bodyParams,
        label: `SINTEGRA / CCC (${uf})`,
      };
    }

    case 'cnd_municipal': {
      const normalizedCity = String(params.municipio || '')
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .trim()
        .toLowerCase();
      const mapped = INFOSIMPLES_MUNICIPAL_SLUGS[normalizedCity];
      if (!mapped) return null;
      if (uf && mapped.uf !== uf) return null;
      const bodyParams: Record<string, string> =
        searchKind === 'cpf' ? { cpf: cleanDigits } : { cnpj: cleanDigits };
      return {
        endpointPath: mapped.slug,
        bodyParams,
        label: `Prefeitura de ${params.municipio || mapped.uf} (CND Municipal)`,
      };
    }

    default:
      return null;
  }
}

export interface ExtractedInfosimplesMetadata {
  codigoControle?: string;
  emitidaEmIso?: string;
  validaAteIso?: string;
  situacaoOficial?: string;
  pdfReceiptUrl?: string;
  htmlReceiptUrl?: string;
}

export function extractInfosimplesCertidaoMetadata(
  payload: Record<string, unknown>,
): ExtractedInfosimplesMetadata {
  const dataArr = Array.isArray(payload.data) ? payload.data : [];
  const first =
    dataArr.length > 0 && typeof dataArr[0] === 'object' && dataArr[0] !== null
      ? (dataArr[0] as Record<string, unknown>)
      : {};

  const pickString = (...keys: string[]): string | undefined => {
    for (const key of keys) {
      const val = first[key];
      if (typeof val === 'string' && val.trim()) return val.trim();
    }
    return undefined;
  };

  const codigoControle = pickString(
    'certidao_codigo',
    'codigo_controle',
    'numero_certidao',
    'codigo_autenticidade',
    'autenticidade',
    'protocolo',
    'crf_numero',
    'numero',
  );

  const emitidaEmIso = normalizeBrazilianOrIsoDate(
    pickString(
      'emissao_data',
      'data_emissao',
      'expedicao_data',
      'consulta_datahora',
      'normalizado_data_emissao',
    ),
  );

  const validaAteIso = normalizeBrazilianOrIsoDate(
    pickString(
      'validade_data',
      'data_validade',
      'valida_ate',
      'validade_fim_data',
      'normalizado_data_validade',
    ),
  );

  const situacaoOficial = pickString(
    'situacao',
    'situacao_cadastral',
    'certidao_tipo',
    'conseguida_situacao',
    'mensagem',
    'status',
  );

  const receipts = Array.isArray(payload.site_receipts)
    ? payload.site_receipts.filter((u): u is string => typeof u === 'string' && u.trim().length > 0)
    : [];

  let pdfReceiptUrl: string | undefined;
  let htmlReceiptUrl: string | undefined;

  for (const url of receipts) {
    if (!isAllowedOfficialReceiptUrl(url)) continue;
    const cleanPath = url.split('?')[0].toLowerCase();
    if (cleanPath.endsWith('.pdf') && !pdfReceiptUrl) {
      pdfReceiptUrl = url;
    } else if (!htmlReceiptUrl) {
      htmlReceiptUrl = url;
    }
  }

  return {
    codigoControle,
    emitidaEmIso,
    validaAteIso,
    situacaoOficial,
    pdfReceiptUrl,
    htmlReceiptUrl,
  };
}

export async function fetchSerproOfficialCnd(params: {
  searchKind: 'cnpj' | 'cpf';
  cleanDigits: string;
  consumerKey: string;
  consumerSecret: string;
  portalUrl: string;
}): Promise<OfficialApiEmissionResult> {
  try {
    const basicAuth = Buffer.from(`${params.consumerKey}:${params.consumerSecret}`).toString('base64');
    const tokenRes = await fetch('https://gateway.apiserpro.serpro.gov.br/token', {
      method: 'POST',
      headers: {
        Authorization: `Basic ${basicAuth}`,
        'Content-Type': 'application/x-www-form-urlencoded',
      },
      body: 'grant_type=client_credentials',
      signal: AbortSignal.timeout(10000),
    });

    if (!tokenRes.ok) {
      return {
        ok: false,
        requiresOfficialPortal: true,
        portalUrl: params.portalUrl,
        reason: `Autenticação rejeitada pela API oficial SERPRO (HTTP ${tokenRes.status}). Verifique SERPRO_CONSUMER_KEY e SERPRO_CONSUMER_SECRET no servidor.`,
      };
    }

    const tokenJson = (await tokenRes.json()) as { access_token?: string };
    if (!tokenJson.access_token) {
      return {
        ok: false,
        requiresOfficialPortal: true,
        portalUrl: params.portalUrl,
        reason: 'Token OAuth2 oficial do SERPRO não retornado no momento.',
      };
    }

    const cndRes = await fetch('https://gateway.apiserpro.serpro.gov.br/consulta-cnd/v1/certidao', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${tokenJson.access_token}`,
        'Content-Type': 'application/json',
        Accept: 'application/json',
      },
      body: JSON.stringify({
        TipoContribuinte: params.searchKind === 'cnpj' ? 1 : 2,
        ContribuinteConsulta: params.cleanDigits,
        CodigoIdentificacao: '9001',
        GerarCertidaoPdf: true,
      }),
      signal: AbortSignal.timeout(18000),
    });

    if (!cndRes.ok) {
      return {
        ok: false,
        requiresOfficialPortal: true,
        portalUrl: params.portalUrl,
        reason: `A API oficial SERPRO retornou HTTP ${cndRes.status} (pode haver pendência fiscal ou necessidade de emissão interativa no portal da Receita Federal).`,
      };
    }

    const payload = (await cndRes.json()) as {
      certidao?: {
        documentoPdf?: string;
        codigoControle?: string;
        dataEmissao?: string;
        dataValidade?: string;
        tipoCertidao?: string;
      };
      documentoPdf?: string;
    };

    const rawBase64 = payload?.certidao?.documentoPdf || payload?.documentoPdf || '';
    if (typeof rawBase64 === 'string' && rawBase64.length > 100) {
      const cleanBase64 = rawBase64.replace(/^data:application\/pdf;base64,/, '').replace(/\s+/g, '');
      const pdfBuf = Buffer.from(cleanBase64, 'base64');
      if (isPdfBuffer(pdfBuf)) {
        return {
          ok: true,
          source: 'serpro_oficial',
          providerLabel: 'API Oficial SERPRO / Receita Federal (PGFN)',
          pdfBase64: cleanBase64,
          codigoControle: payload.certidao?.codigoControle || undefined,
          emitidaEmIso: normalizeBrazilianOrIsoDate(payload.certidao?.dataEmissao),
          validaAteIso: normalizeBrazilianOrIsoDate(payload.certidao?.dataValidade),
          situacaoOficial: payload.certidao?.tipoCertidao || 'Certidão Oficial RFB/PGFN (SERPRO)',
          fileName: `cnd-federal-oficial-rfb-${params.cleanDigits}.pdf`,
          portalUrl: params.portalUrl,
        };
      }
    }

    return {
      ok: false,
      requiresOfficialPortal: true,
      portalUrl: params.portalUrl,
      reason:
        'A API oficial SERPRO respondeu sem PDF anexado para este contribuinte (pode exigir regularização ou emissão interativa no portal da RFB).',
    };
  } catch {
    return {
      ok: false,
      requiresOfficialPortal: true,
      portalUrl: params.portalUrl,
      reason: 'Tempo limite excedido ao consultar a API oficial SERPRO.',
    };
  }
}

export async function fetchInfosimplesOfficialCertidao(params: {
  certidaoId: CertidaoTypeId;
  searchKind: CertidaoSearchKind;
  cleanDigits: string;
  uf?: string;
  municipio?: string;
  inscricaoEstadual?: string;
  token: string;
  portalUrl: string;
  timeoutSeconds?: number;
}): Promise<OfficialApiEmissionResult> {
  const resolved = resolveInfosimplesEndpoint({
    certidaoId: params.certidaoId,
    searchKind: params.searchKind,
    cleanDigits: params.cleanDigits,
    uf: params.uf,
    municipio: params.municipio,
    inscricaoEstadual: params.inscricaoEstadual,
  });

  if (!resolved) {
    return {
      ok: false,
      requiresOfficialPortal: true,
      portalUrl: params.portalUrl,
      reason:
        'Este tipo de certidão (ou município específico) ainda requer emissão direta no site oficial do órgão.',
    };
  }

  const clampedTimeoutSec = Math.min(300, Math.max(20, Number(params.timeoutSeconds) || 90));
  const endpointUrl = `https://api.infosimples.com/api/v2/consultas/${resolved.endpointPath}`;

  try {
    const apiRes = await fetch(endpointUrl, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json',
      },
      body: JSON.stringify({
        token: params.token,
        timeout: clampedTimeoutSec,
        ...resolved.bodyParams,
      }),
      signal: AbortSignal.timeout((clampedTimeoutSec + 10) * 1000),
    });

    if (!apiRes.ok) {
      return {
        ok: false,
        requiresOfficialPortal: true,
        portalUrl: params.portalUrl,
        reason: `A API Infosimples retornou HTTP ${apiRes.status} ao consultar ${resolved.label}.`,
      };
    }

    const payload = (await apiRes.json()) as Record<string, unknown>;
    const code = Number(payload.code);
    const codeMessage = typeof payload.code_message === 'string' ? payload.code_message : '';

    if (code !== 200) {
      return {
        ok: false,
        requiresOfficialPortal: true,
        portalUrl: params.portalUrl,
        reason: codeMessage
          ? `API Infosimples (${resolved.label}): ${codeMessage} (código ${code || 'indefinido'}).`
          : `A API Infosimples não conseguiu emitir automaticamente ${resolved.label}. Baixe no site oficial.`,
      };
    }

    const meta = extractInfosimplesCertidaoMetadata(payload);
    const candidateReceiptUrl = meta.pdfReceiptUrl || meta.htmlReceiptUrl;

    if (candidateReceiptUrl && isAllowedOfficialReceiptUrl(candidateReceiptUrl)) {
      const receiptRes = await fetch(candidateReceiptUrl, {
        headers: { Accept: 'application/pdf,*/*' },
        signal: AbortSignal.timeout(20000),
      });

      if (receiptRes.ok) {
        const arrBuf = await receiptRes.arrayBuffer();
        const buf = Buffer.from(arrBuf);
        if (isPdfBuffer(buf)) {
          return {
            ok: true,
            source: 'infosimples_oficial',
            providerLabel: `API Oficial Infosimples (${resolved.label})`,
            pdfBase64: buf.toString('base64'),
            codigoControle: meta.codigoControle,
            emitidaEmIso: meta.emitidaEmIso,
            validaAteIso: meta.validaAteIso,
            situacaoOficial: meta.situacaoOficial || `Certidão Oficial — ${resolved.label}`,
            fileName: `${params.certidaoId}-oficial-${params.cleanDigits}.pdf`,
            portalUrl: params.portalUrl,
          };
        }
      }
    }

    return {
      ok: false,
      requiresOfficialPortal: true,
      portalUrl: params.portalUrl,
      officialReceiptUrl: meta.htmlReceiptUrl,
      codigoControle: meta.codigoControle,
      emitidaEmIso: meta.emitidaEmIso,
      validaAteIso: meta.validaAteIso,
      situacaoOficial: meta.situacaoOficial,
      reason: meta.htmlReceiptUrl
        ? `A consulta oficial em ${resolved.label} retornou comprovante em HTML (não PDF). Abra o comprovante oficial ou baixe o PDF no site do órgão.`
        : `A consulta oficial em ${resolved.label} foi concluída sem arquivo PDF anexado. Baixe diretamente no site oficial.`,
    };
  } catch {
    return {
      ok: false,
      requiresOfficialPortal: true,
      portalUrl: params.portalUrl,
      reason: `Tempo limite excedido ao consultar ${resolved.label} via API Infosimples.`,
    };
  }
}

export async function testConfiguredApisLive(
  env: Record<string, string | undefined>,
  providerFilter?: OfficialApiProviderId,
): Promise<ProviderLiveTestResult[]> {
  const results: ProviderLiveTestResult[] = [];
  const serproKey = (env.SERPRO_CONSUMER_KEY || '').trim();
  const serproSecret = (env.SERPRO_CONSUMER_SECRET || '').trim();
  const infosimplesToken = (env.INFOSIMPLES_API_TOKEN || '').trim();

  // 1. Test SERPRO OAuth2 token acquisition
  if (!providerFilter || providerFilter === 'serpro') {
    if (!serproKey || !serproSecret) {
      results.push({
        id: 'serpro',
        nome: 'SERPRO — Consulta CND (RFB / PGFN)',
        status: 'nao_configurada',
        message:
          'Credenciais não configuradas. Cadastre o Consumer Key e Consumer Secret em Central de Soluções → Integrações API ou nas variáveis de ambiente do servidor.',
      });
    } else {
      try {
        const basicAuth = Buffer.from(`${serproKey}:${serproSecret}`).toString('base64');
        const res = await fetch('https://gateway.apiserpro.serpro.gov.br/token', {
          method: 'POST',
          headers: {
            Authorization: `Basic ${basicAuth}`,
            'Content-Type': 'application/x-www-form-urlencoded',
          },
          body: 'grant_type=client_credentials',
          signal: AbortSignal.timeout(9000),
        });
        if (res.ok) {
          const json = (await res.json()) as { access_token?: string };
          if (json.access_token) {
            results.push({
              id: 'serpro',
              nome: 'SERPRO — Consulta CND (RFB / PGFN)',
              status: 'ok',
              httpStatus: res.status,
              message: 'Conexão autenticada com sucesso na API oficial do SERPRO (CND Federal pronta).',
            });
          } else {
            results.push({
              id: 'serpro',
              nome: 'SERPRO — Consulta CND (RFB / PGFN)',
              status: 'erro_autenticacao',
              httpStatus: res.status,
              message: 'Gateway SERPRO respondeu sem access_token. Revise o contrato da API Consulta CND.',
            });
          }
        } else {
          results.push({
            id: 'serpro',
            nome: 'SERPRO — Consulta CND (RFB / PGFN)',
            status: 'erro_autenticacao',
            httpStatus: res.status,
            message: `Credenciais SERPRO rejeitadas (HTTP ${res.status}). Confirme Consumer Key e Consumer Secret.`,
          });
        }
      } catch {
        results.push({
          id: 'serpro',
          nome: 'SERPRO — Consulta CND (RFB / PGFN)',
          status: 'erro_conexao',
          message: 'Não foi possível alcançar o gateway oficial do SERPRO no momento.',
        });
      }
    }
  }

  // 2. Test Infosimples token via zero-cost test endpoint
  if (!providerFilter || providerFilter === 'infosimples') {
    if (!infosimplesToken) {
      results.push({
        id: 'infosimples',
        nome: 'Infosimples API v2 — Certidões Oficiais',
        status: 'nao_configurada',
        message:
          'Token não configurado. Cadastre o Token da API Infosimples em Central de Soluções → Integrações API ou nas variáveis de ambiente do servidor.',
      });
    } else {
      try {
        const res = await fetch('https://api.infosimples.com/api/v2/consultas/infosimples/teste', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Accept: 'application/json',
          },
          body: JSON.stringify({ token: infosimplesToken, timeout: 15 }),
          signal: AbortSignal.timeout(10000),
        });
        const json = (await res.json().catch(() => ({}))) as {
          code?: number;
          code_message?: string;
        };
        if (res.ok && json.code === 200) {
          results.push({
            id: 'infosimples',
            nome: 'Infosimples API v2 — Certidões Oficiais',
            status: 'ok',
            httpStatus: res.status,
            message:
              'Token Infosimples validado com sucesso. Emissão automática pronta para RFB, FGTS, TST, SEFAZ, SINTEGRA, Cartão CNPJ e Simples.',
          });
        } else if (json.code === 601 || json.code === 602 || res.status === 401 || res.status === 403) {
          results.push({
            id: 'infosimples',
            nome: 'Infosimples API v2 — Certidões Oficiais',
            status: 'erro_autenticacao',
            httpStatus: res.status,
            message: `Token Infosimples inválido ou sem permissão (${json.code_message || `HTTP ${res.status}`}).`,
          });
        } else {
          results.push({
            id: 'infosimples',
            nome: 'Infosimples API v2 — Certidões Oficiais',
            status: 'erro_conexao',
            httpStatus: res.status,
            message: `Resposta inesperada da Infosimples (${json.code_message || `HTTP ${res.status}`}).`,
          });
        }
      } catch {
        results.push({
          id: 'infosimples',
          nome: 'Infosimples API v2 — Certidões Oficiais',
          status: 'erro_conexao',
          message: 'Não foi possível alcançar a API Infosimples no momento.',
        });
      }
    }
  }

  return results;
}
