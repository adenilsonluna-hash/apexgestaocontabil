import {
  AppState,
  Client,
  ClientFinancialBill,
  CompanyCustomer,
  CompanyCustomerCategory,
  CompanyCustomerPersonType,
  CompanyCustomerStatus,
  LedgerEntry,
} from '../types/apex.js';
import { formatStructuredAddress } from './address.js';
import { isSelfOfficeClient, SELF_OFFICE_CLIENT_ID } from './selfOfficeClient.js';

export const COMPANY_CUSTOMER_CATEGORIES: Array<{
  value: CompanyCustomerCategory;
  label: string;
  shortLabel: string;
}> = [
  { value: 'comercio', label: 'Comércio & Varejo', shortLabel: 'Comércio' },
  { value: 'servicos', label: 'Prestação de Serviços', shortLabel: 'Serviços' },
  { value: 'industria', label: 'Indústria & Atacado', shortLabel: 'Indústria' },
  { value: 'consumidor_final', label: 'Consumidor Final (PF)', shortLabel: 'Consumidor' },
  { value: 'governo', label: 'Órgão Público / Institucional', shortLabel: 'Governo' },
  { value: 'parceiro', label: 'Parceiro / Contrato Recorrente', shortLabel: 'Parceiro' },
  { value: 'outros', label: 'Outros Clientes', shortLabel: 'Outros' },
];

export const COMPANY_CUSTOMER_STATUS_META: Record<
  CompanyCustomerStatus,
  { label: string; tone: 'success' | 'neutral' }
> = {
  ativo: { label: 'Ativo', tone: 'success' },
  inativo: { label: 'Inativo', tone: 'neutral' },
};

export const COMPANY_CUSTOMER_PAYMENT_TERMS = [
  'À vista',
  '7 dias',
  '14 dias',
  '15 dias',
  '30 dias',
  '30/60 dias',
  '30/60/90 dias',
  'Mensal (dia fixo)',
  'Conforme contrato',
];

export function customerDigitsOnly(value?: string | null): string {
  return String(value || '').replace(/\D/g, '');
}

const normalizeNameKey = (value?: string | null): string =>
  String(value || '')
    .trim()
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/\s+/g, ' ');

export function getCompanyCustomerCategoryLabel(category?: CompanyCustomerCategory): string {
  return COMPANY_CUSTOMER_CATEGORIES.find((c) => c.value === category)?.label || 'Outros Clientes';
}

export function getCompanyCustomerCategoryShortLabel(category?: CompanyCustomerCategory): string {
  return COMPANY_CUSTOMER_CATEGORIES.find((c) => c.value === category)?.shortLabel || 'Outros';
}

/**
 * Generates the next sequential customer code per company in the format CL-0001, CL-0002...
 */
export function generateNextCompanyCustomerCode(
  existing: readonly Pick<CompanyCustomer, 'codigo' | 'cli'>[],
  companyId?: string,
): string {
  const cleanCompanyId = String(companyId || '').trim();
  let maxNum = 0;
  for (const item of existing || []) {
    if (cleanCompanyId && String(item.cli || '').trim() !== cleanCompanyId) {
      continue;
    }
    const match = String(item.codigo || '').match(/(\d+)/);
    if (match) {
      const n = Number(match[1]);
      if (Number.isFinite(n) && n > maxNum) {
        maxNum = n;
      }
    }
  }
  return `CL-${String(maxNum + 1).padStart(4, '0')}`;
}

export function ensureCompanyCustomersHaveCodes(
  customers: readonly CompanyCustomer[],
): CompanyCustomer[] {
  const out: CompanyCustomer[] = [];
  for (const item of customers || []) {
    const cleanCode = String(item.codigo || '').trim();
    if (cleanCode) {
      out.push(item);
    } else {
      out.push({
        ...item,
        codigo: generateNextCompanyCustomerCode(out, item.cli),
      });
    }
  }
  return out;
}

