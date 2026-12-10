import {
  ClientFinancialBill,
  LedgerEntry,
  Supplier,
  SupplierAccountType,
  SupplierCategory,
  SupplierStatus,
} from '../types/apex';
import { formatStructuredAddress } from './address';
import { SELF_OFFICE_CLIENT_ID } from './selfOfficeClient';

export const SUPPLIER_CATEGORIES: Array<{
  value: SupplierCategory;
  label: string;
  shortLabel: string;
}> = [
  { value: 'mercadorias', label: 'Mercadorias & Estoque', shortLabel: 'Mercadorias' },
  { value: 'servicos', label: 'Serviços Terceirizados', shortLabel: 'Serviços' },
  { value: 'tecnologia', label: 'Tecnologia & Software', shortLabel: 'Tecnologia' },
  { value: 'utilidades', label: 'Utilidades (Energia, Água, Telecom)', shortLabel: 'Utilidades' },
  { value: 'logistica', label: 'Logística, Transporte & Frete', shortLabel: 'Logística' },
  { value: 'imoveis', label: 'Imóveis, Aluguel & Condomínio', shortLabel: 'Imóveis' },
  { value: 'insumos', label: 'Insumos & Materiais de Consumo', shortLabel: 'Insumos' },
  { value: 'impostos', label: 'Órgãos Públicos, Impostos & Taxas', shortLabel: 'Órgãos / Taxas' },
  { value: 'outros', label: 'Outros Fornecedores', shortLabel: 'Outros' },
];

export const SUPPLIER_STATUS_META: Record<
  SupplierStatus,
  { label: string; tone: 'success' | 'warning' | 'neutral' | 'danger' }
> = {
  ativo: { label: 'Ativo', tone: 'success' },
  homologacao: { label: 'Em homologação', tone: 'warning' },
  inativo: { label: 'Inativo', tone: 'neutral' },
  bloqueado: { label: 'Bloqueado', tone: 'danger' },
};

export const SUPPLIER_PAYMENT_TERMS = [
  'À vista',
  '7 dias',
  '14 dias',
  '15 dias',
  '28 dias',
  '30 dias',
  '30/60 dias',
  '30/60/90 dias',
  '45 dias',
  '60 dias',
  'Mensal (dia fixo)',
  'Conforme contrato',
];

export const SUPPLIER_ACCOUNT_TYPES: Array<{ value: SupplierAccountType; label: string }> = [
  { value: 'corrente', label: 'Conta Corrente' },
  { value: 'poupanca', label: 'Conta Poupança' },
  { value: 'pagamento', label: 'Conta de Pagamento / Digital' },
];

export const SUPPLIER_TAX_REGIMES: Array<{
  value: NonNullable<NonNullable<Supplier['dadosFiscais']>['regimeTributario']>;
  label: string;
}> = [
  { value: 'simples_nacional', label: 'Simples Nacional' },
  { value: 'lucro_presumido', label: 'Lucro Presumido' },
  { value: 'lucro_real', label: 'Lucro Real' },
  { value: 'mei', label: 'MEI' },
  { value: 'isento', label: 'Isento / Imune / Órgão Público' },
  { value: 'pessoa_fisica', label: 'Pessoa Física / Autônomo' },
];

export function getSupplierCategoryLabel(category?: SupplierCategory): string {
  return SUPPLIER_CATEGORIES.find((c) => c.value === category)?.label || 'Outros Fornecedores';
}

export function getSupplierCategoryShortLabel(category?: SupplierCategory): string {
  return SUPPLIER_CATEGORIES.find((c) => c.value === category)?.shortLabel || 'Outros';
}

export function getSupplierRegimeLabel(
  regime?: NonNullable<Supplier['dadosFiscais']>['regimeTributario'],
): string {
  if (!regime) return 'Não informado';
  return SUPPLIER_TAX_REGIMES.find((r) => r.value === regime)?.label || regime;
}

export function getSupplierRetentionsList(supplier: Pick<Supplier, 'dadosFiscais'>): string[] {
  const f = supplier.dadosFiscais;
  if (!f) return [];
  const out: string[] = [];
  if (f.retencaoIss) out.push('ISS');
  if (f.retencaoIrrf) out.push('IRRF');
  if (f.retencaoCsrf) out.push('CSRF (PIS/COFINS/CSLL)');
  if (f.retencaoInss) out.push('INSS');
  return out;
}

