import {
  AccountingFunctionalArea,
  AccountingIntakeCategory,
  AccountingIntakeHistoryItem,
  AccountingIntakeRecord,
  AccountingStandardCode,
  AccountingWorkflowStatus,
  AppState,
  ChartAccount,
  Client,
  CompanyActivitySector,
  CompanySize,
  JournalEntry,
  MonthlyClosingRecord,
  MonthlyClosingStepKey,
  MonthlyClosingStepState,
  NormativeRuleRecord,
  NormativeRuleScope,
  RecognitionBasis,
  TaxFilingPeriodicity,
  TaxRegime,
} from '../types/apex';
import { calculateTrialBalance, DEFAULT_CHART_OF_ACCOUNTS } from './accounting';
import { uid } from './format';

export const COMPANY_SIZE_LABELS: Record<CompanySize, string> = {
  mei: 'MEI — Microempreendedor Individual',
  me: 'ME — Microempresa',
  epp: 'EPP — Empresa de Pequeno Porte',
  medio: 'Médio Porte',
  grande: 'Grande Porte',
};

export const COMPANY_ACTIVITY_LABELS: Record<CompanyActivitySector, string> = {
  servicos: 'Prestação de Serviços',
  comercio: 'Comércio',
  industria: 'Indústria',
  misto: 'Comércio e Serviços (Misto)',
  agronegocio: 'Agronegócio / Rural',
};

export const ACCOUNTING_STANDARD_LABELS: Record<AccountingStandardCode, string> = {
  itg_1000: 'ITG 1000 — Modelo Contábil para ME e EPP',
  nbc_tg_1002: 'NBC TG 1002 — Contabilidade para Microentidades',
  nbc_tg_1001: 'NBC TG 1001 — Contabilidade para Pequenas Empresas',
  nbc_tg_1000: 'NBC TG 1000 (R1) — Contabilidade para PMEs',
  nbc_tg_completa: 'NBC TG Completa (Full IFRS / CPC)',
};

export const RECOGNITION_BASIS_LABELS: Record<RecognitionBasis, string> = {
  competencia: 'Regime de Competência',
  caixa: 'Regime de Caixa (Auxiliar Fiscal)',
};

export const TAX_PERIODICITY_LABELS: Record<TaxFilingPeriodicity, string> = {
  mensal: 'Apuração Mensal',
  trimestral: 'Apuração Trimestral',
  anual: 'Apuração Anual',
};

export const NORMATIVE_SCOPE_LABELS: Record<NormativeRuleScope, string> = {
  contabil: 'Norma Contábil (CFC)',
  tributario: 'Regime Tributário',
  sped: 'SPED / Obrigações Acessórias',
  trabalhista: 'Trabalhista / Previdenciário',
};

export interface WorkflowStatusMeta {
  code: AccountingWorkflowStatus;
  label: string;
  clientLabel: string;
  description: string;
  tone: 'slate' | 'blue' | 'amber' | 'indigo' | 'teal' | 'emerald' | 'rose';
}

export const ACCOUNTING_WORKFLOW_META: Record<AccountingWorkflowStatus, WorkflowStatusMeta> = {
  recebida: {
    code: 'recebida',
    label: 'Recebida',
    clientLabel: 'Recebida pelo escritório',
    description: 'Informação recebida pelo escritório aguardando triagem inicial.',
    tone: 'blue',
  },
  aguardando_conferencia: {
    code: 'aguardando_conferencia',
    label: 'Aguardando conferência',
    clientLabel: 'Na fila de conferência',
    description: 'Na fila da equipe contábil para conferência de documentos e valores.',
    tone: 'slate',
  },
  pendente_informacao: {
    code: 'pendente_informacao',
    label: 'Pendente de informação',
    clientLabel: 'Ação necessária — enviar complemento',
    description: 'Falta documento, comprovante ou esclarecimento solicitado ao cliente.',
    tone: 'amber',
  },
  em_conferencia: {
    code: 'em_conferencia',
    label: 'Em conferência',
    clientLabel: 'Em conferência pelo contador',
    description: 'Sendo validada e classificada pelo contador responsável.',
    tone: 'indigo',
  },
  aprovada: {
    code: 'aprovada',
    label: 'Aprovada',
    clientLabel: 'Validada pela contabilidade',
    description: 'Conferida e aprovada, pronta para processamento contábil definitivo.',
    tone: 'teal',
  },
  processada: {
    code: 'processada',
    label: 'Processada',
    clientLabel: 'Concluída e contabilizada',
    description: 'Integrada aos registros contábeis e módulos correspondentes.',
    tone: 'emerald',
  },
  corrigida_estornada: {
    code: 'corrigida_estornada',
    label: 'Corrigida / Estornada',
    clientLabel: 'Ajustada com registro de estorno',
    description: 'Ajustada mediante estorno formal com rastreabilidade preservada.',
    tone: 'rose',
  },
};

export interface IntakeCategoryMeta {
  code: AccountingIntakeCategory;
  label: string;
  clientPrompt: string;
  areaDestino: AccountingFunctionalArea;
  generatesAccountingEntry: boolean;
  defaultDebitCode: string;
  defaultCreditCode: string;
}

export const ACCOUNTING_INTAKE_CATEGORY_META: Record<AccountingIntakeCategory, IntakeCategoryMeta> = {
  venda: {
    code: 'venda',
    label: 'Vendas / Faturamento',
    clientPrompt: 'Informe vendas de serviços ou mercadorias realizadas no mês.',
    areaDestino: 'contabil',
    generatesAccountingEntry: true,
    defaultDebitCode: '1.1.02.01',
    defaultCreditCode: '3.1.01.01',
  },
  recebimento: {
    code: 'recebimento',
    label: 'Recebimentos de Clientes',
    clientPrompt: 'Informe valores efetivamente recebidos via PIX, boleto, cartão ou transferência.',
    areaDestino: 'financeiro',
    generatesAccountingEntry: true,
    defaultDebitCode: '1.1.01.02',
    defaultCreditCode: '1.1.02.01',
  },
  compra: {
    code: 'compra',
    label: 'Compras de Mercadorias / Insumos',
    clientPrompt: 'Informe compras para revenda, matéria-prima ou equipamentos da empresa.',
    areaDestino: 'fiscal',
    generatesAccountingEntry: true,
    defaultDebitCode: '4.1.01.01',
    defaultCreditCode: '2.1.01.01',
  },
  despesa: {
    code: 'despesa',
    label: 'Despesas Operacionais',
    clientPrompt: 'Informe aluguel, energia, internet, software, marketing, manutenção e despesas gerais.',
    areaDestino: 'contabil',
    generatesAccountingEntry: true,
    defaultDebitCode: '5.2.01.02',
    defaultCreditCode: '1.1.01.02',
  },
  pagamento: {
    code: 'pagamento',
    label: 'Pagamentos Efetuados',
    clientPrompt: 'Informe boletos, fornecedores, tributos ou contas já quitados pela empresa.',
    areaDestino: 'financeiro',
    generatesAccountingEntry: true,
    defaultDebitCode: '2.1.01.01',
    defaultCreditCode: '1.1.01.02',
  },
  conta_pagar: {
    code: 'conta_pagar',
    label: 'Contas a Pagar (A Vencer)',
    clientPrompt: 'Informe compromissos e boletos a vencer para controle e provisão contábil.',
    areaDestino: 'financeiro',
    generatesAccountingEntry: true,
    defaultDebitCode: '5.2.01.04',
    defaultCreditCode: '2.1.01.01',
  },
  conta_receber: {
    code: 'conta_receber',
    label: 'Contas a Receber (A Vencer)',
    clientPrompt: 'Informe vendas parceladas ou faturas a receber de clientes.',
    areaDestino: 'financeiro',
    generatesAccountingEntry: true,
    defaultDebitCode: '1.1.02.01',
    defaultCreditCode: '3.1.01.01',
  },
  movimentacao_bancaria: {
    code: 'movimentacao_bancaria',
    label: 'Movimentação / Extrato Bancário',
    clientPrompt: 'Envie extratos bancários (OFX/PDF) ou informe tarifas, rendimentos e transferências.',
    areaDestino: 'contabil',
    generatesAccountingEntry: true,
    defaultDebitCode: '5.3.01.01',
    defaultCreditCode: '1.1.01.02',
  },
  retirada_socio: {
    code: 'retirada_socio',
    label: 'Retirada dos Sócios (Pró-labore / Lucros)',
    clientPrompt: 'Informe retiradas feitas pelos sócios para classificação correta pelo contador.',
    areaDestino: 'contabil',
    generatesAccountingEntry: true,
    defaultDebitCode: '2.3.02.01',
    defaultCreditCode: '1.1.01.02',
  },
  contratacao_desligamento: {
    code: 'contratacao_desligamento',
    label: 'Contratação, Férias ou Desligamento (DP)',
    clientPrompt: 'Informe admissões, desligamentos, faltas, horas extras ou alterações de colaboradores.',
    areaDestino: 'pessoal',
    generatesAccountingEntry: false,
    defaultDebitCode: '5.1.01.01',
    defaultCreditCode: '2.1.02.01',
  },
  documento_fiscal: {
    code: 'documento_fiscal',
    label: 'Documentos Fiscais (NF-e / NFS-e / XML)',
    clientPrompt: 'Envie notas fiscais de entrada, saída, XMLs ou cancelamentos do período.',
    areaDestino: 'fiscal',
    generatesAccountingEntry: false,
    defaultDebitCode: '1.1.02.01',
    defaultCreditCode: '3.1.01.01',
  },
  nota_comprovante: {
    code: 'nota_comprovante',
    label: 'Notas e Comprovantes Diversos',
    clientPrompt: 'Envie recibos, comprovantes de pagamento, contratos ou documentos complementares.',
    areaDestino: 'contabil',
    generatesAccountingEntry: true,
    defaultDebitCode: '5.2.01.04',
    defaultCreditCode: '1.1.01.02',
  },
  outra_solicitacao: {
    code: 'outra_solicitacao',
    label: 'Outra Informação Solicitada pelo Escritório',
    clientPrompt: 'Responda solicitações específicas do escritório ou envie informações adicionais.',
    areaDestino: 'contabil',
    generatesAccountingEntry: false,
    defaultDebitCode: '5.2.01.04',
    defaultCreditCode: '1.1.01.02',
  },
};

