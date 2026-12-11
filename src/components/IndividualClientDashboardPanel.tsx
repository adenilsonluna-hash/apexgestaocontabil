import {
  ArrowRight,
  BarChart3,
  BookOpenCheck,
  Building2,
  ClipboardCheck,
  ExternalLink,
  FileSignature,
  FileSpreadsheet,
  FolderOpen,
  Scale,
  Users,
  Wallet,
} from 'lucide-react';
import { AccountingSubView, AppState, Client, ClientAreaSubView } from '../types/apex';
import { buildIndividualClientDashboard } from '../utils/apexCommandCenter';
import { brl, formatDate } from '../utils/format';
import { StatusLabel } from './StatusBadge';

interface IndividualClientDashboardPanelProps {
  client: Client;
  state: AppState;
  today: string;
  onOpenPlansTab: () => void;
  onNavigateAccounting?: (clientId?: string, subTab?: AccountingSubView) => void;
  onNavigateFiscal?: (clientId?: string) => void;
  onNavigateHr?: (clientId?: string) => void;
  onNavigateFinanceReceivables?: () => void;
  onGoToClientArea: (clientId: string, subTab?: ClientAreaSubView) => void;
  onOpenClientSimulator?: (clientId: string) => void;
}

export function IndividualClientDashboardPanel({
  client,
  state,
  today,
  onOpenPlansTab,
  onNavigateAccounting,
  onNavigateFiscal,
  onNavigateHr,
  onNavigateFinanceReceivables,
  onGoToClientArea,
  onOpenClientSimulator,
}: IndividualClientDashboardPanelProps) {
  const dash = buildIndividualClientDashboard(client, state, today);

  return (
    <div data-testid="individual-client-dashboard" className="space-y-4">
      {/* Scope Banner when viewing APEX Self-Office */}
      {dash.isSelfOffice && (
        <section className="rounded-xl border border-[#0F766E]/30 dark:border-[#2DD4BF]/30 bg-[#F0FDFA] dark:bg-[#0B262B] px-4 py-3 flex flex-wrap items-center justify-between gap-2 text-xs">
          <div className="flex items-center gap-2 text-[#0B1F40] dark:text-[#E2E8F0]">
            <Building2 className="h-4 w-4 text-[#0F766E] dark:text-[#5EEAD4] shrink-0" aria-hidden="true" />
            <span>
              <strong>Cadastro do Escritório Próprio (APEX):</strong> contabilidade, DRE, Balanço Patrimonial, Fluxo de Caixa, Fiscal e Folha integrados diretamente ao <strong>Painel Geral</strong> sem duplicidade de lançamentos.
            </span>
          </div>
        </section>
      )}

      {/* 1. 4-Column Executive KPI Summary (Strictly Isolated to this Client) */}
      <section
        aria-label="Indicadores individuais do cliente"
        className="rounded-2xl border border-[#D8E1EE] dark:border-[#1B3050] bg-white dark:bg-[#0D1B33] overflow-hidden"
      >
        <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 divide-y sm:divide-y-0 sm:divide-x divide-[#E3EAF4] dark:divide-[#1B3050]">
          {/* KPI 1: Plano & Contrato (for all clients including APEX as client of the office) */}
          <div className="p-4 flex flex-col justify-between gap-2">
            <div className="flex items-center justify-between text-xs font-bold text-[#4A5E7A] dark:text-[#9DB2CE]">
              <span>
                {dash.isSelfOffice ? 'Plano Contábil (APEX)' : 'Plano Contratado'}
              </span>
              <FileSignature className="h-4 w-4 text-[#0F766E] dark:text-[#5EEAD4]" aria-hidden="true" />
            </div>
            {dash.primaryContract ? (
              <>
                <div className="text-lg font-extrabold text-[#0A1D3B] dark:text-[#F1F5FB] truncate">
                  {dash.primaryContract.planName}
                </div>
                <div className="text-xs font-mono-num text-[#5A6D88] dark:text-[#8FA4C2] flex flex-wrap items-center gap-x-2">
                  <strong className="text-[#0E7A54] dark:text-[#34D399]">
                    {brl(dash.primaryContract.valorMensal)}/mês
                  </strong>
                  <span aria-hidden="true">·</span>
                  <span>
                    {dash.primaryContract.statusLabel}
                    {dash.isSelfOffice ? ' · Op. interna' : ''}
                  </span>
                </div>
                <button
                  type="button"
                  onClick={onOpenPlansTab}
                  className="self-start inline-flex items-center gap-1 text-xs font-bold text-[#0F766E] dark:text-[#5EEAD4] hover:underline cursor-pointer"
                >
                  Ver contrato ({dash.primaryContract.codigo})
                  <ArrowRight className="h-3 w-3" aria-hidden="true" />
                </button>
              </>
            ) : (
              <>
                <div className="text-base font-bold text-[#5A6D88] dark:text-[#8FA4C2]">
                  {dash.isSelfOffice ? 'Escritório Próprio' : 'Sem plano vinculado'}
                </div>
                {dash.isSelfOffice && (
                  <div className="text-xs text-[#5A6D88] dark:text-[#8FA4C2]">
                    Contabilidade individual + Painel Geral integrado
                  </div>
                )}
                <button
                  type="button"
                  onClick={onOpenPlansTab}
                  className="self-start inline-flex items-center gap-1 text-xs font-bold text-[#0F766E] dark:text-[#5EEAD4] hover:underline cursor-pointer"
                >
                  {dash.isSelfOffice
                    ? 'Vincular plano contábil interno'
                    : 'Vincular plano e gerar contrato'}
                  <ArrowRight className="h-3 w-3" aria-hidden="true" />
                </button>
              </>
            )}
          </div>

          {/* KPI 2: Situação Financeira / Honorários */}
          <div className="p-4 flex flex-col justify-between gap-2">
            <div className="flex items-center justify-between text-xs font-bold text-[#4A5E7A] dark:text-[#9DB2CE]">
              <span>{dash.isSelfOffice ? 'Livro Caixa (Mês)' : 'Honorários em Aberto'}</span>
              <Wallet className="h-4 w-4 text-[#0E7A54] dark:text-[#34D399]" aria-hidden="true" />
            </div>
            {dash.isSelfOffice ? (
              <>
                <div
                  className={`font-mono-num tabular-nums text-xl font-extrabold ${
                    dash.accounting.bookkeepingNetMes < 0
                      ? 'text-[#B9382C] dark:text-[#F87171]'
                      : 'text-[#0E7A54] dark:text-[#34D399]'
                  }`}
                >
                  {brl(dash.accounting.bookkeepingNetMes)}
                </div>
                <div className="text-xs font-mono-num text-[#5A6D88] dark:text-[#8FA4C2]">
                  Entradas {brl(dash.accounting.bookkeepingInMes)} · Saídas{' '}
                  {brl(dash.accounting.bookkeepingOutMes)}
                </div>
              </>
            ) : (
              <>
                <div className="font-mono-num tabular-nums text-xl font-extrabold text-[#0A1D3B] dark:text-[#F1F5FB]">
                  {brl(dash.billing.totalAberto)}
                </div>
                <div className="flex flex-wrap items-center gap-x-2 text-xs">
                  <StatusLabel tone={dash.statusTone} label={dash.statusLabel} />
                  {dash.billing.totalEmAtraso > 0 ? (
                    <span className="font-mono-num font-bold text-[#B9382C] dark:text-[#F87171]">
                      Vencido: {brl(dash.billing.totalEmAtraso)}
                    </span>
                  ) : dash.billing.proximoVencimento ? (
                    <span className="font-mono-num text-[#5A6D88] dark:text-[#8FA4C2]">
                      Próx.: {formatDate(dash.billing.proximoVencimento)}
                    </span>
                  ) : null}
                </div>
                {(dash.ownFinancials.pagarEmAberto > 0 ||
                  dash.ownFinancials.receberEmAberto > 0) && (
                  <div className="text-[11px] font-mono-num text-[#5A6D88] dark:text-[#8FA4C2] pt-1 border-t border-[#EDF2FA] dark:border-[#192C4A]">
                    Próprio: Receber {brl(dash.ownFinancials.receberEmAberto)} · Pagar{' '}
                    {brl(dash.ownFinancials.pagarEmAberto)}
                  </div>
                )}
              </>
            )}
          </div>

          {/* KPI 3: Contabilidade (DRE & Balanço deste cliente) */}
          <div className="p-4 flex flex-col justify-between gap-2">
            <div className="flex items-center justify-between text-xs font-bold text-[#4A5E7A] dark:text-[#9DB2CE]">
              <span>Resultado Contábil (DRE)</span>
              <BarChart3 className="h-4 w-4 text-[#14366B] dark:text-[#8BB7F6]" aria-hidden="true" />
            </div>
            <div
              className={`font-mono-num tabular-nums text-xl font-extrabold ${
                dash.accounting.dreLucroLiquido < 0
                  ? 'text-[#B9382C] dark:text-[#F87171]'
                  : 'text-[#0E7A54] dark:text-[#34D399]'
              }`}
            >
              {brl(dash.accounting.dreLucroLiquido)}
            </div>
            <div className="text-xs font-mono-num text-[#5A6D88] dark:text-[#8FA4C2]">
              Receita {brl(dash.accounting.dreReceitaBruta)} · Ativo {brl(dash.accounting.totalAtivo)}
            </div>
          </div>

          {/* KPI 4: Guias & Documentos */}
          <div className="p-4 flex flex-col justify-between gap-2">
            <div className="flex items-center justify-between text-xs font-bold text-[#4A5E7A] dark:text-[#9DB2CE]">
              <span>Guias &amp; Documentos</span>
              <ClipboardCheck className="h-4 w-4 text-[#8A6512] dark:text-[#E5BD59]" aria-hidden="true" />
            </div>
            <div className="font-mono-num tabular-nums text-xl font-extrabold text-[#0A1D3B] dark:text-[#F1F5FB]">
              {dash.operations.docsCount} doc(s)
            </div>
            <div className="text-xs font-mono-num text-[#5A6D88] dark:text-[#8FA4C2]">
              {dash.operations.pendingGuidesCount > 0
                ? `${dash.operations.pendingGuidesCount} guia(s) pendente(s)`
                : 'Guias fiscais em dia'}
            </div>
          </div>
        </div>
      </section>

      {/* 2. Departmental Snapshot Grid (Contábil · Fiscal · Pessoal · Documentos) */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        {/* Contábil & Patrimonial */}
        <section className="rounded-2xl border border-[#D8E1EE] dark:border-[#1B3050] bg-white dark:bg-[#0D1B33] p-5 space-y-3">
          <div className="flex items-center justify-between gap-2 pb-2.5 border-b border-[#E3EAF4] dark:border-[#1B3050]">
            <div className="flex items-center gap-2">
              <Scale className="h-4 w-4 text-[#0F766E] dark:text-[#5EEAD4]" aria-hidden="true" />
              <h4 className="font-display text-sm font-extrabold text-[#0A1D3B] dark:text-[#F1F5FB]">
                Contabilidade &amp; Fluxo de Caixa
              </h4>
            </div>
            {onNavigateAccounting && (
              <button
                type="button"
                onClick={() => onNavigateAccounting(client.id, 'relatorios')}
                className="inline-flex items-center gap-1 text-xs font-bold text-[#0F766E] dark:text-[#5EEAD4] hover:underline cursor-pointer"
              >
                Abrir DRE / Balanço
                <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
              </button>
            )}
          </div>

          <dl className="grid grid-cols-2 gap-3 text-xs font-mono-num tabular-nums">
            <div>
              <dt className="font-sans text-[#5A6D88] dark:text-[#8FA4C2]">Partidas dobradas</dt>
              <dd className="mt-0.5 text-sm font-bold text-[#0A1D3B] dark:text-[#F1F5FB]">
                {dash.accounting.journalCount} lançamento(s)
              </dd>
            </div>
            <div>
              <dt className="font-sans text-[#5A6D88] dark:text-[#8FA4C2]">Livro Caixa ({dash.currentMonthLabel})</dt>
              <dd className="mt-0.5 text-sm font-bold text-[#0A1D3B] dark:text-[#F1F5FB]">
                {brl(dash.accounting.bookkeepingNetMes)} ({dash.accounting.bookkeepingCount})
              </dd>
            </div>
            <div>
              <dt className="font-sans text-[#5A6D88] dark:text-[#8FA4C2]">Ativo Total</dt>
              <dd className="mt-0.5 text-sm font-bold text-[#0A1D3B] dark:text-[#F1F5FB]">
                {brl(dash.accounting.totalAtivo)}
              </dd>
            </div>
            <div>
              <dt className="font-sans text-[#5A6D88] dark:text-[#8FA4C2]">Patrimônio Líquido</dt>
              <dd className="mt-0.5 text-sm font-bold text-[#0E7A54] dark:text-[#34D399]">
                {brl(dash.accounting.patrimonioLiquido)}
              </dd>
            </div>
          </dl>

          <div className="pt-2 border-t border-[#EDF2FA] dark:border-[#192C4A] flex flex-wrap gap-3 text-xs">
            {onNavigateAccounting && (
              <>
                <button
                  type="button"
                  onClick={() => onNavigateAccounting(client.id, 'lancamentos')}
                  className="inline-flex items-center gap-1 font-bold text-[#14366B] dark:text-[#8BB7F6] hover:underline cursor-pointer"
                >
                  <BookOpenCheck className="h-3.5 w-3.5" aria-hidden="true" />
                  Diário Contábil
                </button>
                <button
                  type="button"
                  onClick={() => onNavigateAccounting(client.id, 'escrituracao')}
                  className="inline-flex items-center gap-1 font-bold text-[#0F766E] dark:text-[#5EEAD4] hover:underline cursor-pointer"
                >
                  Fluxo de Caixa
                </button>
              </>
            )}
            {onNavigateFinanceReceivables && !dash.isSelfOffice && (
              <button
                type="button"
                onClick={onNavigateFinanceReceivables}
                className="inline-flex items-center gap-1 font-bold text-[#8A6512] dark:text-[#E5BD59] hover:underline cursor-pointer"
              >
                Ver cobranças
              </button>
            )}
          </div>
        </section>

        {/* Fiscal, Folha & Área do Cliente */}
        <section className="rounded-2xl border border-[#D8E1EE] dark:border-[#1B3050] bg-white dark:bg-[#0D1B33] p-5 space-y-3">
          <div className="flex items-center justify-between gap-2 pb-2.5 border-b border-[#E3EAF4] dark:border-[#1B3050]">
            <div className="flex items-center gap-2">
              <FileSpreadsheet className="h-4 w-4 text-[#8A6512] dark:text-[#E5BD59]" aria-hidden="true" />
              <h4 className="font-display text-sm font-extrabold text-[#0A1D3B] dark:text-[#F1F5FB]">
                Fiscal, Folha &amp; Área do Cliente
              </h4>
            </div>
            <button
              type="button"
              onClick={() => onGoToClientArea(client.id, 'espelho')}
              className="inline-flex items-center gap-1 text-xs font-bold text-[#0F766E] dark:text-[#5EEAD4] hover:underline cursor-pointer"
            >
              Abrir Raio-X
              <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          </div>

          <dl className="grid grid-cols-2 gap-3 text-xs font-mono-num tabular-nums">
            <div>
              <dt className="font-sans text-[#5A6D88] dark:text-[#8FA4C2]">Notas Fiscais (XML)</dt>
              <dd className="mt-0.5 text-sm font-bold text-[#0A1D3B] dark:text-[#F1F5FB]">
                {dash.fiscal.invoicesCount} nota(s) · {brl(dash.fiscal.saidasTotal)}
              </dd>
            </div>
            <div>
              <dt className="font-sans text-[#5A6D88] dark:text-[#8FA4C2]">Folha Mensal / DP</dt>
              <dd className="mt-0.5 text-sm font-bold text-[#0A1D3B] dark:text-[#F1F5FB]">
                {dash.hr.activeEmployeesCount} colab. · {brl(dash.hr.monthlyPayroll)}
              </dd>
            </div>
            <div>
              <dt className="font-sans text-[#5A6D88] dark:text-[#8FA4C2]">Documentos &amp; Guias</dt>
              <dd className="mt-0.5 text-sm font-bold text-[#0A1D3B] dark:text-[#F1F5FB]">
                {dash.operations.docsCount} arquivo(s) · {dash.operations.pendingGuidesCount} guia(s)
              </dd>
            </div>
            <div>
              <dt className="font-sans text-[#5A6D88] dark:text-[#8FA4C2]">Solicitações abertas</dt>
              <dd className="mt-0.5 text-sm font-bold text-[#0A1D3B] dark:text-[#F1F5FB]">
                {dash.operations.pendingDocRequestsCount + dash.hr.openRequestsCount + dash.operations.openTicketsCount}{' '}
                item(ns)
              </dd>
            </div>
          </dl>

          <div className="pt-2 border-t border-[#EDF2FA] dark:border-[#192C4A] flex flex-wrap gap-3 text-xs">
            {onNavigateFiscal && (
              <button
                type="button"
                onClick={() => onNavigateFiscal(client.id)}
                className="inline-flex items-center gap-1 font-bold text-[#8A6512] dark:text-[#E5BD59] hover:underline cursor-pointer"
              >
                <FileSpreadsheet className="h-3.5 w-3.5" aria-hidden="true" />
                Módulo Fiscal
              </button>
            )}
            {onNavigateHr && (
              <button
                type="button"
                onClick={() => onNavigateHr(client.id)}
                className="inline-flex items-center gap-1 font-bold text-[#14366B] dark:text-[#8BB7F6] hover:underline cursor-pointer"
              >
                <Users className="h-3.5 w-3.5" aria-hidden="true" />
                Folha / Pessoal
              </button>
            )}
            <button
              type="button"
              onClick={() => onGoToClientArea(client.id, 'docs')}
              className="inline-flex items-center gap-1 font-bold text-[#0F766E] dark:text-[#5EEAD4] hover:underline cursor-pointer"
            >
              <FolderOpen className="h-3.5 w-3.5" aria-hidden="true" />
              Documentos
            </button>
            {onOpenClientSimulator && client.pt?.on && !dash.isSelfOffice && (
              <button
                type="button"
                onClick={() => onOpenClientSimulator(client.id)}
                className="inline-flex items-center gap-1 font-bold text-[#0E7A54] dark:text-[#34D399] hover:underline cursor-pointer"
              >
                <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
                Simular Portal
              </button>
            )}
          </div>
        </section>
      </div>
    </div>
  );
}
