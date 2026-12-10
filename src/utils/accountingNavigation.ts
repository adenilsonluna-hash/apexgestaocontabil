import { AccountingSubView, OfxBankTransaction } from '../types/apex';

export type AccountingPrimaryTab =
  | 'lancamentos'
  | 'relatorios'
  | 'livros_encerramento';

export type AccountingEntriesSection = 'diario' | 'ofx';

export type AccountingClosingBooksSection =
  | 'encerramento'
  | 'diario'
  | 'razao'
  | 'sped';

export interface ResolvedAccountingNavigation {
  primaryTab: AccountingPrimaryTab;
  entriesSection: AccountingEntriesSection;
  closingBooksSection: AccountingClosingBooksSection;
  openChartModal?: boolean;
}

export interface AccountingPrimaryTabMeta {
  id: AccountingPrimaryTab;
  label: string;
  shortDescription: string;
}

/**
 * Clean 3-tab accounting architecture:
 * 1. Lançamentos (Partidas Dobradas + Conciliação .OFX + Plano de Contas em modal)
 * 2. Demonstrações (Balancete, DRE, Balanço, DFC + complementares)
 * 3. Livros & Encerramento (Encerramento Automático ARE/Trava, Livros Oficiais, SPED)
 */
export const ACCOUNTING_PRIMARY_TABS: ReadonlyArray<AccountingPrimaryTabMeta> = [
  {
    id: 'lancamentos',
    label: 'Lançamentos',
    shortDescription: 'Partidas dobradas automáticas e conciliação bancária .OFX',
  },
  {
    id: 'relatorios',
    label: 'Demonstrações',
    shortDescription: 'Balancete, DRE, Balanço Patrimonial, DFC e demonstrativos em tempo real',
  },
  {
    id: 'livros_encerramento',
    label: 'Livros & Encerramento',
    shortDescription: 'Encerramento automático (ARE e trava), Livro Diário, Razão e SPED',
  },
];

export interface AutomatedClosingReadinessInput {
  entriesCount: number;
  isBalanced: boolean;
  pendingAutoSyncCount: number;
  hasOpenAreBalances: boolean;
  isDateLocked: boolean;
}

export interface AutomatedClosingReadiness {
  readyToClose: boolean;
  needsSyncFirst: boolean;
  canRunAre: boolean;
  checks: Array<{
    id: 'sync' | 'balance' | 'are';
    label: string;
    detail: string;
    ok: boolean;
  }>;
}

/**
 * Evaluates objective, real-time automated closing readiness so accountants never
 * need to tick manual bureaucratic checklists before closing a period.
 */
export function evaluateAutomatedClosingReadiness(
  input: AutomatedClosingReadinessInput,
): AutomatedClosingReadiness {
  const needsSyncFirst = input.pendingAutoSyncCount > 0;
  const canRunAre = input.hasOpenAreBalances && !input.isDateLocked;
  const readyToClose = input.isBalanced && !input.isDateLocked;

  return {
    readyToClose,
    needsSyncFirst,
    canRunAre,
    checks: [
      {
        id: 'sync',
        label: 'Integrações',
        detail: needsSyncFirst
          ? `${input.pendingAutoSyncCount} lançamento(s) pronto(s) para sincronizar`
          : 'Fiscal, Financeiro e Folha sincronizados',
        ok: !needsSyncFirst,
      },
      {
        id: 'balance',
        label: 'Partidas Dobradas',
        detail:
          input.entriesCount === 0
            ? 'Sem movimentação no período'
            : input.isBalanced
              ? 'Débitos = Créditos (equilibrado)'
              : 'Divergência entre débitos e créditos',
        ok: input.isBalanced,
      },
      {
        id: 'are',
        label: 'Apuração (ARE)',
        detail: input.isDateLocked
          ? 'Período já protegido por trava'
          : input.hasOpenAreBalances
            ? 'Pronto para zerar contas de resultado e travar'
            : 'Contas de resultado já zeradas',
        ok: !input.hasOpenAreBalances || input.isDateLocked,
      },
    ],
  };
}