export const DEFAULT_NORMATIVE_RULES: NormativeRuleRecord[] = [
  {
    id: 'norm-itg-2000',
    codigo: 'ITG 2000 (R1)',
    titulo: 'Escrituração Contábil — Formalidades do Diário e Razão',
    escopo: 'contabil',
    orgao: 'CFC',
    regimesAplicaveis: ['simples_nacional', 'lucro_presumido', 'lucro_real', 'mei'],
    vigenciaInicio: '2014-12',
    versao: '1.0',
    ativo: true,
    descricao:
      'Estabelece critérios e procedimentos obrigatórios de escrituração contábil, partidas dobradas, histórico, documentação hábil, retificação por estorno e assinatura do contador.',
    impactoDemonstracoes: 'Livro Diário, Livro Razão e retificação exclusiva por estorno/transferência/complementação.',
    impactoObrigacoes: 'Guarda documental e rastreabilidade contábil obrigatória.',
  },
  {
    id: 'norm-nbc-tg-1002',
    codigo: 'NBC TG 1002',
    titulo: 'Contabilidade para Microentidades',
    escopo: 'contabil',
    orgao: 'CFC',
    regimesAplicaveis: ['mei', 'simples_nacional', 'lucro_presumido'],
    portesAplicaveis: ['mei', 'me'],
    vigenciaInicio: '2023-01',
    versao: '1.0',
    ativo: true,
    descricao:
      'Norma simplificada para microentidades com receita bruta anual dentro do limite vigente do CFC, permitindo conjunto simplificado de demonstrações.',
    impactoDemonstracoes: 'Balanço Patrimonial, DRE e DLPA (ou DMPL); DFC facultativa.',
    impactoObrigacoes: 'Escrituração contábil simplificada com comprovação de distribuição de lucros.',
  },
  {
    id: 'norm-nbc-tg-1001',
    codigo: 'NBC TG 1001',
    titulo: 'Contabilidade para Pequenas Empresas',
    escopo: 'contabil',
    orgao: 'CFC',
    regimesAplicaveis: ['simples_nacional', 'lucro_presumido', 'lucro_real'],
    portesAplicaveis: ['me', 'epp'],
    vigenciaInicio: '2023-01',
    versao: '1.0',
    ativo: true,
    descricao:
      'Disciplina reconhecimento, mensuração e divulgação contábil para pequenas empresas com estrutura equilibrada de demonstrações.',
    impactoDemonstracoes: 'Balanço Patrimonial, DRE, DLPA/DMPL e Notas Explicativas.',
    impactoObrigacoes: 'Conformidade contábil para distribuição de lucros isentos e análise de crédito.',
  },
  {
    id: 'norm-nbc-tg-1000',
    codigo: 'NBC TG 1000 (R1)',
    titulo: 'Contabilidade para Pequenas e Médias Empresas (PMEs)',
    escopo: 'contabil',
    orgao: 'CFC',
    regimesAplicaveis: ['lucro_presumido', 'lucro_real', 'simples_nacional'],
    portesAplicaveis: ['epp', 'medio'],
    vigenciaInicio: '2017-01',
    versao: '2.0',
    ativo: true,
    descricao:
      'Conjunto completo para PMEs incluindo DFC, DMPL e Notas Explicativas detalhadas por competência.',
    impactoDemonstracoes: 'Balanço Patrimonial, DRE, DMPL, DFC e Notas Explicativas obrigatórias.',
    impactoObrigacoes: 'Base técnica para ECD e auditoria externa.',
  },
  {
    id: 'norm-nbc-tg-completa',
    codigo: 'NBC TG Completa',
    titulo: 'Normas Brasileiras de Contabilidade Completas (Full IFRS)',
    escopo: 'contabil',
    orgao: 'CFC / CPC',
    regimesAplicaveis: ['lucro_real'],
    portesAplicaveis: ['grande'],
    vigenciaInicio: '2010-01',
    versao: '3.0',
    ativo: true,
    descricao:
      'Aplicável a companhias de grande porte e entidades reguladas com conjunto completo de demonstrações e testes de recuperabilidade.',
    impactoDemonstracoes: 'BP, DRE, DRA, DMPL, DFC, DVA (quando aplicável) e Notas Explicativas completas.',
    impactoObrigacoes: 'ECD, ECF e auditoria independente quando aplicável.',
  },
  {
    id: 'norm-lc-123',
    codigo: 'LC 123/2006',
    titulo: 'Estatuto Nacional da Microempresa e EPP — Simples Nacional',
    escopo: 'tributario',
    orgao: 'Receita Federal / CGSN',
    regimesAplicaveis: ['simples_nacional', 'mei'],
    vigenciaInicio: '2007-07',
    versao: '2025.1',
    ativo: true,
    descricao:
      'Regras de apuração unificada (PGDAS-D / DAS), Fator R, limites de faturamento, DEFIS anual e DASN-SIMEI.',
    impactoObrigacoes: 'PGDAS-D mensal, DAS dia 20, DEFIS anual (ou DASN-SIMEI para MEI).',
  },
  {
    id: 'norm-lucro-presumido',
    codigo: 'IN RFB 1.700/2017',
    titulo: 'Apuração de IRPJ, CSLL, PIS e COFINS — Lucro Presumido',
    escopo: 'tributario',
    orgao: 'Receita Federal',
    regimesAplicaveis: ['lucro_presumido'],
    vigenciaInicio: '2017-03',
    versao: '2025.1',
    ativo: true,
    descricao:
      'Percentuais de presunção por atividade, apuração trimestral de IRPJ/CSLL, PIS/COFINS cumulativo mensal e controle de distribuição de lucros.',
    impactoObrigacoes: 'EFD-Contribuições, DCTFWeb/MIT, EFD-Reinf, ECD (se lucros > presunção) e ECF.',
  },
  {
    id: 'norm-lucro-real',
    codigo: 'RIR/2018 — Dec. 9.580',
    titulo: 'Regulamento do Imposto de Renda — Lucro Real (LALUR/LACS)',
    escopo: 'tributario',
    orgao: 'Receita Federal',
    regimesAplicaveis: ['lucro_real'],
    vigenciaInicio: '2018-11',
    versao: '2025.1',
    ativo: true,
    descricao:
      'Apuração real por competência com adições, exclusões e compensações no e-LALUR/e-LACS e PIS/COFINS não cumulativo com créditos.',
    impactoObrigacoes: 'ECD obrigatória, ECF com e-LALUR/e-LACS, EFD-Contribuições, EFD-ICMS/IPI e DCTFWeb.',
  },
  {
    id: 'norm-sped-ecd-ecf',
    codigo: 'SPED ECD / ECF',
    titulo: 'Escrituração Contábil Digital e Escrituração Contábil Fiscal',
    escopo: 'sped',
    orgao: 'Receita Federal',
    regimesAplicaveis: ['lucro_real', 'lucro_presumido'],
    vigenciaInicio: '2014-01',
    versao: '2025.1',
    ativo: true,
    descricao:
      'Validação de plano de contas referencial, saldos encerrados por competência, livros digitais e transmissão anual.',
    impactoObrigacoes: 'Entrega anual da ECD (até último dia útil de junho) e ECF (até último dia útil de julho).',
  },
  {
    id: 'norm-esocial-dctfweb',
    codigo: 'eSocial / DCTFWeb / FGTS Digital',
    titulo: 'Escrituração Digital da Folha, Encargos e Retenções (EFD-Reinf)',
    escopo: 'trabalhista',
    orgao: 'RFB / MTE',
    regimesAplicaveis: ['simples_nacional', 'lucro_presumido', 'lucro_real', 'mei'],
    vigenciaInicio: '2024-03',
    versao: '2025.1',
    ativo: true,
    descricao:
      'Eventos periódicos e não periódicos de folha, pró-labore, FGTS Digital, EFD-Reinf e consolidação previdenciária na DCTFWeb.',
    impactoObrigacoes: 'Fechamento mensal do eSocial, guia FGTS Digital e transmissão da DCTFWeb.',
  },
];

export const mergeNormativeRules = (savedRules?: NormativeRuleRecord[]): NormativeRuleRecord[] => {
  const map = new Map<string, NormativeRuleRecord>();
  for (const def of DEFAULT_NORMATIVE_RULES) {
    map.set(def.id, { ...def });
  }
  for (const saved of savedRules || []) {
    if (saved && saved.id) {
      map.set(saved.id, { ...saved });
    }
  }
  return Array.from(map.values());
};

export const inferCompanySize = (client?: Client | null): CompanySize => {
  if (client?.porte) return client.porte;
  const regime = client?.regime || 'simples_nacional';
  if (regime === 'mei') return 'mei';
  if (regime === 'lucro_real') return 'medio';
  if (regime === 'lucro_presumido') return 'epp';
  return 'me';
};

