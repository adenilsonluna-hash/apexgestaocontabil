import { useMemo, useState } from 'react';
import {
  ArrowDownCircle,
  ArrowLeftRight,
  ArrowUpCircle,
  Calendar,
  FileBarChart2,
  Filter,
  TrendingUp,
  Users,
  Truck,
  Wallet,
} from 'lucide-react';
import { AppState, Client } from '../types/apex';
import { brl, formatDate, todayIso } from '../utils/format';
import {
  buildCompanyFinancialSnapshot,
  CashFlowGranularity,
  getBillRemainingAmount,
  UnifiedBillStatus,
} from '../utils/unifiedFinancialEngine';
import { ClientSettlementAuditRecord } from '../utils/clientSettlementAudit';
import {
  buildSettlementReceiptContextFromPortalBill,
  SettlementReceiptContext,
} from '../utils/settlementReceipt';
import { ClientSettlementAuditPanel } from './ClientSettlementAuditPanel';
import { PreviewTarget } from './FilePreviewModal';
import { SettlementReceiptModal } from './SettlementReceiptModal';

interface ClientFinancialHubDashboardProps {
  client: Client;
  state: AppState;
  onNavigateTab?: (
    tab:
      | 'contas_receber'
      | 'contas_pagar'
      | 'escrituracao'
      | 'clientes'
      | 'fornecedores'
      | 'relatorios_fin',
  ) => void;
  onUpdateState?: (updater: (prev: AppState) => AppState, auditAction?: string) => void;
  onPreviewFile?: (target: PreviewTarget) => void;
  onNotify?: (msg: string, isOk?: boolean) => void;
}

