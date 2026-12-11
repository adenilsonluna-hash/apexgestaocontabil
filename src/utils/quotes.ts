import {
  Client,
  CommercialQuote,
  DocumentItem,
  QuoteLineItem,
  QuoteStatus,
} from '../types/apex.js';
import { todayIso } from './format.js';

const roundCurrency = (value: number): number =>
  Math.round((Number(value) || 0) * 100) / 100;

export const PRIMARY_QUOTE_STATUS_OPTIONS: Array<{ id: QuoteStatus; label: string }> = [
  { id: 'rascunho', label: 'Rascunho' },
  { id: 'pendente', label: 'Pendente' },
  { id: 'aprovado', label: 'Aprovado' },
  { id: 'cancelado', label: 'Cancelado' },
];

export const QUOTE_STATUS_LABELS: Record<QuoteStatus, string> = {
  rascunho: 'Rascunho',
  pendente: 'Pendente',
  enviado: 'Pendente',
  aprovado: 'Aprovado',
  cancelado: 'Cancelado',
  recusado: 'Cancelado',
  expirado: 'Expirado',
};

export const QUOTE_STATUS_TONES: Record<
  QuoteStatus,
  'neutral' | 'warning' | 'success' | 'danger'
> = {
  rascunho: 'neutral',
  pendente: 'warning',
  enviado: 'warning',
  aprovado: 'success',
  cancelado: 'danger',
  recusado: 'danger',
  expirado: 'danger',
};

export interface QuoteTotals {
  subtotal: number;
  desconto: number;
  total: number;
}

export const calculateQuoteTotals = (
  itens: QuoteLineItem[],
  desconto = 0,
): QuoteTotals => {
  const subtotal = roundCurrency(
    (itens || []).reduce((acc, item) => {
      const qty = Math.max(0, Number(item.quantidade) || 0);
      const unit = Math.max(0, Number(item.valorUnitario) || 0);
      return acc + qty * unit;
    }, 0),
  );
  const clampedDiscount = Math.min(subtotal, Math.max(0, roundCurrency(desconto)));
  const total = Math.max(0, roundCurrency(subtotal - clampedDiscount));
  return {
    subtotal,
    desconto: clampedDiscount,
    total,
  };
};

