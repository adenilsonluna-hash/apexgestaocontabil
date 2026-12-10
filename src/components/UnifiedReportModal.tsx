import { useEffect, useMemo, useState } from 'react';
import {
  Building2,
  CheckSquare,
  Download,
  Eye,
  FileSpreadsheet,
  FileText,
  Printer,
  Share2,
  Square,
} from 'lucide-react';
import {
  AppState,
  DocumentThemeId,
  ReportDetailLevel,
  ReportEmissionContext,
  ReportEmissionRecord,
  ReportExportFormat,
  ReportOrientation,
} from '../types/apex';
import { normalizeDocumentThemeId } from '../utils/documentThemes';
import { todayIso } from '../utils/format';
import { triggerDownload } from '../utils/storage';
import {
  buildReportEmissionHistoryRecord,
  buildUnifiedReportSpec,
  extractUnifiedReportFilterOptions,
  getCatalogItemByKey,
  REPORT_CATEGORY_META,
  UNIFIED_REPORT_CATALOG,
} from '../utils/unifiedReportCatalog';
import {
  buildUnifiedReportCsvBlob,
  buildUnifiedReportExcelBlob,
  generateUnifiedReportPdf,
  printPdfBlobDirectly,
  shareGeneratedReport,
} from '../utils/unifiedReportEngine';
import { DocumentThemeSelect } from './DocumentThemeSelector';
import { PreviewTarget } from './FilePreviewModal';
import { Modal } from './Modal';

export interface UnifiedReportModalProps {
  open: boolean;
  state: AppState;
  reportKey: string;
  context: ReportEmissionContext;
  /** Locked client ID in Área do Cliente / Portal; optional default in Office */
  targetClientId?: string;
  /** Whether the user is allowed to switch companies or choose Consolidated scope */
  allowCompanySwitch?: boolean;
  /** Whether the user is allowed to hide/show logo */
  allowLogoToggle?: boolean;
  actorName?: string;
  initialParams?: {
    dateFrom?: string;
    dateTo?: string;
    detailLevel?: ReportDetailLevel;
    orientation?: ReportOrientation;
    showLogo?: boolean;
    consolidated?: boolean;
    visibleColumns?: string[];
    themeId?: DocumentThemeId;
  };
  onClose: () => void;
  onPreviewFile?: (target: PreviewTarget) => void;
  onRecordEmission?: (record: ReportEmissionRecord) => void;
  onUpdateState?: (updater: (prev: AppState) => AppState, auditAction?: string) => void;
  onNotify?: (msg: string, isOk?: boolean) => void;
}

const PERIOD_PRESETS = [
  { id: 'tudo', label: 'Todo período' },
  { id: 'mes', label: 'Este mês' },
  { id: '3m', label: 'Últimos 3m' },
  { id: '6m', label: 'Últimos 6m' },
  { id: 'ano', label: 'Este ano' },
  { id: 'custom', label: 'Personalizado' },
] as const;

const computePresetRange = (preset: string, today: string): { from: string; to: string } => {
  const [yStr, mStr] = today.split('-');
  const y = Number(yStr) || new Date().getFullYear();
  const m = Number(mStr) || new Date().getMonth() + 1;
  if (preset === 'mes') {
    return { from: `${yStr}-${mStr}-01`, to: today };
  }
  if (preset === '3m') {
    const dt = new Date(y, m - 3, 1);
    return { from: dt.toISOString().slice(0, 10), to: today };
  }
  if (preset === '6m') {
    const dt = new Date(y, m - 6, 1);
    return { from: dt.toISOString().slice(0, 10), to: today };
  }
  if (preset === 'ano') {
    return { from: `${yStr}-01-01`, to: today };
  }
  return { from: '', to: '' };
};

