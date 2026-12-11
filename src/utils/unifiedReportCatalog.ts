import {
  AppState,
  Client,
  ReportDetailLevel,
  ReportEmissionContext,
  ReportEmissionRecord,
  ReportExportFormat,
  ReportModuleCategory,
  ReportOrientation,
} from '../types/apex';
import {
  calculateAccountingDre,
  calculateBalanceSheet,
  calculateTrialBalance,
} from './accounting';
import { resolveCompanyCustomersForCompany, getCompanyCustomerCategoryLabel, COMPANY_CUSTOMER_STATUS_META } from './companyCustomers';
import {
  filterOfficeOwnedLedgerEntries,
  isolatePortalAppState,
  scopeAppStateToClient,
} from './companyScope';
import { getClientName, getEntryRemainingAmount } from './finance';
import { formatDate, todayIso, uid } from './format';
import { TAX_REGIME_LABELS } from './regimeObligations';
import { isSelfOfficeClient, SELF_OFFICE_CLIENT_ID } from './selfOfficeClient';
import { getSupplierCategoryLabel, SUPPLIER_STATUS_META } from './suppliers';
import { ResolvedReportIdentity, resolveReportIdentity } from './reportIdentity';
import {
  formatMoneyPdf,
  UnifiedReportColumn,
  UnifiedReportDocumentSpec,
  UnifiedReportKpi,
  UnifiedReportSection,
} from './unifiedReportEngine';

export interface UnifiedReportCatalogItem {
  key: string;
  title: string;
  shortTitle: string;
  category: ReportModuleCategory;
  description: string;
  /** Whether available in the Client Area / Portal do Cliente */
  clientAvailable: boolean;
  /** Whether available in the Office Admin Panel */
  officeAvailable: boolean;
  /** Supports switching between Individual (1 company) and Consolidated (office-wide) */
  supportsConsolidated: boolean;
  defaultOrientation: ReportOrientation;
  availableColumns: UnifiedReportColumn[];
}

export const REPORT_CATEGORY_META: Record<
  ReportModuleCategory,
  { label: string; shortLabel: string }
> = {
  financeiro: { label: 'Financeiro, Pagar, Receber e Fluxo de Caixa', shortLabel: 'Financeiro' },
  contabilidade: { label: 'Contabilidade, Balanço, Balancete e DRE', shortLabel: 'Contabilidade' },
  pessoal: { label: 'Departamento Pessoal e Folha de Pagamento', shortLabel: 'Depto. Pessoal' },
  fiscal: { label: 'Fiscal, Tributário e Obrigações', shortLabel: 'Fiscal e Tributário' },
  clientes_contratos: { label: 'Clientes, Fornecedores, Contratos e Honorários', shortLabel: 'Clientes e Contratos' },
  comercial_estoque: { label: 'Vendas, Orçamentos, Recibos e Estoque', shortLabel: 'Comercial e Estoque' },
  gerencial_documentos: { label: 'Gerencial, Documentos e Auditoria', shortLabel: 'Gerencial e Docs' },
};