export function digitsOnly(value?: string | null): string {
  return String(value || '').replace(/\D/g, '');
}

/**
 * Generates the next sequential supplier code in the format FOR-0001, FOR-0002...
 */
export function generateNextSupplierCode(existing: readonly Pick<Supplier, 'codigo'>[]): string {
  let maxNum = 0;
  for (const item of existing || []) {
    const match = String(item.codigo || '').match(/(\d+)/);
    if (match) {
      const n = Number(match[1]);
      if (Number.isFinite(n) && n > maxNum) {
        maxNum = n;
      }
    }
  }
  return `FOR-${String(maxNum + 1).padStart(4, '0')}`;
}

export function ensureSuppliersHaveCodes(suppliers: readonly Supplier[]): Supplier[] {
  const out: Supplier[] = [];
  for (const sup of suppliers || []) {
    const cleanCode = String(sup.codigo || '').trim();
    if (cleanCode) {
      out.push(sup);
    } else {
      out.push({
        ...sup,
        codigo: generateNextSupplierCode(out),
      });
    }
  }
  return out;
}

export interface SupplierValidationResult {
  valid: boolean;
  errors: string[];
}

export function validateSupplierInput(
  input: Partial<Supplier>,
  existing: readonly Supplier[] = [],
  editingId?: string,
): SupplierValidationResult {
  const errors: string[] = [];
  const razao = String(input.razaoSocial || '').trim();
  if (razao.length < 2) {
    errors.push('Informe a Razão Social ou Nome Completo do fornecedor.');
  }

  const docDigits = digitsOnly(input.documento);
  if (docDigits) {
    if (input.tipoPessoa === 'pj' && docDigits.length !== 14) {
      errors.push('O CNPJ do fornecedor deve conter 14 dígitos.');
    } else if (input.tipoPessoa === 'pf' && docDigits.length !== 11) {
      errors.push('O CPF do fornecedor deve conter 11 dígitos.');
    }

    const targetCli = String(input.cli || SELF_OFFICE_CLIENT_ID).trim();
    const duplicate = (existing || []).find(
      (s) =>
        s.id !== editingId &&
        digitsOnly(s.documento) === docDigits &&
        String(s.cli || SELF_OFFICE_CLIENT_ID).trim() === targetCli,
    );
    if (duplicate) {
      errors.push(
        `Já existe um fornecedor cadastrado com este documento (${duplicate.codigo} · ${duplicate.razaoSocial}).`,
      );
    }
  }

  const email = String(input.email || '').trim();
  if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    errors.push('Informe um e-mail principal válido.');
  }

  const finEmail = String(input.emailFinanceiro || '').trim();
  if (finEmail && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(finEmail)) {
    errors.push('Informe um e-mail financeiro válido.');
  }

  return { valid: errors.length === 0, errors };
}

export function normalizeSupplierRecord(
  input: Omit<Supplier, 'id' | 'codigo' | 'criadoEm'> & {
    id: string;
    codigo?: string;
    criadoEm?: string;
  },
  existing: readonly Supplier[],
  nowIso: string,
): Supplier {
  const formattedAddress = input.enderecoDetalhado
    ? formatStructuredAddress(input.enderecoDetalhado)
    : '';
  const cleanAddress = formattedAddress || String(input.endereco || '').trim();
  const cleanCli = String(input.cli || '').trim() || SELF_OFFICE_CLIENT_ID;

  return {
    ...input,
    id: input.id,
    codigo: String(input.codigo || '').trim() || generateNextSupplierCode(existing),
    cli: cleanCli,
    visivelPortal: input.visivelPortal ?? true,
    tipoPessoa: input.tipoPessoa || 'pj',
    razaoSocial: String(input.razaoSocial || '').trim(),
    nomeFantasia: String(input.nomeFantasia || '').trim() || undefined,
    documento: String(input.documento || '').trim() || undefined,
    categoria: input.categoria || 'servicos',
    status: input.status || 'ativo',
    contatoNome: String(input.contatoNome || '').trim() || undefined,
    contatoCargo: String(input.contatoCargo || '').trim() || undefined,
    telefone: String(input.telefone || '').trim() || undefined,
    whatsapp: String(input.whatsapp || '').trim() || undefined,
    email: String(input.email || '').trim() || undefined,
    emailFinanceiro: String(input.emailFinanceiro || '').trim() || undefined,
    site: String(input.site || '').trim() || undefined,
    endereco: cleanAddress || undefined,
    enderecoDetalhado: input.enderecoDetalhado,
    dadosBancarios: input.dadosBancarios,
    dadosFiscais: input.dadosFiscais,
    condicoesComerciais: String(input.condicoesComerciais || '').trim() || undefined,
    observacoes: String(input.observacoes || '').trim() || undefined,
    origem: input.origem || 'escritorio',
    criadoEm: input.criadoEm || nowIso,
    atualizadoEm: nowIso,
    criadoPor: input.criadoPor,
  };
}