export function mapOfficeClientToCompanyCustomer(
  officeClient: Client,
  apexClientId: string = SELF_OFFICE_CLIENT_ID,
): CompanyCustomer {
  const docDigits = customerDigitsOnly(officeClient.doc);
  const tipoPessoa: CompanyCustomerPersonType = docDigits.length === 11 ? 'pf' : 'pj';
  return {
    id: `office-client-${officeClient.id}`,
    codigo: String(officeClient.codigo || '').trim() || 'CLI',
    cli: apexClientId,
    tipoPessoa,
    nome: String(officeClient.nome || '').trim(),
    documento: String(officeClient.doc || '').trim() || undefined,
    categoria: 'parceiro',
    status: officeClient.st === 'inativo' ? 'inativo' : 'ativo',
    telefone: String(officeClient.tel || '').trim() || undefined,
    whatsapp: String(officeClient.tel || '').trim() || undefined,
    email: String(officeClient.email || '').trim() || undefined,
    endereco: String(officeClient.end || '').trim() || undefined,
    enderecoDetalhado: officeClient.enderecoDetalhado
      ? { ...officeClient.enderecoDetalhado }
      : undefined,
    condicaoPagamento: 'Mensal (dia fixo)',
    observacoes: String(officeClient.obs || '').trim() || undefined,
    linkedOfficeClientId: officeClient.id,
    origem: 'escritorio',
    criadoEm: officeClient.atualizadoEm || officeClient.dataAbertura || '',
    atualizadoEm: officeClient.atualizadoEm,
    modelo: officeClient.modelo,
  };
}

/**
 * Resolves all customers belonging strictly to `companyId`.
 * - For external client companies: strictly returns only records in `state.companyCustomers`
 *   where `cli === companyId` (zero cross-company leakage).
 * - For APEX Inteligência Empresarial Ltda. (self-office): includes both direct records in
 *   `state.companyCustomers` for APEX and all external companies registered in `state.c`
 *   (deduplicated by `linkedOfficeClientId`, document digits, or normalized name).
 */
export function resolveCompanyCustomersForCompany(
  state: Pick<AppState, 'c' | 'companyCustomers'>,
  companyId?: string | null,
): CompanyCustomer[] {
  const cleanId = String(companyId || '').trim();
  if (!cleanId) return [];

  const direct = (state.companyCustomers || []).filter(
    (item) => String(item.cli || '').trim() === cleanId,
  );

  const targetClient = (state.c || []).find((c) => c.id === cleanId);
  const isApex = targetClient ? isSelfOfficeClient(targetClient) : cleanId === SELF_OFFICE_CLIENT_ID;

  if (!isApex) {
    return [...direct].sort((a, b) => a.nome.localeCompare(b.nome, 'pt-BR'));
  }

  const seenOfficeIds = new Set<string>();
  const seenDocs = new Set<string>();
  const seenNames = new Set<string>();

  for (const item of direct) {
    if (item.linkedOfficeClientId) seenOfficeIds.add(item.linkedOfficeClientId);
    const digits = customerDigitsOnly(item.documento);
    if (digits) seenDocs.add(digits);
    const nameKey = normalizeNameKey(item.nome);
    if (nameKey) seenNames.add(nameKey);
  }

  const syncedFromOffice: CompanyCustomer[] = [];
  for (const officeClient of state.c || []) {
    if (isSelfOfficeClient(officeClient)) continue;
    if (seenOfficeIds.has(officeClient.id)) continue;
    const digits = customerDigitsOnly(officeClient.doc);
    if (digits && seenDocs.has(digits)) continue;
    const nameKey = normalizeNameKey(officeClient.nome);
    if (nameKey && seenNames.has(nameKey)) continue;

    seenOfficeIds.add(officeClient.id);
    if (digits) seenDocs.add(digits);
    if (nameKey) seenNames.add(nameKey);
    syncedFromOffice.push(mapOfficeClientToCompanyCustomer(officeClient, cleanId));
  }

  return [...direct, ...syncedFromOffice].sort((a, b) =>
    a.nome.localeCompare(b.nome, 'pt-BR'),
  );
}

