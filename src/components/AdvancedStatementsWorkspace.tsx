import { useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowDownUp,
  CheckCircle2,
  Download,
  Eye,
  FileSpreadsheet,
  Layers,
} from 'lucide-react';
import { AppState, BalanceBookTerms, Client, DocumentThemeId } from '../types/apex';
import { ResolvedDocumentAccountant } from '../utils/accountants';
import {
  buildDfcCsv,
  buildDmplDlpaCsv,
  calculateDfcReport,
  calculateDmplDlpaReport,
} from '../utils/advancedStatements';
import { generateDfcPdf, generateDmplDlpaPdf } from '../utils/advancedStatementsPdf';
import { buildClassicDfcRows } from '../utils/classicStatementFormat';
import { normalizeDocumentThemeId } from '../utils/documentThemes';
import { brl, todayIso } from '../utils/format';
import { triggerDownload } from '../utils/storage';
import { buildPdfPreviewTarget } from '../utils/confirmDelete';
import { ClassicAccountingStatementSheet } from './ClassicAccountingStatementSheet';
import { PreviewTarget } from './FilePreviewModal';
import { KpiCard, StatusLabel } from './StatusBadge';

interface AdvancedStatementsWorkspaceProps {
  mode: 'dfc' | 'dmpl';
  state: AppState;
  client: Client;
  periodStart?: string;
  periodEnd?: string;
  periodLabel: string;
  accountant?: ResolvedDocumentAccountant;
  terms?: BalanceBookTerms;
  themeId?: DocumentThemeId;
  onPreviewFile?: (target: PreviewTarget) => void;
  onNotify: (msg: string, isOk?: boolean) => void;
}

const signedBrl = (v: number): string => (v < 0 ? `(${brl(Math.abs(v))})` : brl(v));

