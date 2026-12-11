import { APEX_LOGO_DARK } from '../assets/apexLogos.js';
import {
  AppState,
  Client,
  ProviderConfig,
  ReportEmissionContext,
} from '../types/apex.js';
import { ResolvedDocumentAccountant, resolveDocumentAccountant } from './accountants.js';
import { formatStructuredAddress } from './address.js';
import { resolveClientBrand, resolveOfficeDocumentBrand } from './brandMedia.js';
import { formatDate } from './format.js';
import { isSelfOfficeClient, SELF_OFFICE_CLIENT_ID } from './selfOfficeClient.js';

export interface ResolvedReportIdentity {
  context: ReportEmissionContext;
  /** Primary entity displayed in the header (holder/issuer of the document) */
  companyId: string;
  razaoSocial: string;
  nomeFantasia: string;
  cnpj: string;
  endereco: string;
  telefone: string;
  email: string;
  slogan: string;
  /** Primary logo URL for the header; empty string when no custom logo exists for a client */
  logoUrl: string;
  /** Fallback logo URL (only populated when APEX is the primary issuer, never forces APEX logo as a client's own mark) */
  logoFallbackUrl: string;
  /** True when the entity is an external client company (not APEX) */
  isExternalClient: boolean;
  /**
   * Present when APEX issues a report on behalf of a client (`escritorio_em_nome_cliente`)
   * or when technical accounting attribution is applicable.
   */
  officeAttribution?: {
    officeName: string;
    officeCnpj: string;
    officeContact: string;
    officeEmail: string;
    accountantName: string;
    accountantCrc: string;
    summaryLine: string;
  };
  /** Concise identity summary for footer Line 1 */
  footerCompanyLine: string;
  /** Concise contact/address summary for footer Line 2 */
  footerContactLine: string;
}

const cleanStr = (value?: string | null): string =>
  typeof value === 'string' ? value.replace(/\s+/g, ' ').trim() : '';

export const formatEmissionDateTimeBr = (dateOrIso?: Date | string): string => {
  const dt =
    dateOrIso instanceof Date
      ? dateOrIso
      : dateOrIso
        ? new Date(dateOrIso)
        : new Date();
  if (Number.isNaN(dt.getTime())) {
    const now = new Date();
    return formatEmissionDateTimeBr(now);
  }
  const dd = String(dt.getDate()).padStart(2, '0');
  const mm = String(dt.getMonth() + 1).padStart(2, '0');
  const yyyy = dt.getFullYear();
  const hh = String(dt.getHours()).padStart(2, '0');
  const min = String(dt.getMinutes()).padStart(2, '0');
  return `${dd}/${mm}/${yyyy} ${hh}:${min}`;
};

export const formatEmissionDateBr = (dateOrIso?: Date | string): string => {
  if (typeof dateOrIso === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(dateOrIso)) {
    return formatDate(dateOrIso);
  }
  return formatEmissionDateTimeBr(dateOrIso).slice(0, 10);
};

/**
 * Generates a short deterministic-format verification/authenticity code
 * for reports and documents (e.g. "APEX-7F4A-91C2").
 */
export const generateReportValidationCode = (seedParts: string[]): string => {
  const raw = seedParts.filter(Boolean).join('|') || `${Date.now()}`;
  let h1 = 0x811c9dc5;
  let h2 = 0x9e3779b9;
  for (let i = 0; i < raw.length; i++) {
    const ch = raw.charCodeAt(i);
    h1 ^= ch;
    h1 = Math.imul(h1, 0x01000193) >>> 0;
    h2 ^= ch + (i * 31);
    h2 = Math.imul(h2, 0x85ebca6b) >>> 0;
  }
  const seg1 = h1.toString(16).toUpperCase().padStart(8, '0').slice(0, 4);
  const seg2 = h2.toString(16).toUpperCase().padStart(8, '0').slice(0, 4);
  return `APEX-${seg1}-${seg2}`;
};

/**
 * Resolves the appropriate emission context given the caller area and target client.
 */
export const resolveEmissionContext = (params: {
  sourceArea: 'portal' | 'client_area' | 'office';
  client?: Client | null;
  isInternalOfficeReport?: boolean;
}): ReportEmissionContext => {
  const { sourceArea, client, isInternalOfficeReport } = params;
  if (sourceArea === 'portal') {
    if (client && isSelfOfficeClient(client)) return 'apex_proprio';
    return 'area_cliente';
  }
  if (sourceArea === 'client_area') {
    if (client && isSelfOfficeClient(client)) return 'apex_proprio';
    return client ? 'area_cliente' : 'escritorio_interno';
  }
  if (isInternalOfficeReport || !client) {
    return 'escritorio_interno';
  }
  if (isSelfOfficeClient(client)) {
    return 'apex_proprio';
  }
  return 'escritorio_em_nome_cliente';
};

/**
 * Dynamic Company Identification Resolver — enforces all 4 corporate identity rules:
 * 1. `area_cliente`: Client company's full corporate identity (logo, razão social, nome fantasia, CNPJ, address, phone, email).
 * 2. `escritorio_em_nome_cliente`: Client company as document holder (titular) + APEX attribution as responsible accounting office.
 * 3. `escritorio_interno`: APEX Inteligência Empresarial Ltda. corporate identity.
 * 4. `apex_proprio`: APEX Inteligência Empresarial Ltda. corporate identity as its own client.
 */
