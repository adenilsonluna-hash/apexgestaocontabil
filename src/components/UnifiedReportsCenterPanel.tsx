import { useMemo, useState } from 'react';
import {
  Clock,
  Download,
  Eye,
  FileSpreadsheet,
  FileText,
  Printer,
  RefreshCw,
  Search,
  SlidersHorizontal,
} from 'lucide-react';
import {
  AppState,
  Client,
  ReportEmissionContext,
  ReportEmissionRecord,
  ReportModuleCategory,
} from '../types/apex';
import { todayIso } from '../utils/format';
import { formatEmissionDateTimeBr, resolveReportIdentity } from '../utils/reportIdentity';
import { triggerDownload } from '../utils/storage';
import {
  buildReportEmissionHistoryRecord,
  buildUnifiedReportSpec,
  REPORT_CATEGORY_META,
  UNIFIED_REPORT_CATALOG,
  UnifiedReportCatalogItem,
} from '../utils/unifiedReportCatalog';
import {
  buildUnifiedReportExcelBlob,
  generateUnifiedReportPdf,
  printPdfBlobDirectly,
} from '../utils/unifiedReportEngine';
import { PreviewTarget } from './FilePreviewModal';
import { UnifiedReportModal } from './UnifiedReportModal';

export interface UnifiedReportsCenterPanelProps {
  state: AppState;
  mode: 'office' | 'portal';
  /** Locked company in portal mode; active selected company in office mode (empty = consolidated office) */
  activeClient?: Client | null;
  actorName?: string;
  /** Optional initial sub-view ('catalogo' | 'historico') */
  initialView?: 'catalogo' | 'historico';
  /** Hide internal view toggle when parent renders separate tabs */
  hideViewTabs?: boolean;
  /** Optional permission gate for downloading files */
  canDownload?: boolean;
  onUpdateState?: (updater: (prev: AppState) => AppState, auditAction?: string) => void;
  onPreviewFile?: (target: PreviewTarget) => void;
  onNotify?: (msg: string, isOk?: boolean) => void;
}

const CATEGORY_ORDER: ReportModuleCategory[] = [
  'financeiro',
  'contabilidade',
  'pessoal',
  'fiscal',
  'clientes_contratos',
  'comercial_estoque',
  'gerencial_documentos',
];

