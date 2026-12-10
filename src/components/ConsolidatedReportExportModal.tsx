import { useEffect, useMemo, useState } from 'react';
import {
  Building2,
  CheckSquare,
  Download,
  Eye,
  FileBarChart2,
  Landmark,
  Receipt,
  Square,
  TrendingUp,
} from 'lucide-react';
import { AppState, DocumentThemeId } from '../types/apex';
import { ResolvedDocumentAccountant } from '../utils/accountants';
import {
  buildCompanyConsolidatedReport,
  CashFlowTrendWindow,
} from '../utils/companyConsolidatedReport';
import { generateCompanyConsolidatedPdf } from '../utils/companyConsolidatedReportPdf';
import { brl, todayIso } from '../utils/format';
import { TAX_REGIME_SHORT_LABELS } from '../utils/regimeObligations';
import { triggerDownload } from '../utils/storage';
import { DocumentThemeSelect } from './DocumentThemeSelector';
import { PreviewTarget } from './FilePreviewModal';
import { Modal } from './Modal';

interface ConsolidatedReportExportModalProps {
  open: boolean;
  state: AppState;
  initialClientId?: string;
  docTheme: DocumentThemeId;
  accountant: ResolvedDocumentAccountant;
  onChangeDocTheme: (theme: DocumentThemeId) => void;
  onPreviewFile?: (target: PreviewTarget) => void;
  onNotify?: (msg: string, isOk?: boolean) => void;
  onClose: () => void;
}

