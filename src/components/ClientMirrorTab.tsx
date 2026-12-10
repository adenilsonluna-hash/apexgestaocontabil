import { FormEvent, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  BookOpen,
  Building2,
  CheckCircle2,
  Download,
  Eye,
  FileCheck2,
  FilePlus2,
  FileText,
  FolderOpen,
  MessageSquare,
  Printer,
  Trash2,
  Users,
} from 'lucide-react';
import { AppState, ClientAreaSubView, ClientDocRequest } from '../types/apex';
import {
  formatAccountantCredential,
  resolveDocumentAccountant,
} from '../utils/accountants';
import {
  buildClientMonthlyCashFlowSeries,
  buildCompanyMirror,
  countClientBookkeepingOutsideMonths,
  MirrorPeriod,
} from '../utils/companyMirror';
import {
  generateClientFinancialSummaryPdf,
  generateCompanyMirrorPdf,
} from '../utils/companyMirrorPdf';
import { roundCurrency } from '../utils/finance';
import { brl, formatDate, formatReference, todayIso, uid } from '../utils/format';
import { HR_CONTRACT_LABELS, HR_EMPLOYEE_STATUS_LABELS } from '../utils/hr';
import { buildPdfPreviewTarget } from '../utils/confirmDelete';
import { triggerDownload } from '../utils/storage';
import { BrandLogo } from './BrandLogo';
import { formatSloganText } from '../utils/brandMedia';
import { CashFlowLineChart } from './CashFlowLineChart';
import { ClientTaxAlertsBanner, ClientTaxRemindersPanel } from './ClientTaxRemindersPanel';
import { CompanyXrayWorkspace } from './CompanyXrayWorkspace';
import { useConfirmAction } from './ConfirmDialogContext';
import { PreviewTarget } from './FilePreviewModal';
import { Modal } from './Modal';
import { KpiCard, StatusLabel } from './StatusBadge';

interface ClientMirrorTabProps {
  state: AppState;
  canDelete: boolean;
  currentUserName?: string;
  initialClientId?: string;
  hideClientSelector?: boolean;
  onUpdateState: (updater: (prev: AppState) => AppState, auditAction?: string) => void;
  onNavigateClientArea?: (clientId?: string, subTab?: ClientAreaSubView) => void;
  onOpenClientInCrm?: (clientId: string) => void;
  onNavigateHr: () => void;
  onPreviewFile?: (target: PreviewTarget) => void;
  onNotify: (msg: string, isOk?: boolean) => void;
}

const EMP_STATUS_TONE = {
  ativo: 'success' as const,
  em_admissao: 'warning' as const,
  ferias: 'warning' as const,
  afastado: 'warning' as const,
  em_rescisao: 'danger' as const,
  desligado: 'neutral' as const,
};

const SIT_MAP = {
  dia: { tone: 'success' as const, label: 'Em dia' },
  atraso: { tone: 'danger' as const, label: 'Em atraso' },
  sem: { tone: 'warning' as const, label: 'Sem cobranças' },
  inativo: { tone: 'neutral' as const, label: 'Inativo' },
};