export function UnifiedReportsCenterPanel({
  state,
  mode,
  activeClient = null,
  actorName = 'Usuário APEX',
  initialView = 'catalogo',
  hideViewTabs = false,
  canDownload = true,
  onUpdateState,
  onPreviewFile,
  onNotify,
}: UnifiedReportsCenterPanelProps) {
  const [innerTab, setInnerTab] = useState<'catalogo' | 'historico'>(initialView);
  const [search, setSearch] = useState('');
  const [categoryFilter, setCategoryFilter] = useState<ReportModuleCategory | 'todos'>('todos');
  const [modalState, setModalState] = useState<{
    open: boolean;
    reportKey: string;
    targetClientId?: string;
    initialParams?: UnifiedReportModalParams;
  }>({ open: false, reportKey: 'fin_contas_receber' });
  const [quickBusyKey, setQuickBusyKey] = useState<string | null>(null);
  const [historySearch, setHistorySearch] = useState('');

  type UnifiedReportModalParams = NonNullable<
    Parameters<typeof UnifiedReportModal>[0]['initialParams']
  >;

  const effectiveTab = hideViewTabs ? initialView : innerTab;

  const baseContext: ReportEmissionContext = useMemo(() => {
    if (mode === 'portal') {
      return activeClient?.isSelfOffice ? 'apex_proprio' : 'area_cliente';
    }
    if (activeClient) {
      return activeClient.isSelfOffice ? 'apex_proprio' : 'escritorio_em_nome_cliente';
    }
    return 'escritorio_interno';
  }, [mode, activeClient]);

  const activeIdentity = useMemo(
    () =>
      resolveReportIdentity({
        context: baseContext,
        provider: state.config.prest,
        client: activeClient,
        state,
      }),
    [baseContext, state, activeClient],
  );

  const visibleCatalog = useMemo(() => {
    const q = search.trim().toLowerCase();
    return UNIFIED_REPORT_CATALOG.filter((item) => {
      if (mode === 'portal' && !item.clientAvailable) return false;
      if (mode === 'office' && !item.officeAvailable) return false;
      if (categoryFilter !== 'todos' && item.category !== categoryFilter) return false;
      if (q) {
        const hay = `${item.title} ${item.shortTitle} ${item.description} ${REPORT_CATEGORY_META[item.category].label}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [mode, categoryFilter, search]);

  const availableCategories = useMemo(() => {
    const set = new Set<ReportModuleCategory>();
    UNIFIED_REPORT_CATALOG.forEach((item) => {
      if (mode === 'portal' && !item.clientAvailable) return;
      if (mode === 'office' && !item.officeAvailable) return;
      set.add(item.category);
    });
    return CATEGORY_ORDER.filter((c) => set.has(c));
  }, [mode]);

  const recordEmissionToState = (record: ReportEmissionRecord) => {
    if (!onUpdateState) return;
    onUpdateState(
      (prev) => ({
        ...prev,
        reportEmissionHistory: [record, ...(prev.reportEmissionHistory || [])].slice(0, 250),
      }),
      `Relatório emitido: ${record.reportTitle} (${record.companyName}) · ${record.format.toUpperCase()} · ${record.validationCode}`,
    );
  };

  const handleQuickEmit = async (
    item: UnifiedReportCatalogItem,
    action: 'preview' | 'pdf' | 'xlsx' | 'print',
  ) => {
    setQuickBusyKey(`${item.key}:${action}`);
    try {
      const built = buildUnifiedReportSpec({
        state,
        reportKey: item.key,
        context: baseContext,
        targetClientId: activeClient?.id || '',
        consolidated: mode === 'office' && !activeClient && item.supportsConsolidated,
        today: todayIso(),
      });
      const renderOpts = {
        identity: built.identity,
        orientation: item.defaultOrientation,
        detailLevel: 'completo' as const,
        showLogo: true,
        themeId: state.config.prest.pdfTheme,
        actorName,
      };

      if (action === 'xlsx') {
        const res = buildUnifiedReportExcelBlob(built.spec, renderOpts);
        await triggerDownload(res.filename, res.blob);
        recordEmissionToState(
          buildReportEmissionHistoryRecord({
            spec: built.spec,
            identity: built.identity,
            actorName,
            format: 'xlsx',
            detailLevel: 'completo',
            orientation: item.defaultOrientation,
            showLogo: true,
            consolidated: mode === 'office' && !activeClient && item.supportsConsolidated,
            validationCode: res.validationCode,
            filename: res.filename,
            emittedAt: res.emittedAt,
          }),
        );
        onNotify?.(`Planilha Excel gerada (${res.filename}).`, true);
        return;
      }

      const pdfRes = await generateUnifiedReportPdf(built.spec, renderOpts);
      recordEmissionToState(
        buildReportEmissionHistoryRecord({
          spec: built.spec,
          identity: built.identity,
          actorName,
          format: action === 'print' ? 'print' : 'pdf',
          detailLevel: 'completo',
          orientation: item.defaultOrientation,
          showLogo: true,
          consolidated: mode === 'office' && !activeClient && item.supportsConsolidated,
          validationCode: pdfRes.validationCode,
          filename: pdfRes.filename,
          emittedAt: pdfRes.emittedAt,
        }),
      );

      if (action === 'preview' && onPreviewFile) {
        onPreviewFile({
          mode: 'preview',
          name: pdfRes.filename,
          url: '',
          blob: pdfRes.blob,
          meta: {
            companyName: built.identity.razaoSocial,
            periodLabel: built.spec.periodLabel,
            validationCode: pdfRes.validationCode,
            emittedBy: actorName,
          },
        });
        return;
      }

      if (action === 'print') {
        const printed = printPdfBlobDirectly(pdfRes.blob);
        if (printed) {
          onNotify?.('PDF preparado para impressão.', true);
        } else {
          await triggerDownload(pdfRes.filename, pdfRes.blob);
          onNotify?.('PDF baixado para impressão.', true);
        }
        return;
      }

      await triggerDownload(pdfRes.filename, pdfRes.blob);
      onNotify?.(`Relatório PDF baixado (${pdfRes.filename}).`, true);
    } catch {
      onNotify?.('Não foi possível gerar o relatório selecionado.');
    } finally {
      setQuickBusyKey(null);
    }
  };

  const handleReemitFromHistory = async (rec: ReportEmissionRecord, preview: boolean) => {
    setQuickBusyKey(`reemit:${rec.id}`);
    try {
      const targetId =
        mode === 'portal'
          ? activeClient?.id || rec.companyId
          : rec.consolidated
            ? ''
            : rec.companyId;
      const built = buildUnifiedReportSpec({
        state,
        reportKey: rec.reportKey,
        context: mode === 'portal' ? baseContext : rec.context,
        targetClientId: targetId,
        consolidated: mode === 'portal' ? false : Boolean(rec.consolidated),
        dateFrom: rec.params?.dateFrom,
        dateTo: rec.params?.dateTo,
        statusFilter: rec.params?.statusFilter,
        today: todayIso(),
      });
      const pdfRes = await generateUnifiedReportPdf(built.spec, {
        identity: built.identity,
        orientation: rec.orientation,
        detailLevel: rec.detailLevel,
        showLogo: rec.showLogo,
        themeId: rec.params?.themeId || state.config.prest.pdfTheme,
        visibleColumns: rec.params?.visibleColumns,
        actorName,
      });

      // Re-emission logs a read-only consultation/reissue entry without altering any financial/accounting records
      recordEmissionToState(
        buildReportEmissionHistoryRecord({
          spec: built.spec,
          identity: built.identity,
          actorName,
          format: 'pdf',
          detailLevel: rec.detailLevel,
          orientation: rec.orientation,
          showLogo: rec.showLogo,
          consolidated: rec.consolidated,
          validationCode: pdfRes.validationCode,
          filename: pdfRes.filename,
          emittedAt: pdfRes.emittedAt,
          emissionParams: rec.params,
        }),
      );

      if (preview && onPreviewFile) {
        onPreviewFile({
          mode: 'preview',
          name: pdfRes.filename,
          url: '',
          blob: pdfRes.blob,
          meta: {
            companyName: built.identity.razaoSocial,
            periodLabel: built.spec.periodLabel,
            validationCode: pdfRes.validationCode,
            emittedBy: actorName,
          },
        });
      } else {
        await triggerDownload(pdfRes.filename, pdfRes.blob);
        onNotify?.(`Relatório reemitido com dados atualizados (${pdfRes.filename}).`, true);
      }
    } catch {
      onNotify?.('Não foi possível reemitir este relatório.');
    } finally {
      setQuickBusyKey(null);
    }
  };

  const filteredHistory = useMemo(() => {
    const raw = state.reportEmissionHistory || [];
    const scoped =
      mode === 'portal' && activeClient
        ? raw.filter((r) => r.companyId === activeClient.id && r.context !== 'escritorio_interno')
        : activeClient
          ? raw.filter((r) => r.companyId === activeClient.id)
          : raw;
    const q = historySearch.trim().toLowerCase();
    if (!q) return scoped;
    return scoped.filter((r) =>
      `${r.reportTitle} ${r.companyName} ${r.emittedBy} ${r.validationCode} ${r.periodLabel}`
        .toLowerCase()
        .includes(q),
    );
  }, [state.reportEmissionHistory, mode, activeClient, historySearch]);

  return (
    <div className="space-y-4" data-testid={`unified-reports-center-${mode}`}>
      {/* Identity & Standard Summary Strip */}
      <div className="rounded-xl border border-[#D8E1EE] dark:border-[#1E3554] bg-[#F8FAFC] dark:bg-[#0A1629] px-4 py-3 flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0">
          <div className="text-xs font-extrabold text-[#0B1F40] dark:text-[#F1F5FB]">
            Padrão Institucional A4 · Emissor ativo: {activeIdentity.razaoSocial}
          </div>
          <div className="text-[11px] text-[#4B5A73] dark:text-[#9DB2CE] truncate">
            {[
              activeIdentity.cnpj ? `CNPJ/CPF ${activeIdentity.cnpj}` : '',
              activeIdentity.telefone,
              activeIdentity.email,
              activeIdentity.officeAttribution && baseContext === 'escritorio_em_nome_cliente'
                ? activeIdentity.officeAttribution.summaryLine
                : '',
            ]
              .filter(Boolean)
              .join(' · ') || 'Cabeçalho e rodapé automáticos com paginação e código de validação.'}
          </div>
        </div>

        {!hideViewTabs && (
          <div
            role="tablist"
            aria-label="Seções da central de relatórios"
            className="inline-flex items-center gap-1 rounded-xl border border-[#D8E1EE] dark:border-[#1E3554] bg-white dark:bg-[#111F36] p-1"
          >
            <button
              type="button"
              role="tab"
              aria-selected={effectiveTab === 'catalogo'}
              data-testid={`unified-tab-catalogo-${mode}`}
              onClick={() => setInnerTab('catalogo')}
              className={`px-3 py-1.5 rounded-lg text-xs font-bold transition cursor-pointer whitespace-nowrap ${
                effectiveTab === 'catalogo'
                  ? 'bg-[#0B1F40] dark:bg-[#D4A437] text-white dark:text-[#1A1305]'
                  : 'text-[#4B5A73] dark:text-[#B3BFD3] hover:text-[#0B1F40] dark:hover:text-white'
              }`}
            >
              Catálogo de Relatórios
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={effectiveTab === 'historico'}
              data-testid={`unified-tab-historico-${mode}`}
              onClick={() => setInnerTab('historico')}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold transition cursor-pointer whitespace-nowrap ${
                effectiveTab === 'historico'
                  ? 'bg-[#0B1F40] dark:bg-[#D4A437] text-white dark:text-[#1A1305]'
                  : 'text-[#4B5A73] dark:text-[#B3BFD3] hover:text-[#0B1F40] dark:hover:text-white'
              }`}
            >
              <Clock className="h-3.5 w-3.5" />
              Histórico de Emissões ({filteredHistory.length})
            </button>
          </div>
        )}
      </div>

      {effectiveTab === 'catalogo' && (
        <div className="space-y-3.5">
          {/* Search & Module Filter */}
          <div className="flex flex-col sm:flex-row sm:flex-wrap items-stretch sm:items-center gap-2.5">
            <label className="relative flex-1 min-w-0 sm:min-w-[220px]">
              <Search className="h-4 w-4 absolute left-3 top-1/2 -translate-y-1/2 text-[#6B7C96]" />
              <input
                type="search"
                aria-label="Buscar relatório por nome ou módulo"
                placeholder="Buscar relatório (ex: Contas a Receber, Balanço, DRE...)"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                className="w-full rounded-xl border border-[#D8E1EE] dark:border-[#1E3554] bg-white dark:bg-[#0D1B33] pl-9 pr-3 py-2 text-sm text-[#0B1F40] dark:text-[#F1F5FB]"
              />
            </label>

            <div className="flex flex-wrap items-center gap-1" role="group" aria-label="Filtrar por módulo">
              <button
                type="button"
                onClick={() => setCategoryFilter('todos')}
                className={`px-2.5 py-1.5 rounded-lg text-xs font-bold transition cursor-pointer whitespace-nowrap ${
                  categoryFilter === 'todos'
                    ? 'bg-[#0B1F40] dark:bg-[#D4A437] text-white dark:text-[#1A1305]'
                    : 'bg-[#F1F5F8] dark:bg-[#11263C] text-[#4B5A73] dark:text-[#B3BFD3]'
                }`}
              >
                Todos ({UNIFIED_REPORT_CATALOG.filter((i) => (mode === 'portal' ? i.clientAvailable : i.officeAvailable)).length})
              </button>
              {availableCategories.map((cat) => (
                <button
                  key={cat}
                  type="button"
                  onClick={() => setCategoryFilter(cat)}
                  className={`px-2.5 py-1.5 rounded-lg text-xs font-bold transition cursor-pointer whitespace-nowrap ${
                    categoryFilter === cat
                      ? 'bg-[#0B1F40] dark:bg-[#D4A437] text-white dark:text-[#1A1305]'
                      : 'bg-[#F1F5F8] dark:bg-[#11263C] text-[#4B5A73] dark:text-[#B3BFD3]'
                  }`}
                >
                  {REPORT_CATEGORY_META[cat].shortLabel}
                </button>
              ))}
            </div>
          </div>

          {/* Catalog Cards Grid */}
          {visibleCatalog.length > 0 ? (
            <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-3">
              {visibleCatalog.map((item) => {
                const isBusy = quickBusyKey?.startsWith(`${item.key}:`);
                return (
                  <article
                    key={item.key}
                    data-testid={`report-card-${item.key}`}
                    className="rounded-xl border border-[#DCE4F0] dark:border-[#1E3554] bg-white dark:bg-[#111F36] p-3.5 sm:p-4 flex flex-col justify-between gap-3 min-w-0"
                  >
                    <div className="space-y-1">
                      <div className="text-[11px] font-semibold text-[#4B5A73] dark:text-[#9DB2CE]">
                        {REPORT_CATEGORY_META[item.category].shortLabel}
                        {' · '}
                        {item.defaultOrientation === 'landscape' ? 'A4 Paisagem' : 'A4 Retrato'}
                      </div>
                      <h4 className="text-sm font-extrabold text-[#0B1F40] dark:text-[#F1F5FB] leading-snug">
                        {item.title}
                      </h4>
                      <p className="text-xs text-[#4B5A73] dark:text-[#B3BFD3] leading-relaxed">
                        {item.description}
                      </p>
                    </div>

                    <div className="flex flex-wrap items-center gap-1.5 pt-2 border-t border-[#E6ECF5] dark:border-[#1D314F]">
                      <button
                        type="button"
                        data-testid={`report-customize-${item.key}`}
                        onClick={() =>
                          setModalState({
                            open: true,
                            reportKey: item.key,
                            targetClientId: activeClient?.id || '',
                          })
                        }
                        className="inline-flex items-center gap-1 rounded-lg bg-[#0B1F40] dark:bg-[#D4A437] text-white dark:text-[#1A1305] px-2.5 py-1.5 text-xs font-bold hover:brightness-110 transition cursor-pointer whitespace-nowrap"
                      >
                        <SlidersHorizontal className="h-3.5 w-3.5" />
                        Personalizar
                      </button>

                      {onPreviewFile && (
                        <button
                          type="button"
                          data-testid={`report-preview-${item.key}`}
                          disabled={Boolean(isBusy)}
                          onClick={() => void handleQuickEmit(item, 'preview')}
                          className="inline-flex items-center gap-1 rounded-lg border border-[#0284C7]/35 bg-[#F0F9FF] dark:bg-[#0284C7]/15 text-[#0369A1] dark:text-[#7DD3FC] px-2.5 py-1.5 text-xs font-bold hover:brightness-95 transition cursor-pointer whitespace-nowrap disabled:opacity-50"
                        >
                          <Eye className="h-3.5 w-3.5" />
                          Visualizar
                        </button>
                      )}

                      {canDownload && (
                        <>
                          <button
                            type="button"
                            disabled={Boolean(isBusy)}
                            onClick={() => void handleQuickEmit(item, 'pdf')}
                            aria-label={`Baixar PDF de ${item.shortTitle}`}
                            title="Baixar PDF A4"
                            className="inline-flex items-center gap-1 rounded-lg border border-[#D8E1EE] dark:border-[#243756] bg-white dark:bg-[#0D1B33] text-[#0B1F40] dark:text-[#F1F5FB] px-2 py-1.5 text-xs font-bold hover:bg-[#F1F5FB] dark:hover:bg-[#17263F] transition cursor-pointer whitespace-nowrap disabled:opacity-50"
                          >
                            <FileText className="h-3.5 w-3.5" />
                            PDF
                          </button>
                          <button
                            type="button"
                            disabled={Boolean(isBusy)}
                            onClick={() => void handleQuickEmit(item, 'xlsx')}
                            aria-label={`Exportar Excel de ${item.shortTitle}`}
                            title="Exportar planilha Excel (.xlsx)"
                            className="inline-flex items-center gap-1 rounded-lg border border-[#0E7A54]/35 bg-[#ECFDF5] dark:bg-[#0B2A22] text-[#0E7A54] dark:text-[#34D399] px-2 py-1.5 text-xs font-bold hover:brightness-95 transition cursor-pointer whitespace-nowrap disabled:opacity-50"
                          >
                            <FileSpreadsheet className="h-3.5 w-3.5" />
                            Excel
                          </button>
                          <button
                            type="button"
                            disabled={Boolean(isBusy)}
                            onClick={() => void handleQuickEmit(item, 'print')}
                            aria-label={`Imprimir ${item.shortTitle}`}
                            title="Imprimir PDF diretamente"
                            className="inline-flex items-center gap-1 rounded-lg border border-[#D8E1EE] dark:border-[#243756] bg-white dark:bg-[#0D1B33] text-[#4B5A73] dark:text-[#B3BFD3] px-2 py-1.5 text-xs font-bold hover:bg-[#F1F5FB] dark:hover:bg-[#17263F] transition cursor-pointer whitespace-nowrap disabled:opacity-50"
                          >
                            <Printer className="h-3.5 w-3.5" />
                          </button>
                        </>
                      )}
                    </div>
                  </article>
                );
              })}
            </div>
          ) : (
            <div className="rounded-xl border border-dashed border-[#CBD7E8] dark:border-[#22314D] p-8 text-center text-sm text-[#4B5A73] dark:text-[#9DB2CE]">
              Nenhum relatório encontrado para os critérios de busca informados.
            </div>
          )}
        </div>
      )}

      {effectiveTab === 'historico' && (
        <div className="space-y-3" data-testid={`unified-history-panel-${mode}`}>
          <div className="flex flex-col sm:flex-row sm:flex-wrap sm:items-center justify-between gap-2">
            <p className="text-xs text-[#4B5A73] dark:text-[#B3BFD3]">
              Registro de relatórios emitidos com identificação da empresa, responsável e código de validação. Reemitir gera nova cópia atualizada sem duplicar lançamentos.
            </p>
            <label className="relative w-full sm:w-auto sm:min-w-[220px]">
              <Search className="h-3.5 w-3.5 absolute left-2.5 top-1/2 -translate-y-1/2 text-[#6B7C96]" />
              <input
                type="search"
                aria-label="Filtrar histórico de emissões"
                placeholder="Filtrar histórico..."
                value={historySearch}
                onChange={(e) => setHistorySearch(e.target.value)}
                className="w-full rounded-lg border border-[#D8E1EE] dark:border-[#1E3554] bg-white dark:bg-[#0D1B33] pl-8 pr-3 py-1.5 text-xs"
              />
            </label>
          </div>

          <div className="rounded-xl border border-[#DCE4F0] dark:border-[#1E3554] bg-white dark:bg-[#111F36] overflow-x-auto">
            {filteredHistory.length > 0 ? (
              <table className="w-full text-xs border-collapse min-w-[740px]">
                <thead>
                  <tr className="bg-[#F1F3F9] dark:bg-[#17263F] text-left font-bold uppercase tracking-wider text-[#4B5A73] dark:text-[#B3BFD3]">
                    <th className="px-3.5 py-2.5">Data / Hora</th>
                    <th className="px-3.5 py-2.5">Relatório</th>
                    <th className="px-3.5 py-2.5">Empresa</th>
                    <th className="px-3.5 py-2.5">Responsável</th>
                    <th className="px-3.5 py-2.5">Formato / Validação</th>
                    <th className="px-3.5 py-2.5 text-right">Ações</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E4EAF3] dark:divide-[#1E3554]">
                  {filteredHistory.map((rec) => {
                    const busy = quickBusyKey === `reemit:${rec.id}`;
                    return (
                      <tr key={rec.id} className="hover:bg-[#F8FAFC] dark:hover:bg-[#162844]/60">
                        <td className="px-3.5 py-2.5 font-mono-num whitespace-nowrap">
                          {formatEmissionDateTimeBr(rec.emittedAt)}
                        </td>
                        <td className="px-3.5 py-2.5">
                          <div className="font-bold text-[#0B1F40] dark:text-[#F1F5FB]">
                            {rec.reportTitle}
                          </div>
                          <div className="text-[11px] text-[#4B5A73] dark:text-[#9DB2CE]">
                            {rec.periodLabel} · {rec.detailLevel === 'resumido' ? 'Resumido' : 'Completo'} · {rec.orientation === 'landscape' ? 'Paisagem' : 'Retrato'}
                          </div>
                        </td>
                        <td className="px-3.5 py-2.5">
                          <div className="font-semibold text-[#0B1F40] dark:text-[#F1F5FB]">
                            {rec.companyName}
                          </div>
                          {rec.companyDoc && (
                            <div className="text-[11px] font-mono-num text-[#4B5A73] dark:text-[#9DB2CE]">
                              {rec.companyDoc}
                            </div>
                          )}
                        </td>
                        <td className="px-3.5 py-2.5">{rec.emittedBy}</td>
                        <td className="px-3.5 py-2.5 font-mono-num">
                          <span className="font-bold uppercase text-[#0B1F40] dark:text-[#F1F5FB]">
                            {rec.format}
                          </span>
                          <span className="mx-1 text-[#94A3B8]">·</span>
                          <span className="text-[#4B5A73] dark:text-[#9DB2CE]">{rec.validationCode}</span>
                        </td>
                        <td className="px-3.5 py-2.5 text-right whitespace-nowrap">
                          <div className="inline-flex items-center gap-1.5">
                            {onPreviewFile && (
                              <button
                                type="button"
                                data-testid={`history-reemit-preview-${rec.id}`}
                                disabled={busy}
                                onClick={() => void handleReemitFromHistory(rec, true)}
                                className="inline-flex items-center gap-1 rounded-lg border border-[#0284C7]/35 bg-[#F0F9FF] dark:bg-[#0284C7]/15 text-[#0369A1] dark:text-[#7DD3FC] px-2.5 py-1 text-[11px] font-bold hover:brightness-95 cursor-pointer disabled:opacity-50"
                              >
                                <RefreshCw className="h-3 w-3" />
                                Reemitir / Ver
                              </button>
                            )}
                            {canDownload && (
                              <button
                                type="button"
                                disabled={busy}
                                onClick={() => void handleReemitFromHistory(rec, false)}
                                className="inline-flex items-center gap-1 rounded-lg border border-[#D8E1EE] dark:border-[#243756] bg-white dark:bg-[#0D1B33] text-[#0B1F40] dark:text-[#F1F5FB] px-2 py-1 text-[11px] font-bold hover:bg-[#F1F5FB] dark:hover:bg-[#17263F] cursor-pointer disabled:opacity-50"
                              >
                                <Download className="h-3 w-3" />
                                Baixar
                              </button>
                            )}
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            ) : (
              <div className="p-8 text-center text-xs text-[#4B5A73] dark:text-[#9DB2CE]">
                Nenhum relatório emitido ainda neste histórico. Emita qualquer relatório pelo catálogo para registrar e acompanhar aqui.
              </div>
            )}
          </div>
        </div>
      )}

      <UnifiedReportModal
        open={modalState.open}
        state={state}
        reportKey={modalState.reportKey}
        context={baseContext}
        targetClientId={modalState.targetClientId ?? activeClient?.id ?? ''}
        allowCompanySwitch={mode === 'office'}
        allowLogoToggle={true}
        actorName={actorName}
        initialParams={modalState.initialParams}
        onClose={() => setModalState((prev) => ({ ...prev, open: false }))}
        onPreviewFile={onPreviewFile}
        onRecordEmission={recordEmissionToState}
        onNotify={onNotify}
      />
    </div>
  );
}