export function ConsolidatedReportExportModal({
  open,
  state,
  initialClientId = '',
  docTheme,
  accountant,
  onChangeDocTheme,
  onPreviewFile,
  onNotify,
  onClose,
}: ConsolidatedReportExportModalProps) {
  const defaultClientId = useMemo(() => {
    if (initialClientId && state.c.some((c) => c.id === initialClientId)) {
      return initialClientId;
    }
    const external = state.c.find((c) => !c.isSelfOffice);
    return external?.id || state.c[0]?.id || '';
  }, [initialClientId, state.c]);

  const [selectedClientId, setSelectedClientId] = useState<string>(defaultClientId);
  const [windowMonths, setWindowMonths] = useState<CashFlowTrendWindow>(6);
  const [includeCashFlow, setIncludeCashFlow] = useState(true);
  const [includeFiscalObligations, setIncludeFiscalObligations] = useState(true);
  const [includeHonorarios, setIncludeHonorarios] = useState(true);
  const [busyMode, setBusyMode] = useState<'preview' | 'download' | null>(null);

  useEffect(() => {
    if (open) {
      setSelectedClientId(defaultClientId);
    }
  }, [open, defaultClientId]);

  const today = todayIso();

  const payload = useMemo(
    () =>
      buildCompanyConsolidatedReport(
        state,
        {
          clientId: selectedClientId,
          windowMonths,
          includeCashFlow,
          includeFiscalObligations,
          includeHonorarios,
        },
        today,
      ),
    [
      state,
      selectedClientId,
      windowMonths,
      includeCashFlow,
      includeFiscalObligations,
      includeHonorarios,
      today,
    ],
  );

  const hasAnySection = includeCashFlow || includeFiscalObligations || includeHonorarios;

  const handleGenerate = async (mode: 'preview' | 'download') => {
    if (!payload) {
      onNotify?.('Selecione uma empresa individual para gerar o relatório consolidado.');
      return;
    }
    if (!hasAnySection) {
      onNotify?.('Marque pelo menos uma seção para compor o PDF consolidado.');
      return;
    }
    setBusyMode(mode);
    try {
      const { blob, filename } = await generateCompanyConsolidatedPdf(
        payload,
        state.config.prest,
        accountant,
        docTheme,
      );
      if (mode === 'preview' && onPreviewFile) {
        onPreviewFile({
          mode: 'preview',
          name: filename,
          url: '',
          blob,
        });
        onClose();
      } else {
        await triggerDownload(filename, blob);
        onNotify?.(
          `PDF consolidado de ${payload.client.nome} baixado (${filename}).`,
          true,
        );
        onClose();
      }
    } catch {
      onNotify?.('Não foi possível gerar o PDF consolidado desta empresa.');
    } finally {
      setBusyMode(null);
    }
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Exportação Avançada — PDF Consolidado por Empresa"
      maxWidthClass="max-w-2xl"
    >
      <div data-testid="consolidated-export-modal" className="space-y-4">
        <p className="text-xs text-[#4B5A73] dark:text-[#B3BFD3]">
          Gera localmente um relatório executivo em PDF exclusivo da empresa selecionada, reunindo gráficos de Fluxo de Caixa, Obrigações Fiscais pendentes e resumo completo de Honorários — sem cruzar dados com outras empresas.
        </p>

        {/* Company & Period Controls */}
        <div className="grid grid-cols-1 sm:grid-cols-12 gap-3">
          <label className="sm:col-span-8 text-xs font-bold text-[#0B1F40] dark:text-[#F1F3F8]">
            Empresa selecionada (isolamento individual)
            <select
              data-testid="consolidated-export-company-select"
              value={selectedClientId}
              onChange={(e) => setSelectedClientId(e.target.value)}
              className="mt-1.5 w-full rounded-xl border border-[#D8E0EC] dark:border-[#243756] bg-[#F8FAFC] dark:bg-[#0A1424] px-3 py-2 text-sm font-semibold text-[#0B1F40] dark:text-[#F1F3F8]"
            >
              {state.c.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.nome}
                  {c.doc ? ` · ${c.doc}` : ''}
                  {` (${TAX_REGIME_SHORT_LABELS[c.regime || 'simples_nacional']})`}
                </option>
              ))}
            </select>
          </label>

          <div className="sm:col-span-4 text-xs font-bold text-[#0B1F40] dark:text-[#F1F3F8]">
            Janela dos gráficos
            <div
              role="group"
              aria-label="Janela de meses do relatório consolidado"
              className="mt-1.5 grid grid-cols-2 rounded-xl border border-[#D8E0EC] dark:border-[#243756] bg-[#F4F6FA] dark:bg-[#0A1424] p-0.5"
            >
              <button
                type="button"
                aria-pressed={windowMonths === 6}
                onClick={() => setWindowMonths(6)}
                className={`rounded-lg py-1.5 text-xs font-extrabold transition cursor-pointer ${
                  windowMonths === 6
                    ? 'bg-[#0B1F40] dark:bg-[#D4A437] text-white dark:text-[#1A1305]'
                    : 'text-[#4B5A73] dark:text-[#B3BFD3]'
                }`}
              >
                6 meses
              </button>
              <button
                type="button"
                aria-pressed={windowMonths === 12}
                onClick={() => setWindowMonths(12)}
                className={`rounded-lg py-1.5 text-xs font-extrabold transition cursor-pointer ${
                  windowMonths === 12
                    ? 'bg-[#0B1F40] dark:bg-[#D4A437] text-white dark:text-[#1A1305]'
                    : 'text-[#4B5A73] dark:text-[#B3BFD3]'
                }`}
              >
                12 meses
              </button>
            </div>
          </div>
        </div>

        {/* Section Checkboxes */}
        <div className="space-y-2">
          <div className="text-xs font-bold text-[#0B1F40] dark:text-[#F1F3F8]">
            Conteúdo incluído no PDF consolidado
          </div>
          <div className="grid grid-cols-1 gap-2">
            <button
              type="button"
              role="checkbox"
              aria-checked={includeCashFlow}
              onClick={() => setIncludeCashFlow((v) => !v)}
              className={`flex items-start gap-2.5 rounded-xl border px-3.5 py-2.5 text-left transition cursor-pointer ${
                includeCashFlow
                  ? 'border-[#0E7A54]/45 bg-[#ECFDF5]/70 dark:bg-[#0B2A22]/55'
                  : 'border-[#E0E4EC] dark:border-[#22314D] bg-white dark:bg-[#111F36]'
              }`}
            >
              {includeCashFlow ? (
                <CheckSquare className="h-4 w-4 text-[#0E7A54] dark:text-[#34D399] shrink-0 mt-0.5" />
              ) : (
                <Square className="h-4 w-4 text-[#8FA0B8] shrink-0 mt-0.5" />
              )}
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-1.5 text-xs font-extrabold text-[#0B1F40] dark:text-[#F1F3F8]">
                  <TrendingUp className="h-3.5 w-3.5 text-[#0E7A54] dark:text-[#34D399]" />
                  Fluxo de Caixa com Gráficos (Entrada × Saída e Saldo Mensal)
                </div>
                <p className="text-[11px] text-[#4B5A73] dark:text-[#B3BFD3]">
                  Gráfico comparativo de linhas, gráfico de barras de saldo líquido, tabela mensal e principais categorias.
                </p>
              </div>
            </button>

            <button
              type="button"
              role="checkbox"
              aria-checked={includeFiscalObligations}
              onClick={() => setIncludeFiscalObligations((v) => !v)}
              className={`flex items-start gap-2.5 rounded-xl border px-3.5 py-2.5 text-left transition cursor-pointer ${
                includeFiscalObligations
                  ? 'border-[#B86E00]/45 bg-[#FEFCE8]/75 dark:bg-[#231F12]/65'
                  : 'border-[#E0E4EC] dark:border-[#22314D] bg-white dark:bg-[#111F36]'
              }`}
            >
              {includeFiscalObligations ? (
                <CheckSquare className="h-4 w-4 text-[#B86E00] dark:text-[#FBBF24] shrink-0 mt-0.5" />
              ) : (
                <Square className="h-4 w-4 text-[#8FA0B8] shrink-0 mt-0.5" />
              )}
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-1.5 text-xs font-extrabold text-[#0B1F40] dark:text-[#F1F3F8]">
                  <Landmark className="h-3.5 w-3.5 text-[#B86E00] dark:text-[#FBBF24]" />
                  Obrigações Fiscais Pendentes
                </div>
                <p className="text-[11px] text-[#4B5A73] dark:text-[#B3BFD3]">
                  Impostos vencidos, a vencer, guias fiscais em aberto e rotinas pendentes exclusivas da empresa.
                </p>
              </div>
            </button>

            <button
              type="button"
              role="checkbox"
              aria-checked={includeHonorarios}
              onClick={() => setIncludeHonorarios((v) => !v)}
              className={`flex items-start gap-2.5 rounded-xl border px-3.5 py-2.5 text-left transition cursor-pointer ${
                includeHonorarios
                  ? 'border-[#1E4E8C]/45 bg-[#EFF6FF]/75 dark:bg-[#0F2442]/65'
                  : 'border-[#E0E4EC] dark:border-[#22314D] bg-white dark:bg-[#111F36]'
              }`}
            >
              {includeHonorarios ? (
                <CheckSquare className="h-4 w-4 text-[#1E4E8C] dark:text-[#60A5FA] shrink-0 mt-0.5" />
              ) : (
                <Square className="h-4 w-4 text-[#8FA0B8] shrink-0 mt-0.5" />
              )}
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-1.5 text-xs font-extrabold text-[#0B1F40] dark:text-[#F1F3F8]">
                  <Receipt className="h-3.5 w-3.5 text-[#1E4E8C] dark:text-[#60A5FA]" />
                  Resumo de Honorários da Empresa
                </div>
                <p className="text-[11px] text-[#4B5A73] dark:text-[#B3BFD3]">
                  Contratos ativos, gráfico Previsto × Pago mensal, pontualidade e relação de parcelas em aberto.
                </p>
              </div>
            </button>
          </div>
        </div>

        {/* Live Data Snapshot for Selected Company */}
        {payload && (
          <div
            data-testid="consolidated-export-live-preview"
            className="rounded-xl border border-[#D8E1EE] dark:border-[#243756] bg-[#F8FAFC] dark:bg-[#0A1424] p-3.5 space-y-2.5"
          >
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
              <span className="inline-flex items-center gap-1.5 font-extrabold text-[#0B1F40] dark:text-[#F1F3F8]">
                <Building2 className="h-3.5 w-3.5 text-[#C9A23A]" />
                Prévia dos dados consolidados · {payload.client.nome}
              </span>
              <span className="text-[11px] font-semibold text-[#4B5A73] dark:text-[#B3BFD3]">
                {payload.periodLabel}
              </span>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 text-xs">
              <div className="rounded-lg border border-[#E0E4EC] dark:border-[#22314D] bg-white dark:bg-[#111F36] p-2.5">
                <div className="text-[10.5px] font-bold uppercase tracking-wide text-[#4B5A73] dark:text-[#9DB2CE]">
                  Fluxo de Caixa ({windowMonths}m)
                </div>
                <div
                  className={`mt-0.5 font-mono-num text-sm font-extrabold ${
                    payload.cashFlow.trend.netSaldo >= 0
                      ? 'text-[#0E7A54] dark:text-[#34D399]'
                      : 'text-[#B03A2E] dark:text-[#F87171]'
                  }`}
                >
                  {brl(payload.cashFlow.trend.netSaldo)}
                </div>
                <div className="text-[10.5px] text-[#4B5A73] dark:text-[#9DB2CE] font-mono-num">
                  E: {brl(payload.cashFlow.trend.totalEntradas)} · S: {brl(payload.cashFlow.trend.totalSaidas)}
                </div>
              </div>

              <div className="rounded-lg border border-[#E0E4EC] dark:border-[#22314D] bg-white dark:bg-[#111F36] p-2.5">
                <div className="text-[10.5px] font-bold uppercase tracking-wide text-[#4B5A73] dark:text-[#9DB2CE]">
                  Obrigações Pendentes
                </div>
                <div className="mt-0.5 font-mono-num text-sm font-extrabold text-[#B86E00] dark:text-[#FBBF24]">
                  {payload.fiscal.totalPendingCount} pendência(s)
                </div>
                <div className="text-[10.5px] text-[#4B5A73] dark:text-[#9DB2CE] font-mono-num">
                  {payload.fiscal.overdueCount} vencida(s) · Est. {brl(payload.fiscal.estimatedPendingTotal)}
                </div>
              </div>

              <div className="rounded-lg border border-[#E0E4EC] dark:border-[#22314D] bg-white dark:bg-[#111F36] p-2.5">
                <div className="text-[10.5px] font-bold uppercase tracking-wide text-[#4B5A73] dark:text-[#9DB2CE]">
                  Honorários (MRR)
                </div>
                <div className="mt-0.5 font-mono-num text-sm font-extrabold text-[#0B1F40] dark:text-[#F1F3F8]">
                  {brl(payload.honorarios.mrrContratual)}
                </div>
                <div className="text-[10.5px] text-[#4B5A73] dark:text-[#9DB2CE] font-mono-num">
                  Em aberto: {brl(payload.honorarios.totalEmAberto)}
                </div>
              </div>
            </div>
          </div>
        )}

        {/* Footer Actions */}
        <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-[#E0E4EC] dark:border-[#22314D]">
          <DocumentThemeSelect
            value={docTheme}
            onChange={onChangeDocTheme}
            ariaLabel="Modelo visual do PDF consolidado"
            compact
          />

          <div className="flex flex-wrap items-center gap-2">
            {onPreviewFile && (
              <button
                type="button"
                data-testid="consolidated-export-preview-btn"
                disabled={busyMode !== null || !payload || !hasAnySection}
                onClick={() => void handleGenerate('preview')}
                className="inline-flex items-center gap-1.5 rounded-xl border border-[#D8E0EC] dark:border-[#243756] bg-white dark:bg-[#111F36] px-3.5 py-2 text-xs font-extrabold text-[#0B1F40] dark:text-[#F1F3F8] hover:bg-[#F1F5FB] dark:hover:bg-[#17263F] transition cursor-pointer disabled:opacity-50"
              >
                <Eye className="h-3.5 w-3.5" />
                {busyMode === 'preview' ? 'Gerando prévia...' : 'Visualizar PDF'}
              </button>
            )}
            <button
              type="button"
              data-testid="consolidated-export-download-btn"
              disabled={busyMode !== null || !payload || !hasAnySection}
              onClick={() => void handleGenerate('download')}
              className="inline-flex items-center gap-1.5 rounded-xl apex-btn-gold px-4 py-2 text-xs font-extrabold transition cursor-pointer disabled:opacity-50"
            >
              {busyMode === 'download' ? (
                <FileBarChart2 className="h-3.5 w-3.5 animate-pulse" />
              ) : (
                <Download className="h-3.5 w-3.5" />
              )}
              {busyMode === 'download' ? 'Gerando PDF...' : 'Baixar PDF Consolidado'}
            </button>
          </div>
        </div>
      </div>
    </Modal>
  );
}