export function ClientMirrorTab({
  state,
  canDelete,
  currentUserName,
  initialClientId,
  hideClientSelector = false,
  onUpdateState,
  onNavigateClientArea,
  onOpenClientInCrm,
  onNavigateHr,
  onPreviewFile,
  onNotify,
}: ClientMirrorTabProps) {
  const { confirmDelete } = useConfirmAction();
  const today = todayIso();
  const [selectedClientId, setSelectedClientId] = useState<string>(
    () => initialClientId || state.c[0]?.id || '',
  );

  useEffect(() => {
    if (initialClientId) {
      setSelectedClientId(initialClientId);
    }
  }, [initialClientId]);
  const [period, setPeriod] = useState<MirrorPeriod>('mes');
  const [chartRange, setChartRange] = useState<6 | 12 | 'todos'>(6);
  const [exportingPdf, setExportingPdf] = useState(false);
  const [exportingFinancialPdf, setExportingFinancialPdf] = useState(false);

  // Solicitação de documento modal
  const [reqModalOpen, setReqModalOpen] = useState(false);
  const [reqTitulo, setReqTitulo] = useState('');
  const [reqTipoId, setReqTipoId] = useState('');
  const [reqPrazo, setReqPrazo] = useState('');
  const [reqObs, setReqObs] = useState('');

  const effectiveClientId = state.c.some((c) => c.id === selectedClientId)
    ? selectedClientId
    : state.c[0]?.id || '';

  const mirror = useMemo(
    () => (effectiveClientId ? buildCompanyMirror(state, effectiveClientId, period, today) : null),
    [state, effectiveClientId, period, today],
  );

  const monthlySeries = useMemo(
    () =>
      effectiveClientId
        ? buildClientMonthlyCashFlowSeries(
            state.bookkeepingEntries || [],
            effectiveClientId,
            chartRange,
            today,
          )
        : [],
    [state.bookkeepingEntries, effectiveClientId, chartRange, today],
  );

  const outsideWindowCount = useMemo(
    () =>
      effectiveClientId && chartRange !== 'todos'
        ? countClientBookkeepingOutsideMonths(
            state.bookkeepingEntries || [],
            effectiveClientId,
            monthlySeries.map((p) => p.month),
          )
        : 0,
    [state.bookkeepingEntries, effectiveClientId, chartRange, monthlySeries],
  );

  const seriesTotals = useMemo(() => {
    const receitas = roundCurrency(monthlySeries.reduce((sum, p) => sum + p.receitas, 0));
    const despesas = roundCurrency(monthlySeries.reduce((sum, p) => sum + p.despesas, 0));
    return {
      receitas,
      despesas,
      saldo: roundCurrency(receitas - despesas),
    };
  }, [monthlySeries]);

  if (!state.c.length || !mirror) {
    return (
      <div className="rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-white dark:bg-[#111F36] p-8 text-center text-sm text-[#4B5A73] dark:text-[#B3BFD3]">
        Cadastre um cliente em Clientes para visualizar o espelho resumido.
      </div>
    );
  }

  const docTypes = (state.tp || []).filter((t) => t.cat === 'doc');
  const sit = SIT_MAP[mirror.sitCarteira];
  const defaultAccountant = resolveDocumentAccountant(state);

  const handleGeneratePdf = async (preview = false) => {
    setExportingPdf(true);
    try {
      const { blob, filename } = await generateCompanyMirrorPdf(
        mirror,
        state.config.prest,
        today,
        defaultAccountant,
      );
      if (preview && onPreviewFile) {
        onPreviewFile(buildPdfPreviewTarget({ name: filename, blob }));
      } else {
        await triggerDownload(filename, blob);
        onNotify(`Espelho resumido de ${mirror.client.nome} gerado em PDF.`, true);
      }
    } catch {
      onNotify('Não foi possível gerar o PDF do espelho da empresa.');
    } finally {
      setExportingPdf(false);
    }
  };

  const handleExportFinancialPdf = async (preview = false) => {
    setExportingFinancialPdf(true);
    try {
      const { blob, filename } = await generateClientFinancialSummaryPdf(
        mirror,
        monthlySeries,
        state.config.prest,
        today,
        defaultAccountant,
      );
      if (preview && onPreviewFile) {
        onPreviewFile(buildPdfPreviewTarget({ name: filename, blob }));
      } else {
        await triggerDownload(filename, blob);
        onNotify(`Resumo financeiro de ${mirror.client.nome} exportado em PDF.`, true);
      }
    } catch {
      onNotify('Não foi possível gerar o PDF do resumo financeiro.');
    } finally {
      setExportingFinancialPdf(false);
    }
  };

  const handleCreateDocRequest = (e: FormEvent) => {
    e.preventDefault();
    if (!reqTitulo.trim()) {
      onNotify('Informe qual documento está sendo solicitado.');
      return;
    }
    const novo: ClientDocRequest = {
      id: uid(),
      cli: mirror.client.id,
      titulo: reqTitulo.trim(),
      tipoId: reqTipoId || undefined,
      prazo: reqPrazo || undefined,
      observacao: reqObs.trim() || undefined,
      status: 'pendente',
      criadoEm: today,
    };
    onUpdateState(
      (prev) => ({
        ...prev,
        docRequests: [novo, ...(prev.docRequests || [])],
      }),
      `Solicitou documento "${novo.titulo}" para ${mirror.client.nome}`,
    );
    setReqModalOpen(false);
    setReqTitulo('');
    setReqTipoId('');
    setReqPrazo('');
    setReqObs('');
    onNotify('Solicitação de documento registrada.', true);
  };

  const handleToggleDocRequestStatus = (req: ClientDocRequest) => {
    const nextStatus = req.status === 'pendente' ? 'recebido' : 'pendente';
    onUpdateState(
      (prev) => ({
        ...prev,
        docRequests: (prev.docRequests || []).map((r) =>
          r.id === req.id
            ? {
                ...r,
                status: nextStatus,
                recebidoEm: nextStatus === 'recebido' ? today : undefined,
              }
            : r,
        ),
      }),
      `Marcou solicitação "${req.titulo}" (${mirror.client.nome}) como ${nextStatus}`,
    );
    onNotify(
      nextStatus === 'recebido'
        ? 'Solicitação marcada como recebida.'
        : 'Solicitação reaberta como pendente.',
      true,
    );
  };

  const handleDeleteDocRequest = async (req: ClientDocRequest) => {
    const ok = await confirmDelete({
      entityLabel: 'solicitação de documento',
      itemName: req.titulo,
      details: `Cliente: ${mirror.client.nome}`,
    });
    if (!ok) return;
    onUpdateState(
      (prev) => ({
        ...prev,
        docRequests: (prev.docRequests || []).filter((r) => r.id !== req.id),
      }),
      `Removeu solicitação "${req.titulo}" de ${mirror.client.nome}`,
    );
    onNotify('Solicitação removida.', true);
  };

  return (
    <div className="space-y-5">
      {/* Selector & Mirror Actions Toolbar */}
      <div className="rounded-2xl border border-[#E0E4EC] dark:border-[#22314D] bg-white dark:bg-[#111F36] p-4 flex flex-wrap items-end justify-between gap-4">
        <div className="flex flex-wrap items-center gap-3 flex-1 min-w-[220px]">
          {!hideClientSelector && (
            <label className="block text-xs font-bold text-[#4B5A73] dark:text-[#B3BFD3] min-w-[240px] flex-1 max-w-md">
              Selecionar cliente / empresa
              <select
                value={mirror.client.id}
                onChange={(e) => setSelectedClientId(e.target.value)}
                className="mt-1 w-full rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-[#F4F6FA] dark:bg-[#0A1424] px-3 py-2 text-sm font-bold text-[#0B1F40] dark:text-[#F1F3F8]"
              >
                {state.c.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.nome}
                  </option>
                ))}
              </select>
            </label>
          )}

          <div
            role="group"
            aria-label="Período da escrituração"
            className="inline-flex rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-[#F1F3F9] dark:bg-[#17263F] p-1"
          >
            {(
              [
                ['mes', 'Mês atual'],
                ['3m', '3 meses'],
                ['todos', 'Tudo'],
              ] as const
            ).map(([id, label]) => (
              <button
                key={id}
                type="button"
                onClick={() => setPeriod(id)}
                className={`px-3 py-1.5 rounded-lg text-xs font-bold transition cursor-pointer whitespace-nowrap ${
                  period === id
                    ? 'bg-white dark:bg-[#111F36] text-[#0B1F40] dark:text-[#F1F3F8] shadow-xs'
                    : 'text-[#4B5A73] dark:text-[#B3BFD3]'
                }`}
              >
                {label}
              </button>
            ))}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 print:hidden">
          {onNavigateClientArea && (
            <button
              type="button"
              onClick={() => onNavigateClientArea(mirror.client.id, 'escrituracao')}
              className="inline-flex items-center gap-1.5 rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-[#F4F6FA] dark:bg-[#0D192D] px-3 py-2 text-xs font-bold text-[#0B1F40] dark:text-[#F1F3F8] hover:bg-[#E7ECF5] dark:hover:bg-[#17263F] transition cursor-pointer whitespace-nowrap"
            >
              <BookOpen className="h-3.5 w-3.5" />
              Escrituração diária
            </button>
          )}
          <button
            type="button"
            onClick={() => window.print()}
            className="inline-flex items-center gap-1.5 rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-[#F4F6FA] dark:bg-[#0D192D] px-3 py-2 text-xs font-bold text-[#0B1F40] dark:text-[#F1F3F8] hover:bg-[#E7ECF5] dark:hover:bg-[#17263F] transition cursor-pointer whitespace-nowrap"
          >
            <Printer className="h-3.5 w-3.5" />
            Imprimir
          </button>
          {onPreviewFile && (
            <button
              type="button"
              disabled={exportingPdf}
              onClick={() => void handleGeneratePdf(true)}
              className="inline-flex items-center gap-1.5 rounded-xl border border-[#0284C7]/40 bg-[#F0F9FF] dark:bg-[#0284C7]/15 px-3 py-2 text-xs font-bold text-[#0369A1] dark:text-[#7DD3FC] hover:brightness-95 transition cursor-pointer whitespace-nowrap disabled:opacity-60"
            >
              <Eye className="h-3.5 w-3.5" />
              Visualizar PDF
            </button>
          )}
          <button
            type="button"
            disabled={exportingPdf}
            onClick={() => void handleGeneratePdf(false)}
            className="inline-flex items-center gap-1.5 rounded-xl bg-[#0B1F40] dark:bg-[#D4A437] text-white dark:text-[#1A1305] px-4 py-2 text-xs font-bold hover:brightness-110 transition cursor-pointer whitespace-nowrap disabled:opacity-60"
          >
            <FileText className="h-3.5 w-3.5" />
            {exportingPdf ? 'Gerando PDF...' : 'Gerar Espelho Resumido (PDF)'}
          </button>
        </div>
      </div>

      {/* Raio-X Unificado da Empresa (12 dimensões + Origem Cliente vs. Escritório + Conferência + Balanço + Checklist + Histórico) */}
      <CompanyXrayWorkspace
        state={state}
        clientId={mirror.client.id}
        actorName={currentUserName || state.config.prest.contador || 'Administrador'}
        onUpdateState={onUpdateState}
        onNotify={onNotify}
      />

      {/* Header Identificação da Empresa */}
      <section className="rounded-2xl border border-[#E0E4EC] dark:border-[#22314D] bg-white dark:bg-[#111F36] p-4 flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-3 min-w-0">
          <BrandLogo
            brand={mirror.client.brand}
            companyName={mirror.client.nome}
            showText={false}
            className="h-11 w-11"
          />
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-base font-extrabold text-[#0B1F40] dark:text-[#F1F3F8] truncate">
                Espelho Resumido — {mirror.client.nome}
              </h2>
              <StatusLabel tone={sit.tone} label={sit.label} showCheck={mirror.sitCarteira === 'dia'} />
            </div>
            {formatSloganText(mirror.client.brand?.slogan, mirror.client.brand?.sloganCase) && (
              <div className="text-xs font-bold text-[#8C6A12] dark:text-[#D4A437] mt-0.5 truncate">
                {formatSloganText(mirror.client.brand?.slogan, mirror.client.brand?.sloganCase)}
              </div>
            )}
            <div className="text-xs text-[#4B5A73] dark:text-[#B3BFD3] flex flex-wrap gap-3 mt-0.5">
              <span>{mirror.client.doc || 'CNPJ/CPF não informado'}</span>
              {mirror.client.tel && <span>· {mirror.client.tel}</span>}
              {mirror.client.email && <span>· {mirror.client.email}</span>}
              <span>· Resp. técnico: {formatAccountantCredential(defaultAccountant)}</span>
            </div>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-4 text-xs font-mono-num">
          <div>
            <span className="block text-[#4B5A73] dark:text-[#B3BFD3] font-sans">Contratos ativos</span>
            <strong className="text-sm text-[#0B1F40] dark:text-[#F1F3F8]">
              {mirror.activeContractsCount} · {brl(mirror.mrrContratos)}/mês
            </strong>
          </div>
          <div>
            <span className="block text-[#4B5A73] dark:text-[#B3BFD3] font-sans">Honorários em aberto</span>
            <strong className="text-sm text-[#C9A23A]">{brl(mirror.abertoEscritorio)}</strong>
          </div>
          <div>
            <span className="block text-[#4B5A73] dark:text-[#B3BFD3] font-sans">Em atraso</span>
            <strong
              className={`text-sm ${
                mirror.atrasoEscritorio > 0
                  ? 'text-[#B03A2E] dark:text-[#F07B6E]'
                  : 'text-[#0E7A4F] dark:text-[#4CC38A]'
              }`}
            >
              {brl(mirror.atrasoEscritorio)}
            </strong>
          </div>
        </div>
      </section>

      {/* 1. Receita, Despesas e Lucro do Cliente (Escrituração Diária) */}
      <section className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-sm font-extrabold text-[#0B1F40] dark:text-[#F1F3F8]">
              Receita, despesas e lucro da empresa ({mirror.periodLabel})
            </h3>
            <p className="text-xs text-[#4B5A73] dark:text-[#B3BFD3]">
              Consolidado a partir dos lançamentos diários da Escrituração do cliente.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-3 print:hidden">
            {onNavigateClientArea && (
              <button
                type="button"
                onClick={() => onNavigateClientArea(mirror.client.id, 'escrituracao')}
                className="inline-flex items-center gap-1 text-xs font-bold text-[#8C6A12] dark:text-[#D4A437] hover:underline cursor-pointer whitespace-nowrap"
              >
                Lançar no Fluxo de Caixa
                <ArrowRight className="h-3.5 w-3.5" />
              </button>
            )}
            {onPreviewFile && (
              <button
                type="button"
                disabled={exportingFinancialPdf}
                onClick={() => void handleExportFinancialPdf(true)}
                className="inline-flex items-center gap-1.5 rounded-xl border border-[#0284C7]/40 bg-[#F0F9FF] dark:bg-[#0284C7]/15 px-3 py-1.5 text-xs font-bold text-[#0369A1] dark:text-[#7DD3FC] hover:brightness-95 transition cursor-pointer whitespace-nowrap disabled:opacity-60"
              >
                <Eye className="h-3.5 w-3.5" />
                Visualizar PDF
              </button>
            )}
            <button
              type="button"
              disabled={exportingFinancialPdf}
              onClick={() => void handleExportFinancialPdf(false)}
              className="inline-flex items-center gap-1.5 rounded-xl border border-[#0B1F40]/20 dark:border-[#D4A437]/40 bg-[#F4F6FA] dark:bg-[#0D192D] px-3 py-1.5 text-xs font-bold text-[#0B1F40] dark:text-[#F1F3F8] hover:bg-[#E7ECF5] dark:hover:bg-[#17263F] transition cursor-pointer whitespace-nowrap disabled:opacity-60"
            >
              <Download className="h-3.5 w-3.5 text-[#0E7A4F] dark:text-[#4CC38A]" />
              {exportingFinancialPdf ? 'Exportando PDF...' : 'Exportar Resumo Financeiro (PDF)'}
            </button>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
          <KpiCard
            title="Receita do cliente"
            value={brl(mirror.receita)}
            subtitle={`${mirror.bookkeepingSummary.filtered.filter((e) => e.tipo === 'entrada').length} entrada(s) em ${mirror.periodLabel}`}
            accentColor="#0E7A4F"
          />
          <KpiCard
            title="Despesas do cliente"
            value={brl(mirror.despesas)}
            subtitle={`${mirror.bookkeepingSummary.filtered.filter((e) => e.tipo === 'saida').length} saída(s) em ${mirror.periodLabel}`}
            accentColor="#B03A2E"
          />
          <KpiCard
            title="Lucro líquido"
            value={brl(mirror.lucro)}
            subtitle="Receita − Despesas"
            accentColor={mirror.lucro < 0 ? '#B03A2E' : '#0B1F40'}
          />
          <KpiCard
            title="Folha salarial ativa"
            value={brl(mirror.activePayrollTotal)}
            subtitle={`${mirror.activeEmployeesCount} ativo(s) de ${mirror.employeesCount} colaborador(es)`}
            accentColor="#C9A23A"
          />
        </div>

        {/* Lembrete automático ao contador: impostos mensais com vencimento próximo */}
        <ClientTaxAlertsBanner
          state={state}
          client={mirror.client}
          today={today}
          onUpdateState={onUpdateState}
          onNavigateGuides={
            onNavigateClientArea
              ? () => onNavigateClientArea(mirror.client.id, 'guias')
              : undefined
          }
          onNotify={onNotify}
        />

        {/* Gráfico de linha mensal (Recharts): Receitas × Despesas do cliente */}
        <div className="rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-white dark:bg-[#111F36] p-4 space-y-3 min-w-0">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h4 className="text-sm font-extrabold text-[#0B1F40] dark:text-[#F1F3F8]">
                Evolução mensal — Receitas × Despesas ({mirror.client.nome})
              </h4>
              <p className="text-xs text-[#4B5A73] dark:text-[#B3BFD3]">
                Comparativo mensal do fluxo de caixa lançado na escrituração do cliente
              </p>
            </div>
            <div
              role="group"
              aria-label="Janela do gráfico mensal do cliente"
              className="inline-flex rounded-lg border border-[#E0E4EC] dark:border-[#22314D] bg-[#F4F6FA] dark:bg-[#0D192D] p-0.5 text-xs print:hidden"
            >
              {(
                [
                  [6, '6 meses'],
                  [12, '12 meses'],
                  ['todos', 'Histórico'],
                ] as const
              ).map(([val, label]) => (
                <button
                  key={String(val)}
                  type="button"
                  onClick={() => setChartRange(val)}
                  aria-pressed={chartRange === val}
                  className={`px-2.5 py-1 rounded-md font-bold transition cursor-pointer whitespace-nowrap ${
                    chartRange === val
                      ? 'bg-white dark:bg-[#17263F] text-[#0B1F40] dark:text-[#F1F3F8] shadow-xs'
                      : 'text-[#4B5A73] dark:text-[#B3BFD3] hover:text-[#0B1F40] dark:hover:text-white'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>

          <CashFlowLineChart
            data={monthlySeries}
            periodTag={chartRange === 6 ? '6m' : chartRange === 12 ? '12m' : 'Histórico'}
            ariaLabel={`Comparativo mensal de receitas e despesas de ${mirror.client.nome}`}
            summaryLabel={
              chartRange === 6
                ? 'Resultado (6m):'
                : chartRange === 12
                  ? 'Resultado (12m):'
                  : 'Resultado acumulado:'
            }
          />

          {outsideWindowCount > 0 && (
            <div className="rounded-lg border border-[#C9A23A]/40 bg-[#FEFCE8] dark:bg-[#231F12] px-3 py-2 flex flex-wrap items-center justify-between gap-2 text-xs text-[#854D0E] dark:text-[#FCD34D]">
              <span>
                Existem <strong>{outsideWindowCount}</strong> lançamento(s) da escrituração fora da janela atual de{' '}
                {chartRange === 6 ? '6 meses' : '12 meses'}.
              </span>
              <button
                type="button"
                onClick={() => setChartRange('todos')}
                className="font-extrabold underline hover:no-underline cursor-pointer whitespace-nowrap"
              >
                Ver histórico completo
              </button>
            </div>
          )}

          {monthlySeries.length > 0 && (
            <div className="rounded-lg border border-[#E0E4EC] dark:border-[#22314D] overflow-x-auto">
              <table className="w-full text-xs border-collapse min-w-[420px]">
                <thead>
                  <tr className="bg-[#F4F6FA] dark:bg-[#0D192D] text-left font-bold uppercase tracking-wider text-[#4B5A73] dark:text-[#B3BFD3]">
                    <th className="px-3 py-2">Competência</th>
                    <th className="px-3 py-2 text-right">Receitas</th>
                    <th className="px-3 py-2 text-right">Despesas</th>
                    <th className="px-3 py-2 text-right">Resultado do mês</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E0E4EC] dark:divide-[#22314D]">
                  {monthlySeries.map((pt) => (
                    <tr key={pt.month}>
                      <td className="px-3 py-1.5 font-semibold text-[#0B1F40] dark:text-[#F1F3F8]">
                        {pt.label}
                      </td>
                      <td className="px-3 py-1.5 text-right font-mono-num text-[#0E7A4F] dark:text-[#4CC38A]">
                        {brl(pt.receitas)}
                      </td>
                      <td className="px-3 py-1.5 text-right font-mono-num text-[#B03A2E] dark:text-[#F07B6E]">
                        {brl(pt.despesas)}
                      </td>
                      <td
                        className={`px-3 py-1.5 text-right font-mono-num font-bold ${
                          pt.saldo < 0
                            ? 'text-[#B03A2E] dark:text-[#F07B6E]'
                            : pt.saldo > 0
                              ? 'text-[#0E7A4F] dark:text-[#4CC38A]'
                              : 'text-[#4B5A73] dark:text-[#B3BFD3]'
                        }`}
                      >
                        {brl(pt.saldo)}
                      </td>
                    </tr>
                  ))}
                </tbody>
                <tfoot>
                  <tr className="border-t border-[#E0E4EC] dark:border-[#22314D] bg-[#F4F6FA] dark:bg-[#0D192D] font-extrabold">
                    <td className="px-3 py-2 text-[#0B1F40] dark:text-[#F1F3F8]">
                      Total ({monthlySeries.length} {monthlySeries.length === 1 ? 'mês' : 'meses'})
                    </td>
                    <td className="px-3 py-2 text-right font-mono-num text-[#0E7A4F] dark:text-[#4CC38A]">
                      {brl(seriesTotals.receitas)}
                    </td>
                    <td className="px-3 py-2 text-right font-mono-num text-[#B03A2E] dark:text-[#F07B6E]">
                      {brl(seriesTotals.despesas)}
                    </td>
                    <td
                      className={`px-3 py-2 text-right font-mono-num ${
                        seriesTotals.saldo < 0
                          ? 'text-[#B03A2E] dark:text-[#F07B6E]'
                          : 'text-[#0E7A4F] dark:text-[#4CC38A]'
                      }`}
                    >
                      {brl(seriesTotals.saldo)}
                    </td>
                  </tr>
                </tfoot>
              </table>
            </div>
          )}
        </div>
      </section>

      {/* Agenda e Lembretes de Impostos Mensais (DAS, PIS/COFINS, FGTS, INSS, ISS) */}
      <ClientTaxRemindersPanel
        state={state}
        client={mirror.client}
        today={today}
        canDelete={canDelete}
        onUpdateState={onUpdateState}
        onNotify={onNotify}
      />

      {/* 2. Guias a Vencer & Guias Vencidas */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <section className="rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-white dark:bg-[#111F36] p-4 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <AlertTriangle className="h-4 w-4 text-[#B03A2E] dark:text-[#F07B6E]" />
              <h3 className="text-sm font-extrabold text-[#0B1F40] dark:text-[#F1F3F8]">
                Guias vencidas ({mirror.guidesVencidas.length})
              </h3>
            </div>
            <span className="font-mono-num text-sm font-extrabold text-[#B03A2E] dark:text-[#F07B6E]">
              {brl(mirror.guidesVencidasTotal)}
            </span>
          </div>

          {mirror.guidesVencidas.length > 0 ? (
            <div className="divide-y divide-[#E0E4EC] dark:divide-[#22314D]">
              {mirror.guidesVencidas.map((g) => (
                <div key={g.id} className="py-2 flex items-center justify-between gap-2 text-sm">
                  <div className="min-w-0">
                    <div className="font-semibold truncate">{g.nome}</div>
                    <div className="text-xs text-[#4B5A73] dark:text-[#B3BFD3] font-mono-num">
                      {state.tp.find((t) => t.id === g.tp)?.nome || 'Guia'} · Comp.{' '}
                      {formatReference(g.ref)} · Venc. {formatDate(g.venc)}
                    </div>
                  </div>
                  <div className="text-right shrink-0">
                    <div className="font-bold font-mono-num text-[#B03A2E] dark:text-[#F07B6E]">
                      {g.valor ? brl(g.valor) : '—'}
                    </div>
                    <StatusLabel tone="danger" label="Vencida" />
                  </div>
                </div>
              ))}
            </div>
          ) : (
            <p className="py-4 text-center text-xs text-[#4B5A73] dark:text-[#B3BFD3]">
              Nenhuma guia vencida para esta empresa.
            </p>
          )}
        </section>

        <section className="rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-white dark:bg-[#111F36] p-4 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <CheckCircle2 className="h-4 w-4 text-[#B86E00] dark:text-[#FBBF24]" />
              <h3 className="text-sm font-extrabold text-[#0B1F40] dark:text-[#F1F3F8]">
                Guias a vencer ({mirror.guidesAVencer.length})
              </h3>
            </div>
            <div className="flex items-center gap-3">
              <span className="font-mono-num text-sm font-extrabold text-[#0B1F40] dark:text-[#F1F3F8]">
                {brl(mirror.guidesAVencerTotal)}
              </span>
              {onNavigateClientArea && (
                <button
                  type="button"
                  onClick={() => onNavigateClientArea(mirror.client.id, 'guias')}
                  className="text-xs font-bold text-[#8C6A12] dark:text-[#D4A437] hover:underline cursor-pointer print:hidden"
                >
                  Gerenciar guias
                </button>
              )}
            </div>
          </div>

          {mirror.guidesAVencer.length > 0 ? (
            <div className="divide-y divide-[#E0E4EC] dark:divide-[#22314D]">
              {mirror.guidesAVencer.map((g) => (
                <div key={g.id} className="py-2 flex items-center justify-between gap-2 text-sm">
                  <div className="min-w-0">
                    <div className="font-semibold truncate">{g.nome}</div>
                    <div className="text-xs text-[#4B5A73] dark:text-[#B3BFD3] font-mono-num">
                      {state.tp.find((t) => t.id === g.tp)?.nome || 'Guia'} · Comp.{' '}
                      {formatReference(g.ref)} · Venc. {formatDate(g.venc)}
                    </div>
                  </div>
                  <div className="text-right shrink-0">
                    <div className="font-bold font-mono-num">{g.valor ? brl(g.valor) : '—'}</div>
                    <StatusLabel tone="warning" label="A vencer" />
                  </div>
                </div>
              ))}
            </div>
          ) : (
            <p className="py-4 text-center text-xs text-[#4B5A73] dark:text-[#B3BFD3]">
              Nenhuma guia a vencer cadastrada. Pagas: {mirror.guidesPagasCount} ({brl(mirror.guidesPagasTotal)}).
            </p>
          )}
        </section>
      </div>

      {/* 3. Solicitação de Documentos & Documentos Recebidos */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <section className="rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-white dark:bg-[#111F36] p-4 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <FilePlus2 className="h-4 w-4 text-[#8C6A12] dark:text-[#D4A437]" />
              <h3 className="text-sm font-extrabold text-[#0B1F40] dark:text-[#F1F3F8]">
                Solicitação de documentos ({mirror.pendingDocRequestsCount} pendente(s))
              </h3>
            </div>
            <button
              type="button"
              onClick={() => {
                setReqTitulo('');
                setReqTipoId(docTypes[0]?.id || '');
                setReqPrazo('');
                setReqObs('');
                setReqModalOpen(true);
              }}
              className="inline-flex items-center gap-1 rounded-xl bg-[#0B1F40] dark:bg-[#D4A437] text-white dark:text-[#1A1305] px-3 py-1.5 text-xs font-bold cursor-pointer print:hidden whitespace-nowrap"
            >
              + Solicitar documento
            </button>
          </div>

          {mirror.explicitDocRequests.length > 0 ? (
            <div className="divide-y divide-[#E0E4EC] dark:divide-[#22314D]">
              {mirror.explicitDocRequests.map((req) => (
                <div key={req.id} className="py-2.5 flex flex-wrap items-center justify-between gap-2 text-sm">
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-semibold text-[#0B1F40] dark:text-[#F1F3F8]">
                        {req.titulo}
                      </span>
                      <StatusLabel
                        tone={req.status === 'recebido' ? 'success' : 'warning'}
                        label={req.status === 'recebido' ? 'Recebido' : 'Solicitado'}
                        showCheck={req.status === 'recebido'}
                      />
                    </div>
                    <div className="text-xs text-[#4B5A73] dark:text-[#B3BFD3] mt-0.5">
                      Pedido em {formatDate(req.criadoEm)}
                      {req.prazo ? ` · Prazo: ${formatDate(req.prazo)}` : ''}
                      {req.observacao ? ` · ${req.observacao}` : ''}
                    </div>
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0 print:hidden">
                    <button
                      type="button"
                      onClick={() => handleToggleDocRequestStatus(req)}
                      className="rounded-lg border border-[#E0E4EC] dark:border-[#22314D] px-2.5 py-1 text-xs font-bold hover:bg-[#F1F3F9] dark:hover:bg-[#17263F] cursor-pointer whitespace-nowrap"
                    >
                      {req.status === 'pendente' ? 'Marcar recebido' : 'Reabrir'}
                    </button>
                    {canDelete && (
                      <button
                        type="button"
                        onClick={() => handleDeleteDocRequest(req)}
                        aria-label={`Remover solicitação ${req.titulo}`}
                        className="p-1.5 rounded-lg text-[#B03A2E] dark:text-[#F07B6E] hover:bg-[#FEF2F2] dark:hover:bg-[#2A1B22] cursor-pointer"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    )}
                  </div>
                </div>
              ))}
            </div>
          ) : (
            <p className="py-3 text-xs text-[#4B5A73] dark:text-[#B3BFD3]">
              Nenhuma solicitação avulsa criada para esta empresa.
            </p>
          )}

          {mirror.missingDocTypes.length > 0 && (
            <div className="pt-2 border-t border-[#E0E4EC] dark:border-[#22314D] text-xs">
              <span className="font-bold text-[#4B5A73] dark:text-[#B3BFD3]">
                Tipos obrigatórios pendentes no dossiê:{' '}
              </span>
              <span className="text-[#0B1F40] dark:text-[#F1F3F8]">
                {mirror.missingDocTypes.map((t) => t.nome).join(', ')}
              </span>
            </div>
          )}
        </section>

        <section className="rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-white dark:bg-[#111F36] p-4 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <FileCheck2 className="h-4 w-4 text-[#0E7A4F] dark:text-[#4CC38A]" />
              <h3 className="text-sm font-extrabold text-[#0B1F40] dark:text-[#F1F3F8]">
                Documentos recebidos ({mirror.receivedDocs.length + mirror.pendingPortalUploads.length})
              </h3>
            </div>
            {onNavigateClientArea && (
              <button
                type="button"
                onClick={() => onNavigateClientArea(mirror.client.id, 'docs')}
                className="inline-flex items-center gap-1 text-xs font-bold text-[#8C6A12] dark:text-[#D4A437] hover:underline cursor-pointer print:hidden whitespace-nowrap"
              >
                <FolderOpen className="h-3.5 w-3.5" />
                Abrir dossiê
              </button>
            )}
          </div>

          {mirror.receivedDocs.length > 0 || mirror.pendingPortalUploads.length > 0 ? (
            <div className="divide-y divide-[#E0E4EC] dark:divide-[#22314D]">
              {mirror.pendingPortalUploads.map((up) => (
                <div key={up.id} className="py-2 flex items-center justify-between gap-2 text-sm">
                  <div className="min-w-0">
                    <div className="font-semibold truncate">{up.n}</div>
                    <div className="text-xs text-[#4B5A73] dark:text-[#B3BFD3]">
                      {state.tp.find((t) => t.id === up.tp)?.nome || 'Outros'} · {formatDate(up.dt)}
                    </div>
                  </div>
                  <StatusLabel tone="warning" label="Portal pendente" />
                </div>
              ))}
              {mirror.receivedDocs.map((doc) => (
                <div key={doc.id} className="py-2 flex items-center justify-between gap-2 text-sm">
                  <div className="min-w-0">
                    <div className="font-semibold truncate">{doc.nome}</div>
                    <div className="text-xs text-[#4B5A73] dark:text-[#B3BFD3]">
                      {state.tp.find((t) => t.id === doc.tp)?.nome || 'Documento'} · {formatDate(doc.data)}
                    </div>
                  </div>
                  <StatusLabel tone="success" label="Recebido" showCheck />
                </div>
              ))}
            </div>
          ) : (
            <p className="py-4 text-center text-xs text-[#4B5A73] dark:text-[#B3BFD3]">
              Nenhum documento recebido arquivado para este cliente até o momento.
            </p>
          )}
        </section>
      </div>

      {/* Atendimento centralizado no CRM APEX (chat individual por empresa removido) */}
      <section
        className="rounded-xl border border-[#1E4366]/35 dark:border-[#1E4366] apex-crm-card px-4 py-3.5 flex flex-wrap items-center justify-between gap-3 text-[#EFF6FF] print:hidden"
        data-testid="mirror-unified-crm-banner"
      >
        <div className="flex items-center gap-3 min-w-0">
          <div className="h-9 w-9 rounded-lg bg-gradient-to-br from-[#1D4ED8]/35 to-[#10B981]/30 border border-[#34D399]/35 flex items-center justify-center shrink-0">
            <MessageSquare className="h-4 w-4 text-[#6EE7B7]" />
          </div>
          <div className="min-w-0">
            <h3 className="text-sm font-extrabold text-[#F0F9FF] truncate">
              Atendimento unificado no CRM APEX
            </h3>
            <p className="text-xs text-[#9AB8D3]">
              Todas as conversas, histórico de IA e disparos agendados para {mirror.client.nome} são centralizados no CRM APEX.
            </p>
          </div>
        </div>
        {onOpenClientInCrm && (
          <button
            type="button"
            onClick={() => onOpenClientInCrm(mirror.client.id)}
            data-testid="mirror-open-crm-btn"
            className="apex-btn-primary inline-flex items-center gap-1.5 rounded-lg px-3.5 py-2 text-xs font-bold cursor-pointer whitespace-nowrap shrink-0"
          >
            <MessageSquare className="h-3.5 w-3.5" />
            <span>Atender no CRM APEX</span>
            <ArrowRight className="h-3.5 w-3.5" />
          </button>
        )}
      </section>

      {/* 4. Quantos Funcionários & Salários por Nome */}
      <section className="rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-white dark:bg-[#111F36] overflow-hidden">
        <div className="px-4 py-3.5 border-b border-[#E0E4EC] dark:border-[#22314D] flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <Users className="h-4 w-4 text-[#0B1F40] dark:text-[#D4A437]" />
            <div>
              <h3 className="text-sm font-extrabold text-[#0B1F40] dark:text-[#F1F3F8]">
                Funcionários e salários por nome ({mirror.employeesCount} no quadro)
              </h3>
              <p className="text-xs text-[#4B5A73] dark:text-[#B3BFD3]">
                {mirror.activeEmployeesCount} ativo(s) · {mirror.onboardingCount} em admissão ·{' '}
                {mirror.terminatingCount} em rescisão · {mirror.dismissedCount} desligado(s)
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <div className="text-right font-mono-num">
              <span className="block text-[11px] font-sans font-bold text-[#4B5A73] dark:text-[#B3BFD3]">
                Total folha ativa
              </span>
              <span className="text-sm font-extrabold text-[#0E7A4F] dark:text-[#4CC38A]">
                {brl(mirror.activePayrollTotal)}
              </span>
            </div>
            <button
              type="button"
              onClick={onNavigateHr}
              className="rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-[#F4F6FA] dark:bg-[#0D192D] px-3 py-1.5 text-xs font-bold text-[#0B1F40] dark:text-[#F1F3F8] hover:bg-[#E7ECF5] dark:hover:bg-[#17263F] cursor-pointer print:hidden whitespace-nowrap"
            >
              Gerenciar Pessoal
            </button>
          </div>
        </div>

        <div className="overflow-x-auto">
          {mirror.employeesByName.length > 0 ? (
            <table className="w-full text-sm border-collapse min-w-[660px]">
              <thead>
                <tr className="bg-[#F1F3F9] dark:bg-[#17263F] text-left text-xs font-bold uppercase tracking-wider text-[#4B5A73] dark:text-[#B3BFD3]">
                  <th className="px-4 py-2.5">Nome do funcionário</th>
                  <th className="px-4 py-2.5">Cargo / Contrato</th>
                  <th className="px-4 py-2.5">Admissão</th>
                  <th className="px-4 py-2.5">Situação</th>
                  <th className="px-4 py-2.5 text-right">Salário (R$)</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E0E4EC] dark:divide-[#22314D]">
                {mirror.employeesByName.map((emp) => (
                  <tr key={emp.id} className="hover:bg-[#F1F3F9]/50 dark:hover:bg-[#17263F]/50">
                    <td className="px-4 py-2.5">
                      <div className="font-bold text-[#0B1F40] dark:text-[#F1F3F8]">{emp.nome}</div>
                      <div className="text-xs font-mono-num text-[#4B5A73] dark:text-[#B3BFD3]">
                        CPF {emp.cpf}
                      </div>
                    </td>
                    <td className="px-4 py-2.5">
                      <div className="font-medium">{emp.cargo}</div>
                      <div className="text-xs text-[#4B5A73] dark:text-[#B3BFD3]">
                        {HR_CONTRACT_LABELS[emp.tipoContrato]}
                        {emp.departamento ? ` · ${emp.departamento}` : ''}
                      </div>
                    </td>
                    <td className="px-4 py-2.5 font-mono-num whitespace-nowrap">
                      {formatDate(emp.dataAdmissao)}
                    </td>
                    <td className="px-4 py-2.5 whitespace-nowrap">
                      <StatusLabel
                        tone={EMP_STATUS_TONE[emp.status]}
                        label={HR_EMPLOYEE_STATUS_LABELS[emp.status]}
                        showCheck={emp.status === 'ativo'}
                      />
                    </td>
                    <td className="px-4 py-2.5 text-right font-bold font-mono-num whitespace-nowrap">
                      {brl(emp.salario)}
                    </td>
                  </tr>
                ))}
              </tbody>
              <tfoot>
                <tr className="bg-[#F1F3F9]/70 dark:bg-[#17263F]/70 border-t border-[#E0E4EC] dark:border-[#22314D] text-xs font-extrabold">
                  <td colSpan={4} className="px-4 py-2.5 text-right uppercase tracking-wider text-[#4B5A73] dark:text-[#B3BFD3]">
                    Total folha ativa ({mirror.activeEmployeesCount} ativo(s))
                  </td>
                  <td className="px-4 py-2.5 text-right font-mono-num text-sm text-[#0E7A4F] dark:text-[#4CC38A]">
                    {brl(mirror.activePayrollTotal)}
                  </td>
                </tr>
              </tfoot>
            </table>
          ) : (
            <div className="p-6 text-center text-sm text-[#4B5A73] dark:text-[#B3BFD3]">
              Nenhum funcionário vinculado a esta empresa.
            </div>
          )}
        </div>
      </section>

      {/* Modal: Nova Solicitação de Documento */}
      <Modal
        open={reqModalOpen}
        title={`Solicitar documento — ${mirror.client.nome}`}
        onClose={() => setReqModalOpen(false)}
      >
        <form onSubmit={handleCreateDocRequest} className="space-y-3.5">
          <label className="block text-xs font-bold text-[#4B5A73] dark:text-[#B3BFD3]">
            Documento solicitado *
            <input
              required
              placeholder="Ex.: Balancete trimestral / Extrato bancário"
              value={reqTitulo}
              onChange={(e) => setReqTitulo(e.target.value)}
              className="mt-1 w-full rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-[#F4F6FA] dark:bg-[#0A1424] px-3 py-2 text-sm font-normal"
            />
          </label>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <label className="block text-xs font-bold text-[#4B5A73] dark:text-[#B3BFD3]">
              Categoria do dossiê (opcional)
              <select
                value={reqTipoId}
                onChange={(e) => setReqTipoId(e.target.value)}
                className="mt-1 w-full rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-[#F4F6FA] dark:bg-[#0A1424] px-3 py-2 text-sm font-normal"
              >
                <option value="">Outro / Geral</option>
                {docTypes.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.nome}
                  </option>
                ))}
              </select>
            </label>
            <label className="block text-xs font-bold text-[#4B5A73] dark:text-[#B3BFD3]">
              Prazo de entrega (opcional)
              <input
                type="date"
                value={reqPrazo}
                onChange={(e) => setReqPrazo(e.target.value)}
                className="mt-1 w-full rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-[#F4F6FA] dark:bg-[#0A1424] px-3 py-2 text-sm font-normal font-mono-num"
              />
            </label>
          </div>
          <label className="block text-xs font-bold text-[#4B5A73] dark:text-[#B3BFD3]">
            Observação
            <textarea
              rows={2}
              value={reqObs}
              onChange={(e) => setReqObs(e.target.value)}
              placeholder="Instruções adicionais para envio pelo cliente..."
              className="mt-1 w-full rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-[#F4F6FA] dark:bg-[#0A1424] px-3 py-2 text-sm font-normal"
            />
          </label>
          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setReqModalOpen(false)}
              className="rounded-xl border border-[#E0E4EC] dark:border-[#22314D] px-4 py-2 text-sm font-bold cursor-pointer"
            >
              Cancelar
            </button>
            <button
              type="submit"
              className="rounded-xl bg-[#0B1F40] dark:bg-[#D4A437] text-white dark:text-[#1A1305] px-4 py-2 text-sm font-bold cursor-pointer"
            >
              Registrar solicitação
            </button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