export const inferAccountingStandard = (client?: Client | null): AccountingStandardCode => {
  if (client?.enquadramentoContabil) return client.enquadramentoContabil;
  const size = inferCompanySize(client);
  if (size === 'mei' || size === 'me') return 'nbc_tg_1002';
  if (size === 'epp') return 'nbc_tg_1001';
  if (size === 'medio') return 'nbc_tg_1000';
  return 'nbc_tg_completa';
};

export const inferCompanyActivity = (client?: Client | null): CompanyActivitySector => {
  if (client?.atividadeEconomica) return client.atividadeEconomica;
  const text = `${client?.cnae || ''} ${client?.obs || ''} ${client?.nome || ''}`.toLowerCase();
  if (/comerc|loja|varej|atacad|mercado|farmac/.test(text)) return 'comercio';
  if (/industr|fabric|manufat/.test(text)) return 'industria';
  if (/agro|rural|fazend/.test(text)) return 'agronegocio';
  return 'servicos';
};

export const isRuleEffectiveForCompetence = (
  rule: NormativeRuleRecord,
  competencia: string,
): boolean => {
  if (!rule.ativo) return false;
  const comp = (competencia || '').slice(0, 7);
  if (!/^\d{4}-\d{2}$/.test(comp)) return true;
  if (rule.vigenciaInicio && comp < rule.vigenciaInicio.slice(0, 7)) return false;
  if (rule.vigenciaFim && comp > rule.vigenciaFim.slice(0, 7)) return false;
  return true;
};

export const resolveApplicableNormativeRules = (
  client: Client | null | undefined,
  competencia: string,
  allRules?: NormativeRuleRecord[],
  closedRecord?: MonthlyClosingRecord | null,
): NormativeRuleRecord[] => {
  const merged = mergeNormativeRules(allRules);
  const regime: TaxRegime = client?.regime || 'simples_nacional';
  const size = inferCompanySize(client);

  return merged
    .filter((rule) => {
      if (!rule.regimesAplicaveis.includes(regime)) return false;
      if (rule.portesAplicaveis && rule.portesAplicaveis.length > 0 && !rule.portesAplicaveis.includes(size)) {
        return false;
      }
      if (closedRecord?.status === 'fechado' && closedRecord.normativeSnapshotVersions) {
        // Closed competence honors the frozen snapshot versions recorded at closing time.
        if (closedRecord.normativeSnapshotVersions[rule.id]) return true;
        return isRuleEffectiveForCompetence(rule, competencia);
      }
      return isRuleEffectiveForCompetence(rule, competencia);
    })
    .map((rule) => {
      if (closedRecord?.status === 'fechado' && closedRecord.normativeSnapshotVersions?.[rule.id]) {
        return {
          ...rule,
          versao: closedRecord.normativeSnapshotVersions[rule.id],
        };
      }
      return rule;
    });
};

export const updateNormativeRuleWithVersion = (
  existing: NormativeRuleRecord,
  updates: {
    titulo?: string;
    vigenciaInicio: string;
    vigenciaFim?: string;
    versao: string;
    descricao: string;
    impactoDemonstracoes?: string;
    impactoObrigacoes?: string;
    ativo?: boolean;
    resumoAlteracao: string;
    usuario: string;
    dataAlteracao?: string;
  },
): NormativeRuleRecord => {
  const nowIso = updates.dataAlteracao || new Date().toISOString();
  const prevLog = existing.historicoAlteracoes || [];
  return {
    ...existing,
    titulo: updates.titulo?.trim() || existing.titulo,
    vigenciaInicio: updates.vigenciaInicio.slice(0, 7),
    vigenciaFim: updates.vigenciaFim?.trim() ? updates.vigenciaFim.slice(0, 7) : undefined,
    versao: updates.versao.trim() || existing.versao,
    descricao: updates.descricao.trim() || existing.descricao,
    impactoDemonstracoes: updates.impactoDemonstracoes?.trim() || existing.impactoDemonstracoes,
    impactoObrigacoes: updates.impactoObrigacoes?.trim() || existing.impactoObrigacoes,
    ativo: updates.ativo ?? existing.ativo,
    atualizadoPor: updates.usuario,
    atualizadoEm: nowIso,
    historicoAlteracoes: [
      {
        versao: updates.versao.trim() || existing.versao,
        dataAlteracao: nowIso,
        usuario: updates.usuario,
        resumo: updates.resumoAlteracao.trim() || 'Atualização normativa com controle de vigência.',
        vigenciaInicio: updates.vigenciaInicio.slice(0, 7),
        vigenciaFim: updates.vigenciaFim?.trim() ? updates.vigenciaFim.slice(0, 7) : undefined,
      },
      ...prevLog,
    ],
  };
};

export interface CompanyAccountingProfile {
  regime: TaxRegime;
  porte: CompanySize;
  atividadeEconomica: CompanyActivitySector;
  enquadramentoContabil: AccountingStandardCode;
  regimeReconhecimento: RecognitionBasis;
  periodicidadeApuracao: TaxFilingPeriodicity;
  usaEstoque: boolean;
  possuiFolha: boolean;
  demonstracoesObrigatorias: string[];
  obrigacoesFiscais: string[];
  obrigacoesPessoal: string[];
  normasAplicaveis: NormativeRuleRecord[];
}

export const resolveCompanyAccountingProfile = (
  client: Client | null | undefined,
  competencia: string,
  allRules?: NormativeRuleRecord[],
  closedRecord?: MonthlyClosingRecord | null,
): CompanyAccountingProfile => {
  const regime: TaxRegime = client?.regime || 'simples_nacional';
  const porte = inferCompanySize(client);
  const atividadeEconomica = inferCompanyActivity(client);
  const enquadramentoContabil = inferAccountingStandard(client);
  const regimeReconhecimento: RecognitionBasis = client?.regimeReconhecimento || 'competencia';
  const periodicidadeApuracao: TaxFilingPeriodicity =
    client?.periodicidadeApuracao || (regime === 'lucro_presumido' ? 'trimestral' : 'mensal');
  const usaEstoque =
    client?.usaEstoque !== undefined
      ? client.usaEstoque
      : atividadeEconomica === 'comercio' || atividadeEconomica === 'industria' || atividadeEconomica === 'misto';
  const possuiFolha = client?.possuiFolha !== undefined ? client.possuiFolha : regime !== 'mei';

  const demonstracoesObrigatorias = ['Livro Diário', 'Livro Razão', 'Balancete de Verificação', 'DRE', 'Balanço Patrimonial'];
  if (enquadramentoContabil === 'nbc_tg_1002' || enquadramentoContabil === 'itg_1000') {
    demonstracoesObrigatorias.push('DLPA / Notas Explicativas Resumidas');
  } else if (enquadramentoContabil === 'nbc_tg_1001') {
    demonstracoesObrigatorias.push('DLPA / DMPL', 'Notas Explicativas');
  } else {
    demonstracoesObrigatorias.push('DMPL', 'DFC (Fluxo de Caixa)', 'Notas Explicativas Completas');
  }

  const obrigacoesFiscais: string[] = [];
  if (regime === 'mei') {
    obrigacoesFiscais.push('DAS-MEI Mensal', 'Relatório Mensal de Receitas Brutas', 'DASN-SIMEI Anual');
  } else if (regime === 'simples_nacional') {
    obrigacoesFiscais.push('PGDAS-D / DAS Mensal', 'DEFIS Anual', 'EFD-Reinf (quando aplicável)');
    if (atividadeEconomica === 'comercio' || atividadeEconomica === 'industria' || atividadeEconomica === 'misto') {
      obrigacoesFiscais.push('DeSTDA / Controle ICMS-ST');
    }
  } else if (regime === 'lucro_presumido') {
    obrigacoesFiscais.push(
      'PIS e COFINS Mensal (EFD-Contribuições)',
      'IRPJ e CSLL Trimestral',
      'DCTFWeb / MIT',
      'EFD-Reinf',
      'ECD / ECF Anual',
    );
    if (usaEstoque) obrigacoesFiscais.push('EFD-ICMS/IPI (Bloco H / Inventário)');
  } else {
    obrigacoesFiscais.push(
      'PIS e COFINS Não Cumulativo (EFD-Contribuições)',
      'IRPJ e CSLL (e-LALUR / e-LACS)',
      'DCTFWeb / MIT',
      'EFD-Reinf',
      'ECD Obrigatória',
      'ECF Anual',
    );
    if (usaEstoque) obrigacoesFiscais.push('EFD-ICMS/IPI (Bloco K / Bloco H)');
  }

  const obrigacoesPessoal: string[] = possuiFolha
    ? ['eSocial Eventos Periódicos', 'FGTS Digital', 'DCTFWeb Previdenciária', 'Folha / Pró-labore Mensal']
    : ['Sem folha ativa (acompanhar pró-labore/retiradas de sócios)'];

  const normasAplicaveis = resolveApplicableNormativeRules(client, competencia, allRules, closedRecord);

  return {
    regime,
    porte,
    atividadeEconomica,
    enquadramentoContabil,
    regimeReconhecimento,
    periodicidadeApuracao,
    usaEstoque,
    possuiFolha,
    demonstracoesObrigatorias,
    obrigacoesFiscais,
    obrigacoesPessoal,
    normasAplicaveis,
  };
};