export const computeQuoteValidUntil = (
  issueDateIso: string,
  validadeDias: number,
): string => {
  const days = Math.max(1, Math.min(365, Math.round(Number(validadeDias) || 15)));
  const base = /^\d{4}-\d{2}-\d{2}$/.test(issueDateIso) ? issueDateIso : todayIso();
  const dt = new Date(`${base}T12:00:00`);
  dt.setDate(dt.getDate() + days);
  const y = dt.getFullYear();
  const m = String(dt.getMonth() + 1).padStart(2, '0');
  const d = String(dt.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
};

export const nextQuoteNumber = (
  existingQuotes: CommercialQuote[],
  refYear = new Date().getFullYear(),
): string => {
  const prefix = `ORC-${refYear}-`;
  let maxSeq = 0;
  for (const q of existingQuotes || []) {
    if (q.numero && q.numero.startsWith(prefix)) {
      const n = Number(q.numero.slice(prefix.length));
      if (Number.isFinite(n) && n > maxSeq) {
        maxSeq = n;
      }
    }
  }
  return `${prefix}${String(maxSeq + 1).padStart(4, '0')}`;
};

export const nextClientReceiptNumber = (
  existingCountOrNumbers: string[],
  refYear = new Date().getFullYear(),
): string => {
  const suffix = `/${refYear}`;
  let maxSeq = 0;
  for (const raw of existingCountOrNumbers || []) {
    const clean = String(raw || '').trim();
    if (clean.endsWith(suffix)) {
      const seq = Number(clean.slice(0, -suffix.length).replace(/\D/g, ''));
      if (Number.isFinite(seq) && seq > maxSeq) maxSeq = seq;
    }
  }
  return `${String(maxSeq + 1).padStart(4, '0')}/${refYear}`;
};

export const normalizeSelectableQuoteStatus = (status: QuoteStatus): QuoteStatus => {
  if (status === 'enviado') return 'pendente';
  if (status === 'recusado') return 'cancelado';
  return status;
};

export const resolveEffectiveQuoteStatus = (
  quote: CommercialQuote,
  refToday = todayIso(),
): QuoteStatus => {
  if (
    quote.status === 'aprovado' ||
    quote.status === 'cancelado' ||
    quote.status === 'recusado'
  ) {
    return quote.status;
  }
  if (quote.dataValidade && quote.dataValidade < refToday) {
    return 'expirado';
  }
  return quote.status;
};

export interface QuoteSummaryStats {
  totalCount: number;
  openCount: number;
  approvedCount: number;
  rejectedOrExpiredCount: number;
  approvedTotal: number;
  pipelineTotal: number;
  conversionRate: number;
}

export const buildQuoteSummaryStats = (
  quotes: CommercialQuote[],
  refToday = todayIso(),
): QuoteSummaryStats => {
  let openCount = 0;
  let approvedCount = 0;
  let rejectedOrExpiredCount = 0;
  let approvedTotal = 0;
  let pipelineTotal = 0;

  for (const q of quotes || []) {
    const eff = resolveEffectiveQuoteStatus(q, refToday);
    if (eff === 'aprovado') {
      approvedCount++;
      approvedTotal += Number(q.total || 0);
    } else if (eff === 'rascunho' || eff === 'pendente' || eff === 'enviado') {
      openCount++;
      pipelineTotal += Number(q.total || 0);
    } else {
      rejectedOrExpiredCount++;
    }
  }

  const decided = approvedCount + rejectedOrExpiredCount;
  const conversionRate = decided > 0 ? Math.round((approvedCount / decided) * 100) : 0;

  return {
    totalCount: (quotes || []).length,
    openCount,
    approvedCount,
    rejectedOrExpiredCount,
    approvedTotal: roundCurrency(approvedTotal),
    pipelineTotal: roundCurrency(pipelineTotal),
    conversionRate,
  };
};

export const getClientAreaOfficeQuotes = (
  quotes: CommercialQuote[] | undefined,
  clientId: string,
): CommercialQuote[] =>
  (quotes || [])
    .filter((q) => !q.issuerClientId && q.cli === clientId && Boolean(q.enviadoParaAreaCliente))
    .sort((a, b) => (b.enviadoParaAreaClienteEm || b.criadoEm) - (a.enviadoParaAreaClienteEm || a.criadoEm));

export interface ClientAreaQuoteDeliveryPayload {
  updatedQuote: CommercialQuote;
  documentItem: DocumentItem;
}

export const buildClientAreaQuotePayload = (params: {
  quote: CommercialQuote;
  targetClient: Client;
  docId: string;
  aid: string;
  url: string;
  size: number;
  actorName: string;
  sentAtMs?: number;
  today?: string;
}): ClientAreaQuoteDeliveryPayload => {
  const {
    quote,
    targetClient,
    docId,
    aid,
    url,
    size,
    actorName,
    sentAtMs = Date.now(),
    today = todayIso(),
  } = params;

  const nextStatus: QuoteStatus =
    quote.status === 'rascunho' ? 'pendente' : normalizeSelectableQuoteStatus(quote.status);

  const safeTitle = (quote.titulo || 'Orçamento Comercial').trim().slice(0, 80);
  const docName = `Orçamento ${quote.numero} — ${safeTitle}.pdf`;

  const updatedQuote: CommercialQuote = {
    ...quote,
    cli: targetClient.id,
    destinatarioNome: quote.destinatarioNome || targetClient.nome,
    destinatarioDoc: quote.destinatarioDoc || targetClient.doc,
    destinatarioTel: quote.destinatarioTel || targetClient.tel,
    destinatarioEmail: quote.destinatarioEmail || targetClient.email,
    destinatarioEnd: quote.destinatarioEnd || targetClient.end,
    status: nextStatus,
    enviadoParaAreaCliente: true,
    enviadoParaAreaClienteEm: sentAtMs,
    enviadoParaAreaClientePor: actorName,
    docAreaClienteId: docId,
  };

  const documentItem: DocumentItem = {
    id: docId,
    cli: targetClient.id,
    nome: docName,
    aid,
    url,
    tam: size,
    cat: 'doc',
    tp: 'outros',
    dir: 'e',
    desc: `Orçamento ${quote.numero} (${QUOTE_STATUS_LABELS[nextStatus]})`,
    valor: quote.total,
    vis: true,
    data: today,
  };

  return { updatedQuote, documentItem };
};

export const createSeededQuotes = (
  client: Client,
  refToday = todayIso(),
): CommercialQuote[] => {
  const itens: QuoteLineItem[] = [
    {
      id: 'modelo-qi-1',
      descricao: 'Abertura e registro societário completo (Junta Comercial + CNPJ)',
      quantidade: 1,
      valorUnitario: 1200,
    },
    {
      id: 'modelo-qi-2',
      descricao: 'Planejamento tributário inicial (Simples Nacional / Lucro Presumido)',
      quantidade: 1,
      valorUnitario: 450,
    },
  ];
  const totals = calculateQuoteTotals(itens, 150);
  const year = Number(refToday.slice(0, 4)) || new Date().getFullYear();

  return [
    {
      id: 'modelo-orc-1',
      numero: `ORC-${year}-0001`,
      cli: client.id,
      destinatarioNome: client.nome,
      destinatarioDoc: client.doc,
      destinatarioTel: client.tel,
      destinatarioEmail: client.email,
      destinatarioEnd: client.end,
      titulo: 'Proposta de Assessoria Contábil e Regularização Societária',
      itens,
      desconto: totals.desconto,
      subtotal: totals.subtotal,
      total: totals.total,
      validadeDias: 15,
      dataEmissao: refToday,
      dataValidade: computeQuoteValidUntil(refToday, 15),
      condicoesPagamento: '50% na aprovação da proposta e 50% na entrega dos protocolos.',
      observacoes: 'Inclui acompanhamento digital pelo Portal do Cliente e emissão de certidões iniciais.',
      status: 'pendente',
      criadoPor: 'Sistema',
      criadoEm: Date.now() - 3600000,
      modelo: true,
    },
  ];
};
