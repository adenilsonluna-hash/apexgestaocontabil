import {
  Client,
  ContractAlterationOption,
  ContractGeneratorFormData,
  ContractPartnerInput,
  ContractTemplateType,
  ProviderConfig,
} from '../types/apex.js';
import { ResolvedDocumentAccountant } from './accountants.js';
import { buildRobustAccountingLegalClauses } from './accountingContractLegalModel.js';
import { brl, dateExtended, todayIso, uid } from './format.js';

export interface ContractAlterationMeta {
  id: ContractAlterationOption;
  label: string;
  description: string;
}

export const CONTRACT_ALTERATION_OPTIONS: ContractAlterationMeta[] = [
  {
    id: 'endereco',
    label: 'Endereço da sede',
    description: 'Mudança de logradouro, município ou complemento da matriz.',
  },
  {
    id: 'razao_social',
    label: 'Razão social / Nome fantasia',
    description: 'Alteração da denominação social ou nome fantasia na Junta Comercial.',
  },
  {
    id: 'objeto_cnae',
    label: 'Objeto social e CNAEs',
    description: 'Inclusão, exclusão ou atualização de atividades econômicas.',
  },
  {
    id: 'capital_social',
    label: 'Capital social e quotas',
    description: 'Aumento, redução, integralização ou redivisão de quotas.',
  },
  {
    id: 'socios',
    label: 'Quadro societário',
    description: 'Admissão, retirada, cessão ou transferência de quotas entre sócios.',
  },
  {
    id: 'administracao',
    label: 'Administração e gerência',
    description: 'Nomeação ou alteração de sócios administradores e poderes de assinatura.',
  },
  {
    id: 'pro_labore',
    label: 'Pró-labore e lucros',
    description: 'Definição ou ajuste de retirada mensal dos administradores e distribuição.',
  },
  {
    id: 'filial',
    label: 'Filial (abertura/alteração)',
    description: 'Abertura, atualização de dados ou encerramento de estabelecimento filial.',
  },
  {
    id: 'prazo_exercicio',
    label: 'Prazo e exercício social',
    description: 'Ajuste no prazo de duração societária e encerramento do balanço anual.',
  },
  {
    id: 'consolidacao',
    label: 'Consolidação do contrato',
    description: 'Consolida integralmente todas as cláusulas vigentes em texto único.',
  },
];

export interface ContractTemplateMeta {
  id: ContractTemplateType;
  label: string;
  shortLabel: string;
  legalTitle: string;
  summary: string;
  categoryLabel: string;
  supportsMultiAlterations?: boolean;
}

export const CONTRACT_TEMPLATES: ContractTemplateMeta[] = [
  {
    id: 'constituicao',
    label: 'Constituição de Empresa',
    shortLabel: 'Constituição',
    legalTitle: 'CONTRATO SOCIAL DE CONSTITUIÇÃO DE SOCIEDADE LIMITADA',
    summary: 'Abertura de empresa com definição de sócios, capital social, quotas, objeto e administração.',
    categoryLabel: 'Societário / Abertura',
  },
  {
    id: 'alteracao_contratual_completa',
    label: 'Alteração Contratual Combinada',
    shortLabel: 'Multi-Alterações',
    legalTitle: 'INSTRUMENTO PARTICULAR DE ALTERAÇÃO CONTRATUAL',
    summary: 'Combine quantas alterações forem necessárias no mesmo contrato (endereço, capital, sócios, objeto, nome, filial).',
    categoryLabel: 'Alteração Societária',
    supportsMultiAlterations: true,
  },
  {
    id: 'alteracao_endereco',
    label: 'Alteração de Endereço',
    shortLabel: 'Endereço',
    legalTitle: 'ALTERAÇÃO CONTRATUAL — MUDANÇA DE ENDEREÇO DA SEDE',
    summary: 'Alteração do endereço da sede com opção de adicionar outras alterações simultâneas e consolidação.',
    categoryLabel: 'Alteração Cadastral',
    supportsMultiAlterations: true,
  },
  {
    id: 'capital_social',
    label: 'Alteração de Capital Social',
    shortLabel: 'Capital Social',
    legalTitle: 'ALTERAÇÃO CONTRATUAL — ALTERAÇÃO E INTEGRALIZAÇÃO DE CAPITAL SOCIAL',
    summary: 'Aumento, redução ou integralização de capital com redistribuição de quotas e alterações extras.',
    categoryLabel: 'Alteração Societária',
    supportsMultiAlterations: true,
  },
  {
    id: 'socios',
    label: 'Alteração de Sócios',
    shortLabel: 'Sócios',
    legalTitle: 'ALTERAÇÃO CONTRATUAL — ADMISSÃO, RETIRADA E CESSÃO DE QUOTAS ENTRE SÓCIOS',
    summary: 'Entrada ou saída de sócios, transferência de quotas, nova administração e demais ajustes.',
    categoryLabel: 'Quadro Societário',
    supportsMultiAlterations: true,
  },
  {
    id: 'transformacao_ei_ltda',
    label: 'Transformação EI para LTDA',
    shortLabel: 'EI → LTDA',
    legalTitle: 'INSTRUMENTO PARTICULAR DE TRANSFORMAÇÃO DE EMPRESÁRIO INDIVIDUAL EM SOCIEDADE LIMITADA',
    summary: 'Conversão de Empresário Individual (EI) em Sociedade Empresária Limitada (LTDA/SLU).',
    categoryLabel: 'Transformação Societária',
  },
  {
    id: 'transformacao_ltda_ei',
    label: 'Transformação LTDA para EI',
    shortLabel: 'LTDA → EI',
    legalTitle: 'INSTRUMENTO PARTICULAR DE TRANSFORMAÇÃO DE SOCIEDADE LIMITADA EM EMPRESÁRIO INDIVIDUAL',
    summary: 'Conversão de Sociedade Limitada (LTDA) em Empresário Individual (EI) sem descontinuidade.',
    categoryLabel: 'Transformação Societária',
  },
  {
    id: 'distrato_social',
    label: 'Distrato Social (Encerramento)',
    shortLabel: 'Distrato Social',
    legalTitle: 'INSTRUMENTO PARTICULAR DE DISTRATO SOCIAL E EXTINÇÃO DE SOCIEDADE',
    summary: 'Dissolução e baixa definitiva da sociedade com apuração de haveres, passivos e guarda de livros.',
    categoryLabel: 'Baixa / Extinção',
  },
  {
    id: 'abertura_filial',
    label: 'Abertura / Alteração de Filial',
    shortLabel: 'Filial',
    legalTitle: 'ALTERAÇÃO CONTRATUAL — ABERTURA / ALTERAÇÃO DE ESTABELECIMENTO FILIAL',
    summary: 'Constituição, alteração de endereço/atividades ou encerramento de filial vinculada à matriz.',
    categoryLabel: 'Societário / Filiais',
  },
  {
    id: 'cessao_quotas',
    label: 'Cessão e Transferência de Quotas',
    shortLabel: 'Cessão de Quotas',
    legalTitle: 'CONTRATO PARTICULAR DE CESSÃO E TRANSFERÊNCIA DE QUOTAS SOCIAIS',
    summary: 'Instrumento específico de venda, doação ou transferência onerosa de participação societária.',
    categoryLabel: 'Quadro Societário',
  },
  {
    id: 'acordo_socios',
    label: 'Acordo de Sócios',
    shortLabel: 'Acordo de Sócios',
    legalTitle: 'ACORDO DE SÓCIOS — GOVERNANÇA, DIREITO DE PREFERÊNCIA E RETIRADA',
    summary: 'Regras internas entre sócios sobre voto, pró-labore, distribuição de lucros, saída e sucessão.',
    categoryLabel: 'Governança Corporativa',
  },
  {
    id: 'prestacao_servicos_contabeis',
    label: 'Prestação de Serviços Contábeis',
    shortLabel: 'Serviços Contábeis',
    legalTitle: 'CONTRATO DE PRESTAÇÃO DE SERVIÇOS CONTÁBEIS E ASSESSORIA EMPRESARIAL',
    summary: 'Modelo para escritório de contabilidade com honorários, obrigações e assinaturas dos sócios e do tomador.',
    categoryLabel: 'Escritório Contábil',
  },
  {
    id: 'prestacao_servicos_geral',
    label: 'Prestação de Serviços B2B',
    shortLabel: 'Serviços Gerais',
    legalTitle: 'CONTRATO DE PRESTAÇÃO DE SERVIÇOS EMPRESARIAIS',
    summary: 'Modelo empresarial amplo entre contratante e contratada para serviços técnicos, consultoria ou terceirização.',
    categoryLabel: 'Comercial / B2B',
  },
  {
    id: 'locacao_comercial',
    label: 'Locação Comercial de Imóvel',
    shortLabel: 'Locação Comercial',
    legalTitle: 'CONTRATO DE LOCAÇÃO DE IMÓVEL NÃO RESIDENCIAL PARA FINS COMERCIAIS',
    summary: 'Locação empresarial de sala, loja ou galpão com prazo, aluguel, reajuste e responsabilidades.',
    categoryLabel: 'Imobiliário Empresarial',
  },
  {
    id: 'parceria_comercial',
    label: 'Parceria Comercial / Comissão',
    shortLabel: 'Parceria B2B',
    legalTitle: 'CONTRATO DE PARCERIA COMERCIAL E COMISSIONAMENTO ENTRE EMPRESAS',
    summary: 'Acordo comercial para indicação, vendas ou atuação conjunta sem vínculo empregatício.',
    categoryLabel: 'Comercial / B2B',
  },
  {
    id: 'confissao_divida',
    label: 'Confissão e Parcelamento de Dívida',
    shortLabel: 'Confissão Dívida',
    legalTitle: 'INSTRUMENTO PARTICULAR DE CONFISSÃO DE DÍVIDA E ACORDO DE PARCELAMENTO',
    summary: 'Reconhecimento formal de débito empresarial com cronograma de parcelas, juros e multa.',
    categoryLabel: 'Financeiro / Cobrança',
  },
  {
    id: 'nda_confidencialidade',
    label: 'Termo de Confidencialidade (NDA)',
    shortLabel: 'Confidencialidade',
    legalTitle: 'ACORDO DE CONFIDENCIALIDADE, SIGILO E PROTEÇÃO DE DADOS (NDA)',
    summary: 'Proteção de informações estratégicas, carteiras, dados LGPD e segredos de negócio entre empresas.',
    categoryLabel: 'Compliance / LGPD',
  },
  {
    id: 'procuracao_empresarial',
    label: 'Procuração Empresarial / Contábil',
    shortLabel: 'Procuração',
    legalTitle: 'PROCURAÇÃO PARTICULAR PARA REPRESENTAÇÃO EMPRESARIAL E ADMINISTRATIVA',
    summary: 'Outorga de poderes específicos a administrador, gerente ou representante junto a órgãos e bancos.',
    categoryLabel: 'Representação Legal',
  },
];