export interface SupplierFilterOptions {
  search?: string;
  category?: SupplierCategory | 'todas';
  status?: SupplierStatus | 'todos';
  companyId?: string;
  portalOnly?: boolean;
}

export function filterSuppliers(
  suppliers: readonly Supplier[],
  opts: SupplierFilterOptions,
): Supplier[] {
  const q = String(opts.search || '')
    .trim()
    .toLowerCase();
  const qDigits = digitsOnly(q);

  return (suppliers || [])
    .filter((s) => {
      if (opts.companyId) {
        const supCli = String(s.cli || SELF_OFFICE_CLIENT_ID).trim();
        if (supCli !== opts.companyId) return false;
      }
      if (opts.portalOnly && s.visivelPortal === false) {
        return false;
      }
      if (opts.category && opts.category !== 'todas' && s.categoria !== opts.category) {
        return false;
      }
      if (opts.status && opts.status !== 'todos' && s.status !== opts.status) {
        return false;
      }
      if (q) {
        const haystack = [
          s.codigo,
          s.razaoSocial,
          s.nomeFantasia,
          s.documento,
          s.contatoNome,
          s.email,
          s.telefone,
          s.whatsapp,
          s.endereco,
          s.enderecoDetalhado?.cidade,
          s.enderecoDetalhado?.uf,
          s.dadosBancarios?.pixChave,
          getSupplierCategoryLabel(s.categoria),
        ]
          .filter(Boolean)
          .join(' ')
          .toLowerCase();
        const docMatch = qDigits.length >= 3 && digitsOnly(s.documento).includes(qDigits);
        if (!haystack.includes(q) && !docMatch) return false;
      }
      return true;
    })
    .sort((a, b) => a.razaoSocial.localeCompare(b.razaoSocial, 'pt-BR'));
}

export interface SupplierPayablesSummary {
  totalCount: number;
  openCount: number;
  paidCount: number;
  openAmount: number;
  paidAmount: number;
  totalAmount: number;
}

function matchesSupplierByTextOrDoc(
  supplier: Supplier,
  targetSupplierId?: string,
  targetName?: string,
  targetDoc?: string,
): boolean {
  if (targetSupplierId && targetSupplierId === supplier.id) return true;
  const supDoc = digitsOnly(supplier.documento);
  const entryDoc = digitsOnly(targetDoc);
  if (supDoc && entryDoc && supDoc === entryDoc) return true;
  const entryName = String(targetName || '')
    .trim()
    .toLowerCase();
  if (!entryName) return false;
  const razao = supplier.razaoSocial.trim().toLowerCase();
  const fantasia = (supplier.nomeFantasia || '').trim().toLowerCase();
  return entryName === razao || (Boolean(fantasia) && entryName === fantasia);
}

/**
 * Computes real open & paid payables linked to a supplier from both Office Ledger (`l`)
 * and Client Portal Bills (`clientFinancialBills`), respecting company isolation.
 */
