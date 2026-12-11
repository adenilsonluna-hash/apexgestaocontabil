import { useEffect, useState } from 'react';
import { Download, Eye, FileBarChart2, FileText, Files, Printer } from 'lucide-react';
import { AppState, DocumentThemeId, ReportSubView } from '../types/apex';
import {
  formatAccountantCredential,
  resolveDocumentAccountant,
} from '../utils/accountants';
import { normalizeDocumentThemeId } from '../utils/documentThemes';
import {
  getClientName,
  getEntryRemainingAmount,
  PAYMENT_METHODS,
} from '../utils/finance';
import {
  filterOfficeOwnedLedgerEntries,
  scopeAppStateToClient,
} from '../utils/companyScope';
import { isSelfOfficeClient } from '../utils/selfOfficeClient';
import {
  AnnualBasis,
  buildAnnualComparisonData,
  buildComprehensiveReportsSnapshot,
  buildProfitabilityComparisonReport,
  formatCsvContent,
  ProfitabilityGroupBy,
} from '../utils/reports';
import { generateReportPdf } from '../utils/reportsPdf';
import { brl, formatDate, monthLabel, todayIso } from '../utils/format';
import { buildPdfPreviewTarget } from '../utils/confirmDelete';
import { triggerDownload } from '../utils/storage';
import { MonthlyBarChart } from '../components/Charts';
import { ConsolidatedReportExportModal } from '../components/ConsolidatedReportExportModal';
import { D3AnnualComparisonChart } from '../components/D3AnnualComparisonChart';
import { DocumentThemeSelect } from '../components/DocumentThemeSelector';
import { PreviewTarget } from '../components/FilePreviewModal';
import { ProfitabilityComparisonChart } from '../components/ProfitabilityComparisonChart';
import { HonorariosAnalysisPanel } from '../components/HonorariosAnalysisPanel';
import {
  ClientDossierReportPanel,
  CommercialSupportReportPanel,
  FiscalAccountingReportPanel,
  OperationalSatisfactionReportPanel,
} from '../components/ExtendedReportPanels';
import { buildClientExecutiveDossierReport } from '../utils/extendedReports';
import { ApexConsolidatedFinancialHub } from '../components/ApexConsolidatedFinancialHub';
import { KpiCard, StatusLabel } from '../components/StatusBadge';
import { UnifiedReportsCenterPanel } from '../components/UnifiedReportsCenterPanel';
import { REPORT_TAB_TITLES } from '../utils/reports';
import { uid } from '../utils/format';

interface ReportsViewProps {
  state: AppState;
  activeClientId?: string;
  currentUserName?: string;
  onUpdateState?: (updater: (prev: AppState) => AppState, auditAction?: string) => void;
  onPreviewFile?: (target: PreviewTarget) => void;
  onNotify?: (msg: string, isOk?: boolean) => void;
}

const OFFICE_REPORT_TABS: Array<[ReportSubView, string]> = [
  ['catalogo', 'Central Padronizada'],
  ['historico', 'Histórico de Emissões'],
  ['honorarios', 'Análise de Honorários'],
  ['resumo', 'Resumo e DRE'],
  ['r', 'Contas a Receber'],
  ['p', 'Contas a Pagar'],
  ['contratos', 'Planos e contratos'],
  ['fiscal_contabil', 'Fiscal e Contábil'],
  ['comercial_apoio', 'Comercial e Apoio'],
  ['operacional_cliente', 'Operacional e NPS'],
];

const CLIENT_REPORT_TABS: Array<[ReportSubView, string]> = [
  ['dossie_cliente', 'Dossiê 360° do Cliente'],
  ['clientes', 'Clientes e carteira'],
  ['documentos', 'Documentos e guias'],
  ['rh', 'Pessoal e folha'],
];

const SIT_LABEL: Record<'dia' | 'atraso' | 'sem' | 'inativo', { label: string; tone: 'success' | 'danger' | 'neutral' }> = {
  dia: { label: 'Em dia', tone: 'success' },
  atraso: { label: 'Em atraso', tone: 'danger' },
  sem: { label: 'Sem lançamentos', tone: 'neutral' },
  inativo: { label: 'Inativo', tone: 'neutral' },
};