export const getContractTemplateMeta = (type: ContractTemplateType): ContractTemplateMeta =>
  CONTRACT_TEMPLATES.find((t) => t.id === type) || CONTRACT_TEMPLATES[0];

export const getDefaultAlterationsForTemplate = (
  template: ContractTemplateType,
): ContractAlterationOption[] => {
  switch (template) {
    case 'alteracao_contratual_completa':
      return ['endereco', 'objeto_cnae', 'consolidacao'];
    case 'alteracao_endereco':
      return ['endereco', 'consolidacao'];
    case 'capital_social':
      return ['capital_social', 'consolidacao'];
    case 'socios':
      return ['socios', 'administracao', 'consolidacao'];
    case 'abertura_filial':
      return ['filial', 'consolidacao'];
    default:
      return [];
  }
};

export const createEmptyPartner = (
  overrides: Partial<ContractPartnerInput> = {},
): ContractPartnerInput => ({
  id: uid(),
  nome: '',
  cpf: '',
  rg: '',
  nacionalidade: 'brasileiro(a)',
  estadoCivil: 'casado(a)',
  profissao: 'empresário(a)',
  endereco: '',
  quotas: 5000,
  valorQuotas: 5000,
  percentual: 50,
  administrador: true,
  acao: 'remanescente',
  ...overrides,
});

export const createDefaultContractFormData = (
  template: ContractTemplateType,
  client?: Client,
  accountant?: ResolvedDocumentAccountant,
  provider?: ProviderConfig,
): ContractGeneratorFormData => {
  const clientName = client?.nome || '';
  const clientEnd = client?.end || '';
  const defaultCity = provider?.cidade || 'Cruzeiro do Sul/AC';

  const defaultPartners: ContractPartnerInput[] =
    template === 'transformacao_ltda_ei'
      ? [
          createEmptyPartner({
            nome: clientName ? `Titular de ${clientName}` : '',
            quotas: 50000,
            valorQuotas: 50000,
            percentual: 100,
            administrador: true,
            acao: 'remanescente',
          }),
        ]
      : [
          createEmptyPartner({
            nome: '',
            quotas: 25000,
            valorQuotas: 25000,
            percentual: 50,
            administrador: true,
            acao: 'remanescente',
          }),
          createEmptyPartner({
            nome: '',
            quotas: 25000,
            valorQuotas: 25000,
            percentual: 50,
            administrador: false,
            acao: template === 'socios' ? 'ingressante' : 'remanescente',
          }),
        ];

  return {
    template,
    alteracoesSelecionadas: getDefaultAlterationsForTemplate(template),
    clientId: client?.id || '',
    accountantId: accountant?.id || '',
    razaoSocial: clientName,
    nomeFantasia: clientName,
    cnpj: client?.doc || '',
    nire: '',
    naturezaJuridica:
      template === 'transformacao_ltda_ei' ? 'Empresário Individual (EI)' : 'Sociedade Limitada (LTDA)',
    objetoSocial:
      'Prestação de serviços empresariais, comércio varejista e atividades correlatas conforme CNAE cadastrado.',
    cidadeForo: defaultCity,
    dataDocumento: todayIso(),
    enderecoAtual: clientEnd,
    enderecoAnterior: clientEnd,
    novoEndereco: '',
    consolidarContrato: true,
    capitalAtual: 50000,
    capitalNovo: 100000,
    formaIntegralizacao: 'em moeda corrente nacional no ato da assinatura',
    valorQuota: 1,
    sociosMovimentacao: 'admissao',
    novaRazaoSocial:
      template === 'transformacao_ei_ltda' && clientName
        ? `${clientName.replace(/\bEI\b|\bME\b/gi, '').trim()} LTDA`
        : template === 'transformacao_ltda_ei' && clientName
          ? `${clientName.replace(/\bLTDA\b/gi, '').trim()} EI`
          : '',
    novoNomeFantasia: '',
    titularNome: '',
    titularCpf: '',
    titularRg: '',
    titularEndereco: clientEnd,
    observacoesAdicionais: '',
    socios: defaultPartners,
    prestadoraNome: provider?.nome || 'Escritório de Contabilidade Contratado',
    prestadoraDoc: provider?.cpf || '',
    prestadoraEndereco: provider?.endereco || '',
    tomadorRepresentante: '',
    tomadorRepresentanteCpf: '',
    honorariosMensais: 650,
    diaVencimentoHonorarios: 10,
    vigenciaContrato: '12 (doze) meses, com renovação automática por iguais períodos',
    indiceReajuste: 'IPCA / IGP-M acumulado nos últimos 12 meses',
    escopoServicosContabeis:
      'Escrituração contábil e fiscal mensal, apuração dos tributos federais, estaduais e municipais, elaboração de balancetes e demonstrações contábeis anuais, rotinas de departamento pessoal e folha de pagamento, além da entrega das obrigações acessórias aplicáveis (SPED, DCTFWeb, EFD e eSocial).',
    proLaboreValor: 'Equivalente a 1 (um) salário mínimo vigente ou valor deliberado mensalmente pelos sócios',
    filialTipoOperacao: 'abertura',
    filialCnpj: '',
    filialEndereco: '',
    filialObjeto: 'Mesmas atividades econômicas desenvolvidas pelo estabelecimento matriz.',
    prazoDuracaoNovo: 'Tempo indeterminado, com exercício social encerrado em 31 de dezembro de cada ano.',
    motivoDistrato: 'Encerramento amigável e definitivo das atividades empresariais por deliberação unânime dos sócios.',
    responsavelPassivoNome: '',
    responsavelPassivoDoc: '',
    guardaLivrosLocal: clientEnd || 'Residência do(a) sócio(a) administrador(a)',
    contraparteNome: '',
    contraparteDoc: '',
    contraparteEndereco: '',
    contraparteRepresentante: '',
    contraparteRepresentanteCpf: '',
    imovelEndereco: '',
    imovelMatricula: '',
    valorTotalOuMensal: 2500,
    quantidadeParcelas: 6,
    formaPagamentoGeral: 'Transferência bancária ou PIX até o dia pactuado',
    multaContratualPercent: 10,
    prazoSigiloAnos: 5,
    poderesProcuracao:
      'Representar a outorgante perante repartições públicas federais, estaduais e municipais, Receita Federal, Juntas Comerciais, Prefeituras, instituições financeiras e cartórios, podendo protocolar documentos, assinar requerimentos, emitir certidões e acompanhar processos administrativos.',
    validadeProcuracao: '12 (doze) meses a contar da data de assinatura',
  };
};

export interface BuiltContractClause {
  numero: string;
  titulo: string;
  conteudo: string;
}

export interface BuiltContractDocument {
  meta: ContractTemplateMeta;
  numeroContrato: string;
  legalTitle: string;
  subtitle: string;
  preamble: string;
  clauses: BuiltContractClause[];
  closing: string;
  cityAndDate: string;
  signatures: Array<{ nome: string; sub: string }>;
  fullText: string;
}

const CLAUSE_ORDINALS = [
  'PRIMEIRA',
  'SEGUNDA',
  'TERCEIRA',
  'QUARTA',
  'QUINTA',
  'SEXTA',
  'SÉTIMA',
  'OITAVA',
  'NONA',
  'DÉCIMA',
  'DÉCIMA PRIMEIRA',
  'DÉCIMA SEGUNDA',
  'DÉCIMA TERCEIRA',
  'DÉCIMA QUARTA',
  'DÉCIMA QUINTA',
];

export const formatClauseNumber = (indexZeroBased: number): string => {
  const ord = CLAUSE_ORDINALS[indexZeroBased];
  if (ord) return `CLÁUSULA ${ord}`;
  return `CLÁUSULA ${indexZeroBased + 1}ª`;
};

