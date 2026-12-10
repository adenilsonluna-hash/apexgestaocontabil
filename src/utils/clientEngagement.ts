import { AppState, Client, ClientSatisfactionFeedback } from '../types/apex';
import { getClientInfo, getDocCategory, roundCurrency } from './finance';
import { todayIso } from './format';

export const getGreetingByHour = (hour = new Date().getHours()): string => {
  if (hour >= 5 && hour < 12) return 'Bom dia';
  if (hour >= 12 && hour < 18) return 'Boa tarde';
  return 'Boa noite';
};

export interface ClientMilestone {
  id: string;
  title: string;
  description: string;
  achieved: boolean;
}

export interface ClientHealthMetrics {
  score: number;
  label: string;
  docsDelivered: number;
  docsExpected: number;
  unpaidOverdueGuides: number;
  pendingRequestsCount: number;
  milestones: ClientMilestone[];
}

export const buildClientHealthMetrics = (
  client: Client,
  state: AppState,
  refToday = todayIso(),
): ClientHealthMetrics => {
  const cInfo = getClientInfo(client, state.l, refToday);
  const clientDocs = (state.d || []).filter((d) => d.cli === client.id);
  const docTypes = (state.tp || []).filter((t) => t.cat === 'doc' && t.id !== 'outros');
  const deliveredTypeIds = new Set(
    clientDocs.filter((d) => getDocCategory(d) === 'doc').map((d) => d.tp).filter(Boolean),
  );
  const docsExpected = Math.max(1, docTypes.length);
  const docsDelivered = docTypes.filter((t) => deliveredTypeIds.has(t.id)).length;

  const guides = clientDocs.filter((d) => getDocCategory(d) === 'guia');
  const unpaidOverdueGuides = guides.filter(
    (g) => g.gst !== 'g' && Boolean(g.venc) && (g.venc as string) < refToday,
  ).length;
  const pendingRequestsCount = (state.docRequests || []).filter(
    (r) => r.cli === client.id && r.status === 'pendente',
  ).length;

  const docsScore = Math.round((docsDelivered / docsExpected) * 40);
  const guidesScore = unpaidOverdueGuides === 0 ? 30 : Math.max(0, 30 - unpaidOverdueGuides * 12);
  const financeScore = cInfo.atraso <= 0 ? 20 : 5;
  const requestsScore = pendingRequestsCount === 0 ? 10 : Math.max(0, 10 - pendingRequestsCount * 4);
  const score = Math.min(100, Math.max(0, docsScore + guidesScore + financeScore + requestsScore));

  const label =
    score >= 85
      ? 'Regularidade exemplar'
      : score >= 65
        ? 'Boa organização'
        : 'Pontos de atenção pendentes';

  const milestones: ClientMilestone[] = [
    {
      id: 'guias-em-dia',
      title: 'Guias e tributos em dia',
      description:
        unpaidOverdueGuides === 0
          ? 'Nenhuma guia vencida em aberto no momento.'
          : `${unpaidOverdueGuides} guia(s) aguardando regularização.`,
      achieved: unpaidOverdueGuides === 0,
    },
    {
      id: 'documentacao',
      title: 'Pasta documental organizada',
      description: `${docsDelivered} de ${docsExpected} tipos principais de documentos arquivados.`,
      achieved: docsDelivered >= Math.ceil(docsExpected * 0.5),
    },
    {
      id: 'portal-ativo',
      title: 'Portal digital conectado',
      description: cInfo.acesso
        ? 'Acesso online habilitado para consultas e envios.'
        : 'Portal aguardando liberação de acesso.',
      achieved: cInfo.acesso,
    },
    {
      id: 'emissor-digital',
      title: 'Emissor comercial ativo',
      description:
        cInfo.permissions.emitRec || cInfo.permissions.emitOrc
          ? 'Emissão direta de recibos e/ou orçamentos liberada.'
          : 'Solicite ao escritório a liberação de recibos e orçamentos.',
      achieved: Boolean(cInfo.permissions.emitRec || cInfo.permissions.emitOrc),
    },
  ];

  return {
    score,
    label,
    docsDelivered,
    docsExpected,
    unpaidOverdueGuides,
    pendingRequestsCount,
    milestones,
  };
};

export interface MarginSimulationResult {
  sellingPrice: number;
  unitProfit: number;
  markupPct: number;
  breakEvenUnits: number;
  breakEvenRevenue: number;
}

