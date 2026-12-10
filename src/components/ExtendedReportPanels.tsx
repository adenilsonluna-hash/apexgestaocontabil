import { Eye, FileText } from 'lucide-react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Legend,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { AppState } from '../types/apex';
import {
  buildClientExecutiveDossierReport,
  CommercialSupportReport,
  FiscalAccountingReport,
  OperationalSatisfactionReport,
} from '../utils/extendedReports';
import { brl, formatDate } from '../utils/format';
import { KpiCard, StatusLabel } from './StatusBadge';

const formatTimestamp = (ts: number): string => {
  if (!Number.isFinite(ts) || ts <= 0) return '—';
  return new Date(ts).toLocaleString('pt-BR', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
};

const compactBrl = (v: number): string => {
  if (v === 0) return 'R$ 0';
  if (Math.abs(v) >= 1000) {
    const k = Math.round((v / 1000) * 10) / 10;
    return `R$ ${Number.isInteger(k) ? k : k.toFixed(1).replace('.', ',')}k`;
  }
  return `R$ ${Math.round(v)}`;
};

// ---------------------------------------------------------------------------
// 1. FISCAL, CONTÁBIL E LIVRO CAIXA
// ---------------------------------------------------------------------------

export function FiscalAccountingReportPanel({
  report,
}: {
  report: FiscalAccountingReport;
}) {
  const chartData = report.byClient.slice(0, 8).map((c) => ({
    name: c.clientName.length > 16 ? `${c.clientName.slice(0, 15)}…` : c.clientName,
    entradasFiscais: c.notasEntradaTotal,
    saidasFiscais: c.notasSaidaTotal,
    livroSaldo: c.livroCaixaSaldo,
  }));

  const taxRows = [
    { nome: 'ICMS', valor: report.impostosDetalhados.icms },
    { nome: 'ISS', valor: report.impostosDetalhados.iss },
    { nome: 'PIS', valor: report.impostosDetalhados.pis },
    { nome: 'COFINS', valor: report.impostosDetalhados.cofins },
    { nome: 'IPI', valor: report.impostosDetalhados.ipi },
    { nome: 'IRPJ / IRRF', valor: report.impostosDetalhados.ir },
    { nome: 'CSLL', valor: report.impostosDetalhados.csll },
    { nome: 'INSS', valor: report.impostosDetalhados.inss },
  ];

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
        <KpiCard
          title="Movimento fiscal (Saídas)"
          value={brl(report.totalSaidasFiscais)}
          subtitle={`${report.totalNotasCount} XML(s) · Entradas ${brl(report.totalEntradasFiscais)}`}
          accentColor="#0D7B7B"
        />
        <KpiCard
          title="Impostos destacados"
          value={brl(report.totalImpostosDestacados)}
          subtitle={`${report.totalNFeCount} NF-e · ${report.totalNFSeCount} NFS-e`}
          accentColor="#B86E00"
        />
        <KpiCard
          title="Saldo Livro Caixa"
          value={brl(report.livroCaixaSaldo)}
          subtitle={`${report.livroCaixaCount} lançamento(s) · Entr. ${brl(report.livroCaixaEntradas)}`}
          accentColor={report.livroCaixaSaldo >= 0 ? '#0E7A4F' : '#B03A2E'}
        />
        <KpiCard
          title="Obrigações e Contábil"
          value={`${report.taxRemindersPagosMesAtual}/${report.taxRemindersTotal}`}
          subtitle={`${report.journalEntriesCount} partidas dobradas · Estoque ${brl(report.inventoryTotalValue)}`}
          accentColor="#0B4A6F"
        />
      </div>

      <div className="grid grid-cols-1 xl:grid-cols-3 gap-4">
        <section className="xl:col-span-2 rounded-xl border border-[#D4E2EA] dark:border-[#1E3B4F] bg-white dark:bg-[#0D1E31] p-4 space-y-3">
          <div>
            <h3 className="text-sm font-extrabold text-[#0B1F40] dark:text-[#EDF4F8]">
              Volume Fiscal por Empresa (Entradas × Saídas)
            </h3>
            <p className="text-xs text-[#4B5A73] dark:text-[#9AB2C4]">
              Comparativo das notas fiscais (NF-e e NFS-e) registradas no período por cliente.
            </p>
          </div>
          {chartData.some((d) => d.entradasFiscais > 0 || d.saidasFiscais > 0) ? (
            <div className="w-full h-[260px] min-w-0" data-testid="fiscal-recharts-bar">
              <ResponsiveContainer width="100%" height={260} minWidth={0}>
                <BarChart data={chartData} margin={{ top: 10, right: 12, left: 4, bottom: 4 }}>
                  <CartesianGrid stroke="var(--chart-grid)" strokeDasharray="3 3" vertical={false} />
                  <XAxis
                    dataKey="name"
                    axisLine={false}
                    tickLine={false}
                    tick={{ fill: 'var(--chart-axis)', fontSize: 11 }}
                  />
                  <YAxis
                    axisLine={false}
                    tickLine={false}
                    width={64}
                    tickFormatter={compactBrl}
                    tick={{ fill: 'var(--chart-axis)', fontSize: 11 }}
                  />
                  <Tooltip formatter={(val) => brl(Number(val ?? 0))} />
                  <Legend wrapperStyle={{ fontSize: '12px' }} />
                  <Bar
                    dataKey="saidasFiscais"
                    name="Saídas (Faturamento NF)"
                    fill="#0E7A4F"
                    radius={[5, 5, 0, 0]}
                    maxBarSize={30}
                    isAnimationActive={false}
                  />
                  <Bar
                    dataKey="entradasFiscais"
                    name="Entradas (Compras NF)"
                    fill="#0B4A6F"
                    radius={[5, 5, 0, 0]}
                    maxBarSize={30}
                    isAnimationActive={false}
                  />
                </BarChart>
              </ResponsiveContainer>
            </div>
          ) : (
            <div className="h-[200px] flex items-center justify-center text-sm text-[#4B5A73] dark:text-[#9AB2C4] rounded-lg bg-[#F5F9FB] dark:bg-[#081524] border border-dashed border-[#D4E2EA] dark:border-[#1E3B4F]">
              Nenhuma nota fiscal importada no período selecionado.
            </div>
          )}
        </section>

        <section className="rounded-xl border border-[#D4E2EA] dark:border-[#1E3B4F] bg-white dark:bg-[#0D1E31] overflow-hidden">
          <div className="px-4 py-3 border-b border-[#E0E4EC] dark:border-[#1E3B4F]">
            <h3 className="text-sm font-extrabold text-[#0B1F40] dark:text-[#EDF4F8]">
              Resumo de Tributos e Diário Contábil
            </h3>
          </div>
          <div className="divide-y divide-[#E0E4EC] dark:divide-[#1E3B4F] text-xs">
            {taxRows.map((t) => (
              <div key={t.nome} className="px-4 py-2 flex items-center justify-between">
                <span className="font-semibold text-[#4B5A73] dark:text-[#B3BFD3]">{t.nome}</span>
                <span className="font-mono-num font-bold text-[#0B1F40] dark:text-[#EDF4F8]">
                  {brl(t.valor)}
                </span>
              </div>
            ))}
            <div className="px-4 py-2.5 bg-[#F5F9FB] dark:bg-[#081524] flex items-center justify-between">
              <span className="font-bold">Diário (Débitos / Créditos)</span>
              <span className="font-mono-num font-bold text-[#0D7B7B] dark:text-[#5EEAD4]">
                {brl(report.journalTotalDebitos)} / {brl(report.journalTotalCreditos)}
              </span>
            </div>
            <div className="px-4 py-2.5 flex items-center justify-between">
              <span className="font-bold">Receita MEI informada ({report.meiReportsCount})</span>
              <span className="font-mono-num font-bold">{brl(report.meiTotalRevenue)}</span>
            </div>
          </div>
        </section>
      </div>

      <section className="space-y-2">
        <h3 className="text-sm font-extrabold text-[#0B1F40] dark:text-[#EDF4F8]">
          Consolidado Fiscal, Contábil e Inventário por Cliente
        </h3>
        <div className="rounded-xl border border-[#D4E2EA] dark:border-[#1E3B4F] bg-white dark:bg-[#0D1E31] overflow-x-auto">
          {report.byClient.length > 0 ? (
            <table className="w-full text-sm border-collapse min-w-[820px]">
              <thead>
                <tr className="bg-[#F1F5F8] dark:bg-[#11263C] text-left text-xs font-bold uppercase tracking-wider text-[#4B5A73] dark:text-[#9AB2C4]">
                  <th className="px-4 py-2.5">Cliente</th>
                  <th className="px-3 py-2.5 text-right">NF Saídas</th>
                  <th className="px-3 py-2.5 text-right">NF Entradas</th>
                  <th className="px-3 py-2.5 text-right">Impostos NF</th>
                  <th className="px-3 py-2.5 text-right">Saldo Livro Caixa</th>
                  <th className="px-3 py-2.5 text-right">Lanç. Contábeis</th>
                  <th className="px-3 py-2.5 text-right">Obrigações Mês</th>
                  <th className="px-4 py-2.5 text-right">Estoque</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E0E4EC] dark:divide-[#1E3B4F]">
                {report.byClient.map((c) => (
                  <tr key={c.clientId}>
                    <td className="px-4 py-2.5 font-semibold">{c.clientName}</td>
                    <td className="px-3 py-2.5 text-right font-mono-num">
                      {brl(c.notasSaidaTotal)}
                    </td>
                    <td className="px-3 py-2.5 text-right font-mono-num">
                      {brl(c.notasEntradaTotal)}
                    </td>
                    <td className="px-3 py-2.5 text-right font-mono-num">
                      {brl(c.impostosDestacados)}
                    </td>
                    <td
                      className={`px-3 py-2.5 text-right font-mono-num font-bold ${
                        c.livroCaixaSaldo < 0
                          ? 'text-[#B03A2E] dark:text-[#F07B6E]'
                          : 'text-[#0E7A4F] dark:text-[#4CC38A]'
                      }`}
                    >
                      {brl(c.livroCaixaSaldo)}
                    </td>
                    <td className="px-3 py-2.5 text-right font-mono-num">
                      {c.lancamentosContabeis}
                    </td>
                    <td className="px-3 py-2.5 text-right font-mono-num">
                      {c.obrigacoesPagasMes}/{c.obrigacoesAtivas}
                    </td>
                    <td className="px-4 py-2.5 text-right font-mono-num">
                      {brl(c.estoqueValorTotal)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          ) : (
            <div className="p-6 text-center text-sm text-[#4B5A73] dark:text-[#9AB2C4]">
              Sem registros fiscais, contábeis ou de livro caixa no período.
            </div>
          )}
        </div>
      </section>
    </div>
  );
}

// ---------------------------------------------------------------------------
// 2. COMERCIAL, ORÇAMENTOS E APOIO SOCIETÁRIO
// ---------------------------------------------------------------------------

export function CommercialSupportReportPanel({
  report,
}: {
  report: CommercialSupportReport;
}) {
  return (
    <div className="space-y-4">
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
        <KpiCard
          title="Orçamentos emitidos"
          value={String(report.quotesTotal)}
          subtitle={`Total ${brl(report.quotesTotalValue)} · ${report.quotesSentToPortalCount} no portal`}
          accentColor="#0B4A6F"
        />
        <KpiCard
          title="Orçamentos aprovados"
          value={brl(report.quotesApprovedValue)}
          subtitle={`${report.quotesApprovedCount} aprovado(s) · Conversão ${
            report.quoteConversionPct !== null
              ? `${report.quoteConversionPct.toFixed(1).replace('.', ',')}%`
              : '—'
          }`}
          accentColor="#0E7A4F"
        />
        <KpiCard
          title="Contratos societários"
          value={String(report.societalContractsTotal)}
          subtitle={`${report.societalSignedCount} assinado(s) · ${report.societalAwaitingCount} aguardando`}
          accentColor="#0D7B7B"
        />
        <KpiCard
          title="Recibos de clientes"
          value={brl(report.clientReceiptsValue)}
          subtitle={`${report.clientReceiptsTotal} recibo(s) emitidos na Área do Cliente`}
          accentColor="#D4A437"
        />
      </div>

      <section className="rounded-xl border border-[#D4E2EA] dark:border-[#1E3B4F] bg-white dark:bg-[#0D1E31] p-4 space-y-3">
        <div>
          <h3 className="text-sm font-extrabold text-[#0B1F40] dark:text-[#EDF4F8]">
            Funil Comercial de Orçamentos por Status
          </h3>
          <p className="text-xs text-[#4B5A73] dark:text-[#9AB2C4]">
            Distribuição de valor proposto por estágio (Rascunho, Pendente, Aprovado e Cancelado).
          </p>
        </div>
        {report.quotesTotal > 0 ? (
          <div className="w-full h-[240px] min-w-0" data-testid="commercial-recharts-funnel">
            <ResponsiveContainer width="100%" height={240} minWidth={0}>
              <BarChart data={report.quoteFunnel} margin={{ top: 10, right: 16, left: 4, bottom: 4 }}>
                <CartesianGrid stroke="var(--chart-grid)" strokeDasharray="3 3" vertical={false} />
                <XAxis
                  dataKey="label"
                  axisLine={false}
                  tickLine={false}
                  tick={{ fill: 'var(--chart-axis)', fontSize: 11, fontWeight: 600 }}
                />
                <YAxis
                  axisLine={false}
                  tickLine={false}
                  width={68}
                  tickFormatter={compactBrl}
                  tick={{ fill: 'var(--chart-axis)', fontSize: 11 }}
                />
                <Tooltip formatter={(val) => brl(Number(val ?? 0))} />
                <Bar
                  dataKey="totalValue"
                  name="Valor em orçamentos"
                  fill="#0D7B7B"
                  radius={[6, 6, 0, 0]}
                  maxBarSize={48}
                  isAnimationActive={false}
                />
              </BarChart>
            </ResponsiveContainer>
          </div>
        ) : (
          <div className="h-[180px] flex items-center justify-center text-sm text-[#4B5A73] dark:text-[#9AB2C4] rounded-lg bg-[#F5F9FB] dark:bg-[#081524] border border-dashed border-[#D4E2EA] dark:border-[#1E3B4F]">
            Nenhum orçamento registrado no período selecionado.
          </div>
        )}
      </section>

      <div className="grid grid-cols-1 xl:grid-cols-2 gap-4">
        <section className="space-y-2">
          <h3 className="text-sm font-extrabold text-[#0B1F40] dark:text-[#EDF4F8]">
            Relação de Orçamentos ({report.quotesRows.length})
          </h3>
          <div className="rounded-xl border border-[#D4E2EA] dark:border-[#1E3B4F] bg-white dark:bg-[#0D1E31] overflow-x-auto">
            {report.quotesRows.length > 0 ? (
              <table className="w-full text-xs sm:text-sm border-collapse min-w-[560px]">
                <thead>
                  <tr className="bg-[#F1F5F8] dark:bg-[#11263C] text-left text-[11px] font-bold uppercase tracking-wider text-[#4B5A73] dark:text-[#9AB2C4]">
                    <th className="px-3.5 py-2.5">Nº / Título</th>
                    <th className="px-3 py-2.5">Cliente</th>
                    <th className="px-3 py-2.5">Emissão</th>
                    <th className="px-3 py-2.5 text-right">Total</th>
                    <th className="px-3.5 py-2.5">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E0E4EC] dark:divide-[#1E3B4F]">
                  {report.quotesRows.map((q) => (
                    <tr key={q.id}>
                      <td className="px-3.5 py-2.5">
                        <div className="font-semibold">{q.numero}</div>
                        <div className="text-xs text-[#4B5A73] dark:text-[#9AB2C4] truncate max-w-[190px]">
                          {q.titulo}
                        </div>
                      </td>
                      <td className="px-3 py-2.5">{q.destinatario}</td>
                      <td className="px-3 py-2.5 font-mono-num">{formatDate(q.dataEmissao)}</td>
                      <td className="px-3 py-2.5 text-right font-mono-num font-bold">
                        {brl(q.total)}
                      </td>
                      <td className="px-3.5 py-2.5">
                        <StatusLabel
                          tone={
                            q.status === 'aprovado'
                              ? 'success'
                              : q.status === 'cancelado' || q.status === 'recusado'
                                ? 'danger'
                                : q.status === 'rascunho'
                                  ? 'neutral'
                                  : 'warning'
                          }
                          label={q.status}
                        />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            ) : (
              <div className="p-6 text-center text-sm text-[#4B5A73] dark:text-[#9AB2C4]">
                Sem orçamentos no período.
              </div>
            )}
          </div>
        </section>

        <section className="space-y-2">
          <h3 className="text-sm font-extrabold text-[#0B1F40] dark:text-[#EDF4F8]">
            Contratos Societários e Jurídicos ({report.societalContractsRows.length})
          </h3>
          <div className="rounded-xl border border-[#D4E2EA] dark:border-[#1E3B4F] bg-white dark:bg-[#0D1E31] overflow-x-auto">
            {report.societalContractsRows.length > 0 ? (
              <table className="w-full text-xs sm:text-sm border-collapse min-w-[520px]">
                <thead>
                  <tr className="bg-[#F1F5F8] dark:bg-[#11263C] text-left text-[11px] font-bold uppercase tracking-wider text-[#4B5A73] dark:text-[#9AB2C4]">
                    <th className="px-3.5 py-2.5">Nº / Contrato</th>
                    <th className="px-3 py-2.5">Cliente</th>
                    <th className="px-3 py-2.5">Data</th>
                    <th className="px-3.5 py-2.5">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E0E4EC] dark:divide-[#1E3B4F]">
                  {report.societalContractsRows.map((c) => (
                    <tr key={c.id}>
                      <td className="px-3.5 py-2.5">
                        <div className="font-semibold">{c.numero}</div>
                        <div className="text-xs text-[#4B5A73] dark:text-[#9AB2C4] truncate max-w-[200px]">
                          {c.titulo}
                        </div>
                      </td>
                      <td className="px-3 py-2.5">{c.clientName}</td>
                      <td className="px-3 py-2.5 font-mono-num">{formatDate(c.createdAt)}</td>
                      <td className="px-3.5 py-2.5">
                        <StatusLabel
                          tone={
                            c.status === 'assinado'
                              ? 'success'
                              : c.status === 'aguardando_assinatura'
                                ? 'warning'
                                : 'neutral'
                          }
                          label={
                            c.status === 'assinado'
                              ? 'Assinado'
                              : c.status === 'aguardando_assinatura'
                                ? 'Aguardando'
                                : 'Rascunho'
                          }
                        />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            ) : (
              <div className="p-6 text-center text-sm text-[#4B5A73] dark:text-[#9AB2C4]">
                Nenhum contrato societário gerado no período.
              </div>
            )}
          </div>
        </section>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// 3. OPERACIONAL, ROTINAS, PORTAL E SATISFAÇÃO (NPS)
// ---------------------------------------------------------------------------

export function OperationalSatisfactionReportPanel({
  report,
}: {
  report: OperationalSatisfactionReport;
}) {
  return (
    <div className="space-y-4">
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
        <KpiCard
          title="Rotinas concluídas (mês)"
          value={`${report.tasksCompletionPct.toFixed(1).replace('.', ',')}%`}
          subtitle={`${report.tasksCompletedCurrentMonth} de ${report.activeTasksCount} rotina(s) ativa(s)`}
          accentColor="#0E7A4F"
        />
        <KpiCard
          title="Satisfação do cliente"
          value={
            report.avgSatisfactionRating !== null
              ? `${report.avgSatisfactionRating.toFixed(1).replace('.', ',')} / 5,0`
              : 'Sem avaliações'
          }
          subtitle={
            report.feedbacksCount > 0
              ? `${report.feedbacksCount} avaliação(ões) · ${report.promotersPct}% promotoras`
              : 'Coletadas na Área do Cliente'
          }
          accentColor="#D4A437"
        />
        <KpiCard
          title="Solicitações & Portal"
          value={`${report.docRequestsPending} pend.`}
          subtitle={`${report.docRequestsReceived} recebida(s) · ${report.portalApprovedCount} acessos ativos`}
          accentColor="#0D7B7B"
        />
        <KpiCard
          title="Suporte & E-mails mensais"
          value={`${report.supportTicketsOpen + report.supportTicketsInProgress} abertos`}
          subtitle={`${report.supportTicketsResolved} resolvido(s) · ${report.monthlyEmailsSent} resumos enviados`}
          accentColor="#0B4A6F"
        />
      </div>

      <div className="grid grid-cols-1 xl:grid-cols-2 gap-4">
        <section className="rounded-xl border border-[#D4E2EA] dark:border-[#1E3B4F] bg-white dark:bg-[#0D1E31] p-4 space-y-3">
          <div>
            <h3 className="text-sm font-extrabold text-[#0B1F40] dark:text-[#EDF4F8]">
              Rotinas Recorrentes por Departamento (Mês Atual)
            </h3>
            <p className="text-xs text-[#4B5A73] dark:text-[#9AB2C4]">
              Acompanhamento de entregas concluídas versus pendentes por área do escritório.
            </p>
          </div>
          {report.activeTasksCount > 0 ? (
            <div className="w-full h-[240px] min-w-0" data-testid="operational-recharts-tasks">
              <ResponsiveContainer width="100%" height={240} minWidth={0}>
                <BarChart
                  data={report.tasksByCategory}
                  margin={{ top: 10, right: 12, left: 0, bottom: 4 }}
                >
                  <CartesianGrid stroke="var(--chart-grid)" strokeDasharray="3 3" vertical={false} />
                  <XAxis
                    dataKey="label"
                    axisLine={false}
                    tickLine={false}
                    tick={{ fill: 'var(--chart-axis)', fontSize: 10, fontWeight: 600 }}
                  />
                  <YAxis
                    axisLine={false}
                    tickLine={false}
                    allowDecimals={false}
                    tick={{ fill: 'var(--chart-axis)', fontSize: 11 }}
                  />
                  <Tooltip />
                  <Legend wrapperStyle={{ fontSize: '12px' }} />
                  <Bar
                    dataKey="completedCurrentMonth"
                    name="Concluídas"
                    fill="#0E7A4F"
                    radius={[5, 5, 0, 0]}
                    maxBarSize={30}
                    isAnimationActive={false}
                  />
                  <Bar
                    dataKey="pendingCurrentMonth"
                    name="Pendentes"
                    fill="#D4A437"
                    radius={[5, 5, 0, 0]}
                    maxBarSize={30}
                    isAnimationActive={false}
                  />
                </BarChart>
              </ResponsiveContainer>
            </div>
          ) : (
            <div className="h-[180px] flex items-center justify-center text-sm text-[#4B5A73] dark:text-[#9AB2C4]">
              Nenhuma rotina recorrente ativa cadastrada.
            </div>
          )}
        </section>

        <section className="rounded-xl border border-[#D4E2EA] dark:border-[#1E3B4F] bg-white dark:bg-[#0D1E31] p-4 space-y-3">
          <div>
            <h3 className="text-sm font-extrabold text-[#0B1F40] dark:text-[#EDF4F8]">
              Distribuição de Avaliações dos Clientes
            </h3>
            <p className="text-xs text-[#4B5A73] dark:text-[#9AB2C4]">
              Notas de 1 a 5 estrelas registradas pelos clientes na Área do Cliente.
            </p>
          </div>
          {report.feedbacksCount > 0 ? (
            <div className="w-full h-[240px] min-w-0" data-testid="operational-recharts-nps">
              <ResponsiveContainer width="100%" height={240} minWidth={0}>
                <BarChart
                  data={report.satisfactionDistribution}
                  margin={{ top: 10, right: 12, left: 0, bottom: 4 }}
                >
                  <CartesianGrid stroke="var(--chart-grid)" strokeDasharray="3 3" vertical={false} />
                  <XAxis
                    dataKey="label"
                    axisLine={false}
                    tickLine={false}
                    tick={{ fill: 'var(--chart-axis)', fontSize: 11, fontWeight: 600 }}
                  />
                  <YAxis
                    axisLine={false}
                    tickLine={false}
                    allowDecimals={false}
                    tick={{ fill: 'var(--chart-axis)', fontSize: 11 }}
                  />
                  <Tooltip />
                  <Bar
                    dataKey="count"
                    name="Avaliações"
                    fill="#0D7B7B"
                    radius={[5, 5, 0, 0]}
                    maxBarSize={38}
                    isAnimationActive={false}
                  />
                </BarChart>
              </ResponsiveContainer>
            </div>
          ) : (
            <div className="h-[180px] flex items-center justify-center text-sm text-[#4B5A73] dark:text-[#9AB2C4] rounded-lg bg-[#F5F9FB] dark:bg-[#081524] border border-dashed border-[#D4E2EA] dark:border-[#1E3B4F]">
              Nenhuma avaliação de satisfação recebida ainda.
            </div>
          )}
        </section>
      </div>

      <section className="space-y-2">
        <h3 className="text-sm font-extrabold text-[#0B1F40] dark:text-[#EDF4F8]">
          Atividade e Produtividade da Equipe (Auditoria)
        </h3>
        <div className="rounded-xl border border-[#D4E2EA] dark:border-[#1E3B4F] bg-white dark:bg-[#0D1E31] overflow-x-auto">
          {report.teamActivity.length > 0 ? (
            <table className="w-full text-sm border-collapse min-w-[620px]">
              <thead>
                <tr className="bg-[#F1F5F8] dark:bg-[#11263C] text-left text-xs font-bold uppercase tracking-wider text-[#4B5A73] dark:text-[#9AB2C4]">
                  <th className="px-4 py-2.5">Operador</th>
                  <th className="px-3 py-2.5 text-right">Ações registradas</th>
                  <th className="px-3 py-2.5">Último registro</th>
                  <th className="px-4 py-2.5">Última ação</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E0E4EC] dark:divide-[#1E3B4F]">
                {report.teamActivity.map((row) => (
                  <tr key={row.operator}>
                    <td className="px-4 py-2.5 font-semibold">{row.operator}</td>
                    <td className="px-3 py-2.5 text-right font-mono-num font-bold">
                      {row.actionsCount}
                    </td>
                    <td className="px-3 py-2.5 font-mono-num text-xs">
                      {formatTimestamp(row.lastActionAt)}
                    </td>
                    <td className="px-4 py-2.5 text-xs text-[#4B5A73] dark:text-[#9AB2C4] truncate max-w-[320px]">
                      {row.lastActionLabel}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          ) : (
            <div className="p-6 text-center text-sm text-[#4B5A73] dark:text-[#9AB2C4]">
              Sem eventos de auditoria registrados.
            </div>
          )}
        </div>
      </section>
    </div>
  );
}

// ---------------------------------------------------------------------------
// 4. DOSSIÊ EXECUTIVO DO CLIENTE (360° — VOLTADO AO CLIENTE)
// ---------------------------------------------------------------------------

interface ClientDossierReportPanelProps {
  state: AppState;
  selectedClientId: string;
  onSelectClientId: (clientId: string) => void;
  months: string[];
  today: string;
  onPreviewClientPdf?: () => void;
  onExportClientPdf: () => void;
  exportingPdf: boolean;
}

export function ClientDossierReportPanel({
  state,
  selectedClientId,
  onSelectClientId,
  months,
  today,
  onPreviewClientPdf,
  onExportClientPdf,
  exportingPdf,
}: ClientDossierReportPanelProps) {
  const effectiveId = selectedClientId || state.c[0]?.id || '';
  const dossier = buildClientExecutiveDossierReport(state, effectiveId, months, today);

  return (
    <div className="space-y-4">
      {/* Client selector header bar */}
      <div className="rounded-xl border border-[#D4E2EA] dark:border-[#1E3B4F] bg-white dark:bg-[#0D1E31] p-4 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-3 flex-1 min-w-[260px]">
          <label className="text-xs font-bold text-[#4B5A73] dark:text-[#9AB2C4] min-w-[240px] flex-1 max-w-md">
            Selecione a empresa para o Dossiê Executivo 360°
            <select
              aria-label="Empresa do Dossiê 360"
              value={effectiveId}
              onChange={(e) => onSelectClientId(e.target.value)}
              className="mt-1 w-full rounded-lg border border-[#D4E2EA] dark:border-[#1E3B4F] bg-[#F5F9FB] dark:bg-[#081524] px-3 py-2 text-sm font-semibold text-[#0B1F40] dark:text-[#EDF4F8]"
            >
              {state.c.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.nome} {c.doc ? `(${c.doc})` : ''}
                </option>
              ))}
            </select>
          </label>

          {dossier.client && (
            <div className="text-xs space-y-0.5 text-[#4B5A73] dark:text-[#9AB2C4]">
              <div>
                <strong className="text-[#0B1F40] dark:text-[#EDF4F8]">{dossier.clientName}</strong>{' '}
                · {dossier.clientDoc || 'Documento não informado'}
              </div>
              <div>
                {dossier.clientEmail || 'Sem e-mail'} · {dossier.clientTel || 'Sem telefone'} ·
                Portal: <strong>{dossier.portalAtivo ? 'Ativo' : 'Inativo'}</strong>
              </div>
            </div>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2 print:hidden">
          {onPreviewClientPdf && (
            <button
              type="button"
              disabled={exportingPdf || !dossier.client}
              onClick={onPreviewClientPdf}
              className="inline-flex items-center gap-1.5 rounded-xl border border-[#0284C7]/40 bg-[#F0F9FF] dark:bg-[#0284C7]/15 text-[#0369A1] dark:text-[#7DD3FC] px-3.5 py-2 text-sm font-bold hover:brightness-95 transition cursor-pointer disabled:opacity-60"
            >
              <Eye className="h-4 w-4" />
              Visualizar PDF
            </button>
          )}
          <button
            type="button"
            disabled={exportingPdf || !dossier.client}
            onClick={onExportClientPdf}
            className="inline-flex items-center gap-1.5 rounded-xl bg-[#0D7B7B] text-white px-4 py-2 text-sm font-bold hover:brightness-110 transition cursor-pointer disabled:opacity-60"
          >
            <FileText className="h-4 w-4" />
            {exportingPdf ? 'Gerando Dossiê...' : 'Exportar Dossiê em PDF'}
          </button>
        </div>
      </div>

      {/* Executive 360 KPIs */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
        <KpiCard
          title="Honorários / MRR"
          value={brl(dossier.mrrContratual)}
          subtitle={`${dossier.activeContractsCount} contrato(s) · ${
            dossier.planNames.join(', ') || 'Sem plano'
          }`}
          accentColor="#0B4A6F"
        />
        <KpiCard
          title="Situação financeira"
          value={brl(dossier.totalEmAberto)}
          subtitle={
            dossier.totalEmAtraso > 0
              ? `Em atraso: ${brl(dossier.totalEmAtraso)} · Pago: ${brl(dossier.totalRecebidoPeriodo)}`
              : `Pontualidade ${dossier.punctualityPct !== null ? `${dossier.punctualityPct}%` : '—'} · ${dossier.sitLabel}`
          }
          accentColor={dossier.totalEmAtraso > 0 ? '#B03A2E' : '#0E7A4F'}
        />
        <KpiCard
          title="Guias e Documentos"
          value={`${dossier.guidesOpenCount} guia(s) abertas`}
          subtitle={`${brl(dossier.guidesOpenAmount)} em aberto · ${dossier.pendingDocRequests.length} doc(s) pendentes`}
          accentColor={dossier.guidesOpenCount > 0 ? '#B86E00' : '#0D7B7B'}
        />
        <KpiCard
          title="Fiscal, Livro Caixa & RH"
          value={`${dossier.hrActiveEmployees} colab.`}
          subtitle={`Folha ${brl(dossier.hrMonthlyPayroll)} · Saldo Caixa ${brl(dossier.livroCaixaSaldo)}`}
          accentColor="#0D7B7B"
        />
      </div>

      {/* Client Fee Adherence Recharts Chart */}
      <section className="rounded-xl border border-[#D4E2EA] dark:border-[#1E3B4F] bg-white dark:bg-[#0D1E31] p-4 space-y-3">
        <div>
          <h3 className="text-sm font-extrabold text-[#0B1F40] dark:text-[#EDF4F8]">
            Histórico Mensal de Honorários do Cliente (Previsto × Pago)
          </h3>
          <p className="text-xs text-[#4B5A73] dark:text-[#9AB2C4]">
            Evolução mensal dos honorários contratados e liquidados para {dossier.clientName}.
          </p>
        </div>
        {dossier.monthlyFeeHistory.some((m) => m.previsto > 0 || m.pago > 0) ? (
          <div className="w-full h-[240px] min-w-0" data-testid="dossier-recharts-fees">
            <ResponsiveContainer width="100%" height={240} minWidth={0}>
              <BarChart
                data={dossier.monthlyFeeHistory}
                margin={{ top: 10, right: 14, left: 4, bottom: 4 }}
              >
                <CartesianGrid stroke="var(--chart-grid)" strokeDasharray="3 3" vertical={false} />
                <XAxis
                  dataKey="shortLabel"
                  axisLine={false}
                  tickLine={false}
                  tick={{ fill: 'var(--chart-axis)', fontSize: 11, fontWeight: 600 }}
                />
                <YAxis
                  axisLine={false}
                  tickLine={false}
                  width={66}
                  tickFormatter={compactBrl}
                  tick={{ fill: 'var(--chart-axis)', fontSize: 11 }}
                />
                <Tooltip formatter={(val) => brl(Number(val ?? 0))} />
                <Legend wrapperStyle={{ fontSize: '12px' }} />
                <Bar
                  dataKey="previsto"
                  name="Previsto / Contratado"
                  fill="#0B4A6F"
                  radius={[5, 5, 0, 0]}
                  maxBarSize={32}
                  isAnimationActive={false}
                />
                <Bar
                  dataKey="pago"
                  name="Pago pelo cliente"
                  fill="#0E7A4F"
                  radius={[5, 5, 0, 0]}
                  maxBarSize={32}
                  isAnimationActive={false}
                />
              </BarChart>
            </ResponsiveContainer>
          </div>
        ) : (
          <div className="h-[170px] flex items-center justify-center text-sm text-[#4B5A73] dark:text-[#9AB2C4]">
            Sem lançamentos de honorários para este cliente no período.
          </div>
        )}
      </section>

      {/* Two-column detailed tables for the client */}
      <div className="grid grid-cols-1 xl:grid-cols-2 gap-4">
        <section className="space-y-2">
          <h3 className="text-sm font-extrabold text-[#0B1F40] dark:text-[#EDF4F8]">
            Títulos Financeiros em Aberto ({dossier.titulosEmAberto.length})
          </h3>
          <div className="rounded-xl border border-[#D4E2EA] dark:border-[#1E3B4F] bg-white dark:bg-[#0D1E31] overflow-x-auto">
            {dossier.titulosEmAberto.length > 0 ? (
              <table className="w-full text-xs sm:text-sm border-collapse min-w-[460px]">
                <thead>
                  <tr className="bg-[#F1F5F8] dark:bg-[#11263C] text-left text-[11px] font-bold uppercase tracking-wider text-[#4B5A73] dark:text-[#9AB2C4]">
                    <th className="px-3.5 py-2.5">Vencimento</th>
                    <th className="px-3 py-2.5">Descrição</th>
                    <th className="px-3 py-2.5 text-right">Saldo</th>
                    <th className="px-3.5 py-2.5">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E0E4EC] dark:divide-[#1E3B4F]">
                  {dossier.titulosEmAberto.map((t) => (
                    <tr key={t.id}>
                      <td className="px-3.5 py-2 font-mono-num">{formatDate(t.venc)}</td>
                      <td className="px-3 py-2">{t.desc}</td>
                      <td className="px-3 py-2 text-right font-mono-num font-bold">
                        {brl(t.emAberto)}
                      </td>
                      <td className="px-3.5 py-2">
                        <StatusLabel
                          tone={t.atrasado ? 'danger' : 'warning'}
                          label={t.atrasado ? 'Vencido' : 'Em aberto'}
                        />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            ) : (
              <div className="p-5 text-center text-sm text-[#0E7A4F] dark:text-[#4CC38A] font-semibold">
                Nenhuma pendência financeira em aberto para este cliente.
              </div>
            )}
          </div>
        </section>

        <section className="space-y-2">
          <h3 className="text-sm font-extrabold text-[#0B1F40] dark:text-[#EDF4F8]">
            Resumo Integrado (Fiscal, Documentos, Apoio e Satisfação)
          </h3>
          <div className="rounded-xl border border-[#D4E2EA] dark:border-[#1E3B4F] bg-white dark:bg-[#0D1E31] divide-y divide-[#E0E4EC] dark:divide-[#1E3B4F] text-sm">
            <div className="px-4 py-2.5 flex items-center justify-between">
              <span className="text-[#4B5A73] dark:text-[#9AB2C4]">Documentos arquivados / vencidos</span>
              <span className="font-mono-num font-bold">
                {dossier.totalDocs} total · {dossier.expiredDocsCount} vencido(s)
              </span>
            </div>
            <div className="px-4 py-2.5 flex items-center justify-between">
              <span className="text-[#4B5A73] dark:text-[#9AB2C4]">Solicitações de documentos pendentes</span>
              <span className="font-mono-num font-bold">
                {dossier.pendingDocRequests.length}
              </span>
            </div>
            <div className="px-4 py-2.5 flex items-center justify-between">
              <span className="text-[#4B5A73] dark:text-[#9AB2C4]">Notas fiscais no período ({dossier.fiscalNotasCount})</span>
              <span className="font-mono-num font-bold">
                Saídas {brl(dossier.fiscalSaidasTotal)} · Entradas {brl(dossier.fiscalEntradasTotal)}
              </span>
            </div>
            <div className="px-4 py-2.5 flex items-center justify-between">
              <span className="text-[#4B5A73] dark:text-[#9AB2C4]">Orçamentos & Contratos societários</span>
              <span className="font-mono-num font-bold">
                {dossier.quotesCount} orç. ({brl(dossier.quotesApprovedTotal)} aprov.) · {dossier.societalContractsCount} contr.
              </span>
            </div>
            <div className="px-4 py-2.5 flex items-center justify-between">
              <span className="text-[#4B5A73] dark:text-[#9AB2C4]">Recibos emitidos pelo cliente</span>
              <span className="font-mono-num font-bold">{dossier.clientIssuedReceiptsCount}</span>
            </div>
            <div className="px-4 py-2.5 flex items-center justify-between">
              <span className="text-[#4B5A73] dark:text-[#9AB2C4]">Avaliação média do cliente</span>
              <span className="font-mono-num font-bold">
                {dossier.avgSatisfaction !== null
                  ? `${dossier.avgSatisfaction.toFixed(1).replace('.', ',')} / 5,0`
                  : 'Não avaliado'}
              </span>
            </div>
          </div>
        </section>
      </div>
    </div>
  );
}