export const UNIFIED_REPORT_CATALOG: UnifiedReportCatalogItem[] = [
  // 1. FINANCEIRO
  {
    key: 'fin_contas_receber',
    title: 'Relatório de Contas a Receber',
    shortTitle: 'Contas a Receber',
    category: 'financeiro',
    description: 'Títulos em aberto, recebidos e vencidos, datas de vencimento, datas de pagamento e saldos.',
    clientAvailable: true,
    officeAvailable: true,
    supportsConsolidated: true,
    defaultOrientation: 'landscape',
    availableColumns: [
      { key: 'venc', header: 'Vencimento', weight: 1.1, essential: true },
      { key: 'contraparte', header: 'Cliente / Pagador', weight: 2.2, essential: true },
      { key: 'desc', header: 'Descrição', weight: 2.5, essential: true },
      { key: 'status', header: 'Situação', weight: 1.1, essential: true },
      { key: 'pagto', header: 'Data Pagto.', weight: 1.1 },
      { key: 'forma', header: 'Forma', weight: 1.1 },
      { key: 'valor', header: 'Valor Original', weight: 1.3, align: 'right' },
      { key: 'saldo', header: 'Em Aberto', weight: 1.3, align: 'right', essential: true },
    ],
  },
  {
    key: 'fin_contas_pagar',
    title: 'Relatório de Contas a Pagar',
    shortTitle: 'Contas a Pagar',
    category: 'financeiro',
    description: 'Obrigações, despesas, fornecedores, títulos quitados, pendentes e vencidos.',
    clientAvailable: true,
    officeAvailable: true,
    supportsConsolidated: true,
    defaultOrientation: 'landscape',
    availableColumns: [
      { key: 'venc', header: 'Vencimento', weight: 1.1, essential: true },
      { key: 'fornecedor', header: 'Fornecedor / Favorecido', weight: 2.2, essential: true },
      { key: 'desc', header: 'Descrição', weight: 2.5, essential: true },
      { key: 'status', header: 'Situação', weight: 1.1, essential: true },
      { key: 'pagto', header: 'Data Pagto.', weight: 1.1 },
      { key: 'forma', header: 'Forma', weight: 1.1 },
      { key: 'valor', header: 'Valor Original', weight: 1.3, align: 'right' },
      { key: 'saldo', header: 'Em Aberto', weight: 1.3, align: 'right', essential: true },
    ],
  },
  {
    key: 'fin_fluxo_caixa',
    title: 'Demonstrativo de Fluxo de Caixa',
    shortTitle: 'Fluxo de Caixa',
    category: 'financeiro',
    description: 'Entradas, saídas, saldo operacional e movimentações efetivadas do período.',
    clientAvailable: true,
    officeAvailable: true,
    supportsConsolidated: true,
    defaultOrientation: 'landscape',
    availableColumns: [
      { key: 'data', header: 'Data', weight: 1.1, essential: true },
      { key: 'tipo', header: 'Natureza', weight: 1.0, essential: true },
      { key: 'categoria', header: 'Categoria', weight: 1.6 },
      { key: 'desc', header: 'Histórico / Descrição', weight: 2.8, essential: true },
      { key: 'conta', header: 'Conta / Forma', weight: 1.4 },
      { key: 'valor', header: 'Valor', weight: 1.4, align: 'right', essential: true },
    ],
  },

  // 2. CONTABILIDADE
  {
    key: 'contab_balanco',
    title: 'Balanço Patrimonial',
    shortTitle: 'Balanço Patrimonial',
    category: 'contabilidade',
    description: 'Posição patrimonial de Ativo Circulante/Não Circulante, Passivo e Patrimônio Líquido.',
    clientAvailable: true,
    officeAvailable: true,
    supportsConsolidated: false,
    defaultOrientation: 'portrait',
    availableColumns: [
      { key: 'codigo', header: 'Código', weight: 1.2, essential: true },
      { key: 'conta', header: 'Conta Contábil', weight: 3.4, essential: true },
      { key: 'grupo', header: 'Grupo', weight: 1.8 },
      { key: 'saldo', header: 'Saldo Atual', weight: 1.6, align: 'right', essential: true },
    ],
  },
  {
    key: 'contab_dre',
    title: 'Demonstração do Resultado do Exercício (DRE)',
    shortTitle: 'DRE Contábil',
    category: 'contabilidade',
    description: 'Receitas, deduções, custos, despesas operacionais e resultado líquido apurado.',
    clientAvailable: true,
    officeAvailable: true,
    supportsConsolidated: false,
    defaultOrientation: 'portrait',
    availableColumns: [
      { key: 'codigo', header: 'Código', weight: 1.1, essential: true },
      { key: 'descricao', header: 'Descrição da Conta / Linha', weight: 3.6, essential: true },
      { key: 'valor', header: 'Valor no Período', weight: 1.6, align: 'right', essential: true },
    ],
  },
  {
    key: 'contab_balancete',
    title: 'Balancete de Verificação',
    shortTitle: 'Balancete',
    category: 'contabilidade',
    description: 'Saldos anteriores, débitos, créditos e saldos atuais de todas as contas movimentadas.',
    clientAvailable: true,
    officeAvailable: true,
    supportsConsolidated: false,
    defaultOrientation: 'landscape',
    availableColumns: [
      { key: 'codigo', header: 'Código', weight: 1.1, essential: true },
      { key: 'conta', header: 'Conta Contábil', weight: 2.8, essential: true },
      { key: 'anterior', header: 'Saldo Anterior', weight: 1.4, align: 'right' },
      { key: 'debitos', header: 'Débitos', weight: 1.3, align: 'right', essential: true },
      { key: 'creditos', header: 'Créditos', weight: 1.3, align: 'right', essential: true },
      { key: 'atual', header: 'Saldo Atual', weight: 1.4, align: 'right', essential: true },
    ],
  },
  {
    key: 'contab_diario',
    title: 'Livro Diário — Lançamentos Contábeis',
    shortTitle: 'Livro Diário',
    category: 'contabilidade',
    description: 'Relação cronológica dos lançamentos contábeis, históricos, partidas e valores.',
    clientAvailable: true,
    officeAvailable: true,
    supportsConsolidated: false,
    defaultOrientation: 'landscape',
    availableColumns: [
      { key: 'data', header: 'Data', weight: 1.1, essential: true },
      { key: 'origem', header: 'Origem', weight: 1.2 },
      { key: 'historico', header: 'Histórico do Lançamento', weight: 3.3, essential: true },
      { key: 'partidas', header: 'Partidas', weight: 1.0, align: 'right' },
      { key: 'total', header: 'Valor Total', weight: 1.4, align: 'right', essential: true },
    ],
  },

  // 3. DEPARTAMENTO PESSOAL
  {
    key: 'dp_quadro_folha',
    title: 'Relatório de Departamento Pessoal e Folha Salarial',
    shortTitle: 'Quadro e Folha DP',
    category: 'pessoal',
    description: 'Quadro de colaboradores, cargos, admissões, situação funcional e remuneração mensal.',
    clientAvailable: false,
    officeAvailable: true,
    supportsConsolidated: true,
    defaultOrientation: 'landscape',
    availableColumns: [
      { key: 'empresa', header: 'Empresa', weight: 2.0, essential: true },
      { key: 'colaborador', header: 'Colaborador', weight: 2.2, essential: true },
      { key: 'cargo', header: 'Cargo / Função', weight: 1.7, essential: true },
      { key: 'admissao', header: 'Admissão', weight: 1.1 },
      { key: 'situacao', header: 'Situação', weight: 1.2, essential: true },
      { key: 'salario', header: 'Salário Base', weight: 1.4, align: 'right', essential: true },
    ],
  },
  {
    key: 'dp_obrigacoes',
    title: 'Relatório de Encargos Trabalhistas e eSocial',
    shortTitle: 'Encargos e eSocial',
    category: 'pessoal',
    description: 'Guias de FGTS, INSS/DCTFWeb, IRRF e eventos do eSocial por empresa e competência.',
    clientAvailable: false,
    officeAvailable: true,
    supportsConsolidated: true,
    defaultOrientation: 'landscape',
    availableColumns: [
      { key: 'competencia', header: 'Competência', weight: 1.1, essential: true },
      { key: 'empresa', header: 'Empresa', weight: 2.1, essential: true },
      { key: 'tipo', header: 'Guia / Evento', weight: 1.8, essential: true },
      { key: 'venc', header: 'Vencimento', weight: 1.1 },
      { key: 'status', header: 'Situação', weight: 1.2, essential: true },
      { key: 'valor', header: 'Valor', weight: 1.4, align: 'right', essential: true },
    ],
  },

  // 4. FISCAL E TRIBUTÁRIO
  {
    key: 'fiscal_notas',
    title: 'Relatório Fiscal — Notas Fiscais (NF-e / NFS-e)',
    shortTitle: 'Notas Fiscais',
    category: 'fiscal',
    description: 'Relação de notas fiscais de entrada e saída, participantes, chaves e tributos destacados.',
    clientAvailable: true,
    officeAvailable: true,
    supportsConsolidated: true,
    defaultOrientation: 'landscape',
    availableColumns: [
      { key: 'emissao', header: 'Emissão', weight: 1.1, essential: true },
      { key: 'numero', header: 'Nº / Modelo', weight: 1.3, essential: true },
      { key: 'operacao', header: 'Operação', weight: 1.1, essential: true },
      { key: 'participante', header: 'Emitente / Destinatário', weight: 2.4, essential: true },
      { key: 'impostos', header: 'Tributos', weight: 1.3, align: 'right' },
      { key: 'total', header: 'Valor Total', weight: 1.4, align: 'right', essential: true },
    ],
  },
  {
    key: 'fiscal_obrigacoes',
    title: 'Relatório de Obrigações Fiscais, Guias e Certidões',
    shortTitle: 'Obrigações e Guias',
    category: 'fiscal',
    description: 'Agenda tributária, impostos pendentes ou quitados, guias emitidas e validade de certidões.',
    clientAvailable: true,
    officeAvailable: true,
    supportsConsolidated: true,
    defaultOrientation: 'landscape',
    availableColumns: [
      { key: 'tributo', header: 'Obrigação / Tributo', weight: 2.2, essential: true },
      { key: 'empresa', header: 'Empresa', weight: 1.9 },
      { key: 'prazo', header: 'Vencimento / Dia', weight: 1.2, essential: true },
      { key: 'status', header: 'Situação', weight: 1.3, essential: true },
      { key: 'valor', header: 'Valor Estimado / Guia', weight: 1.4, align: 'right', essential: true },
    ],
  },

  // 5. CLIENTES, FORNECEDORES E CONTRATOS
  {
    key: 'cad_carteira_clientes',
    title: 'Relatório da Carteira de Clientes do Escritório',
    shortTitle: 'Carteira de Clientes',
    category: 'clientes_contratos',
    description: 'Empresas atendidas pela APEX, CNPJ, regime tributário, situação cadastral e contato.',
    clientAvailable: false,
    officeAvailable: true,
    supportsConsolidated: true,
    defaultOrientation: 'landscape',
    availableColumns: [
      { key: 'codigo', header: 'Código', weight: 0.9 },
      { key: 'nome', header: 'Razão Social', weight: 2.5, essential: true },
      { key: 'doc', header: 'CNPJ / CPF', weight: 1.6, essential: true },
      { key: 'regime', header: 'Regime Tributário', weight: 1.5, essential: true },
      { key: 'contato', header: 'Contato / E-mail', weight: 1.9 },
      { key: 'status', header: 'Situação', weight: 1.0, essential: true },
    ],
  },
  {
    key: 'cad_clientes_empresa',
    title: 'Relatório de Clientes Cadastrados da Empresa',
    shortTitle: 'Clientes da Empresa',
    category: 'clientes_contratos',
    description: 'Base completa de clientes da empresa com CPF/CNPJ, categoria, contatos e limite de crédito.',
    clientAvailable: true,
    officeAvailable: true,
    supportsConsolidated: false,
    defaultOrientation: 'landscape',
    availableColumns: [
      { key: 'codigo', header: 'Código', weight: 0.9 },
      { key: 'nome', header: 'Nome / Razão Social', weight: 2.4, essential: true },
      { key: 'doc', header: 'CPF / CNPJ', weight: 1.5, essential: true },
      { key: 'categoria', header: 'Segmento', weight: 1.4 },
      { key: 'contato', header: 'Telefone / E-mail', weight: 2.0, essential: true },
      { key: 'status', header: 'Situação', weight: 1.0, essential: true },
    ],
  },
  {
    key: 'cad_fornecedores',
    title: 'Relatório de Fornecedores Cadastrados',
    shortTitle: 'Fornecedores',
    category: 'clientes_contratos',
    description: 'Relação de fornecedores vinculados à empresa com CNPJ/CPF, categoria, contatos e situação.',
    clientAvailable: true,
    officeAvailable: true,
    supportsConsolidated: true,
    defaultOrientation: 'landscape',
    availableColumns: [
      { key: 'codigo', header: 'Código', weight: 0.9 },
      { key: 'razao', header: 'Razão Social / Nome', weight: 2.5, essential: true },
      { key: 'doc', header: 'CNPJ / CPF', weight: 1.5, essential: true },
      { key: 'categoria', header: 'Categoria', weight: 1.4 },
      { key: 'contato', header: 'Contato / E-mail', weight: 2.0, essential: true },
      { key: 'status', header: 'Situação', weight: 1.0, essential: true },
    ],
  },
  {
    key: 'cad_contratos_honorarios',
    title: 'Relatório de Contratos e Honorários',
    shortTitle: 'Contratos e Honorários',
    category: 'clientes_contratos',
    description: 'Planos ativos, mensalidades contratadas, dia de vencimento, vigência e status financeiro.',
    clientAvailable: true,
    officeAvailable: true,
    supportsConsolidated: true,
    defaultOrientation: 'landscape',
    availableColumns: [
      { key: 'empresa', header: 'Empresa', weight: 2.3, essential: true },
      { key: 'plano', header: 'Plano / Serviço', weight: 2.0, essential: true },
      { key: 'venc', header: 'Dia Venc.', weight: 0.9, align: 'right' },
      { key: 'vigencia', header: 'Vigência', weight: 1.5 },
      { key: 'valor', header: 'Valor Mensal', weight: 1.4, align: 'right', essential: true },
    ],
  },

  // 6. COMERCIAL, VENDAS, SERVIÇOS E ESTOQUE
  {
    key: 'com_orcamentos',
    title: 'Relatório de Orçamentos e Propostas Comerciais',
    shortTitle: 'Orçamentos e Propostas',
    category: 'comercial_estoque',
    description: 'Propostas comerciais emitidas, destinatários, validade, status de aprovação e valores.',
    clientAvailable: true,
    officeAvailable: true,
    supportsConsolidated: true,
    defaultOrientation: 'landscape',
    availableColumns: [
      { key: 'numero', header: 'Número', weight: 1.1, essential: true },
      { key: 'emissao', header: 'Emissão', weight: 1.1, essential: true },
      { key: 'destinatario', header: 'Destinatário / Cliente', weight: 2.3, essential: true },
      { key: 'titulo', header: 'Título da Proposta', weight: 2.3 },
      { key: 'status', header: 'Status', weight: 1.1, essential: true },
      { key: 'total', header: 'Valor Total', weight: 1.4, align: 'right', essential: true },
    ],
  },
  {
    key: 'com_recibos',
    title: 'Relatório de Recibos e Comprovantes Emitidos',
    shortTitle: 'Recibos Emitidos',
    category: 'comercial_estoque',
    description: 'Histórico completo de recibos emitidos pela empresa ou escritório, pagadores e valores.',
    clientAvailable: true,
    officeAvailable: true,
    supportsConsolidated: true,
    defaultOrientation: 'landscape',
    availableColumns: [
      { key: 'numero', header: 'Nº Recibo', weight: 1.1, essential: true },
      { key: 'data', header: 'Data', weight: 1.1, essential: true },
      { key: 'pagador', header: 'Pagador / Cliente', weight: 2.3, essential: true },
      { key: 'referente', header: 'Referente a', weight: 2.6, essential: true },
      { key: 'forma', header: 'Forma', weight: 1.1 },
      { key: 'valor', header: 'Valor', weight: 1.4, align: 'right', essential: true },
    ],
  },
  {
    key: 'est_inventario',
    title: 'Relatório de Estoque e Inventário',
    shortTitle: 'Estoque e Inventário',
    category: 'comercial_estoque',
    description: 'Posição física e financeira dos produtos/mercadorias em estoque com custo unitário e total.',
    clientAvailable: true,
    officeAvailable: true,
    supportsConsolidated: true,
    defaultOrientation: 'landscape',
    availableColumns: [
      { key: 'codigo', header: 'SKU / Código', weight: 1.2, essential: true },
      { key: 'produto', header: 'Produto / Mercadoria', weight: 2.8, essential: true },
      { key: 'unidade', header: 'Un.', weight: 0.7, align: 'center' },
      { key: 'qtd', header: 'Quantidade', weight: 1.1, align: 'right', essential: true },
      { key: 'unitario', header: 'Custo Unit.', weight: 1.3, align: 'right' },
      { key: 'total', header: 'Valor em Estoque', weight: 1.5, align: 'right', essential: true },
    ],
  },

  // 7. GERENCIAL, DOCUMENTOS E AUDITORIA
  {
    key: 'ger_consolidado',
    title: 'Relatório Gerencial Executivo Consolidado',
    shortTitle: 'Gerencial Consolidado',
    category: 'gerencial_documentos',
    description: 'Visão executiva reunindo indicadores financeiros, obrigações fiscais, contratos e documentos.',
    clientAvailable: true,
    officeAvailable: true,
    supportsConsolidated: true,
    defaultOrientation: 'portrait',
    availableColumns: [
      { key: 'area', header: 'Módulo / Área', weight: 2.2, essential: true },
      { key: 'indicador', header: 'Indicador Principal', weight: 2.8, essential: true },
      { key: 'valor', header: 'Valor / Quantidade', weight: 1.6, align: 'right', essential: true },
      { key: 'situacao', header: 'Situação', weight: 1.4, essential: true },
    ],
  },
  {
    key: 'ger_documentos',
    title: 'Inventário de Documentos, Guias e Validades',
    shortTitle: 'Documentos e Validades',
    category: 'gerencial_documentos',
    description: 'Relação de arquivos, declarações, guias, datas de emissão, validade e situação.',
    clientAvailable: true,
    officeAvailable: true,
    supportsConsolidated: true,
    defaultOrientation: 'landscape',
    availableColumns: [
      { key: 'data', header: 'Data', weight: 1.1, essential: true },
      { key: 'empresa', header: 'Empresa', weight: 1.9 },
      { key: 'nome', header: 'Documento / Arquivo', weight: 2.6, essential: true },
      { key: 'tipo', header: 'Tipo / Categoria', weight: 1.5, essential: true },
      { key: 'validade', header: 'Validade / Venc.', weight: 1.2 },
      { key: 'status', header: 'Situação', weight: 1.1, essential: true },
    ],
  },
  {
    key: 'ger_auditoria',
    title: 'Relatório de Auditoria e Rastreabilidade do Sistema',
    shortTitle: 'Auditoria e Logs',
    category: 'gerencial_documentos',
    description: 'Registro cronológico de ações, alterações críticas, usuários responsáveis e datas.',
    clientAvailable: false,
    officeAvailable: true,
    supportsConsolidated: true,
    defaultOrientation: 'landscape',
    availableColumns: [
      { key: 'data', header: 'Data / Hora', weight: 1.5, essential: true },
      { key: 'usuario', header: 'Responsável', weight: 1.8, essential: true },
      { key: 'acao', header: 'Ação Registrada', weight: 4.0, essential: true },
    ],
  },
];