// ───────────────────────────────────────────────────────────────────────────
// 7-Stage Workflow Engine & Classification
// ───────────────────────────────────────────────────────────────────────────

const ALLOWED_WORKFLOW_TRANSITIONS: Record<AccountingWorkflowStatus, AccountingWorkflowStatus[]> = {
  recebida: ['aguardando_conferencia', 'em_conferencia', 'pendente_informacao', 'aprovada'],
  aguardando_conferencia: ['em_conferencia', 'pendente_informacao', 'aprovada'],
  pendente_informacao: ['recebida', 'aguardando_conferencia', 'em_conferencia'],
  em_conferencia: ['pendente_informacao', 'aprovada', 'aguardando_conferencia'],
  aprovada: ['processada', 'em_conferencia', 'pendente_informacao'],
  processada: ['corrigida_estornada'],
  corrigida_estornada: [],
};

export const canTransitionIntakeStatus = (
  from: AccountingWorkflowStatus,
  to: AccountingWorkflowStatus,
): boolean => {
  if (from === to) return true;
  return (ALLOWED_WORKFLOW_TRANSITIONS[from] || []).includes(to);
};

export const suggestAccountingClassification = (
  categoria: AccountingIntakeCategory,
  accounts: ChartAccount[],
): { debitAccountId: string; creditAccountId: string } => {
  const pool = accounts && accounts.length > 0 ? accounts : DEFAULT_CHART_OF_ACCOUNTS;
  const meta = ACCOUNTING_INTAKE_CATEGORY_META[categoria] || ACCOUNTING_INTAKE_CATEGORY_META.despesa;
  const findByCode = (code: string, fallbackGroup: ChartAccount['grupo']): string => {
    const exact = pool.find((a) => a.codigo === code && a.analitica);
    if (exact) return exact.id;
    const prefix = pool.find((a) => a.codigo.startsWith(code.slice(0, 6)) && a.analitica);
    if (prefix) return prefix.id;
    const byGroup = pool.find((a) => a.grupo === fallbackGroup && a.analitica);
    return byGroup?.id || pool.find((a) => a.analitica)?.id || pool[0]?.id || '';
  };

  const debitFallback: ChartAccount['grupo'] = meta.defaultDebitCode.startsWith('1')
    ? 'ativo'
    : meta.defaultDebitCode.startsWith('2.3')
      ? 'pl'
      : meta.defaultDebitCode.startsWith('2')
        ? 'passivo'
        : meta.defaultDebitCode.startsWith('4')
          ? 'custo'
          : 'despesa';
  const creditFallback: ChartAccount['grupo'] = meta.defaultCreditCode.startsWith('1')
    ? 'ativo'
    : meta.defaultCreditCode.startsWith('2')
      ? 'passivo'
      : 'receita';

  return {
    debitAccountId: findByCode(meta.defaultDebitCode, debitFallback),
    creditAccountId: findByCode(meta.defaultCreditCode, creditFallback),
  };
};

export interface CreateAccountingIntakeInput {
  cli: string;
  dataEvento: string;
  competencia?: string;
  categoria: AccountingIntakeCategory;
  titulo: string;
  descricao: string;
  valor: number;
  contraparte?: string;
  documentoRef?: string;
  formaPagamento?: string;
  anexoId?: string;
  anexoNome?: string;
  anexoTipo?: string;
  origemAtor: 'cliente' | 'contador';
  enviadoPor: string;
  responsavel?: string;
  debitAccountId?: string;
  creditAccountId?: string;
  chartAccounts?: ChartAccount[];
}

export const createAccountingIntake = (input: CreateAccountingIntakeInput): AccountingIntakeRecord => {
  const nowIso = new Date().toISOString();
  const safeDate = /^\d{4}-\d{2}-\d{2}$/.test(input.dataEvento)
    ? input.dataEvento
    : nowIso.slice(0, 10);
  const competencia =
    input.competencia && /^\d{4}-\d{2}$/.test(input.competencia)
      ? input.competencia
      : safeDate.slice(0, 7);
  const meta = ACCOUNTING_INTAKE_CATEGORY_META[input.categoria] || ACCOUNTING_INTAKE_CATEGORY_META.outra_solicitacao;
  const suggested = suggestAccountingClassification(input.categoria, input.chartAccounts || DEFAULT_CHART_OF_ACCOUNTS);
  const initialStatus: AccountingWorkflowStatus =
    input.origemAtor === 'cliente' ? 'recebida' : 'em_conferencia';

  const historyItem: AccountingIntakeHistoryItem = {
    id: uid(),
    dataHora: nowIso,
    usuario: input.enviadoPor,
    papel: input.origemAtor,
    acao:
      input.origemAtor === 'cliente'
        ? 'Informação recebida pela Área do Cliente'
        : 'Informação registrada diretamente pela equipe contábil',
    paraStatus: initialStatus,
    observacao: input.descricao || undefined,
  };

  return {
    id: uid(),
    cli: input.cli,
    competencia,
    dataEvento: safeDate,
    categoria: input.categoria,
    areaDestino: meta.areaDestino,
    titulo: input.titulo.trim() || meta.label,
    descricao: input.descricao.trim(),
    contraparte: input.contraparte?.trim() || undefined,
    documentoRef: input.documentoRef?.trim() || undefined,
    formaPagamento: input.formaPagamento?.trim() || undefined,
    valor: Math.max(0, Number(input.valor) || 0),
    anexoId: input.anexoId,
    anexoNome: input.anexoNome,
    anexoTipo: input.anexoTipo,
    origemAtor: input.origemAtor,
    enviadoPor: input.enviadoPor,
    enviadoEm: nowIso,
    status: initialStatus,
    responsavel: input.responsavel,
    debitAccountId: input.debitAccountId || suggested.debitAccountId,
    creditAccountId: input.creditAccountId || suggested.creditAccountId,
    historico: [historyItem],
  };
};

export interface TransitionIntakeOptions {
  toStatus: AccountingWorkflowStatus;
  usuario: string;
  papel: 'cliente' | 'contador';
  acao?: string;
  observacao?: string;
  solicitacaoComplemento?: string;
  respostaCliente?: string;
  debitAccountId?: string;
  creditAccountId?: string;
  journalEntryId?: string;
  reversalJournalEntryId?: string;
  linkedModuleRef?: string;
  justificativaCorrecao?: string;
}

export const transitionAccountingIntake = (
  record: AccountingIntakeRecord,
  options: TransitionIntakeOptions,
): { ok: true; record: AccountingIntakeRecord } | { ok: false; error: string } => {
  if (!canTransitionIntakeStatus(record.status, options.toStatus)) {
    return {
      ok: false,
      error: `Transição inválida de "${ACCOUNTING_WORKFLOW_META[record.status].label}" para "${ACCOUNTING_WORKFLOW_META[options.toStatus].label}".`,
    };
  }
  if (options.toStatus === 'processada' && options.papel !== 'contador') {
    return {
      ok: false,
      error: 'Somente o contador pode aprovar e processar informações contábeis definitivas.',
    };
  }
  if (options.toStatus === 'aprovada' && options.papel !== 'contador') {
    return {
      ok: false,
      error: 'Somente o contador pode aprovar informações para contabilização.',
    };
  }

  const nowIso = new Date().toISOString();
  const next: AccountingIntakeRecord = {
    ...record,
    status: options.toStatus,
    debitAccountId: options.debitAccountId ?? record.debitAccountId,
    creditAccountId: options.creditAccountId ?? record.creditAccountId,
    solicitacaoComplemento:
      options.toStatus === 'pendente_informacao'
        ? options.solicitacaoComplemento?.trim() || options.observacao?.trim() || record.solicitacaoComplemento
        : options.toStatus === 'aprovada' || options.toStatus === 'processada'
          ? undefined
          : record.solicitacaoComplemento,
    respostaCliente:
      options.respostaCliente !== undefined ? options.respostaCliente.trim() : record.respostaCliente,
    conferidoPor:
      options.toStatus === 'em_conferencia' || options.toStatus === 'aprovada'
        ? record.conferidoPor || options.usuario
        : record.conferidoPor,
    conferidoEm:
      options.toStatus === 'em_conferencia' || options.toStatus === 'aprovada'
        ? record.conferidoEm || nowIso
        : record.conferidoEm,
    aprovadoPor: options.toStatus === 'aprovada' ? options.usuario : record.aprovadoPor,
    aprovadoEm: options.toStatus === 'aprovada' ? nowIso : record.aprovadoEm,
    processadoPor: options.toStatus === 'processada' ? options.usuario : record.processadoPor,
    processadoEm: options.toStatus === 'processada' ? nowIso : record.processadoEm,
    journalEntryId: options.journalEntryId ?? record.journalEntryId,
    reversalJournalEntryId: options.reversalJournalEntryId ?? record.reversalJournalEntryId,
    linkedModuleRef: options.linkedModuleRef ?? record.linkedModuleRef,
    justificativaCorrecao: options.justificativaCorrecao ?? record.justificativaCorrecao,
    historico: [
      ...record.historico,
      {
        id: uid(),
        dataHora: nowIso,
        usuario: options.usuario,
        papel: options.papel,
        acao: options.acao || `Status alterado para ${ACCOUNTING_WORKFLOW_META[options.toStatus].label}`,
        deStatus: record.status,
        paraStatus: options.toStatus,
        observacao: options.observacao?.trim() || options.solicitacaoComplemento?.trim() || options.respostaCliente?.trim() || undefined,
      },
    ],
  };

  return { ok: true, record: next };
};

