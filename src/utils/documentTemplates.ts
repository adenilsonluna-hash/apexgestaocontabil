import {
  BusinessNicheId,
  Client,
  ClientRadarConfig,
  ClientRadarCuratedItem,
  PixKeyType,
  ProviderConfig,
  RadarNicheDefinition,
} from '../types/apex';
import { formatBrPhone, formatCnpj, formatCpf } from './brDocuments';
import { resolveRadarNiches } from './radarNiches';

export type { BusinessNicheId };

export interface BusinessNicheOption {
  id: BusinessNicheId;
  label: string;
  shortLabel?: string;
  keywords: string[];
}

export const RADAR_NICHE_SHORT_LABELS: Record<BusinessNicheId, string> = {
  contabilidade: 'Contabilidade',
  comercio: 'Comércio & Varejo',
  saude: 'Saúde & Clínicas',
  tecnologia: 'Tecnologia & TI',
  construcao: 'Construção Civil',
  alimentacao: 'Alimentação',
  transporte: 'Transporte & Logística',
  educacao: 'Educação',
  agronegocio: 'Agronegócio',
  servicos_gerais: 'Serviços Gerais',
};

export const PIX_NATURE_ORDER: PixKeyType[] = [
  'cnpj',
  'cpf',
  'celular',
  'aleatoria',
  'email',
];

export interface ReceiptDescriptionTemplate {
  id: string;
  label: string;
  text: string;
}

export interface QuoteDescriptionTemplate {
  id: string;
  label: string;
  titulo: string;
  itens: Array<{
    descricao: string;
    quantidade: number;
    valorUnitario: number;
  }>;
}

export const BUSINESS_NICHES: BusinessNicheOption[] = [
  {
    id: 'contabilidade',
    label: 'Contabilidade e Assessoria Empresarial',
    keywords: [
      'contab',
      'contabil',
      'auditoria',
      'fiscal',
      'tributar',
      'escritorio',
      'pericia',
      'assessoria empresarial',
      '6920',
    ],
  },
  {
    id: 'comercio',
    label: 'Comércio, Varejo e Atacado',
    keywords: [
      'comercio',
      'varej',
      'atacad',
      'loja',
      'supermercado',
      'mercado',
      'boutique',
      'magazine',
      'distribuidora',
      'auto pecas',
      'autopecas',
      'papelaria',
      '47',
      '46',
    ],
  },
  {
    id: 'saude',
    label: 'Saúde, Clínicas e Odontologia',
    keywords: [
      'clinica',
      'medic',
      'odonto',
      'dent',
      'saude',
      'hospital',
      'laboratorio',
      'fisioterap',
      'psicolog',
      'farmacia',
      'estetica',
      'veterin',
      '86',
    ],
  },
  {
    id: 'tecnologia',
    label: 'Tecnologia, Software e TI',
    keywords: [
      'tecnolog',
      'software',
      'sistemas',
      'informatica',
      'digital',
      'tech',
      'ti ',
      'desenvolvimento',
      'suporte tecnico',
      'telecom',
      'internet',
      '620',
      '631',
    ],
  },
  {
    id: 'construcao',
    label: 'Construção Civil e Engenharia',
    keywords: [
      'constru',
      'engenharia',
      'arquitetura',
      'obra',
      'reforma',
      'incorporadora',
      'imobiliaria',
      'empreiteira',
      'instalacao eletrica',
      'hidraulica',
      '41',
      '42',
      '43',
    ],
  },
  {
    id: 'alimentacao',
    label: 'Alimentação, Restaurantes e Eventos',
    keywords: [
      'restaurante',
      'lanchonete',
      'padaria',
      'confeitaria',
      'cafeteria',
      'buffet',
      'aliment',
      'hamburguer',
      'pizzaria',
      'bar ',
      'gastronomia',
      '561',
      '562',
    ],
  },
  {
    id: 'transporte',
    label: 'Transporte, Logística e Fretes',
    keywords: [
      'transport',
      'logistica',
      'frete',
      'carga',
      'mudanca',
      'entrega',
      'motoboy',
      'armazem',
      'frota',
      '493',
      '521',
    ],
  },
  {
    id: 'educacao',
    label: 'Educação, Cursos e Treinamentos',
    keywords: [
      'escola',
      'educa',
      'curso',
      'ensino',
      'treinamento',
      'faculdade',
      'instituto',
      'idiomas',
      'mentoria',
      'palestra',
      '85',
    ],
  },
  {
    id: 'agronegocio',
    label: 'Agronegócio e Produção Rural',
    keywords: [
      'agro',
      'fazenda',
      'rural',
      'pecuaria',
      'agricultura',
      'insumos',
      'cooperativa',
      'graos',
      'florestal',
      '01',
    ],
  },
  {
    id: 'servicos_gerais',
    label: 'Serviços Gerais e Consultoria',
    keywords: [
      'servico',
      'consultoria',
      'manutencao',
      'limpeza',
      'seguranca',
      'marketing',
      'agencia',
      'advocacia',
      'juridico',
      'oficina',
    ],
  },
];