export function ReportsView({
  state,
  activeClientId = '',
  currentUserName,
  onUpdateState,
  onPreviewFile,
  onNotify,
}: ReportsViewProps) {
  const today = todayIso();
  const [period, setPeriod] = useState('6');
  const [subTab, setSubTab] = useState<ReportSubView>('catalogo');
  const [personFilter, setPersonFilter] = useState(() => {
    if (!activeClientId) return '';
    const found = state.c.find((c) => c.id === activeClientId);
    return found && isSelfOfficeClient(found) ? '' : `c:${activeClientId}`;
  });
  const pickDefaultDossierClient = (): string => {
    if (activeClientId) return activeClientId;
    const withContract = state.c.find(
      (c) => !c.isSelfOffice && state.m.some((m) => m.cli === c.id),
    );
    if (withContract) return withContract.id;
    const externalClient = state.c.find((c) => !c.isSelfOffice);
    return externalClient?.id || state.c[0]?.id || '';
  };

  const [dossierClientId, setDossierClientId] = useState<string>(pickDefaultDossierClient);
  const [advancedExportOpen, setAdvancedExportOpen] = useState(false);

  useEffect(() => {
    const found = activeClientId ? state.c.find((c) => c.id === activeClientId) : null;
    setPersonFilter(activeClientId && !(found && isSelfOfficeClient(found)) ? `c:${activeClientId}` : '');
    if (activeClientId) setDossierClientId(activeClientId);
  }, [activeClientId, state.c]);
  const [planFilter, setPlanFilter] = useState('');
  const [methodFilter, setMethodFilter] = useState('');
  const [customStart, setCustomStart] = useState('');
  const [customEnd, setCustomEnd] = useState('');
  const [exportingPdfScope, setExportingPdfScope] = useState<ReportSubView | 'todos' | null>(null);
  const [docTheme, setDocTheme] = useState<DocumentThemeId>(() =>
    normalizeDocumentThemeId(state.config.prest.pdfTheme),
  );
  useEffect(() => {
    setDocTheme(normalizeDocumentThemeId(state.config.prest.pdfTheme));
  }, [state.config.prest.pdfTheme]);
  const [annualYear, setAnnualYear] = useState<number>(() => Number(today.slice(0, 4)) || new Date().getFullYear());
  const [annualBasis, setAnnualBasis] = useState<AnnualBasis>('realizado');
  const [profitGroupBy, setProfitGroupBy] = useState<ProfitabilityGroupBy>('cliente');
  const [profitBasis, setProfitBasis] = useState<AnnualBasis>('realizado');
  const [allocateOverhead, setAllocateOverhead] = useState<boolean>(true);

  const activeClientObj = activeClientId
    ? state.c.find((c) => c.id === activeClientId) || null
    : null;
  const isSelfOfficeSelected = Boolean(activeClientObj && isSelfOfficeClient(activeClientObj));
  const scopedState = activeClientId
    ? isSelfOfficeSelected
      ? {
          ...scopeAppStateToClient(state, activeClientId),
          c: state.c,
          m: state.m,
          l: filterOfficeOwnedLedgerEntries(state.l, state.c, { includeIntercompany: false }),
        }
      : scopeAppStateToClient(state, activeClientId)
    : {
        ...state,
        l: filterOfficeOwnedLedgerEntries(state.l, state.c, { includeIntercompany: false }),
      };
  const effectivePersonFilter = activeClientId && !isSelfOfficeSelected ? '' : personFilter;

  const annualSummary = buildAnnualComparisonData(
    scopedState.l,
    scopedState.m,
    {
      personFilter: effectivePersonFilter,
      planFilter,
      methodFilter,
    },
    annualYear,
    annualBasis,
    today,
  );

  const suppliers = [
    ...new Set(scopedState.l.filter((l) => l.tipo === 'p' && l.forn).map((l) => l.forn as string)),
  ].sort();

  const snapshot = buildComprehensiveReportsSnapshot(
    scopedState,
    {
      period,
      customStart,
      customEnd,
      personFilter: effectivePersonFilter,
      planFilter,
      methodFilter,
    },
    today,
  );

  const {
    months,
    lo,
    hi,
    filteredEntries: filtered,
    dreRows: rows,
    useCustom,
    totalPrevR,
    totalRec,
    totalPrevP,
    totalPago,
    overdueInPeriod,
    delinquencyPct,
    agingBuckets,
    supplierRows,
    clientsReport,
    contractsReport,
    docsReport,
    hrReport,
  } = snapshot;

  const profitabilityReport = buildProfitabilityComparisonReport(scopedState, {
    groupBy: profitGroupBy,
    basis: profitBasis,
    allocateOverhead,
    lo,
    hi,
    filters: {
      personFilter: effectivePersonFilter,
      planFilter,
      methodFilter,
    },
  });

  const handleExportProfitabilityCsv = async () => {
    const dimHeader = profitGroupBy === 'cliente' ? 'Cliente' : 'Tipo de contrato';
    const csv = formatCsvContent(
      [
        dimHeader,
        'Contratos',
        'Lançamentos',
        'Receita',
        'Custos diretos',
        'Rateio despesas gerais',
        'Custos totais',
        'Lucro líquido',
        'Margem (%)',
        'Participação receita (%)',
      ],
      profitabilityReport.rows.map((r) => [
        r.label,
        r.contractsCount,
        r.entriesCount,
        r.receita.toFixed(2),
        r.custosDiretos.toFixed(2),
        r.rateioDespesas.toFixed(2),
        r.custosTotais.toFixed(2),
        r.lucro.toFixed(2),
        r.margemPct !== null ? r.margemPct.toFixed(1) : '',
        r.participacaoReceitaPct.toFixed(1),
      ]),
    );
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8' });
    await triggerDownload(
      `apex-lucratividade-${profitGroupBy}-${profitBasis}-${today}.csv`,
      blob,
    );
    onNotify?.('Comparativo de lucratividade exportado em CSV.', true);
  };

  const handleExportCsv = async () => {
    let csv = '';
    const suffix = `${subTab}-${today}.csv`;

    if (subTab === 'honorarios') {
      csv = formatCsvContent(
        [
          'Competência',
          'Contratos ativos',
          'Projetado contratos',
          'Avulsos faturados',
          'Projetado total',
          'Realizado total',
          'Diferença',
          'Taxa de realização (%)',
        ],
        snapshot.honorariosReport.monthlyRows.map((r) => [
          r.fullLabel,
          r.activeContractsCount,
          r.projetadoContratos.toFixed(2),
          r.faturadoAvulso.toFixed(2),
          r.projetadoTotal.toFixed(2),
          r.realizadoTotal.toFixed(2),
          r.variacao.toFixed(2),
          r.taxaRealizacaoPct !== null ? r.taxaRealizacaoPct.toFixed(1) : '',
        ]),
      );
    } else if (subTab === 'resumo') {
      csv = formatCsvContent(
        ['Mês', 'Previsto a receber', 'Recebido', 'Previsto a pagar', 'Pago', 'Saldo previsto', 'Resultado realizado'],
        rows.map((r) => [
          monthLabel(r.month),
          r.prevReceber.toFixed(2),
          r.recebido.toFixed(2),
          r.prevPagar.toFixed(2),
          r.pago.toFixed(2),
          (r.prevReceber - r.prevPagar).toFixed(2),
          (r.recebido - r.pago).toFixed(2),
        ]),
      );
    } else if (subTab === 'r' || subTab === 'p') {
      const tp = subTab;
      const entries = filtered.filter((l) => l.tipo === tp);
      csv = formatCsvContent(
        ['Vencimento', tp === 'r' ? 'Cliente' : 'Fornecedor', 'Descrição', 'Valor', 'Em aberto', 'Situação', 'Forma'],
        entries.map((l) => [
          l.venc,
          tp === 'r' ? getClientName(state.c, l.cli) : l.forn || 'Sem fornecedor',
          l.desc,
          Number(l.valor).toFixed(2),
          getEntryRemainingAmount(l).toFixed(2),
          l.pago ? 'Quitado' : l.venc < today ? 'Vencido' : 'Em aberto',
          l.forma || '',
        ]),
      );
    } else if (subTab === 'clientes') {
      csv = formatCsvContent(
        ['Cliente', 'CNPJ/CPF', 'Situação', 'Portal', 'Contratos', 'MRR', 'Em aberto', 'Em atraso', 'Pontualidade (%)'],
        clientsReport.rows.map((r) => [
          r.nome,
          r.doc,
          SIT_LABEL[r.sit].label,
          r.portalAtivo ? 'Ativo' : 'Inativo',
          r.contractCount,
          r.mrr.toFixed(2),
          r.aberto.toFixed(2),
          r.atraso.toFixed(2),
          r.punctuality ?? '',
        ]),
      );
    } else if (subTab === 'contratos') {
      csv = formatCsvContent(
        ['Cliente', 'Plano', 'Valor mensal', 'Dia venc.', 'Parcelas pagas', 'Total parcelas', 'Em aberto', 'Expira em'],
        contractsReport.rows.map((r) => [
          r.clientName,
          r.planName,
          r.valor.toFixed(2),
          r.dia,
          r.paidCount,
          r.totalParcels,
          r.openAmount.toFixed(2),
          r.expirationDate || '',
        ]),
      );
    } else if (subTab === 'fiscal_contabil') {
      csv = formatCsvContent(
        [
          'Cliente',
          'NF Saídas',
          'NF Entradas',
          'Impostos NF',
          'Livro Caixa Entradas',
          'Livro Caixa Saídas',
          'Saldo Livro Caixa',
          'Lançamentos Contábeis',
          'Obrigações Pagas/Ativas',
          'Estoque',
        ],
        snapshot.fiscalAccountingReport.byClient.map((c) => [
          c.clientName,
          c.notasSaidaTotal.toFixed(2),
          c.notasEntradaTotal.toFixed(2),
          c.impostosDestacados.toFixed(2),
          c.livroCaixaEntradas.toFixed(2),
          c.livroCaixaSaidas.toFixed(2),
          c.livroCaixaSaldo.toFixed(2),
          c.lancamentosContabeis,
          `${c.obrigacoesPagasMes}/${c.obrigacoesAtivas}`,
          c.estoqueValorTotal.toFixed(2),
        ]),
      );
    } else if (subTab === 'comercial_apoio') {
      csv = formatCsvContent(
        ['Número', 'Título', 'Cliente', 'Origem', 'Emissão', 'Validade', 'Total', 'Status', 'No Portal'],
        snapshot.commercialSupportReport.quotesRows.map((q) => [
          q.numero,
          q.titulo,
          q.destinatario,
          q.origem,
          q.dataEmissao,
          q.dataValidade,
          q.total.toFixed(2),
          q.status,
          q.enviadoAreaCliente ? 'Sim' : 'Não',
        ]),
      );
    } else if (subTab === 'operacional_cliente') {
      csv = formatCsvContent(
        ['Departamento', 'Rotinas ativas', 'Concluídas no mês', 'Pendentes no mês', 'Conclusão (%)'],
        snapshot.operationalReport.tasksByCategory.map((t) => [
          t.label,
          t.totalActive,
          t.completedCurrentMonth,
          t.pendingCurrentMonth,
          t.completionPct.toFixed(1),
        ]),
      );
    } else if (subTab === 'dossie_cliente') {
      const effectiveClientId = personFilter.startsWith('c:')
        ? personFilter.slice(2)
        : dossierClientId;
      const dossier = buildClientExecutiveDossierReport(state, effectiveClientId, months, today);
      csv = formatCsvContent(
        ['Mês', 'Previsto / Contratado', 'Pago', 'Em aberto'],
        dossier.monthlyFeeHistory.map((m) => [
          m.shortLabel,
          m.previsto.toFixed(2),
          m.pago.toFixed(2),
          m.emAberto.toFixed(2),
        ]),
      );
    } else if (subTab === 'documentos') {
      csv = formatCsvContent(
        ['Data', 'Cliente', 'Arquivo', 'Tipo', 'Categoria', 'Direção', 'Validade/Ref.', 'Vencimento guia', 'Valor', 'Status guia'],
        docsReport.rows.map((r) => [
          r.data,
          r.clientName,
          r.nome,
          r.tipoNome,
          r.categoria,
          r.direcao,
          r.validadeLabel,
          r.venc,
          r.valor ? r.valor.toFixed(2) : '',
          r.guiaStatus,
        ]),
      );
    } else {
      csv = formatCsvContent(
        ['Empresa', 'Ativos', 'Em admissão', 'Em rescisão', 'Desligados', 'Folha ativa', 'Solicitações abertas'],
        hrReport.byCompany.map((r) => [
          r.clientName,
          r.active,
          r.onboarding,
          r.terminating,
          r.dismissed,
          r.monthlyPayroll.toFixed(2),
          r.openRequests,
        ]),
      );
    }

    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8' });
    await triggerDownload(`apex-relatorio-${suffix}`, blob);
    onNotify?.('Relatório exportado em CSV.', true);
  };

  const defaultAccountant = resolveDocumentAccountant(state);

  const handleExportPdf = async (scope: ReportSubView | 'todos', preview = false) => {
    setExportingPdfScope(scope);
    try {
      const effectiveClientId = personFilter.startsWith('c:')
        ? personFilter.slice(2)
        : dossierClientId;
      const pdfSnapshot =
        scope === 'dossie_cliente' || scope === 'todos'
          ? {
              ...snapshot,
              clientDossierReport: buildClientExecutiveDossierReport(
                state,
                effectiveClientId,
                months,
                today,
              ),
            }
          : snapshot;
      const effectiveScope: ReportSubView | 'todos' =
        scope === 'catalogo' || scope === 'historico' ? 'todos' : scope;
      const actor = currentUserName || defaultAccountant.nome;
      const { blob, filename, validationCode } = await generateReportPdf(
        pdfSnapshot,
        effectiveScope,
        state.config.prest,
        defaultAccountant,
        docTheme,
        actor,
      );
      if (onUpdateState) {
        const targetClient = activeClientObj || (effectiveClientId ? state.c.find((c) => c.id === effectiveClientId) : null);
        const rec = {
          id: uid(),
          reportKey: effectiveScope === 'todos' ? 'ger_caderno_executivo' : `legacy_${effectiveScope}`,
          reportTitle: REPORT_TAB_TITLES[effectiveScope] || 'Relatório Gerencial',
          category: 'gerencial_documentos' as const,
          companyId: targetClient?.id || 'office',
          companyName: targetClient?.nome || state.config.prest.nome || 'Escritório APEX (Consolidado)',
          companyDoc: targetClient?.doc || state.config.prest.cpf || undefined,
          context: targetClient
            ? (isSelfOfficeClient(targetClient) ? ('apex_proprio' as const) : ('escritorio_em_nome_cliente' as const))
            : ('escritorio_interno' as const),
          detailLevel: 'completo' as const,
          orientation: 'portrait' as const,
          format: 'pdf' as const,
          showLogo: true,
          consolidated: !targetClient,
          periodLabel: `${formatDate(lo)} a ${formatDate(hi)}`,
          emittedAt: new Date().toISOString(),
          emittedBy: actor,
          filename,
          validationCode,
        };
        onUpdateState((prev) => ({
          ...prev,
          reportEmissionHistory: [rec, ...(prev.reportEmissionHistory || [])].slice(0, 250),
        }));
      }
      if (preview && onPreviewFile) {
        onPreviewFile({
          ...buildPdfPreviewTarget({ name: filename, blob }),
          meta: {
            companyName: activeClientObj?.nome || state.config.prest.nome,
            periodLabel: `${formatDate(lo)} a ${formatDate(hi)}`,
            validationCode,
            emittedBy: actor,
          },
        });
        onNotify?.('Prévia do relatório aberta em PDF.', true);
      } else {
        await triggerDownload(filename, blob);
        onNotify?.(
          effectiveScope === 'todos'
            ? 'Caderno completo de relatórios exportado em PDF.'
            : 'Relatório exportado em PDF.',
          true,
        );
      }
    } catch {
      onNotify?.('Não foi possível gerar o PDF do relatório.');
    } finally {
      setExportingPdfScope(null);
    }
  };

  const renderDetailTab = (tp: 'r' | 'p') => {
    const isRec = tp === 'r';
    const detail = isRec ? snapshot.receivablesDetail : snapshot.payablesDetail;
    const {
      realizedItems,
      openCount,
      overdueCount,
      totalExpected,
      totalRealized,
      totalOpen,
      totalOverdue,
      byPerson,
      byMethod,
    } = detail;

    return (
      <div className="space-y-4">
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-2.5 sm:gap-3">
          <KpiCard
            title={isRec ? 'Total recebido' : 'Total pago'}
            value={brl(totalRealized)}
            subtitle={`${realizedItems.length} baixa(s)`}
            accentColor={isRec ? '#0E7A4F' : '#B03A2E'}
          />
          <KpiCard
            title="Previsto no período"
            value={brl(totalExpected)}
            subtitle="por vencimento"
            accentColor="#C9A23A"
          />
          <KpiCard
            title={isRec ? 'A receber em aberto' : 'A pagar em aberto'}
            value={brl(totalOpen)}
            subtitle={`${openCount} em aberto`}
            accentColor="#0B1F40"
          />
          <KpiCard
            title="Em atraso"
            value={brl(totalOverdue)}
            subtitle={`${overdueCount} vencida(s)`}
            accentColor="#B86E00"
          />
        </div>

        <section className="rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-white dark:bg-[#111F36] p-4">
          <h3 className="text-sm font-extrabold mb-3">
            Previsto × {isRec ? 'recebido' : 'pago'} por mês
          </h3>
          <MonthlyBarChart
            months={months}
            seriesA={rows.map((r) => (isRec ? r.prevReceber : r.prevPagar))}
            seriesB={rows.map((r) => (isRec ? r.recebido : r.pago))}
            labelA="Previsto"
            labelB={isRec ? 'Recebido' : 'Pago'}
          />
        </section>

        {isRec ? (
          <section className="space-y-2">
            <h3 className="text-sm font-extrabold">Aging de recebíveis em aberto (todas as datas)</h3>
            <div className="rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-white dark:bg-[#111F36] overflow-x-auto">
              <table className="w-full text-sm border-collapse min-w-[460px]">
                <thead>
                  <tr className="bg-[#F1F3F9] dark:bg-[#17263F] text-left text-xs font-bold uppercase tracking-wider text-[#4B5A73] dark:text-[#B3BFD3]">
                    <th className="px-4 py-2.5">Faixa de vencimento</th>
                    <th className="px-4 py-2.5 text-right">Títulos</th>
                    <th className="px-4 py-2.5 text-right">Saldo em aberto</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E0E4EC] dark:divide-[#22314D]">
                  {agingBuckets.map((b) => (
                    <tr key={b.key}>
                      <td className="px-4 py-2.5 font-medium">{b.label}</td>
                      <td className="px-4 py-2.5 text-right font-mono-num">{b.count}</td>
                      <td
                        className={`px-4 py-2.5 text-right font-mono-num font-bold ${
                          b.key.startsWith('venc_') && b.amount > 0
                            ? 'text-[#B03A2E] dark:text-[#F07B6E]'
                            : ''
                        }`}
                      >
                        {brl(b.amount)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
        ) : (
          <section className="space-y-2">
            <h3 className="text-sm font-extrabold">Consolidado por fornecedor</h3>
            <div className="rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-white dark:bg-[#111F36] overflow-x-auto">
              {supplierRows.length ? (
                <table className="w-full text-sm border-collapse min-w-[540px]">
                  <thead>
                    <tr className="bg-[#F1F3F9] dark:bg-[#17263F] text-left text-xs font-bold uppercase tracking-wider text-[#4B5A73] dark:text-[#B3BFD3]">
                      <th className="px-4 py-2.5">Fornecedor</th>
                      <th className="px-4 py-2.5 text-right">Em aberto (qtde)</th>
                      <th className="px-4 py-2.5 text-right">A pagar</th>
                      <th className="px-4 py-2.5 text-right">Em atraso</th>
                      <th className="px-4 py-2.5 text-right">Já pago</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#E0E4EC] dark:divide-[#22314D]">
                    {supplierRows.map((s) => (
                      <tr key={s.supplier}>
                        <td className="px-4 py-2.5 font-semibold">{s.supplier}</td>
                        <td className="px-4 py-2.5 text-right font-mono-num">{s.openCount}</td>
                        <td className="px-4 py-2.5 text-right font-mono-num">{brl(s.openAmount)}</td>
                        <td className="px-4 py-2.5 text-right font-mono-num text-[#B03A2E] dark:text-[#F07B6E]">
                          {brl(s.overdueAmount)}
                        </td>
                        <td className="px-4 py-2.5 text-right font-mono-num font-bold">{brl(s.paidAmount)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              ) : (
                <div className="p-5 text-center text-sm text-[#4B5A73] dark:text-[#B3BFD3]">
                  Sem fornecedores registrados nos filtros atuais.
                </div>
              )}
            </div>
          </section>
        )}

        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          <section className="space-y-2">
            <h3 className="text-sm font-extrabold">
              Realizado por {isRec ? 'cliente' : 'fornecedor'}
            </h3>
            <div className="rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-white dark:bg-[#111F36] overflow-x-auto">
              {byPerson.length ? (
                <table className="w-full text-sm border-collapse">
                  <thead>
                    <tr className="bg-[#F1F3F9] dark:bg-[#17263F] text-left text-xs font-bold uppercase tracking-wider text-[#4B5A73] dark:text-[#B3BFD3]">
                      <th className="px-4 py-2">{isRec ? 'Cliente' : 'Fornecedor'}</th>
                      <th className="px-4 py-2 text-right">Qtde</th>
                      <th className="px-4 py-2 text-right">Total</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#E0E4EC] dark:divide-[#22314D]">
                    {byPerson.map((row) => (
                      <tr key={row.label}>
                        <td className="px-4 py-2">{row.label}</td>
                        <td className="px-4 py-2 text-right font-mono-num">{row.count}</td>
                        <td className="px-4 py-2 text-right font-mono-num font-bold">{brl(row.total)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              ) : (
                <div className="p-5 text-center text-sm text-[#4B5A73] dark:text-[#B3BFD3]">
                  Sem baixas no período.
                </div>
              )}
            </div>
          </section>

          <section className="space-y-2">
            <h3 className="text-sm font-extrabold">
              Por forma de {isRec ? 'recebimento' : 'pagamento'}
            </h3>
            <div className="rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-white dark:bg-[#111F36] overflow-x-auto">
              {byMethod.length ? (
                <table className="w-full text-sm border-collapse">
                  <thead>
                    <tr className="bg-[#F1F3F9] dark:bg-[#17263F] text-left text-xs font-bold uppercase tracking-wider text-[#4B5A73] dark:text-[#B3BFD3]">
                      <th className="px-4 py-2">Forma</th>
                      <th className="px-4 py-2 text-right">Qtde</th>
                      <th className="px-4 py-2 text-right">Total</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#E0E4EC] dark:divide-[#22314D]">
                    {byMethod.map((row) => (
                      <tr key={row.label}>
                        <td className="px-4 py-2">{row.label}</td>
                        <td className="px-4 py-2 text-right font-mono-num">{row.count}</td>
                        <td className="px-4 py-2 text-right font-mono-num font-bold">{brl(row.total)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              ) : (
                <div className="p-5 text-center text-sm text-[#4B5A73] dark:text-[#B3BFD3]">
                  Sem baixas no período.
                </div>
              )}
            </div>
          </section>
        </div>

        <section className="space-y-2">
          <h3 className="text-sm font-extrabold">
            {isRec ? 'Contas recebidas' : 'Contas pagas'} (detalhamento)
          </h3>
          <div className="rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-white dark:bg-[#111F36] overflow-x-auto">
            {realizedItems.length ? (
              <table className="w-full text-sm border-collapse min-w-[620px]">
                <thead>
                  <tr className="bg-[#F1F3F9] dark:bg-[#17263F] text-left text-xs font-bold uppercase tracking-wider text-[#4B5A73] dark:text-[#B3BFD3]">
                    <th className="px-4 py-2.5">Data</th>
                    <th className="px-4 py-2.5">{isRec ? 'Cliente' : 'Fornecedor'}</th>
                    <th className="px-4 py-2.5">Descrição</th>
                    <th className="px-4 py-2.5">Forma</th>
                    {isRec && <th className="px-4 py-2.5">Recibo</th>}
                    <th className="px-4 py-2.5 text-right">Valor</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E0E4EC] dark:divide-[#22314D]">
                  {realizedItems.map(({ entry: l, settlement, counterparty }) => (
                    <tr key={`${l.id}-${settlement.id}`}>
                      <td className="px-4 py-2.5 font-mono-num">{formatDate(settlement.data)}</td>
                      <td className="px-4 py-2.5">{counterparty}</td>
                      <td className="px-4 py-2.5">
                        {l.desc}
                        {settlement.valor < l.valor && (
                          <span className="ml-1.5 text-xs text-[#4B5A73] dark:text-[#B3BFD3]">
                            (parcial de {brl(l.valor)})
                          </span>
                        )}
                      </td>
                      <td className="px-4 py-2.5">{settlement.forma || '—'}</td>
                      {isRec && <td className="px-4 py-2.5 font-mono-num">{settlement.rnum || l.rnum || '—'}</td>}
                      <td className="px-4 py-2.5 text-right font-mono-num font-bold">
                        {brl(settlement.valor)}
                      </td>
                    </tr>
                  ))}
                </tbody>
                <tfoot>
                  <tr className="border-t border-[#E0E4EC] dark:border-[#22314D] bg-[#F1F3F9]/50 dark:bg-[#17263F]/50 font-bold">
                    <td colSpan={isRec ? 5 : 4} className="px-4 py-2.5">
                      Total
                    </td>
                    <td className="px-4 py-2.5 text-right font-mono-num">{brl(totalRealized)}</td>
                  </tr>
                </tfoot>
              </table>
            ) : (
              <div className="p-6 text-center text-sm text-[#4B5A73] dark:text-[#B3BFD3]">
                Nenhuma conta {isRec ? 'recebida' : 'paga'} no período.
              </div>
            )}
          </div>
        </section>
      </div>
    );
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-xl font-extrabold tracking-tight">Central de Relatórios</h2>
          <p className="text-xs text-[#4B5A73] dark:text-[#B3BFD3]">
            Honorários (projetado × realizado), DRE, financeiro, fiscal/contábil, comercial, operacional e dossiê 360° por cliente · Resp. Técnico:{' '}
            <strong className="text-[#0B1F40] dark:text-[#F1F3F8]">
              {formatAccountantCredential(defaultAccountant)}
            </strong>
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 print:hidden">
          <DocumentThemeSelect
            value={docTheme}
            onChange={setDocTheme}
            ariaLabel="Modelo visual profissional do relatório PDF"
          />

          <select
            aria-label="Período"
            value={period}
            onChange={(e) => setPeriod(e.target.value)}
            className="rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-white dark:bg-[#111F36] px-3.5 py-2 text-sm font-semibold"
          >
            <option value="1">Este mês</option>
            <option value="3">Últimos 3 meses</option>
            <option value="6">Últimos 6 meses</option>
            <option value="12">Últimos 12 meses</option>
            <option value="todos">Tudo</option>
            <option value="custom">Período personalizado</option>
          </select>

          <button
            type="button"
            onClick={handleExportCsv}
            className="inline-flex items-center gap-1.5 rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-white dark:bg-[#111F36] px-3.5 py-2 text-sm font-bold text-[#0B1F40] dark:text-[#F1F3F8] hover:bg-[#F1F3F9] dark:hover:bg-[#17263F] transition cursor-pointer whitespace-nowrap"
          >
            <Download className="h-4 w-4" />
            Exportar CSV
          </button>

          <button
            type="button"
            data-testid="reports-advanced-export-btn"
            onClick={() => setAdvancedExportOpen(true)}
            title="Gerar PDF consolidado por empresa com gráficos de Fluxo de Caixa, Obrigações Fiscais pendentes e Resumo de Honorários"
            className="inline-flex items-center gap-1.5 rounded-xl apex-btn-gold px-3.5 py-2 text-sm font-extrabold transition cursor-pointer whitespace-nowrap"
          >
            <FileBarChart2 className="h-4 w-4" />
            PDF Consolidado (Empresa)
          </button>

          {onPreviewFile && (
            <button
              type="button"
              data-testid="reports-preview-pdf-btn"
              disabled={exportingPdfScope !== null}
              onClick={() => void handleExportPdf(subTab, true)}
              className="inline-flex items-center gap-1.5 rounded-xl border border-[#0284C7]/40 bg-[#F0F9FF] dark:bg-[#0284C7]/15 text-[#0369A1] dark:text-[#7DD3FC] px-3.5 py-2 text-sm font-bold hover:brightness-95 transition cursor-pointer whitespace-nowrap disabled:opacity-60"
            >
              <Eye className="h-4 w-4" />
              Visualizar PDF
            </button>
          )}

          <button
            type="button"
            disabled={exportingPdfScope !== null}
            onClick={() => void handleExportPdf(subTab, false)}
            className="inline-flex items-center gap-1.5 rounded-xl bg-[#0B1F40] dark:bg-[#173566] text-white px-3.5 py-2 text-sm font-bold hover:brightness-110 transition cursor-pointer whitespace-nowrap disabled:opacity-60"
          >
            <FileText className="h-4 w-4" />
            {exportingPdfScope === subTab ? 'Gerando PDF...' : 'Exportar PDF'}
          </button>

          <button
            type="button"
            disabled={exportingPdfScope !== null}
            onClick={() => handleExportPdf('todos')}
            title="Baixar caderno completo em PDF com todos os relatórios financeiros e de gestão"
            className="inline-flex items-center gap-1.5 rounded-xl border border-[#C9A23A]/60 bg-[#FEFCE8] dark:bg-[#231F12] text-[#8C6A12] dark:text-[#FCD34D] px-3.5 py-2 text-sm font-bold hover:brightness-95 transition cursor-pointer whitespace-nowrap disabled:opacity-60"
          >
            <Files className="h-4 w-4" />
            {exportingPdfScope === 'todos' ? 'Gerando caderno...' : 'Todos os relatórios (PDF)'}
          </button>

          <button
            type="button"
            onClick={() => window.print()}
            className="inline-flex items-center gap-1.5 rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-white dark:bg-[#111F36] px-3.5 py-2 text-sm font-bold text-[#0B1F40] dark:text-[#F1F3F8] hover:bg-[#F1F3F9] dark:hover:bg-[#17263F] transition cursor-pointer whitespace-nowrap"
          >
            <Printer className="h-4 w-4" />
            Imprimir
          </button>
        </div>
      </div>

      {subTab !== 'catalogo' && subTab !== 'historico' && (
      <div className="rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-white dark:bg-[#111F36] p-3.5 space-y-2.5">
        <div className="flex flex-wrap items-end gap-2.5">
          <label className="flex-1 min-w-[180px] text-xs font-bold text-[#4B5A73] dark:text-[#B3BFD3]">
            Cliente ou fornecedor
            <select
              value={personFilter}
              onChange={(e) => setPersonFilter(e.target.value)}
              className="mt-1 w-full rounded-lg border border-[#E0E4EC] dark:border-[#22314D] bg-[#F4F6FA] dark:bg-[#0A1424] px-3 py-1.5 text-sm font-normal"
            >
              <option value="">Todos</option>
              {state.c.map((c) => (
                <option key={c.id} value={`c:${c.id}`}>
                  Cliente · {c.nome}
                </option>
              ))}
              {suppliers.map((s) => (
                <option key={s} value={`f:${s}`}>
                  Fornecedor · {s}
                </option>
              ))}
            </select>
          </label>

          <label className="min-w-[160px] text-xs font-bold text-[#4B5A73] dark:text-[#B3BFD3]">
            Plano
            <select
              value={planFilter}
              onChange={(e) => setPlanFilter(e.target.value)}
              className="mt-1 w-full rounded-lg border border-[#E0E4EC] dark:border-[#22314D] bg-[#F4F6FA] dark:bg-[#0A1424] px-3 py-1.5 text-sm font-normal"
            >
              <option value="">Todos</option>
              <option value="-">Sem plano</option>
              {state.pl.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.nome}
                </option>
              ))}
            </select>
          </label>

          <label className="min-w-[160px] text-xs font-bold text-[#4B5A73] dark:text-[#B3BFD3]">
            Forma de pagamento
            <select
              value={methodFilter}
              onChange={(e) => setMethodFilter(e.target.value)}
              className="mt-1 w-full rounded-lg border border-[#E0E4EC] dark:border-[#22314D] bg-[#F4F6FA] dark:bg-[#0A1424] px-3 py-1.5 text-sm font-normal"
            >
              <option value="">Todas</option>
              {PAYMENT_METHODS.map((pm) => (
                <option key={pm} value={pm}>
                  {pm}
                </option>
              ))}
            </select>
          </label>

          {period === 'custom' && (
            <>
              <label className="text-xs font-bold text-[#4B5A73] dark:text-[#B3BFD3]">
                Data inicial
                <input
                  type="date"
                  value={customStart}
                  onChange={(e) => setCustomStart(e.target.value)}
                  className="mt-1 rounded-lg border border-[#E0E4EC] dark:border-[#22314D] bg-[#F4F6FA] dark:bg-[#0A1424] px-3 py-1.5 text-sm font-normal"
                />
              </label>
              <label className="text-xs font-bold text-[#4B5A73] dark:text-[#B3BFD3]">
                Data final
                <input
                  type="date"
                  value={customEnd}
                  onChange={(e) => setCustomEnd(e.target.value)}
                  className="mt-1 rounded-lg border border-[#E0E4EC] dark:border-[#22314D] bg-[#F4F6FA] dark:bg-[#0A1424] px-3 py-1.5 text-sm font-normal"
                />
              </label>
            </>
          )}
        </div>

        <div className="text-xs text-[#4B5A73] dark:text-[#B3BFD3]">
          Período financeiro: {formatDate(lo)} a {formatDate(hi)}
          {period === 'custom' && !useCustom ? ' (informe as duas datas)' : ''}
        </div>
      </div>
      )}

      <div className="rounded-xl border border-[#D4E2EA] dark:border-[#1E3B4F] bg-white dark:bg-[#0D1E31] p-2.5 sm:p-3 space-y-2.5 print:hidden">
        <div className="flex flex-col sm:flex-row sm:items-center gap-1.5">
          <span className="sm:w-[74px] shrink-0 text-[11px] font-extrabold uppercase tracking-wider text-[#0D7B7B] dark:text-[#5EEAD4] pl-0.5 sm:pl-1">
            Escritório
          </span>
          <div className="flex flex-wrap gap-1.5 sm:gap-1 flex-1" role="tablist" aria-label="Relatórios do escritório">
            {OFFICE_REPORT_TABS.map(([k, label]) => (
              <button
                key={k}
                type="button"
                role="tab"
                aria-selected={subTab === k}
                onClick={() => setSubTab(k)}
                className={`px-2.5 py-1.5 rounded-lg text-xs font-bold transition cursor-pointer whitespace-nowrap ${
                  subTab === k
                    ? 'bg-[#09233B] dark:bg-[#0D7B7B] text-white shadow-xs'
                    : 'bg-[#F1F5F8] dark:bg-[#11263C] text-[#4B5A73] dark:text-[#B3BFD3] hover:text-[#0B1F40] dark:hover:text-white'
                }`}
              >
                {label}
              </button>
            ))}
          </div>
        </div>

        <div className="flex flex-col sm:flex-row sm:items-center gap-1.5 pt-2 border-t border-[#E0E4EC] dark:border-[#1E3B4F]">
          <span className="sm:w-[74px] shrink-0 text-[11px] font-extrabold uppercase tracking-wider text-[#B86E00] dark:text-[#FBBF24] pl-0.5 sm:pl-1">
            Clientes
          </span>
          <div className="flex flex-wrap gap-1.5 sm:gap-1 flex-1" role="tablist" aria-label="Relatórios voltados aos clientes">
            {CLIENT_REPORT_TABS.map(([k, label]) => (
              <button
                key={k}
                type="button"
                role="tab"
                aria-selected={subTab === k}
                onClick={() => setSubTab(k)}
                className={`px-2.5 py-1.5 rounded-lg text-xs font-bold transition cursor-pointer whitespace-nowrap ${
                  subTab === k
                    ? 'bg-[#0D7B7B] dark:bg-[#D4A437] text-white dark:text-[#1A1305] shadow-xs'
                    : 'bg-[#F1F5F8] dark:bg-[#11263C] text-[#4B5A73] dark:text-[#B3BFD3] hover:text-[#0B1F40] dark:hover:text-white'
                }`}
              >
                {label}
              </button>
            ))}
          </div>
        </div>
      </div>

      {(subTab === 'catalogo' || subTab === 'historico') && (
        <UnifiedReportsCenterPanel
          mode="office"
          state={state}
          activeClient={activeClientObj}
          actorName={currentUserName || defaultAccountant.nome}
          initialView={subTab === 'historico' ? 'historico' : 'catalogo'}
          hideViewTabs
          onUpdateState={onUpdateState}
          onPreviewFile={onPreviewFile}
          onNotify={onNotify}
        />
      )}

      {subTab === 'honorarios' && (
        <HonorariosAnalysisPanel
          state={state}
          baseMonths={months}
          personFilter={personFilter}
          planFilter={planFilter}
          methodFilter={methodFilter}
          today={today}
        />
      )}

      {subTab === 'fiscal_contabil' && (
        <FiscalAccountingReportPanel report={snapshot.fiscalAccountingReport} />
      )}

      {subTab === 'comercial_apoio' && (
        <CommercialSupportReportPanel report={snapshot.commercialSupportReport} />
      )}

      {subTab === 'operacional_cliente' && (
        <OperationalSatisfactionReportPanel report={snapshot.operationalReport} />
      )}

      {subTab === 'dossie_cliente' && (
        <ClientDossierReportPanel
          state={state}
          selectedClientId={
            personFilter.startsWith('c:') ? personFilter.slice(2) : dossierClientId
          }
          onSelectClientId={(cid) => {
            setDossierClientId(cid);
            if (personFilter.startsWith('c:')) {
              setPersonFilter(`c:${cid}`);
            }
          }}
          months={months}
          today={today}
          onPreviewClientPdf={
            onPreviewFile ? () => void handleExportPdf('dossie_cliente', true) : undefined
          }
          onExportClientPdf={() => void handleExportPdf('dossie_cliente', false)}
          exportingPdf={exportingPdfScope === 'dossie_cliente'}
        />
      )}

      {subTab === 'resumo' && (
        <div className="space-y-4">
          {(!activeClientId || isSelfOfficeSelected) && (
            <ApexConsolidatedFinancialHub
              state={state}
              today={today}
              defaultTab="extrato"
              onNotify={onNotify}
            />
          )}
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-2.5 sm:gap-3">
            <KpiCard title="Recebido" value={brl(totalRec)} subtitle="no período" accentColor="#0E7A4F" />
            <KpiCard title="Pago" value={brl(totalPago)} subtitle="no período" accentColor="#B03A2E" />
            <KpiCard
              title="Resultado realizado"
              value={brl(totalRec - totalPago)}
              subtitle="recebido − pago"
              accentColor="#C9A23A"
            />
            <KpiCard
              title="Inadimplência"
              value={brl(overdueInPeriod)}
              subtitle={`${delinquencyPct}% do previsto`}
              accentColor="#B86E00"
            />
          </div>

          <D3AnnualComparisonChart
            summary={annualSummary}
            selectedYear={annualSummary.selectedYear}
            basis={annualBasis}
            onChangeYear={setAnnualYear}
            onChangeBasis={setAnnualBasis}
          />

          <ProfitabilityComparisonChart
            report={profitabilityReport}
            groupBy={profitGroupBy}
            basis={profitBasis}
            allocateOverhead={allocateOverhead}
            onChangeGroupBy={setProfitGroupBy}
            onChangeBasis={setProfitBasis}
            onToggleAllocateOverhead={setAllocateOverhead}
            onExportCsv={handleExportProfitabilityCsv}
          />

          <section className="rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-white dark:bg-[#111F36] p-4">
            <h3 className="text-sm font-extrabold mb-3">Recebido × pago por mês (período selecionado)</h3>
            <MonthlyBarChart
              months={months}
              seriesA={rows.map((r) => r.recebido)}
              seriesB={rows.map((r) => r.pago)}
              labelA="Recebido"
              labelB="Pago"
            />
          </section>

          <section className="space-y-2">
            <h3 className="text-sm font-extrabold">DRE e resultado mensal</h3>
            <div className="rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-white dark:bg-[#111F36] overflow-x-auto">
              <table className="w-full text-sm border-collapse min-w-[660px]">
                <thead>
                  <tr className="bg-[#F1F3F9] dark:bg-[#17263F] text-left text-xs font-bold uppercase tracking-wider text-[#4B5A73] dark:text-[#B3BFD3]">
                    <th className="px-4 py-2.5">Mês</th>
                    <th className="px-4 py-2.5 text-right">A receber</th>
                    <th className="px-4 py-2.5 text-right">Recebido</th>
                    <th className="px-4 py-2.5 text-right">A pagar</th>
                    <th className="px-4 py-2.5 text-right">Pago</th>
                    <th className="px-4 py-2.5 text-right">Saldo previsto</th>
                    <th className="px-4 py-2.5 text-right">Resultado realizado</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E0E4EC] dark:divide-[#22314D]">
                  {rows.map((r) => (
                    <tr key={r.month}>
                      <td className="px-4 py-2.5">{monthLabel(r.month)}</td>
                      <td className="px-4 py-2.5 text-right font-mono-num">{brl(r.prevReceber)}</td>
                      <td className="px-4 py-2.5 text-right font-mono-num">{brl(r.recebido)}</td>
                      <td className="px-4 py-2.5 text-right font-mono-num">{brl(r.prevPagar)}</td>
                      <td className="px-4 py-2.5 text-right font-mono-num">{brl(r.pago)}</td>
                      <td className="px-4 py-2.5 text-right font-mono-num">{brl(r.prevReceber - r.prevPagar)}</td>
                      <td className="px-4 py-2.5 text-right font-mono-num font-bold">
                        {brl(r.recebido - r.pago)}
                      </td>
                    </tr>
                  ))}
                </tbody>
                <tfoot>
                  <tr className="border-t border-[#E0E4EC] dark:border-[#22314D] bg-[#F1F3F9]/50 dark:bg-[#17263F]/50 font-bold">
                    <td className="px-4 py-2.5">Total</td>
                    <td className="px-4 py-2.5 text-right font-mono-num">{brl(totalPrevR)}</td>
                    <td className="px-4 py-2.5 text-right font-mono-num">{brl(totalRec)}</td>
                    <td className="px-4 py-2.5 text-right font-mono-num">{brl(totalPrevP)}</td>
                    <td className="px-4 py-2.5 text-right font-mono-num">{brl(totalPago)}</td>
                    <td className="px-4 py-2.5 text-right font-mono-num">{brl(totalPrevR - totalPrevP)}</td>
                    <td className="px-4 py-2.5 text-right font-mono-num">{brl(totalRec - totalPago)}</td>
                  </tr>
                </tfoot>
              </table>
            </div>
          </section>
        </div>
      )}

      {(subTab === 'r' || subTab === 'p') && renderDetailTab(subTab)}

      {subTab === 'clientes' && (
        <div className="space-y-4">
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-2.5 sm:gap-3">
            <KpiCard
              title="Clientes cadastrados"
              value={String(clientsReport.totalClients)}
              subtitle={`${clientsReport.activeClients} ativo(s) · ${clientsReport.portalEnabledCount} com portal`}
              accentColor="#0B1F40"
            />
            <KpiCard
              title="MRR da carteira"
              value={brl(clientsReport.totalMrr)}
              subtitle="soma dos contratos ativos"
              accentColor="#0E7A4F"
            />
            <KpiCard
              title="Inadimplência total"
              value={brl(clientsReport.totalOverdue)}
              subtitle={`${clientsReport.overdueClientsCount} cliente(s) em atraso`}
              accentColor="#B03A2E"
            />
            <KpiCard
              title="Pontualidade média"
              value={clientsReport.avgPunctuality !== null ? `${clientsReport.avgPunctuality}%` : '—'}
              subtitle="pagamentos até o vencimento"
              accentColor="#C9A23A"
            />
          </div>

          <section className="space-y-2">
            <h3 className="text-sm font-extrabold">Relatório completo da carteira de clientes</h3>
            <div className="rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-white dark:bg-[#111F36] overflow-x-auto">
              {clientsReport.rows.length ? (
                <table className="w-full text-sm border-collapse min-w-[780px]">
                  <thead>
                    <tr className="bg-[#F1F3F9] dark:bg-[#17263F] text-left text-xs font-bold uppercase tracking-wider text-[#4B5A73] dark:text-[#B3BFD3]">
                      <th className="px-4 py-2.5">Cliente</th>
                      <th className="px-4 py-2.5">CNPJ / CPF</th>
                      <th className="px-4 py-2.5">Situação</th>
                      <th className="px-4 py-2.5 text-right">Contratos</th>
                      <th className="px-4 py-2.5 text-right">MRR</th>
                      <th className="px-4 py-2.5 text-right">Em aberto</th>
                      <th className="px-4 py-2.5 text-right">Em atraso</th>
                      <th className="px-4 py-2.5 text-right">Pontualidade</th>
                      <th className="px-4 py-2.5">Portal</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#E0E4EC] dark:divide-[#22314D]">
                    {clientsReport.rows.map((r) => {
                      const st = SIT_LABEL[r.sit];
                      return (
                        <tr key={r.id}>
                          <td className="px-4 py-2.5 font-semibold">{r.nome}</td>
                          <td className="px-4 py-2.5 font-mono-num">{r.doc}</td>
                          <td className="px-4 py-2.5">
                            <StatusLabel tone={st.tone} label={st.label} />
                          </td>
                          <td className="px-4 py-2.5 text-right font-mono-num">{r.contractCount}</td>
                          <td className="px-4 py-2.5 text-right font-mono-num">{brl(r.mrr)}</td>
                          <td className="px-4 py-2.5 text-right font-mono-num">{brl(r.aberto)}</td>
                          <td className="px-4 py-2.5 text-right font-mono-num font-bold text-[#B03A2E] dark:text-[#F07B6E]">
                            {brl(r.atraso)}
                          </td>
                          <td className="px-4 py-2.5 text-right font-mono-num">
                            {r.punctuality !== null ? `${r.punctuality}%` : '—'}
                          </td>
                          <td className="px-4 py-2.5">
                            <StatusLabel
                              tone={r.portalAtivo ? 'success' : 'neutral'}
                              label={r.portalAtivo ? 'Ativo' : 'Desativado'}
                            />
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              ) : (
                <div className="p-6 text-center text-sm text-[#4B5A73] dark:text-[#B3BFD3]">
                  Nenhum cliente encontrado.
                </div>
              )}
            </div>
          </section>
        </div>
      )}

      {subTab === 'contratos' && (
        <div className="space-y-4">
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-2.5 sm:gap-3">
            <KpiCard
              title="Contratos ativos"
              value={String(contractsReport.totalContracts)}
              subtitle={`${contractsReport.byPlan.length} plano(s) em uso`}
              accentColor="#0B1F40"
            />
            <KpiCard
              title="Receita mensal (MRR)"
              value={brl(contractsReport.totalMrr)}
              subtitle="faturamento recorrente"
              accentColor="#0E7A4F"
            />
            <KpiCard
              title="Ticket médio"
              value={brl(contractsReport.averageTicket)}
              subtitle="por contrato"
              accentColor="#C9A23A"
            />
            <KpiCard
              title="Vigências críticas"
              value={String(contractsReport.expiring30Count + contractsReport.expiredCount)}
              subtitle={`${contractsReport.expiredCount} expirado(s) · ${contractsReport.expiring30Count} em 30d`}
              accentColor="#B86E00"
            />
          </div>

          <section className="space-y-2">
            <h3 className="text-sm font-extrabold">Distribuição de receita por plano</h3>
            <div className="rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-white dark:bg-[#111F36] overflow-x-auto">
              {contractsReport.byPlan.length ? (
                <table className="w-full text-sm border-collapse min-w-[460px]">
                  <thead>
                    <tr className="bg-[#F1F3F9] dark:bg-[#17263F] text-left text-xs font-bold uppercase tracking-wider text-[#4B5A73] dark:text-[#B3BFD3]">
                      <th className="px-4 py-2.5">Plano</th>
                      <th className="px-4 py-2.5 text-right">Contratos</th>
                      <th className="px-4 py-2.5 text-right">Receita mensal</th>
                      <th className="px-4 py-2.5 text-right">Participação</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#E0E4EC] dark:divide-[#22314D]">
                    {contractsReport.byPlan.map((p) => (
                      <tr key={p.planId}>
                        <td className="px-4 py-2.5 font-semibold">{p.planName}</td>
                        <td className="px-4 py-2.5 text-right font-mono-num">{p.contractCount}</td>
                        <td className="px-4 py-2.5 text-right font-mono-num font-bold">{brl(p.mrr)}</td>
                        <td className="px-4 py-2.5 text-right font-mono-num">
                          {String(p.sharePct).replace('.', ',')}%
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              ) : (
                <div className="p-5 text-center text-sm text-[#4B5A73] dark:text-[#B3BFD3]">
                  Nenhum contrato cadastrado.
                </div>
              )}
            </div>
          </section>

          <section className="space-y-2">
            <h3 className="text-sm font-extrabold">Relação de contratos e vigências</h3>
            <div className="rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-white dark:bg-[#111F36] overflow-x-auto">
              {contractsReport.rows.length ? (
                <table className="w-full text-sm border-collapse min-w-[700px]">
                  <thead>
                    <tr className="bg-[#F1F3F9] dark:bg-[#17263F] text-left text-xs font-bold uppercase tracking-wider text-[#4B5A73] dark:text-[#B3BFD3]">
                      <th className="px-4 py-2.5">Cliente</th>
                      <th className="px-4 py-2.5">Plano</th>
                      <th className="px-4 py-2.5 text-right">Mensalidade</th>
                      <th className="px-4 py-2.5 text-right">Dia venc.</th>
                      <th className="px-4 py-2.5 text-right">Parcelas pagas</th>
                      <th className="px-4 py-2.5 text-right">Saldo contrato</th>
                      <th className="px-4 py-2.5">Expiração</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#E0E4EC] dark:divide-[#22314D]">
                    {contractsReport.rows.map((r) => (
                      <tr key={r.id}>
                        <td className="px-4 py-2.5 font-semibold">{r.clientName}</td>
                        <td className="px-4 py-2.5">{r.planName}</td>
                        <td className="px-4 py-2.5 text-right font-mono-num font-bold">{brl(r.valor)}</td>
                        <td className="px-4 py-2.5 text-right font-mono-num">{r.dia}</td>
                        <td className="px-4 py-2.5 text-right font-mono-num">
                          {r.paidCount} de {r.totalParcels}
                        </td>
                        <td className="px-4 py-2.5 text-right font-mono-num">{brl(r.openAmount)}</td>
                        <td className="px-4 py-2.5 font-mono-num">
                          {r.expirationDate ? (
                            <span
                              className={
                                r.daysRemaining !== null && r.daysRemaining < 0
                                  ? 'font-bold text-[#B03A2E] dark:text-[#F07B6E]'
                                  : r.daysRemaining !== null && r.daysRemaining <= 30
                                    ? 'font-bold text-[#B86E00] dark:text-[#FBBF24]'
                                    : ''
                              }
                            >
                              {formatDate(r.expirationDate)}
                            </span>
                          ) : (
                            'Indeterminada'
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              ) : (
                <div className="p-6 text-center text-sm text-[#4B5A73] dark:text-[#B3BFD3]">
                  Nenhum contrato encontrado.
                </div>
              )}
            </div>
          </section>
        </div>
      )}

      {subTab === 'documentos' && (
        <div className="space-y-4">
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-2.5 sm:gap-3">
            <KpiCard
              title="Documentos arquivados"
              value={String(docsReport.totalDocs)}
              subtitle={`${docsReport.clientUploadsCount} envio(s) recebidos pelo portal`}
              accentColor="#0B1F40"
            />
            <KpiCard
              title="Guias em aberto"
              value={brl(docsReport.guidesOpenAmount)}
              subtitle={`${docsReport.guidesCount} guia(s) emitida(s)`}
              accentColor="#B86E00"
            />
            <KpiCard
              title="Guias quitadas"
              value={brl(docsReport.guidesPaidAmount)}
              subtitle="marcadas como pagas"
              accentColor="#0E7A4F"
            />
            <KpiCard
              title="Validades em alerta"
              value={String(docsReport.expiredDocsCount + docsReport.expiringDocsCount)}
              subtitle={`${docsReport.expiredDocsCount} vencido(s) · ${docsReport.expiringDocsCount} a vencer`}
              accentColor="#B03A2E"
            />
          </div>

          <section className="space-y-2">
            <h3 className="text-sm font-extrabold">Inventário de documentos, guias e validades</h3>
            <div className="rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-white dark:bg-[#111F36] overflow-x-auto">
              {docsReport.rows.length ? (
                <table className="w-full text-sm border-collapse min-w-[740px]">
                  <thead>
                    <tr className="bg-[#F1F3F9] dark:bg-[#17263F] text-left text-xs font-bold uppercase tracking-wider text-[#4B5A73] dark:text-[#B3BFD3]">
                      <th className="px-4 py-2.5">Data</th>
                      <th className="px-4 py-2.5">Cliente</th>
                      <th className="px-4 py-2.5">Documento / Arquivo</th>
                      <th className="px-4 py-2.5">Tipo</th>
                      <th className="px-4 py-2.5">Validade / Ref.</th>
                      <th className="px-4 py-2.5 text-right">Valor guia</th>
                      <th className="px-4 py-2.5">Situação</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#E0E4EC] dark:divide-[#22314D]">
                    {docsReport.rows.map((r) => (
                      <tr key={r.id}>
                        <td className="px-4 py-2.5 font-mono-num">{formatDate(r.data)}</td>
                        <td className="px-4 py-2.5 font-semibold">{r.clientName}</td>
                        <td className="px-4 py-2.5">{r.nome}</td>
                        <td className="px-4 py-2.5">{r.tipoNome}</td>
                        <td className="px-4 py-2.5 font-mono-num">
                          {r.validadeTone === 'v' ? (
                            <StatusLabel tone="danger" label={r.validadeLabel} />
                          ) : r.validadeTone === 'a' ? (
                            <StatusLabel tone="warning" label={r.validadeLabel} />
                          ) : (
                            r.validadeLabel
                          )}
                        </td>
                        <td className="px-4 py-2.5 text-right font-mono-num">
                          {r.valor > 0 ? brl(r.valor) : '—'}
                        </td>
                        <td className="px-4 py-2.5">
                          {r.guiaStatus === 'Paga' ? (
                            <StatusLabel tone="success" label="Paga" />
                          ) : r.guiaStatus === 'Em aberto' ? (
                            <StatusLabel tone="warning" label="Em aberto" />
                          ) : (
                            r.direcao
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              ) : (
                <div className="p-6 text-center text-sm text-[#4B5A73] dark:text-[#B3BFD3]">
                  Nenhum documento ou guia registrado.
                </div>
              )}
            </div>
          </section>
        </div>
      )}

      {subTab === 'rh' && (
        <div className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
            <KpiCard
              title="Colaboradores ativos"
              value={String(hrReport.activeCount)}
              subtitle={`${hrReport.totalEmployees} registro(s) totais`}
              accentColor="#0E7A4F"
            />
            <KpiCard
              title="Folha salarial ativa"
              value={brl(hrReport.totalActivePayroll)}
              subtitle="soma dos salários ativos"
              accentColor="#0B1F40"
            />
            <KpiCard
              title="Em admissão / rescisão"
              value={`${hrReport.onboardingCount} / ${hrReport.terminatingCount}`}
              subtitle={`${hrReport.dismissedCount} desligado(s)`}
              accentColor="#C9A23A"
            />
            <KpiCard
              title="Solicitações de Pessoal"
              value={String(hrReport.openRequestsCount)}
              subtitle={`${hrReport.completedRequestsCount} concluída(s)`}
              accentColor="#B86E00"
            />
          </div>

          <section className="space-y-2">
            <h3 className="text-sm font-extrabold">Quadro e folha salarial por empresa</h3>
            <div className="rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-white dark:bg-[#111F36] overflow-x-auto">
              {hrReport.byCompany.length ? (
                <table className="w-full text-sm border-collapse min-w-[660px]">
                  <thead>
                    <tr className="bg-[#F1F3F9] dark:bg-[#17263F] text-left text-xs font-bold uppercase tracking-wider text-[#4B5A73] dark:text-[#B3BFD3]">
                      <th className="px-4 py-2.5">Empresa</th>
                      <th className="px-4 py-2.5 text-right">Ativos</th>
                      <th className="px-4 py-2.5 text-right">Em admissão</th>
                      <th className="px-4 py-2.5 text-right">Em rescisão</th>
                      <th className="px-4 py-2.5 text-right">Desligados</th>
                      <th className="px-4 py-2.5 text-right">Folha mensal</th>
                      <th className="px-4 py-2.5 text-right">Pedidos abertos</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#E0E4EC] dark:divide-[#22314D]">
                    {hrReport.byCompany.map((c) => (
                      <tr key={c.clientId}>
                        <td className="px-4 py-2.5 font-semibold">{c.clientName}</td>
                        <td className="px-4 py-2.5 text-right font-mono-num">{c.active}</td>
                        <td className="px-4 py-2.5 text-right font-mono-num">{c.onboarding}</td>
                        <td className="px-4 py-2.5 text-right font-mono-num">{c.terminating}</td>
                        <td className="px-4 py-2.5 text-right font-mono-num">{c.dismissed}</td>
                        <td className="px-4 py-2.5 text-right font-mono-num font-bold">
                          {brl(c.monthlyPayroll)}
                        </td>
                        <td className="px-4 py-2.5 text-right font-mono-num">{c.openRequests}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              ) : (
                <div className="p-6 text-center text-sm text-[#4B5A73] dark:text-[#B3BFD3]">
                  Nenhum colaborador ou pedido de Pessoal cadastrado.
                </div>
              )}
            </div>
          </section>
        </div>
      )}

      <footer className="rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-white dark:bg-[#111F36] px-4 py-3 flex flex-wrap items-center justify-between gap-2 text-xs text-[#4B5A73] dark:text-[#B3BFD3]">
        <span>
          <strong className="text-[#0B1F40] dark:text-[#F1F3F8]">{state.config.prest.nome}</strong> · CNPJ/CPF:{' '}
          {defaultAccountant.cpf || state.config.prest.cpf}
        </span>
        <span>
          Contador Responsável:{' '}
          <strong className="text-[#0B1F40] dark:text-[#F1F3F8]">
            {formatAccountantCredential(defaultAccountant)}
          </strong>
        </span>
      </footer>

      <ConsolidatedReportExportModal
        open={advancedExportOpen}
        state={state}
        initialClientId={
          personFilter.startsWith('c:')
            ? personFilter.slice(2)
            : activeClientId || dossierClientId
        }
        docTheme={docTheme}
        accountant={defaultAccountant}
        onChangeDocTheme={setDocTheme}
        onPreviewFile={onPreviewFile}
        onNotify={onNotify}
        onClose={() => setAdvancedExportOpen(false)}
      />
    </div>
  );
}