export const buildJournalEntryFromIntake = (
  intake: AccountingIntakeRecord,
  options: {
    debitAccountId: string;
    creditAccountId: string;
    processadoPor: string;
    aprovadoPor?: string;
    conferidoPor?: string;
    numero?: string;
    chartAccounts?: ChartAccount[];
  },
): { ok: true; entry: JournalEntry } | { ok: false; error: string } => {
  if (intake.status !== 'aprovada') {
    return {
      ok: false,
      error: 'A informação precisa estar com status "Aprovada" pelo contador antes de gerar lançamento contábil definitivo.',
    };
  }
  const valor = Math.round((Number(intake.valor) || 0) * 100) / 100;
  if (valor <= 0) {
    return {
      ok: false,
      error: 'Informe um valor maior que zero para gerar o lançamento contábil.',
    };
  }
  if (!options.debitAccountId || !options.creditAccountId) {
    return {
      ok: false,
      error: 'Selecione as contas contábeis de Débito e Crédito antes de processar.',
    };
  }
  if (options.debitAccountId === options.creditAccountId) {
    return {
      ok: false,
      error: 'A conta de Débito não pode ser igual à conta de Crédito.',
    };
  }

  const pool =
    options.chartAccounts && options.chartAccounts.length > 0
      ? options.chartAccounts
      : DEFAULT_CHART_OF_ACCOUNTS;
  const debitAcc = pool.find((a) => a.id === options.debitAccountId);
  const creditAcc = pool.find((a) => a.id === options.creditAccountId);

  const meta = ACCOUNTING_INTAKE_CATEGORY_META[intake.categoria];
  const historicoParts = [
    intake.titulo,
    intake.contraparte ? `— ${intake.contraparte}` : '',
    intake.documentoRef ? `(Doc. ${intake.documentoRef})` : '',
    intake.descricao && intake.descricao !== intake.titulo ? `| ${intake.descricao}` : '',
  ].filter(Boolean);

  const entry: JournalEntry = {
    id: uid(),
    cli: intake.cli,
    data: intake.dataEvento,
    competencia: intake.competencia || intake.dataEvento.slice(0, 7),
    numero: options.numero,
    historico: historicoParts.join(' '),
    documentoRef: intake.documentoRef || `${meta.label} #${intake.id.slice(0, 6).toUpperCase()}`,
    origem: intake.origemAtor === 'cliente' ? 'portal_cliente' : 'manual',
    intakeId: intake.id,
    sourceActorRole: intake.origemAtor,
    enviadoPor: intake.enviadoPor,
    conferidoPor: options.conferidoPor || intake.conferidoPor || options.processadoPor,
    aprovadoPor: options.aprovadoPor || intake.aprovadoPor || options.processadoPor,
    processadoPor: options.processadoPor,
    lines: [
      {
        id: uid(),
        accountId: options.debitAccountId,
        accountCode: debitAcc?.codigo || '',
        accountName: debitAcc?.nome || 'Conta Débito',
        tipo: 'D',
        valor,
      },
      {
        id: uid(),
        accountId: options.creditAccountId,
        accountCode: creditAcc?.codigo || '',
        accountName: creditAcc?.nome || 'Conta Crédito',
        tipo: 'C',
        valor,
      },
    ],
    criadoEm: new Date().toISOString(),
  };

  return { ok: true, entry };
};

export const buildReversalJournalEntry = (
  original: JournalEntry,
  options: {
    usuario: string;
    justificativa: string;
    dataEstorno?: string;
  },
): { ok: true; reversal: JournalEntry; updatedOriginal: JournalEntry } | { ok: false; error: string } => {
  if (original.estornado) {
    return { ok: false, error: 'Este lançamento já foi estornado anteriormente.' };
  }
  if (original.estornoDeId) {
    return { ok: false, error: 'Não é permitido estornar um lançamento que já é um estorno.' };
  }
  const just = options.justificativa.trim();
  if (just.length < 5) {
    return {
      ok: false,
      error: 'Informe uma justificativa clara (mínimo 5 caracteres) para registrar o estorno formal.',
    };
  }

  const reversalId = uid();
  const dataEstorno =
    options.dataEstorno && /^\d{4}-\d{2}-\d{2}$/.test(options.dataEstorno)
      ? options.dataEstorno
      : new Date().toISOString().slice(0, 10);

  const reversal: JournalEntry = {
    id: reversalId,
    cli: original.cli,
    data: dataEstorno,
    competencia: dataEstorno.slice(0, 7),
    historico: `ESTORNO ref. ${original.data} (${original.documentoRef || original.id.slice(0, 6)}): ${original.historico} | Motivo: ${just}`,
    documentoRef: original.documentoRef ? `EST-${original.documentoRef}` : `EST-${original.id.slice(0, 6).toUpperCase()}`,
    origem: 'estorno',
    intakeId: original.intakeId,
    sourceActorRole: 'contador',
    enviadoPor: options.usuario,
    conferidoPor: options.usuario,
    aprovadoPor: options.usuario,
    processadoPor: options.usuario,
    estornoDeId: original.id,
    justificativaEstorno: just,
    lines: original.lines.map((line) => ({
      id: uid(),
      accountId: line.accountId,
      accountCode: line.accountCode,
      accountName: line.accountName,
      tipo: line.tipo === 'D' ? 'C' : 'D',
      valor: line.valor,
    })),
    criadoEm: new Date().toISOString(),
  };

  const updatedOriginal: JournalEntry = {
    ...original,
    estornado: true,
    estornadoPorId: reversalId,
    justificativaEstorno: just,
  };

  return { ok: true, reversal, updatedOriginal };
};

// ───────────────────────────────────────────────────────────────────────────
// 11-Item Monthly Closing Checklist & Traceable Reopening
// ───────────────────────────────────────────────────────────────────────────

export interface MonthlyClosingStepMeta {
  key: MonthlyClosingStepKey;
  ordem: number;
  label: string;
  area: 'Documentos' | 'Fiscal' | 'Bancário' | 'Financeiro' | 'Pessoal' | 'Contábil' | 'Entrega';
  descricao: string;
}

export const MONTHLY_CLOSING_STEPS_META: MonthlyClosingStepMeta[] = [
  {
    key: 'recebimento_documentos',
    ordem: 1,
    label: 'Recebimento de documentos do cliente',
    area: 'Documentos',
    descricao: 'Conferir documentos, comprovantes e envios da competência na Área do Cliente.',
  },
  {
    key: 'conferencia_notas',
    ordem: 2,
    label: 'Conferência de notas fiscais (entrada e saída)',
    area: 'Fiscal',
    descricao: 'Validar NF-e, NFS-e, XMLs e cancelamentos vinculados à competência.',
  },
  {
    key: 'conciliacao_bancaria',
    ordem: 3,
    label: 'Conciliação bancária e extratos',
    area: 'Bancário',
    descricao: 'Confrontar extratos bancários/OFX com os lançamentos de bancos e caixa.',
  },
  {
    key: 'validacao_receitas_despesas',
    ordem: 4,
    label: 'Validação de receitas e despesas',
    area: 'Financeiro',
    descricao: 'Revisar classificações de vendas, custos, despesas, contas a pagar/receber e retiradas.',
  },
  {
    key: 'folha_pagamento',
    ordem: 5,
    label: 'Conferência da folha de pagamento e encargos',
    area: 'Pessoal',
    descricao: 'Validar folha mensal, pró-labore, admissões/desligamentos e encargos sociais.',
  },
  {
    key: 'apuracao_tributos',
    ordem: 6,
    label: 'Apuração dos tributos do regime',
    area: 'Fiscal',
    descricao: 'Conferir guias apuradas (DAS, DARF, ISS, ICMS, INSS, FGTS) conforme enquadramento.',
  },
  {
    key: 'escrituracao_contabil',
    ordem: 7,
    label: 'Escrituração contábil concluída',
    area: 'Contábil',
    descricao: 'Garantir que todas as informações aprovadas foram processadas no Diário e Razão.',
  },
  {
    key: 'conferencia_balancete',
    ordem: 8,
    label: 'Conferência do balancete de verificação',
    area: 'Contábil',
    descricao: 'Validar saldos das contas, igualdade Débito = Crédito e ausência de saldos invertidos.',
  },
  {
    key: 'validacao_demonstracoes',
    ordem: 9,
    label: 'Validação das demonstrações contábeis',
    area: 'Contábil',
    descricao: 'Revisar DRE, Balanço Patrimonial, DMPL/DLPA, DFC e Notas Explicativas da competência.',
  },
  {
    key: 'conferencia_obrigacoes',
    ordem: 10,
    label: 'Conferência das obrigações acessórias',
    area: 'Fiscal',
    descricao: 'Confirmar transmissão/cumprimento de PGDAS, eSocial, DCTFWeb, EFD e rotinas do mês.',
  },
  {
    key: 'liberacao_relatorios',
    ordem: 11,
    label: 'Liberação de relatórios e entrega ao cliente',
    area: 'Entrega',
    descricao: 'Disponibilizar relatórios gerenciais e demonstrações validadas na Área do Cliente.',
  },
];

export interface EvaluatedClosingStep extends MonthlyClosingStepMeta {
  concluido: boolean;
  autoSignal: 'ok' | 'atencao' | 'neutro';
  autoSummary: string;
  validadoPor?: string;
  validadoEm?: string;
  observacao?: string;
}

export const getClosingRecordId = (clientId: string, competencia: string): string =>
  `${clientId}::${competencia}`;