export function AdvancedStatementsWorkspace({
  mode,
  state,
  client,
  periodStart,
  periodEnd,
  periodLabel,
  accountant,
  terms,
  themeId,
  onPreviewFile,
  onNotify,
}: AdvancedStatementsWorkspaceProps) {
  const today = todayIso();
  const [equityMode, setEquityMode] = useState<'dmpl' | 'dlpa'>('dmpl');
  const activeTheme = normalizeDocumentThemeId(themeId || state.config.prest.pdfTheme);

  const dfc = useMemo(
    () =>
      calculateDfcReport(state.chartAccounts, state.journalEntries || [], client.id, {
        startDate: periodStart,
        endDate: periodEnd,
      }),
    [state.chartAccounts, state.journalEntries, client.id, periodStart, periodEnd],
  );

  const dmplReport = useMemo(
    () =>
      calculateDmplDlpaReport(state.chartAccounts, state.journalEntries || [], client.id, {
        startDate: periodStart,
        endDate: periodEnd,
      }),
    [state.chartAccounts, state.journalEntries, client.id, periodStart, periodEnd],
  );

  const handleExportDfcCsv = () => {
    const csv = buildDfcCsv(dfc, periodLabel);
    triggerDownload(
      `dfc-${client.id}-${today}.csv`,
      new Blob([csv], { type: 'text/csv;charset=utf-8' }),
    );
    onNotify('DFC (Fluxos de Caixa) exportada em CSV.', true);
  };

  const handleExportDfcPdf = (preview: boolean) => {
    const { filename, blob } = generateDfcPdf({
      client,
      provider: state.config.prest,
      accountant,
      periodLabel,
      dfc,
      terms,
      themeId: activeTheme,
    });
    if (preview && onPreviewFile) {
      onPreviewFile(
        buildPdfPreviewTarget({
          name: filename,
          blob,
        }),
      );
    } else {
      triggerDownload(filename, blob);
      onNotify(`DFC "${filename}" gerada em PDF com sucesso.`, true);
    }
  };

  const handleExportDmplCsv = () => {
    const csv = buildDmplDlpaCsv(dmplReport, equityMode);
    triggerDownload(
      `${equityMode}-${client.id}-${today}.csv`,
      new Blob([csv], { type: 'text/csv;charset=utf-8' }),
    );
    onNotify(`${equityMode.toUpperCase()} exportada em CSV.`, true);
  };

  const handleExportDmplPdf = (preview: boolean) => {
    const { filename, blob } = generateDmplDlpaPdf({
      client,
      provider: state.config.prest,
      accountant,
      periodLabel,
      report: dmplReport,
      mode: equityMode,
      terms,
      themeId: activeTheme,
    });
    if (preview && onPreviewFile) {
      onPreviewFile(
        buildPdfPreviewTarget({
          name: filename,
          blob,
        }),
      );
    } else {
      triggerDownload(filename, blob);
      onNotify(`${equityMode.toUpperCase()} "${filename}" gerada em PDF com sucesso.`, true);
    }
  };

  // ===========================================================================
  // VIEW 1: DFC — DEMONSTRAÇÃO DOS FLUXOS DE CAIXA (MÉTODO INDIRETO)
  // ===========================================================================
  if (mode === 'dfc') {
    const dfcClassicRows = buildClassicDfcRows(dfc);

    return (
      <div className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="text-sm font-extrabold text-[#0B1F40] dark:text-[#F1F3F8] flex items-center gap-2">
              <ArrowDownUp className="h-4 w-4 text-[#8C6A12] dark:text-[#D4A437]" />
              Demonstração dos Fluxos de Caixa — DFC (Método Indireto · NBC TG 03 / TG 1000)
            </h3>
            <p className="text-xs text-[#4B5A73] dark:text-[#B3BFD3]">
              Período: <strong>{periodLabel}</strong> · Reconciliação automática do resultado líquido e variações patrimoniais com Caixa e Equivalentes (1.1.01).
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={handleExportDfcCsv}
              className="inline-flex items-center gap-1.5 rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-[#F1F3F9] dark:bg-[#17263F] px-3 py-1.5 text-xs font-bold cursor-pointer whitespace-nowrap"
            >
              <FileSpreadsheet className="h-3.5 w-3.5 text-[#0E7A4F]" />
              Exportar CSV
            </button>
            {onPreviewFile && (
              <button
                type="button"
                onClick={() => handleExportDfcPdf(true)}
                className="inline-flex items-center gap-1.5 rounded-xl border border-[#0B1F40]/30 dark:border-[#D4A437]/40 bg-white dark:bg-[#0D192D] px-3 py-1.5 text-xs font-bold text-[#0B1F40] dark:text-[#D4A437] cursor-pointer whitespace-nowrap"
              >
                <Eye className="h-3.5 w-3.5" />
                Visualizar / Imprimir PDF
              </button>
            )}
            <button
              type="button"
              onClick={() => handleExportDfcPdf(false)}
              className="inline-flex items-center gap-1.5 rounded-xl bg-[#0B1F40] dark:bg-[#D4A437] text-white dark:text-[#1A1305] px-3.5 py-1.5 text-xs font-bold hover:brightness-110 cursor-pointer whitespace-nowrap"
            >
              <Download className="h-3.5 w-3.5" />
              Baixar PDF DFC
            </button>
          </div>
        </div>

        {/* KPIs */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
          <KpiCard
            title="Fluxo Operacional"
            value={signedBrl(dfc.fluxoOperacional)}
            subtitle={`Resultado DRE: ${signedBrl(dfc.lucroLiquidoPeriodo)}`}
            accentColor={dfc.fluxoOperacional >= 0 ? '#0E7A4F' : '#B03A2E'}
          />
          <KpiCard
            title="Fluxo de Investimento"
            value={signedBrl(dfc.fluxoInvestimento)}
            subtitle="Imobilizado e Ativo Não Circulante"
            accentColor="#0B1F40"
          />
          <KpiCard
            title="Fluxo de Financiamento"
            value={signedBrl(dfc.fluxoFinanciamento)}
            subtitle="Capital, Empréstimos e Distribuições"
            accentColor="#C9A23A"
          />
          <KpiCard
            title="Saldo Final de Caixa (1.1.01)"
            value={brl(dfc.caixaFinal)}
            subtitle={`Inicial ${brl(dfc.caixaInicial)} · Var. ${signedBrl(dfc.variacaoLiquidaCaixa)}`}
            accentColor={dfc.conciliado ? '#0E7A4F' : '#B03A2E'}
          />
        </div>

        {/* Reconciliation Strip */}
        <div
          className={`rounded-xl border px-4 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs ${
            dfc.conciliado
              ? 'border-[#0E7A4F]/30 bg-[#0E7A4F]/5 text-[#0B1F40] dark:text-[#F1F3F8]'
              : 'border-[#B03A2E]/40 bg-[#FEF2F2] dark:bg-[#2A1B22] text-[#B03A2E] dark:text-[#F07B6E]'
          }`}
        >
          <div className="flex items-center gap-2 font-semibold">
            {dfc.conciliado ? (
              <CheckCircle2 className="h-4 w-4 text-[#0E7A4F] shrink-0" />
            ) : (
              <AlertTriangle className="h-4 w-4 shrink-0" />
            )}
            <span>
              Prova Matemática (NBC TG 03): Saldo Inicial{' '}
              <strong className="font-mono-num">{brl(dfc.caixaInicial)}</strong> + Variação Líquida{' '}
              <strong className="font-mono-num">{signedBrl(dfc.variacaoLiquidaCaixa)}</strong> = Saldo Final{' '}
              <strong className="font-mono-num">{brl(dfc.caixaFinal)}</strong>
            </span>
          </div>
          <StatusLabel
            tone={dfc.conciliado ? 'success' : 'danger'}
            label={dfc.conciliado ? 'Caixa 100% Conciliado' : `Diferença: ${brl(dfc.diferencaConciliacao)}`}
            showCheck={dfc.conciliado}
          />
        </div>

        {/* DFC Statement Sheet (Classic Pure-White CFC Layout) */}
        <ClassicAccountingStatementSheet
          title="DEMONSTRAÇÃO DOS FLUXOS DE CAIXA (DFC)"
          subtitle="Método Indireto · NBC TG 03 (R3) / NBC TG 1000"
          companyName={client.nome}
          companyDoc={client.doc}
          periodLabel={periodLabel}
          rows={dfcClassicRows}
          themeId={activeTheme}
          footerNote={
            dfc.conciliado
              ? `CONCILIAÇÃO DE CAIXA VALIDADA (NBC TG 03): SALDO INICIAL ${brl(dfc.caixaInicial)} + VARIAÇÃO ${signedBrl(dfc.variacaoLiquidaCaixa)} = SALDO FINAL ${brl(dfc.caixaFinal)}`
              : `ATENÇÃO: DIFERENÇA DE CONCILIAÇÃO DE CAIXA APURADA (${brl(dfc.diferencaConciliacao)})`
          }
          footerNoteOk={dfc.conciliado}
          testId="classic-dfc-sheet"
        />
      </div>
    );
  }

  // ===========================================================================
  // VIEW 2: DMPL / DLPA — MUTAÇÕES DO PATRIMÔNIO LÍQUIDO
  // ===========================================================================
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h3 className="text-sm font-extrabold text-[#0B1F40] dark:text-[#F1F3F8] flex items-center gap-2">
            <Layers className="h-4 w-4 text-[#8C6A12] dark:text-[#D4A437]" />
            {equityMode === 'dmpl'
              ? 'Demonstração das Mutações do Patrimônio Líquido — DMPL (NBC TG 26)'
              : 'Demonstração de Lucros ou Prejuízos Acumulados — DLPA (Lei 6.404/76)'}
          </h3>
          <p className="text-xs text-[#4B5A73] dark:text-[#B3BFD3]">
            Período: <strong>{periodLabel}</strong> · Evolução de Capital Social, Reservas, Resultado do Exercício e Distribuições aos Sócios.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex rounded-xl bg-[#F1F3F9] dark:bg-[#17263F] p-1 border border-[#E0E4EC] dark:border-[#22314D]">
            {(
              [
                ['dmpl', 'DMPL (Completa)'],
                ['dlpa', 'DLPA (Lucros Acum.)'],
              ] as const
            ).map(([k, lbl]) => (
              <button
                key={k}
                type="button"
                onClick={() => setEquityMode(k)}
                className={`px-2.5 py-1 rounded-lg text-xs font-bold cursor-pointer whitespace-nowrap ${
                  equityMode === k
                    ? 'bg-[#0B1F40] dark:bg-[#D4A437] text-white dark:text-[#1A1305]'
                    : 'text-[#4B5A73] dark:text-[#B3BFD3]'
                }`}
              >
                {lbl}
              </button>
            ))}
          </div>

          <button
            type="button"
            onClick={handleExportDmplCsv}
            className="inline-flex items-center gap-1.5 rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-[#F1F3F9] dark:bg-[#17263F] px-3 py-1.5 text-xs font-bold cursor-pointer whitespace-nowrap"
          >
            <FileSpreadsheet className="h-3.5 w-3.5 text-[#0E7A4F]" />
            Exportar CSV
          </button>
          {onPreviewFile && (
            <button
              type="button"
              onClick={() => handleExportDmplPdf(true)}
              className="inline-flex items-center gap-1.5 rounded-xl border border-[#0B1F40]/30 dark:border-[#D4A437]/40 bg-white dark:bg-[#0D192D] px-3 py-1.5 text-xs font-bold text-[#0B1F40] dark:text-[#D4A437] cursor-pointer whitespace-nowrap"
            >
              <Eye className="h-3.5 w-3.5" />
              Visualizar PDF
            </button>
          )}
          <button
            type="button"
            onClick={() => handleExportDmplPdf(false)}
            className="inline-flex items-center gap-1.5 rounded-xl bg-[#0B1F40] dark:bg-[#D4A437] text-white dark:text-[#1A1305] px-3.5 py-1.5 text-xs font-bold hover:brightness-110 cursor-pointer whitespace-nowrap"
          >
            <Download className="h-3.5 w-3.5" />
            Baixar PDF {equityMode.toUpperCase()}
          </button>
        </div>
      </div>

      {/* KPIs */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
        <KpiCard
          title="Patrimônio Líquido Inicial"
          value={brl(dmplReport.plInicial)}
          subtitle="Abertura do período"
          accentColor="#0B1F40"
        />
        <KpiCard
          title="Resultado do Período (DRE)"
          value={signedBrl(dmplReport.lucroLiquidoPeriodo)}
          subtitle="Lucro / Prejuízo Líquido"
          accentColor={dmplReport.lucroLiquidoPeriodo >= 0 ? '#0E7A4F' : '#B03A2E'}
        />
        <KpiCard
          title="Integralizações / Distribuições"
          value={signedBrl(dmplReport.integralizacoesCapital + dmplReport.distribuicoesDestinacoes)}
          subtitle={`Capital ${signedBrl(dmplReport.integralizacoesCapital)} · Dist. ${signedBrl(dmplReport.distribuicoesDestinacoes)}`}
          accentColor="#C9A23A"
        />
        <KpiCard
          title="Patrimônio Líquido Final"
          value={brl(dmplReport.plFinal)}
          subtitle={
            dmplReport.conciliadoComBalanco
              ? '100% conciliado c/ Balanço'
              : `Balanço: ${brl(dmplReport.plBalancoPatrimonial)}`
          }
          accentColor={dmplReport.conciliadoComBalanco ? '#0E7A4F' : '#B03A2E'}
        />
      </div>

      {/* DMPL or DLPA Table */}
      <div className="overflow-x-auto rounded-xl border border-[#E0E4EC] dark:border-[#22314D]">
        {equityMode === 'dmpl' ? (
          <table className="w-full text-xs border-collapse min-w-[700px]">
            <thead>
              <tr className="bg-[#0B1F40] text-white text-left font-bold uppercase tracking-wider">
                <th className="px-4 py-2.5">Descrição das Mutações Patrimoniais</th>
                <th className="px-4 py-2.5 text-right">Capital Social</th>
                <th className="px-4 py-2.5 text-right">Reservas / Lucros Acum.</th>
                <th className="px-4 py-2.5 text-right">Resultado do Período</th>
                <th className="px-4 py-2.5 text-right">Total do PL</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#E0E4EC] dark:divide-[#22314D]">
              {dmplReport.dmplRows.map((row, idx) => {
                const isFinal = idx === dmplReport.dmplRows.length - 1;
                return (
                  <tr
                    key={row.id}
                    className={
                      isFinal
                        ? 'bg-[#0B1F40] text-white font-extrabold'
                        : row.destaque
                          ? 'bg-[#F1F3F9] dark:bg-[#17263F] font-bold text-[#0B1F40] dark:text-[#F1F3F8]'
                          : 'hover:bg-[#F8FAFD] dark:hover:bg-[#17263F]/40'
                    }
                  >
                    <td className="px-4 py-2.5">{row.descricao}</td>
                    <td className="px-4 py-2.5 text-right font-mono-num">
                      {signedBrl(row.capitalSocial)}
                    </td>
                    <td className="px-4 py-2.5 text-right font-mono-num">
                      {signedBrl(row.reservasLucros)}
                    </td>
                    <td className="px-4 py-2.5 text-right font-mono-num">
                      {signedBrl(row.resultadoExercicio)}
                    </td>
                    <td className="px-4 py-2.5 text-right font-mono-num font-extrabold">
                      {signedBrl(row.totalPL)}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        ) : (
          <table className="w-full text-xs border-collapse min-w-[540px]">
            <thead>
              <tr className="bg-[#0B1F40] text-white text-left font-bold uppercase tracking-wider">
                <th className="px-4 py-2.5">Demonstração de Lucros ou Prejuízos Acumulados (DLPA)</th>
                <th className="px-4 py-2.5 text-right">Valor (R$)</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#E0E4EC] dark:divide-[#22314D]">
              {dmplReport.dlpaRows.map((row, idx) => {
                const isFinal = idx === dmplReport.dlpaRows.length - 1;
                return (
                  <tr
                    key={row.id}
                    className={
                      isFinal
                        ? 'bg-[#0B1F40] text-white font-extrabold'
                        : row.destaque
                          ? 'bg-[#F1F3F9] dark:bg-[#17263F] font-bold text-[#0B1F40] dark:text-[#F1F3F8]'
                          : 'hover:bg-[#F8FAFD] dark:hover:bg-[#17263F]/40'
                    }
                  >
                    <td className="px-4 py-2.5">{row.descricao}</td>
                    <td className="px-4 py-2.5 text-right font-mono-num font-bold">
                      {signedBrl(row.valor)}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
      </div>
    </div>
  );
}
