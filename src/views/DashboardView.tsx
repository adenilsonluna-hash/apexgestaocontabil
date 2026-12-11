import { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowRight,
  BarChart3,
  BookOpenCheck,
  Briefcase,
  CalendarClock,
  CheckCircle2,
  ChevronDown,
  Clock,
  CreditCard,
  DatabaseBackup,
  Download,
  Eye,
  FileCheck2,
  FileSpreadsheet,
  FileText,
  Landmark,
  RefreshCw,
  ShieldCheck,
  TrendingUp,
  Users,
  Wallet,
} from 'lucide-react';
import {
  AccountingSubView,
  AppState,
  Client,
  ClientAreaSubView,
  FinanceSubView,
  LedgerEntry,
  ManagementSubView,
  SettingsSubView,
} from '../types/apex';
import { buildApexCommandCenterMetrics } from '../utils/apexCommandCenter';
import { buildDashboardOverview } from '../utils/dashboardMetrics';
import { filterScopedDashboardLedgerEntries } from '../utils/companyScope';
import { isSelfOfficeClient } from '../utils/selfOfficeClient';
import { computeExecutiveMarginMetrics } from '../utils/executivePresentation';
import {
  buildCashFlowSeries,
  buildForecastCashFlowSeries,
  CashFlowBasis,
  getClientName,
  getEntryPaidAmount,
  getEntryRemainingAmount,
  getEntryStatus,
  getPayableDueSoonInfo,
  getReceivableDueSoonInfo,
} from '../utils/finance';
import { TAX_REGIME_SHORT_LABELS } from '../utils/regimeObligations';
import { brl, formatDate, lastMonths, monthLabel, nextMonths, todayIso } from '../utils/format';
import { ApexAccountingIntegratedPanel } from '../components/ApexAccountingIntegratedPanel';
import { ApexConsolidatedFinancialHub } from '../components/ApexConsolidatedFinancialHub';
import { ApexPortfolioAndProductivityPanel } from '../components/ApexPortfolioAndProductivityPanel';
import { CashFlowForecastBarChart } from '../components/CashFlowForecastBarChart';
import { CashFlowLineChart } from '../components/CashFlowLineChart';
import { CashFlowTrendMiniChart } from '../components/CashFlowTrendMiniChart';
import { DashboardClientIndicatorsPanel } from '../components/DashboardClientIndicatorsPanel';
import { DashboardTaxAlertsPanel } from '../components/DashboardTaxAlertsPanel';
import { DueSoonAlert } from '../components/DueSoonAlert';
import { ExecutiveDonutRing } from '../components/ExecutiveDashboardWidgets';
import { HrPendingAlert } from '../components/HrPendingAlert';
import { OperationalCashFlowKpiBanner } from '../components/OperationalCashFlowKpiBanner';
import { RadarNicheConsumptionWidget } from '../components/RadarNicheConsumptionWidget';
import { RecurringTasksAlert } from '../components/RecurringTasksAlert';
import { StatusLabel } from '../components/StatusBadge';
import { UnifiedReportModal } from '../components/UnifiedReportModal';
import { resolveDocumentAccountant } from '../utils/accountants';
import {
  buildDashboardExportCsv,
  buildDashboardExportFilename,
  buildDashboardExportPayload,
} from '../utils/dashboardExport';
import { generateDashboardExportPdf } from '../utils/dashboardExportPdf';
import { GoogleDriveUser } from '../utils/googleDrive';
import { resolveDriveSyncPresentation } from '../utils/driveSyncStatus';
import { PreviewTarget } from '../components/FilePreviewModal';
import { buildPdfPreviewTarget } from '../utils/confirmDelete';
import { triggerDownload } from '../utils/storage';

type AlertQueueTab = 'impostos' | 'rotinas' | 'vencimentos' | 'pessoal';
type ChartViewMode = 'historico' | 'projecao';
type OpenBillsTab = 'receber' | 'pagar';

interface DashboardViewProps {
  state: AppState;
  activeClient?: Client | null;
  totalOfficeClientsCount?: number;
  onClearClientFilter?: () => void;
  driveAutoSyncStatus?: 'idle' | 'syncing' | 'synced' | 'error';
  driveAutoSyncAtIso?: string;
  driveUser?: GoogleDriveUser | null;
  hasDriveToken?: boolean;
  onDriveSignIn?: (loginHint?: string) => Promise<string | null>;
  onDriveSyncNow?: () => Promise<void> | void;
  onDriveTokenExpired?: () => void;
  onUpdateState: (updater: (prev: AppState) => AppState, auditAction?: string) => void;
  onNavigateFinance: (sub: FinanceSubView, clientId?: string) => void;
  onNavigateManagement?: (tab?: ManagementSubView) => void;
  onNavigateClientArea?: (clientId?: string, subTab?: ClientAreaSubView) => void;
  onNavigateTaxConfig?: () => void;
  onNavigateSettings?: (sub?: SettingsSubView) => void;
  onNavigateHr: (clientId?: string) => void;
  onNavigateAccounting?: (clientId?: string, subTab?: AccountingSubView) => void;
  onNavigateFiscal?: (clientId?: string) => void;
  onNavigateReports?: (clientId?: string) => void;
  onOpenClientFicha?: (clientId: string) => void;
  onNavigateRadar?: () => void;
  onNavigateManageRadarNiches?: () => void;
  onNavigateSupport?: () => void;
  onPreviewFile?: (target: PreviewTarget) => void;
  onNotify: (msg: string, isOk?: boolean) => void;
}

const formatAuditTimestamp = (ts: number): string => {
  if (!Number.isFinite(ts)) return '';
  const d = new Date(ts);
  const dd = String(d.getDate()).padStart(2, '0');
  const mm = String(d.getMonth() + 1).padStart(2, '0');
  const hh = String(d.getHours()).padStart(2, '0');
  const min = String(d.getMinutes()).padStart(2, '0');
  return `${dd}/${mm} · ${hh}:${min}`;
};