export const calculateMarginAndBreakEven = (
  unitCost: number,
  desiredMarginPct: number,
  monthlyFixedCosts: number,
): MarginSimulationResult => {
  const cost = Math.max(0, Number(unitCost) || 0);
  const margin = Math.min(90, Math.max(1, Number(desiredMarginPct) || 1));
  const fixed = Math.max(0, Number(monthlyFixedCosts) || 0);

  const sellingPrice = roundCurrency(cost / (1 - margin / 100));
  const unitProfit = roundCurrency(sellingPrice - cost);
  const markupPct = cost > 0 ? roundCurrency(((sellingPrice - cost) / cost) * 100) : 0;
  const breakEvenUnits = unitProfit > 0 ? Math.ceil(fixed / unitProfit) : 0;
  const breakEvenRevenue = roundCurrency(breakEvenUnits * sellingPrice);

  return {
    sellingPrice,
    unitProfit,
    markupPct,
    breakEvenUnits,
    breakEvenRevenue,
  };
};

export interface ClientSatisfactionSummary {
  total: number;
  average: number;
  latest?: ClientSatisfactionFeedback;
}

export const buildClientSatisfactionSummary = (
  feedbacks: ClientSatisfactionFeedback[],
  clientId?: string,
): ClientSatisfactionSummary => {
  const scoped = (feedbacks || [])
    .filter((f) => (!clientId ? true : f.cli === clientId))
    .sort((a, b) => b.criadoEm - a.criadoEm);
  if (!scoped.length) {
    return { total: 0, average: 0 };
  }
  const avg = scoped.reduce((sum, f) => sum + Math.min(5, Math.max(1, Number(f.nota) || 5)), 0) / scoped.length;
  return {
    total: scoped.length,
    average: Math.round(avg * 10) / 10,
    latest: scoped[0],
  };
};

export interface BusinessQuizQuestion {
  id: string;
  topic: string;
  question: string;
  options: string[];
  correctIndex: number;
  explanation: string;
}

export const ENTREPRENEUR_QUIZ_QUESTIONS: BusinessQuizQuestion[] = [
  {
    id: 'q-simples-fator-r',
    topic: 'Simples Nacional',
    question:
      'No Simples Nacional, qual percentual mínimo da folha de pagamento (Fator R) permite migrar serviços do Anexo V para o Anexo III (alíquota inicial menor)?',
    options: ['15% do faturamento', '28% do faturamento', '40% do faturamento', '10% do faturamento'],
    correctIndex: 1,
    explanation:
      'Quando a folha de salários + pró-labore dos últimos 12 meses atinge 28% ou mais da receita bruta (Fator R), atividades elegíveis do Anexo V passam a recolher pelo Anexo III.',
  },
  {
    id: 'q-separacao-patrimonial',
    topic: 'Gestão Financeira',
    question:
      'Por que separar a conta bancária da empresa (PJ) da conta pessoal dos sócios (PF) é essencial na contabilidade?',
    options: [
      'Apenas por preferência estética dos bancos',
      'Evita confusão patrimonial, comprova isenção na distribuição de lucros e agiliza o fechamento contábil',
      'Porque sócios não podem retirar lucros mensalmente',
      'Não há diferença prática para empresas do Simples Nacional',
    ],
    correctIndex: 1,
    explanation:
      'O princípio da entidade exige separar finanças da empresa e dos sócios. Com escrituração regular, a distribuição de lucros apurados é isenta de IRPF.',
  },
  {
    id: 'q-das-vencimento',
    topic: 'Rotina Fiscal',
    question: 'Qual é o dia padrão de vencimento mensal da guia DAS do Simples Nacional e do MEI?',
    options: ['Todo dia 5 do mês seguinte', 'Todo dia 10 do mês seguinte', 'Todo dia 20 do mês seguinte', 'Último dia útil do mês'],
    correctIndex: 2,
    explanation:
      'A guia DAS vence no dia 20 do mês subsequente ao da apuração (prorrogada para o próximo dia útil se cair em fim de semana ou feriado nacional).',
  },
  {
    id: 'q-ponto-equilibrio',
    topic: 'Lucratividade',
    question: 'O que representa o Ponto de Equilíbrio (Break-Even) de uma empresa?',
    options: [
      'O maior faturamento histórico alcançado no ano',
      'O volume de vendas mínimo necessário para cobrir todos os custos fixos e variáveis (lucro igual a zero)',
      'O valor total de impostos pagos no trimestre',
      'O limite anual de faturamento do MEI',
    ],
    correctIndex: 1,
    explanation:
      'Atingir o ponto de equilíbrio significa pagar toda a operação sem prejuízo; cada venda acima desse ponto gera lucro líquido direto para o negócio.',
  },
  {
    id: 'q-guarda-documentos',
    topic: 'Conformidade Legal',
    question: 'Qual é o prazo legal mínimo recomendado para guardar documentos fiscais, XMLs de notas e guias pagas?',
    options: ['1 ano', '2 anos', '5 anos (prazo decadencial tributário)', '6 meses'],
    correctIndex: 2,
    explanation:
      'A legislação tributária brasileira estabelece prazo decadencial de 5 anos para fiscalização, sendo essencial manter XMLs, comprovantes e livros organizados na nuvem.',
  },
];