function matchesCompetenciaDate(value: string | undefined | null, comp: string): boolean {
  if (!value || !comp) return false;
  const trimmed = value.trim();
  if (trimmed.startsWith(comp)) return true;
  // Support MM/YYYY (e.g. "11/2026")
  const mmYyyy = trimmed.match(/^(\d{2})\/(\d{4})$/);
  if (mmYyyy) return `${mmYyyy[2]}-${mmYyyy[1]}` === comp;
  // Support DD/MM/YYYY (e.g. "15/11/2026")
  const ddMmYyyy = trimmed.match(/^(\d{2})\/(\d{2})\/(\d{4})/);
  if (ddMmYyyy) return `${ddMmYyyy[3]}-${ddMmYyyy[2]}` === comp;
  return false;
}

function buildCompetenceDueDateIso(comp: string, diaVencimento: number): string {
  const [yrStr, moStr] = comp.split('-');
  const yr = Number(yrStr);
  const mo = Number(moStr);
  if (!Number.isFinite(yr) || !Number.isFinite(mo) || mo < 1 || mo > 12) {
    return `${comp}-20`;
  }
  const lastDay = new Date(yr, mo, 0).getDate();
  const safeDay = Math.max(1, Math.min(lastDay, Math.round(diaVencimento || 1)));
  return `${yrStr}-${moStr.padStart(2, '0')}-${String(safeDay).padStart(2, '0')}`;
}

export const buildMonthlyClosingChecklist = (
  state: AppState,
  clientId: string,
  competencia: string,
): {
  record: MonthlyClosingRecord | null;
  steps: EvaluatedClosingStep[];
  completedCount: number;
  totalCount: number;
  completionPct: number;
  pendingIntakesCount: number;
} => {
  const client = state.c.find((c) => c.id === clientId);
  const comp = (competencia || '').slice(0, 7);
  const saved =
    (state.monthlyClosings || []).find(
      (r) => r.cli === clientId && r.competencia === comp,
    ) || null;
  const savedStepMap = new Map<MonthlyClosingStepKey, MonthlyClosingStepState>();
  for (const s of saved?.steps || []) {
    savedStepMap.set(s.key, s);
  }

  const intakes = (state.accountingIntakes || []).filter(
    (i) => i.cli === clientId && i.competencia === comp,
  );
  const pendingIntakes = intakes.filter(
    (i) => i.status !== 'processada' && i.status !== 'corrigida_estornada',
  );
  const docsInMonth = (state.d || []).filter(
    (d) =>
      d.cli === clientId &&
      (matchesCompetenciaDate(d.ref, comp) ||
        matchesCompetenciaDate(d.data, comp) ||
        matchesCompetenciaDate(d.venc, comp)),
  );
  const uploadsInMonth = (state.clientUploads || []).filter(
    (u) => u.cli === clientId && matchesCompetenciaDate(u.dt, comp),
  );
  const invoicesInMonth = (state.fiscalInvoices || []).filter(
    (n) =>
      n.cli === clientId &&
      (n.competencia === comp || matchesCompetenciaDate(n.dataEmissao, comp)),
  );
  const journalsInMonth = (state.journalEntries || []).filter(
    (j) => j.cli === clientId && (j.competencia === comp || (j.data || '').startsWith(comp)),
  );
  const ofxInMonth = journalsInMonth.filter((j) => j.origem === 'ofx');
  const payrollInMonth = (state.hrPayrolls || []).filter(
    (p) => p.cli === clientId && p.competencia === comp,
  );
  const taxesInMonth = (state.taxReminders || []).filter((t) => t.cli === clientId && t.ativo);
  const tasksInMonth = (state.recurringTasks || []).filter(
    (t) => t.cli === clientId && t.ativo,
  );
  const profile = resolveCompanyAccountingProfile(client, comp, state.normativeRules, saved);

  const accounts =
    state.chartAccounts && state.chartAccounts.length > 0
      ? state.chartAccounts
      : DEFAULT_CHART_OF_ACCOUNTS;
  const trialBalance = calculateTrialBalance(
    accounts,
    (state.journalEntries || []).filter((j) => j.cli === clientId),
    clientId,
    { startDate: `${comp}-01`, endDate: `${comp}-31` },
  );
  const isBalanced = trialBalance.balanced;

  const autoSignalMap: Record<MonthlyClosingStepKey, { signal: 'ok' | 'atencao' | 'neutro'; summary: string }> = {
    recebimento_documentos: {
      signal: uploadsInMonth.length + intakes.length + docsInMonth.length > 0 ? 'ok' : 'atencao',
      summary: `${intakes.length} envio(s) contábil(is) · ${uploadsInMonth.length} arquivo(s) do portal · ${docsInMonth.length} doc(s) arquivado(s)`,
    },
    conferencia_notas: {
      signal: invoicesInMonth.length > 0 ? 'ok' : 'neutro',
      summary: `${invoicesInMonth.length} nota(s) fiscal(is) registrada(s) na competência`,
    },
    conciliacao_bancaria: {
      signal: ofxInMonth.length > 0 || intakes.some((i) => i.categoria === 'movimentacao_bancaria' && i.status === 'processada') ? 'ok' : 'neutro',
      summary: `${ofxInMonth.length} lançamento(s) OFX conciliado(s) no mês`,
    },
    validacao_receitas_despesas: {
      signal: pendingIntakes.length === 0 ? 'ok' : 'atencao',
      summary:
        pendingIntakes.length === 0
          ? 'Nenhuma informação pendente de validação na fila'
          : `${pendingIntakes.length} item(ns) aguardando conferência/aprovação`,
    },
    folha_pagamento: {
      signal: !profile.possuiFolha || payrollInMonth.length > 0 ? 'ok' : 'atencao',
      summary: !profile.possuiFolha
        ? 'Empresa sem folha ativa configurada no enquadramento'
        : `${payrollInMonth.length} folha(s) fechada(s) em ${comp}`,
    },
    apuracao_tributos: {
      signal: taxesInMonth.length > 0 ? 'ok' : 'neutro',
      summary: `${taxesInMonth.length} guia(s)/tributo(s) monitorado(s) no módulo Fiscal`,
    },
    escrituracao_contabil: {
      signal: journalsInMonth.length > 0 && pendingIntakes.length === 0 ? 'ok' : 'atencao',
      summary: `${journalsInMonth.length} lançamento(s) no Diário em ${comp}`,
    },
    conferencia_balancete: {
      signal: journalsInMonth.length > 0 && isBalanced ? 'ok' : journalsInMonth.length === 0 ? 'neutro' : 'atencao',
      summary:
        journalsInMonth.length === 0
          ? 'Sem movimentação contábil na competência'
          : isBalanced
            ? 'Balancete fechado (Débitos = Créditos)'
            : 'Diferença detectada no balancete — revisar lançamentos',
    },
    validacao_demonstracoes: {
      signal: journalsInMonth.length > 0 && isBalanced ? 'ok' : 'neutro',
      summary: `${profile.demonstracoesObrigatorias.length} demonstrações previstas (${ACCOUNTING_STANDARD_LABELS[profile.enquadramentoContabil].split('—')[0].trim()})`,
    },
    conferencia_obrigacoes: {
      signal:
        tasksInMonth.every((t) => (t.concluidos || []).includes(comp)) ? 'ok' : 'atencao',
      summary: `${tasksInMonth.filter((t) => (t.concluidos || []).includes(comp)).length}/${tasksInMonth.length} rotina(s) acessória(s) concluída(s)`,
    },
    liberacao_relatorios: {
      signal: docsInMonth.some((d) => d.tp === 'balanco' || /balanc|dre|relat/i.test(d.nome)) ? 'ok' : 'neutro',
      summary: docsInMonth.some((d) => d.tp === 'balanco' || /balanc|dre|relat/i.test(d.nome))
        ? 'Relatórios liberados na Área do Cliente'
        : 'Aguardando liberação final ao cliente',
    },
  };

  const steps: EvaluatedClosingStep[] = MONTHLY_CLOSING_STEPS_META.map((meta) => {
    const st = savedStepMap.get(meta.key);
    const sig = autoSignalMap[meta.key];
    return {
      ...meta,
      concluido: Boolean(st?.concluido),
      autoSignal: sig.signal,
      autoSummary: sig.summary,
      validadoPor: st?.validadoPor,
      validadoEm: st?.validadoEm,
      observacao: st?.observacao,
    };
  });

  const completedCount = steps.filter((s) => s.concluido).length;
  const totalCount = steps.length;
  const completionPct = Math.round((completedCount / totalCount) * 100);

  return {
    record: saved,
    steps,
    completedCount,
    totalCount,
    completionPct,
    pendingIntakesCount: pendingIntakes.length,
  };
};

export const canCloseMonthlyCompetence = (
  steps: EvaluatedClosingStep[],
  pendingIntakesCount: number,
): { ok: true } | { ok: false; reason: string } => {
  if (pendingIntakesCount > 0) {
    return {
      ok: false,
      reason: `Existem ${pendingIntakesCount} informação(ões) pendente(s) na fila de conferência desta competência. Aprove, processe ou resolva antes de fechar o mês.`,
    };
  }
  const missing = steps.filter((s) => !s.concluido);
  if (missing.length > 0) {
    return {
      ok: false,
      reason: `Conclua todas as ${missing.length} etapa(s) restante(s) do checklist de fechamento mensal antes de encerrar a competência.`,
    };
  }
  return { ok: true };
};