export const getCatalogItemByKey = (key: string): UnifiedReportCatalogItem | undefined =>
  UNIFIED_REPORT_CATALOG.find((item) => item.key === key);

export interface BuildUnifiedReportInput {
  state: AppState;
  reportKey: string;
  context: ReportEmissionContext;
  targetClientId?: string;
  consolidated?: boolean;
  dateFrom?: string;
  dateTo?: string;
  statusFilter?: string;
  categoryFilter?: string;
  responsibleFilter?: string;
  today?: string;
}

export interface UnifiedReportFilterOptions {
  categories: string[];
  responsibles: string[];
}

export function extractUnifiedReportFilterOptions(input: {
  state: AppState;
  reportKey: string;
  context: ReportEmissionContext;
  targetClientId?: string;
  consolidated?: boolean;
}): UnifiedReportFilterOptions {
  const isClientPortal = input.context === 'area_cliente';
  const workingState: AppState = isClientPortal
    ? isolatePortalAppState(input.state, input.targetClientId || '')
    : input.targetClientId && !input.consolidated
      ? scopeAppStateToClient(input.state, input.targetClientId)
      : input.state;

  const catSet = new Set<string>();
  const respSet = new Set<string>();

  const addCat = (v?: string | null) => {
    const clean = String(v || '').trim();
    if (clean && clean !== '—') catSet.add(clean);
  };
  const addResp = (v?: string | null) => {
    const clean = String(v || '').trim();
    if (clean && clean !== '—') respSet.add(clean);
  };

  // Responsibles from registered team members, accountant, audit logs, and emission history
  for (const u of input.state.team || []) {
    if (u.ativo !== false) addResp(u.nome);
  }
  addResp(input.state.config.prest.contador);
  for (const a of (workingState.audit || []).slice(0, 60)) addResp(a.q);
  for (const rec of (workingState.reportEmissionHistory || []).slice(0, 40)) addResp(rec.emittedBy);

  // Categories tailored by report key
  if (input.reportKey === 'fin_contas_receber' || input.reportKey === 'fin_contas_pagar') {
    for (const b of workingState.clientFinancialBills || []) addCat(b.categoria);
    for (const l of workingState.l || []) addCat(l.forma);
  } else if (input.reportKey === 'fin_fluxo_caixa') {
    for (const e of workingState.bookkeepingEntries || []) addCat(e.categoria);
    for (const l of workingState.l || []) addCat(l.forma);
  } else if (input.reportKey === 'dp_quadro_folha' || input.reportKey === 'dp_obrigacoes') {
    for (const emp of workingState.hrEmployees || []) addCat(emp.departamento || emp.cargo);
  } else if (input.reportKey === 'ger_documentos') {
    for (const d of workingState.d || []) addCat(d.cat);
  } else if (input.reportKey === 'cad_fornecedores') {
    for (const s of workingState.suppliers || []) addCat(getSupplierCategoryLabel(s.categoria));
  } else if (input.reportKey === 'cad_clientes_empresa') {
    const targetId = input.targetClientId || '';
    if (targetId) {
      for (const cc of resolveCompanyCustomersForCompany(input.state, targetId)) {
        addCat(getCompanyCustomerCategoryLabel(cc.categoria));
      }
    }
  } else if (input.reportKey === 'com_estoque') {
    for (const item of workingState.inventoryItems || []) addCat(item.classificacao);
  }

  return {
    categories: Array.from(catSet).sort((a, b) => a.localeCompare(b, 'pt-BR')).slice(0, 30),
    responsibles: Array.from(respSet).sort((a, b) => a.localeCompare(b, 'pt-BR')).slice(0, 30),
  };
}

const inDateWindow = (isoDate: string | undefined, from?: string, to?: string): boolean => {
  const clean = String(isoDate || '').slice(0, 10);
  if (!clean) return true;
  if (from && clean < from) return false;
  if (to && clean > to) return false;
  return true;
};

const formatPeriodText = (dateFrom?: string, dateTo?: string): string => {
  if (dateFrom && dateTo) return `${formatDate(dateFrom)} a ${formatDate(dateTo)}`;
  if (dateFrom) return `A partir de ${formatDate(dateFrom)}`;
  if (dateTo) return `Até ${formatDate(dateTo)}`;
  return 'Todo o histórico registrado';
};

/**
 * Pure read-only builder: extracts 100% real data from AppState without ever mutating state
 * or fabricating figures, honoring strict multi-company isolation.
 */