export interface CompanyCustomerValidationResult {
  valid: boolean;
  errors: string[];
}

export function validateCompanyCustomerInput(
  input: Partial<CompanyCustomer>,
  existingForCompany: readonly CompanyCustomer[] = [],
  editingId?: string,
): CompanyCustomerValidationResult {
  const errors: string[] = [];
  const nome = String(input.nome || '').trim();
  if (nome.length < 2) {
    errors.push('Informe o Nome ou Razão Social do cliente.');
  }

  const docDigits = customerDigitsOnly(input.documento);
  if (docDigits) {
    if (input.tipoPessoa === 'pj' && docDigits.length !== 14) {
      errors.push('O CNPJ do cliente deve conter 14 dígitos.');
    } else if (input.tipoPessoa === 'pf' && docDigits.length !== 11) {
      errors.push('O CPF do cliente deve conter 11 dígitos.');
    }

    const duplicate = (existingForCompany || []).find(
      (item) =>
        item.id !== editingId &&
        customerDigitsOnly(item.documento) === docDigits,
    );
    if (duplicate) {
      errors.push(
        `Já existe um cliente cadastrado nesta empresa com este documento (${duplicate.codigo} · ${duplicate.nome}).`,
      );
    }
  }

  const email = String(input.email || '').trim();
  if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    errors.push('Informe um e-mail válido.');
  }

  return { valid: errors.length === 0, errors };
}

export function normalizeCompanyCustomerRecord(
  input: Omit<CompanyCustomer, 'id' | 'codigo' | 'criadoEm'> & {
    id: string;
    codigo?: string;
    criadoEm?: string;
  },
  existingAll: readonly CompanyCustomer[],
  nowIso: string,
): CompanyCustomer {
  const formattedAddress = input.enderecoDetalhado
    ? formatStructuredAddress(input.enderecoDetalhado)
    : '';
  const cleanAddress = formattedAddress || String(input.endereco || '').trim();
  const cleanCli = String(input.cli || '').trim();

  return {
    ...input,
    id: input.id,
    codigo:
      String(input.codigo || '').trim() ||
      generateNextCompanyCustomerCode(existingAll, cleanCli),
    cli: cleanCli,
    tipoPessoa: input.tipoPessoa || 'pj',
    nome: String(input.nome || '').trim(),
    nomeFantasia: String(input.nomeFantasia || '').trim() || undefined,
    documento: String(input.documento || '').trim() || undefined,
    inscricaoEstadual: String(input.inscricaoEstadual || '').trim() || undefined,
    inscricaoMunicipal: String(input.inscricaoMunicipal || '').trim() || undefined,
    categoria: input.categoria || 'comercio',
    status: input.status || 'ativo',
    contatoNome: String(input.contatoNome || '').trim() || undefined,
    telefone: String(input.telefone || '').trim() || undefined,
    whatsapp: String(input.whatsapp || '').trim() || undefined,
    email: String(input.email || '').trim() || undefined,
    endereco: cleanAddress || undefined,
    enderecoDetalhado: input.enderecoDetalhado,
    condicaoPagamento: String(input.condicaoPagamento || '').trim() || undefined,
    formaPagamentoPreferencial:
      String(input.formaPagamentoPreferencial || '').trim() || undefined,
    limiteCredito:
      typeof input.limiteCredito === 'number' && Number.isFinite(input.limiteCredito)
        ? Math.max(0, input.limiteCredito)
        : undefined,
    observacoes: String(input.observacoes || '').trim() || undefined,
    origem: input.origem || 'cliente',
    criadoEm: input.criadoEm || nowIso,
    atualizadoEm: nowIso,
    criadoPor: input.criadoPor,
  };
}