const formatPartnerQualification = (p: ContractPartnerInput, idx: number): string => {
  const nome = p.nome.trim() || `Sócio(a) ${idx + 1}`;
  const nac = p.nacionalidade?.trim() || 'brasileiro(a)';
  const ec = p.estadoCivil?.trim() || 'maior, capaz';
  const prof = p.profissao?.trim() || 'empresário(a)';
  const cpf = p.cpf.trim() || 'CPF a informar';
  const rg = p.rg?.trim() ? `, portador(a) do RG nº ${p.rg.trim()}` : '';
  const end = p.endereco?.trim() ? `, residente e domiciliado(a) em ${p.endereco.trim()}` : '';
  const roleTag =
    p.acao === 'ingressante'
      ? ' [Sócio(a) Ingressante]'
      : p.acao === 'retirante'
        ? ' [Sócio(a) Retirante/Cedente]'
        : '';

  return `${idx + 1}) ${nome.toUpperCase()}${roleTag}, ${nac}, ${ec}, ${prof}, inscrito(a) no CPF sob o nº ${cpf}${rg}${end}.`;
};

const moneyText = (v: number) => brl(Number(v) || 0).replace(/\u00a0/g, ' ');

export const resolveSelectedAlterations = (
  data: ContractGeneratorFormData,
): ContractAlterationOption[] => {
  const explicit = Array.isArray(data.alteracoesSelecionadas)
    ? data.alteracoesSelecionadas.filter(Boolean)
    : [];
  const defaults = getDefaultAlterationsForTemplate(data.template);
  const merged = new Set<ContractAlterationOption>(explicit.length ? explicit : defaults);

  if (data.template === 'alteracao_endereco') merged.add('endereco');
  if (data.template === 'capital_social') merged.add('capital_social');
  if (data.template === 'socios') merged.add('socios');
  if (data.consolidarContrato && CONTRACT_TEMPLATES.find((t) => t.id === data.template)?.supportsMultiAlterations) {
    merged.add('consolidacao');
  }

  return CONTRACT_ALTERATION_OPTIONS.map((o) => o.id).filter((id) => merged.has(id));
};