export function buildUnifiedReportSpec(input: BuildUnifiedReportInput): {
  spec: UnifiedReportDocumentSpec;
  identity: ResolvedReportIdentity;
  catalogItem: UnifiedReportCatalogItem;
} {
  const today = input.today || todayIso();
  const catalogItem =
    getCatalogItemByKey(input.reportKey) || UNIFIED_REPORT_CATALOG[0];

  const isClientPortalContext = input.context === 'area_cliente';
  const targetClient: Client | null = input.targetClientId
    ? input.state.c.find((c) => c.id === input.targetClientId) || null
    : null;

  // Enforce strict isolation: in area_cliente, ALWAYS isolate to targetClient only (never consolidated!)
  const useConsolidated =
    !isClientPortalContext &&
    Boolean(input.consolidated) &&
    catalogItem.supportsConsolidated &&
    !targetClient;

  const effectiveContext: ReportEmissionContext = isClientPortalContext
    ? targetClient && isSelfOfficeClient(targetClient)
      ? 'apex_proprio'
      : 'area_cliente'
    : useConsolidated
      ? 'escritorio_interno'
      : targetClient
        ? isSelfOfficeClient(targetClient)
          ? 'apex_proprio'
          : 'escritorio_em_nome_cliente'
        : 'escritorio_interno';

  // Build isolated read-only state view (office reports strictly exclude external client payables/receivables)
  const workingState: AppState = isClientPortalContext
    ? isolatePortalAppState(input.state, targetClient?.id || '')
    : targetClient && !useConsolidated
      ? scopeAppStateToClient(input.state, targetClient.id)
      : {
          ...input.state,
          l: filterOfficeOwnedLedgerEntries(input.state.l, input.state.c, {
            includeIntercompany: false,
          }),
        };

  const identity = resolveReportIdentity({
    context: effectiveContext,
    provider: input.state.config.prest,
    client: targetClient,
    state: input.state,
  });

  const periodLabel = formatPeriodText(input.dateFrom, input.dateTo);
  const activeCategoryFilter =
    input.categoryFilter && input.categoryFilter !== 'todas' ? input.categoryFilter.trim() : '';
  const activeResponsibleFilter =
    input.responsibleFilter && input.responsibleFilter !== 'todos'
      ? input.responsibleFilter.trim()
      : '';
  const filtersParts = [
    `Escopo: ${useConsolidated ? 'Consolidado (Todas as Empresas)' : identity.razaoSocial}`,
    input.statusFilter && input.statusFilter !== 'todos' ? `Status: ${input.statusFilter}` : '',
    activeCategoryFilter ? `Categoria: ${activeCategoryFilter}` : '',
    activeResponsibleFilter ? `Responsável: ${activeResponsibleFilter}` : '',
  ].filter(Boolean);
  const filtersSummary = filtersParts.join(' · ');

  let kpis: UnifiedReportKpi[] = [];
  let sections: UnifiedReportSection[] = [];
  const observations: string[] = [];

  const isExternalClientOperational =
    Boolean(targetClient) && !isSelfOfficeClient(targetClient) && (isClientPortalContext || !useConsolidated);

  switch (catalogItem.key) {
    case 'fin_contas_receber':
    case 'fin_contas_pagar': {
      const isRec = catalogItem.key === 'fin_contas_receber';
      // External client uses clientFinancialBills (its own operational payables/receivables);
      // Office / APEX uses state.l (consolidated or scoped receivables/payables).
      const useClientBills =
        isExternalClientOperational &&
        (isClientPortalContext ||
          (workingState.clientFinancialBills || []).some(
            (b) => b.tipo === (isRec ? 'receber' : 'pagar'),
          ));

      if (useClientBills) {
        const billType = isRec ? 'receber' : 'pagar';
        const rawBills = (workingState.clientFinancialBills || []).filter((b) => {
          if (b.tipo !== billType) return false;
          if (!inDateWindow(b.vencimento, input.dateFrom, input.dateTo)) return false;
          if (activeCategoryFilter) {
            const cat = (b.categoria || '').toLowerCase();
            if (!cat.includes(activeCategoryFilter.toLowerCase())) return false;
          }
          if (input.statusFilter && input.statusFilter !== 'todos') {
            const st = b.pagoEm ? 'quitado' : b.vencimento < today ? 'vencido' : 'aberto';
            if (st !== input.statusFilter) return false;
          }
          return true;
        });

        let totalOriginal = 0;
        let totalAberto = 0;
        let totalVencido = 0;
        let totalQuitado = 0;

        const rows = rawBills.map((b) => {
          const val = Number(b.valor) || 0;
          const isPaid = Boolean(b.pagoEm);
          const isOverdue = !isPaid && b.vencimento < today;
          const openAmt = isPaid ? 0 : val;
          totalOriginal += val;
          totalAberto += openAmt;
          if (isPaid) totalQuitado += val;
          if (isOverdue) totalVencido += val;

          return {
            venc: formatDate(b.vencimento),
            contraparte: { text: b.contraparte || 'Não informado', bold: true },
            fornecedor: { text: b.contraparte || 'Não informado', bold: true },
            desc: b.descricao,
            status: {
              text: isPaid ? 'Quitado' : isOverdue ? 'Vencido' : 'Em aberto',
              tone: (isPaid ? 'success' : isOverdue ? 'danger' : 'warning') as 'success' | 'danger' | 'warning',
              bold: isOverdue,
            },
            pagto: b.pagoEm ? formatDate(b.pagoEm) : '—',
            forma: b.formaPagamento || '—',
            valor: formatMoneyPdf(val),
            saldo: {
              text: formatMoneyPdf(openAmt),
              tone: (isOverdue ? 'danger' : openAmt > 0 ? 'primary' : 'muted') as 'danger' | 'primary' | 'muted',
              bold: openAmt > 0,
            },
          };
        });

        kpis = [
          { label: 'Total no Período', value: formatMoneyPdf(totalOriginal), sub: `${rawBills.length} título(s)`, tone: 'primary' },
          { label: isRec ? 'Total Recebido' : 'Total Pago', value: formatMoneyPdf(totalQuitado), sub: 'títulos quitados', tone: 'success' },
          { label: 'Saldo em Aberto', value: formatMoneyPdf(totalAberto), sub: 'a vencer e vencidos', tone: totalAberto > 0 ? 'warning' : 'success' },
          { label: 'Em Atraso', value: formatMoneyPdf(totalVencido), sub: 'títulos vencidos', tone: totalVencido > 0 ? 'danger' : 'success' },
        ];

        sections = [
          {
            id: 'bills_list',
            title: isRec ? 'Detalhamento de Contas a Receber' : 'Detalhamento de Contas a Pagar',
            subtitle: `${rawBills.length} registro(s)`,
            columns: catalogItem.availableColumns,
            rows,
            summarySkipRows: true,
            totalsRow: {
              venc: 'TOTAL',
              contraparte: `${rawBills.length} título(s)`,
              fornecedor: `${rawBills.length} título(s)`,
              desc: '',
              status: '',
              pagto: '',
              forma: '',
              valor: formatMoneyPdf(totalOriginal),
              saldo: { text: formatMoneyPdf(totalAberto), tone: totalAberto > 0 ? 'warning' : 'success' },
            },
            emptyMessage: `Nenhum lançamento de ${isRec ? 'contas a receber' : 'contas a pagar'} encontrado no período.`,
          },
        ];
      } else {
        const ledgerType = isRec ? 'r' : 'p';
        const entries = (workingState.l || []).filter((l) => {
          if (l.tipo !== ledgerType) return false;
          if (!inDateWindow(l.venc, input.dateFrom, input.dateTo)) return false;
          if (activeCategoryFilter) {
            const cat = (l.forma || '').toLowerCase();
            if (!cat.includes(activeCategoryFilter.toLowerCase())) return false;
          }
          if (input.statusFilter && input.statusFilter !== 'todos') {
            const rem = getEntryRemainingAmount(l);
            const st = rem <= 0.009 ? 'quitado' : l.venc < today ? 'vencido' : 'aberto';
            if (st !== input.statusFilter) return false;
          }
          return true;
        });

        let totalOriginal = 0;
        let totalAberto = 0;
        let totalVencido = 0;
        let totalQuitado = 0;

        const rows = entries.map((l) => {
          const val = Number(l.valor) || 0;
          const rem = getEntryRemainingAmount(l);
          const paidAmt = Math.max(0, val - rem);
          const isPaid = rem <= 0.009;
          const isOverdue = !isPaid && l.venc < today;
          totalOriginal += val;
          totalAberto += rem;
          totalQuitado += paidAmt;
          if (isOverdue) totalVencido += rem;

          const counterparty = isRec
            ? l.cli
              ? getClientName(input.state.c, l.cli)
              : l.avulsoPagador?.nome || 'Cliente avulso'
            : l.forn || 'Fornecedor não informado';

          return {
            venc: formatDate(l.venc),
            contraparte: { text: counterparty, bold: true },
            fornecedor: { text: counterparty, bold: true },
            desc: l.desc,
            status: {
              text: isPaid ? 'Quitado' : isOverdue ? 'Vencido' : 'Em aberto',
              tone: (isPaid ? 'success' : isOverdue ? 'danger' : 'warning') as 'success' | 'danger' | 'warning',
              bold: isOverdue,
            },
            pagto: l.pago ? formatDate(l.pago) : '—',
            forma: l.forma || '—',
            valor: formatMoneyPdf(val),
            saldo: {
              text: formatMoneyPdf(rem),
              tone: (isOverdue ? 'danger' : rem > 0 ? 'primary' : 'muted') as 'danger' | 'primary' | 'muted',
              bold: rem > 0,
            },
          };
        });

        kpis = [
          { label: 'Total Lançado', value: formatMoneyPdf(totalOriginal), sub: `${entries.length} lançamento(s)`, tone: 'primary' },
          { label: isRec ? 'Recebido / Baixado' : 'Pago / Baixado', value: formatMoneyPdf(totalQuitado), sub: 'baixas registradas', tone: 'success' },
          { label: 'Saldo em Aberto', value: formatMoneyPdf(totalAberto), sub: 'valores pendentes', tone: totalAberto > 0 ? 'warning' : 'success' },
          { label: 'Em Atraso', value: formatMoneyPdf(totalVencido), sub: 'vencidos até hoje', tone: totalVencido > 0 ? 'danger' : 'success' },
        ];

        sections = [
          {
            id: 'ledger_list',
            title: isRec ? 'Relação de Contas a Receber' : 'Relação de Contas a Pagar',
            subtitle: `${entries.length} título(s)`,
            columns: catalogItem.availableColumns,
            rows,
            summarySkipRows: true,
            totalsRow: {
              venc: 'TOTAL',
              contraparte: `${entries.length} título(s)`,
              fornecedor: `${entries.length} título(s)`,
              desc: '',
              status: '',
              pagto: '',
              forma: '',
              valor: formatMoneyPdf(totalOriginal),
              saldo: { text: formatMoneyPdf(totalAberto), tone: totalAberto > 0 ? 'warning' : 'success' },
            },
            emptyMessage: `Nenhum lançamento de ${isRec ? 'contas a receber' : 'contas a pagar'} no período.`,
          },
        ];
      }
      break;
    }

    case 'fin_fluxo_caixa': {
      const bookEntries = (workingState.bookkeepingEntries || []).filter((e) => {
        if (!inDateWindow(e.data, input.dateFrom, input.dateTo)) return false;
        if (activeCategoryFilter) {
          const cat = (e.categoria || '').toLowerCase();
          if (!cat.includes(activeCategoryFilter.toLowerCase())) return false;
        }
        return true;
      });
      const useBookkeeping = isClientPortalContext || bookEntries.length > 0;

      if (useBookkeeping) {
        let entradas = 0;
        let saidas = 0;
        const rows = bookEntries
          .slice()
          .sort((a, b) => b.data.localeCompare(a.data))
          .map((e) => {
            const val = Number(e.valor) || 0;
            if (e.tipo === 'entrada') entradas += val;
            else saidas += val;
            return {
              data: formatDate(e.data),
              tipo: {
                text: e.tipo === 'entrada' ? 'Entrada' : 'Saída',
                tone: (e.tipo === 'entrada' ? 'success' : 'danger') as 'success' | 'danger',
                bold: true,
              },
              categoria: e.categoria || 'Geral',
              desc: e.descricao,
              conta: [e.conta || '', e.forma || ''].filter(Boolean).join(' · ') || '—',
              valor: {
                text: `${e.tipo === 'saida' ? '- ' : ''}${formatMoneyPdf(val)}`,
                tone: (e.tipo === 'entrada' ? 'success' : 'danger') as 'success' | 'danger',
                bold: true,
              },
            };
          });
        const saldo = entradas - saidas;
        kpis = [
          { label: 'Total de Entradas', value: formatMoneyPdf(entradas), sub: 'receitas efetivadas', tone: 'success' },
          { label: 'Total de Saídas', value: formatMoneyPdf(saidas), sub: 'despesas e pagamentos', tone: 'danger' },
          { label: 'Saldo Líquido', value: formatMoneyPdf(saldo), sub: 'entradas − saídas', tone: saldo >= 0 ? 'success' : 'danger' },
          { label: 'Movimentações', value: String(bookEntries.length), sub: 'lançamentos no período', tone: 'primary' },
        ];
        sections = [
          {
            id: 'cashflow_rows',
            title: 'Movimentação do Fluxo de Caixa',
            subtitle: `${bookEntries.length} lançamento(s)`,
            columns: catalogItem.availableColumns,
            rows,
            summarySkipRows: true,
            totalsRow: {
              data: 'SALDO',
              tipo: '',
              categoria: '',
              desc: `Entradas ${formatMoneyPdf(entradas)} · Saídas ${formatMoneyPdf(saidas)}`,
              conta: '',
              valor: { text: formatMoneyPdf(saldo), tone: saldo >= 0 ? 'success' : 'danger' },
            },
            emptyMessage: 'Nenhuma movimentação de fluxo de caixa registrada no período.',
          },
        ];
      } else {
        // Fallback to office realized ledger entries
        const settled = (workingState.l || []).filter(
          (l) => l.pago && inDateWindow(l.pago || l.venc, input.dateFrom, input.dateTo),
        );
        let entradas = 0;
        let saidas = 0;
        const rows = settled
          .slice()
          .sort((a, b) => (b.pago || b.venc).localeCompare(a.pago || a.venc))
          .map((l) => {
            const val = Number(l.valor) || 0;
            if (l.tipo === 'r') entradas += val;
            else saidas += val;
            return {
              data: formatDate(l.pago || l.venc),
              tipo: {
                text: l.tipo === 'r' ? 'Entrada' : 'Saída',
                tone: (l.tipo === 'r' ? 'success' : 'danger') as 'success' | 'danger',
                bold: true,
              },
              categoria: l.tipo === 'r' ? 'Honorários / Recebimentos' : 'Despesas / Contas a Pagar',
              desc: l.desc,
              conta: l.forma || '—',
              valor: {
                text: `${l.tipo === 'p' ? '- ' : ''}${formatMoneyPdf(val)}`,
                tone: (l.tipo === 'r' ? 'success' : 'danger') as 'success' | 'danger',
                bold: true,
              },
            };
          });
        const saldo = entradas - saidas;
        kpis = [
          { label: 'Total de Entradas', value: formatMoneyPdf(entradas), sub: 'recebimentos liquidados', tone: 'success' },
          { label: 'Total de Saídas', value: formatMoneyPdf(saidas), sub: 'pagamentos liquidados', tone: 'danger' },
          { label: 'Saldo Líquido', value: formatMoneyPdf(saldo), sub: 'entradas − saídas', tone: saldo >= 0 ? 'success' : 'danger' },
          { label: 'Movimentações', value: String(settled.length), sub: 'baixas no período', tone: 'primary' },
        ];
        sections = [
          {
            id: 'cashflow_ledger',
            title: 'Fluxo de Caixa Realizado',
            subtitle: `${settled.length} baixa(s)`,
            columns: catalogItem.availableColumns,
            rows,
            summarySkipRows: true,
            totalsRow: {
              data: 'SALDO',
              tipo: '',
              categoria: '',
              desc: `Entradas ${formatMoneyPdf(entradas)} · Saídas ${formatMoneyPdf(saidas)}`,
              conta: '',
              valor: { text: formatMoneyPdf(saldo), tone: saldo >= 0 ? 'success' : 'danger' },
            },
          },
        ];
      }
      break;
    }

    case 'contab_balanco': {
      const cid = targetClient?.id || input.state.c[0]?.id || SELF_OFFICE_CLIENT_ID;
      const bs = calculateBalanceSheet(
        workingState.chartAccounts,
        workingState.journalEntries || [],
        cid,
        input.dateTo,
      );
      const totalAtivoCirculante = bs.ativoCirculante.reduce((s, i) => s + (i.analitica ? Number(i.valor) || 0 : 0), 0);
      const totalPassivoCirculante = bs.passivoCirculante.reduce((s, i) => s + (i.analitica ? Number(i.valor) || 0 : 0), 0);
      const totalPassivo =
        totalPassivoCirculante +
        bs.passivoNaoCirculante.reduce((s, i) => s + (i.analitica ? Number(i.valor) || 0 : 0), 0);
      const totalPatrimonioLiquido =
        bs.patrimonioLiquido.reduce((s, i) => s + (i.analitica ? Number(i.valor) || 0 : 0), 0) +
        (Number(bs.resultadoExercicio) || 0);
      kpis = [
        { label: 'Total do Ativo', value: formatMoneyPdf(bs.totalAtivo), sub: `Circulante ${formatMoneyPdf(totalAtivoCirculante)}`, tone: 'primary' },
        { label: 'Passivo Exigível', value: formatMoneyPdf(totalPassivo), sub: `Circulante ${formatMoneyPdf(totalPassivoCirculante)}`, tone: 'warning' },
        { label: 'Patrimônio Líquido', value: formatMoneyPdf(totalPatrimonioLiquido), sub: `Resultado apurado ${formatMoneyPdf(bs.resultadoExercicio)}`, tone: totalPatrimonioLiquido >= 0 ? 'success' : 'danger' },
        { label: 'Equilíbrio Contábil', value: bs.balanced ? 'Fechado' : 'Diferença', sub: bs.balanced ? 'Ativo = Passivo + PL' : 'Verificar lançamentos', tone: bs.balanced ? 'success' : 'danger' },
      ];
      const ativoRows = [
        ...bs.ativoCirculante.map((i) => ({ codigo: i.codigo, conta: i.nome, grupo: 'Ativo Circulante', saldo: formatMoneyPdf(i.valor) })),
        ...bs.ativoNaoCirculante.map((i) => ({ codigo: i.codigo, conta: i.nome, grupo: 'Ativo Não Circulante', saldo: formatMoneyPdf(i.valor) })),
      ];
      const passivoPlRows = [
        ...bs.passivoCirculante.map((i) => ({ codigo: i.codigo, conta: i.nome, grupo: 'Passivo Circulante', saldo: formatMoneyPdf(i.valor) })),
        ...bs.passivoNaoCirculante.map((i) => ({ codigo: i.codigo, conta: i.nome, grupo: 'Passivo Não Circulante', saldo: formatMoneyPdf(i.valor) })),
        ...bs.patrimonioLiquido.map((i) => ({ codigo: i.codigo, conta: i.nome, grupo: 'Patrimônio Líquido', saldo: formatMoneyPdf(i.valor) })),
      ];
      sections = [
        {
          id: 'ativo',
          title: 'Ativo (Bens e Direitos)',
          columns: catalogItem.availableColumns,
          rows: ativoRows,
          totalsRow: { codigo: '', conta: 'TOTAL DO ATIVO', grupo: '', saldo: formatMoneyPdf(bs.totalAtivo) },
          emptyMessage: 'Sem contas patrimoniais de Ativo com saldo no período.',
        },
        {
          id: 'passivo_pl',
          title: 'Passivo e Patrimônio Líquido',
          columns: catalogItem.availableColumns,
          rows: passivoPlRows,
          totalsRow: { codigo: '', conta: 'TOTAL DO PASSIVO + PATRIMÔNIO LÍQUIDO', grupo: '', saldo: formatMoneyPdf(bs.totalPassivoEPl) },
          emptyMessage: 'Sem contas patrimoniais de Passivo ou Patrimônio Líquido no período.',
        },
      ];
      break;
    }

    case 'contab_dre': {
      const cid = targetClient?.id || input.state.c[0]?.id || SELF_OFFICE_CLIENT_ID;
      const dre = calculateAccountingDre(
        workingState.chartAccounts,
        workingState.journalEntries || [],
        cid,
        { startDate: input.dateFrom, endDate: input.dateTo },
      );
      kpis = [
        { label: 'Receita Bruta', value: formatMoneyPdf(dre.receitaBruta), sub: `Líquida ${formatMoneyPdf(dre.receitaLiquida)}`, tone: 'primary' },
        { label: 'Custos (CPV / CSP)', value: formatMoneyPdf(dre.custos), sub: `Lucro Bruto ${formatMoneyPdf(dre.lucroBruto)}`, tone: 'warning' },
        { label: 'Despesas Operacionais', value: formatMoneyPdf(dre.despesasOperacionais), sub: 'administrativas e comerciais', tone: 'danger' },
        { label: 'Resultado Líquido', value: formatMoneyPdf(dre.lucroLiquido), sub: dre.lucroLiquido >= 0 ? 'Lucro no período' : 'Prejuízo no período', tone: dre.lucroLiquido >= 0 ? 'success' : 'danger' },
      ];
      const rows = (dre.lines || []).map((l) => ({
        codigo: { text: l.codigo || (l.isSubtotal ? '=' : ''), bold: Boolean(l.isSubtotal) },
        descricao: { text: l.label, bold: Boolean(l.isSubtotal) },
        valor: {
          text: formatMoneyPdf(l.valor),
          bold: Boolean(l.isSubtotal),
          tone: (l.valor > 0 ? 'success' : l.valor < 0 ? 'danger' : 'ink') as 'success' | 'danger' | 'ink',
        },
      }));
      sections = [
        {
          id: 'dre_lines',
          title: 'Demonstração do Resultado do Exercício (DRE)',
          columns: catalogItem.availableColumns,
          rows,
          totalsRow: {
            codigo: '=',
            descricao: 'RESULTADO LÍQUIDO DO EXERCÍCIO',
            valor: {
              text: formatMoneyPdf(dre.lucroLiquido),
              tone: dre.lucroLiquido >= 0 ? 'success' : 'danger',
            },
          },
          emptyMessage: 'Sem lançamentos contábeis de receitas ou despesas no período.',
        },
      ];
      break;
    }

    case 'contab_balancete': {
      const cid = targetClient?.id || input.state.c[0]?.id || SELF_OFFICE_CLIENT_ID;
      const tb = calculateTrialBalance(
        workingState.chartAccounts,
        workingState.journalEntries || [],
        cid,
        { startDate: input.dateFrom, endDate: input.dateTo, includeZeroRows: false },
      );
      kpis = [
        { label: 'Total de Débitos', value: formatMoneyPdf(tb.totalDebitos), sub: 'movimento no período', tone: 'primary' },
        { label: 'Total de Créditos', value: formatMoneyPdf(tb.totalCreditos), sub: 'movimento no período', tone: 'primary' },
        { label: 'Contas Movimentadas', value: String(tb.rows.length), sub: 'analíticas e sintéticas', tone: 'muted' },
        { label: 'Partidas Dobradas', value: tb.balanced ? 'Equilibrado' : 'Divergente', sub: tb.balanced ? 'Débito = Crédito' : 'Revisar partidas', tone: tb.balanced ? 'success' : 'danger' },
      ];
      sections = [
        {
          id: 'trial_balance',
          title: 'Balancete Analítico e Sintético',
          columns: catalogItem.availableColumns,
          rows: tb.rows.map((r) => ({
            codigo: { text: r.codigo, bold: !r.analitica },
            conta: { text: r.nome, bold: !r.analitica },
            anterior: formatMoneyPdf(r.saldoAnterior),
            debitos: formatMoneyPdf(r.debitos),
            creditos: formatMoneyPdf(r.creditos),
            atual: { text: formatMoneyPdf(r.saldoAtual), bold: !r.analitica },
          })),
          summarySkipRows: true,
          totalsRow: {
            codigo: 'TOTAL',
            conta: `${tb.rows.length} conta(s)`,
            anterior: '',
            debitos: formatMoneyPdf(tb.totalDebitos),
            creditos: formatMoneyPdf(tb.totalCreditos),
            atual: tb.balanced ? 'Equilibrado' : 'Verificar',
          },
          emptyMessage: 'Sem contas movimentadas no período.',
        },
      ];
      break;
    }

    case 'contab_diario': {
      const entries = (workingState.journalEntries || []).filter((j) =>
        inDateWindow(j.data, input.dateFrom, input.dateTo),
      );
      const totalVal = entries.reduce((sum, j) => {
        const dSum = (j.lines || []).reduce((s, ln) => s + (ln.tipo === 'D' ? Number(ln.valor) || 0 : 0), 0);
        return sum + dSum;
      }, 0);
      kpis = [
        { label: 'Lançamentos Contábeis', value: String(entries.length), sub: 'no Livro Diário', tone: 'primary' },
        { label: 'Volume Movimentado', value: formatMoneyPdf(totalVal), sub: 'soma das partidas', tone: 'success' },
      ];
      sections = [
        {
          id: 'journal_list',
          title: 'Lançamentos do Livro Diário',
          columns: catalogItem.availableColumns,
          rows: entries.map((j) => {
            const lines = j.lines || [];
            const val = lines.reduce((s, ln) => s + (ln.tipo === 'D' ? Number(ln.valor) || 0 : 0), 0);
            return {
              data: formatDate(j.data),
              origem: j.origem || 'manual',
              historico: j.historico,
              partidas: String(lines.length),
              total: formatMoneyPdf(val),
            };
          }),
          summarySkipRows: true,
          totalsRow: {
            data: 'TOTAL',
            origem: '',
            historico: `${entries.length} lançamento(s)`,
            partidas: '',
            total: formatMoneyPdf(totalVal),
          },
          emptyMessage: 'Nenhum lançamento contábil registrado no período.',
        },
      ];
      break;
    }

    case 'dp_quadro_folha': {
      const emps = workingState.hrEmployees || [];
      const activeEmps = emps.filter((e) => e.status === 'ativo');
      const totalPayroll = activeEmps.reduce((s, e) => s + (Number(e.salario) || 0), 0);
      kpis = [
        { label: 'Colaboradores Ativos', value: String(activeEmps.length), sub: `${emps.length} cadastrados no total`, tone: 'success' },
        { label: 'Folha Salarial Mensal', value: formatMoneyPdf(totalPayroll), sub: 'salários base ativos', tone: 'primary' },
        { label: 'Em Admissão / Rescisão', value: String(emps.filter((e) => e.status === 'em_admissao' || e.status === 'em_rescisao').length), sub: 'processos em andamento', tone: 'warning' },
      ];
      sections = [
        {
          id: 'dp_emps',
          title: 'Quadro de Colaboradores e Remuneração',
          columns: catalogItem.availableColumns,
          rows: emps.map((e) => ({
            empresa: getClientName(input.state.c, e.cli),
            colaborador: { text: e.nome, bold: true },
            cargo: e.cargo || '—',
            admissao: e.dataAdmissao ? formatDate(e.dataAdmissao) : '—',
            situacao: {
              text: e.status === 'ativo' ? 'Ativo' : e.status === 'desligado' ? 'Desligado' : e.status,
              tone: (e.status === 'ativo' ? 'success' : e.status === 'desligado' ? 'muted' : 'warning') as 'success' | 'muted' | 'warning',
            },
            salario: formatMoneyPdf(Number(e.salario) || 0),
          })),
          summarySkipRows: true,
          totalsRow: {
            empresa: 'TOTAL ATIVOS',
            colaborador: `${activeEmps.length} ativo(s)`,
            cargo: '',
            admissao: '',
            situacao: '',
            salario: formatMoneyPdf(totalPayroll),
          },
          emptyMessage: 'Nenhum colaborador cadastrado no escopo selecionado.',
        },
      ];
      break;
    }

    case 'dp_obrigacoes': {
      const charges = workingState.hrCharges || [];
      const esocial = workingState.hrEsocialEvents || [];
      const totalCharges = charges.reduce((s, c) => s + (Number(c.valor) || 0), 0);
      kpis = [
        { label: 'Guias de Encargos', value: String(charges.length), sub: `Total ${formatMoneyPdf(totalCharges)}`, tone: 'primary' },
        { label: 'Eventos eSocial', value: String(esocial.length), sub: `${esocial.filter((e) => e.status !== 'transmitido_confirmado').length} pendente(s)`, tone: 'warning' },
      ];
      const rows = [
        ...charges.map((c) => ({
          competencia: c.competencia || '—',
          empresa: getClientName(input.state.c, c.cli),
          tipo: `Guia ${c.tipo || 'Encargo'}`,
          venc: c.vencimento ? formatDate(c.vencimento) : '—',
          status: { text: c.status || 'pendente', tone: (c.status === 'paga' ? 'success' : 'warning') as 'success' | 'warning' },
          valor: formatMoneyPdf(Number(c.valor) || 0),
        })),
        ...esocial.map((ev) => ({
          competencia: ev.competencia || '—',
          empresa: getClientName(input.state.c, ev.cli),
          tipo: `${ev.codigoEvento} · ${ev.descricaoEvento}`,
          venc: ev.atualizadoEm ? formatDate(ev.atualizadoEm.slice(0, 10)) : '—',
          status: {
            text: ev.status,
            tone: (ev.status === 'transmitido_confirmado' ? 'success' : ev.status === 'rejeitado_governo' || ev.status === 'erro_validacao' ? 'danger' : 'warning') as 'success' | 'danger' | 'warning',
          },
          valor: '—',
        })),
      ];
      sections = [
        {
          id: 'dp_charges_esocial',
          title: 'Guias Trabalhistas e Transmissões eSocial',
          columns: catalogItem.availableColumns,
          rows,
          summarySkipRows: true,
          totalsRow: {
            competencia: 'TOTAL',
            empresa: `${charges.length} guia(s) · ${esocial.length} evento(s)`,
            tipo: '',
            venc: '',
            status: '',
            valor: formatMoneyPdf(totalCharges),
          },
          emptyMessage: 'Nenhuma guia trabalhista ou evento eSocial registrado.',
        },
      ];
      break;
    }

    case 'fiscal_notas': {
      const invoices = (workingState.fiscalInvoices || []).filter((nf) =>
        inDateWindow(nf.dataEmissao, input.dateFrom, input.dateTo),
      );
      const totalSaida = invoices.filter((i) => i.direcao === 'saida').reduce((s, i) => s + (Number(i.valorTotal) || 0), 0);
      const totalEntrada = invoices.filter((i) => i.direcao === 'entrada').reduce((s, i) => s + (Number(i.valorTotal) || 0), 0);
      const totalImpostos = invoices.reduce(
        (s, i) => s + (Number(i.vICMS) || 0) + (Number(i.vIPI) || 0) + (Number(i.vISS) || 0) + (Number(i.vPIS) || 0) + (Number(i.vCOFINS) || 0),
        0,
      );
      kpis = [
        { label: 'Notas Fiscais', value: String(invoices.length), sub: 'XML / documentos fiscais', tone: 'primary' },
        { label: 'Total Saídas', value: formatMoneyPdf(totalSaida), sub: 'vendas e serviços', tone: 'success' },
        { label: 'Total Entradas', value: formatMoneyPdf(totalEntrada), sub: 'compras e insumos', tone: 'warning' },
        { label: 'Impostos Destacados', value: formatMoneyPdf(totalImpostos), sub: 'ICMS/IPI/ISS/PIS/COFINS', tone: 'danger' },
      ];
      sections = [
        {
          id: 'fiscal_nf_rows',
          title: 'Relação de Notas Fiscais',
          columns: catalogItem.availableColumns,
          rows: invoices.map((nf) => {
            const imp =
              (Number(nf.vICMS) || 0) +
              (Number(nf.vIPI) || 0) +
              (Number(nf.vISS) || 0) +
              (Number(nf.vPIS) || 0) +
              (Number(nf.vCOFINS) || 0);
            return {
              emissao: formatDate(nf.dataEmissao),
              numero: `${nf.numero} (${nf.modeloXml})`,
              operacao: {
                text: nf.direcao === 'saida' ? 'Saída' : 'Entrada',
                tone: (nf.direcao === 'saida' ? 'success' : 'warning') as 'success' | 'warning',
              },
              participante: nf.direcao === 'saida' ? nf.destinatarioNome || 'Consumidor' : nf.emitenteNome || 'Fornecedor',
              impostos: formatMoneyPdf(imp),
              total: formatMoneyPdf(Number(nf.valorTotal) || 0),
            };
          }),
          summarySkipRows: true,
          totalsRow: {
            emissao: 'TOTAL',
            numero: `${invoices.length} nota(s)`,
            operacao: '',
            participante: '',
            impostos: formatMoneyPdf(totalImpostos),
            total: formatMoneyPdf(totalSaida + totalEntrada),
          },
          emptyMessage: 'Nenhuma nota fiscal registrada no período.',
        },
      ];
      break;
    }

    case 'fiscal_obrigacoes': {
      const reminders = workingState.taxReminders || [];
      const currentMonth = today.slice(0, 7);
      const totalEst = reminders.reduce((s, t) => s + (Number(t.valorEstimado) || 0), 0);
      const paidCount = reminders.filter((t) => (t.competenciasPagas || []).includes(currentMonth)).length;
      kpis = [
        { label: 'Obrigações Monitoradas', value: String(reminders.length), sub: `${paidCount} quitada(s) no mês`, tone: 'primary' },
        { label: 'Pendentes no Mês', value: String(Math.max(0, reminders.length - paidCount)), sub: `competência ${currentMonth}`, tone: reminders.length > paidCount ? 'warning' : 'success' },
        { label: 'Valor Estimado', value: formatMoneyPdf(totalEst), sub: 'previsão tributária', tone: 'primary' },
      ];
      sections = [
        {
          id: 'tax_obligations',
          title: 'Agenda de Obrigações Fiscais e Tributárias',
          columns: catalogItem.availableColumns,
          rows: reminders.map((t) => {
            const isPaid = (t.competenciasPagas || []).includes(currentMonth);
            return {
              tributo: { text: t.nome, bold: true },
              empresa: getClientName(input.state.c, t.cli),
              prazo: `Dia ${t.diaVencimento}`,
              status: { text: isPaid ? 'Quitada no mês' : 'Pendente', tone: (isPaid ? 'success' : 'warning') as 'success' | 'warning' },
              valor: t.valorEstimado ? formatMoneyPdf(Number(t.valorEstimado)) : '—',
            };
          }),
          summarySkipRows: true,
          totalsRow: {
            tributo: 'TOTAL',
            empresa: `${reminders.length} obrigação(ões)`,
            prazo: '',
            status: `${paidCount} quitada(s)`,
            valor: formatMoneyPdf(totalEst),
          },
          emptyMessage: 'Nenhuma obrigação fiscal cadastrada para o escopo selecionado.',
        },
      ];
      break;
    }

    case 'cad_carteira_clientes': {
      const clients = workingState.c || [];
      const activeCount = clients.filter((c) => c.st !== 'inativo').length;
      kpis = [
        { label: 'Empresas Cadastradas', value: String(clients.length), sub: `${activeCount} ativa(s)`, tone: 'primary' },
        { label: 'Com Portal Ativo', value: String(clients.filter((c) => c.pt?.on).length), sub: 'acesso liberado', tone: 'success' },
      ];
      sections = [
        {
          id: 'office_clients',
          title: 'Carteira de Empresas Clientes',
          columns: catalogItem.availableColumns,
          rows: clients.map((c) => ({
            codigo: c.codigo || '—',
            nome: { text: c.nome, bold: true },
            doc: c.doc || '—',
            regime: TAX_REGIME_LABELS[c.regime || 'simples_nacional'] || 'Simples Nacional',
            contato: [c.tel, c.email].filter(Boolean).join(' · ') || '—',
            status: { text: c.st === 'inativo' ? 'Inativo' : 'Ativo', tone: (c.st === 'inativo' ? 'muted' : 'success') as 'muted' | 'success' },
          })),
          summarySkipRows: true,
          emptyMessage: 'Nenhum cliente cadastrado.',
        },
      ];
      break;
    }

    case 'cad_clientes_empresa': {
      const cid = targetClient?.id || SELF_OFFICE_CLIENT_ID;
      const customers = resolveCompanyCustomersForCompany(input.state, cid);
      const activeCount = customers.filter((c) => c.status === 'ativo').length;
      const totalCredit = customers.reduce((s, c) => s + (Number(c.limiteCredito) || 0), 0);
      kpis = [
        { label: 'Clientes da Empresa', value: String(customers.length), sub: `${activeCount} ativo(s)`, tone: 'primary' },
        { label: 'Pessoa Jurídica / Física', value: `${customers.filter((c) => c.tipoPessoa === 'pj').length} PJ / ${customers.filter((c) => c.tipoPessoa === 'pf').length} PF`, sub: 'distribuição cadastral', tone: 'muted' },
        { label: 'Limite de Crédito Total', value: formatMoneyPdf(totalCredit), sub: 'carteira comercial', tone: 'success' },
      ];
      sections = [
        {
          id: 'company_customers_rows',
          title: 'Relação de Clientes Cadastrados',
          subtitle: `${customers.length} cadastro(s)`,
          columns: catalogItem.availableColumns,
          rows: customers.map((c) => ({
            codigo: c.codigo || '—',
            nome: { text: c.nome, bold: true },
            doc: c.documento || '—',
            categoria: getCompanyCustomerCategoryLabel(c.categoria),
            contato: [c.telefone || c.whatsapp, c.email].filter(Boolean).join(' · ') || '—',
            status: {
              text: COMPANY_CUSTOMER_STATUS_META[c.status]?.label || c.status,
              tone: (c.status === 'ativo' ? 'success' : 'muted') as 'success' | 'muted',
            },
          })),
          summarySkipRows: true,
          emptyMessage: 'Nenhum cliente cadastrado para esta empresa.',
        },
      ];
      break;
    }

    case 'cad_fornecedores': {
      const suppliers = workingState.suppliers || [];
      const activeCount = suppliers.filter((s) => s.status === 'ativo').length;
      kpis = [
        { label: 'Fornecedores Cadastrados', value: String(suppliers.length), sub: `${activeCount} ativo(s)`, tone: 'primary' },
        { label: 'Em Homologação / Inativos', value: String(suppliers.length - activeCount), sub: 'revisão cadastral', tone: 'muted' },
      ];
      sections = [
        {
          id: 'suppliers_rows',
          title: 'Relação de Fornecedores',
          columns: catalogItem.availableColumns,
          rows: suppliers.map((s) => ({
            codigo: s.codigo || '—',
            razao: { text: s.razaoSocial, bold: true },
            doc: s.documento || '—',
            categoria: getSupplierCategoryLabel(s.categoria),
            contato: [s.telefone || s.whatsapp, s.email].filter(Boolean).join(' · ') || '—',
            status: {
              text: SUPPLIER_STATUS_META[s.status]?.label || s.status,
              tone: (s.status === 'ativo' ? 'success' : s.status === 'bloqueado' ? 'danger' : 'muted') as 'success' | 'danger' | 'muted',
            },
          })),
          summarySkipRows: true,
          emptyMessage: 'Nenhum fornecedor cadastrado para este escopo.',
        },
      ];
      break;
    }

    case 'cad_contratos_honorarios': {
      const contracts = workingState.m || [];
      const totalMrr = contracts.reduce((s, m) => s + (Number(m.valor) || 0), 0);
      kpis = [
        { label: 'Contratos Ativos', value: String(contracts.length), sub: 'planos de honorários', tone: 'primary' },
        { label: 'Receita Mensal (MRR)', value: formatMoneyPdf(totalMrr), sub: 'soma mensalidades', tone: 'success' },
      ];
      sections = [
        {
          id: 'contracts_rows',
          title: 'Relação de Contratos e Honorários',
          columns: catalogItem.availableColumns,
          rows: contracts.map((m) => {
            const plan = input.state.pl.find((p) => p.id === m.pl);
            return {
              empresa: { text: getClientName(input.state.c, m.cli), bold: true },
              plano: plan?.nome || m.desc || 'Honorário mensal',
              venc: `Dia ${m.dia}`,
              vigencia: m.fim ? `Até ${formatDate(m.fim)}` : 'Indeterminado / Vigente',
              valor: { text: formatMoneyPdf(Number(m.valor) || 0), tone: 'success' as const, bold: true },
            };
          }),
          summarySkipRows: true,
          totalsRow: {
            empresa: 'TOTAL',
            plano: `${contracts.length} contrato(s)`,
            venc: '',
            vigencia: '',
            valor: formatMoneyPdf(totalMrr),
          },
          emptyMessage: 'Nenhum contrato cadastrado no escopo selecionado.',
        },
      ];
      break;
    }

    case 'com_orcamentos': {
      const quotes = (workingState.quotes || []).filter((q) =>
        inDateWindow(q.dataEmissao, input.dateFrom, input.dateTo),
      );
      const totalVal = quotes.reduce((s, q) => s + (Number(q.total) || 0), 0);
      const approved = quotes.filter((q) => q.status === 'aprovado');
      kpis = [
        { label: 'Orçamentos Emitidos', value: String(quotes.length), sub: `Total ${formatMoneyPdf(totalVal)}`, tone: 'primary' },
        { label: 'Aprovados', value: String(approved.length), sub: formatMoneyPdf(approved.reduce((s, q) => s + (Number(q.total) || 0), 0)), tone: 'success' },
      ];
      sections = [
        {
          id: 'quotes_rows',
          title: 'Orçamentos e Propostas Comerciais',
          columns: catalogItem.availableColumns,
          rows: quotes.map((q) => ({
            numero: q.numero,
            emissao: formatDate(q.dataEmissao),
            destinatario: { text: q.destinatarioNome || 'Cliente', bold: true },
            titulo: q.titulo,
            status: { text: q.status, tone: (q.status === 'aprovado' ? 'success' : q.status === 'recusado' ? 'danger' : 'warning') as 'success' | 'danger' | 'warning' },
            total: formatMoneyPdf(Number(q.total) || 0),
          })),
          summarySkipRows: true,
          totalsRow: {
            numero: 'TOTAL',
            emissao: '',
            destinatario: `${quotes.length} orçamento(s)`,
            titulo: '',
            status: '',
            total: formatMoneyPdf(totalVal),
          },
          emptyMessage: 'Nenhum orçamento registrado no período.',
        },
      ];
      break;
    }

    case 'com_recibos': {
      const clientReceipts = (workingState.clientIssuedReceipts || []).filter((r) =>
        inDateWindow(r.data, input.dateFrom, input.dateTo),
      );
      const officeReceipts = !isClientPortalContext
        ? (workingState.l || []).filter(
            (l) => l.tipo === 'r' && l.pago && l.rnum && inDateWindow(l.pago || l.venc, input.dateFrom, input.dateTo),
          )
        : [];

      const combinedRows = [
        ...clientReceipts.map((r) => ({
          numero: r.numero,
          data: formatDate(r.data),
          pagador: { text: r.pagadorNome, bold: true },
          referente: r.descricao,
          forma: r.forma || '—',
          valorNum: Number(r.valor) || 0,
          valor: formatMoneyPdf(Number(r.valor) || 0),
        })),
        ...officeReceipts.map((l) => ({
          numero: l.rnum || '—',
          data: formatDate(l.pago || l.venc),
          pagador: { text: l.cli ? getClientName(input.state.c, l.cli) : l.avulsoPagador?.nome || 'Pagador', bold: true },
          referente: l.desc,
          forma: l.forma || '—',
          valorNum: Number(l.valor) || 0,
          valor: formatMoneyPdf(Number(l.valor) || 0),
        })),
      ];
      const totalVal = combinedRows.reduce((s, r) => s + r.valorNum, 0);
      kpis = [
        { label: 'Recibos Emitidos', value: String(combinedRows.length), sub: 'comprovantes válidos', tone: 'primary' },
        { label: 'Valor Total Comprovado', value: formatMoneyPdf(totalVal), sub: 'no período', tone: 'success' },
      ];
      sections = [
        {
          id: 'receipts_rows',
          title: 'Recibos e Comprovantes Emitidos',
          columns: catalogItem.availableColumns,
          rows: combinedRows,
          summarySkipRows: true,
          totalsRow: {
            numero: 'TOTAL',
            data: '',
            pagador: `${combinedRows.length} recibo(s)`,
            referente: '',
            forma: '',
            valor: formatMoneyPdf(totalVal),
          },
          emptyMessage: 'Nenhum recibo emitido no período.',
        },
      ];
      break;
    }

    case 'est_inventario': {
      const items = workingState.inventoryItems || [];
      const totalQty = items.reduce((s, i) => s + (Number(i.quantidade) || 0), 0);
      const totalVal = items.reduce(
        (s, i) => s + (Number(i.quantidade) || 0) * (Number(i.valorUnitario) || 0),
        0,
      );
      kpis = [
        { label: 'Itens Cadastrados', value: String(items.length), sub: `${totalQty} unidade(s) em estoque`, tone: 'primary' },
        { label: 'Valor Total do Inventário', value: formatMoneyPdf(totalVal), sub: 'custo de aquisição', tone: 'success' },
      ];
      sections = [
        {
          id: 'inventory_rows',
          title: 'Posição de Estoque e Inventário',
          columns: catalogItem.availableColumns,
          rows: items.map((i) => {
            const sub = (Number(i.quantidade) || 0) * (Number(i.valorUnitario) || 0);
            return {
              codigo: i.codigo || '—',
              produto: { text: i.descricao, bold: true },
              unidade: i.unidade || 'UN',
              qtd: String(i.quantidade),
              unitario: formatMoneyPdf(Number(i.valorUnitario) || 0),
              total: formatMoneyPdf(sub),
            };
          }),
          summarySkipRows: true,
          totalsRow: {
            codigo: 'TOTAL',
            produto: `${items.length} item(ns)`,
            unidade: '',
            qtd: String(totalQty),
            unitario: '',
            total: formatMoneyPdf(totalVal),
          },
          emptyMessage: 'Nenhum item de estoque cadastrado.',
        },
      ];
      break;
    }

    case 'ger_documentos': {
      const docs = (workingState.d || []).filter((d) =>
        inDateWindow(d.data, input.dateFrom, input.dateTo),
      );
      const isGuideDoc = (d: (typeof docs)[number]) => d.cat === 'guia';
      const paidGuides = docs.filter((d) => isGuideDoc(d) && d.gst === 'g').length;
      const openGuides = docs.filter((d) => isGuideDoc(d) && d.gst !== 'g').length;
      kpis = [
        { label: 'Documentos Arquivados', value: String(docs.length), sub: 'no período', tone: 'primary' },
        { label: 'Guias Quitadas / Abertas', value: `${paidGuides} / ${openGuides}`, sub: 'controle de guias', tone: openGuides > 0 ? 'warning' : 'success' },
      ];
      sections = [
        {
          id: 'docs_rows',
          title: 'Inventário de Documentos e Guias',
          columns: catalogItem.availableColumns,
          rows: docs.map((d) => {
            const tipoObj = input.state.tp.find((t) => t.id === d.tp);
            const guide = isGuideDoc(d);
            const paid = d.gst === 'g';
            return {
              data: formatDate(d.data),
              empresa: getClientName(input.state.c, d.cli),
              nome: { text: d.nome, bold: true },
              tipo: tipoObj?.nome || (guide ? 'Guia' : 'Documento'),
              validade: d.venc ? formatDate(d.venc) : '—',
              status: {
                text: guide ? (paid ? 'Guia Paga' : 'Guia Aberta') : 'Arquivado',
                tone: (guide ? (paid ? 'success' : 'warning') : 'muted') as 'success' | 'warning' | 'muted',
              },
            };
          }),
          summarySkipRows: true,
          emptyMessage: 'Nenhum documento arquivado no período.',
        },
      ];
      break;
    }

    case 'ger_auditoria': {
      const logs = (workingState.audit || []).filter((a) => {
        const iso = a.t ? new Date(a.t).toISOString().slice(0, 10) : '';
        return inDateWindow(iso, input.dateFrom, input.dateTo);
      });
      kpis = [
        { label: 'Registros de Auditoria', value: String(logs.length), sub: 'trilha imutável de ações', tone: 'primary' },
      ];
      sections = [
        {
          id: 'audit_rows',
          title: 'Trilha de Auditoria do Sistema',
          columns: catalogItem.availableColumns,
          rows: logs.slice(0, 120).map((a) => ({
            data: a.t ? formatDate(new Date(a.t).toISOString().slice(0, 10)) : '—',
            usuario: { text: a.q || 'Sistema', bold: true },
            acao: a.a,
          })),
          summarySkipRows: true,
          emptyMessage: 'Nenhum registro de auditoria no período.',
        },
      ];
      break;
    }

    case 'ger_consolidado':
    default: {
      const bills = workingState.clientFinancialBills || [];
      const bookEntries = workingState.bookkeepingEntries || [];
      const ledger = workingState.l || [];
      const cashIn = bookEntries.filter((e) => e.tipo === 'entrada').reduce((s, e) => s + (Number(e.valor) || 0), 0);
      const cashOut = bookEntries.filter((e) => e.tipo === 'saida').reduce((s, e) => s + (Number(e.valor) || 0), 0);
      const recOpen = isExternalClientOperational
        ? bills.filter((b) => b.tipo === 'receber' && !b.pagoEm).reduce((s, b) => s + (Number(b.valor) || 0), 0)
        : ledger.filter((l) => l.tipo === 'r').reduce((s, l) => s + getEntryRemainingAmount(l), 0);
      const payOpen = isExternalClientOperational
        ? bills.filter((b) => b.tipo === 'pagar' && !b.pagoEm).reduce((s, b) => s + (Number(b.valor) || 0), 0)
        : ledger.filter((l) => l.tipo === 'p').reduce((s, l) => s + getEntryRemainingAmount(l), 0);
      const customersCount = targetClient
        ? resolveCompanyCustomersForCompany(input.state, targetClient.id).length
        : (workingState.c || []).length;

      kpis = [
        { label: 'Saldo Fluxo de Caixa', value: formatMoneyPdf(cashIn - cashOut), sub: `Entradas ${formatMoneyPdf(cashIn)}`, tone: cashIn - cashOut >= 0 ? 'success' : 'danger' },
        { label: 'A Receber em Aberto', value: formatMoneyPdf(recOpen), sub: 'títulos pendentes', tone: 'primary' },
        { label: 'A Pagar em Aberto', value: formatMoneyPdf(payOpen), sub: 'compromissos pendentes', tone: payOpen > 0 ? 'warning' : 'success' },
        { label: 'Clientes / Documentos', value: `${customersCount} / ${(workingState.d || []).length}`, sub: 'base ativa registrada', tone: 'primary' },
      ];

      sections = [
        {
          id: 'executive_summary',
          title: 'Consolidado Executivo por Módulo',
          columns: catalogItem.availableColumns,
          rows: [
            { area: 'Fluxo de Caixa', indicador: 'Saldo Realizado (Entradas − Saídas)', valor: formatMoneyPdf(cashIn - cashOut), situacao: { text: cashIn - cashOut >= 0 ? 'Positivo' : 'Atenção', tone: (cashIn - cashOut >= 0 ? 'success' : 'danger') as 'success' | 'danger' } },
            { area: 'Contas a Receber', indicador: 'Saldo em Aberto', valor: formatMoneyPdf(recOpen), situacao: { text: recOpen > 0 ? 'Em cobrança' : 'Liquidado', tone: (recOpen > 0 ? 'warning' : 'success') as 'warning' | 'success' } },
            { area: 'Contas a Pagar', indicador: 'Compromissos em Aberto', valor: formatMoneyPdf(payOpen), situacao: { text: payOpen > 0 ? 'A pagar' : 'Em dia', tone: (payOpen > 0 ? 'warning' : 'success') as 'warning' | 'success' } },
            { area: 'Contabilidade', indicador: 'Lançamentos Contábeis (Diário)', valor: String((workingState.journalEntries || []).length), situacao: { text: 'Escriturado', tone: 'primary' as const } },
            { area: 'Fiscal e Tributário', indicador: 'Notas Fiscais e Obrigações', valor: `${(workingState.fiscalInvoices || []).length} NF · ${(workingState.taxReminders || []).length} Obrig.`, situacao: { text: 'Monitorado', tone: 'primary' as const } },
            { area: 'Comercial e Cadastros', indicador: 'Clientes, Fornecedores e Orçamentos', valor: `${customersCount} cli · ${(workingState.suppliers || []).length} forn · ${(workingState.quotes || []).length} orç`, situacao: { text: 'Ativo', tone: 'success' as const } },
            { area: 'Documentos', indicador: 'Arquivos e Guias Registradas', valor: String((workingState.d || []).length), situacao: { text: 'Arquivado', tone: 'primary' as const } },
          ],
        },
      ];
      break;
    }
  }

  // Apply cross-report category & responsible row filters cleanly for reports whose rows carry matching fields
  if (activeCategoryFilter || activeResponsibleFilter) {
    const catNeedle = activeCategoryFilter.toLowerCase();
    const respNeedle = activeResponsibleFilter.toLowerCase();
    sections = sections.map((sec) => {
      if (!sec.rows || !sec.rows.length) return sec;
      const filteredRows = sec.rows.filter((row) => {
        const readCell = (key: string) => {
          const v = row[key];
          if (v === undefined || v === null) return '';
          if (typeof v === 'object') return v.text || '';
          return String(v);
        };
        if (catNeedle) {
          const catText = `${readCell('categoria')} ${readCell('cargo')} ${readCell('tipo')} ${readCell('area')}`.trim().toLowerCase();
          if (catText && !catText.includes(catNeedle)) return false;
        }
        if (respNeedle) {
          const respText = `${readCell('usuario')} ${readCell('responsavel')} ${readCell('colaborador')}`.trim().toLowerCase();
          if (respText && !respText.includes(respNeedle)) return false;
        }
        return true;
      });
      return {
        ...sec,
        rows: filteredRows,
        subtitle: sec.subtitle ? `${filteredRows.length} registro(s)` : sec.subtitle,
      };
    });
  }

  observations.push(
    'Relatório gerado automaticamente com base exclusiva nos registros reais armazenados no sistema APEX Gestão Contábil Inteligente, sem alteração de lançamentos financeiros ou contábeis.',
  );

  return {
    spec: {
      reportKey: catalogItem.key,
      category: catalogItem.category,
      title: catalogItem.title,
      subtitle: REPORT_CATEGORY_META[catalogItem.category].shortLabel,
      periodLabel,
      filtersSummary,
      kpis,
      sections,
      observations,
      ...(identity.officeAttribution && effectiveContext !== 'area_cliente'
        ? {
            signatureLine: {
              leftLabel: identity.razaoSocial,
              leftSub: identity.cnpj ? `CNPJ/CPF ${identity.cnpj}` : 'Titular do documento',
              rightLabel: identity.officeAttribution.accountantName || identity.officeAttribution.officeName,
              rightSub: [identity.officeAttribution.officeName, identity.officeAttribution.accountantCrc]
                .filter(Boolean)
                .join(' · '),
            },
          }
        : undefined),
    },
    identity,
    catalogItem,
  };
}