const normalizeText = (raw?: string): string =>
  String(raw || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim();

export function detectCompanyNiche(
  company?: Pick<Client, 'nome' | 'cnae' | 'obs' | 'naturezaJuridica' | 'isSelfOffice'> | null,
  fallback: BusinessNicheId = 'contabilidade',
): BusinessNicheId {
  if (!company) return fallback;
  if (company.isSelfOffice) return 'contabilidade';

  const haystack = [
    company.cnae || '',
    company.nome || '',
    company.obs || '',
    company.naturezaJuridica || '',
  ]
    .map(normalizeText)
    .join(' ');

  if (!haystack.trim()) return fallback;

  for (const niche of BUSINESS_NICHES) {
    if (niche.id === 'servicos_gerais') continue;
    for (const kw of niche.keywords) {
      if (kw.length <= 3 && /^\d+$/.test(kw)) {
        const cnaeDigits = String(company.cnae || '').replace(/\D/g, '');
        if (cnaeDigits.startsWith(kw)) return niche.id;
      } else if (haystack.includes(kw)) {
        return niche.id;
      }
    }
  }

  return fallback;
}

export function getReceiptDescriptionTemplates(
  niche: BusinessNicheId,
  opts?: { companyName?: string; competencia?: string },
): ReceiptDescriptionTemplate[] {
  const compLabel = opts?.competencia
    ? ` — competência ${opts.competencia.split('-').reverse().join('/')}`
    : '';
  const companyTag = opts?.companyName ? ` (${opts.companyName})` : '';

  const map: Record<BusinessNicheId, ReceiptDescriptionTemplate[]> = {
    contabilidade: [
      {
        id: 'cont_honorarios',
        label: 'Honorários contábeis mensais',
        text: `Honorários de assessoria contábil, fiscal e departamento pessoal${compLabel}`,
      },
      {
        id: 'cont_abertura',
        label: 'Abertura / alteração contratual',
        text: `Honorários de constituição, alteração contratual e regularização empresarial${companyTag}`,
      },
      {
        id: 'cont_irpf',
        label: 'Declaração IRPF / IRPJ',
        text: `Elaboração, conferência e transmissão de Declaração de Imposto de Renda${compLabel}`,
      },
      {
        id: 'cont_bpo',
        label: 'BPO Financeiro e consultoria',
        text: `Serviços de BPO financeiro, conciliação bancária e consultoria tributária${compLabel}`,
      },
    ],
    comercio: [
      {
        id: 'com_venda',
        label: 'Venda de mercadorias',
        text: `Aquisição de mercadorias e produtos comerciais conforme pedido${companyTag}`,
      },
      {
        id: 'com_sinal',
        label: 'Sinal / entrada de pedido',
        text: `Valor referente a sinal/entrada para reserva e faturamento de mercadorias${companyTag}`,
      },
      {
        id: 'com_parcela',
        label: 'Quitação de parcela / venda',
        text: `Quitação de parcela referente à compra de produtos comerciais${compLabel}`,
      },
      {
        id: 'com_entrega',
        label: 'Fornecimento com entrega',
        text: `Fornecimento de produtos comerciais com frete e entrega inclusos${companyTag}`,
      },
    ],
    saude: [
      {
        id: 'sau_consulta',
        label: 'Consulta / atendimento clínico',
        text: `Atendimento clínico especializado e consulta profissional realizada${compLabel}`,
      },
      {
        id: 'sau_procedimento',
        label: 'Procedimento / tratamento',
        text: `Realização de procedimento clínico/odontológico conforme plano de tratamento${companyTag}`,
      },
      {
        id: 'sau_exame',
        label: 'Exames e laudos',
        text: `Realização de exames diagnósticos e emissão de laudo técnico${compLabel}`,
      },
      {
        id: 'sau_mensalidade',
        label: 'Acompanhamento mensal',
        text: `Sessões de acompanhamento terapêutico / plano de cuidados mensais${compLabel}`,
      },
    ],
    tecnologia: [
      {
        id: 'ti_licenca',
        label: 'Assinatura / licença de software',
        text: `Licenciamento mensal de software, hospedagem em nuvem e suporte técnico${compLabel}`,
      },
      {
        id: 'ti_dev',
        label: 'Desenvolvimento de sistema',
        text: `Desenvolvimento, implantação e customização de sistema / aplicativo web${companyTag}`,
      },
      {
        id: 'ti_suporte',
        label: 'Manutenção e suporte de TI',
        text: `Serviços de manutenção preventiva, redes, backup e suporte de TI${compLabel}`,
      },
      {
        id: 'ti_consultoria',
        label: 'Consultoria digital / automação',
        text: `Consultoria em transformação digital, integrações e automação de processos${companyTag}`,
      },
    ],
    construcao: [
      {
        id: 'con_medicao',
        label: 'Medição de obra / etapa',
        text: `Execução de serviços de construção civil conforme medição da etapa contratada${compLabel}`,
      },
      {
        id: 'con_reforma',
        label: 'Reforma e acabamento',
        text: `Serviços de reforma predial, pintura, revestimento e acabamento geral${companyTag}`,
      },
      {
        id: 'con_projeto',
        label: 'Projeto técnico / ART',
        text: `Elaboração de projeto arquitetônico/estrutural e emissão de ART/RRT${companyTag}`,
      },
      {
        id: 'con_instalacao',
        label: 'Instalações elétricas / hidráulicas',
        text: `Execução e manutenção de instalações elétricas e hidráulicas prediais${companyTag}`,
      },
    ],
    alimentacao: [
      {
        id: 'ali_buffet',
        label: 'Buffet e alimentação para eventos',
        text: `Fornecimento de serviço de buffet, alimentação e bebidas para evento corporativo${companyTag}`,
      },
      {
        id: 'ali_refeicoes',
        label: 'Fornecimento de refeições',
        text: `Fornecimento de refeições empresariais / marmitex conforme consumo${compLabel}`,
      },
      {
        id: 'ali_encomenda',
        label: 'Encomenda de produtos artesanais',
        text: `Produção e entrega de encomenda de panificação, confeitaria e coffee break${companyTag}`,
      },
    ],
    transporte: [
      {
        id: 'tra_frete',
        label: 'Frete e transporte de cargas',
        text: `Prestação de serviços de transporte rodoviário de cargas e entrega porta a porta${companyTag}`,
      },
      {
        id: 'tra_mensal',
        label: 'Logística e entregas mensais',
        text: `Serviços logísticos de coleta, roteirização e entregas dedicadas${compLabel}`,
      },
      {
        id: 'tra_mudanca',
        label: 'Mudança comercial / residencial',
        text: `Serviço completo de mudança com embalagem, carregamento e transporte${companyTag}`,
      },
    ],
    educacao: [
      {
        id: 'edu_mensalidade',
        label: 'Mensalidade escolar / curso',
        text: `Mensalidade referente a curso de capacitação e acompanhamento pedagógico${compLabel}`,
      },
      {
        id: 'edu_treinamento',
        label: 'Treinamento in-company',
        text: `Realização de treinamento corporativo, workshop e material didático${companyTag}`,
      },
      {
        id: 'edu_mentoria',
        label: 'Mentoria / consultoria educacional',
        text: `Sessões de mentoria técnica e formação profissional personalizada${compLabel}`,
      },
    ],
    agronegocio: [
      {
        id: 'agro_insumos',
        label: 'Fornecimento de insumos agrícolas',
        text: `Fornecimento de insumos agrícolas, sementes e nutrição vegetal/animal${companyTag}`,
      },
      {
        id: 'agro_assistencia',
        label: 'Assistência técnica agronômica',
        text: `Prestação de assistência técnica agronômica, manejo e laudo de safra${compLabel}`,
      },
      {
        id: 'agro_maquinario',
        label: 'Serviço de mecanização / colheita',
        text: `Serviços de preparo de solo, plantio e colheita mecanizada${companyTag}`,
      },
    ],
    servicos_gerais: [
      {
        id: 'srv_prestacao',
        label: 'Prestação de serviços profissionais',
        text: `Prestação de serviços profissionais especializados conforme escopo acordado${compLabel}`,
      },
      {
        id: 'srv_manutencao',
        label: 'Manutenção preventiva / corretiva',
        text: `Execução de serviços técnicos de manutenção preventiva e corretiva${companyTag}`,
      },
      {
        id: 'srv_consultoria',
        label: 'Consultoria estratégica',
        text: `Consultoria técnica especializada e entrega de relatório de diagnóstico${compLabel}`,
      },
      {
        id: 'srv_marketing',
        label: 'Gestão de marketing e mídia',
        text: `Serviços mensais de marketing digital, gestão de redes e campanhas${compLabel}`,
      },
    ],
  };

  return map[niche] || map.servicos_gerais;
}

export function getQuoteDescriptionTemplates(
  niche: BusinessNicheId,
  companyName?: string,
): QuoteDescriptionTemplate[] {
  const suffix = companyName ? ` — ${companyName}` : '';

  const map: Record<BusinessNicheId, QuoteDescriptionTemplate[]> = {
    contabilidade: [
      {
        id: 'q_cont_mensal',
        label: 'Pacote Contabilidade Completa',
        titulo: `Proposta de Assessoria Contábil, Fiscal e DP${suffix}`,
        itens: [
          { descricao: 'Escrituração contábil e apuração fiscal mensal', quantidade: 1, valorUnitario: 950 },
          { descricao: 'Gestão de folha de pagamento e obrigações trabalhistas (eSocial)', quantidade: 1, valorUnitario: 350 },
        ],
      },
      {
        id: 'q_cont_abertura',
        label: 'Abertura / Legalização de Empresa',
        titulo: `Constituição Societária e Regularização Empresarial${suffix}`,
        itens: [
          { descricao: 'Elaboração de Contrato Social e registro na Junta Comercial / CNPJ', quantidade: 1, valorUnitario: 1200 },
          { descricao: 'Inscrição Municipal/Estadual e liberação de alvará', quantidade: 1, valorUnitario: 450 },
        ],
      },
      {
        id: 'q_cont_diagnostico',
        label: 'Planejamento Tributário',
        titulo: `Estudo de Planejamento Tributário e Revisão Fiscal${suffix}`,
        itens: [
          { descricao: 'Diagnóstico tributário comparativo (Simples, Presumido e Real)', quantidade: 1, valorUnitario: 1800 },
        ],
      },
    ],
    comercio: [
      {
        id: 'q_com_lote',
        label: 'Fornecimento de Produtos / Lote',
        titulo: `Orçamento de Fornecimento Comercial de Mercadorias${suffix}`,
        itens: [
          { descricao: 'Lote principal de mercadorias conforme especificação', quantidade: 10, valorUnitario: 120 },
          { descricao: 'Embalagem, conferência e logística de entrega', quantidade: 1, valorUnitario: 150 },
        ],
      },
      {
        id: 'q_com_reposicao',
        label: 'Reposição Mensal de Estoque',
        titulo: `Proposta de Abastecimento Recorrente de Estoque${suffix}`,
        itens: [
          { descricao: 'Fornecimento programado de itens de giro mensal', quantidade: 1, valorUnitario: 2400 },
        ],
      },
    ],
    saude: [
      {
        id: 'q_sau_tratamento',
        label: 'Plano de Tratamento Clínico',
        titulo: `Orçamento de Avaliação e Plano de Tratamento${suffix}`,
        itens: [
          { descricao: 'Avaliação clínica completa e planejamento terapêutico', quantidade: 1, valorUnitario: 280 },
          { descricao: 'Sessões / procedimentos clínicos especializados', quantidade: 4, valorUnitario: 220 },
        ],
      },
      {
        id: 'q_sau_ocupacional',
        label: 'Saúde Ocupacional (PCMSO/ASO)',
        titulo: `Proposta de Exames Ocupacionais e Programas de Saúde${suffix}`,
        itens: [
          { descricao: 'Emissão de ASO (Admissional / Periódico) e exames complementares', quantidade: 5, valorUnitario: 95 },
          { descricao: 'Elaboração / atualização anual de PGR e PCMSO', quantidade: 1, valorUnitario: 850 },
        ],
      },
    ],
    tecnologia: [
      {
        id: 'q_ti_sistema',
        label: 'Implantação de Sistema Web / App',
        titulo: `Proposta de Desenvolvimento e Implantação de Sistema${suffix}`,
        itens: [
          { descricao: 'Levantamento de requisitos, prototipação e desenvolvimento', quantidade: 1, valorUnitario: 3800 },
          { descricao: 'Implantação em nuvem, treinamento e suporte inicial (30 dias)', quantidade: 1, valorUnitario: 900 },
        ],
      },
      {
        id: 'q_ti_suporte',
        label: 'Contrato Mensal de Suporte TI',
        titulo: `Proposta de Suporte Técnico, Redes e Backup em Nuvem${suffix}`,
        itens: [
          { descricao: 'Suporte técnico remoto e presencial para estações e servidores', quantidade: 1, valorUnitario: 1100 },
          { descricao: 'Monitoramento de segurança e rotina de backup automático', quantidade: 1, valorUnitario: 350 },
        ],
      },
    ],
    construcao: [
      {
        id: 'q_con_reforma',
        label: 'Reforma Comercial / Predial',
        titulo: `Orçamento de Reforma e Adequação de Espaço${suffix}`,
        itens: [
          { descricao: 'Mão de obra especializada de alvenaria, piso e pintura', quantidade: 1, valorUnitario: 4200 },
          { descricao: 'Adequação elétrica, iluminação e acabamento final', quantidade: 1, valorUnitario: 1650 },
        ],
      },
      {
        id: 'q_con_projeto',
        label: 'Projeto de Engenharia + ART',
        titulo: `Proposta de Projeto Técnico e Acompanhamento de Obra${suffix}`,
        itens: [
          { descricao: 'Elaboração de projeto técnico executivo e memorial descritivo', quantidade: 1, valorUnitario: 2600 },
          { descricao: 'Emissão de ART/RRT e visitas técnicas de fiscalização', quantidade: 1, valorUnitario: 850 },
        ],
      },
    ],
    alimentacao: [
      {
        id: 'q_ali_evento',
        label: 'Buffet / Coffee Break Corporativo',
        titulo: `Orçamento de Serviço de Buffet e Coffee Break${suffix}`,
        itens: [
          { descricao: 'Cardápio completo de salgados, doces e bebidas (por pessoa)', quantidade: 40, valorUnitario: 58 },
          { descricao: 'Equipe de atendimento, louças e montagem no local', quantidade: 1, valorUnitario: 600 },
        ],
      },
      {
        id: 'q_ali_mensal',
        label: 'Fornecimento de Refeições',
        titulo: `Proposta de Fornecimento Corporativo de Refeições${suffix}`,
        itens: [
          { descricao: 'Refeição completa balanceada com entrega diária', quantidade: 100, valorUnitario: 24 },
        ],
      },
    ],
    transporte: [
      {
        id: 'q_tra_frete',
        label: 'Frete Dedicado / Logística',
        titulo: `Orçamento de Transporte de Cargas e Logística${suffix}`,
        itens: [
          { descricao: 'Frete rodoviário dedicado com rastreamento e seguro de carga', quantidade: 1, valorUnitario: 1450 },
          { descricao: 'Taxa de coleta, descarga e conferência de volumes', quantidade: 1, valorUnitario: 250 },
        ],
      },
    ],
    educacao: [
      {
        id: 'q_edu_workshop',
        label: 'Treinamento Corporativo',
        titulo: `Proposta de Capacitação e Treinamento de Equipe${suffix}`,
        itens: [
          { descricao: 'Ministração de treinamento técnico (carga horária 8h) + certificação', quantidade: 1, valorUnitario: 2200 },
          { descricao: 'Apostila digital e material prático de apoio', quantidade: 1, valorUnitario: 400 },
        ],
      },
    ],
    agronegocio: [
      {
        id: 'q_agro_assist',
        label: 'Consultoria Agronômica / Safra',
        titulo: `Proposta de Assistência Técnica Agronômica e Manejo${suffix}`,
        itens: [
          { descricao: 'Visitas técnicas de acompanhamento de lavoura e recomendação de manejo', quantidade: 2, valorUnitario: 1100 },
          { descricao: 'Análise de solo e relatório técnico de produtividade', quantidade: 1, valorUnitario: 650 },
        ],
      },
    ],
    servicos_gerais: [
      {
        id: 'q_srv_padrao',
        label: 'Prestação de Serviços Especializados',
        titulo: `Proposta Comercial de Prestação de Serviços${suffix}`,
        itens: [
          { descricao: 'Execução de serviços técnicos conforme escopo especificado', quantidade: 1, valorUnitario: 1500 },
          { descricao: 'Relatório de entrega e suporte pós-implantação', quantidade: 1, valorUnitario: 350 },
        ],
      },
      {
        id: 'q_srv_manutencao',
        label: 'Contrato de Manutenção Mensal',
        titulo: `Proposta de Manutenção Preventiva e Corretiva${suffix}`,
        itens: [
          { descricao: 'Atendimento mensal preventivo com checklist técnico', quantidade: 1, valorUnitario: 890 },
        ],
      },
    ],
  };

  return map[niche] || map.servicos_gerais;
}

// ============================================================================
// CONFIGURABLE PAYMENT METHODS & PIX KEY RESOLUTION
// ============================================================================

export const DEFAULT_CONFIGURABLE_PAYMENT_METHODS: string[] = [
  'Pix',
  'Boleto',
  'Transferência',
  'Cartão de Crédito',
  'Cartão de Débito',
  'Dinheiro',
  'Cheque',
];

export interface PixKeyTypeOption {
  id: PixKeyType;
  label: string;
  placeholder: string;
}

export const PIX_KEY_TYPES: PixKeyTypeOption[] = [
  { id: 'celular', label: 'Celular', placeholder: '(00) 90000-0000' },
  { id: 'cpf', label: 'CPF', placeholder: '000.000.000-00' },
  { id: 'cnpj', label: 'CNPJ', placeholder: '00.000.000/0001-00' },
  { id: 'email', label: 'E-mail', placeholder: 'financeiro@empresa.com.br' },
  { id: 'aleatoria', label: 'Chave Aleatória', placeholder: 'xxxxxxxx-xxxx-xxxx-xxxx-xxxxxxxxxxxx' },
];

export function normalizePixKeyType(raw?: string): PixKeyType {
  const n = normalizeText(raw);
  if (n.includes('cel') || n.includes('tel') || n.includes('fone') || n.includes('whats')) return 'celular';
  if (n.includes('cnpj')) return 'cnpj';
  if (n.includes('cpf')) return 'cpf';
  if (n.includes('mail')) return 'email';
  if (n.includes('aleat') || n.includes('evp') || n.includes('uuid')) return 'aleatoria';
  return 'celular';
}

export function getPixKeyTypeLabel(type?: string): string {
  if (!type) return 'Chave PIX';
  const norm = normalizePixKeyType(type);
  const found = PIX_KEY_TYPES.find((item) => item.id === norm);
  return found ? found.label : type;
}

export function resolveConfiguredPaymentMethods(
  provider?: Pick<ProviderConfig, 'meiosPagamento'> | null,
  client?: Pick<Client, 'meiosPagamento'> | null,
  extraCurrentValue?: string | null,
): string[] {
  const base =
    client?.meiosPagamento?.length
      ? client.meiosPagamento
      : provider?.meiosPagamento?.length
        ? provider.meiosPagamento
        : DEFAULT_CONFIGURABLE_PAYMENT_METHODS;

  const unique: string[] = [];
  const seen = new Set<string>();
  const add = (val?: string | null) => {
    const clean = String(val || '').trim();
    if (!clean) return;
    const key = normalizeText(clean);
    if (seen.has(key)) return;
    seen.add(key);
    unique.push(clean);
  };

  base.forEach(add);
  add(extraCurrentValue);
  return unique.length ? unique : [...DEFAULT_CONFIGURABLE_PAYMENT_METHODS];
}

export interface PixKeyResolutionSource {
  pixTipo?: string;
  pixChave?: string;
  pixChaves?: Partial<Record<PixKeyType, string>>;
  tel?: string;
  contato?: string;
  doc?: string;
  cpf?: string;
  email?: string;
}

export function resolvePixKeyForType(
  keyType: PixKeyType,
  source?: PixKeyResolutionSource | null,
): { value: string; foundInRegistration: boolean } {
  if (!source) return { value: '', foundInRegistration: false };

  // 1. Direct configured key map
  const direct = source.pixChaves?.[keyType]?.trim();
  if (direct) {
    return { value: direct, foundInRegistration: true };
  }

  // 2. Legacy single pixTipo + pixChave pair if type matches
  const legacyKey = source.pixChave?.trim();
  if (legacyKey && source.pixTipo && normalizePixKeyType(source.pixTipo) === keyType) {
    return { value: legacyKey, foundInRegistration: true };
  }

  // 3. Auto-infer from registration fields (tel/doc/email)
  if (keyType === 'celular') {
    const phone = (source.tel || source.contato || '').trim();
    const digits = phone.replace(/\D/g, '');
    if (digits.length >= 10) {
      return { value: phone, foundInRegistration: true };
    }
  }

  if (keyType === 'cpf') {
    const doc = (source.doc || source.cpf || '').trim();
    const digits = doc.replace(/\D/g, '');
    if (digits.length === 11) {
      return { value: doc, foundInRegistration: true };
    }
  }

  if (keyType === 'cnpj') {
    const doc = (source.doc || source.cpf || '').trim();
    const digits = doc.replace(/\D/g, '');
    if (digits.length === 14) {
      return { value: doc, foundInRegistration: true };
    }
  }

  if (keyType === 'email') {
    const mail = (source.email || '').trim();
    if (mail.includes('@')) {
      return { value: mail, foundInRegistration: true };
    }
  }

  return { value: '', foundInRegistration: false };
}

export function formatPixKeyInputValue(value: string, type: PixKeyType): string {
  if (type === 'celular') return formatBrPhone(value, 'celular');
  if (type === 'cpf') return formatCpf(value);
  if (type === 'cnpj') return formatCnpj(value);
  return value;
}

export function generateRandomPixKeyUuid(): string {
  const cryptoObj = typeof globalThis !== 'undefined' ? globalThis.crypto : undefined;
  if (cryptoObj && typeof cryptoObj.randomUUID === 'function') {
    return cryptoObj.randomUUID();
  }
  const hex = '0123456789abcdef';
  const seg = (len: number) =>
    Array.from({ length: len }, () => hex[Math.floor(Math.random() * 16)]).join('');
  return `${seg(8)}-${seg(4)}-4${seg(3)}-${hex[8 + Math.floor(Math.random() * 4)]}${seg(3)}-${seg(12)}`;
}

export function listConfiguredPixKeys(
  source?: PixKeyResolutionSource | null,
): Array<{ type: PixKeyType; label: string; value: string; isDefault: boolean }> {
  if (!source) return [];
  const defaultType = normalizePixKeyType(source.pixTipo || 'cnpj');
  const results: Array<{ type: PixKeyType; label: string; value: string; isDefault: boolean }> = [];

  for (const type of PIX_NATURE_ORDER) {
    const direct = source.pixChaves?.[type]?.trim();
    const legacy =
      !direct &&
      source.pixChave?.trim() &&
      normalizePixKeyType(source.pixTipo || 'cnpj') === type
        ? source.pixChave.trim()
        : '';
    const value = direct || legacy;
    if (value) {
      results.push({
        type,
        label: getPixKeyTypeLabel(type),
        value,
        isDefault: type === defaultType,
      });
    }
  }
  return results;
}

export function resolveDefaultOfficePixSelection(
  source?: PixKeyResolutionSource | null,
): { type: PixKeyType; value: string; foundInRegistration: boolean } {
  const preferredType = normalizePixKeyType(source?.pixTipo || 'cnpj');
  const preferred = resolvePixKeyForType(preferredType, source);
  if (preferred.foundInRegistration && preferred.value.trim()) {
    return {
      type: preferredType,
      value: preferred.value,
      foundInRegistration: true,
    };
  }

  // Fallback to any explicitly configured key in preferred nature order
  for (const nature of PIX_NATURE_ORDER) {
    const direct = source?.pixChaves?.[nature]?.trim();
    if (direct) {
      return { type: nature, value: direct, foundInRegistration: true };
    }
  }

  return {
    type: preferredType,
    value: preferred.value,
    foundInRegistration: preferred.foundInRegistration,
  };
}

export function isPixPaymentMethod(method?: string | null): boolean {
  return /pix/i.test(String(method || ''));
}

// ============================================================================
// CLIENT RADAR PERMISSION, NICHE TAGGING & SECTOR-RELEVANT CURATION HELPERS
// ============================================================================

const VALID_NICHE_SET = new Set<BusinessNicheId>(BUSINESS_NICHES.map((n) => n.id));

export const DEFAULT_RADAR_CURATION_CATALOG: ClientRadarCuratedItem[] = [
  {
    url: 'https://www.gov.br/receitafederal/pt-br/assuntos/orientacao-tributaria/simples-nacional',
    title: 'Simples Nacional: prazos de apuração, PGDAS-D e cuidados para evitar exclusão',
    summary:
      'Orientação atualizada sobre apuração mensal, Fator R, regularidade cadastral e parcelamento de débitos no Simples Nacional.',
    sourceName: 'Receita Federal',
    primaryCategory: 'Contabilidade',
    mediaType: 'artigo',
    publishedAtIso: '2026-04-01T10:00:00.000Z',
    niches: ['contabilidade', 'comercio', 'servicos_gerais'],
  },
  {
    url: 'https://www.gov.br/esocial/pt-br/noticias',
    title: 'eSocial e FGTS Digital: calendário de envio de eventos trabalhistas e folha',
    summary:
      'Principais atualizações sobre fechamento da folha de pagamento, admissões, SST e guias unificadas do FGTS Digital.',
    sourceName: 'Portal eSocial / Gov.br',
    primaryCategory: 'Trabalhista',
    mediaType: 'artigo',
    publishedAtIso: '2026-04-02T11:30:00.000Z',
    niches: ['contabilidade', 'servicos_gerais', 'construcao'],
  },
  {
    url: 'https://www.gov.br/fazenda/pt-br/acesso-a-informacao/acoes-e-programas/reforma-tributaria',
    title: 'Reforma Tributária (IBS e CBS): cronograma de transição para varejo e serviços',
    summary:
      'Entenda as etapas de transição, impactos na emissão de NF-e/NFC-e, créditos tributários e preparação do fluxo de caixa empresarial.',
    sourceName: 'Ministério da Fazenda',
    primaryCategory: 'Contabilidade',
    mediaType: 'artigo',
    publishedAtIso: '2026-04-03T09:15:00.000Z',
    niches: ['contabilidade', 'comercio', 'alimentacao'],
  },
  {
    url: 'https://www.bcb.gov.br/controleinflacao/taxaselic',
    title: 'Taxa Selic, inflação e crédito empresarial: como proteger o capital de giro',
    summary:
      'Panorama econômico atualizado do Banco Central com reflexos diretos em financiamentos, estoque, aplicações de caixa e precificação.',
    sourceName: 'Banco Central do Brasil',
    primaryCategory: 'Economia',
    mediaType: 'artigo',
    publishedAtIso: '2026-04-04T14:00:00.000Z',
    niches: ['comercio', 'construcao', 'agronegocio'],
  },
  {
    url: 'https://sebrae.com.br/sites/PortalSebrae/artigos',
    title: 'Clínicas e consultórios: Fator R, carnê-leão e redução legal de carga tributária',
    summary:
      'Boas práticas fiscais para médicos, dentistas e clínicas de saúde enquadrarem a folha no Anexo III e emitirem notas sem glosas.',
    sourceName: 'Sebrae Negócios',
    primaryCategory: 'Negócios',
    mediaType: 'artigo',
    publishedAtIso: '2026-04-05T16:00:00.000Z',
    niches: ['saude', 'contabilidade'],
  },
  {
    url: 'https://www.tst.jus.br/noticias',
    title: 'Empresas de Tecnologia e TI: exportação de software, isenções e contratos PJ',
    summary:
      'Entendimentos fiscais e trabalhistas para startups, software houses e prestadores de serviços digitais e desenvolvimento.',
    sourceName: 'Portal Contábil & Tech',
    primaryCategory: 'Negócios',
    mediaType: 'artigo',
    publishedAtIso: '2026-04-06T08:45:00.000Z',
    niches: ['tecnologia', 'servicos_gerais'],
  },
  {
    url: 'https://www.gov.br/transportes/pt-br/assuntos/noticias',
    title: 'CT-e, MDF-e e custos de frete: atualização de compliance para transportadoras',
    summary:
      'Orientações sobre documentos fiscais de transporte rodoviário, pedágio eletrônico e aproveitamento de créditos de combustível.',
    sourceName: 'Ministério dos Transportes',
    primaryCategory: 'Negócios',
    mediaType: 'artigo',
    publishedAtIso: '2026-04-07T09:00:00.000Z',
    niches: ['transporte', 'agronegocio'],
  },
  {
    url: 'https://www.gov.br/mec/pt-br/assuntos/noticias',
    title: 'Escolas e cursos livres: regras de ISS, bolsas e emissão de recibos educacionais',
    summary:
      'Guia prático para instituições de ensino e treinamentos organizarem mensalidades, inadimplência e obrigações acessórias.',
    sourceName: 'Portal Educação & Gestão',
    primaryCategory: 'Negócios',
    mediaType: 'artigo',
    publishedAtIso: '2026-04-08T10:20:00.000Z',
    niches: ['educacao', 'servicos_gerais'],
  },
];

export function isValidBusinessNicheId(value: string): value is BusinessNicheId {
  return VALID_NICHE_SET.has(value as BusinessNicheId);
}

export function getRadarNicheShortLabel(
  nicheId: string,
  configuredNiches?: RadarNicheDefinition[] | null,
): string {
  if (configuredNiches?.length) {
    const found = configuredNiches.find((n) => n.id === nicheId);
    if (found?.label) return found.label;
  }
  return RADAR_NICHE_SHORT_LABELS[nicheId as BusinessNicheId] || nicheId;
}

export function inferRadarItemNiches(
  item: Pick<ClientRadarCuratedItem, 'title' | 'summary' | 'primaryCategory' | 'niches'>,
  configuredNiches?: RadarNicheDefinition[] | null,
): string[] {
  const activeNiches = resolveRadarNiches(configuredNiches);
  const activeIds = new Set(activeNiches.map((n) => n.id));
  const fallbackId = activeIds.has('servicos_gerais')
    ? 'servicos_gerais'
    : activeNiches[0]?.id || 'servicos_gerais';

  if (Array.isArray(item.niches) && item.niches.length > 0) {
    const filtered = Array.from(new Set(item.niches.filter((id) => activeIds.has(id))));
    if (filtered.length > 0) return filtered;
  }

  const haystack = normalizeText(`${item.title || ''} ${item.summary || ''}`);
  const matched: string[] = [];

  for (const niche of activeNiches) {
    if (niche.id === 'servicos_gerais') continue;
    const keywords = niche.keywords || [];
    if (
      keywords.some((kw) => {
        const cleanKw = normalizeText(kw);
        return cleanKw.length >= 3 && haystack.includes(cleanKw);
      })
    ) {
      matched.push(niche.id);
    }
  }

  if (matched.length > 0) return matched;

  const cat = normalizeText(item.primaryCategory || '');
  if (cat.includes('contab') || cat.includes('fiscal') || cat.includes('tribut')) {
    return activeIds.has('contabilidade') ? ['contabilidade'] : [fallbackId];
  }
  if (cat.includes('trabalh')) {
    const out = ['contabilidade', 'servicos_gerais'].filter((id) => activeIds.has(id));
    return out.length > 0 ? out : [fallbackId];
  }
  if (cat.includes('econom') || cat.includes('invest')) {
    const out = ['comercio', 'servicos_gerais'].filter((id) => activeIds.has(id));
    return out.length > 0 ? out : [fallbackId];
  }
  return [fallbackId];
}

export function getEffectiveRadarItemNiches(
  item: Pick<ClientRadarCuratedItem, 'url' | 'title' | 'summary' | 'primaryCategory' | 'niches'>,
  nicheTagsByUrl?: Record<string, string[]> | null,
  configuredNiches?: RadarNicheDefinition[] | null,
): string[] {
  const activeIds = new Set(resolveRadarNiches(configuredNiches).map((n) => n.id));
  if (nicheTagsByUrl && Object.prototype.hasOwnProperty.call(nicheTagsByUrl, item.url)) {
    const manual = nicheTagsByUrl[item.url] || [];
    return Array.from(new Set(manual.filter((id) => activeIds.has(id))));
  }
  return inferRadarItemNiches(item, configuredNiches);
}

export function toggleRadarItemNicheTag(
  nicheTagsByUrl: Record<string, string[]> | undefined,
  item: Pick<ClientRadarCuratedItem, 'url' | 'title' | 'summary' | 'primaryCategory' | 'niches'>,
  nicheId: string,
  configuredNiches?: RadarNicheDefinition[] | null,
): Record<string, string[]> {
  const current = getEffectiveRadarItemNiches(item, nicheTagsByUrl, configuredNiches);
  const exists = current.includes(nicheId);
  const nextForItem = exists
    ? current.filter((n) => n !== nicheId)
    : [...current, nicheId];

  return {
    ...(nicheTagsByUrl || {}),
    [item.url]: nextForItem,
  };
}

export function filterRadarItemsByNiche<
  T extends Pick<ClientRadarCuratedItem, 'url' | 'title' | 'summary' | 'primaryCategory' | 'niches'>,
>(
  items: T[],
  nicheFilter: 'todos' | 'sem_nicho' | string,
  nicheTagsByUrl?: Record<string, string[]> | null,
  configuredNiches?: RadarNicheDefinition[] | null,
): T[] {
  if (nicheFilter === 'todos') return items;
  return items.filter((item) => {
    const itemNiches = getEffectiveRadarItemNiches(item, nicheTagsByUrl, configuredNiches);
    if (nicheFilter === 'sem_nicho') return itemNiches.length === 0;
    return itemNiches.includes(nicheFilter);
  });
}

export function resolveClientTargetNiches(
  client?: Client | null,
  configuredNiches?: RadarNicheDefinition[] | null,
): string[] {
  const activeNiches = resolveRadarNiches(configuredNiches);
  const activeIds = new Set(activeNiches.map((n) => n.id));
  const fallbackId = activeIds.has('servicos_gerais')
    ? 'servicos_gerais'
    : activeNiches[0]?.id || 'servicos_gerais';

  if (!client) return [fallbackId];
  const configured = (client.radarConfig?.preferredNiches || []).filter((id) =>
    activeIds.has(id),
  );
  if (configured.length > 0) {
    return Array.from(new Set(configured));
  }
  const detected = detectCompanyNiche(client, 'servicos_gerais');
  return [activeIds.has(detected) ? detected : fallbackId];
}

export function isClientRadarEnabled(client?: Client | null): boolean {
  if (!client) return false;
  if (typeof client.radarConfig?.enabled === 'boolean') {
    return client.radarConfig.enabled;
  }
  if (typeof client.pt?.p?.radar === 'boolean') {
    return client.pt.p.radar;
  }
  return false;
}

export function mergeRadarFeedItems(
  liveItems: ClientRadarCuratedItem[] | undefined,
  fallbackItems: ClientRadarCuratedItem[] = DEFAULT_RADAR_CURATION_CATALOG,
): ClientRadarCuratedItem[] {
  const seen = new Set<string>();
  const out: ClientRadarCuratedItem[] = [];

  for (const item of [...(liveItems || []), ...fallbackItems]) {
    if (!item?.url || seen.has(item.url)) continue;
    seen.add(item.url);
    out.push(item);
  }
  return out;
}

export function resolveClientVisibleRadarItems(
  client: Client | null | undefined,
  availableFeed: ClientRadarCuratedItem[],
  nicheTagsByUrl?: Record<string, string[]> | null,
  configuredNiches?: RadarNicheDefinition[] | null,
): ClientRadarCuratedItem[] {
  if (!client || !isClientRadarEnabled(client)) return [];

  const byUrl = new Map<string, ClientRadarCuratedItem>();
  for (const item of availableFeed) {
    byUrl.set(item.url, item);
  }
  for (const saved of client.radarConfig?.selectedItems || []) {
    if (!byUrl.has(saved.url)) {
      byUrl.set(saved.url, saved);
    }
  }

  const selectedUrls = client.radarConfig?.selectedUrls || [];
  const effectiveMode =
    client.radarConfig?.curationMode ?? (selectedUrls.length > 0 ? 'manual' : 'nicho');

  if (effectiveMode === 'manual') {
    return selectedUrls
      .map((url) => byUrl.get(url))
      .filter((item): item is ClientRadarCuratedItem => Boolean(item));
  }

  // Sector/niche mode: exhibit ONLY items relevant to the client's niche(s)
  const targetNiches = new Set(resolveClientTargetNiches(client, configuredNiches));
  const excluded = new Set(client.radarConfig?.excludedUrls || []);
  const pinnedOrder = new Map<string, number>();
  selectedUrls.forEach((u, idx) => pinnedOrder.set(u, idx));

  const matching = Array.from(byUrl.values()).filter((item) => {
    if (excluded.has(item.url)) return false;
    const itemNiches = getEffectiveRadarItemNiches(item, nicheTagsByUrl, configuredNiches);
    return itemNiches.some((n) => targetNiches.has(n));
  });

  if (pinnedOrder.size === 0) return matching;

  return matching.sort((a, b) => {
    const pa = pinnedOrder.has(a.url) ? (pinnedOrder.get(a.url) as number) : Number.MAX_SAFE_INTEGER;
    const pb = pinnedOrder.has(b.url) ? (pinnedOrder.get(b.url) as number) : Number.MAX_SAFE_INTEGER;
    if (pa !== pb) return pa - pb;
    return 0;
  });
}

export function toggleClientRadarNewsSelection(
  currentConfig: ClientRadarConfig | undefined,
  item: ClientRadarCuratedItem,
  actorName = 'Equipe',
): ClientRadarConfig {
  const existingUrls = currentConfig?.selectedUrls || [];
  const existingItems = currentConfig?.selectedItems || [];
  const isSelected = existingUrls.includes(item.url);

  const nextUrls = isSelected
    ? existingUrls.filter((u) => u !== item.url)
    : [item.url, ...existingUrls];

  const nextItems = isSelected
    ? existingItems.filter((i) => i.url !== item.url)
    : [item, ...existingItems.filter((i) => i.url !== item.url)];

  return {
    ...(currentConfig || {}),
    enabled: currentConfig?.enabled ?? true,
    curationMode: currentConfig?.curationMode ?? 'manual',
    selectedUrls: nextUrls,
    selectedItems: nextItems,
    updatedAt: new Date().toISOString(),
    updatedBy: actorName,
  };
}