export function ClientFinancialHubDashboard({
  client,
  state,
  onNavigateTab,
  onUpdateState,
  onPreviewFile,
  onNotify,
}: ClientFinancialHubDashboardProps) {
  const [auditReceiptContext, setAuditReceiptContext] =
    useState<SettlementReceiptContext | null>(null);
  const today = todayIso();
  const [selectedMonth, setSelectedMonth] = useState<string>(today.slice(0, 7));
  const [statusFilter, setStatusFilter] = useState<'todos' | UnifiedBillStatus>('todos');
  const [partyFilter, setPartyFilter] = useState('');
  const [categoryFilter, setCategoryFilter] = useState('todas');
  const [granularity, setGranularity] = useState<CashFlowGranularity>('mensal');

  const availableCategories = useMemo(() => {
    const cats = new Set<string>();
    (state.clientFinancialBills || [])
      .filter((b) => b.cli === client.id)
      .forEach((b) => {
        if (b.categoria) cats.add(b.categoria);
      });
    (state.bookkeepingEntries || [])
      .filter((e) => e.cli === client.id)
      .forEach((e) => {
        if (e.categoria) cats.add(e.categoria);
      });
    return Array.from(cats).sort((a, b) => a.localeCompare(b));
  }, [state.clientFinancialBills, state.bookkeepingEntries, client.id]);

  const snapshot = useMemo(
    () =>
      buildCompanyFinancialSnapshot(
        state,
        client.id,
        {
          month: selectedMonth || undefined,
          status: statusFilter,
          contraparte: partyFilter || undefined,
          categoria: categoryFilter !== 'todas' ? categoryFilter : undefined,
          granularity,
        },
        today,
      ),
    [state, client.id, selectedMonth, statusFilter, partyFilter, categoryFilter, granularity, today],
  );

  return (
    <div className="space-y-5" data-testid="client-financial-hub-dashboard">
      {/* Header & Quick Module Actions */}
      <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F1A2E] p-4 sm:p-5">
        <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
          <div className="min-w-0">
            <div className="text-[11px] font-bold uppercase tracking-wider text-teal-700 dark:text-teal-400">
              Painel Financeiro Individualizado · {client.nome}
            </div>
            <h2 className="font-display text-lg sm:text-xl font-extrabold text-slate-900 dark:text-white mt-0.5">
              Visão Financeira e Fluxo de Caixa (Previsto × Realizado)
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
              Contas em aberto entram somente na projeção prevista; o saldo realizado considera apenas movimentações efetivamente pagas ou recebidas.
            </p>
          </div>

          {onNavigateTab && (
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                data-testid="hub-goto-receber"
                onClick={() => onNavigateTab('contas_receber')}
                className="inline-flex items-center gap-1.5 rounded-xl bg-teal-700 hover:bg-teal-800 text-white px-3 py-2 text-xs font-bold transition cursor-pointer"
              >
                <ArrowUpCircle className="h-3.5 w-3.5" />
                Contas a Receber
              </button>
              <button
                type="button"
                data-testid="hub-goto-pagar"
                onClick={() => onNavigateTab('contas_pagar')}
                className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 hover:bg-slate-50 dark:hover:bg-slate-700 text-slate-800 dark:text-slate-100 px-3 py-2 text-xs font-bold transition cursor-pointer"
              >
                <ArrowDownCircle className="h-3.5 w-3.5 text-rose-600 dark:text-rose-400" />
                Contas a Pagar
              </button>
              <button
                type="button"
                onClick={() => onNavigateTab('escrituracao')}
                className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 hover:bg-slate-50 dark:hover:bg-slate-700 text-slate-800 dark:text-slate-100 px-3 py-2 text-xs font-bold transition cursor-pointer"
              >
                <Wallet className="h-3.5 w-3.5 text-teal-600 dark:text-teal-400" />
                Entradas e Saídas
              </button>
              <button
                type="button"
                onClick={() => onNavigateTab('clientes')}
                className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 dark:border-slate-700 px-2.5 py-2 text-xs font-semibold text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 transition cursor-pointer"
              >
                <Users className="h-3.5 w-3.5" />
                Clientes
              </button>
              <button
                type="button"
                onClick={() => onNavigateTab('fornecedores')}
                className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 dark:border-slate-700 px-2.5 py-2 text-xs font-semibold text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 transition cursor-pointer"
              >
                <Truck className="h-3.5 w-3.5" />
                Fornecedores
              </button>
              <button
                type="button"
                onClick={() => onNavigateTab('relatorios_fin')}
                className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 dark:border-slate-700 px-2.5 py-2 text-xs font-semibold text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 transition cursor-pointer"
              >
                <FileBarChart2 className="h-3.5 w-3.5" />
                Relatórios
              </button>
            </div>
          )}
        </div>

        {/* Filters Row */}
        <div className="mt-4 pt-4 border-t border-slate-200/80 dark:border-slate-800 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-2.5">
          <div>
            <label className="block text-[11px] font-semibold text-slate-500 dark:text-slate-400 mb-1">
              Período (Mês)
            </label>
            <div className="flex items-center gap-1.5">
              <input
                type="month"
                value={selectedMonth}
                onChange={(e) => setSelectedMonth(e.target.value)}
                className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-1.5 text-xs text-slate-900 dark:text-slate-100"
              />
              {selectedMonth && (
                <button
                  type="button"
                  onClick={() => setSelectedMonth('')}
                  title="Exibir todos os períodos"
                  className="shrink-0 rounded-xl border border-slate-200 dark:border-slate-700 px-2 py-1.5 text-[11px] font-semibold text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                >
                  Todos
                </button>
              )}
            </div>
          </div>

          <div>
            <label className="block text-[11px] font-semibold text-slate-500 dark:text-slate-400 mb-1">
              Situação
            </label>
            <select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value as 'todos' | UnifiedBillStatus)}
              className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-1.5 text-xs text-slate-900 dark:text-slate-100"
            >
              <option value="todos">Todas as situações</option>
              <option value="aberto">Em aberto / A vencer</option>
              <option value="parcial">Parcialmente liquidada</option>
              <option value="vencido">Vencidas</option>
              <option value="quitado">Pagas / Recebidas</option>
              <option value="cancelado">Canceladas</option>
            </select>
          </div>

          <div>
            <label className="block text-[11px] font-semibold text-slate-500 dark:text-slate-400 mb-1">
              Cliente / Fornecedor
            </label>
            <input
              type="text"
              value={partyFilter}
              onChange={(e) => setPartyFilter(e.target.value)}
              placeholder="Filtrar contraparte..."
              className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-1.5 text-xs text-slate-900 dark:text-slate-100"
            />
          </div>

          <div>
            <label className="block text-[11px] font-semibold text-slate-500 dark:text-slate-400 mb-1">
              Categoria
            </label>
            <select
              value={categoryFilter}
              onChange={(e) => setCategoryFilter(e.target.value)}
              className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-1.5 text-xs text-slate-900 dark:text-slate-100"
            >
              <option value="todas">Todas as categorias</option>
              {availableCategories.map((cat) => (
                <option key={cat} value={cat}>
                  {cat}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="block text-[11px] font-semibold text-slate-500 dark:text-slate-400 mb-1">
              Projeção do Fluxo
            </label>
            <div className="grid grid-cols-3 gap-1 rounded-xl bg-slate-100 dark:bg-slate-900 p-0.5 border border-slate-200 dark:border-slate-800">
              {(
                [
                  { id: 'diario', label: 'Diário' },
                  { id: 'semanal', label: 'Semanal' },
                  { id: 'mensal', label: 'Mensal' },
                ] as const
              ).map((g) => (
                <button
                  key={g.id}
                  type="button"
                  onClick={() => setGranularity(g.id)}
                  className={`rounded-lg py-1 text-[11px] font-bold transition cursor-pointer ${
                    granularity === g.id
                      ? 'bg-white dark:bg-slate-800 text-teal-700 dark:text-teal-300 shadow-xs'
                      : 'text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200'
                  }`}
                >
                  {g.label}
                </button>
              ))}
            </div>
          </div>
        </div>
      </div>

      {/* 7 Mandatory Cash Flow Indicators: Previsto vs Realizado */}
      <section className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F1A2E] overflow-hidden">
        <div className="px-4 sm:px-5 py-3 border-b border-slate-200/80 dark:border-slate-800 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 text-xs font-extrabold uppercase tracking-wider text-slate-700 dark:text-slate-200">
            <TrendingUp className="h-4 w-4 text-teal-600 dark:text-teal-400" />
            <span>Fluxo de Caixa — Realizado × Previsto</span>
          </div>
          <span className="text-[11px] text-slate-500 dark:text-slate-400">
            Sem duplicidade entre Contas e Caixa
          </span>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-7 divide-y sm:divide-y-0 sm:divide-x divide-slate-200/80 dark:divide-slate-800">
          <div className="p-3.5" data-testid="kpi-saldo-inicial">
            <div className="text-[11px] font-semibold text-slate-500 dark:text-slate-400">
              Saldo Inicial
            </div>
            <div className="font-mono tabular-nums text-base font-extrabold text-slate-900 dark:text-white mt-1">
              {brl(snapshot.saldoInicial)}
            </div>
            <div className="text-[10px] text-slate-400 mt-0.5">Realizado anterior</div>
          </div>

          <div className="p-3.5" data-testid="kpi-entradas-realizadas">
            <div className="text-[11px] font-semibold text-emerald-700 dark:text-emerald-400">
              Entradas Realizadas
            </div>
            <div className="font-mono tabular-nums text-base font-extrabold text-emerald-700 dark:text-emerald-300 mt-1">
              {brl(snapshot.entradasRealizadas)}
            </div>
            <div className="text-[10px] text-slate-400 mt-0.5">Recebimentos efetivados</div>
          </div>

          <div className="p-3.5" data-testid="kpi-saidas-realizadas">
            <div className="text-[11px] font-semibold text-rose-700 dark:text-rose-400">
              Saídas Realizadas
            </div>
            <div className="font-mono tabular-nums text-base font-extrabold text-rose-700 dark:text-rose-300 mt-1">
              {brl(snapshot.saidasRealizadas)}
            </div>
            <div className="text-[10px] text-slate-400 mt-0.5">Pagamentos efetivados</div>
          </div>

          <div className="p-3.5 bg-slate-50/70 dark:bg-slate-900/40" data-testid="kpi-saldo-realizado">
            <div className="text-[11px] font-bold text-slate-700 dark:text-slate-200">
              Saldo Realizado
            </div>
            <div
              className={`font-mono tabular-nums text-base font-extrabold mt-1 ${
                snapshot.saldoRealizado >= 0
                  ? 'text-teal-700 dark:text-teal-300'
                  : 'text-rose-700 dark:text-rose-400'
              }`}
            >
              {brl(snapshot.saldoRealizado)}
            </div>
            <div className="text-[10px] text-slate-500 mt-0.5">Disponível efetivo</div>
          </div>

          <div className="p-3.5" data-testid="kpi-entradas-previstas">
            <div className="text-[11px] font-semibold text-sky-700 dark:text-sky-400">
              Entradas Previstas
            </div>
            <div className="font-mono tabular-nums text-base font-extrabold text-sky-700 dark:text-sky-300 mt-1">
              {brl(snapshot.entradasPrevistas)}
            </div>
            <div className="text-[10px] text-slate-400 mt-0.5">A receber em aberto</div>
          </div>

          <div className="p-3.5" data-testid="kpi-saidas-previstas">
            <div className="text-[11px] font-semibold text-amber-700 dark:text-amber-400">
              Saídas Previstas
            </div>
            <div className="font-mono tabular-nums text-base font-extrabold text-amber-700 dark:text-amber-300 mt-1">
              {brl(snapshot.saidasPrevistas)}
            </div>
            <div className="text-[10px] text-slate-400 mt-0.5">A pagar em aberto</div>
          </div>

          <div className="p-3.5 bg-teal-50/50 dark:bg-teal-950/25" data-testid="kpi-saldo-previsto">
            <div className="text-[11px] font-bold text-teal-800 dark:text-teal-300">
              Saldo Previsto
            </div>
            <div
              className={`font-mono tabular-nums text-base font-extrabold mt-1 ${
                snapshot.saldoPrevisto >= 0
                  ? 'text-teal-800 dark:text-teal-200'
                  : 'text-rose-700 dark:text-rose-400'
              }`}
            >
              {brl(snapshot.saldoPrevisto)}
            </div>
            <div className="text-[10px] text-teal-700/80 dark:text-teal-400/80 mt-0.5">
              Realizado + Projeção
            </div>
          </div>
        </div>
      </section>

      {/* Remaining 6 Bill Indicators (Completing all 12 Client Financial Dashboard KPIs) */}
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F1A2E] p-3.5">
          <div className="text-[11px] font-semibold text-slate-500 dark:text-slate-400">
            Total Contas a Receber
          </div>
          <div className="font-mono tabular-nums text-base font-extrabold text-slate-900 dark:text-white mt-1">
            {brl(snapshot.totalContasReceber)}
          </div>
          <div className="text-[11px] text-slate-500 mt-0.5">
            {snapshot.qtdContasReceberAbertas} título(s) em aberto
          </div>
        </div>

        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F1A2E] p-3.5">
          <div className="text-[11px] font-semibold text-slate-500 dark:text-slate-400">
            Total Contas a Pagar
          </div>
          <div className="font-mono tabular-nums text-base font-extrabold text-slate-900 dark:text-white mt-1">
            {brl(snapshot.totalContasPagar)}
          </div>
          <div className="text-[11px] text-slate-500 mt-0.5">
            {snapshot.qtdContasPagarAbertas} título(s) em aberto
          </div>
        </div>

        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F1A2E] p-3.5">
          <div className="text-[11px] font-semibold text-emerald-700 dark:text-emerald-400">
            Total Recebido
          </div>
          <div className="font-mono tabular-nums text-base font-extrabold text-emerald-700 dark:text-emerald-300 mt-1">
            {brl(snapshot.totalRecebido)}
          </div>
          <div className="text-[11px] text-slate-500 mt-0.5">Baixas de recebimento</div>
        </div>

        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F1A2E] p-3.5">
          <div className="text-[11px] font-semibold text-rose-700 dark:text-rose-400">
            Total Pago
          </div>
          <div className="font-mono tabular-nums text-base font-extrabold text-rose-700 dark:text-rose-300 mt-1">
            {brl(snapshot.totalPago)}
          </div>
          <div className="text-[11px] text-slate-500 mt-0.5">Baixas de pagamento</div>
        </div>

        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F1A2E] p-3.5">
          <div className="text-[11px] font-semibold text-rose-700 dark:text-rose-400">
            Contas Vencidas
          </div>
          <div className="font-mono tabular-nums text-base font-extrabold text-rose-700 dark:text-rose-300 mt-1">
            {brl(snapshot.contasVencidas)}
          </div>
          <div className="text-[11px] text-slate-500 mt-0.5">
            {snapshot.qtdVencidas} vencida(s)
          </div>
        </div>

        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F1A2E] p-3.5">
          <div className="text-[11px] font-semibold text-teal-700 dark:text-teal-400">
            Contas a Vencer
          </div>
          <div className="font-mono tabular-nums text-base font-extrabold text-teal-700 dark:text-teal-300 mt-1">
            {brl(snapshot.contasAVencer)}
          </div>
          <div className="text-[11px] text-slate-500 mt-0.5">
            {snapshot.qtdAVencer} a vencer · {snapshot.qtdParciais} parcial(is)
          </div>
        </div>
      </div>

      {/* Projections Table (Daily / Weekly / Monthly) & Movement History */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-4">
        {/* Projections */}
        <section className="xl:col-span-7 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F1A2E] overflow-hidden">
          <div className="px-4 py-3 border-b border-slate-200/80 dark:border-slate-800 flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-xs font-extrabold text-slate-800 dark:text-slate-100">
              <Calendar className="h-4 w-4 text-teal-600 dark:text-teal-400" />
              <span>
                Projeção {granularity === 'diario' ? 'Diária' : granularity === 'semanal' ? 'Semanal' : 'Mensal'} de Fluxo de Caixa
              </span>
            </div>
            <span className="text-[11px] font-mono text-slate-500">
              {snapshot.projections.length} período(s)
            </span>
          </div>

          <div className="overflow-x-auto">
            {snapshot.projections.length === 0 ? (
              <div className="p-8 text-center text-xs text-slate-500 dark:text-slate-400">
                Nenhuma movimentação prevista ou realizada no filtro selecionado.
              </div>
            ) : (
              <table className="w-full text-xs">
                <thead className="bg-slate-50 dark:bg-slate-900/70 text-[11px] text-slate-500 dark:text-slate-400">
                  <tr>
                    <th className="text-left font-semibold px-3.5 py-2.5">Período</th>
                    <th className="text-right font-semibold px-3 py-2.5">Ent. Real.</th>
                    <th className="text-right font-semibold px-3 py-2.5">Saí. Real.</th>
                    <th className="text-right font-semibold px-3 py-2.5">Ent. Prev.</th>
                    <th className="text-right font-semibold px-3 py-2.5">Saí. Prev.</th>
                    <th className="text-right font-semibold px-3 py-2.5">Saldo Real.</th>
                    <th className="text-right font-semibold px-3.5 py-2.5">Saldo Prev.</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80 font-mono tabular-nums">
                  {snapshot.projections.map((row) => (
                    <tr
                      key={row.key}
                      className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40 transition"
                    >
                      <td className="px-3.5 py-2.5 font-sans font-semibold text-slate-800 dark:text-slate-100 whitespace-nowrap">
                        {row.label}
                      </td>
                      <td className="px-3 py-2.5 text-right text-emerald-700 dark:text-emerald-400">
                        {brl(row.entradasRealizadas)}
                      </td>
                      <td className="px-3 py-2.5 text-right text-rose-700 dark:text-rose-400">
                        {brl(row.saidasRealizadas)}
                      </td>
                      <td className="px-3 py-2.5 text-right text-sky-700 dark:text-sky-400">
                        {brl(row.entradasPrevistas)}
                      </td>
                      <td className="px-3 py-2.5 text-right text-amber-700 dark:text-amber-400">
                        {brl(row.saidasPrevistas)}
                      </td>
                      <td className="px-3 py-2.5 text-right font-bold text-slate-900 dark:text-white">
                        {brl(row.saldoRealizadoAcumulado)}
                      </td>
                      <td className="px-3.5 py-2.5 text-right font-bold text-teal-700 dark:text-teal-300">
                        {brl(row.saldoPrevistoAcumulado)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
        </section>

        {/* Unified Movement History */}
        <section className="xl:col-span-5 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F1A2E] overflow-hidden">
          <div className="px-4 py-3 border-b border-slate-200/80 dark:border-slate-800 flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-xs font-extrabold text-slate-800 dark:text-slate-100">
              <Filter className="h-4 w-4 text-teal-600 dark:text-teal-400" />
              <span>Histórico de Movimentações</span>
            </div>
            <span className="text-[11px] font-mono text-slate-500">
              {snapshot.history.length} item(ns)
            </span>
          </div>

          <div className="divide-y divide-slate-100 dark:divide-slate-800/80 max-h-[380px] overflow-y-auto">
            {snapshot.history.length === 0 ? (
              <div className="p-8 text-center text-xs text-slate-500 dark:text-slate-400">
                Nenhuma movimentação encontrada para esta empresa no período.
              </div>
            ) : (
              snapshot.history.slice(0, 30).map((item) => (
                <div
                  key={item.id}
                  className="px-4 py-2.5 flex items-center justify-between gap-3 hover:bg-slate-50/70 dark:hover:bg-slate-800/40"
                >
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-900 dark:text-white truncate">
                      <span className="truncate">{item.descricao}</span>
                      {item.intercompanyOpId && (
                        <span
                          title={`Operação interempresas ${item.intercompanyOpId}`}
                          className="inline-flex items-center gap-1 text-[10px] font-mono font-bold text-indigo-700 dark:text-indigo-300 shrink-0"
                        >
                          <ArrowLeftRight className="h-3 w-3" />
                          {item.intercompanyOpId}
                        </span>
                      )}
                    </div>
                    <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate mt-0.5">
                      {formatDate(item.date)} · {item.statusLabel}
                      {item.contraparte ? ` · ${item.contraparte}` : ''}
                      {item.baixadoPor ? ` · Baixado por: ${item.baixadoPor}` : ''}
                    </div>
                  </div>
                  <div
                    className={`font-mono tabular-nums text-xs font-extrabold whitespace-nowrap ${
                      item.kind === 'previsto'
                        ? item.direction === 'entrada'
                          ? 'text-sky-700 dark:text-sky-400'
                          : 'text-amber-700 dark:text-amber-400'
                        : item.direction === 'entrada'
                          ? 'text-emerald-700 dark:text-emerald-400'
                          : 'text-rose-700 dark:text-rose-400'
                    }`}
                  >
                    {item.direction === 'entrada' ? '+' : '-'} {brl(item.valor)}
                  </div>
                </div>
              ))
            )}
          </div>
        </section>
      </div>

      {/* Detailed Settlement Audit Trail for Contas a Pagar & Contas a Receber */}
      <ClientSettlementAuditPanel
        client={client}
        bills={state.clientFinancialBills}
        defaultTipoFilter="todos"
        onOpenReceiptPdf={(record: ClientSettlementAuditRecord) => {
          const ctx = buildSettlementReceiptContextFromPortalBill(
            state,
            record.bill,
            client,
            {
              date: record.dataBaixa,
              forma: record.formaPagamento,
              notes: record.observacoes,
              receiptNumber: record.reciboNumero,
              settledBy: record.baixadoPor,
              settledAtIso: record.baixadoEmIso,
              amount: record.valorBaixado,
              originalAmount: record.valorOriginal,
              remainingAfter: getBillRemainingAmount(record.bill),
            },
          );
          setAuditReceiptContext(ctx);
        }}
      />

      <SettlementReceiptModal
        open={Boolean(auditReceiptContext)}
        state={state}
        context={auditReceiptContext}
        autoShowInlinePdf
        onClose={() => setAuditReceiptContext(null)}
        onUpdateState={onUpdateState}
        onPreviewFile={onPreviewFile}
        onNotify={onNotify || (() => undefined)}
      />
    </div>
  );
}