export function computeSupplierPayablesSummary(
  supplier: Supplier,
  ledgerEntries: readonly LedgerEntry[] = [],
  clientBills: readonly ClientFinancialBill[] = [],
): SupplierPayablesSummary {
  const supCli = String(supplier.cli || SELF_OFFICE_CLIENT_ID).trim();
  let totalCount = 0;
  let openCount = 0;
  let paidCount = 0;
  let openAmount = 0;
  let paidAmount = 0;

  for (const entry of ledgerEntries || []) {
    if (entry.tipo !== 'p') continue;
    const entryCli = String(entry.cli || SELF_OFFICE_CLIENT_ID).trim();
    if (entryCli !== supCli) continue;
    if (!matchesSupplierByTextOrDoc(supplier, entry.supplierId, entry.forn, entry.fornDoc)) {
      continue;
    }
    totalCount += 1;
    const paidPartials = (entry.baixas || []).reduce((acc, b) => acc + (Number(b.valor) || 0), 0);
    const val = Number(entry.valor) || 0;
    if (entry.pago) {
      paidCount += 1;
      paidAmount += val;
    } else if (paidPartials > 0 && paidPartials < val) {
      openCount += 1;
      paidAmount += paidPartials;
      openAmount += Math.max(0, val - paidPartials);
    } else {
      openCount += 1;
      openAmount += val;
    }
  }

  for (const bill of clientBills || []) {
    if (bill.tipo !== 'pagar') continue;
    if (String(bill.cli || '').trim() !== supCli) continue;
    if (!matchesSupplierByTextOrDoc(supplier, undefined, bill.contraparte, undefined)) {
      continue;
    }
    totalCount += 1;
    const val = Number(bill.valor) || 0;
    if (bill.pagoEm) {
      paidCount += 1;
      paidAmount += val;
    } else {
      openCount += 1;
      openAmount += val;
    }
  }

  return {
    totalCount,
    openCount,
    paidCount,
    openAmount,
    paidAmount,
    totalAmount: openAmount + paidAmount,
  };
}

export interface SupplierKpis {
  total: number;
  ativos: number;
  homologacao: number;
  bloqueadosOuInativos: number;
  comPix: number;
  totalEmAberto: number;
}

export function buildSupplierKpis(
  suppliers: readonly Supplier[],
  ledgerEntries: readonly LedgerEntry[] = [],
  clientBills: readonly ClientFinancialBill[] = [],
): SupplierKpis {
  let ativos = 0;
  let homologacao = 0;
  let bloqueadosOuInativos = 0;
  let comPix = 0;
  let totalEmAberto = 0;

  for (const s of suppliers || []) {
    if (s.status === 'ativo') ativos += 1;
    else if (s.status === 'homologacao') homologacao += 1;
    else bloqueadosOuInativos += 1;

    if (String(s.dadosBancarios?.pixChave || '').trim()) {
      comPix += 1;
    }

    const summary = computeSupplierPayablesSummary(s, ledgerEntries, clientBills);
    totalEmAberto += summary.openAmount;
  }

  return {
    total: (suppliers || []).length,
    ativos,
    homologacao,
    bloqueadosOuInativos,
    comPix,
    totalEmAberto,
  };
}

function escapeCsvCell(value: unknown): string {
  const s = String(value ?? '').replace(/\r?\n/g, ' ');
  if (s.includes(';') || s.includes('"')) {
    return `"${s.replace(/"/g, '""')}"`;
  }
  return s;
}

export function buildSuppliersCsv(
  suppliers: readonly Supplier[],
  resolveCompanyName?: (cliId?: string) => string,
): string {
  const headers = [
    'Código',
    'Razão Social / Nome',
    'Nome Fantasia',
    'Tipo',
    'CNPJ / CPF',
    'Inscrição Estadual',
    'Categoria',
    'Situação',
    'Contato',
    'Telefone',
    'WhatsApp',
    'E-mail',
    'Cidade/UF',
    'Banco',
    'Agência',
    'Conta',
    'Chave PIX',
    'Forma Pgto Padrão',
    'Prazo Padrão',
    'Empresa Vinculada',
  ];

  const rows = (suppliers || []).map((s) => [
    s.codigo,
    s.razaoSocial,
    s.nomeFantasia || '',
    s.tipoPessoa === 'pf' ? 'PF' : 'PJ',
    s.documento || '',
    s.dadosFiscais?.inscricaoEstadual || '',
    getSupplierCategoryLabel(s.categoria),
    SUPPLIER_STATUS_META[s.status]?.label || s.status,
    s.contatoNome || '',
    s.telefone || '',
    s.whatsapp || '',
    s.email || '',
    s.enderecoDetalhado?.cidade
      ? `${s.enderecoDetalhado.cidade}/${s.enderecoDetalhado.uf || ''}`
      : s.endereco || '',
    s.dadosBancarios?.banco || '',
    s.dadosBancarios?.agencia || '',
    s.dadosBancarios?.conta || '',
    s.dadosBancarios?.pixChave || '',
    s.dadosBancarios?.formaPagamentoPadrao || '',
    s.dadosBancarios?.prazoPadrao || '',
    resolveCompanyName ? resolveCompanyName(s.cli) : s.cli || '',
  ]);

  return [headers, ...rows].map((row) => row.map(escapeCsvCell).join(';')).join('\n');
}