export const createClosedMonthlyRecord = (
  clientId: string,
  competencia: string,
  existing: MonthlyClosingRecord | null,
  steps: MonthlyClosingStepState[],
  usuario: string,
  applicableRules: NormativeRuleRecord[],
): MonthlyClosingRecord => {
  const nowIso = new Date().toISOString();
  const snapshot: Record<string, string> = {};
  for (const r of applicableRules) {
    snapshot[r.id] = r.versao;
  }
  return {
    id: getClosingRecordId(clientId, competencia),
    cli: clientId,
    competencia,
    status: 'fechado',
    responsavel: existing?.responsavel || usuario,
    steps,
    fechadoPor: usuario,
    fechadoEm: nowIso,
    normativeSnapshotVersions: snapshot,
    reaberturas: existing?.reaberturas || [],
    atualizadoEm: nowIso,
  };
};

export const reopenMonthlyClosingRecord = (
  existing: MonthlyClosingRecord,
  usuario: string,
  justificativa: string,
): { ok: true; record: MonthlyClosingRecord } | { ok: false; error: string } => {
  const just = justificativa.trim();
  if (just.length < 5) {
    return {
      ok: false,
      error: 'Informe uma justificativa formal (mínimo 5 caracteres) para reabrir uma competência fechada.',
    };
  }
  const nowIso = new Date().toISOString();
  return {
    ok: true,
    record: {
      ...existing,
      status: 'em_fechamento',
      atualizadoEm: nowIso,
      reaberturas: [
        {
          id: uid(),
          dataHora: nowIso,
          usuario,
          justificativa: just,
        },
        ...(existing.reaberturas || []),
      ],
    },
  };
};

// ───────────────────────────────────────────────────────────────────────────
// 15-Area Centralized Company Competence Summary & Office Pendencies Central
// ───────────────────────────────────────────────────────────────────────────

export interface CompanyAreaCardSummary {
  ordem: number;
  key: string;
  titulo: string;
  resumo: string;
  count: number;
  status: 'ok' | 'atencao' | 'neutro';
  targetAction:
    | 'enquadramento'
    | 'area_docs'
    | 'fila_conferencia'
    | 'diario'
    | 'ofx'
    | 'fiscal'
    | 'pessoal'
    | 'demonstracoes'
    | 'fechamento';
}

export const buildCompanyCompetenceSummary = (
  state: AppState,
  clientId: string,
  competencia: string,
): CompanyAreaCardSummary[] => {
  const client = state.c.find((c) => c.id === clientId);
  const comp = (competencia || '').slice(0, 7);
  const profile = resolveCompanyAccountingProfile(client, comp, state.normativeRules);

  const docs = (state.d || []).filter(
    (d) =>
      d.cli === clientId &&
      (matchesCompetenciaDate(d.ref, comp) ||
        matchesCompetenciaDate(d.data, comp) ||
        matchesCompetenciaDate(d.venc, comp)),
  );
  const uploads = (state.clientUploads || []).filter(
    (u) => u.cli === clientId && matchesCompetenciaDate(u.dt, comp),
  );
  const intakes = (state.accountingIntakes || []).filter((i) => i.cli === clientId && i.competencia === comp);
  const pendingIntakes = intakes.filter((i) => i.status !== 'processada' && i.status !== 'corrigida_estornada');
  const cashEntries = (state.bookkeepingEntries || []).filter(
    (b) => b.cli === clientId && (b.competencia === comp || (b.data || '').startsWith(comp)),
  );
  const bills = (state.clientFinancialBills || []).filter((b) => b.cli === clientId && (b.vencimento || '').startsWith(comp));
  const invoices = (state.fiscalInvoices || []).filter(
    (f) => f.cli === clientId && (f.competencia === comp || (f.dataEmissao || '').startsWith(comp)),
  );
  const inventory = (state.inventoryItems || []).filter((i) => i.cli === clientId);
  const employees = (state.hrEmployees || []).filter((e) => e.cli === clientId && e.status === 'ativo');
  const payrolls = (state.hrPayrolls || []).filter((p) => p.cli === clientId && p.competencia === comp);
  const journals = (state.journalEntries || []).filter(
    (j) => j.cli === clientId && (j.competencia === comp || (j.data || '').startsWith(comp)),
  );
  const ofxEntries = journals.filter((j) => j.origem === 'ofx');
  const taxes = (state.taxReminders || []).filter((t) => t.cli === clientId && t.ativo);
  const tasks = (state.recurringTasks || []).filter((t) => t.cli === clientId && t.ativo);
  const openTasks = tasks.filter((t) => !(t.concluidos || []).includes(comp));
  const vendasCount =
    intakes.filter((i) => i.categoria === 'venda' || i.categoria === 'recebimento').length +
    invoices.filter((f) => f.direcao === 'saida').length;
  const comprasCount =
    intakes.filter((i) => i.categoria === 'compra' || i.categoria === 'despesa' || i.categoria === 'pagamento').length +
    invoices.filter((f) => f.direcao === 'entrada').length;
  const messages = (state.clientMessages || []).filter((m) => m.cli === clientId);

  return [
    {
      ordem: 1,
      key: 'cadastro',
      titulo: 'Dados Cadastrais e Enquadramento',
      resumo: `${COMPANY_SIZE_LABELS[profile.porte].split('—')[0].trim()} · ${ACCOUNTING_STANDARD_LABELS[profile.enquadramentoContabil].split('—')[0].trim()}`,
      count: profile.normasAplicaveis.length,
      status: client?.cnae && client?.regime ? 'ok' : 'atencao',
      targetAction: 'enquadramento',
    },
    {
      ordem: 2,
      key: 'documentos',
      titulo: 'Documentos da Empresa',
      resumo: `${docs.length} no mês · ${uploads.length} envio(s) do portal`,
      count: docs.length + uploads.length,
      status: docs.length + uploads.length > 0 ? 'ok' : 'neutro',
      targetAction: 'area_docs',
    },
    {
      ordem: 3,
      key: 'financeiro',
      titulo: 'Movimentações Financeiras',
      resumo: `${cashEntries.length} livro caixa · ${intakes.length} informe(s) na competência`,
      count: cashEntries.length + intakes.length,
      status: pendingIntakes.length > 0 ? 'atencao' : 'ok',
      targetAction: 'fila_conferencia',
    },
    {
      ordem: 4,
      key: 'vendas',
      titulo: 'Vendas e Faturamento',
      resumo: `${vendasCount} registro(s) de venda/faturamento em ${comp}`,
      count: vendasCount,
      status: vendasCount > 0 ? 'ok' : 'neutro',
      targetAction: 'fila_conferencia',
    },
    {
      ordem: 5,
      key: 'compras',
      titulo: 'Compras e Despesas',
      resumo: `${comprasCount} compra(s) e despesa(s) em ${comp}`,
      count: comprasCount,
      status: comprasCount > 0 ? 'ok' : 'neutro',
      targetAction: 'fila_conferencia',
    },
    {
      ordem: 6,
      key: 'contas',
      titulo: 'Contas a Pagar e Receber',
      resumo: `${bills.length} título(s) com vencimento em ${comp}`,
      count: bills.length,
      status: bills.some((b) => !b.pagoEm) ? 'atencao' : 'ok',
      targetAction: 'fila_conferencia',
    },
    {
      ordem: 7,
      key: 'bancos',
      titulo: 'Informações Bancárias',
      resumo: `${ofxEntries.length} movimento(s) conciliado(s) via OFX/extrato`,
      count: ofxEntries.length,
      status: ofxEntries.length > 0 ? 'ok' : 'neutro',
      targetAction: 'ofx',
    },
    {
      ordem: 8,
      key: 'estoque',
      titulo: 'Estoque e Mercadorias',
      resumo: profile.usaEstoque ? `${inventory.length} item(ns) no inventário` : 'Não aplicável ao ramo de serviço',
      count: inventory.length,
      status: !profile.usaEstoque || inventory.length > 0 ? 'ok' : 'neutro',
      targetAction: 'fiscal',
    },
    {
      ordem: 9,
      key: 'pessoal',
      titulo: 'Pessoal e Folha de Pagamento',
      resumo: profile.possuiFolha ? `${employees.length} colaborador(es) · ${payrolls.length} folha(s) em ${comp}` : 'Sem folha ativa',
      count: employees.length + payrolls.length,
      status: !profile.possuiFolha || payrolls.length > 0 ? 'ok' : 'atencao',
      targetAction: 'pessoal',
    },
    {
      ordem: 10,
      key: 'escrituracao_contabil',
      titulo: 'Escrituração Contábil',
      resumo: `${journals.length} lançamento(s) no Diário em ${comp}`,
      count: journals.length,
      status: journals.length > 0 ? 'ok' : 'atencao',
      targetAction: 'diario',
    },
    {
      ordem: 11,
      key: 'escrituracao_fiscal',
      titulo: 'Escrituração Fiscal',
      resumo: `${invoices.length} NF(s) no mês · ${taxes.length} guia(s) monitorada(s)`,
      count: invoices.length + taxes.length,
      status: invoices.length > 0 || taxes.length > 0 ? 'ok' : 'neutro',
      targetAction: 'fiscal',
    },
    {
      ordem: 12,
      key: 'obrigacoes',
      titulo: 'Obrigações Acessórias',
      resumo: `${openTasks.length} aberta(s) de ${tasks.length} rotina(s) em ${comp}`,
      count: tasks.length,
      status: openTasks.length > 0 ? 'atencao' : 'ok',
      targetAction: 'fechamento',
    },
    {
      ordem: 13,
      key: 'demonstracoes',
      titulo: 'Demonstrações Contábeis',
      resumo: `${profile.demonstracoesObrigatorias.length} demonstrações configuradas`,
      count: profile.demonstracoesObrigatorias.length,
      status: journals.length > 0 ? 'ok' : 'neutro',
      targetAction: 'demonstracoes',
    },
    {
      ordem: 14,
      key: 'gerenciais',
      titulo: 'Relatórios Gerenciais',
      resumo: 'Balancete, DRE, Balanço, DFC e DMPL integrados',
      count: journals.length > 0 ? 5 : 0,
      status: journals.length > 0 ? 'ok' : 'neutro',
      targetAction: 'demonstracoes',
    },
    {
      ordem: 15,
      key: 'pendencias_atendimento',
      titulo: 'Pendências e Histórico de Atendimento',
      resumo: `${pendingIntakes.length} pendência(s) na fila · ${messages.length} registro(s) de atendimento`,
      count: pendingIntakes.length + messages.length,
      status: pendingIntakes.length > 0 ? 'atencao' : 'ok',
      targetAction: 'fila_conferencia',
    },
  ];
};