export function DashboardView({
  state,
  activeClient = null,
  totalOfficeClientsCount,
  driveAutoSyncStatus = 'idle',
  driveAutoSyncAtIso,
  hasDriveToken,
  onDriveSyncNow,
  onUpdateState,
  onNavigateFinance,
  onNavigateManagement,
  onNavigateClientArea,
  onNavigateTaxConfig,
  onNavigateSettings,
  onNavigateHr,
  onNavigateAccounting,
  onNavigateFiscal,
  onNavigateReports,
  onOpenClientFicha,
  onNavigateRadar,
  onNavigateManageRadarNiches,
  onNavigateSupport,
  onPreviewFile,
  onNotify,
}: DashboardViewProps) {
  const [chartMode, setChartMode] = useState<ChartViewMode>('historico');
  const [cashFlowBasis, setCashFlowBasis] = useState<CashFlowBasis>('previsto');
  const [chartWindow, setChartWindow] = useState<6 | 12>(6);
  const [miniTrendWindow, setMiniTrendWindow] = useState<6 | 12>(6);
  const [forecastIncludeContracts, setForecastIncludeContracts] = useState<boolean>(true);
  const [openBillsTab, setOpenBillsTab] = useState<OpenBillsTab>('receber');
  const [exportMenuOpen, setExportMenuOpen] = useState(false);
  const [exportingPdf, setExportingPdf] = useState(false);
  const [unifiedReportState, setUnifiedReportState] = useState<{
    open: boolean;
    reportKey: string;
    clientId?: string;
  }>({ open: false, reportKey: 'ger_consolidado' });
  const exportMenuRef = useRef<HTMLDivElement | null>(null);
  const today = todayIso();

  useEffect(() => {
    if (!exportMenuOpen) return;
    const onMouseDown = (e: MouseEvent) => {
      if (exportMenuRef.current && !exportMenuRef.current.contains(e.target as Node)) {
        setExportMenuOpen(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setExportMenuOpen(false);
    };
    document.addEventListener('mousedown', onMouseDown);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('mousedown', onMouseDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [exportMenuOpen]);

  const overview = useMemo(() => buildDashboardOverview(state, today), [state, today]);
  const commandMetrics = useMemo(
    () => buildApexCommandCenterMetrics(state, today),
    [state, today],
  );
  const marginMetrics = useMemo(() => computeExecutiveMarginMetrics(overview), [overview]);

  const defaultAlertTab: AlertQueueTab =
    overview.taxAlertsCount > 0
      ? 'impostos'
      : overview.recurringTasksCount > 0
        ? 'rotinas'
        : overview.dueSoonCount > 0
          ? 'vencimentos'
          : 'pessoal';
  const [alertTab, setAlertTab] = useState<AlertQueueTab>(defaultAlertTab);
  const alertCenterRef = useRef<HTMLElement | null>(null);

  const scopedLedgerForCharts = useMemo(
    () =>
      filterScopedDashboardLedgerEntries(state, activeClient?.id || null, {
        includeIntercompany: false,
      }),
    [state, activeClient?.id],
  );
  const scopedContractsForForecast = useMemo(() => {
    if (activeClient && !isSelfOfficeClient(activeClient)) return [];
    const clientsById = new Map(state.c.map((c) => [c.id, c]));
    return (state.m || []).filter((m) => {
      const owner = clientsById.get(m.cli);
      return !(owner && isSelfOfficeClient(owner));
    });
  }, [state.c, state.m, activeClient]);

  const monthsSeries = useMemo(
    () => lastMonths(chartWindow, new Date(`${today}T12:00:00`)),
    [chartWindow, today],
  );
  const cashFlowData = useMemo(
    () => buildCashFlowSeries(scopedLedgerForCharts, monthsSeries, cashFlowBasis),
    [scopedLedgerForCharts, monthsSeries, cashFlowBasis],
  );
  const nextSixMonths = useMemo(
    () => nextMonths(6, new Date(`${today}T12:00:00`)),
    [today],
  );
  const forecastData = useMemo(
    () =>
      buildForecastCashFlowSeries(
        scopedLedgerForCharts,
        scopedContractsForForecast,
        nextSixMonths,
        forecastIncludeContracts,
      ),
    [scopedLedgerForCharts, scopedContractsForForecast, nextSixMonths, forecastIncludeContracts],
  );

  const renderEntryRow = (l: LedgerEntry, showSupplier: boolean) => {
    const status = getEntryStatus(l, today);
    const rem = getEntryRemainingAmount(l);
    const paid = getEntryPaidAmount(l);
    const dueSoonInfo = showSupplier
      ? getPayableDueSoonInfo(l, today, overview.payableAlertDays)
      : getReceivableDueSoonInfo(l, today, overview.receivableAlertDays);
    const isHighlighted = Boolean(dueSoonInfo?.isDueSoon) || status === 'vencido';
    const tone =
      status === 'vencido' || (status === 'parcial' && l.venc < today) ? 'danger' : 'warning';
    const countdownLabel =
      dueSoonInfo && dueSoonInfo.isDueSoon
        ? dueSoonInfo.daysRemaining === 0
          ? 'Vence hoje'
          : dueSoonInfo.daysRemaining === 1
            ? 'Vence amanhã'
            : `Vence em ${dueSoonInfo.daysRemaining}d`
        : null;
    const statusLabel =
      status === 'parcial'
        ? l.venc < today
          ? 'Parcial (vencido)'
          : countdownLabel
            ? `Parcial · ${countdownLabel}`
            : 'Parcial'
        : status === 'vencido'
          ? 'Vencido'
          : countdownLabel || 'Em aberto';

    return (
      <div
        key={l.id}
        className={`flex items-center justify-between gap-3 py-2.5 text-sm transition-colors px-2.5 rounded-xl ${
          isHighlighted
            ? 'bg-[#FEF7E6] dark:bg-[#2B2212]/65 border border-[#F0D18A] dark:border-[#624A1D] my-1'
            : 'hover:bg-[#F4F7FC] dark:hover:bg-[#142542]/60 -mx-2'
        }`}
      >
        <div className="min-w-0">
          <div className="font-semibold truncate text-[#0A1D3B] dark:text-[#F1F5FB]">
            {l.desc}
          </div>
          <div className="text-xs text-[#4A5E7A] dark:text-[#9DB2CE] truncate">
            <span className="font-mono-num">{formatDate(l.venc)}</span>
            {showSupplier
              ? ` · ${l.forn || 'Despesa interna'}`
              : l.cli
                ? ` · ${getClientName(state.c, l.cli)}`
                : ''}
          </div>
        </div>
        <div className="text-right shrink-0">
          <div className="font-bold font-mono-num text-[#0A1D3B] dark:text-[#F1F5FB]">
            {brl(rem)}
          </div>
          {paid > 0 && (
            <div className="text-[11px] font-mono-num text-[#4A5E7A] dark:text-[#9DB2CE]">
              de {brl(l.valor)}
            </div>
          )}
          <StatusLabel tone={tone} label={statusLabel} />
        </div>
      </div>
    );
  };

  const selfClient = overview.selfOffice.client;
  const currentMonthFormatted = monthLabel(overview.currentMonth);
  const rawOfficeName = (state.config.prest.nome || 'APEX Inteligência Empresarial LTDA').trim();
  const officeName =
    rawOfficeName.toLowerCase() === 'apex inteligência empresarial'
      ? 'APEX Inteligência Empresarial LTDA'
      : rawOfficeName;

  const buildCurrentExportPayload = () =>
    buildDashboardExportPayload({
      state,
      overview,
      officeName,
      activeClient,
      today,
      chartMode,
      cashFlowBasis,
      chartWindow,
      miniTrendWindow,
      forecastIncludeContracts,
    });

  const handleExportDashboardCsv = async () => {
    setExportMenuOpen(false);
    try {
      const payload = buildCurrentExportPayload();
      const csv = buildDashboardExportCsv(payload);
      const filename = buildDashboardExportFilename(payload.scopeLabel, 'csv', today);
      const blob = new Blob([csv], { type: 'text/csv;charset=utf-8' });
      await triggerDownload(filename, blob);
      onUpdateState(
        (prev) => prev,
        `Exportou métricas históricas do Painel Geral em CSV (${filename})`,
      );
      onNotify(`Dashboard exportado em CSV (${filename}).`, true);
    } catch {
      onNotify('Não foi possível exportar o Dashboard em CSV.');
    }
  };

  const handleExportDashboardPdf = async (preview = false) => {
    if (exportingPdf) return;
    setExportMenuOpen(false);
    setExportingPdf(true);
    try {
      const payload = buildCurrentExportPayload();
      const accountant = resolveDocumentAccountant(state);
      const { blob, filename } = await generateDashboardExportPdf(
        payload,
        state.config.prest,
        accountant,
        state.config.prest.pdfTheme,
      );
      if (preview && onPreviewFile) {
        onPreviewFile(buildPdfPreviewTarget({ name: filename, blob }));
        onNotify(`Visualização PDF do Painel Geral aberta (${filename}).`, true);
      } else {
        await triggerDownload(filename, blob);
        onUpdateState(
          (prev) => prev,
          `Exportou métricas históricas do Painel Geral em PDF (${filename})`,
        );
        onNotify(`Dashboard exportado em PDF (${filename}).`, true);
      }
    } catch {
      onNotify('Não foi possível gerar o PDF do Dashboard.');
    } finally {
      setExportingPdf(false);
    }
  };
  const dueSoonTabLabel =
    overview.payableAlertDays === overview.receivableAlertDays
      ? `Vencimentos (${overview.payableAlertDays}d)`
      : `Vencimentos (${overview.payableAlertDays}d / ${overview.receivableAlertDays}d)`;
  const alertTabs: Array<{
    id: AlertQueueTab;
    label: string;
    count: number;
    icon: typeof Landmark;
  }> = [
    { id: 'impostos', label: 'Impostos', count: overview.taxAlertsCount, icon: Landmark },
    { id: 'rotinas', label: 'Rotinas', count: overview.recurringTasksCount, icon: CalendarClock },
    { id: 'vencimentos', label: dueSoonTabLabel, count: overview.dueSoonCount, icon: Clock },
    { id: 'pessoal', label: 'Pessoal', count: overview.openHrRequestsCount, icon: Briefcase },
  ];

  const activeBillsList =
    openBillsTab === 'receber' ? overview.upcomingReceivables : overview.upcomingPayables;

  return (
    <div className="space-y-5">
      {/* 1. Compact Executive Command Header (APEX Office Identity & Accounting Strip) */}
      <section
        aria-label="Resumo Executivo do Escritório"
        data-testid="dashboard-apex-hero"
        className="relative z-30 apex-hero-executive rounded-xl px-4 py-3.5 sm:px-5 sm:py-4 text-slate-900 dark:text-slate-100"
      >
        <div className="relative z-20 flex flex-col xl:flex-row xl:items-center justify-between gap-3">
          <div className="min-w-0">
            <div className="text-[11px] font-semibold flex flex-wrap items-center gap-x-2 text-slate-600 dark:text-slate-300">
              <span className="font-extrabold text-teal-700 dark:text-teal-300">
                Centro de Comando do Escritório
              </span>
              <span aria-hidden="true" className="text-slate-300 dark:text-white/30">
                ·
              </span>
              <span>Competência {currentMonthFormatted}</span>
              <span aria-hidden="true" className="text-slate-300 dark:text-white/30">
                ·
              </span>
              <span
                className={`font-mono-num font-bold ${
                  commandMetrics.operations.pendencies.total > 0
                    ? 'text-sky-700 dark:text-sky-300'
                    : 'text-teal-700 dark:text-teal-300'
                }`}
              >
                {commandMetrics.operations.pendencies.total} pendência(s) operacional(is)
              </span>
            </div>
            <h2 className="mt-0.5 font-display text-lg sm:text-xl font-extrabold tracking-tight text-slate-900 dark:text-white truncate">
              {officeName}
            </h2>
          </div>

          <div className="flex flex-wrap items-center gap-1.5 shrink-0 print:hidden">
            {selfClient && onNavigateAccounting && (
              <button
                type="button"
                onClick={() => onNavigateAccounting(selfClient.id, 'relatorios')}
                className="inline-flex items-center gap-1.5 rounded-lg apex-btn-gold px-3 py-1.5 text-xs font-extrabold cursor-pointer whitespace-nowrap shrink-0"
              >
                <BookOpenCheck className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                Contabilidade APEX
              </button>
            )}
            <button
              type="button"
              onClick={() => onNavigateFinance('receber')}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-white/8 text-slate-700 dark:text-slate-100 px-3 py-1.5 text-xs font-bold hover:bg-slate-50 dark:hover:bg-white/14 transition cursor-pointer whitespace-nowrap shrink-0"
            >
              <Wallet className="h-3.5 w-3.5 shrink-0 text-teal-600 dark:text-teal-400" aria-hidden="true" />
              Receber
            </button>
            <button
              type="button"
              onClick={() => onNavigateFinance('pagar')}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-white/8 text-slate-700 dark:text-slate-100 px-3 py-1.5 text-xs font-bold hover:bg-slate-50 dark:hover:bg-white/14 transition cursor-pointer whitespace-nowrap shrink-0"
            >
              <CreditCard className="h-3.5 w-3.5 shrink-0 text-sky-600 dark:text-sky-400" aria-hidden="true" />
              Pagar
            </button>
            {onNavigateReports && (
              <button
                type="button"
                onClick={() => onNavigateReports(selfClient?.id)}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-white/8 text-slate-700 dark:text-slate-100 px-3 py-1.5 text-xs font-bold hover:bg-slate-50 dark:hover:bg-white/14 transition cursor-pointer whitespace-nowrap shrink-0"
              >
                <BarChart3 className="h-3.5 w-3.5 shrink-0 text-teal-600 dark:text-teal-400" aria-hidden="true" />
                Relatórios
              </button>
            )}
            <div className="relative" ref={exportMenuRef}>
              <button
                type="button"
                data-testid="dashboard-export-trigger"
                aria-haspopup="menu"
                aria-expanded={exportMenuOpen}
                disabled={exportingPdf}
                onClick={() => setExportMenuOpen((v) => !v)}
                className="inline-flex items-center gap-1.5 rounded-lg border border-amber-300 dark:border-amber-400/40 bg-amber-50 dark:bg-amber-400/15 text-amber-800 dark:text-amber-200 px-3 py-1.5 text-xs font-extrabold hover:bg-amber-100 dark:hover:bg-amber-400/25 transition cursor-pointer whitespace-nowrap shrink-0 disabled:opacity-60"
              >
                <Download className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                {exportingPdf ? 'Gerando PDF...' : 'Exportar'}
                <ChevronDown className="h-3 w-3 shrink-0 opacity-80" aria-hidden="true" />
              </button>

              {exportMenuOpen && (
                <div
                  role="menu"
                  aria-label="Opções de exportação do Dashboard"
                  data-testid="dashboard-export-menu"
                  className="absolute right-0 mt-1.5 w-60 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#111A2E] text-slate-900 dark:text-slate-100 shadow-xl p-1.5 z-50 space-y-0.5"
                >
                  <div className="px-2.5 py-1 text-[10px] font-extrabold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                    Registro histórico do painel
                  </div>
                  <button
                    type="button"
                    role="menuitem"
                    data-testid="dashboard-export-csv"
                    onClick={handleExportDashboardCsv}
                    className="w-full flex items-start gap-2.5 rounded-lg px-2.5 py-2 text-left hover:bg-slate-50 dark:hover:bg-slate-800/80 transition cursor-pointer"
                  >
                    <FileSpreadsheet className="h-4 w-4 text-teal-600 dark:text-teal-400 shrink-0 mt-0.5" aria-hidden="true" />
                    <div className="min-w-0">
                      <div className="text-xs font-extrabold text-slate-900 dark:text-slate-100">
                        Exportar CSV (Planilha)
                      </div>
                      <div className="text-[10.5px] text-slate-500 dark:text-slate-400">
                        KPIs, Fluxo de Caixa 6m/12m e obrigações
                      </div>
                    </div>
                  </button>
                  {onPreviewFile && (
                    <button
                      type="button"
                      role="menuitem"
                      data-testid="dashboard-preview-pdf"
                      onClick={() => handleExportDashboardPdf(true)}
                      className="w-full flex items-start gap-2.5 rounded-lg px-2.5 py-2 text-left hover:bg-slate-50 dark:hover:bg-slate-800/80 transition cursor-pointer"
                    >
                      <Eye className="h-4 w-4 text-sky-600 dark:text-sky-400 shrink-0 mt-0.5" aria-hidden="true" />
                      <div className="min-w-0">
                        <div className="text-xs font-extrabold text-slate-900 dark:text-slate-100">
                          Visualizar PDF (Relatório)
                        </div>
                        <div className="text-[10.5px] text-slate-500 dark:text-slate-400">
                          Abrir prévia completa do relatório executivo
                        </div>
                      </div>
                    </button>
                  )}
                  <button
                    type="button"
                    role="menuitem"
                    data-testid="dashboard-export-pdf"
                    onClick={() => handleExportDashboardPdf(false)}
                    className="w-full flex items-start gap-2.5 rounded-lg px-2.5 py-2 text-left hover:bg-slate-50 dark:hover:bg-slate-800/80 transition cursor-pointer"
                  >
                    <FileText className="h-4 w-4 text-rose-600 dark:text-rose-400 shrink-0 mt-0.5" aria-hidden="true" />
                    <div className="min-w-0">
                      <div className="text-xs font-extrabold text-slate-900 dark:text-slate-100">
                        Exportar PDF (Relatório)
                      </div>
                      <div className="text-[10.5px] text-slate-500 dark:text-slate-400">
                        Relatório executivo com gráfico e alertas
                      </div>
                    </div>
                  </button>
                </div>
              )}
            </div>
          </div>
        </div>

        {/* Office Tax/Accounting Identity + Utilities (no duplicated financial totals) */}
        <div
          data-testid="dashboard-scope-summary-bar"
          className="relative z-10 mt-3 pt-2.5 border-t border-slate-200/80 dark:border-slate-700/70 flex flex-wrap items-center justify-between gap-2 text-xs"
        >
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-slate-600 dark:text-slate-300 min-w-0 font-mono-num">
            {selfClient && (
              <>
                <span className="font-mono-num font-bold text-teal-700 dark:text-teal-300">
                  {selfClient.codigo || 'CLI-0001'}
                </span>
                <span aria-hidden="true" className="text-slate-300 dark:text-white/30">·</span>
                <span className="font-sans font-semibold text-slate-900 dark:text-white">
                  {TAX_REGIME_SHORT_LABELS[selfClient.regime || 'simples_nacional']}
                </span>
                {selfClient.cnae && (
                  <>
                    <span aria-hidden="true" className="text-slate-300 dark:text-white/30">·</span>
                    <span>CNAE {selfClient.cnae}</span>
                  </>
                )}
                <span aria-hidden="true" className="text-slate-300 dark:text-white/30">·</span>
                <span>
                  Carteira externa:{' '}
                  <strong className="text-slate-900 dark:text-white">
                    {commandMetrics.portfolio.activeExternalClients} ativo(s)
                  </strong>{' '}
                  · MRR{' '}
                  <strong className="text-teal-700 dark:text-teal-300">
                    {brl(commandMetrics.financial.mrrAtivo)}
                  </strong>
                </span>
              </>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-1.5 min-w-0 max-w-full">
            {onNavigateManagement && (
              <button
                type="button"
                onClick={() => onNavigateManagement('clientes')}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-white/8 px-2.5 py-1 text-[11px] font-bold text-slate-700 dark:text-slate-100 hover:bg-slate-50 dark:hover:bg-white/14 transition cursor-pointer whitespace-nowrap shrink-0"
              >
                <Users className="h-3.5 w-3.5 text-teal-600 dark:text-teal-400 shrink-0" aria-hidden="true" />
                Clientes ({totalOfficeClientsCount ?? commandMetrics.portfolio.totalExternalClients + (selfClient ? 1 : 0)})
              </button>
            )}
            {(() => {
              const syncUi = resolveDriveSyncPresentation({
                status: driveAutoSyncStatus,
                hasDriveToken: Boolean(hasDriveToken),
                lastAutoSyncAtIso: driveAutoSyncAtIso,
              });
              const statusToneClass =
                syncUi.tone === 'syncing'
                  ? 'border-teal-400 dark:border-teal-400/55 bg-teal-50 dark:bg-teal-500/18 text-teal-800 dark:text-teal-200 animate-pulse'
                  : syncUi.tone === 'error'
                    ? 'border-rose-300 dark:border-rose-400/50 bg-rose-50 dark:bg-rose-500/15 text-rose-700 dark:text-rose-200'
                    : syncUi.tone === 'synced'
                      ? 'border-slate-200 dark:border-slate-700 bg-white dark:bg-white/8 text-slate-800 dark:text-white'
                      : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-white/8 text-slate-600 dark:text-slate-300';
              const dotToneClass =
                syncUi.tone === 'syncing'
                  ? 'bg-teal-500'
                  : syncUi.tone === 'error'
                    ? 'bg-rose-500'
                    : syncUi.tone === 'synced'
                      ? 'bg-teal-500'
                      : 'bg-slate-400';

              return (
                <>
                  {onNavigateSettings ? (
                    <button
                      type="button"
                      role="status"
                      aria-live="polite"
                      aria-label={syncUi.ariaLabel}
                      data-testid="dashboard-drive-sync-status"
                      data-sync-status={driveAutoSyncStatus}
                      data-pulsing={syncUi.pulseActive ? 'true' : 'false'}
                      onClick={() => onNavigateSettings('backup')}
                      className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1 text-[11px] font-bold hover:bg-slate-50 dark:hover:bg-white/14 transition cursor-pointer whitespace-nowrap shrink-0 ${statusToneClass}`}
                    >
                      <span className="relative flex h-2 w-2 shrink-0" aria-hidden="true">
                        {syncUi.pulseActive && (
                          <span className="absolute inline-flex h-full w-full rounded-full bg-teal-400 opacity-75 animate-ping" />
                        )}
                        <span
                          className={`relative inline-flex h-2 w-2 rounded-full ${dotToneClass} ${
                            syncUi.pulseActive ? 'animate-pulse' : ''
                          }`}
                        />
                      </span>
                      <DatabaseBackup className="h-3.5 w-3.5 text-amber-600 dark:text-amber-300 shrink-0" aria-hidden="true" />
                      <span>{syncUi.statusLabel}</span>
                    </button>
                  ) : (
                    <span
                      role="status"
                      aria-live="polite"
                      aria-label={syncUi.ariaLabel}
                      data-testid="dashboard-drive-sync-status"
                      data-sync-status={driveAutoSyncStatus}
                      data-pulsing={syncUi.pulseActive ? 'true' : 'false'}
                      className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1 text-[11px] font-bold whitespace-nowrap shrink-0 ${statusToneClass}`}
                    >
                      <span className="relative flex h-2 w-2 shrink-0" aria-hidden="true">
                        {syncUi.pulseActive && (
                          <span className="absolute inline-flex h-full w-full rounded-full bg-teal-400 opacity-75 animate-ping" />
                        )}
                        <span
                          className={`relative inline-flex h-2 w-2 rounded-full ${dotToneClass} ${
                            syncUi.pulseActive ? 'animate-pulse' : ''
                          }`}
                        />
                      </span>
                      <DatabaseBackup className="h-3.5 w-3.5 text-amber-600 dark:text-amber-300 shrink-0" aria-hidden="true" />
                      <span>{syncUi.statusLabel}</span>
                    </span>
                  )}

                  {onDriveSyncNow && (
                    <button
                      type="button"
                      disabled={syncUi.isSyncing}
                      aria-busy={syncUi.isSyncing}
                      data-testid="dashboard-drive-sync-now-btn"
                      onClick={() => void onDriveSyncNow()}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-teal-300 dark:border-teal-400/50 bg-teal-50 dark:bg-teal-500/20 px-2.5 py-1 text-[11px] font-extrabold text-teal-800 dark:text-teal-200 hover:bg-teal-100 dark:hover:bg-teal-500/30 disabled:opacity-65 transition cursor-pointer whitespace-nowrap shrink-0"
                    >
                      <RefreshCw
                        className={`h-3.5 w-3.5 shrink-0 ${syncUi.isSyncing ? 'animate-spin' : ''}`}
                        aria-hidden="true"
                      />
                      <span>{syncUi.buttonLabel}</span>
                    </button>
                  )}
                </>
              );
            })()}
          </div>
        </div>
      </section>

      {/* 1.5 Central Financeira Consolidada — APEX Inteligência Empresarial (Saldos Centralizados, Posição por Empresa & Extrato) */}
      <ApexConsolidatedFinancialHub
        state={state}
        today={today}
        onNavigateFinance={onNavigateFinance}
        onNavigateClientArea={onNavigateClientArea}
        onNotify={onNotify}
      />

      {/* 1.8 Indicadores Financeiros & Trabalhistas (DP) Consolidados das Empresas Clientes */}
      <DashboardClientIndicatorsPanel
        state={state}
        activeClient={activeClient}
        today={today}
        onNavigateFinance={onNavigateFinance}
        onNavigateHr={onNavigateHr}
        onNavigateClientArea={onNavigateClientArea}
        onOpenUnifiedReport={(reportKey, clientId) =>
          setUnifiedReportState({ open: true, reportKey, clientId })
        }
      />

      {/* 2.5 Contabilidade Própria Integrada da APEX (DRE · Balanço · Fiscal · Folha — Origem Única) */}
      <ApexAccountingIntegratedPanel
        metrics={commandMetrics}
        officeName={officeName}
        onNavigateAccounting={onNavigateAccounting}
        onNavigateFiscal={onNavigateFiscal}
        onNavigateHr={onNavigateHr}
        onNavigateReports={onNavigateReports}
        onOpenSelfClientFicha={onOpenClientFicha}
      />

      {/* 2.8 Executive Operational Cash Flow KPI Summary (Current Month vs. Previous Month MoM %) */}
      <OperationalCashFlowKpiBanner
        bookkeepingEntries={state.bookkeepingEntries}
        ledgerEntries={scopedLedgerForCharts}
        clientId={activeClient?.id || selfClient?.id || null}
        scopeName={activeClient?.nome || officeName}
        today={today}
        onOpenCashFlow={
          onNavigateAccounting
            ? () => onNavigateAccounting(activeClient?.id || selfClient?.id, 'escrituracao')
            : undefined
        }
      />

      {/* 3. Unified Financial Analytics (Historical ↔ Forecast) + Unified Open Bills Queue */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-4 sm:gap-5 items-stretch">
        <section
          data-testid="dashboard-unified-chart"
          aria-label="Análise Financeira Unificada"
          className="xl:col-span-7 rounded-2xl border border-[#D8E1EE] dark:border-[#1B3050] bg-white dark:bg-[#0D1B33] p-4 sm:p-5 min-w-0 flex flex-col justify-between gap-4 shadow-[0_10px_26px_-22px_rgba(6,17,36,0.45)]"
        >
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <h3 className="font-display text-base font-extrabold text-[#0A1D3B] dark:text-[#F1F5FB]">
                {chartMode === 'historico'
                  ? `Fluxo Financeiro do Escritório (${chartWindow} meses)`
                  : 'Projeção de Entradas vs. Saídas (próx. 6 meses)'}
              </h3>
              <p className="text-xs text-[#4A5E7A] dark:text-[#9DB2CE]">
                {chartMode === 'historico'
                  ? 'Evolução mensal de receitas e despesas por vencimento ou baixa efetiva'
                  : `Previsão financeira de ${forecastData[0]?.label || ''} a ${forecastData[forecastData.length - 1]?.label || ''}`}
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <div
                role="tablist"
                aria-label="Modo de análise financeira"
                className="inline-flex rounded-xl border border-[#DCE5F2] dark:border-[#1B3050] bg-[#F2F6FC] dark:bg-[#091529] p-0.5 text-xs"
              >
                <button
                  type="button"
                  role="tab"
                  aria-selected={chartMode === 'historico'}
                  onClick={() => setChartMode('historico')}
                  className={`px-2.5 py-1 rounded-lg font-bold transition cursor-pointer whitespace-nowrap ${
                    chartMode === 'historico'
                      ? 'bg-gradient-to-r from-[#0A2144] via-[#144385] to-[#0E8F64] text-white shadow-xs'
                      : 'text-[#4A5E7A] dark:text-[#9DB2CE] hover:text-[#0A1D3B] dark:hover:text-white'
                  }`}
                >
                  Histórico
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={chartMode === 'projecao'}
                  onClick={() => setChartMode('projecao')}
                  className={`px-2.5 py-1 rounded-lg font-bold transition cursor-pointer whitespace-nowrap ${
                    chartMode === 'projecao'
                      ? 'bg-gradient-to-r from-[#0A2144] via-[#144385] to-[#0E8F64] text-white shadow-xs'
                      : 'text-[#4A5E7A] dark:text-[#9DB2CE] hover:text-[#0A1D3B] dark:hover:text-white'
                  }`}
                >
                  Projeção 6m
                </button>
              </div>

              {chartMode === 'historico' ? (
                <>
                  <div
                    role="group"
                    aria-label="Janela de meses"
                    className="inline-flex rounded-xl border border-[#DCE5F2] dark:border-[#1B3050] bg-[#F2F6FC] dark:bg-[#091529] p-0.5 text-xs"
                  >
                    {([6, 12] as const).map((w) => (
                      <button
                        key={w}
                        type="button"
                        onClick={() => setChartWindow(w)}
                        aria-pressed={chartWindow === w}
                        className={`px-2 py-1 rounded-lg font-bold transition cursor-pointer whitespace-nowrap ${
                          chartWindow === w
                            ? 'bg-white dark:bg-[#103252] text-[#0A1D3B] dark:text-[#6EE7B7] shadow-2xs'
                            : 'text-[#4A5E7A] dark:text-[#9DB2CE]'
                        }`}
                      >
                        {w}m
                      </button>
                    ))}
                  </div>
                  <div
                    role="group"
                    aria-label="Base do fluxo de caixa"
                    className="inline-flex rounded-xl border border-[#DCE5F2] dark:border-[#1B3050] bg-[#F2F6FC] dark:bg-[#091529] p-0.5 text-xs"
                  >
                    <button
                      type="button"
                      onClick={() => setCashFlowBasis('previsto')}
                      aria-pressed={cashFlowBasis === 'previsto'}
                      className={`px-2 py-1 rounded-lg font-bold transition cursor-pointer whitespace-nowrap ${
                        cashFlowBasis === 'previsto'
                          ? 'bg-white dark:bg-[#0D2340] text-[#0A1D3B] dark:text-[#6EE7B7] shadow-2xs'
                          : 'text-[#4A5E7A] dark:text-[#9DB2CE]'
                      }`}
                    >
                      Previsto
                    </button>
                    <button
                      type="button"
                      onClick={() => setCashFlowBasis('realizado')}
                      aria-pressed={cashFlowBasis === 'realizado'}
                      className={`px-2 py-1 rounded-lg font-bold transition cursor-pointer whitespace-nowrap ${
                        cashFlowBasis === 'realizado'
                          ? 'bg-white dark:bg-[#0D2340] text-[#0A1D3B] dark:text-[#6EE7B7] shadow-2xs'
                          : 'text-[#4A5E7A] dark:text-[#9DB2CE]'
                      }`}
                    >
                      Realizado
                    </button>
                  </div>
                </>
              ) : (
                <div
                  role="group"
                  aria-label="Base da projeção de 6 meses"
                  className="inline-flex rounded-xl border border-[#DCE5F2] dark:border-[#1B3050] bg-[#F2F6FC] dark:bg-[#091529] p-0.5 text-xs"
                >
                  <button
                    type="button"
                    onClick={() => setForecastIncludeContracts(true)}
                    aria-pressed={forecastIncludeContracts}
                    className={`px-2.5 py-1 rounded-lg font-bold transition cursor-pointer whitespace-nowrap ${
                      forecastIncludeContracts
                        ? 'bg-white dark:bg-[#0D2340] text-[#0A1D3B] dark:text-[#6EE7B7] shadow-2xs'
                        : 'text-[#4A5E7A] dark:text-[#9DB2CE]'
                    }`}
                  >
                    Com contratos
                  </button>
                  <button
                    type="button"
                    onClick={() => setForecastIncludeContracts(false)}
                    aria-pressed={!forecastIncludeContracts}
                    className={`px-2.5 py-1 rounded-lg font-bold transition cursor-pointer whitespace-nowrap ${
                      !forecastIncludeContracts
                        ? 'bg-white dark:bg-[#0D2340] text-[#0A1D3B] dark:text-[#6EE7B7] shadow-2xs'
                        : 'text-[#4A5E7A] dark:text-[#9DB2CE]'
                    }`}
                  >
                    Só lançamentos
                  </button>
                </div>
              )}
            </div>
          </div>

          {chartMode === 'historico' ? (
            <>
              <div className="grid grid-cols-1 md:grid-cols-12 gap-4 items-center">
                <div className="md:col-span-9 min-w-0">
                  <CashFlowLineChart
                    data={cashFlowData}
                    periodTag={`${chartWindow}m`}
                    summaryLabel={`Saldo (${chartWindow}m):`}
                    ariaLabel={`Evolução do fluxo de caixa nos últimos ${chartWindow} meses`}
                  />
                </div>
                <div className="md:col-span-3 flex flex-col items-center justify-center md:border-l border-[#E3EAF4] dark:border-[#1B3050] md:pl-4 py-2">
                  <ExecutiveDonutRing
                    percent={marginMetrics.ringScorePct}
                    label={marginMetrics.ringLabel}
                    sublabel={brl(overview.monthHighlights.saldoAtual)}
                    size={108}
                    strokeColor="#0E7A54"
                    secondaryColor="#18427D"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-3 border-t border-[#E3EAF4] dark:border-[#1B3050]">
                <div>
                  <div className="flex items-center justify-between gap-2 text-xs mb-1.5">
                    <span className="text-[#4A5E7A] dark:text-[#9DB2CE] whitespace-nowrap">
                      Recebido ({currentMonthFormatted})
                    </span>
                    <span className="font-bold font-mono-num text-[#0A1D3B] dark:text-[#F1F5FB] whitespace-nowrap">
                      {overview.recPct}% · {brl(overview.receivedMonth)} /{' '}
                      {brl(overview.expectedRecMonth)}
                    </span>
                  </div>
                  <div className="h-2 rounded-full bg-[#EDF2FA] dark:bg-[#142542] overflow-hidden">
                    <div
                      className="h-full bg-[#0E7A54] dark:bg-[#34D399] rounded-full transition-all duration-300"
                      style={{ width: `${overview.recPct}%` }}
                    />
                  </div>
                </div>
                <div>
                  <div className="flex items-center justify-between gap-2 text-xs mb-1.5">
                    <span className="text-[#4A5E7A] dark:text-[#9DB2CE] whitespace-nowrap">
                      Pago ({currentMonthFormatted})
                    </span>
                    <span className="font-bold font-mono-num text-[#0A1D3B] dark:text-[#F1F5FB] whitespace-nowrap">
                      {overview.payPct}% · {brl(overview.paidMonth)} / {brl(overview.expectedPayMonth)}
                    </span>
                  </div>
                  <div className="h-2 rounded-full bg-[#EDF2FA] dark:bg-[#142542] overflow-hidden">
                    <div
                      className="h-full bg-gradient-to-r from-[#1D4ED8] to-[#10B981] rounded-full transition-all duration-300"
                      style={{ width: `${overview.payPct}%` }}
                    />
                  </div>
                </div>
              </div>
            </>
          ) : (
            <CashFlowForecastBarChart
              data={forecastData}
              includeRecurring={forecastIncludeContracts}
            />
          )}
        </section>

        {/* Right Column: Comparative 6m/12m Fluxo de Caixa Mini-Chart + Open Bills */}
        <div className="xl:col-span-5 min-w-0 flex flex-col gap-5">
          <CashFlowTrendMiniChart
            bookkeepingEntries={state.bookkeepingEntries}
            ledgerEntries={scopedLedgerForCharts}
            clientId={activeClient?.id || selfClient?.id || null}
            today={today}
            windowMonths={miniTrendWindow}
            onWindowMonthsChange={setMiniTrendWindow}
            onOpenCashFlow={
              onNavigateAccounting
                ? () => onNavigateAccounting(activeClient?.id || selfClient?.id)
                : undefined
            }
          />

          <section
            aria-label="Títulos Financeiros em Aberto"
            data-testid="dashboard-open-bills"
            className="flex-1 rounded-2xl border border-[#D8E1EE] dark:border-[#1B3050] bg-white dark:bg-[#0D1B33] p-4 sm:p-5 min-w-0 flex flex-col justify-between gap-3 shadow-[0_10px_26px_-22px_rgba(6,17,36,0.45)]"
          >
            <div className="space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h3 className="font-display text-base font-extrabold text-[#0A1D3B] dark:text-[#F1F5FB]">
                    Títulos em Aberto
                  </h3>
                  <p className="text-[11px] text-[#4A5E7A] dark:text-[#9DB2CE]">
                    Próximos vencimentos e atrasos que exigem ação
                  </p>
                </div>

                <div
                  role="tablist"
                  aria-label="Alternar entre contas a receber e contas a pagar"
                  className="inline-flex rounded-xl border border-[#DCE5F2] dark:border-[#1B3050] bg-[#F2F6FC] dark:bg-[#091529] p-0.5 text-xs"
                >
                  <button
                    type="button"
                    role="tab"
                    aria-selected={openBillsTab === 'receber'}
                    onClick={() => setOpenBillsTab('receber')}
                    className={`px-2.5 py-1 rounded-lg font-bold transition cursor-pointer whitespace-nowrap ${
                      openBillsTab === 'receber'
                        ? 'bg-[#0A1D3D] dark:bg-[#D4A437] text-white dark:text-[#0B1424] shadow-xs'
                        : 'text-[#4A5E7A] dark:text-[#9DB2CE]'
                    }`}
                  >
                    A Receber ({overview.openRec.length})
                  </button>
                  <button
                    type="button"
                    role="tab"
                    aria-selected={openBillsTab === 'pagar'}
                    onClick={() => setOpenBillsTab('pagar')}
                    className={`px-2.5 py-1 rounded-lg font-bold transition cursor-pointer whitespace-nowrap ${
                      openBillsTab === 'pagar'
                        ? 'bg-[#0A1D3D] dark:bg-[#D4A437] text-white dark:text-[#0B1424] shadow-xs'
                        : 'text-[#4A5E7A] dark:text-[#9DB2CE]'
                    }`}
                  >
                    A Pagar ({overview.openPay.length})
                  </button>
                </div>
              </div>

              {activeBillsList.length > 0 ? (
                <div className="divide-y divide-[#E7EEF7] dark:divide-[#192C4A]">
                  {activeBillsList.map((l) => renderEntryRow(l, openBillsTab === 'pagar'))}
                </div>
              ) : (
                <div className="py-6 text-center text-xs text-[#4A5E7A] dark:text-[#9DB2CE] flex flex-col items-center gap-2">
                  <CheckCircle2 className="h-6 w-6 text-[#0E7A54] dark:text-[#34D399]" />
                  <span>
                    {openBillsTab === 'receber'
                      ? 'Nenhuma conta a receber em aberto.'
                      : 'Nenhuma conta a pagar em aberto.'}
                  </span>
                </div>
              )}
            </div>

            <div className="pt-3 border-t border-[#E3EAF4] dark:border-[#1B3050] flex items-center justify-between gap-2 text-xs">
              <span className="font-mono-num text-[#4A5E7A] dark:text-[#9DB2CE]">
                {openBillsTab === 'receber' ? 'Total a receber:' : 'Total a pagar:'}{' '}
                <strong className="text-[#0A1D3B] dark:text-white">
                  {brl(openBillsTab === 'receber' ? overview.openRecTotal : overview.openPayTotal)}
                </strong>
              </span>
              <button
                type="button"
                onClick={() => onNavigateFinance(openBillsTab)}
                className="inline-flex items-center gap-1 font-bold text-[#8A6512] dark:text-[#E5BD59] hover:underline cursor-pointer whitespace-nowrap"
              >
                Ver todas
                <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
              </button>
            </div>
          </section>
        </div>
      </div>

      {/* 3.4 Crescimento da Carteira de Clientes & Produtividade Operacional */}
      <ApexPortfolioAndProductivityPanel
        metrics={commandMetrics}
        onNavigateManagement={onNavigateManagement}
        onNavigateFinance={onNavigateFinance}
        onNavigateHr={() => onNavigateHr()}
        onNavigateClientArea={
          onNavigateClientArea ? () => onNavigateClientArea(undefined, 'guias') : undefined
        }
        onNavigateSupport={onNavigateSupport}
        onOpenClientFicha={onOpenClientFicha}
      />

      {/* 3.5 Client Area RADAR News Consumption Report by Niche */}
      <RadarNicheConsumptionWidget
        state={state}
        today={today}
        onNavigateRadar={onNavigateRadar}
        onNavigateManageNiches={
          onNavigateManageRadarNiches ||
          (onNavigateSettings ? () => onNavigateSettings('escritorio') : undefined)
        }
        onNavigateClientArea={
          onNavigateClientArea ? () => onNavigateClientArea(undefined, 'experiencia') : undefined
        }
      />

      {/* 4. Operational Row: Unified Alerts Center (8 cols) + Office Accounting & Audit Trail (4 cols) */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-5 items-start">
        <section
          ref={alertCenterRef}
          aria-label="Central de Alertas e Obrigações"
          className="xl:col-span-8 rounded-2xl border border-[#D8E1EE] dark:border-[#1B3050] bg-white dark:bg-[#0D1B33] p-5 space-y-4 shadow-[0_10px_26px_-22px_rgba(6,17,36,0.45)]"
        >
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h3 className="font-display text-base font-extrabold text-[#0A1D3B] dark:text-[#F1F5FB]">
                Central de Obrigações e Alertas
              </h3>
              <p className="text-xs text-[#4A5E7A] dark:text-[#9DB2CE]">
                Impostos recorrentes, rotinas contábeis, vencimentos próximos e solicitações de pessoal
              </p>
            </div>

            <div
              role="tablist"
              aria-label="Categorias de alertas"
              className="inline-flex flex-wrap items-center gap-1 rounded-xl border border-[#DCE5F2] dark:border-[#1B3050] bg-[#F2F6FC] dark:bg-[#091529] p-1"
            >
              {alertTabs.map((t) => {
                const TabIcon = t.icon;
                const isActive = alertTab === t.id;
                return (
                  <button
                    key={t.id}
                    type="button"
                    role="tab"
                    aria-selected={isActive}
                    onClick={() => setAlertTab(t.id)}
                    className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-bold transition cursor-pointer whitespace-nowrap ${
                      isActive
                        ? 'bg-[#0A1D3D] dark:bg-[#D4A437] text-white dark:text-[#0B1424] shadow-xs'
                        : 'text-[#4A5E7A] dark:text-[#9DB2CE] hover:text-[#0A1D3B] dark:hover:text-white'
                    }`}
                  >
                    <TabIcon
                      className={`h-3.5 w-3.5 shrink-0 ${
                        isActive
                          ? 'text-[#F5D374] dark:text-[#0B1424]'
                          : 'text-[#64748B] dark:text-[#94A3B8]'
                      }`}
                      aria-hidden="true"
                    />
                    <span>{t.label}</span>
                    <span
                      className={`font-mono-num text-[11px] ${
                        isActive
                          ? 'text-[#F5D374] dark:text-[#0B1424]'
                          : t.count > 0
                            ? 'text-[#B03A2E] dark:text-[#F87171]'
                            : 'opacity-70'
                      }`}
                    >
                      ({t.count})
                    </span>
                  </button>
                );
              })}
            </div>
          </div>

          <div>
            {alertTab === 'impostos' && (
              overview.taxAlertsCount > 0 ? (
                <DashboardTaxAlertsPanel
                  state={state}
                  today={today}
                  onUpdateState={onUpdateState}
                  onNavigateTaxConfig={onNavigateTaxConfig}
                  onNavigateClientArea={onNavigateClientArea}
                  onNotify={onNotify}
                />
              ) : (
                <div className="py-5 text-center text-xs text-[#4A5E7A] dark:text-[#9DB2CE] flex items-center justify-center gap-2">
                  <CheckCircle2 className="h-4 w-4 text-[#0E7A54] dark:text-[#34D399]" aria-hidden="true" />
                  <span>Nenhum imposto recorrente pendente dentro da janela de alerta.</span>
                </div>
              )
            )}

            {alertTab === 'rotinas' && (
              overview.recurringTasksCount > 0 ? (
                <RecurringTasksAlert
                  tasks={state.recurringTasks || []}
                  clients={state.c}
                  today={today}
                  onToggleComplete={(updatedTask, cycleKey) => {
                    onUpdateState(
                      (prev) => ({
                        ...prev,
                        recurringTasks: (prev.recurringTasks || []).map((t) =>
                          t.id === updatedTask.id ? updatedTask : t,
                        ),
                      }),
                      `Concluiu tarefa recorrente "${updatedTask.titulo}" (${cycleKey})`,
                    );
                    onNotify(`Rotina "${updatedTask.titulo}" concluída no ciclo ${cycleKey}.`, true);
                  }}
                  onOpenSchedule={onNavigateManagement ? () => onNavigateManagement('tarefas') : undefined}
                />
              ) : (
                <div className="py-5 text-center text-xs text-[#4A5E7A] dark:text-[#9DB2CE] flex items-center justify-center gap-2">
                  <CheckCircle2 className="h-4 w-4 text-[#0E7A54] dark:text-[#34D399]" aria-hidden="true" />
                  <span>Todas as rotinas recorrentes estão em dia.</span>
                </div>
              )
            )}

            {alertTab === 'vencimentos' && (
              overview.dueSoonCount > 0 ? (
                <DueSoonAlert
                  entries={scopedLedgerForCharts}
                  clients={state.c}
                  today={today}
                  payableDaysAhead={overview.payableAlertDays}
                  receivableDaysAhead={overview.receivableAlertDays}
                  onNavigateFinance={onNavigateFinance}
                  onOpenSettings={
                    onNavigateSettings ? () => onNavigateSettings('escritorio') : undefined
                  }
                />
              ) : (
                <div className="py-5 text-center text-xs text-[#4A5E7A] dark:text-[#9DB2CE] flex flex-wrap items-center justify-center gap-2">
                  <CheckCircle2 className="h-4 w-4 text-[#0E7A54] dark:text-[#34D399]" aria-hidden="true" />
                  <span>
                    Nenhuma conta a receber ({overview.receivableAlertDays}d) ou a pagar ({overview.payableAlertDays}d) vencendo no prazo configurado.
                  </span>
                  {onNavigateSettings && (
                    <button
                      type="button"
                      onClick={() => onNavigateSettings('escritorio')}
                      className="font-bold text-[#8A6512] dark:text-[#E5BD59] hover:underline cursor-pointer"
                    >
                      Ajustar prazo
                    </button>
                  )}
                </div>
              )
            )}

            {alertTab === 'pessoal' && (
              overview.openHrRequestsCount > 0 ? (
                <HrPendingAlert
                  requests={state.hrRequests || []}
                  clients={state.c}
                  onOpenHr={onNavigateHr}
                />
              ) : (
                <div className="py-5 text-center text-xs text-[#4A5E7A] dark:text-[#9DB2CE] flex items-center justify-center gap-2">
                  <CheckCircle2 className="h-4 w-4 text-[#0E7A54] dark:text-[#34D399]" aria-hidden="true" />
                  <span>Nenhuma solicitação de departamento pessoal pendente no momento.</span>
                </div>
              )
            )}
          </div>
        </section>

        {/* Right Column: Office Accounting Snapshot + Recent Activity */}
        <section
          aria-label="Contabilidade do Escritório e Atividade Recente"
          className="xl:col-span-4 rounded-2xl border border-[#D8E1EE] dark:border-[#1B3050] bg-white dark:bg-[#0D1B33] p-5 space-y-4 shadow-[0_10px_26px_-22px_rgba(6,17,36,0.45)]"
        >
          <div className="flex items-center justify-between gap-2">
            <h3 className="font-display text-sm font-extrabold text-[#0A1D3B] dark:text-[#F1F5FB]">
              Operação &amp; Atividade Recente
            </h3>
            {selfClient && onNavigateFiscal && (
              <button
                type="button"
                onClick={() => onNavigateFiscal(selfClient.id)}
                className="text-xs font-bold text-[#8A6512] dark:text-[#E5BD59] hover:underline cursor-pointer whitespace-nowrap"
              >
                Fiscal APEX
              </button>
            )}
          </div>

          <div className="grid grid-cols-2 gap-2 text-left">
            <button
              type="button"
              onClick={() => (selfClient && onNavigateAccounting ? onNavigateAccounting(selfClient.id) : onNavigateAccounting?.())}
              className="rounded-xl border border-[#E3EAF4] dark:border-[#1B3050] bg-[#F7FAFE] dark:bg-[#091529] px-3 py-2.5 hover:border-[#D4A437] transition cursor-pointer"
            >
              <div className="flex items-center justify-between text-[11px] font-semibold text-[#4A5E7A] dark:text-[#9DB2CE]">
                <span>Partidas / Caixa</span>
                <BookOpenCheck className="h-3.5 w-3.5 text-[#8A6512] dark:text-[#E5BD59]" aria-hidden="true" />
              </div>
              <div className="mt-0.5 text-base font-extrabold font-mono-num text-[#0A1D3B] dark:text-[#F1F5FB]">
                {overview.selfOffice.journalCount} / {overview.selfOffice.bookkeepingCount}
              </div>
            </button>

            <button
              type="button"
              onClick={() => (selfClient && onNavigateFiscal ? onNavigateFiscal(selfClient.id) : onNavigateFiscal?.())}
              className="rounded-xl border border-[#E3EAF4] dark:border-[#1B3050] bg-[#F7FAFE] dark:bg-[#091529] px-3 py-2.5 hover:border-[#D4A437] transition cursor-pointer"
            >
              <div className="flex items-center justify-between text-[11px] font-semibold text-[#4A5E7A] dark:text-[#9DB2CE]">
                <span>XMLs Fiscais</span>
                <FileSpreadsheet className="h-3.5 w-3.5 text-[#14366B] dark:text-[#8BB7F6]" aria-hidden="true" />
              </div>
              <div className="mt-0.5 text-base font-extrabold font-mono-num text-[#0A1D3B] dark:text-[#F1F5FB]">
                {overview.fiscalInvoicesCount}
              </div>
            </button>

            <button
              type="button"
              onClick={() => onNavigateClientArea?.()}
              className="rounded-xl border border-[#E3EAF4] dark:border-[#1B3050] bg-[#F7FAFE] dark:bg-[#091529] px-3 py-2.5 hover:border-[#D4A437] transition cursor-pointer"
            >
              <div className="flex items-center justify-between text-[11px] font-semibold text-[#4A5E7A] dark:text-[#9DB2CE]">
                <span>Guias / Docs</span>
                <FileCheck2 className="h-3.5 w-3.5 text-[#0E7A54] dark:text-[#34D399]" aria-hidden="true" />
              </div>
              <div className="mt-0.5 text-base font-extrabold font-mono-num text-[#0A1D3B] dark:text-[#F1F5FB]">
                {overview.pendingGuidesCount} / {overview.pendingDocRequestsCount}
              </div>
            </button>

            <button
              type="button"
              onClick={() =>
                overview.pendingPortalReqsCount > 0
                  ? onNavigateManagement?.('acessos')
                  : onNavigateHr()
              }
              className="rounded-xl border border-[#E3EAF4] dark:border-[#1B3050] bg-[#F7FAFE] dark:bg-[#091529] px-3 py-2.5 hover:border-[#D4A437] transition cursor-pointer"
            >
              <div className="flex items-center justify-between text-[11px] font-semibold text-[#4A5E7A] dark:text-[#9DB2CE]">
                <span>Portal / RH</span>
                {overview.pendingPortalReqsCount > 0 ? (
                  <ShieldCheck className="h-3.5 w-3.5 text-[#8A6512] dark:text-[#E5BD59]" aria-hidden="true" />
                ) : (
                  <Briefcase className="h-3.5 w-3.5 text-[#14366B] dark:text-[#8BB7F6]" aria-hidden="true" />
                )}
              </div>
              <div className="mt-0.5 text-base font-extrabold font-mono-num text-[#0A1D3B] dark:text-[#F1F5FB]">
                {overview.pendingPortalReqsCount} / {overview.openHrRequestsCount}
              </div>
            </button>
          </div>

          <div className="pt-3 border-t border-[#E3EAF4] dark:border-[#1B3050]">
            <div className="text-xs font-bold text-[#4A5E7A] dark:text-[#9DB2CE] mb-2">
              Últimas movimentações
            </div>
            {overview.recentAudit.length ? (
              <div className="divide-y divide-[#E3EAF4] dark:divide-[#1B3050]">
                {overview.recentAudit.slice(0, 4).map((item) => (
                  <div key={item.id} className="py-1.5 text-xs">
                    <div className="font-semibold text-[#0A1D3B] dark:text-[#F1F5FB] truncate">
                      {item.a}
                    </div>
                    <div className="text-[11px] text-[#4A5E7A] dark:text-[#9DB2CE] font-mono-num">
                      {item.q} · {formatAuditTimestamp(item.t)}
                    </div>
                  </div>
                ))}
              </div>
            ) : (
              <p className="text-xs text-[#4A5E7A] dark:text-[#9DB2CE]">
                Nenhuma movimentação registrada ainda.
              </p>
            )}
          </div>
        </section>
      </div>

      <UnifiedReportModal
        open={unifiedReportState.open}
        state={state}
        reportKey={unifiedReportState.reportKey}
        context={
          unifiedReportState.clientId || activeClient?.id
            ? 'escritorio_em_nome_cliente'
            : 'escritorio_interno'
        }
        targetClientId={unifiedReportState.clientId || activeClient?.id || ''}
        allowCompanySwitch
        actorName={state.config.prest.contador || 'Usuário APEX'}
        onClose={() => setUnifiedReportState((prev) => ({ ...prev, open: false }))}
        onPreviewFile={onPreviewFile}
        onUpdateState={onUpdateState}
        onNotify={onNotify}
      />
    </div>
  );
}