/**
 * Suggests the best standard Brazilian chart-of-accounts code for an .OFX bank
 * transaction so bank reconciliation requires minimal manual intervention.
 */
export function suggestOfxCounterAccountCode(
  tx: Pick<OfxBankTransaction, 'nome' | 'memo' | 'valor'>,
): string {
  const text = `${tx.nome || ''} ${tx.memo || ''}`.toLowerCase();

  if (tx.valor > 0) {
    if (text.includes('rendimento') || text.includes('juros') || text.includes('cdb') || text.includes('aplic')) {
      return '3.2.01.01';
    }
    if (text.includes('capital') || text.includes('aporte') || text.includes('socio') || text.includes('sócio')) {
      return '2.3.01.01';
    }
    return '3.1.01.01';
  }

  if (text.includes('tarifa') || text.includes('juro') || text.includes('cesta') || text.includes('iof') || text.includes('taxa banc')) {
    return '5.3.01.01';
  }
  if (text.includes('das') || text.includes('darf') || text.includes('simples') || text.includes('iss') || text.includes('icms') || text.includes('tributo') || text.includes('imposto')) {
    return '3.1.02.01';
  }
  if (text.includes('aluguel') || text.includes('condom') || text.includes('iptu')) {
    return '5.2.01.01';
  }
  if (text.includes('energia') || text.includes('internet') || text.includes('telefon') || text.includes('agua') || text.includes('água') || text.includes('luz')) {
    return '5.2.01.02';
  }
  if (text.includes('folha') || text.includes('salár') || text.includes('salar') || text.includes('pro-labore') || text.includes('pró-labore') || text.includes('fgts') || text.includes('inss')) {
    return '5.1.01.01';
  }
  if (text.includes('fornecedor') || text.includes('compra') || text.includes('mercadoria') || text.includes('estoque')) {
    return '4.1.01.01';
  }
  return '5.2.01.04';
}

/**
 * Maps any legacy or deep-link AccountingSubView into the streamlined
 * 3-tab accounting architecture without breaking external callers.
 */
export function resolveAccountingNavigation(
  requestedSubTab?: AccountingSubView,
): ResolvedAccountingNavigation {
  switch (requestedSubTab) {
    case 'ofx':
      return {
        primaryTab: 'lancamentos',
        entriesSection: 'ofx',
        closingBooksSection: 'encerramento',
      };
    case 'plano':
      return {
        primaryTab: 'lancamentos',
        entriesSection: 'diario',
        closingBooksSection: 'encerramento',
        openChartModal: true,
      };
    case 'relatorios':
      return {
        primaryTab: 'relatorios',
        entriesSection: 'diario',
        closingBooksSection: 'encerramento',
      };
    case 'livros':
      return {
        primaryTab: 'livros_encerramento',
        entriesSection: 'diario',
        closingBooksSection: 'diario',
      };
    case 'fechamento':
      return {
        primaryTab: 'livros_encerramento',
        entriesSection: 'diario',
        closingBooksSection: 'encerramento',
      };
    case 'lancamentos':
    case 'escrituracao':
    case 'central':
    case 'contratos_soc':
    default:
      return {
        primaryTab: 'lancamentos',
        entriesSection: 'diario',
        closingBooksSection: 'encerramento',
      };
  }
}

/**
 * Keeps the single unified Competence input synchronized between the optional
 * period filter (YYYY-MM or '' for accumulated) and the active competence (YYYY-MM).
 */
export function syncAccountingPeriodMonth(
  nextPeriodMonth: string,
  currentCompetencia: string,
  fallbackCompetencia: string,
): { periodMonth: string; activeCompetencia: string } {
  const normalized = nextPeriodMonth.trim();
  const isValidMonth = /^\d{4}-\d{2}$/.test(normalized);

  if (isValidMonth) {
    return {
      periodMonth: normalized,
      activeCompetencia: normalized,
    };
  }

  const safeComp = /^\d{4}-\d{2}$/.test(currentCompetencia)
    ? currentCompetencia
    : fallbackCompetencia;

  return {
    periodMonth: '',
    activeCompetencia: safeComp,
  };
}