export const buildContractDocument = (
  data: ContractGeneratorFormData,
  _accountant: ResolvedDocumentAccountant,
  provider: ProviderConfig,
  contractNumber?: string,
): BuiltContractDocument => {
  const meta = getContractTemplateMeta(data.template);
  const numeroContrato =
    contractNumber ||
    `CT-${data.dataDocumento.slice(0, 4) || '2026'}-${String(data.template).slice(0, 3).toUpperCase()}`;
  const razao = data.razaoSocial.trim() || '[RAZÃO SOCIAL DA EMPRESA]';
  const fantasia = data.nomeFantasia.trim() || razao;
  const cnpj = data.cnpj.trim() || '[CNPJ a informar]';
  const nire = data.nire.trim() ? `, NIRE ${data.nire.trim()}` : '';
  const endAtual = data.enderecoAtual.trim() || '[Endereço da sede a informar]';
  const endAnterior = data.enderecoAnterior.trim() || endAtual;
  const novoEnd = data.novoEndereco.trim() || '[Novo endereço da sede a informar]';
  const cidade = data.cidadeForo.trim() || provider.cidade || 'Cruzeiro do Sul/AC';
  const objeto = data.objetoSocial.trim() || '[Objeto social e CNAEs]';
  const capitalAtual = Number(data.capitalAtual) || 0;
  const capitalNovo = Number(data.capitalNovo) || capitalAtual;
  const valorQuota = Number(data.valorQuota) > 0 ? Number(data.valorQuota) : 1;
  const integralizacao = data.formaIntegralizacao.trim() || 'em moeda corrente nacional';
  const partners = data.socios.length > 0 ? data.socios : [createEmptyPartner({ percentual: 100 })];

  const partnersQualification = partners.map(formatPartnerQualification).join('\n');
  const activePartnersForDistribution = partners.filter((p) => p.acao !== 'retirante');
  const partnerTableText = (activePartnersForDistribution.length ? activePartnersForDistribution : partners)
    .map((p, idx) => {
      const qVal = p.valorQuotas || p.quotas * valorQuota;
      return `- ${p.nome.trim() || `Sócio(a) ${idx + 1}`}: ${p.quotas.toLocaleString('pt-BR')} quotas, totalizando ${moneyText(qVal)} (${p.percentual.toFixed(2).replace('.', ',')}%)${p.administrador ? ' — Administrador(a)' : ''}.`;
    })
    .join('\n');

  const admins = (activePartnersForDistribution.length ? activePartnersForDistribution : partners)
    .filter((p) => p.administrador)
    .map((p) => p.nome.trim())
    .filter(Boolean);
  const adminNamesText = admins.length
    ? admins.join(' e ')
    : partners[0]?.nome.trim() || '[Administrador(a)]';

  const clauses: BuiltContractClause[] = [];
  let legalTitle = meta.legalTitle;
  let preamble = '';
  let subtitle = razao;

  const pushClause = (titulo: string, conteudo: string) => {
    clauses.push({
      numero: formatClauseNumber(clauses.length),
      titulo,
      conteudo,
    });
  };

  const buildMultiAlterationBody = (selectedOpts: ContractAlterationOption[]) => {
    const selectedLabels = selectedOpts
      .filter((id) => id !== 'consolidacao')
      .map((id) => CONTRACT_ALTERATION_OPTIONS.find((o) => o.id === id)?.label)
      .filter(Boolean);

    if (data.template === 'alteracao_contratual_completa' && selectedLabels.length > 0) {
      legalTitle = `ALTERAÇÃO CONTRATUAL — ${selectedLabels.slice(0, 3).join(', ').toUpperCase()}${selectedLabels.length > 3 ? ' E OUTRAS DISPOSIÇÕES' : ''}`;
    }

    const summaryText = selectedLabels.length
      ? selectedLabels.join(', ').toLowerCase()
      : 'atualização de cláusulas contratuais';

    preamble = `Pelo presente instrumento particular de Alteração Contratual da sociedade "${razao}", inscrita no CNPJ sob o nº ${cnpj}${nire}, sediada em ${endAtual}, comparecem os sócios abaixo qualificados para deliberar sobre ${summaryText}:\n${partnersQualification}`;

    if (selectedOpts.includes('razao_social')) {
      const novaRazao = data.novaRazaoSocial.trim() || `${razao} (Nova Denominação)`;
      const novoFantasia = data.novoNomeFantasia?.trim();
      subtitle = `${razao} → ${novaRazao}`;
      pushClause(
        'DA ALTERAÇÃO DA DENOMINAÇÃO SOCIAL E NOME FANTASIA',
        `Fica alterada a denominação social da empresa de "${razao}" para "${novaRazao}"${novoFantasia ? `, adotando como nome de fantasia "${novoFantasia}"` : ''}, mantendo inalterados os mesmos registros perante a Receita Federal (CNPJ ${cnpj}) e demais órgãos.`,
      );
    }

    if (selectedOpts.includes('endereco')) {
      pushClause(
        'DA ALTERAÇÃO DO ENDEREÇO DA SEDE',
        `Fica alterado o endereço da sede social da empresa, que deixa a localização anterior em "${endAnterior}" e passa a funcionar a partir desta data no seguinte endereço completo: "${novoEnd}".`,
      );
    }

    if (selectedOpts.includes('objeto_cnae')) {
      pushClause(
        'DA ALTERAÇÃO DO OBJETO SOCIAL E ATIVIDADES (CNAES)',
        `Fica alterado e atualizado o objeto social da sociedade, passando a compreender as seguintes atividades empresariais: ${objeto}`,
      );
    }

    if (selectedOpts.includes('socios')) {
      const movMap: Record<ContractGeneratorFormData['sociosMovimentacao'], string> = {
        admissao: 'admissão de novo(s) sócio(s)',
        retirada: 'retirada de sócio(s) com liquidação/transferência de quotas',
        cessao: 'cessão e transferência onerosa/gratuita de quotas sociais',
        composicao: 'reestruturação do quadro societário',
      };
      const movDesc = movMap[data.sociosMovimentacao] || movMap.composicao;
      const retirantes = partners.filter((p) => p.acao === 'retirante');
      const ingressantes = partners.filter((p) => p.acao === 'ingressante');
      const parts = [
        `Promove-se a ${movDesc} no quadro societário da empresa.`,
        retirantes.length
          ? `Retira(m)-se da sociedade, cedendo e transferindo a totalidade de suas quotas, livre de quaisquer ônus ou gravames, dando plena, geral e irrevogável quitação: ${retirantes.map((r) => `${r.nome.trim() || 'Sócio retirante'} (${r.cpf.trim() || 'CPF a informar'})`).join('; ')}.`
          : null,
        ingressantes.length
          ? `Ingressa(m) no quadro societário assumindo os direitos e deveres do contrato social: ${ingressantes.map((i) => `${i.nome.trim() || 'Sócio ingressante'} (${i.cpf.trim() || 'CPF a informar'})`).join('; ')}.`
          : null,
      ]
        .filter(Boolean)
        .join(' ');
      pushClause('DA MOVIMENTAÇÃO SOCIETÁRIA E CESSÃO DE QUOTAS', parts);
    }

    if (selectedOpts.includes('capital_social')) {
      const diff = capitalNovo - capitalAtual;
      const operacaoLabel = diff > 0 ? 'aumento' : diff < 0 ? 'redução' : 'ratificação';
      const diffAbs = Math.abs(diff);
      const effectiveCap = capitalNovo > 0 ? capitalNovo : capitalAtual;
      pushClause(
        'DA ALTERAÇÃO E DISTRIBUIÇÃO DO CAPITAL SOCIAL',
        `${diff !== 0 ? `O capital social, que era de ${moneyText(capitalAtual)}, sofre ${operacaoLabel} de ${moneyText(diffAbs)}, passando para o montante total de ${moneyText(effectiveCap)}` : `O capital social permanece fixado em ${moneyText(effectiveCap)}`}, dividido em ${Math.round(effectiveCap / valorQuota).toLocaleString('pt-BR')} quotas no valor nominal de ${moneyText(valorQuota)} cada uma, subscrito e integralizado ${integralizacao}, distribuído entre os sócios:\n${partnerTableText}`,
      );
    } else if (selectedOpts.includes('socios')) {
      pushClause(
        'DO NOVO QUADRO SOCIETÁRIO E PARTICIPAÇÃO NO CAPITAL',
        `O capital social permanece fixado em ${moneyText(capitalAtual)}, dividido em quotas no valor nominal de ${moneyText(valorQuota)} cada uma, passando a ser detido na seguinte proporção:\n${partnerTableText}`,
      );
    }

    if (selectedOpts.includes('administracao')) {
      pushClause(
        'DA ADMINISTRAÇÃO E REPRESENTAÇÃO LEGAL',
        `A administração e representação legal da sociedade, ativa e passivamente, em juízo ou fora dele, passam a ser exercidas por ${adminNamesText}, com poderes para assinar isolada ou conjuntamente contratos, movimentações bancárias e documentos perante órgãos públicos.`,
      );
    }

    if (selectedOpts.includes('pro_labore')) {
      const proLaboreDesc =
        data.proLaboreValor?.trim() ||
        'Equivalente a 1 (um) salário mínimo vigente ou valor deliberado mensalmente pelos sócios';
      pushClause(
        'DA RETIRADA DE PRÓ-LABORE E DISTRIBUIÇÃO DE LUCROS',
        `Fica ajustado que os sócios administradores farão jus à retirada mensal a título de pró-labore nos seguintes termos: ${proLaboreDesc}. Os lucros apurados em balanço poderão ser distribuídos aos sócios na proporção de suas quotas ou conforme deliberação unânime registrada em ata.`,
      );
    }

    if (selectedOpts.includes('filial')) {
      const op = data.filialTipoOperacao || 'abertura';
      const opTitle =
        op === 'encerramento'
          ? 'ENCERRAMENTO DE FILIAL'
          : op === 'alteracao'
            ? 'ALTERAÇÃO DE FILIAL'
            : 'ABERTURA DE FILIAL';
      const fEnd = data.filialEndereco?.trim() || '[Endereço completo da filial a informar]';
      const fCnpj = data.filialCnpj?.trim() ? ` (CNPJ ${data.filialCnpj.trim()})` : '';
      const fObj = data.filialObjeto?.trim() || 'Mesmas atividades da matriz.';
      pushClause(
        `DO ${opTitle}`,
        op === 'encerramento'
          ? `Fica deliberado o encerramento e baixa definitiva da filial${fCnpj} situada em ${fEnd}, absorvendo a matriz o respectivo acervo patrimonial e obrigações.`
          : op === 'alteracao'
            ? `Ficam atualizados os dados cadastrais da filial${fCnpj}, passando a funcionar em ${fEnd}, com objeto social: ${fObj}`
            : `Fica autorizada a abertura de estabelecimento filial${fCnpj} localizado em "${fEnd}", vinculado à matriz, com objetivo de exercer: ${fObj}`,
      );
    }

    if (selectedOpts.includes('prazo_exercicio')) {
      const prazoText =
        data.prazoDuracaoNovo?.trim() ||
        'Tempo indeterminado, encerrando-se o exercício social em 31 de dezembro de cada ano civil.';
      pushClause(
        'DO PRAZO DE DURAÇÃO E EXERCÍCIO SOCIAL',
        `Fica estipulado quanto ao prazo de duração da sociedade e encerramento do exercício fiscal: ${prazoText}`,
      );
    }

    const activeRazao = selectedOpts.includes('razao_social')
      ? data.novaRazaoSocial.trim() || razao
      : razao;
    const activeEnd = selectedOpts.includes('endereco') ? novoEnd : endAtual;
    const activeCap = selectedOpts.includes('capital_social')
      ? capitalNovo || capitalAtual
      : capitalAtual;

    if (selectedOpts.includes('consolidacao') || data.consolidarContrato) {
      pushClause(
        'DA CONSOLIDAÇÃO INTEGRAL DO CONTRATO SOCIAL',
        `Em decorrência das alterações ora deliberadas, os sócios consolidam o Contrato Social da sociedade "${activeRazao}" (CNPJ ${cnpj}), com sede em "${activeEnd}", objeto social "${objeto}", capital social de ${moneyText(activeCap)} e administração exercida por ${adminNamesText}, passando este texto consolidado a reger a sociedade a partir desta data.`,
      );
    } else {
      pushClause(
        'DA RATIFICAÇÃO DAS DEMAIS CLÁUSULAS',
        `Permanecem inalteradas e integralmente ratificadas todas as demais cláusulas e condições do Contrato Social vigente que não colidam com a presente alteração.`,
      );
    }
  };

  switch (data.template) {
    case 'constituicao': {
      preamble = `Pelo presente instrumento particular de Contrato Social de Constituição, os abaixo qualificados:\n${partnersQualification}\nResolvem constituir uma Sociedade Empresária Limitada, que se regerá pelas cláusulas e condições seguintes e pelas disposições da Lei nº 10.406/2002 (Código Civil):`;
      pushClause(
        'DA DENOMINAÇÃO, SEDE E FORO',
        `A sociedade girará sob a denominação social de "${razao}"${fantasia !== razao ? `, podendo utilizar o nome de fantasia "${fantasia}"` : ''}, com sede e domicílio na ${endAtual}, podendo abrir filiais, sucursais ou escritórios em qualquer parte do território nacional mediante alteração contratual.`,
      );
      pushClause('DO OBJETO SOCIAL', `A sociedade tem por objeto social: ${objeto}.`);
      pushClause(
        'DO PRAZO DE DURAÇÃO',
        'A sociedade iniciará suas atividades na data do registro deste contrato e seu prazo de duração é por tempo indeterminado.',
      );
      pushClause(
        'DO CAPITAL SOCIAL E DISTRIBUIÇÃO DE QUOTAS',
        `O capital social é de ${moneyText(capitalAtual)}, dividido em ${Math.round(capitalAtual / valorQuota).toLocaleString('pt-BR')} quotas no valor nominal de ${moneyText(valorQuota)} cada uma, totalmente subscrito e integralizado ${integralizacao}, assim distribuído entre os sócios:\n${partnerTableText}`,
      );
      pushClause(
        'DA ADMINISTRAÇÃO E PRÓ-LABORE',
        `A administração da sociedade caberá a ${adminNamesText}, com os poderes e atribuições de representar a sociedade ativa e passivamente, em juízo ou fora dele, podendo praticar todos os atos compreendidos no objeto social, mediante retirada de pró-labore a ser fixada em comum acordo.`,
      );
      pushClause(
        'DO EXERCÍCIO SOCIAL, LUCROS E RESPONSABILIDADE',
        'Ao término de cada exercício social em 31 de dezembro, será levantado o balanço patrimonial e a apuração de resultados. Os lucros ou prejuízos serão distribuídos ou suportados na proporção das quotas. A responsabilidade de cada sócio é restrita ao valor de suas quotas, respondendo todos solidariamente pela integralização do capital social (art. 1.052 do Código Civil).',
      );
      break;
    }

    case 'alteracao_contratual_completa':
    case 'alteracao_endereco':
    case 'capital_social':
    case 'socios': {
      const selectedOpts = resolveSelectedAlterations(data);
      buildMultiAlterationBody(selectedOpts);
      break;
    }

    case 'transformacao_ei_ltda': {
      const novaRazao = data.novaRazaoSocial.trim() || `${razao.replace(/\bEI\b|\bME\b/gi, '').trim()} LTDA`;
      const titular = data.titularNome.trim() || partners[0]?.nome.trim() || '[Nome do Empresário Individual]';
      const titularCpf = data.titularCpf.trim() || partners[0]?.cpf.trim() || '[CPF a informar]';
      const titularEnd = data.titularEndereco.trim() || partners[0]?.endereco?.trim() || endAtual;
      subtitle = `${razao} → ${novaRazao}`;

      preamble = `Pelo presente Instrumento Particular de Transformação de Empresário Individual em Sociedade Limitada, ${titular.toUpperCase()}, inscrito no CPF sob o nº ${titularCpf}${data.titularRg.trim() ? `, RG nº ${data.titularRg.trim()}` : ''}, residente em ${titularEnd}, na qualidade de titular da empresa individual "${razao}", inscrita no CNPJ nº ${cnpj}${nire}, sediada em ${endAtual}, juntamente com o(s) sócio(s) abaixo indicado(s):\n${partnersQualification}\nResolve transformar o registro de Empresário Individual em Sociedade Empresária Limitada (art. 968, § 3º e art. 1.033, parágrafo único, do Código Civil):`;

      pushClause(
        'DA TRANSFORMAÇÃO DE TIPO JURÍDICO',
        `Fica transformado o Empresário Individual "${razao}" (CNPJ ${cnpj}) em Sociedade Empresária Limitada, que passará a adotar a denominação social "${novaRazao}", mantendo o mesmo CNPJ, estabelecimentos, acervo patrimonial, ativo e passivo, contratos e obrigações fiscais, trabalhistas e comerciais, sem solução de continuidade.`,
      );
      pushClause(
        'DA SEDE, OBJETO SOCIAL E PRAZO',
        `A sociedade transformada continuará sediada em ${endAtual}, com prazo indeterminado e objeto social: ${objeto}.`,
      );
      pushClause(
        'DO CAPITAL SOCIAL E QUADRO DE QUOTAS',
        `O capital social da sociedade transformada é fixado em ${moneyText(capitalNovo || capitalAtual)}, integralizado com o acervo líquido do Empresário Individual sucedido e/ou aportes ${integralizacao}, assim distribuído:\n${partnerTableText}`,
      );
      pushClause(
        'DA ADMINISTRAÇÃO E CONSOLIDAÇÃO DO CONTRATO SOCIAL',
        `A administração da sociedade caberá a ${adminNamesText}, passando o instrumento a consolidar integralmente o Contrato Social da sociedade "${novaRazao}" perante a Junta Comercial e Receita Federal.`,
      );
      break;
    }

    case 'transformacao_ltda_ei': {
      const novaRazao = data.novaRazaoSocial.trim() || `${razao.replace(/\bLTDA\b/gi, '').trim()} - EI`;
      const titular = data.titularNome.trim() || partners[0]?.nome.trim() || '[Nome do Titular Individual]';
      const titularCpf = data.titularCpf.trim() || partners[0]?.cpf.trim() || '[CPF a informar]';
      const titularEnd = data.titularEndereco.trim() || partners[0]?.endereco?.trim() || endAtual;
      subtitle = `${razao} → ${novaRazao}`;

      preamble = `Pelo presente Instrumento Particular de Transformação de Sociedade Limitada em Empresário Individual, os sócios da sociedade "${razao}", inscrita no CNPJ sob o nº ${cnpj}${nire}, sediada em ${endAtual}, e o sócio titular remanescente ${titular.toUpperCase()}, CPF nº ${titularCpf}${data.titularRg.trim() ? `, RG nº ${data.titularRg.trim()}` : ''}, residente em ${titularEnd}, resolvem formalizar a transformação do tipo jurídico nos termos do Código Civil e das normas do DREI:`;

      pushClause(
        'DA TRANSFORMAÇÃO DE SOCIEDADE LIMITADA EM EMPRESÁRIO INDIVIDUAL',
        `Tendo sido concentrada a totalidade das quotas sociais sob a titularidade única de ${titular.toUpperCase()} (CPF ${titularCpf}), delibera-se a transformação da Sociedade Limitada "${razao}" (CNPJ ${cnpj}) em Empresário Individual (EI), passando a girar sob a firma empresarial "${novaRazao}".`,
      );
      pushClause(
        'DA SUCESSÃO PATRIMONIAL, FISCAL E TRABALHISTA',
        `O Empresário Individual assumirá integralmente, sem interrupção de atividades, todos os bens, direitos, contratos, créditos, obrigações fiscais, previdenciárias, trabalhistas e comerciais anteriormente vinculados à sociedade "${razao}", mantendo o CNPJ ${cnpj} e a sede em ${endAtual}.`,
      );
      pushClause(
        'DO CAPITAL DESTACADO E OBJETO',
        `O capital destacado para a atividade do Empresário Individual é de ${moneyText(capitalAtual)}, totalmente integralizado com o patrimônio líquido vertido da sociedade transformada, mantendo como objeto empresarial: ${objeto}.`,
      );
      pushClause(
        'DA DECLARAÇÃO DE DESIMPEDIMENTO',
        `O titular ${titular.toUpperCase()} declara, sob as penas da lei, não estar impedido de exercer a atividade empresarial e não possuir outro registro ativo como Empresário Individual em qualquer Junta Comercial do país.`,
      );
      break;
    }

    case 'distrato_social': {
      const respPassivo = data.responsavelPassivoNome?.trim() || adminNamesText;
      const respDoc = data.responsavelPassivoDoc?.trim() || partners[0]?.cpf.trim() || '[CPF a informar]';
      const localGuarda = data.guardaLivrosLocal?.trim() || endAtual;
      const motivo =
        data.motivoDistrato?.trim() ||
        'Encerramento amigável e definitivo das atividades empresariais por deliberação unânime dos sócios.';

      preamble = `Pelo presente Instrumento Particular de Distrato Social da sociedade "${razao}", inscrita no CNPJ sob o nº ${cnpj}${nire}, com sede em ${endAtual}, os sócios abaixo qualificados:\n${partnersQualification}\nResolvem, em comum acordo, dissolver e extinguir a sociedade mediante as cláusulas seguintes:`;

      pushClause('DA DISSOLUÇÃO E MOTIVO DO DISTRATO', motivo);
      pushClause(
        'DA APURAÇÃO DE HAVERES E QUITAÇÃO DE QUOTAS',
        `Procedida a liquidação do ativo e pagamento do passivo, os sócios recebem seus haveres proporcionais ao capital social de ${moneyText(capitalAtual)}, dando entre si e à sociedade extinta plena, geral e irrevogável quitação de suas quotas e haveres sociais.`,
      );
      pushClause(
        'DA RESPONSABILIDADE POR PASSIVOS EVENTUAIS',
        `Fica designado(a) ${respPassivo.toUpperCase()} (documento ${respDoc}) como responsável pelo acompanhamento de eventuais obrigações ativas ou passivas supervenientes, respondendo nos termos da legislação vigente.`,
      );
      pushClause(
        'DA GUARDA DOS LIVROS E DOCUMENTOS CONTÁBEIS',
        `Os livros fiscais, contábeis, declarações e documentos societários da empresa extinta permanecerão sob a guarda de ${respPassivo.toUpperCase()}, no endereço "${localGuarda}", pelo prazo legal exigido pela legislação tributária e civil.`,
      );
      break;
    }

    case 'abertura_filial': {
      const op = data.filialTipoOperacao || 'abertura';
      const fEnd = data.filialEndereco?.trim() || novoEnd || '[Endereço completo da filial]';
      const fCnpj = data.filialCnpj?.trim() || '';
      const fObj = data.filialObjeto?.trim() || objeto;
      const opVerb =
        op === 'encerramento' ? 'encerrar' : op === 'alteracao' ? 'alterar' : 'abrir e constituir';
      legalTitle =
        op === 'encerramento'
          ? 'ALTERAÇÃO CONTRATUAL — ENCERRAMENTO DE ESTABELECIMENTO FILIAL'
          : op === 'alteracao'
            ? 'ALTERAÇÃO CONTRATUAL — ALTERAÇÃO DE DADOS DE FILIAL'
            : 'ALTERAÇÃO CONTRATUAL — ABERTURA DE ESTABELECIMENTO FILIAL';

      preamble = `Pelo presente Instrumento Particular de Alteração Contratual da sociedade "${razao}", inscrita no CNPJ sob o nº ${cnpj}${nire}, com sede matriz em ${endAtual}, os sócios abaixo qualificados deliberam ${opVerb} estabelecimento filial:\n${partnersQualification}`;

      pushClause(
        `DO ${op === 'encerramento' ? 'ENCERRAMENTO' : op === 'alteracao' ? 'ATUALIZAÇÃO CADASTRAL' : 'ABERTURA'} DA FILIAL`,
        op === 'encerramento'
          ? `Fica deliberado o encerramento definitivo da filial${fCnpj ? ` inscrita no CNPJ ${fCnpj}` : ''}, situada em "${fEnd}", assumindo a matriz todas as eventuais obrigações remanescentes.`
          : `Fica ${op === 'alteracao' ? 'atualizada' : 'aberta'} a filial da sociedade${fCnpj ? ` (CNPJ ${fCnpj})` : ''} no seguinte endereço: "${fEnd}".`,
      );
      pushClause(
        'DO OBJETO SOCIAL E DESTAQUE DE CAPITAL DA FILIAL',
        `A filial exercerá as seguintes atividades econômicas: ${fObj}. Sem necessidade de destaque de capital social exclusivo, respondendo a matriz de forma unificada pelo capital de ${moneyText(capitalAtual)}.`,
      );
      pushClause(
        'DA CONSOLIDAÇÃO E RATIFICAÇÃO',
        data.consolidarContrato
          ? `Permanecem consolidadas todas as demais cláusulas do Contrato Social da matriz "${razao}", sob administração de ${adminNamesText}.`
          : 'Todas as demais cláusulas do Contrato Social permanecem ratificadas.',
      );
      break;
    }

    case 'cessao_quotas': {
      const retirantes = partners.filter((p) => p.acao === 'retirante');
      const cessionarios = partners.filter((p) => p.acao !== 'retirante');
      const cedentesTxt = retirantes.length
        ? retirantes.map((p) => `${p.nome.trim() || 'Cedente'} (${p.cpf.trim() || 'CPF a informar'})`).join(', ')
        : partners[0]?.nome.trim() || 'Sócio(a) Cedente';
      const cessionariosTxt = cessionarios.length
        ? cessionarios.map((p) => `${p.nome.trim() || 'Cessionário'} (${p.cpf.trim() || 'CPF a informar'})`).join(', ')
        : partners[1]?.nome.trim() || 'Sócio(a) Cessionário(a)';
      const preco = Number(data.valorTotalOuMensal) > 0 ? Number(data.valorTotalOuMensal) : capitalAtual;

      preamble = `Pelo presente Contrato Particular de Cessão e Transferência de Quotas Sociais da empresa "${razao}", CNPJ nº ${cnpj}, sediada em ${endAtual}, figuram como partes os sócios qualificados:\n${partnersQualification}`;

      pushClause(
        'DO OBJETO DA CESSÃO DE QUOTAS',
        `O(A)(s) CEDENTE(S) (${cedentesTxt}) cede(m) e transfere(m), em caráter irrevogável e irretratável, ao(à)(s) CESSIONÁRIO(A)(S) (${cessionariosTxt}) a participação societária estipulada neste instrumento, livre e desembaraçada de quaisquer ônus judiciais ou extrajudiciais.`,
      );
      pushClause(
        'DO PREÇO E FORMA DE PAGAMENTO',
        `Pela cessão total ou parcial das quotas ora transferidas, o(a)(s) CESSIONÁRIO(A)(S) pagará(ão) a quantia global de ${moneyText(preco)}, mediante: ${data.formaPagamentoGeral?.trim() || 'transferência bancária / PIX na data de assinatura'}.`,
      );
      pushClause(
        'DA NOVA COMPOSIÇÃO SOCIETÁRIA',
        `Após a presente cessão, o capital social de ${moneyText(capitalAtual)} passa a ser distribuído na seguinte conformidade:\n${partnerTableText}`,
      );
      pushClause(
        'DA QUITAÇÃO E AVERBAÇÃO NA JUNTA COMERCIAL',
        'Os envolvidos comprometem-se a levar a respectiva alteração contratual a registro perante a Junta Comercial competente, dando plena e irrevogável quitação entre si quanto às quotas cedidas.',
      );
      break;
    }

    case 'acordo_socios': {
      preamble = `Pelo presente Acordo de Sócios relativo à sociedade "${razao}", CNPJ nº ${cnpj}, sediada em ${endAtual}, os sócios signatários, devidamente qualificados abaixo, estabelecem regras vinculantes de governança societária (art. 118 da Lei nº 6.404/76 aplicada subsidiariamente e Código Civil):\n${partnersQualification}`;

      pushClause(
        'DA GOVERNANÇA, QUÓRUM E ADMINISTRAÇÃO',
        `A administração executiva compete a ${adminNamesText}. Operações financeiras relevantes, empréstimos, fianças ou alienação de ativos estratégicos acima de ${moneyText(Number(data.valorTotalOuMensal) || 50000)} dependerão de aprovação conjunta dos sócios representantes de no mínimo 75% (setenta e cinco por cento) do capital social.`,
      );
      pushClause(
        'DO PRÓ-LABORE E DISTRIBUIÇÃO DE RESULTADOS',
        `Os sócios dedicados integralmente à gestão receberão pró-labore mensal (${data.proLaboreValor?.trim() || 'definido em ata'}), sendo os lucros líquidos distribuídos conforme participação societária abaixo:\n${partnerTableText}`,
      );
      pushClause(
        'DO DIREITO DE PREFERÊNCIA E VENDA DE QUOTAS',
        'Nenhum sócio poderá ceder ou onerar suas quotas a terceiros sem antes ofertá-las por escrito aos demais sócios, que terão direito de preferência pelo prazo de 30 (trinta) dias nas mesmas condições propostas.',
      );
      pushClause(
        'DA RETIRADA, APURAÇÃO DE HAVERES E NÃO CONCORRÊNCIA',
        'Na hipótese de retirada, exclusão ou falecimento de qualquer sócio, seus haveres serão apurados com base em balanço especial levantado na data do evento e pagos em até 12 (doze) parcelas mensais, obrigando-se o sócio retirante ao dever de confidencialidade e não concorrência pelo prazo de 24 (vinte e quatro) meses.',
      );
      break;
    }

    case 'prestacao_servicos_contabeis': {
      const prestadoraNome =
        data.prestadoraNome?.trim() || provider.nome || 'ESCRITÓRIO DE CONTABILIDADE CONTRATADO';
      const prestadoraDoc = data.prestadoraDoc?.trim() || provider.cpf || '[CNPJ/CPF a informar]';
      const prestadoraEnd =
        data.prestadoraEndereco?.trim() || provider.endereco || '[Endereço do escritório a informar]';
      const tomadorRep = data.tomadorRepresentante?.trim() || '';
      const tomadorRepCpf = data.tomadorRepresentanteCpf?.trim() || '';
      const honorarios = Number(data.honorariosMensais) > 0 ? Number(data.honorariosMensais) : 650;
      const diaVenc =
        Number(data.diaVencimentoHonorarios) >= 1 && Number(data.diaVencimentoHonorarios) <= 28
          ? Math.round(Number(data.diaVencimentoHonorarios))
          : 10;
      const vigencia =
        data.vigenciaContrato?.trim() ||
        '12 (doze) meses, com renovação automática por iguais períodos';
      const reajuste =
        data.indiceReajuste?.trim() || 'IPCA / IGP-M acumulado nos últimos 12 meses';
      const escopo =
        data.escopoServicosContabeis?.trim() ||
        'Escrituração contábil e fiscal mensal, apuração de tributos, rotinas de departamento pessoal, demonstrações contábeis e entrega das obrigações acessórias aplicáveis.';

      subtitle = `${prestadoraNome} × ${razao}`;

      const contratadaSociosQualif = partners
        .map((p, idx) => {
          const nome = p.nome.trim() || `Sócio(a) ${idx + 1}`;
          const nac = p.nacionalidade?.trim() || 'brasileiro(a)';
          const ec = p.estadoCivil?.trim() || 'maior, capaz';
          const prof = p.profissao?.trim() || 'contador(a)/empresário(a)';
          const cpf = p.cpf.trim() || 'CPF a informar';
          return `${idx + 1}) ${nome.toUpperCase()}, ${nac}, ${ec}, ${prof}, inscrito(a) no CPF sob o nº ${cpf}${p.administrador ? ' (Sócio-Administrador)' : ''}`;
        })
        .join('; ');

      const tomadorRepQualif = tomadorRep
        ? `, neste ato representada por ${tomadorRep.toUpperCase()}${tomadorRepCpf ? `, inscrito(a) no CPF sob o nº ${tomadorRepCpf}` : ''}`
        : '';

      preamble = `Pelo presente Instrumento Particular de Contrato de Prestação de Serviços Contábeis e Assessoria Empresarial, de um lado, como CONTRATADA, "${prestadoraNome.toUpperCase()}", inscrita sob o nº ${prestadoraDoc}, com sede em ${prestadoraEnd}, representada por seu(s) sócio(s): ${contratadaSociosQualif}; e, de outro lado, como TOMADORA DOS SERVIÇOS (CONTRATANTE), "${razao.toUpperCase()}", inscrita no CNPJ/CPF sob o nº ${cnpj}, sediada em ${endAtual}${tomadorRepQualif}; têm entre si justo e contratado o seguinte:`;

      const robustClauses = buildRobustAccountingLegalClauses({
        escopoResumo: escopo,
        valorMensal: honorarios,
        periodicidadeLabel: 'Mensal',
        diaVencimento: diaVenc,
        formaPagamento: data.formaPagamentoGeral?.trim() || 'Boleto bancário / Pix',
        indiceReajusteLabel: reajuste,
        dataContratacaoIso: data.dataDocumento || todayIso(),
        inicioVigenciaIso: data.dataDocumento || todayIso(),
        vigenciaDescricao: vigencia,
        cidadeForo: cidade,
        incluirForoComoClausulaFinal: false,
        clientPartyLabel: 'TOMADORA DOS SERVIÇOS',
      });
      robustClauses.forEach((c) => pushClause(c.titulo, c.conteudo));
      break;
    }

    case 'prestacao_servicos_geral': {
      const outraParte = data.contraparteNome?.trim() || '[EMPRESA PRESTADORA / CONTRATADA]';
      const outraDoc = data.contraparteDoc?.trim() || '[CNPJ/CPF a informar]';
      const outraEnd = data.contraparteEndereco?.trim() || '[Endereço completo a informar]';
      const escopo =
        data.escopoServicosContabeis?.trim() ||
        objeto ||
        'Prestação de serviços técnicos especializados e assessoria operacional conforme demanda contratada.';
      const valor = Number(data.valorTotalOuMensal) > 0 ? Number(data.valorTotalOuMensal) : 2500;
      const diaVenc = Number(data.diaVencimentoHonorarios) || 10;
      const vigencia = data.vigenciaContrato?.trim() || '12 (doze) meses, prorrogável mediante termo aditivo ou renovação automática';
      subtitle = `${razao} × ${outraParte}`;

      preamble = `Pelo presente Contrato Particular de Prestação de Serviços Empresariais, de um lado como CONTRATANTE "${razao.toUpperCase()}", CNPJ/CPF nº ${cnpj}, com sede em ${endAtual}${data.tomadorRepresentante?.trim() ? `, representada por ${data.tomadorRepresentante.trim().toUpperCase()}` : ''}; e de outro lado como CONTRATADA "${outraParte.toUpperCase()}", CNPJ/CPF nº ${outraDoc}, sediada em ${outraEnd}${data.contraparteRepresentante?.trim() ? `, representada por ${data.contraparteRepresentante.trim().toUpperCase()}` : ''}; resolvem celebrar o presente instrumento:`;

      pushClause('DO OBJETO DO CONTRATO', `A CONTRATADA compromete-se a prestar com autonomia técnica e sem vínculo empregatício os seguintes serviços à CONTRATANTE: ${escopo}`);
      pushClause('DO PREÇO, PRAZO DE PAGAMENTO E REAJUSTE', `Pelos serviços pactuados, a CONTRATANTE pagará à CONTRATADA o valor de ${moneyText(valor)}, com vencimento todo dia ${diaVenc}, mediante ${data.formaPagamentoGeral?.trim() || 'transferência bancária / PIX'} contra emissão de nota fiscal ou recibo, reajustável anualmente pelo índice ${data.indiceReajuste?.trim() || 'IPCA'}.`);
      pushClause('DAS RESPONSABILIDADES E INEXISTÊNCIA DE VÍNCULO', 'Ambas as partes são pessoas jurídicas/autônomas independentes, não havendo qualquer vínculo trabalhista, previdenciário ou societário entre a CONTRATANTE e os colaboradores ou prepostos da CONTRATADA.');
      pushClause('DA VIGÊNCIA, RESCISÃO E MULTA', `Este contrato vigorará por ${vigencia}. A rescisão imotivada requer aviso prévio de 30 (trinta) dias. O descumprimento injustificado de obrigações sujeitará a parte infratora à multa compensatória de ${Number(data.multaContratualPercent) || 10}% sobre o saldo remanescente.`);
      break;
    }

    case 'locacao_comercial': {
      const locador = data.contraparteNome?.trim() || '[LOCADOR(A) DO IMÓVEL]';
      const locadorDoc = data.contraparteDoc?.trim() || '[CPF/CNPJ a informar]';
      const locadorEnd = data.contraparteEndereco?.trim() || '[Endereço do locador]';
      const imovelEnd = data.imovelEndereco?.trim() || endAtual;
      const matricula = data.imovelMatricula?.trim() ? `, matrícula nº ${data.imovelMatricula.trim()}` : '';
      const aluguel = Number(data.valorTotalOuMensal) > 0 ? Number(data.valorTotalOuMensal) : 3000;
      const diaVenc = Number(data.diaVencimentoHonorarios) || 10;
      const vigencia = data.vigenciaContrato?.trim() || '36 (trinta e seis) meses';
      subtitle = `${locador} (Locador) × ${razao} (Locatária)`;

      preamble = `Pelo presente Contrato de Locação Comercial (Lei nº 8.245/1991), de um lado como LOCADOR(A) "${locador.toUpperCase()}", inscrito(a) no CPF/CNPJ sob o nº ${locadorDoc}, domiciliado(a) em ${locadorEnd}; e de outro lado como LOCATÁRIA "${razao.toUpperCase()}", CNPJ nº ${cnpj}, sediada em ${endAtual}; celebram este instrumento:`;

      pushClause('DO IMÓVEL OBJETO DA LOCAÇÃO E DESTINAÇÃO', `O(A) LOCADOR(A) dá em locação à LOCATÁRIA o imóvel comercial situado em "${imovelEnd}"${matricula}, destinado exclusivamente ao funcionamento empresarial (${objeto}), vedada a sublocação ou cessão sem prévia autorização escrita.`);
      pushClause('DO PRAZO DE VIGÊNCIA', `O prazo da presente locação é de ${vigencia}, iniciando-se na data da entrega das chaves.`);
      pushClause('DO ALUGUEL MENSAL, ENCARGOS E REAJUSTE', `O aluguel mensal ajustado é de ${moneyText(aluguel)}, com vencimento todo dia ${diaVenc}, pago mediante ${data.formaPagamentoGeral?.trim() || 'PIX / boleto bancário'}, reajustável a cada 12 meses pelo índice ${data.indiceReajuste?.trim() || 'IGP-M / IPCA'}. Caberá à LOCATÁRIA o pagamento de energia, água, condomínio ordinário e IPTU proporcional ao período locado.`);
      pushClause('DA CONSERVAÇÃO E VISTORIA DE DEVOLUÇÃO', `A LOCATÁRIA obriga-se a zelar pela conservação do imóvel, devolvendo-o ao término nas mesmas condições recebidas. A multa por infração contratual ou rescisão antecipada fica fixada em ${Number(data.multaContratualPercent) || 10}% ou equivalente a 3 (três) aluguéis vigentes proporcionais ao prazo restante.`);
      break;
    }

    case 'parceria_comercial': {
      const parceiro = data.contraparteNome?.trim() || '[EMPRESA PARCEIRA]';
      const parceiroDoc = data.contraparteDoc?.trim() || '[CNPJ/CPF a informar]';
      const parceiroEnd = data.contraparteEndereco?.trim() || '[Endereço da parceira]';
      const escopo =
        data.escopoServicosContabeis?.trim() ||
        'Cooperação comercial estratégica, prospecção conjunta de clientes, indicação recíproca de negócios e suporte operacional.';
      const comissao = Number(data.valorTotalOuMensal) > 0 ? Number(data.valorTotalOuMensal) : 1000;
      subtitle = `${razao} ↔ ${parceiro}`;

      preamble = `Pelo presente Contrato de Parceria Comercial, as empresas "${razao.toUpperCase()}" (CNPJ ${cnpj}, sede em ${endAtual}) e "${parceiro.toUpperCase()}" (CNPJ/CPF ${parceiroDoc}, sede em ${parceiroEnd}) firmam parceria estratégica nos seguintes termos:`;

      pushClause('DO OBJETO DA PARCERIA', escopo);
      pushClause('DO COMISSIONAMENTO E REMUNERAÇÃO', `A título de remuneração ou repasse pelos negócios efetivamente concretizados, observar-se-á o valor de referência / repasse pactuado de ${moneyText(comissao)} ou percentual acordado em anexo comercial, liquidado mediante ${data.formaPagamentoGeral?.trim() || 'transferência/PIX'} após o recebimento efetivo do cliente final.`);
      pushClause('DA AUTONOMIA, MARCA E CONFIDENCIALIDADE', 'Cada empresa manterá integral autonomia administrativa, fiscal e trabalhista, comprometendo-se ao sigilo sobre listas de clientes, propostas comerciais e dados protegidos pela LGPD.');
      pushClause('DA VIGÊNCIA E RESCISÃO', `Vigorará por ${data.vigenciaContrato?.trim() || 'prazo indeterminado'}, podendo ser rescindido por qualquer das partes mediante notificação escrita com antecedência mínima de 30 (trinta) dias.`);
      break;
    }

    case 'confissao_divida': {
      const credor = data.contraparteNome?.trim() || '[CREDOR(A)]';
      const credorDoc = data.contraparteDoc?.trim() || '[CPF/CNPJ do credor]';
      const credorEnd = data.contraparteEndereco?.trim() || '[Endereço do credor]';
      const totalDivida = Number(data.valorTotalOuMensal) > 0 ? Number(data.valorTotalOuMensal) : 5000;
      const parcelas = Math.max(1, Math.round(Number(data.quantidadeParcelas) || 6));
      const valorParcela = totalDivida / parcelas;
      const diaVenc = Number(data.diaVencimentoHonorarios) || 10;
      subtitle = `Devedora: ${razao} · Credor(a): ${credor}`;

      preamble = `Pelo presente Instrumento Particular de Confissão de Dívida e Parcelamento (Título Executivo Extrajudicial — art. 784, inciso III, do CPC), "${razao.toUpperCase()}", CNPJ/CPF nº ${cnpj}, sediada em ${endAtual}, na qualidade de DEVEDORA, reconhece e confessa dever líquido, certo e exigível a "${credor.toUpperCase()}", CNPJ/CPF nº ${credorDoc}, domiciliado(a) em ${credorEnd}, na qualidade de CREDOR(A):`;

      pushClause('DO RECONHECIMENTO DO DÉBITO', `A DEVEDORA reconhece de forma irrevogável e irretratável ser devedora da importância total de ${moneyText(totalDivida)}, oriunda de: ${data.escopoServicosContabeis?.trim() || 'serviços prestados / acerto financeiro entre as partes'}.`);
      pushClause('DA FORMA DE PARCELAMENTO E VENCIMENTOS', `O débito confessado será quitado em ${parcelas} parcela(s) mensais e consecutivas no valor de ${moneyText(valorParcela)} cada uma, vencendo todo dia ${diaVenc}, mediante ${data.formaPagamentoGeral?.trim() || 'transferência bancária / PIX'}.`);
      pushClause('DO VENCIMENTO ANTECIPADO E ENCARGOS DE MORA', `O atraso superior a 10 (dez) dias no pagamento de qualquer parcela acarretará o vencimento antecipado da totalidade do saldo devedor remanescente, acrescido de multa moratória de ${Number(data.multaContratualPercent) || 10}%, juros de 1% ao mês e correção monetária pelo ${data.indiceReajuste?.trim() || 'IPCA'}.`);
      break;
    }

    case 'nda_confidencialidade': {
      const receptor = data.contraparteNome?.trim() || '[PARTE RECEPTORA]';
      const receptorDoc = data.contraparteDoc?.trim() || '[CNPJ/CPF]';
      const receptorEnd = data.contraparteEndereco?.trim() || '[Endereço da parte receptora]';
      const anosSigilo = Math.max(1, Math.round(Number(data.prazoSigiloAnos) || 5));
      subtitle = `${razao} ↔ ${receptor}`;

      preamble = `Pelo presente Acordo de Confidencialidade, Sigilo e Proteção de Dados (NDA), "${razao.toUpperCase()}" (CNPJ ${cnpj}, sede em ${endAtual}) e "${receptor.toUpperCase()}" (CNPJ/CPF ${receptorDoc}, sede em ${receptorEnd}) estabelecem compromisso mútuo de confidencialidade:`;

      pushClause('DAS INFORMAÇÕES CONFIDENCIAIS', `Considera-se informação confidencial todo dado técnico, contábil, financeiro, fiscal, comercial, estratégia de negócio, cadastro de clientes, software, senha ou documento compartilhado para fins de: ${data.escopoServicosContabeis?.trim() || objeto}.`);
      pushClause('DO DEVER DE SIGILO E PROTEÇÃO DE DADOS (LGPD)', 'A parte receptora obriga-se a utilizar as informações exclusivamente para a finalidade autorizada, não divulgando a terceiros sem consentimento expresso e adotando medidas de segurança compatíveis com a Lei nº 13.709/2018 (LGPD).');
      pushClause('DO PRAZO DE VIGÊNCIA DO SIGILO E PENALIDADES', `A obrigação de confidencialidade permanecerá vigente durante toda a relação entre as partes e subsistirá pelo prazo adicional de ${anosSigilo} (${anosSigilo === 1 ? 'um ano' : `${anosSigilo} anos`}) após o encerramento. A violação comprovada sujeitará o infrator à reparação integral de perdas e danos.`);
      break;
    }

    case 'procuracao_empresarial': {
      const outorgado = data.contraparteNome?.trim() || '[NOME DO PROCURADOR OUTORGADO]';
      const outorgadoDoc = data.contraparteDoc?.trim() || '[CPF/OAB/CRC a informar]';
      const outorgadoEnd = data.contraparteEndereco?.trim() || '[Endereço completo do outorgado]';
      const poderes =
        data.poderesProcuracao?.trim() ||
        'Representar a outorgante perante repartições públicas, Receita Federal, Juntas Comerciais, Prefeituras e bancos, assinando requerimentos e acompanhando processos.';
      const validade = data.validadeProcuracao?.trim() || '12 (doze) meses a contar da data de assinatura';
      subtitle = `Outorgante: ${razao} → Outorgado: ${outorgado}`;

      preamble = `OUTORGANTE: "${razao.toUpperCase()}", pessoa jurídica de direito privado inscrita no CNPJ sob o nº ${cnpj}, sediada em ${endAtual}, neste ato representada por seu(s) administrador(es): ${adminNamesText}.\nOUTORGADO(A): "${outorgado.toUpperCase()}", inscrito(a) no documento nº ${outorgadoDoc}, com endereço em ${outorgadoEnd}.`;

      pushClause('DOS PODERES OUTORGADOS', `Pelo presente instrumento particular de procuração, a OUTORGANTE nomeia e constitui o(a) OUTORGADO(A) seu(sua) bastante procurador(a), conferindo-lhe poderes específicos para: ${poderes}`);
      pushClause('DA VEDAÇÃO DE SUBSTABELECIMENTO E PRAZO DE VALIDADE', `Esta procuração é válida pelo prazo de ${validade}, sendo vedado o substabelecimento sem expressa autorização escrita da OUTORGANTE.`);
      break;
    }
  }

  if (data.observacoesAdicionais.trim()) {
    pushClause('DISPOSIÇÕES ADICIONAIS E CONDIÇÕES ESPECÍFICAS', data.observacoesAdicionais.trim());
  }

  clauses.push({
    numero: 'FORO E DISPOSIÇÕES FINAIS',
    titulo: 'ELEIÇÃO DE FORO',
    conteudo: `Fica eleito o foro da Comarca de ${cidade} para dirimir quaisquer dúvidas ou controvérsias oriundas deste instrumento particular, com renúncia expressa a qualquer outro, por mais privilegiado que seja.`,
  });

  const closing =
    data.template === 'procuracao_empresarial'
      ? 'E, para que produza seus jurídicos e legais efeitos, firma a OUTORGANTE o presente instrumento.'
      : data.template === 'confissao_divida'
        ? 'E, por estarem assim justos e contratados, assinam o presente instrumento em vias de igual teor e forma, na presença das 02 (duas) testemunhas abaixo identificadas para fins de eficácia de título executivo extrajudicial em via física (art. 784, inciso III, do CPC), dispensadas quando firmado por assinatura eletrônica com verificação de integridade (art. 784, § 4º, do CPC).'
        : 'E, por estarem assim justos e contratados, firmam o presente instrumento em vias de igual teor e forma, para que produza todos os seus efeitos jurídicos e legais.';
  const cityAndDate = `${cidade}, ${dateExtended(data.dataDocumento || todayIso())}.`;

  const signatures: Array<{ nome: string; sub: string }> = [];
  if (data.template === 'transformacao_ltda_ei') {
    const tNome = data.titularNome.trim() || partners[0]?.nome.trim() || 'Empresário Titular';
    const tCpf = data.titularCpf.trim() || partners[0]?.cpf.trim() || '';
    signatures.push({
      nome: tNome.toUpperCase(),
      sub: `Titular / Empresário Individual${tCpf ? ` · CPF ${tCpf}` : ''}`,
    });
  } else if (data.template === 'prestacao_servicos_contabeis') {
    partners.forEach((p, idx) => {
      signatures.push({
        nome: (p.nome.trim() || `SÓCIO(A) ${idx + 1}`).toUpperCase(),
        sub: `Sócio(a)${p.administrador ? ' Administrador(a)' : ''} · Contratada${p.cpf.trim() ? ` · CPF ${p.cpf.trim()}` : ''}`,
      });
    });
    const tomadorNomeAss = data.tomadorRepresentante?.trim() || razao;
    const tomadorDocAss = data.tomadorRepresentanteCpf?.trim()
      ? `CPF ${data.tomadorRepresentanteCpf.trim()}`
      : cnpj && cnpj !== '[CNPJ a informar]'
        ? `CNPJ ${cnpj}`
        : '';
    signatures.push({
      nome: tomadorNomeAss.toUpperCase(),
      sub: `Tomador dos Serviços (Contratante)${data.tomadorRepresentante?.trim() && razao ? ` · ${razao}` : ''}${tomadorDocAss ? ` · ${tomadorDocAss}` : ''}`,
    });
  } else if (
    data.template === 'prestacao_servicos_geral' ||
    data.template === 'locacao_comercial' ||
    data.template === 'parceria_comercial' ||
    data.template === 'confissao_divida' ||
    data.template === 'nda_confidencialidade'
  ) {
    const firstPartyRole =
      data.template === 'locacao_comercial'
        ? 'Locatária'
        : data.template === 'confissao_divida'
          ? 'Devedora'
          : data.template === 'parceria_comercial' || data.template === 'nda_confidencialidade'
            ? 'Parte 1'
            : 'Contratante';
    const secondPartyRole =
      data.template === 'locacao_comercial'
        ? 'Locador(a)'
        : data.template === 'confissao_divida'
          ? 'Credor(a)'
          : data.template === 'parceria_comercial'
            ? 'Empresa Parceira'
            : data.template === 'nda_confidencialidade'
              ? 'Parte Receptora'
              : 'Contratada';

    signatures.push({
      nome: (data.tomadorRepresentante?.trim() || razao).toUpperCase(),
      sub: `${firstPartyRole}${data.tomadorRepresentante?.trim() && razao ? ` · ${razao}` : ''}${cnpj && cnpj !== '[CNPJ a informar]' ? ` · CNPJ ${cnpj}` : ''}`,
    });
    signatures.push({
      nome: (
        data.contraparteRepresentante?.trim() ||
        data.contraparteNome?.trim() ||
        `${secondPartyRole.toUpperCase()}`
      ).toUpperCase(),
      sub: `${secondPartyRole}${data.contraparteRepresentante?.trim() && data.contraparteNome?.trim() ? ` · ${data.contraparteNome.trim()}` : ''}${data.contraparteDoc?.trim() ? ` · ${data.contraparteDoc.trim()}` : ''}`,
    });

    // Art. 784, inciso III, do CPC: Confissão de Dívida em via física exige 2 testemunhas
    // para constituir Título Executivo Extrajudicial (dispensadas em via eletrônica pelo § 4º).
    if (data.template === 'confissao_divida') {
      signatures.push(
        {
          nome: 'TESTEMUNHA 1',
          sub: 'Nome completo e CPF · Exigida em via física (art. 784, III, CPC)',
        },
        {
          nome: 'TESTEMUNHA 2',
          sub: 'Nome completo e CPF · Exigida em via física (art. 784, III, CPC)',
        },
      );
    }
  } else if (data.template === 'procuracao_empresarial') {
    signatures.push({
      nome: razao.toUpperCase(),
      sub: `Outorgante · Rep.: ${adminNamesText}${cnpj && cnpj !== '[CNPJ a informar]' ? ` · CNPJ ${cnpj}` : ''}`,
    });
  } else {
    partners.forEach((p, idx) => {
      signatures.push({
        nome: (p.nome.trim() || `SÓCIO(A) ${idx + 1}`).toUpperCase(),
        sub: `${p.administrador ? 'Sócio-Administrador' : p.acao === 'retirante' ? 'Sócio Cedente/Retirante' : 'Sócio(a)'}${p.cpf.trim() ? ` · CPF ${p.cpf.trim()}` : ''}`,
      });
    });
  }

  const fullText = [
    `CONTRATO Nº ${numeroContrato} — ${legalTitle}`,
    `Partes / Empresa: ${subtitle}`,
    '',
    preamble,
    '',
    ...clauses.map((c) => `${c.numero} — ${c.titulo}\n${c.conteudo}`),
    '',
    closing,
    '',
    cityAndDate,
    '',
    ...signatures.map((s) => `________________________________________\n${s.nome}\n${s.sub}`),
  ].join('\n');

  return {
    meta,
    numeroContrato,
    legalTitle,
    subtitle,
    preamble,
    clauses,
    closing,
    cityAndDate,
    signatures,
    fullText,
  };
};