export type OfficePendencyType =
  | 'aguardando_conferencia'
  | 'pendente_informacao'
  | 'sem_envio_mes'
  | 'obrigacao_atrasada'
  | 'fechamento_pendente'
  | 'competencia_fechada';

export const OFFICE_PENDENCY_TYPE_LABELS: Record<OfficePendencyType, string> = {
  aguardando_conferencia: 'Aguardando conferência',
  pendente_informacao: 'Pendente de complemento do cliente',
  sem_envio_mes: 'Sem envio de movimentação no mês',
  obrigacao_atrasada: 'Obrigação / rotina vencida ou próxima',
  fechamento_pendente: 'Fechamento mensal pendente',
  competencia_fechada: 'Competência fechada',
};

export interface OfficeAccountingPendencyItem {
  id: string;
  clientId: string;
  clientName: string;
  competencia: string;
  responsavel: string;
  tipo: OfficePendencyType;
  prioridade: 'alta' | 'media' | 'baixa';
  titulo: string;
  detalhe: string;
  intakeId?: string;
  targetModule?: 'fila' | 'fechamento' | 'fiscal' | 'estrutura';
}

export const buildOfficeAccountingPendencies = (
  state: AppState,
  competencia: string,
  todayIso: string = new Date().toISOString().slice(0, 10),
): OfficeAccountingPendencyItem[] => {
  const comp = (competencia || todayIso.slice(0, 7)).slice(0, 7);
  const items: OfficeAccountingPendencyItem[] = [];
  const activeClients = (state.c || []).filter((c) => c.st !== 'inativo');
  const defaultResp = state.config?.prest?.contador || 'Contador Responsável';

  for (const client of activeClients) {
    const responsavel = client.responsavelContabil?.trim() || defaultResp;
    const intakes = (state.accountingIntakes || []).filter(
      (i) => i.cli === client.id && i.competencia === comp,
    );
    const closing = (state.monthlyClosings || []).find(
      (r) => r.cli === client.id && r.competencia === comp,
    );

    const awaitingReview = intakes.filter(
      (i) => i.status === 'recebida' || i.status === 'aguardando_conferencia' || i.status === 'em_conferencia' || i.status === 'aprovada',
    );
    for (const intake of awaitingReview) {
      items.push({
        id: `pend-intake-${intake.id}`,
        clientId: client.id,
        clientName: client.nome,
        competencia: comp,
        responsavel: intake.responsavel || responsavel,
        tipo: 'aguardando_conferencia',
        prioridade: intake.status === 'aprovada' ? 'media' : 'alta',
        titulo: `${intake.titulo} (${ACCOUNTING_WORKFLOW_META[intake.status].label})`,
        detalhe: `Enviado por ${intake.enviadoPor} · R$ ${intake.valor.toLocaleString('pt-BR', { minimumFractionDigits: 2 })}`,
        intakeId: intake.id,
      });
    }

    const pendingInfo = intakes.filter((i) => i.status === 'pendente_informacao');
    for (const intake of pendingInfo) {
      items.push({
        id: `pend-info-${intake.id}`,
        clientId: client.id,
        clientName: client.nome,
        competencia: comp,
        responsavel: intake.responsavel || responsavel,
        tipo: 'pendente_informacao',
        prioridade: 'alta',
        titulo: `Complemento pendente: ${intake.titulo}`,
        detalhe: intake.solicitacaoComplemento || 'Aguardando documento ou esclarecimento do cliente.',
        intakeId: intake.id,
      });
    }

    const journalsInMonth = (state.journalEntries || []).filter(
      (j) => j.cli === client.id && (j.competencia === comp || (j.data || '').startsWith(comp)),
    );
    const uploadsInMonth = (state.clientUploads || []).filter(
      (u) => u.cli === client.id && matchesCompetenciaDate(u.dt, comp),
    );
    const bookkeepingInMonth = (state.bookkeepingEntries || []).filter(
      (b) => b.cli === client.id && matchesCompetenciaDate(b.data, comp),
    );
    const billsInMonth = (state.clientFinancialBills || []).filter(
      (b) => b.cli === client.id && matchesCompetenciaDate(b.vencimento, comp),
    );
    if (
      intakes.length === 0 &&
      uploadsInMonth.length === 0 &&
      journalsInMonth.length === 0 &&
      bookkeepingInMonth.length === 0 &&
      billsInMonth.length === 0 &&
      closing?.status !== 'fechado'
    ) {
      items.push({
        id: `pend-no-send-${client.id}-${comp}`,
        clientId: client.id,
        clientName: client.nome,
        competencia: comp,
        responsavel,
        tipo: 'sem_envio_mes',
        prioridade: 'media',
        titulo: 'Empresa sem movimentação ou arquivos no mês',
        detalhe: `Nenhum arquivo, lançamento financeiro ou registro contábil na competência ${comp}.`,
        targetModule: 'estrutura',
      });
    }

    const dueTasks = (state.recurringTasks || []).filter(
      (t) =>
        t.cli === client.id &&
        t.ativo &&
        !(t.concluidos || []).includes(comp),
    );
    for (const task of dueTasks.slice(0, 3)) {
      const dueDateIso = buildCompetenceDueDateIso(comp, task.diaVencimento);
      const overdue = dueDateIso < todayIso;
      items.push({
        id: `pend-task-${task.id}`,
        clientId: client.id,
        clientName: client.nome,
        competencia: comp,
        responsavel: task.responsavel || responsavel,
        tipo: 'obrigacao_atrasada',
        prioridade: overdue ? 'alta' : 'media',
        titulo: task.titulo,
        detalhe: overdue
          ? `Rotina vencida em ${dueDateIso}`
          : `Vencimento previsto em ${dueDateIso} (dia ${task.diaVencimento})`,
        targetModule: task.categoria === 'fiscal' ? 'fiscal' : 'fechamento',
      });
    }

    const dueTaxes = (state.taxReminders || []).filter(
      (t) =>
        t.cli === client.id &&
        t.ativo &&
        !(t.competenciasPagas || []).includes(comp),
    );
    for (const tax of dueTaxes.slice(0, 3)) {
      const dueDateIso = buildCompetenceDueDateIso(comp, tax.diaVencimento);
      const overdue = dueDateIso < todayIso;
      const diffDays = Math.round(
        (new Date(`${dueDateIso}T00:00:00Z`).getTime() -
          new Date(`${todayIso.slice(0, 10)}T00:00:00Z`).getTime()) /
          86400000,
      );
      const noticeWindow = Math.max(3, tax.antecedenciaDias || 5);
      if (!overdue && diffDays > noticeWindow) continue;
      items.push({
        id: `pend-tax-${tax.id}-${comp}`,
        clientId: client.id,
        clientName: client.nome,
        competencia: comp,
        responsavel,
        tipo: 'obrigacao_atrasada',
        prioridade: overdue || diffDays <= 1 ? 'alta' : 'media',
        titulo: `Guia ${tax.codigo} — ${tax.nome}`,
        detalhe: overdue
          ? `Guia vencida em ${dueDateIso}`
          : diffDays === 0
            ? `Vence hoje (${dueDateIso})`
            : `Vence em ${diffDays} dia(s) (${dueDateIso})`,
        targetModule: 'fiscal',
      });
    }

    if (closing?.status === 'fechado') {
      items.push({
        id: `pend-closed-${client.id}-${comp}`,
        clientId: client.id,
        clientName: client.nome,
        competencia: comp,
        responsavel: closing.fechadoPor || responsavel,
        tipo: 'competencia_fechada',
        prioridade: 'baixa',
        titulo: `Competência ${comp} encerrada`,
        detalhe: `Fechada por ${closing.fechadoPor || responsavel}`,
        targetModule: 'fechamento',
      });
    } else {
      items.push({
        id: `pend-closing-${client.id}-${comp}`,
        clientId: client.id,
        clientName: client.nome,
        competencia: comp,
        responsavel,
        tipo: 'fechamento_pendente',
        prioridade: 'baixa',
        titulo: `Fechamento mensal pendente (${comp})`,
        detalhe: `${closing?.steps.filter((s) => s.concluido).length || 0}/11 etapas validadas no checklist`,
        targetModule: 'fechamento',
      });
    }
  }

  const priorityRank = { alta: 0, media: 1, baixa: 2 };
  return items.sort((a, b) => priorityRank[a.prioridade] - priorityRank[b.prioridade]);
};