export interface CompanyCustomerFilterOptions {
  search?: string;
  status?: CompanyCustomerStatus | 'todos';
  tipoPessoa?: CompanyCustomerPersonType | 'todos';
  categoria?: CompanyCustomerCategory | 'todas';
}

export function filterCompanyCustomers(
  customers: readonly CompanyCustomer[],
  opts: CompanyCustomerFilterOptions,
): CompanyCustomer[] {
  const q = String(opts.search || '')
    .trim()
    .toLowerCase();
  const qDigits = customerDigitsOnly(q);

  return (customers || []).filter((item) => {
    if (opts.status && opts.status !== 'todos' && item.status !== opts.status) {
      return false;
    }
    if (opts.tipoPessoa && opts.tipoPessoa !== 'todos' && item.tipoPessoa !== opts.tipoPessoa) {
      return false;
    }
    if (opts.categoria && opts.categoria !== 'todas' && item.categoria !== opts.categoria) {
      return false;
    }
    if (!q) return true;

    const hay = [
      item.codigo,
      item.nome,
      item.nomeFantasia,
      item.documento,
      item.contatoNome,
      item.email,
      item.telefone,
      item.whatsapp,
      item.endereco,
      getCompanyCustomerCategoryLabel(item.categoria),
    ]
      .filter(Boolean)
      .join(' ')
      .toLowerCase();

    if (hay.includes(q)) return true;
    if (qDigits && customerDigitsOnly(item.documento).includes(qDigits)) return true;
    return false;
  });
}

export interface CompanyCustomersKpis {
  total: number;
  ativos: number;
  inativos: number;
  pj: number;
  pf: number;
  carteiraApex: number;
  totalReceberAberto: number;
  countReceberAberto: number;
}

export function buildCompanyCustomersKpis(
  customers: readonly CompanyCustomer[],
  bills: readonly ClientFinancialBill[] = [],
  ledgerEntries: readonly LedgerEntry[] = [],
): CompanyCustomersKpis {
  const total = customers.length;
  const ativos = customers.filter((c) => c.status === 'ativo').length;
  const inativos = total - ativos;
  const pj = customers.filter((c) => c.tipoPessoa === 'pj').length;
  const pf = total - pj;
  const carteiraApex = customers.filter((c) => Boolean(c.linkedOfficeClientId)).length;

  const customerNameKeys = new Set<string>();
  const customerOfficeIds = new Set<string>();
  for (const c of customers) {
    const k1 = normalizeNameKey(c.nome);
    const k2 = normalizeNameKey(c.nomeFantasia);
    if (k1) customerNameKeys.add(k1);
    if (k2) customerNameKeys.add(k2);
    if (c.linkedOfficeClientId) customerOfficeIds.add(c.linkedOfficeClientId);
  }

  let totalReceberAberto = 0;
  let countReceberAberto = 0;

  for (const bill of bills || []) {
    if (bill.tipo !== 'receber' || bill.pagoEm) continue;
    const key = normalizeNameKey(bill.contraparte);
    if (key && customerNameKeys.has(key)) {
      totalReceberAberto += Number(bill.valor || 0);
      countReceberAberto += 1;
    }
  }

  for (const entry of ledgerEntries || []) {
    if (entry.tipo !== 'r' || entry.pago) continue;
    if (entry.cli && customerOfficeIds.has(entry.cli)) {
      totalReceberAberto += Number(entry.valor || 0);
      countReceberAberto += 1;
    }
  }

  return {
    total,
    ativos,
    inativos,
    pj,
    pf,
    carteiraApex,
    totalReceberAberto,
    countReceberAberto,
  };
}