export function UnifiedReportModal({
  open,
  state,
  reportKey,
  context,
  targetClientId = '',
  allowCompanySwitch = false,
  allowLogoToggle = true,
  actorName = 'Usuário APEX',
  initialParams,
  onClose,
  onPreviewFile,
  onRecordEmission,
  onUpdateState,
  onNotify,
}: UnifiedReportModalProps) {
  const today = todayIso();
  const catalogItem = useMemo(
    () => getCatalogItemByKey(reportKey) || UNIFIED_REPORT_CATALOG[0],
    [reportKey],
  );

  const [selectedClientId, setSelectedClientId] = useState<string>(targetClientId);
  const [consolidated, setConsolidated] = useState<boolean>(
    Boolean(initialParams?.consolidated) || (!targetClientId && context !== 'area_cliente' && catalogItem.supportsConsolidated),
  );
  const [detailLevel, setDetailLevel] = useState<ReportDetailLevel>(
    initialParams?.detailLevel || 'completo',
  );
  const [orientation, setOrientation] = useState<ReportOrientation>(
    initialParams?.orientation || catalogItem.defaultOrientation,
  );
  const [showLogo, setShowLogo] = useState<boolean>(initialParams?.showLogo ?? true);
  const [themeId, setThemeId] = useState<DocumentThemeId>(
    initialParams?.themeId || normalizeDocumentThemeId(state.config.prest.pdfTheme),
  );
  const [periodPreset, setPeriodPreset] = useState<string>(
    initialParams?.dateFrom || initialParams?.dateTo ? 'custom' : 'tudo',
  );
  const [dateFrom, setDateFrom] = useState<string>(initialParams?.dateFrom || '');
  const [dateTo, setDateTo] = useState<string>(initialParams?.dateTo || '');
  const [statusFilter, setStatusFilter] = useState<string>('todos');
  const [categoryFilter, setCategoryFilter] = useState<string>('todas');
  const [responsibleFilter, setResponsibleFilter] = useState<string>('todos');
  const [selectedCols, setSelectedCols] = useState<string[]>(
    initialParams?.visibleColumns?.length
      ? initialParams.visibleColumns
      : catalogItem.availableColumns.map((c) => c.key),
  );
  const [busyAction, setBusyAction] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setSelectedClientId(targetClientId);
    setConsolidated(
      context === 'area_cliente'
        ? false
        : initialParams?.consolidated !== undefined
          ? initialParams.consolidated
          : !targetClientId && catalogItem.supportsConsolidated,
    );
    setDetailLevel(initialParams?.detailLevel || 'completo');
    setOrientation(initialParams?.orientation || catalogItem.defaultOrientation);
    setShowLogo(initialParams?.showLogo ?? true);
    setThemeId(initialParams?.themeId || normalizeDocumentThemeId(state.config.prest.pdfTheme));
    setDateFrom(initialParams?.dateFrom || '');
    setDateTo(initialParams?.dateTo || '');
    setPeriodPreset(initialParams?.dateFrom || initialParams?.dateTo ? 'custom' : 'tudo');
    setStatusFilter('todos');
    setCategoryFilter('todas');
    setResponsibleFilter('todos');
    setSelectedCols(
      initialParams?.visibleColumns?.length
        ? initialParams.visibleColumns
        : catalogItem.availableColumns.map((c) => c.key),
    );
  }, [open, reportKey, targetClientId, context, catalogItem, initialParams, state.config.prest.pdfTheme]);

  const handlePresetChange = (preset: string) => {
    setPeriodPreset(preset);
    if (preset === 'custom') return;
    const range = computePresetRange(preset, today);
    setDateFrom(range.from);
    setDateTo(range.to);
  };

  const toggleColumn = (key: string) => {
    setSelectedCols((prev) => {
      if (prev.includes(key)) {
        if (prev.length <= 2) return prev; // Keep at least 2 columns readable
        return prev.filter((k) => k !== key);
      }
      return [...prev, key];
    });
  };

  const filterOptions = useMemo(
    () =>
      extractUnifiedReportFilterOptions({
        state,
        reportKey: catalogItem.key,
        context,
        targetClientId: consolidated ? '' : selectedClientId,
        consolidated,
      }),
    [state, catalogItem.key, context, consolidated, selectedClientId],
  );

  const built = useMemo(
    () =>
      buildUnifiedReportSpec({
        state,
        reportKey: catalogItem.key,
        context,
        targetClientId: consolidated ? '' : selectedClientId,
        consolidated,
        dateFrom: dateFrom || undefined,
        dateTo: dateTo || undefined,
        statusFilter,
        categoryFilter,
        responsibleFilter,
        today,
      }),
    [
      state,
      catalogItem.key,
      context,
      consolidated,
      selectedClientId,
      dateFrom,
      dateTo,
      statusFilter,
      categoryFilter,
      responsibleFilter,
      today,
    ],
  );

  const totalRowCount = useMemo(
    () => built.spec.sections.reduce((sum, s) => sum + (s.rows?.length || 0), 0),
    [built.spec.sections],
  );

  const registerEmission = (params: {
    format: ReportExportFormat;
    validationCode: string;
    filename: string;
    emittedAt: string;
  }) => {
    if (!onRecordEmission && !onUpdateState) return;
    const rec = buildReportEmissionHistoryRecord({
      spec: built.spec,
      identity: built.identity,
      actorName,
      format: params.format,
      detailLevel,
      orientation,
      showLogo,
      consolidated,
      validationCode: params.validationCode,
      filename: params.filename,
      emittedAt: params.emittedAt,
      emissionParams: {
        dateFrom: dateFrom || undefined,
        dateTo: dateTo || undefined,
        statusFilter,
        categoryFilter: categoryFilter !== 'todas' ? categoryFilter : undefined,
        visibleColumns: selectedCols,
        themeId,
      },
    });
    if (onRecordEmission) {
      onRecordEmission(rec);
    } else if (onUpdateState) {
      onUpdateState(
        (prev) => ({
          ...prev,
          reportEmissionHistory: [rec, ...(prev.reportEmissionHistory || [])].slice(0, 250),
        }),
        `Emitiu ${rec.reportTitle} (${rec.format.toUpperCase()} · ${rec.validationCode})`,
      );
    }
  };

  const handleEmit = async (action: 'preview' | 'download_pdf' | 'print' | 'share' | 'xlsx' | 'csv') => {
    setBusyAction(action);
    try {
      const renderOpts = {
        identity: built.identity,
        orientation,
        detailLevel,
        showLogo,
        themeId,
        visibleColumns: selectedCols,
        actorName,
      };

      if (action === 'xlsx') {
        const res = buildUnifiedReportExcelBlob(built.spec, renderOpts);
        await triggerDownload(res.filename, res.blob);
        registerEmission({ format: 'xlsx', validationCode: res.validationCode, filename: res.filename, emittedAt: res.emittedAt });
        onNotify?.(`Planilha Excel gerada (${res.filename}).`, true);
        return;
      }

      if (action === 'csv') {
        const res = buildUnifiedReportCsvBlob(built.spec, renderOpts);
        await triggerDownload(res.filename, res.blob);
        registerEmission({ format: 'csv', validationCode: res.validationCode, filename: res.filename, emittedAt: res.emittedAt });
        onNotify?.(`Arquivo CSV exportado (${res.filename}).`, true);
        return;
      }

      const pdfRes = await generateUnifiedReportPdf(built.spec, renderOpts);

      if (action === 'preview' && onPreviewFile) {
        registerEmission({ format: 'pdf', validationCode: pdfRes.validationCode, filename: pdfRes.filename, emittedAt: pdfRes.emittedAt });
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
        onClose();
        return;
      }

      if (action === 'print') {
        registerEmission({ format: 'print', validationCode: pdfRes.validationCode, filename: pdfRes.filename, emittedAt: pdfRes.emittedAt });
        const ok = printPdfBlobDirectly(pdfRes.blob);
        if (ok) {
          onNotify?.('Documento PDF preparado para impressão.', true);
        } else {
          await triggerDownload(pdfRes.filename, pdfRes.blob);
          onNotify?.('PDF baixado para impressão no visualizador do sistema.', true);
        }
        return;
      }

      if (action === 'share') {
        registerEmission({ format: 'pdf', validationCode: pdfRes.validationCode, filename: pdfRes.filename, emittedAt: pdfRes.emittedAt });
        const outcome = await shareGeneratedReport({
          blob: pdfRes.blob,
          filename: pdfRes.filename,
          title: built.spec.title,
          companyName: built.identity.razaoSocial,
          periodLabel: built.spec.periodLabel,
          validationCode: pdfRes.validationCode,
        });
        if (outcome === 'shared_file') {
          onNotify?.('Relatório PDF compartilhado com sucesso.', true);
        } else if (outcome === 'copied_summary') {
          onNotify?.('Resumo copiado para envio. Baixe o PDF para anexar o documento.', true);
        } else {
          await triggerDownload(pdfRes.filename, pdfRes.blob);
          onNotify?.('Relatório PDF baixado para compartilhamento.', true);
        }
        return;
      }

      // download_pdf
      await triggerDownload(pdfRes.filename, pdfRes.blob);
      registerEmission({ format: 'pdf', validationCode: pdfRes.validationCode, filename: pdfRes.filename, emittedAt: pdfRes.emittedAt });
      onNotify?.(`Relatório PDF baixado (${pdfRes.filename}).`, true);
    } catch {
      onNotify?.('Não foi possível emitir o relatório. Tente novamente.');
    } finally {
      setBusyAction(null);
    }
  };

  const isFinancialBillReport =
    catalogItem.key === 'fin_contas_receber' || catalogItem.key === 'fin_contas_pagar';

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={catalogItem.title}
      maxWidthClass="max-w-3xl"
    >
      <div data-testid="unified-report-modal" className="space-y-4">
        {/* Dynamic Company Identity Preview Header */}
        <div
          data-testid="unified-report-identity-banner"
          className="rounded-xl border border-[#D8E1EE] dark:border-[#243756] bg-[#F8FAFC] dark:bg-[#0A1424] p-3.5 space-y-1"
        >
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
            <span className="inline-flex items-center gap-1.5 font-extrabold text-[#0B1F40] dark:text-[#F1F3F8]">
              <Building2 className="h-3.5 w-3.5 text-[#C9A23A]" />
              Cabeçalho e Rodapé: {built.identity.razaoSocial}
            </span>
            <span className="text-[11px] font-semibold text-[#4B5A73] dark:text-[#9DB2CE]">
              {REPORT_CATEGORY_META[catalogItem.category].shortLabel} · {totalRowCount} registro(s)
            </span>
          </div>
          <p className="text-[11px] text-[#4B5A73] dark:text-[#9DB2CE]">
            {[
              built.identity.cnpj ? `CNPJ/CPF: ${built.identity.cnpj}` : '',
              built.identity.telefone,
              built.identity.email,
            ]
              .filter(Boolean)
              .join(' · ') || 'Identificação institucional automática no padrão A4.'}
          </p>
          {built.identity.officeAttribution && built.identity.context === 'escritorio_em_nome_cliente' && (
            <p className="text-[11px] font-medium text-[#0D7B7B] dark:text-[#5EEAD4]">
              {built.identity.officeAttribution.summaryLine}
            </p>
          )}
        </div>

        {/* Scope & Company Selection (only in Office when authorized) */}
        {allowCompanySwitch && context !== 'area_cliente' && (
          <div className="grid grid-cols-1 sm:grid-cols-12 gap-3">
            {catalogItem.supportsConsolidated && (
              <div className="sm:col-span-5 text-xs font-bold text-[#0B1F40] dark:text-[#F1F3F8]">
                Abrangência da Emissão
                <div
                  role="group"
                  aria-label="Abrangência do relatório"
                  className="mt-1.5 grid grid-cols-2 rounded-xl border border-[#D8E0EC] dark:border-[#243756] bg-[#F4F6FA] dark:bg-[#0A1424] p-0.5"
                >
                  <button
                    type="button"
                    aria-pressed={!consolidated}
                    onClick={() => {
                      setConsolidated(false);
                      if (!selectedClientId && state.c[0]) setSelectedClientId(state.c[0].id);
                    }}
                    className={`rounded-lg py-1.5 text-xs font-bold cursor-pointer transition ${
                      !consolidated
                        ? 'bg-[#0B1F40] dark:bg-[#D4A437] text-white dark:text-[#1A1305]'
                        : 'text-[#4B5A73] dark:text-[#B3BFD3]'
                    }`}
                  >
                    Individual
                  </button>
                  <button
                    type="button"
                    aria-pressed={consolidated}
                    onClick={() => setConsolidated(true)}
                    className={`rounded-lg py-1.5 text-xs font-bold cursor-pointer transition ${
                      consolidated
                        ? 'bg-[#0B1F40] dark:bg-[#D4A437] text-white dark:text-[#1A1305]'
                        : 'text-[#4B5A73] dark:text-[#B3BFD3]'
                    }`}
                  >
                    Consolidado
                  </button>
                </div>
              </div>
            )}

            {!consolidated && (
              <label
                className={`${catalogItem.supportsConsolidated ? 'sm:col-span-7' : 'sm:col-span-12'} text-xs font-bold text-[#0B1F40] dark:text-[#F1F3F8]`}
              >
                Empresa Titular do Relatório
                <select
                  data-testid="unified-report-company-select"
                  value={selectedClientId}
                  onChange={(e) => setSelectedClientId(e.target.value)}
                  className="mt-1.5 w-full rounded-xl border border-[#D8E0EC] dark:border-[#243756] bg-[#F8FAFC] dark:bg-[#0A1424] px-3 py-2 text-sm font-semibold text-[#0B1F40] dark:text-[#F1F3F8]"
                >
                  {state.c.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.nome}
                      {c.doc ? ` · ${c.doc}` : ''}
                    </option>
                  ))}
                </select>
              </label>
            )}
          </div>
        )}

        {/* Format, Orientation, Logo & Theme Options */}
        <div className="grid grid-cols-1 sm:grid-cols-12 gap-3">
          <div className="sm:col-span-4 text-xs font-bold text-[#0B1F40] dark:text-[#F1F3F8]">
            Nível de Detalhe
            <div
              role="group"
              aria-label="Nível de detalhe do PDF"
              className="mt-1.5 grid grid-cols-2 rounded-xl border border-[#D8E0EC] dark:border-[#243756] bg-[#F4F6FA] dark:bg-[#0A1424] p-0.5"
            >
              <button
                type="button"
                data-testid="unified-detail-completo"
                aria-pressed={detailLevel === 'completo'}
                onClick={() => setDetailLevel('completo')}
                className={`rounded-lg py-1.5 text-xs font-bold cursor-pointer transition ${
                  detailLevel === 'completo'
                    ? 'bg-[#0B1F40] dark:bg-[#D4A437] text-white dark:text-[#1A1305]'
                    : 'text-[#4B5A73] dark:text-[#B3BFD3]'
                }`}
              >
                Completo
              </button>
              <button
                type="button"
                data-testid="unified-detail-resumido"
                aria-pressed={detailLevel === 'resumido'}
                onClick={() => setDetailLevel('resumido')}
                className={`rounded-lg py-1.5 text-xs font-bold cursor-pointer transition ${
                  detailLevel === 'resumido'
                    ? 'bg-[#0B1F40] dark:bg-[#D4A437] text-white dark:text-[#1A1305]'
                    : 'text-[#4B5A73] dark:text-[#B3BFD3]'
                }`}
              >
                Resumido
              </button>
            </div>
          </div>

          <div className="sm:col-span-4 text-xs font-bold text-[#0B1F40] dark:text-[#F1F3F8]">
            Orientação A4
            <div
              role="group"
              aria-label="Orientação da página A4"
              className="mt-1.5 grid grid-cols-2 rounded-xl border border-[#D8E0EC] dark:border-[#243756] bg-[#F4F6FA] dark:bg-[#0A1424] p-0.5"
            >
              <button
                type="button"
                data-testid="unified-orient-portrait"
                aria-pressed={orientation === 'portrait'}
                onClick={() => setOrientation('portrait')}
                className={`rounded-lg py-1.5 text-xs font-bold cursor-pointer transition ${
                  orientation === 'portrait'
                    ? 'bg-[#0B1F40] dark:bg-[#D4A437] text-white dark:text-[#1A1305]'
                    : 'text-[#4B5A73] dark:text-[#B3BFD3]'
                }`}
              >
                Retrato
              </button>
              <button
                type="button"
                data-testid="unified-orient-landscape"
                aria-pressed={orientation === 'landscape'}
                onClick={() => setOrientation('landscape')}
                className={`rounded-lg py-1.5 text-xs font-bold cursor-pointer transition ${
                  orientation === 'landscape'
                    ? 'bg-[#0B1F40] dark:bg-[#D4A437] text-white dark:text-[#1A1305]'
                    : 'text-[#4B5A73] dark:text-[#B3BFD3]'
                }`}
              >
                Paisagem
              </button>
            </div>
          </div>

          <div className="sm:col-span-4 text-xs font-bold text-[#0B1F40] dark:text-[#F1F3F8]">
            Estilo Visual
            <div className="mt-1.5">
              <DocumentThemeSelect
                value={themeId}
                onChange={setThemeId}
                ariaLabel="Tema visual do documento PDF"
                compact
              />
            </div>
          </div>
        </div>

        {/* Period & Status Filters */}
        <div className="space-y-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-xs font-bold text-[#0B1F40] dark:text-[#F1F3F8]">
              Período de Referência
            </span>
            {allowLogoToggle && (
              <button
                type="button"
                role="checkbox"
                aria-checked={showLogo}
                data-testid="unified-toggle-logo"
                onClick={() => setShowLogo((v) => !v)}
                className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#0B1F40] dark:text-[#F1F3F8] cursor-pointer"
              >
                {showLogo ? (
                  <CheckSquare className="h-4 w-4 text-[#0E7A54] dark:text-[#34D399]" />
                ) : (
                  <Square className="h-4 w-4 text-[#8FA0B8]" />
                )}
                Exibir logotipo da empresa
              </button>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            {PERIOD_PRESETS.map((p) => (
              <button
                key={p.id}
                type="button"
                onClick={() => handlePresetChange(p.id)}
                className={`px-2.5 py-1 rounded-lg text-xs font-bold transition cursor-pointer whitespace-nowrap ${
                  periodPreset === p.id
                    ? 'bg-[#0B1F40] dark:bg-[#D4A437] text-white dark:text-[#1A1305]'
                    : 'bg-[#F1F5F8] dark:bg-[#11263C] text-[#4B5A73] dark:text-[#B3BFD3] hover:text-[#0B1F40] dark:hover:text-white'
                }`}
              >
                {p.label}
              </button>
            ))}

            {isFinancialBillReport && (
              <select
                aria-label="Filtrar por situação"
                value={statusFilter}
                onChange={(e) => setStatusFilter(e.target.value)}
                className="rounded-lg border border-[#D8E0EC] dark:border-[#243756] bg-[#F8FAFC] dark:bg-[#0A1424] px-2.5 py-1 text-xs font-semibold text-[#0B1F40] dark:text-[#F1F3F8]"
              >
                <option value="todos">Todas as situações</option>
                <option value="aberto">Em aberto</option>
                <option value="vencido">Vencidos</option>
                <option value="quitado">Quitados</option>
              </select>
            )}

            {filterOptions.categories.length > 0 && (
              <select
                aria-label="Filtrar por categoria"
                data-testid="unified-report-category-filter"
                value={categoryFilter}
                onChange={(e) => setCategoryFilter(e.target.value)}
                className="rounded-lg border border-[#D8E0EC] dark:border-[#243756] bg-[#F8FAFC] dark:bg-[#0A1424] px-2.5 py-1 text-xs font-semibold text-[#0B1F40] dark:text-[#F1F3F8] max-w-[190px]"
              >
                <option value="todas">Todas as categorias</option>
                {filterOptions.categories.map((cat) => (
                  <option key={cat} value={cat}>
                    {cat}
                  </option>
                ))}
              </select>
            )}

            {filterOptions.responsibles.length > 0 && (
              <select
                aria-label="Filtrar por responsável"
                data-testid="unified-report-responsible-filter"
                value={responsibleFilter}
                onChange={(e) => setResponsibleFilter(e.target.value)}
                className="rounded-lg border border-[#D8E0EC] dark:border-[#243756] bg-[#F8FAFC] dark:bg-[#0A1424] px-2.5 py-1 text-xs font-semibold text-[#0B1F40] dark:text-[#F1F3F8] max-w-[190px]"
              >
                <option value="todos">Todos os responsáveis</option>
                {filterOptions.responsibles.map((resp) => (
                  <option key={resp} value={resp}>
                    {resp}
                  </option>
                ))}
              </select>
            )}
          </div>

          {periodPreset === 'custom' && (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
              <label className="text-xs font-semibold text-[#4B5A73] dark:text-[#B3BFD3]">
                Data inicial
                <input
                  type="date"
                  value={dateFrom}
                  onChange={(e) => setDateFrom(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-[#D8E0EC] dark:border-[#243756] bg-[#F8FAFC] dark:bg-[#0A1424] px-3 py-1.5 text-sm"
                />
              </label>
              <label className="text-xs font-semibold text-[#4B5A73] dark:text-[#B3BFD3]">
                Data final
                <input
                  type="date"
                  value={dateTo}
                  onChange={(e) => setDateTo(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-[#D8E0EC] dark:border-[#243756] bg-[#F8FAFC] dark:bg-[#0A1424] px-3 py-1.5 text-sm"
                />
              </label>
            </div>
          )}
        </div>

        {/* Optional Fields / Columns Selector */}
        {catalogItem.availableColumns.length > 2 && (
          <div className="space-y-1.5">
            <div className="text-xs font-bold text-[#0B1F40] dark:text-[#F1F3F8]">
              Campos / Colunas Incluídos no Relatório
            </div>
            <div className="flex flex-wrap gap-1.5">
              {catalogItem.availableColumns.map((col) => {
                const checked = selectedCols.includes(col.key);
                return (
                  <button
                    key={col.key}
                    type="button"
                    role="checkbox"
                    aria-checked={checked}
                    onClick={() => toggleColumn(col.key)}
                    className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border text-xs font-semibold transition cursor-pointer whitespace-nowrap ${
                      checked
                        ? 'border-[#0E7A54]/45 bg-[#ECFDF5]/70 dark:bg-[#0B2A22]/55 text-[#0B1F40] dark:text-[#F1F3F8]'
                        : 'border-[#E0E4EC] dark:border-[#22314D] bg-white dark:bg-[#111F36] text-[#4B5A73] dark:text-[#9DB2CE]'
                    }`}
                  >
                    {checked ? (
                      <CheckSquare className="h-3.5 w-3.5 text-[#0E7A54] dark:text-[#34D399]" />
                    ) : (
                      <Square className="h-3.5 w-3.5 text-[#8FA0B8]" />
                    )}
                    {col.header}
                  </button>
                );
              })}
            </div>
          </div>
        )}

        {/* Live KPI Preview */}
        {built.spec.kpis && built.spec.kpis.length > 0 && (
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 pt-1">
            {built.spec.kpis.slice(0, 4).map((kpi) => (
              <div
                key={kpi.label}
                className="rounded-lg border border-[#E0E4EC] dark:border-[#22314D] bg-white dark:bg-[#111F36] p-2.5"
              >
                <div className="text-[11px] text-[#4B5A73] dark:text-[#9DB2CE] truncate">
                  {kpi.label}
                </div>
                <div className="mt-0.5 font-mono-num text-sm font-extrabold text-[#0B1F40] dark:text-[#F1F3F8] truncate">
                  {kpi.value}
                </div>
              </div>
            ))}
          </div>
        )}

        {/* Action Buttons Bar */}
        <div className="flex flex-wrap items-center justify-between gap-2 pt-3 border-t border-[#E0E4EC] dark:border-[#22314D]">
          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              data-testid="unified-report-excel-btn"
              disabled={busyAction !== null}
              onClick={() => void handleEmit('xlsx')}
              className="inline-flex items-center gap-1.5 rounded-xl border border-[#0E7A54]/40 bg-[#ECFDF5] dark:bg-[#0B2A22] text-[#0E7A54] dark:text-[#34D399] px-3 py-2 text-xs font-bold hover:brightness-95 transition cursor-pointer whitespace-nowrap disabled:opacity-50"
            >
              <FileSpreadsheet className="h-3.5 w-3.5" />
              {busyAction === 'xlsx' ? 'Gerando...' : 'Excel (.xlsx)'}
            </button>
            <button
              type="button"
              data-testid="unified-report-csv-btn"
              disabled={busyAction !== null}
              onClick={() => void handleEmit('csv')}
              className="inline-flex items-center gap-1.5 rounded-xl border border-[#D8E0EC] dark:border-[#243756] bg-white dark:bg-[#111F36] text-[#0B1F40] dark:text-[#F1F3F8] px-3 py-2 text-xs font-bold hover:bg-[#F1F5FB] dark:hover:bg-[#17263F] transition cursor-pointer whitespace-nowrap disabled:opacity-50"
            >
              <Download className="h-3.5 w-3.5" />
              CSV
            </button>
            <button
              type="button"
              data-testid="unified-report-share-btn"
              disabled={busyAction !== null}
              onClick={() => void handleEmit('share')}
              className="inline-flex items-center gap-1.5 rounded-xl border border-[#D8E0EC] dark:border-[#243756] bg-white dark:bg-[#111F36] text-[#0B1F40] dark:text-[#F1F3F8] px-3 py-2 text-xs font-bold hover:bg-[#F1F5FB] dark:hover:bg-[#17263F] transition cursor-pointer whitespace-nowrap disabled:opacity-50"
            >
              <Share2 className="h-3.5 w-3.5" />
              Compartilhar
            </button>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              data-testid="unified-report-print-btn"
              disabled={busyAction !== null}
              onClick={() => void handleEmit('print')}
              className="inline-flex items-center gap-1.5 rounded-xl border border-[#D8E0EC] dark:border-[#243756] bg-white dark:bg-[#111F36] text-[#0B1F40] dark:text-[#F1F3F8] px-3.5 py-2 text-xs font-bold hover:bg-[#F1F5FB] dark:hover:bg-[#17263F] transition cursor-pointer whitespace-nowrap disabled:opacity-50"
            >
              <Printer className="h-3.5 w-3.5" />
              Imprimir
            </button>
            {onPreviewFile && (
              <button
                type="button"
                data-testid="unified-report-preview-btn"
                disabled={busyAction !== null}
                onClick={() => void handleEmit('preview')}
                className="inline-flex items-center gap-1.5 rounded-xl border border-[#0284C7]/40 bg-[#F0F9FF] dark:bg-[#0284C7]/15 text-[#0369A1] dark:text-[#7DD3FC] px-3.5 py-2 text-xs font-bold hover:brightness-95 transition cursor-pointer whitespace-nowrap disabled:opacity-50"
              >
                <Eye className="h-3.5 w-3.5" />
                {busyAction === 'preview' ? 'Preparando...' : 'Visualizar PDF'}
              </button>
            )}
            <button
              type="button"
              data-testid="unified-report-download-pdf-btn"
              disabled={busyAction !== null}
              onClick={() => void handleEmit('download_pdf')}
              className="inline-flex items-center gap-1.5 rounded-xl apex-btn-gold px-4 py-2 text-xs font-extrabold transition cursor-pointer whitespace-nowrap disabled:opacity-50"
            >
              <FileText className="h-3.5 w-3.5" />
              {busyAction === 'download_pdf' ? 'Gerando PDF...' : 'Baixar PDF'}
            </button>
          </div>
        </div>
      </div>
    </Modal>
  );
}