export const resolveReportIdentity = (params: {
  context: ReportEmissionContext;
  provider: ProviderConfig;
  client?: Client | null;
  accountant?: ResolvedDocumentAccountant | null;
  state?: AppState;
}): ResolvedReportIdentity => {
  const { context, provider, client } = params;
  const resolvedAccountant =
    params.accountant ||
    (params.state ? resolveDocumentAccountant(params.state) : null);

  const officeBrand = resolveOfficeDocumentBrand(provider);
  const officeRazao = cleanStr(provider.nome) || 'APEX Inteligência Empresarial Ltda.';
  const officeFantasia = cleanStr(officeBrand.title && officeBrand.title !== 'GESTÃO' ? officeBrand.title : '');
  const selfOfficeDoc = params.state?.c.find((c) => isSelfOfficeClient(c))?.doc;
  const officeCnpj = cleanStr(selfOfficeDoc || provider.cpf);
  const officeAddress = cleanStr(
    formatStructuredAddress(provider.enderecoDetalhado, provider.endereco) || provider.endereco,
  );
  const officePhone = cleanStr(provider.contato);
  const officeEmail = cleanStr(provider.email);
  const accNome = cleanStr(resolvedAccountant?.nome || provider.contador);
  const accCrc = cleanStr(resolvedAccountant?.crc);

  const buildOfficeAttribution = () => {
    const parts = [
      officeRazao,
      officeCnpj ? `CNPJ ${officeCnpj}` : '',
      accNome ? `Resp. Técnico: ${accNome}${accCrc ? ` (${accCrc})` : ''}` : '',
    ].filter(Boolean);
    return {
      officeName: officeRazao,
      officeCnpj,
      officeContact: officePhone,
      officeEmail,
      accountantName: accNome,
      accountantCrc: accCrc,
      summaryLine: `Contabilidade responsável: ${parts.join(' · ')}`,
    };
  };

  // Context 3 & 4: APEX Inteligência Empresarial Ltda.
  if (
    context === 'escritorio_interno' ||
    context === 'apex_proprio' ||
    !client ||
    isSelfOfficeClient(client)
  ) {
    const effectiveContext: ReportEmissionContext =
      context === 'apex_proprio' || (client && isSelfOfficeClient(client))
        ? 'apex_proprio'
        : 'escritorio_interno';
    const razaoSocial = cleanStr(client?.nome) || officeRazao;
    const nomeFantasia = cleanStr(client?.brand?.title) || officeFantasia;
    const cnpj = cleanStr(client?.doc) || officeCnpj;
    const endereco =
      cleanStr(
        client
          ? formatStructuredAddress(client.enderecoDetalhado, client.end) || client.end
          : '',
      ) || officeAddress;
    const telefone = cleanStr(client?.tel) || officePhone;
    const email = cleanStr(client?.email) || officeEmail;
    const logoUrl = cleanStr(client?.brand?.logoUrl) || officeBrand.logoUrl;

    const footerCompanyLine = [razaoSocial, cnpj ? `CNPJ ${cnpj}` : '']
      .filter(Boolean)
      .join(' · ');
    const footerContactLine = [telefone, email, accNome ? `Resp. Técnico: ${accNome}${accCrc ? ` · ${accCrc}` : ''}` : '']
      .filter(Boolean)
      .join(' · ');

    return {
      context: effectiveContext,
      companyId: client?.id || SELF_OFFICE_CLIENT_ID,
      razaoSocial,
      nomeFantasia,
      cnpj,
      endereco,
      telefone,
      email,
      slogan: officeBrand.slogan,
      logoUrl,
      logoFallbackUrl: APEX_LOGO_DARK,
      isExternalClient: false,
      officeAttribution: buildOfficeAttribution(),
      footerCompanyLine,
      footerContactLine,
    };
  }

  // Context 1 & 2: External Client Company (either emitted directly in Client Area, or by APEX on behalf of client)
  const clientBrand = resolveClientBrand(client);
  const razaoSocial = cleanStr(client.nome) || 'Empresa Cliente';
  const nomeFantasia =
    cleanStr(clientBrand.title) &&
    cleanStr(clientBrand.title).toLowerCase() !== razaoSocial.toLowerCase()
      ? cleanStr(clientBrand.title)
      : '';
  const cnpj = cleanStr(client.doc);
  const endereco = cleanStr(
    formatStructuredAddress(client.enderecoDetalhado, client.end) || client.end,
  );
  const telefone = cleanStr(client.tel);
  const email = cleanStr(client.email);
  const clientLogoUrl = cleanStr(clientBrand.logoUrl);

  const isOnBehalf = context === 'escritorio_em_nome_cliente';
  const officeAttr = isOnBehalf ? buildOfficeAttribution() : undefined;

  const footerCompanyLine = [razaoSocial, cnpj ? `CNPJ/CPF ${cnpj}` : '']
    .filter(Boolean)
    .join(' · ');
  const footerContactLine = isOnBehalf
    ? [
        [telefone, email].filter(Boolean).join(' · '),
        officeAttr?.summaryLine || '',
      ]
        .filter(Boolean)
        .join(' · ')
    : [telefone, email, endereco].filter(Boolean).join(' · ');

  return {
    context,
    companyId: client.id,
    razaoSocial,
    nomeFantasia,
    cnpj,
    endereco,
    telefone,
    email,
    slogan: cleanStr(clientBrand.slogan),
    // Strict brand isolation: never force APEX logo as an external client's logo in area_cliente
    logoUrl: clientLogoUrl,
    logoFallbackUrl: '',
    isExternalClient: true,
    officeAttribution: officeAttr,
    footerCompanyLine,
    footerContactLine,
  };
};