/**
 * Creates a standardized immutable emission history entry (never duplicates ledger records).
 */
export function buildReportEmissionHistoryRecord(params: {
  spec: UnifiedReportDocumentSpec;
  identity: ResolvedReportIdentity;
  actorName: string;
  format: ReportExportFormat;
  detailLevel: ReportDetailLevel;
  orientation: ReportOrientation;
  showLogo: boolean;
  consolidated?: boolean;
  validationCode: string;
  filename: string;
  emittedAt: string;
  emissionParams?: ReportEmissionRecord['params'];
}): ReportEmissionRecord {
  return {
    id: uid(),
    reportKey: params.spec.reportKey,
    reportTitle: params.spec.title,
    category: params.spec.category,
    context: params.identity.context,
    companyId: params.identity.companyId,
    companyName: params.identity.razaoSocial,
    companyDoc: params.identity.cnpj || undefined,
    emittedBy: params.actorName,
    emittedAt: params.emittedAt,
    periodLabel: params.spec.periodLabel,
    filtersSummary: params.spec.filtersSummary,
    format: params.format,
    detailLevel: params.detailLevel,
    orientation: params.orientation,
    showLogo: params.showLogo,
    consolidated: Boolean(params.consolidated),
    validationCode: params.validationCode,
    filename: params.filename,
    params: params.emissionParams,
  };
}