export function buildCompanyCustomersCsv(customers: readonly CompanyCustomer[]): string {
  const headers = [
    'Codigo',
    'Tipo',
    'Nome / Razao Social',
    'Nome Fantasia',
    'CPF / CNPJ',
    'Categoria',
    'Situacao',
    'Contato',
    'Telefone',
    'WhatsApp',
    'E-mail',
    'Condicao Pagamento',
    'Forma Pagamento',
    'Endereco',
    'Origem',
  ];

  const escapeCsv = (val?: string | number | null): string => {
    const s = String(val ?? '').replace(/"/g, '""');
    return `"${s}"`;
  };

  const rows = (customers || []).map((c) =>
    [
      c.codigo,
      c.tipoPessoa === 'pj' ? 'PJ' : 'PF',
      c.nome,
      c.nomeFantasia || '',
      c.documento || '',
      getCompanyCustomerCategoryLabel(c.categoria),
      COMPANY_CUSTOMER_STATUS_META[c.status]?.label || c.status,
      c.contatoNome || '',
      c.telefone || '',
      c.whatsapp || '',
      c.email || '',
      c.condicaoPagamento || '',
      c.formaPagamentoPreferencial || '',
      c.endereco || '',
      c.linkedOfficeClientId ? 'Carteira APEX' : c.origem === 'escritorio' ? 'Escritorio' : 'Portal da Empresa',
    ]
      .map(escapeCsv)
      .join(';'),
  );

  return '\uFEFF' + [headers.map(escapeCsv).join(';'), ...rows].join('\n');
}

export function buildDefaultDemoCompanyCustomers(
  companyId: string,
  nowIso: string,
): CompanyCustomer[] {
  return [
    {
      id: `modelo-cust-${companyId}-1`,
      codigo: 'CL-0001',
      cli: companyId,
      tipoPessoa: 'pj',
      nome: 'Supermercado Vale do Juruá Ltda (exemplo)',
      nomeFantasia: 'Vale do Juruá Supermercados',
      documento: '21.444.555/0001-82',
      inscricaoEstadual: '01.089.321/001-44',
      categoria: 'comercio',
      status: 'ativo',
      contatoNome: 'Carla Menezes',
      telefone: '(68) 3322-7740',
      whatsapp: '(68) 99944-7740',
      email: 'compras@valedojurua.com.br',
      endereco: 'Av. Rodrigues Alves, nº 890, Centro, CEP 69980-000, Cruzeiro do Sul/AC',
      enderecoDetalhado: {
        cep: '69980-000',
        logradouro: 'Av. Rodrigues Alves',
        numero: '890',
        complemento: 'Loja A',
        bairro: 'Centro',
        cidade: 'Cruzeiro do Sul',
        uf: 'AC',
      },
      condicaoPagamento: '30 dias',
      formaPagamentoPreferencial: 'Pix',
      limiteCredito: 18000,
      observacoes: 'Cliente recorrente de pedidos mensais com faturamento via PIX.',
      origem: 'cliente',
      criadoEm: nowIso,
      atualizadoEm: nowIso,
      criadoPor: 'Administrador',
      modelo: true,
    },
    {
      id: `modelo-cust-${companyId}-2`,
      codigo: 'CL-0002',
      cli: companyId,
      tipoPessoa: 'pf',
      nome: 'Mariana Souza Ferreira (exemplo)',
      documento: '312.456.789-00',
      categoria: 'consumidor_final',
      status: 'ativo',
      telefone: '(68) 99918-5521',
      whatsapp: '(68) 99918-5521',
      email: 'mariana.ferreira@exemplo.com.br',
      endereco: 'Rua Copacabana, nº 145, Bairro Remanso, CEP 69980-000, Cruzeiro do Sul/AC',
      enderecoDetalhado: {
        cep: '69980-000',
        logradouro: 'Rua Copacabana',
        numero: '145',
        complemento: '',
        bairro: 'Remanso',
        cidade: 'Cruzeiro do Sul',
        uf: 'AC',
      },
      condicaoPagamento: 'À vista',
      formaPagamentoPreferencial: 'Pix',
      observacoes: 'Cadastro pessoa física para emissão rápida de recibos e orçamentos.',
      origem: 'cliente',
      criadoEm: nowIso,
      atualizadoEm: nowIso,
      criadoPor: 'Administrador',
      modelo: true,
    },
  ];
}
