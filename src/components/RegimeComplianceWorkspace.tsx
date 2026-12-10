import { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  BellPlus,
  BookCheck,
  Calculator,
  CheckCircle2,
  Download,
  Eye,
  FileSpreadsheet,
  Save,
  ShieldAlert,
  Sparkles,
} from 'lucide-react';
import {
  AppState,
  Client,
  MeiMonthlyRevenueReport,
  SimplesAnexo,
  TaxObligationReminder,
} from '../types/apex';
import { resolveDocumentAccountant } from '../utils/accountants';
import { isAccountingDateLocked } from '../utils/accountingBooks';
import {
  buildDasProvisionJournalEntry,
  buildPresumedProvisionJournalEntry,
  calculateMeiComplianceSummary,
  calculatePgdasMemory,
  calculateQuarterlyPresumedTaxes,
  FiscalQuarter,
  MEI_ANNUAL_CAP,
  MEI_EXCESS_20_CAP,
  QUARTER_LABELS,
  SIMPLES_ANEXO_LABELS,
  suggestMeiMonthlyReportFromRecords,
  suggestPgdasInputsFromState,
  suggestQuarterlyPresumedInputs,
} from '../utils/fiscalCompliance';
import {
  generateMeiCgsnReportPdf,
  generatePgdasMemoryPdf,
  generateQuarterlyPresumedPdf,
} from '../utils/fiscalCompliancePdf';
import { brl, formatDate, monthLabel, todayIso, uid } from '../utils/format';
import { triggerDownload } from '../utils/storage';
import { buildPdfPreviewTarget } from '../utils/confirmDelete';
import { PreviewTarget } from './FilePreviewModal';
import { KpiCard, StatusLabel } from './StatusBadge';

type RegimeToolTab = 'mei' | 'pgdas' | 'presumido';

interface RegimeComplianceWorkspaceProps {
  state: AppState;
  client: Client;
  competencia: string;
  onUpdateState: (updater: (prev: AppState) => AppState, auditAction?: string) => void;
  onPreviewFile?: (target: PreviewTarget) => void;
  onNotify: (msg: string, isOk?: boolean) => void;
}

const defaultTabForRegime = (regime?: Client['regime']): RegimeToolTab => {
  if (regime === 'mei') return 'mei';
  if (regime === 'lucro_presumido' || regime === 'lucro_real') return 'presumido';
  return 'pgdas';
};

const parseNum = (v: string): number => {
  const cleaned = v.replace(',', '.');
  const parsed = Number(cleaned);
  return Number.isFinite(parsed) && parsed >= 0 ? parsed : 0;
};

const pct = (v: number): string => `${v.toFixed(2).replace('.', ',')}%`;

const endOfMonthIso = (comp: string): string => {
  const [yStr, mStr] = comp.split('-');
  const y = Number(yStr) || new Date().getFullYear();
  const m = Number(mStr) || 1;
  const lastDay = new Date(y, m, 0).getDate();
  return `${String(y).padStart(4, '0')}-${String(m).padStart(2, '0')}-${String(lastDay).padStart(2, '0')}`;
};

export function RegimeComplianceWorkspace({
  state,
  client,
  competencia,
  onUpdateState,
  onPreviewFile,
  onNotify,
}: RegimeComplianceWorkspaceProps) {
  const today = todayIso();
  const [activeTool, setActiveTool] = useState<RegimeToolTab>(() =>
    defaultTabForRegime(client.regime),
  );

  // Sync active tool when switching to another client with a different regime
  useEffect(() => {
    setActiveTool(defaultTabForRegime(client.regime));
  }, [client.id, client.regime]);

  const accountant = useMemo(() => resolveDocumentAccountant(state), [state]);
  const clientTerms = state.balanceTermsByClient?.[client.id];
  const lockDate = state.accountingLockDateByClient?.[client.id] || '';

  // =========================================================================
  // 1. MEI — RELATÓRIO MENSAL DE RECEITAS BRUTAS (PADRÃO CGSN)
  // =========================================================================
  const existingMeiReport = useMemo(
    () =>
      (state.meiMonthlyReports || []).find(
        (r) => r.cli === client.id && r.competencia === competencia,
      ) || null,
    [state.meiMonthlyReports, client.id, competencia],
  );

  const [meiDraft, setMeiDraft] = useState<MeiMonthlyRevenueReport>(() =>
    existingMeiReport ||
    suggestMeiMonthlyReportFromRecords({
      clientId: client.id,
      competencia,
      fiscalInvoices: state.fiscalInvoices || [],
      bookkeepingEntries: state.bookkeepingEntries || [],
    }),
  );

  useEffect(() => {
    if (existingMeiReport) {
      setMeiDraft(existingMeiReport);
    } else {
      setMeiDraft(
        suggestMeiMonthlyReportFromRecords({
          clientId: client.id,
          competencia,
          fiscalInvoices: state.fiscalInvoices || [],
          bookkeepingEntries: state.bookkeepingEntries || [],
        }),
      );
    }
  }, [existingMeiReport, client.id, competencia]);

  const meiSummary = useMemo(
    () => calculateMeiComplianceSummary(meiDraft, state.meiMonthlyReports || []),
    [meiDraft, state.meiMonthlyReports],
  );

  const handleAutoSuggestMei = () => {
    const suggested = suggestMeiMonthlyReportFromRecords({
      clientId: client.id,
      competencia,
      fiscalInvoices: state.fiscalInvoices || [],
      bookkeepingEntries: state.bookkeepingEntries || [],
    });
    setMeiDraft((prev) => ({
      ...suggested,
      observacoes: prev.observacoes || '',
    }));
    onNotify(`Receitas e despesas de ${monthLabel(competencia)} sugeridas a partir dos XMLs e Livro Caixa.`, true);
  };

  const handleSaveMeiReport = () => {
    const record: MeiMonthlyRevenueReport = {
      ...meiDraft,
      id: existingMeiReport?.id || `mei-${client.id}-${competencia}`,
      cli: client.id,
      competencia,
      atualizadoEm: today,
    };
    onUpdateState(
      (prev) => {
        const current = prev.meiMonthlyReports || [];
        const others = current.filter(
          (r) => !(r.cli === client.id && r.competencia === competencia),
        );
        return {
          ...prev,
          meiMonthlyReports: [record, ...others],
        };
      },
      `Salvou Relatório Mensal MEI (CGSN) de ${monthLabel(competencia)} para ${client.nome}`,
    );
    onNotify(`Relatório Mensal MEI de ${monthLabel(competencia)} salvo com sucesso.`, true);
  };

  const handleExportMeiPdf = (preview: boolean) => {
    const { filename, blob } = generateMeiCgsnReportPdf({
      client,
      provider: state.config.prest,
      accountant,
      report: meiDraft,
      summary: meiSummary,
      terms: clientTerms,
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
      onNotify(`PDF "${filename}" gerado com sucesso.`, true);
    }
  };

  // =========================================================================
  // 2. SIMPLES NACIONAL — MEMÓRIA DE CÁLCULO PGDAS-D & FATOR R
  // =========================================================================
  const suggestedPgdas = useMemo(
    () =>
      suggestPgdasInputsFromState({
        clientId: client.id,
        competencia,
        fiscalInvoices: state.fiscalInvoices || [],
        bookkeepingEntries: state.bookkeepingEntries || [],
        hrPayrolls: state.hrPayrolls || [],
        hrEmployees: state.hrEmployees || [],
      }),
    [
      client.id,
      competencia,
      state.fiscalInvoices,
      state.bookkeepingEntries,
      state.hrPayrolls,
      state.hrEmployees,
    ],
  );

  const [pgdasAnexo, setPgdasAnexo] = useState<SimplesAnexo>('III');
  const [pgdasFatorR, setPgdasFatorR] = useState<boolean>(true);
  const [pgdasRbt12, setPgdasRbt12] = useState<number>(suggestedPgdas.rbt12);
  const [pgdasReceitaMes, setPgdasReceitaMes] = useState<number>(suggestedPgdas.receitaMes);
  const [pgdasFolha12m, setPgdasFolha12m] = useState<number>(suggestedPgdas.folhaSalarios12m);
  const [pgdasIssRetido, setPgdasIssRetido] = useState<number>(0);

  useEffect(() => {
    setPgdasRbt12(suggestedPgdas.rbt12);
    setPgdasReceitaMes(suggestedPgdas.receitaMes);
    setPgdasFolha12m(suggestedPgdas.folhaSalarios12m);
    setPgdasIssRetido(0);
  }, [client.id, competencia, suggestedPgdas.rbt12, suggestedPgdas.receitaMes, suggestedPgdas.folhaSalarios12m]);

  const pgdasMemory = useMemo(
    () =>
      calculatePgdasMemory({
        competencia,
        anexoSelecionado: pgdasAnexo,
        sujeitoFatorR: pgdasFatorR,
        rbt12: pgdasRbt12,
        receitaMes: pgdasReceitaMes,
        folhaSalarios12m: pgdasFolha12m,
        issRetidoFonte: pgdasIssRetido,
      }),
    [
      competencia,
      pgdasAnexo,
      pgdasFatorR,
      pgdasRbt12,
      pgdasReceitaMes,
      pgdasFolha12m,
      pgdasIssRetido,
    ],
  );

  const handleAutoSuggestPgdas = () => {
    setPgdasRbt12(suggestedPgdas.rbt12);
    setPgdasReceitaMes(suggestedPgdas.receitaMes);
    setPgdasFolha12m(suggestedPgdas.folhaSalarios12m);
    onNotify('Valores de RBT12, Receita do Mês e Folha 12m recarregados dos registros do sistema.', true);
  };

  const handleRegisterDasAgenda = () => {
    if (pgdasMemory.dasAPagar <= 0) {
      onNotify('Informe a receita do mês para apurar o DAS antes de registrar na agenda.');
      return;
    }
    const labelComp = monthLabel(competencia);
    const alreadyExists = (state.taxReminders || []).some(
      (r) =>
        r.cli === client.id &&
        r.codigo.toUpperCase() === 'DAS' &&
        r.nome.includes(labelComp),
    );
    if (alreadyExists) {
      onNotify(`A guia DAS de ${labelComp} já está registrada na agenda de impostos.`);
      return;
    }

    const reminder: TaxObligationReminder = {
      id: uid(),
      cli: client.id,
      codigo: 'DAS',
      nome: `DAS Simples Nacional — Anexo ${pgdasMemory.anexoAplicado} (${labelComp})`,
      diaVencimento: 20,
      antecedenciaDias: 5,
      valorEstimado: pgdasMemory.dasAPagar,
      ativo: true,
      competenciasPagas: [],
      observacao: `Memória PGDAS-D · Faixa ${pgdasMemory.faixa} · Alíq. Efetiva ${pct(pgdasMemory.aliquotaEfetiva)}`,
    };

    onUpdateState(
      (prev) => ({
        ...prev,
        taxReminders: [reminder, ...(prev.taxReminders || [])],
      }),
      `Registrou guia DAS (${brl(pgdasMemory.dasAPagar)}) na Agenda de Impostos para ${client.nome}`,
    );
    onNotify(`DAS de ${brl(pgdasMemory.dasAPagar)} registrado na Agenda de Impostos (dia 20).`, true);
  };

  const handleBookDasProvision = () => {
    if (pgdasMemory.dasAPagar <= 0) {
      onNotify('Não há valor de DAS apurado para contabilizar.');
      return;
    }
    const provDate = endOfMonthIso(competencia);
    if (isAccountingDateLocked(lockDate, provDate)) {
      onNotify(
        `Período contábil travado até ${formatDate(lockDate)}. Reabra a trava no módulo Contábil para contabilizar ${formatDate(provDate)}.`,
      );
      return;
    }
    const entry = buildDasProvisionJournalEntry({
      accounts: state.chartAccounts,
      entries: state.journalEntries || [],
      clientId: client.id,
      date: provDate,
      memory: pgdasMemory,
    });
    if (!entry) {
      onNotify('Não foi possível localizar as contas contábeis de Provisão DAS (3.2.01.01 / 2.1.03.01).');
      return;
    }

    onUpdateState(
      (prev) => ({
        ...prev,
        journalEntries: [entry, ...(prev.journalEntries || [])],
      }),
      `Contabilizou provisão DAS (${brl(pgdasMemory.dasAPagar)}) em ${competencia} para ${client.nome}`,
    );
    onNotify(
      `Provisão DAS de ${brl(pgdasMemory.dasAPagar)} contabilizada (D 3.2.01.01 / C 2.1.03.01) no Livro Diário.`,
      true,
    );
  };

  const handleExportPgdasPdf = (preview: boolean) => {
    const { filename, blob } = generatePgdasMemoryPdf({
      client,
      provider: state.config.prest,
      accountant,
      memory: pgdasMemory,
      terms: clientTerms,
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
      onNotify(`Memória de Cálculo "${filename}" gerada com sucesso.`, true);
    }
  };

  // =========================================================================
  // 3. LUCRO PRESUMIDO — APURAÇÃO TRIMESTRAL DE IRPJ / CSLL
  // =========================================================================
  const defaultYear = Number(competencia.slice(0, 4)) || new Date().getFullYear();
  const defaultQuarter = (Math.floor(((Number(competencia.slice(5, 7)) || 1) - 1) / 3) + 1) as FiscalQuarter;

  const [lpAno, setLpAno] = useState<number>(defaultYear);
  const [lpTrimestre, setLpTrimestre] = useState<FiscalQuarter>(defaultQuarter);
  const [lpComercio, setLpComercio] = useState<number>(0);
  const [lpServicos, setLpServicos] = useState<number>(0);
  const [lpTranspPass, setLpTranspPass] = useState<number>(0);
  const [lpHospCarga, setLpHospCarga] = useState<number>(0);
  const [lpOutras, setLpOutras] = useState<number>(0);
  const [lpIrrf, setLpIrrf] = useState<number>(0);
  const [lpCsllRet, setLpCsllRet] = useState<number>(0);

  useEffect(() => {
    const suggested = suggestQuarterlyPresumedInputs({
      clientId: client.id,
      ano: lpAno,
      trimestre: lpTrimestre,
      fiscalInvoices: state.fiscalInvoices || [],
    });
    setLpComercio(suggested.receitaComercioIndustria);
    setLpServicos(suggested.receitaServicosGerais);
    setLpTranspPass(0);
    setLpHospCarga(0);
    setLpOutras(0);
    setLpIrrf(suggested.irrfRetidoFonte);
    setLpCsllRet(suggested.csllRetidaFonte);
  }, [client.id, lpAno, lpTrimestre]);

  const presumedResult = useMemo(
    () =>
      calculateQuarterlyPresumedTaxes({
        ano: lpAno,
        trimestre: lpTrimestre,
        receitaComercioIndustria: lpComercio,
        receitaServicosGerais: lpServicos,
        receitaTransportePassageiros: lpTranspPass,
        receitaServicosHospitalaresCarga: lpHospCarga,
        ganhosFinanceirosOutrasReceitas: lpOutras,
        irrfRetidoFonte: lpIrrf,
        csllRetidaFonte: lpCsllRet,
      }),
    [
      lpAno,
      lpTrimestre,
      lpComercio,
      lpServicos,
      lpTranspPass,
      lpHospCarga,
      lpOutras,
      lpIrrf,
      lpCsllRet,
    ],
  );

  const handleLoadPresumedFromXml = () => {
    const suggested = suggestQuarterlyPresumedInputs({
      clientId: client.id,
      ano: lpAno,
      trimestre: lpTrimestre,
      fiscalInvoices: state.fiscalInvoices || [],
    });
    setLpComercio(suggested.receitaComercioIndustria);
    setLpServicos(suggested.receitaServicosGerais);
    setLpIrrf(suggested.irrfRetidoFonte);
    setLpCsllRet(suggested.csllRetidaFonte);
    onNotify(`Receitas dos XMLs do ${lpTrimestre}º trimestre/${lpAno} carregadas.`, true);
  };

  const handleRegisterPresumedDarfs = () => {
    if (presumedResult.totalIrpjCsllARecolher <= 0) {
      onNotify('Informe as receitas do trimestre para apurar IRPJ/CSLL antes de gerar os DARFs.');
      return;
    }
    const created: TaxObligationReminder[] = [];
    const tag = `${lpTrimestre}T/${lpAno}`;

    if (presumedResult.irpjARecolher > 0) {
      const exists = (state.taxReminders || []).some(
        (r) => r.cli === client.id && r.codigo === 'DARF 2089' && r.nome.includes(tag),
      );
      if (!exists) {
        created.push({
          id: uid(),
          cli: client.id,
          codigo: 'DARF 2089',
          nome: `IRPJ Lucro Presumido — ${tag}`,
          diaVencimento: 30,
          antecedenciaDias: 5,
          valorEstimado: presumedResult.irpjARecolher,
          ativo: true,
          competenciasPagas: [],
          observacao: presumedResult.permiteQuotasIrpj
            ? `Parcelável em até 3 quotas de ${brl(presumedResult.valorQuotaIrpj3x)} · Base ${brl(presumedResult.basePresumidaIrpj)}`
            : `Quota única · Base ${brl(presumedResult.basePresumidaIrpj)}`,
        });
      }
    }

    if (presumedResult.csllARecolher > 0) {
      const exists = (state.taxReminders || []).some(
        (r) => r.cli === client.id && r.codigo === 'DARF 2372' && r.nome.includes(tag),
      );
      if (!exists) {
        created.push({
          id: uid(),
          cli: client.id,
          codigo: 'DARF 2372',
          nome: `CSLL Lucro Presumido — ${tag}`,
          diaVencimento: 30,
          antecedenciaDias: 5,
          valorEstimado: presumedResult.csllARecolher,
          ativo: true,
          competenciasPagas: [],
          observacao: presumedResult.permiteQuotasCsll
            ? `Parcelável em até 3 quotas de ${brl(presumedResult.valorQuotaCsll3x)} · Base ${brl(presumedResult.basePresumidaCsll)}`
            : `Quota única · Base ${brl(presumedResult.basePresumidaCsll)}`,
        });
      }
    }

    if (created.length === 0) {
      onNotify(`Os DARFs 2089 e 2372 do ${tag} já estão registrados na Agenda de Impostos.`);
      return;
    }

    onUpdateState(
      (prev) => ({
        ...prev,
        taxReminders: [...created, ...(prev.taxReminders || [])],
      }),
      `Registrou ${created.length} DARF(s) trimestral(is) (${tag}) para ${client.nome}`,
    );
    onNotify(`${created.length} guia(s) DARF (2089/2372) registrada(s) na Agenda de Impostos.`, true);
  };

  const handleBookPresumedProvision = () => {
    if (presumedResult.totalIrpjCsllARecolher <= 0) {
      onNotify('Não há valor de IRPJ/CSLL apurado para provisão contábil.');
      return;
    }
    if (isAccountingDateLocked(lockDate, presumedResult.dataEncerramentoTrimestre)) {
      onNotify(
        `Período contábil travado até ${formatDate(lockDate)}. Reabra a trava no módulo Contábil para lançar em ${formatDate(presumedResult.dataEncerramentoTrimestre)}.`,
      );
      return;
    }
    const entry = buildPresumedProvisionJournalEntry({
      accounts: state.chartAccounts,
      entries: state.journalEntries || [],
      clientId: client.id,
      result: presumedResult,
    });
    if (!entry) {
      onNotify('Não foi possível localizar as contas contábeis de Provisão IRPJ/CSLL (5.4.01.01 / 2.1.03.03).');
      return;
    }

    onUpdateState(
      (prev) => ({
        ...prev,
        journalEntries: [entry, ...(prev.journalEntries || [])],
      }),
      `Lançou provisão trimestral IRPJ/CSLL (${brl(presumedResult.totalIrpjCsllARecolher)}) — ${presumedResult.periodoLabel}`,
    );
    onNotify(
      `Provisão trimestral de ${brl(presumedResult.totalIrpjCsllARecolher)} lançada (D 5.4.01.01 / C 2.1.03.03) no Livro Diário.`,
      true,
    );
  };

  const handleExportPresumedPdf = (preview: boolean) => {
    const { filename, blob } = generateQuarterlyPresumedPdf({
      client,
      provider: state.config.prest,
      accountant,
      result: presumedResult,
      terms: clientTerms,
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
      onNotify(`Relatório trimestral "${filename}" gerado com sucesso.`, true);
    }
  };

  const meiProgressPct = Math.min(100, Math.max(0, meiSummary.percentualTetoAnual));

  return (
    <div className="space-y-4">
      {/* Regime Module Switcher */}
      <div className="rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-white dark:bg-[#111F36] p-3 flex flex-wrap items-center justify-between gap-3">
        <div
          role="tablist"
          aria-label="Obrigações fiscais por regime tributário"
          className="inline-flex flex-wrap rounded-xl bg-[#F1F3F9] dark:bg-[#17263F] p-1 border border-[#E0E4EC] dark:border-[#22314D]"
        >
          {(
            [
              ['mei', 'MEI · Relatório CGSN'],
              ['pgdas', 'Simples Nacional · PGDAS-D & Fator R'],
              ['presumido', 'Lucro Presumido · IRPJ / CSLL Trimestral'],
            ] as const
          ).map(([id, label]) => (
            <button
              key={id}
              type="button"
              role="tab"
              aria-selected={activeTool === id}
              onClick={() => setActiveTool(id)}
              className={`px-3 py-1.5 rounded-lg text-xs font-bold transition cursor-pointer whitespace-nowrap ${
                activeTool === id
                  ? 'bg-[#0B1F40] dark:bg-[#D4A437] text-white dark:text-[#1A1305] shadow-xs'
                  : 'text-[#4B5A73] dark:text-[#B3BFD3] hover:text-[#0B1F40] dark:hover:text-[#F1F3F8]'
              }`}
            >
              {label}
            </button>
          ))}
        </div>

        <div className="text-[11px] font-semibold text-[#4B5A73] dark:text-[#B3BFD3]">
          Empresa ativa: <strong className="text-[#0B1F40] dark:text-[#F1F3F8]">{client.nome}</strong>
        </div>
      </div>

      {/* ===================================================================== */}
      {/* PANEL 1: MEI — RELATÓRIO MENSAL DE RECEITAS BRUTAS (PADRÃO CGSN)      */}
      {/* ===================================================================== */}
      {activeTool === 'mei' && (
        <div className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
            <KpiCard
              title="Receita Bruta no Mês"
              value={brl(meiSummary.totalMensal)}
              subtitle={`Com NF ${brl(meiSummary.totalComNf)} · Sem NF ${brl(meiSummary.totalSemNf)}`}
              accentColor="#0B1F40"
            />
            <KpiCard
              title={`Acumulado Anual (${meiSummary.ano})`}
              value={brl(meiSummary.acumuladoAnual)}
              subtitle={`${pct(meiSummary.percentualTetoAnual)} do teto R$ 81.000,00`}
              accentColor={
                meiSummary.statusTeto === 'desenquadramento' || meiSummary.statusTeto === 'excesso_20'
                  ? '#B03A2E'
                  : meiSummary.statusTeto === 'atencao'
                    ? '#C9A23A'
                    : '#0E7A4F'
              }
            />
            <KpiCard
              title="Lucro Líquido Real (Mês)"
              value={brl(meiSummary.lucroLiquidoRealMes)}
              subtitle={`Despesas comprovadas: ${brl(meiSummary.despesasMes)}`}
              accentColor="#0E7A4F"
            />
            <KpiCard
              title="Isenção Extra c/ Escrituração"
              value={brl(meiSummary.economiaIsencaoComEscrituracao)}
              subtitle={`Presunção s/ contab.: ${brl(meiSummary.parcelaIsentaPresuncao)}`}
              accentColor="#C9A23A"
            />
          </div>

          {/* Annual Cap Progress Bar */}
          <div className="rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-white dark:bg-[#111F36] p-4 space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                {meiSummary.statusTeto === 'regular' ? (
                  <CheckCircle2 className="h-4 w-4 text-[#0E7A4F]" />
                ) : (
                  <AlertTriangle className="h-4 w-4 text-[#B03A2E] dark:text-[#F07B6E]" />
                )}
                <span className="text-xs font-extrabold text-[#0B1F40] dark:text-[#F1F3F8]">
                  Monitoramento do Teto Anual MEI ({meiSummary.ano}) — LC 123/2006 Art. 18-A
                </span>
              </div>
              <StatusLabel
                tone={
                  meiSummary.statusTeto === 'regular'
                    ? 'success'
                    : meiSummary.statusTeto === 'atencao'
                      ? 'warning'
                      : 'danger'
                }
                label={
                  meiSummary.statusTeto === 'regular'
                    ? `Regular · Restam ${brl(Math.max(0, meiSummary.saldoRestanteTeto))}`
                    : meiSummary.statusTeto === 'atencao'
                      ? 'Atenção: ≥ 80% do limite anual'
                      : meiSummary.statusTeto === 'excesso_20'
                        ? `Excesso até 20% (${brl(MEI_EXCESS_20_CAP)}) — Desenquadramento no próximo ano`
                        : 'Acima de 20% do teto — Desenquadramento retroativo'
                }
              />
            </div>

            <div className="h-2.5 w-full rounded-full bg-[#E8ECF4] dark:bg-[#1B2B47] overflow-hidden">
              <div
                className="h-full rounded-full transition-all duration-300"
                style={{
                  width: `${meiProgressPct}%`,
                  backgroundColor:
                    meiSummary.statusTeto === 'regular'
                      ? '#0E7A4F'
                      : meiSummary.statusTeto === 'atencao'
                        ? '#C9A23A'
                        : '#B03A2E',
                }}
              />
            </div>
            <div className="flex flex-wrap items-center justify-between text-[11px] text-[#4B5A73] dark:text-[#B3BFD3] font-mono-num">
              <span>R$ 0,00</span>
              <span>Alerta 80%: R$ 64.800,00</span>
              <span>Teto MEI: {brl(MEI_ANNUAL_CAP)}</span>
            </div>
          </div>

          {/* CGSN Standard Form */}
          <section className="rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-white dark:bg-[#111F36] p-4 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h3 className="text-sm font-extrabold text-[#0B1F40] dark:text-[#F1F3F8] flex items-center gap-2">
                  <FileSpreadsheet className="h-4 w-4 text-[#8C6A12] dark:text-[#D4A437]" />
                  Relatório Mensal de Receitas Brutas (Padrão CGSN · Anexo X) — {monthLabel(competencia)}
                </h3>
                <p className="text-xs text-[#4B5A73] dark:text-[#B3BFD3]">
                  Obrigatório até o dia 20 do mês subsequente (Resolução CGSN nº 140/2018) e base da DASN-SIMEI anual.
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={handleAutoSuggestMei}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-[#F1F3F9] dark:bg-[#17263F] px-3 py-2 text-xs font-bold cursor-pointer whitespace-nowrap"
                >
                  <Sparkles className="h-3.5 w-3.5 text-[#8C6A12] dark:text-[#D4A437]" />
                  Auto-preencher dos XMLs / Livro Caixa
                </button>
                <button
                  type="button"
                  onClick={handleSaveMeiReport}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-[#0E7A4F] text-white px-3.5 py-2 text-xs font-bold hover:brightness-110 cursor-pointer whitespace-nowrap"
                >
                  <Save className="h-3.5 w-3.5" />
                  Salvar Relatório MEI
                </button>
                {onPreviewFile && (
                  <button
                    type="button"
                    onClick={() => handleExportMeiPdf(true)}
                    className="inline-flex items-center gap-1.5 rounded-xl border border-[#E0E4EC] dark:border-[#22314D] px-3 py-2 text-xs font-bold cursor-pointer whitespace-nowrap"
                  >
                    <Eye className="h-3.5 w-3.5" />
                    Visualizar PDF
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => handleExportMeiPdf(false)}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-[#0B1F40] dark:bg-[#D4A437] text-white dark:text-[#1A1305] px-3.5 py-2 text-xs font-bold hover:brightness-110 cursor-pointer whitespace-nowrap"
                >
                  <Download className="h-3.5 w-3.5" />
                  Baixar PDF CGSN
                </button>
              </div>
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-3 gap-3">
              {/* Block I: Comércio */}
              <div className="rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-[#F8FAFD] dark:bg-[#0D192D] p-3.5 space-y-3">
                <div className="flex items-center justify-between border-b border-[#E0E4EC] dark:border-[#22314D] pb-2">
                  <span className="text-xs font-extrabold text-[#0B1F40] dark:text-[#F1F3F8]">
                    I — Comércio (Revenda)
                  </span>
                  <span className="text-xs font-mono-num font-extrabold text-[#0E7A4F] dark:text-[#4CC38A]">
                    {brl(meiSummary.comercioTotal)}
                  </span>
                </div>
                <label className="block space-y-1 text-xs">
                  <span className="font-semibold text-[#4B5A73] dark:text-[#B3BFD3]">
                    Comércio Sem NF (dispensa emissão)
                  </span>
                  <input
                    type="number"
                    min="0"
                    step="0.01"
                    value={meiDraft.comercioSemNf}
                    onChange={(e) =>
                      setMeiDraft((p) => ({ ...p, comercioSemNf: parseNum(e.target.value) }))
                    }
                    className="w-full rounded-lg border border-[#E0E4EC] dark:border-[#22314D] bg-white dark:bg-[#111F36] px-3 py-1.5 font-mono-num text-xs font-bold"
                  />
                </label>
                <label className="block space-y-1 text-xs">
                  <span className="font-semibold text-[#4B5A73] dark:text-[#B3BFD3]">
                    Comércio Com NF (documento emitido)
                  </span>
                  <input
                    type="number"
                    min="0"
                    step="0.01"
                    value={meiDraft.comercioComNf}
                    onChange={(e) =>
                      setMeiDraft((p) => ({ ...p, comercioComNf: parseNum(e.target.value) }))
                    }
                    className="w-full rounded-lg border border-[#E0E4EC] dark:border-[#22314D] bg-white dark:bg-[#111F36] px-3 py-1.5 font-mono-num text-xs font-bold"
                  />
                </label>
              </div>

              {/* Block II: Indústria */}
              <div className="rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-[#F8FAFD] dark:bg-[#0D192D] p-3.5 space-y-3">
                <div className="flex items-center justify-between border-b border-[#E0E4EC] dark:border-[#22314D] pb-2">
                  <span className="text-xs font-extrabold text-[#0B1F40] dark:text-[#F1F3F8]">
                    II — Indústria (Produtos)
                  </span>
                  <span className="text-xs font-mono-num font-extrabold text-[#0E7A4F] dark:text-[#4CC38A]">
                    {brl(meiSummary.industriaTotal)}
                  </span>
                </div>
                <label className="block space-y-1 text-xs">
                  <span className="font-semibold text-[#4B5A73] dark:text-[#B3BFD3]">
                    Indústria Sem NF (dispensa emissão)
                  </span>
                  <input
                    type="number"
                    min="0"
                    step="0.01"
                    value={meiDraft.industriaSemNf}
                    onChange={(e) =>
                      setMeiDraft((p) => ({ ...p, industriaSemNf: parseNum(e.target.value) }))
                    }
                    className="w-full rounded-lg border border-[#E0E4EC] dark:border-[#22314D] bg-white dark:bg-[#111F36] px-3 py-1.5 font-mono-num text-xs font-bold"
                  />
                </label>
                <label className="block space-y-1 text-xs">
                  <span className="font-semibold text-[#4B5A73] dark:text-[#B3BFD3]">
                    Indústria Com NF (documento emitido)
                  </span>
                  <input
                    type="number"
                    min="0"
                    step="0.01"
                    value={meiDraft.industriaComNf}
                    onChange={(e) =>
                      setMeiDraft((p) => ({ ...p, industriaComNf: parseNum(e.target.value) }))
                    }
                    className="w-full rounded-lg border border-[#E0E4EC] dark:border-[#22314D] bg-white dark:bg-[#111F36] px-3 py-1.5 font-mono-num text-xs font-bold"
                  />
                </label>
              </div>

              {/* Block III: Serviços */}
              <div className="rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-[#F8FAFD] dark:bg-[#0D192D] p-3.5 space-y-3">
                <div className="flex items-center justify-between border-b border-[#E0E4EC] dark:border-[#22314D] pb-2">
                  <span className="text-xs font-extrabold text-[#0B1F40] dark:text-[#F1F3F8]">
                    III — Prestação de Serviços
                  </span>
                  <span className="text-xs font-mono-num font-extrabold text-[#0E7A4F] dark:text-[#4CC38A]">
                    {brl(meiSummary.servicosTotal)}
                  </span>
                </div>
                <label className="block space-y-1 text-xs">
                  <span className="font-semibold text-[#4B5A73] dark:text-[#B3BFD3]">
                    Serviços Sem NF (dispensa emissão)
                  </span>
                  <input
                    type="number"
                    min="0"
                    step="0.01"
                    value={meiDraft.servicosSemNf}
                    onChange={(e) =>
                      setMeiDraft((p) => ({ ...p, servicosSemNf: parseNum(e.target.value) }))
                    }
                    className="w-full rounded-lg border border-[#E0E4EC] dark:border-[#22314D] bg-white dark:bg-[#111F36] px-3 py-1.5 font-mono-num text-xs font-bold"
                  />
                </label>
                <label className="block space-y-1 text-xs">
                  <span className="font-semibold text-[#4B5A73] dark:text-[#B3BFD3]">
                    Serviços Com NF (NFS-e emitida)
                  </span>
                  <input
                    type="number"
                    min="0"
                    step="0.01"
                    value={meiDraft.servicosComNf}
                    onChange={(e) =>
                      setMeiDraft((p) => ({ ...p, servicosComNf: parseNum(e.target.value) }))
                    }
                    className="w-full rounded-lg border border-[#E0E4EC] dark:border-[#22314D] bg-white dark:bg-[#111F36] px-3 py-1.5 font-mono-num text-xs font-bold"
                  />
                </label>
              </div>
            </div>

            {/* Despesas Comprovadas & Art. 14 IRPF Exemption Note */}
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
              <div className="rounded-xl border border-[#E0E4EC] dark:border-[#22314D] p-3.5 space-y-2.5">
                <label className="block space-y-1 text-xs">
                  <span className="font-bold text-[#0B1F40] dark:text-[#F1F3F8]">
                    Despesas Comprovadas no Mês (Livro Caixa / Compras / Aluguel / Energia)
                  </span>
                  <input
                    type="number"
                    min="0"
                    step="0.01"
                    value={meiDraft.despesasComprovadas || 0}
                    onChange={(e) =>
                      setMeiDraft((p) => ({
                        ...p,
                        despesasComprovadas: parseNum(e.target.value),
                      }))
                    }
                    className="w-full rounded-lg border border-[#E0E4EC] dark:border-[#22314D] bg-[#F4F6FA] dark:bg-[#0A1424] px-3 py-1.5 font-mono-num text-xs font-bold"
                  />
                </label>
                <label className="block space-y-1 text-xs">
                  <span className="font-bold text-[#0B1F40] dark:text-[#F1F3F8]">
                    Observações do Relatório CGSN
                  </span>
                  <input
                    type="text"
                    value={meiDraft.observacoes || ''}
                    onChange={(e) =>
                      setMeiDraft((p) => ({ ...p, observacoes: e.target.value }))
                    }
                    placeholder="Ex.: Receitas conciliadas com extrato bancário e notas anexas..."
                    className="w-full rounded-lg border border-[#E0E4EC] dark:border-[#22314D] bg-[#F4F6FA] dark:bg-[#0A1424] px-3 py-1.5 text-xs"
                  />
                </label>
              </div>

              <div className="rounded-xl border border-[#0E7A4F]/30 bg-[#0E7A4F]/5 dark:bg-[#0E7A4F]/10 p-3.5 space-y-2 text-xs">
                <div className="font-extrabold text-[#0B1F40] dark:text-[#F1F3F8]">
                  Comprovação de Isenção de IRPF na Distribuição de Lucros (Art. 14 LC 123/2006)
                </div>
                <p className="text-[#4B5A73] dark:text-[#B3BFD3] leading-relaxed">
                  Sem escrituração contábil, a parcela isenta de IRPF fica limitada à presunção (8% Comércio/Indústria e 32% Serviços):{' '}
                  <strong className="font-mono-num text-[#0B1F40] dark:text-[#F1F3F8]">
                    {brl(meiSummary.parcelaIsentaPresuncao)}
                  </strong>
                  . Com escrituração contábil regular, todo o lucro líquido real de{' '}
                  <strong className="font-mono-num text-[#0E7A4F] dark:text-[#4CC38A]">
                    {brl(meiSummary.lucroLiquidoRealMes)}
                  </strong>{' '}
                  pode ser distribuído isento de IR — protegendo{' '}
                  <strong className="font-mono-num text-[#0E7A4F] dark:text-[#4CC38A]">
                    {brl(meiSummary.economiaIsencaoComEscrituracao)}
                  </strong>{' '}
                  adicionais na Declaração de IRPF do titular.
                </p>
              </div>
            </div>
          </section>
        </div>
      )}

      {/* ===================================================================== */}
      {/* PANEL 2: SIMPLES NACIONAL — MEMÓRIA PGDAS-D & FATOR R                 */}
      {/* ===================================================================== */}
      {activeTool === 'pgdas' && (
        <div className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
            <KpiCard
              title="Anexo & Faixa Aplicados"
              value={`Anexo ${pgdasMemory.anexoAplicado}`}
              subtitle={`${pgdasMemory.faixa}ª Faixa · Nom. ${pct(pgdasMemory.aliquotaNominal)} · PD ${brl(pgdasMemory.parcelaDeduzir)}`}
              accentColor="#0B1F40"
            />
            <KpiCard
              title="Alíquota Efetiva PGDAS-D"
              value={pct(pgdasMemory.aliquotaEfetiva)}
              subtitle={`Sobre RPA de ${brl(pgdasMemory.receitaMes)}`}
              accentColor="#C9A23A"
            />
            <KpiCard
              title="Fator R (FS12 ÷ RBT12)"
              value={pgdasMemory.sujeitoFatorR ? pct(pgdasMemory.fatorRPct) : 'Não aplicável'}
              subtitle={
                pgdasMemory.sujeitoFatorR
                  ? pgdasMemory.atingiuFatorR
                    ? `≥ 28% · Economia ${brl(pgdasMemory.economiaMensalFatorR)}/mês`
                    : `< 28% · Faltam ${brl(pgdasMemory.folhaFaltanteFatorR)}`
                  : 'Enquadramento direto por CNAE'
              }
              accentColor={
                !pgdasMemory.sujeitoFatorR
                  ? '#4B5A73'
                  : pgdasMemory.atingiuFatorR
                    ? '#0E7A4F'
                    : '#B03A2E'
              }
            />
            <KpiCard
              title="DAS Líquido a Recolher"
              value={brl(pgdasMemory.dasAPagar)}
              subtitle={
                pgdasMemory.issRetidoFonte > 0
                  ? `Bruto ${brl(pgdasMemory.dasBruto)} − ISS Retido ${brl(pgdasMemory.issRetidoFonte)}`
                  : `Competência ${monthLabel(competencia)}`
              }
              accentColor="#B03A2E"
            />
          </div>

          {pgdasMemory.sublimiteIcmsIssExcedido && (
            <div className="rounded-xl border border-[#B03A2E]/40 bg-[#FEF2F2] dark:bg-[#2A1B22] px-4 py-3 flex items-center gap-2.5 text-xs font-bold text-[#B03A2E] dark:text-[#F07B6E]">
              <ShieldAlert className="h-4 w-4 shrink-0" />
              <span>
                {pgdasMemory.tetoSimplesExcedido
                  ? 'Alerta LC 123/2006: RBT12 ultrapassou R$ 4.800.000,00 (limite máximo do Simples Nacional — sujeito a desenquadramento).'
                  : 'Alerta Sublimite Estadual/Municipal: RBT12 ultrapassou R$ 3.600.000,00 — ICMS e ISS deverão ser apurados e recolhidos fora do DAS.'}
              </span>
            </div>
          )}

          <section className="rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-white dark:bg-[#111F36] p-4 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h3 className="text-sm font-extrabold text-[#0B1F40] dark:text-[#F1F3F8] flex items-center gap-2">
                  <Calculator className="h-4 w-4 text-[#8C6A12] dark:text-[#D4A437]" />
                  Memória de Cálculo PGDAS-D (LC 123/2006) — {monthLabel(competencia)}
                </h3>
                <p className="text-xs text-[#4B5A73] dark:text-[#B3BFD3]">
                  Fórmula oficial: Alíq. Efetiva = ((RBT12 × Alíq. Nominal) − Parcela a Deduzir) ÷ RBT12, com partilha completa e análise de Fator R.
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={handleAutoSuggestPgdas}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-[#F1F3F9] dark:bg-[#17263F] px-3 py-2 text-xs font-bold cursor-pointer whitespace-nowrap"
                >
                  <Sparkles className="h-3.5 w-3.5 text-[#8C6A12] dark:text-[#D4A437]" />
                  Auto-preencher dos registros
                </button>
                {onPreviewFile && (
                  <button
                    type="button"
                    onClick={() => handleExportPgdasPdf(true)}
                    className="inline-flex items-center gap-1.5 rounded-xl border border-[#E0E4EC] dark:border-[#22314D] px-3 py-2 text-xs font-bold cursor-pointer whitespace-nowrap"
                  >
                    <Eye className="h-3.5 w-3.5" />
                    Visualizar PDF
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => handleExportPgdasPdf(false)}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-[#0B1F40] dark:bg-[#D4A437] text-white dark:text-[#1A1305] px-3.5 py-2 text-xs font-bold hover:brightness-110 cursor-pointer whitespace-nowrap"
                >
                  <Download className="h-3.5 w-3.5" />
                  Baixar Memória PGDAS-D
                </button>
              </div>
            </div>

            {/* Inputs Grid */}
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3 rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-[#F8FAFD] dark:bg-[#0D192D] p-3.5">
              <label className="block space-y-1 text-xs">
                <span className="font-bold text-[#0B1F40] dark:text-[#F1F3F8]">Anexo LC 123/2006</span>
                <select
                  aria-label="Anexo Simples Nacional"
                  value={pgdasAnexo}
                  onChange={(e) => setPgdasAnexo(e.target.value as SimplesAnexo)}
                  className="w-full rounded-lg border border-[#E0E4EC] dark:border-[#22314D] bg-white dark:bg-[#111F36] px-2.5 py-1.5 text-xs font-bold"
                >
                  {(['I', 'II', 'III', 'IV', 'V'] as SimplesAnexo[]).map((ax) => (
                    <option key={ax} value={ax}>
                      {SIMPLES_ANEXO_LABELS[ax]}
                    </option>
                  ))}
                </select>
              </label>

              <label className="block space-y-1 text-xs">
                <span className="font-bold text-[#0B1F40] dark:text-[#F1F3F8]">
                  RBT12 — Receita Bruta 12 meses (R$)
                </span>
                <input
                  type="number"
                  min="0"
                  step="0.01"
                  aria-label="RBT12 Receita Bruta 12 meses"
                  value={pgdasRbt12}
                  onChange={(e) => setPgdasRbt12(parseNum(e.target.value))}
                  className="w-full rounded-lg border border-[#E0E4EC] dark:border-[#22314D] bg-white dark:bg-[#111F36] px-3 py-1.5 font-mono-num text-xs font-bold"
                />
              </label>

              <label className="block space-y-1 text-xs">
                <span className="font-bold text-[#0B1F40] dark:text-[#F1F3F8]">
                  RPA — Receita Bruta do Mês (R$)
                </span>
                <input
                  type="number"
                  min="0"
                  step="0.01"
                  aria-label="RPA Receita Bruta do Mês"
                  value={pgdasReceitaMes}
                  onChange={(e) => setPgdasReceitaMes(parseNum(e.target.value))}
                  className="w-full rounded-lg border border-[#E0E4EC] dark:border-[#22314D] bg-white dark:bg-[#111F36] px-3 py-1.5 font-mono-num text-xs font-bold"
                />
              </label>

              <label className="block space-y-1 text-xs">
                <span className="font-bold text-[#0B1F40] dark:text-[#F1F3F8]">
                  FS12 — Folha + Pró-Labore + Encargos 12m (R$)
                </span>
                <input
                  type="number"
                  min="0"
                  step="0.01"
                  aria-label="FS12 Folha de Salários 12 meses"
                  value={pgdasFolha12m}
                  onChange={(e) => setPgdasFolha12m(parseNum(e.target.value))}
                  className="w-full rounded-lg border border-[#E0E4EC] dark:border-[#22314D] bg-white dark:bg-[#111F36] px-3 py-1.5 font-mono-num text-xs font-bold"
                />
              </label>

              <label className="block space-y-1 text-xs">
                <span className="font-bold text-[#0B1F40] dark:text-[#F1F3F8]">
                  ISS Retido na Fonte pelo Tomador (R$)
                </span>
                <input
                  type="number"
                  min="0"
                  step="0.01"
                  aria-label="ISS Retido na Fonte"
                  value={pgdasIssRetido}
                  onChange={(e) => setPgdasIssRetido(parseNum(e.target.value))}
                  className="w-full rounded-lg border border-[#E0E4EC] dark:border-[#22314D] bg-white dark:bg-[#111F36] px-3 py-1.5 font-mono-num text-xs font-bold"
                />
              </label>

              <div className="flex items-end pb-1">
                <label className="inline-flex items-center gap-2 text-xs font-bold text-[#0B1F40] dark:text-[#F1F3F8] cursor-pointer">
                  <input
                    type="checkbox"
                    checked={pgdasFatorR}
                    onChange={(e) => setPgdasFatorR(e.target.checked)}
                    className="h-4 w-4 rounded accent-[#0B1F40]"
                  />
                  <span>Sujeito ao Fator R (Anexo V → III se ≥ 28%)</span>
                </label>
              </div>
            </div>

            {/* Partilha Table */}
            <div className="overflow-x-auto rounded-xl border border-[#E0E4EC] dark:border-[#22314D]">
              <table className="w-full text-xs border-collapse min-w-[600px]">
                <thead>
                  <tr className="bg-[#F1F3F9] dark:bg-[#17263F] text-left font-bold uppercase tracking-wider text-[#4B5A73] dark:text-[#B3BFD3]">
                    <th className="px-4 py-2.5">Tributo Partilhado no DAS</th>
                    <th className="px-4 py-2.5 text-right">% Partilha</th>
                    <th className="px-4 py-2.5 text-right">Alíquota Efetiva</th>
                    <th className="px-4 py-2.5 text-right">Valor Apurado (R$)</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E0E4EC] dark:divide-[#22314D]">
                  {pgdasMemory.partilha.map((item) => (
                    <tr key={item.tributo} className="hover:bg-[#F8FAFD] dark:hover:bg-[#17263F]/40">
                      <td className="px-4 py-2 font-bold text-[#0B1F40] dark:text-[#F1F3F8]">
                        {item.tributo}
                      </td>
                      <td className="px-4 py-2 text-right font-mono-num">
                        {pct(item.percentualPartilha)}
                      </td>
                      <td className="px-4 py-2 text-right font-mono-num">
                        {pct(item.aliquotaEfetivaTributo)}
                      </td>
                      <td className="px-4 py-2 text-right font-mono-num font-bold">
                        {brl(item.valor)}
                      </td>
                    </tr>
                  ))}
                  {pgdasMemory.issRetidoFonte > 0 && (
                    <tr className="bg-[#0E7A4F]/5">
                      <td className="px-4 py-2 font-bold text-[#0E7A4F] dark:text-[#4CC38A]" colSpan={3}>
                        (-) Abatimento de ISS Retido na Fonte pelo Tomador
                      </td>
                      <td className="px-4 py-2 text-right font-mono-num font-bold text-[#0E7A4F] dark:text-[#4CC38A]">
                        - {brl(pgdasMemory.issRetidoFonte)}
                      </td>
                    </tr>
                  )}
                  <tr className="bg-[#0B1F40] text-white font-extrabold">
                    <td className="px-4 py-2.5" colSpan={3}>
                      TOTAL DAS LÍQUIDO A RECOLHER ({monthLabel(competencia)} · Anexo {pgdasMemory.anexoAplicado} · Faixa {pgdasMemory.faixa})
                    </td>
                    <td className="px-4 py-2.5 text-right font-mono-num">
                      {brl(pgdasMemory.dasAPagar)}
                    </td>
                  </tr>
                </tbody>
              </table>
            </div>

            {/* Integration Actions */}
            <div className="flex flex-wrap items-center justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={handleRegisterDasAgenda}
                className="inline-flex items-center gap-1.5 rounded-xl border border-[#0E7A4F] text-[#0E7A4F] dark:text-[#4CC38A] px-3.5 py-2 text-xs font-bold hover:bg-[#0E7A4F]/10 cursor-pointer whitespace-nowrap"
              >
                <BellPlus className="h-3.5 w-3.5" />
                Registrar DAS na Agenda de Impostos
              </button>
              <button
                type="button"
                onClick={handleBookDasProvision}
                className="inline-flex items-center gap-1.5 rounded-xl bg-[#0E7A4F] text-white px-3.5 py-2 text-xs font-bold hover:brightness-110 cursor-pointer whitespace-nowrap"
              >
                <BookCheck className="h-3.5 w-3.5" />
                Contabilizar Provisão DAS (D 3.2.01.01 / C 2.1.03.01)
              </button>
            </div>
          </section>
        </div>
      )}

      {/* ===================================================================== */}
      {/* PANEL 3: LUCRO PRESUMIDO — APURAÇÃO TRIMESTRAL DE IRPJ / CSLL         */}
      {/* ===================================================================== */}
      {activeTool === 'presumido' && (
        <div className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
            <KpiCard
              title="Base Presumida IRPJ / CSLL"
              value={brl(presumedResult.basePresumidaIrpj)}
              subtitle={`Base CSLL: ${brl(presumedResult.basePresumidaCsll)}`}
              accentColor="#0B1F40"
            />
            <KpiCard
              title="IRPJ a Recolher (DARF 2089)"
              value={brl(presumedResult.irpjARecolher)}
              subtitle={
                presumedResult.adicionalIrpj10 > 0
                  ? `Inclui Adicional 10%: ${brl(presumedResult.adicionalIrpj10)}`
                  : 'Sem adicional (Base ≤ R$ 60.000)'
              }
              accentColor="#B03A2E"
            />
            <KpiCard
              title="CSLL a Recolher (DARF 2372)"
              value={brl(presumedResult.csllARecolher)}
              subtitle={
                presumedResult.permiteQuotasCsll
                  ? `Até 3 quotas de ${brl(presumedResult.valorQuotaCsll3x)}`
                  : 'Recolhimento em quota única'
              }
              accentColor="#C9A23A"
            />
            <KpiCard
              title="Total Trimestral IRPJ + CSLL"
              value={brl(presumedResult.totalIrpjCsllARecolher)}
              subtitle={`Carga efetiva: ${pct(presumedResult.cargaEfetivaSobreReceitaPct)}`}
              accentColor="#0E7A4F"
            />
          </div>

          <section className="rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-white dark:bg-[#111F36] p-4 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h3 className="text-sm font-extrabold text-[#0B1F40] dark:text-[#F1F3F8] flex items-center gap-2">
                  <Calculator className="h-4 w-4 text-[#8C6A12] dark:text-[#D4A437]" />
                  Apuração Trimestral de IRPJ e CSLL — Lucro Presumido (RIR/2018 & ECF)
                </h3>
                <p className="text-xs text-[#4B5A73] dark:text-[#B3BFD3]">
                  Encerramento em {formatDate(presumedResult.dataEncerramentoTrimestre)} · Adicional de 10% sobre base de IRPJ acima de R$ 60.000,00 no trimestre.
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <select
                  aria-label="Selecionar trimestre Lucro Presumido"
                  value={lpTrimestre}
                  onChange={(e) => setLpTrimestre(Number(e.target.value) as FiscalQuarter)}
                  className="rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-[#F4F6FA] dark:bg-[#0A1424] px-2.5 py-1.5 text-xs font-bold"
                >
                  {([1, 2, 3, 4] as FiscalQuarter[]).map((q) => (
                    <option key={q} value={q}>
                      {QUARTER_LABELS[q]}
                    </option>
                  ))}
                </select>
                <input
                  type="number"
                  aria-label="Ano exercício Lucro Presumido"
                  min={2020}
                  max={2035}
                  value={lpAno}
                  onChange={(e) => setLpAno(Number(e.target.value) || defaultYear)}
                  className="w-20 rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-[#F4F6FA] dark:bg-[#0A1424] px-2.5 py-1.5 text-xs font-mono-num font-bold"
                />
                <button
                  type="button"
                  onClick={handleLoadPresumedFromXml}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-[#F1F3F9] dark:bg-[#17263F] px-3 py-2 text-xs font-bold cursor-pointer whitespace-nowrap"
                >
                  <Sparkles className="h-3.5 w-3.5 text-[#8C6A12] dark:text-[#D4A437]" />
                  Carregar XMLs do trimestre
                </button>
                {onPreviewFile && (
                  <button
                    type="button"
                    onClick={() => handleExportPresumedPdf(true)}
                    className="inline-flex items-center gap-1.5 rounded-xl border border-[#E0E4EC] dark:border-[#22314D] px-3 py-2 text-xs font-bold cursor-pointer whitespace-nowrap"
                  >
                    <Eye className="h-3.5 w-3.5" />
                    Visualizar PDF
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => handleExportPresumedPdf(false)}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-[#0B1F40] dark:bg-[#D4A437] text-white dark:text-[#1A1305] px-3.5 py-2 text-xs font-bold hover:brightness-110 cursor-pointer whitespace-nowrap"
                >
                  <Download className="h-3.5 w-3.5" />
                  Baixar PDF Trimestral
                </button>
              </div>
            </div>

            {/* Revenues & Withholdings Grid */}
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-[#F8FAFD] dark:bg-[#0D192D] p-3.5">
              <label className="block space-y-1 text-xs">
                <span className="font-bold text-[#0B1F40] dark:text-[#F1F3F8]">
                  Comércio / Indústria (8% IR / 12% CSLL)
                </span>
                <input
                  type="number"
                  min="0"
                  step="0.01"
                  aria-label="Receita Comércio Indústria Trimestre"
                  value={lpComercio}
                  onChange={(e) => setLpComercio(parseNum(e.target.value))}
                  className="w-full rounded-lg border border-[#E0E4EC] dark:border-[#22314D] bg-white dark:bg-[#111F36] px-3 py-1.5 font-mono-num text-xs font-bold"
                />
              </label>

              <label className="block space-y-1 text-xs">
                <span className="font-bold text-[#0B1F40] dark:text-[#F1F3F8]">
                  Serviços Gerais (32% IR / 32% CSLL)
                </span>
                <input
                  type="number"
                  min="0"
                  step="0.01"
                  aria-label="Receita Serviços Gerais Trimestre"
                  value={lpServicos}
                  onChange={(e) => setLpServicos(parseNum(e.target.value))}
                  className="w-full rounded-lg border border-[#E0E4EC] dark:border-[#22314D] bg-white dark:bg-[#111F36] px-3 py-1.5 font-mono-num text-xs font-bold"
                />
              </label>

              <label className="block space-y-1 text-xs">
                <span className="font-bold text-[#0B1F40] dark:text-[#F1F3F8]">
                  Transp. Passageiros (16% IR / 12% CSLL)
                </span>
                <input
                  type="number"
                  min="0"
                  step="0.01"
                  aria-label="Receita Transporte Passageiros"
                  value={lpTranspPass}
                  onChange={(e) => setLpTranspPass(parseNum(e.target.value))}
                  className="w-full rounded-lg border border-[#E0E4EC] dark:border-[#22314D] bg-white dark:bg-[#111F36] px-3 py-1.5 font-mono-num text-xs font-bold"
                />
              </label>

              <label className="block space-y-1 text-xs">
                <span className="font-bold text-[#0B1F40] dark:text-[#F1F3F8]">
                  Serv. Hospitalares / Cargas (8% / 12%)
                </span>
                <input
                  type="number"
                  min="0"
                  step="0.01"
                  aria-label="Receita Serviços Hospitalares e Cargas"
                  value={lpHospCarga}
                  onChange={(e) => setLpHospCarga(parseNum(e.target.value))}
                  className="w-full rounded-lg border border-[#E0E4EC] dark:border-[#22314D] bg-white dark:bg-[#111F36] px-3 py-1.5 font-mono-num text-xs font-bold"
                />
              </label>

              <label className="block space-y-1 text-xs sm:col-span-2">
                <span className="font-bold text-[#0B1F40] dark:text-[#F1F3F8]">
                  Rendimentos Financeiros / Ganhos de Capital / Outras Receitas (100%)
                </span>
                <input
                  type="number"
                  min="0"
                  step="0.01"
                  aria-label="Outras Receitas e Ganhos Financeiros"
                  value={lpOutras}
                  onChange={(e) => setLpOutras(parseNum(e.target.value))}
                  className="w-full rounded-lg border border-[#E0E4EC] dark:border-[#22314D] bg-white dark:bg-[#111F36] px-3 py-1.5 font-mono-num text-xs font-bold"
                />
              </label>

              <label className="block space-y-1 text-xs">
                <span className="font-bold text-[#0E7A4F] dark:text-[#4CC38A]">
                  (-) IRRF Retido na Fonte (R$)
                </span>
                <input
                  type="number"
                  min="0"
                  step="0.01"
                  aria-label="IRRF Retido na Fonte"
                  value={lpIrrf}
                  onChange={(e) => setLpIrrf(parseNum(e.target.value))}
                  className="w-full rounded-lg border border-[#E0E4EC] dark:border-[#22314D] bg-white dark:bg-[#111F36] px-3 py-1.5 font-mono-num text-xs font-bold"
                />
              </label>

              <label className="block space-y-1 text-xs">
                <span className="font-bold text-[#0E7A4F] dark:text-[#4CC38A]">
                  (-) CSLL Retida na Fonte (R$)
                </span>
                <input
                  type="number"
                  min="0"
                  step="0.01"
                  aria-label="CSLL Retida na Fonte"
                  value={lpCsllRet}
                  onChange={(e) => setLpCsllRet(parseNum(e.target.value))}
                  className="w-full rounded-lg border border-[#E0E4EC] dark:border-[#22314D] bg-white dark:bg-[#111F36] px-3 py-1.5 font-mono-num text-xs font-bold"
                />
              </label>
            </div>

            {/* Calculation Breakdown Table */}
            <div className="overflow-x-auto rounded-xl border border-[#E0E4EC] dark:border-[#22314D]">
              <table className="w-full text-xs border-collapse min-w-[640px]">
                <thead>
                  <tr className="bg-[#F1F3F9] dark:bg-[#17263F] text-left font-bold uppercase tracking-wider text-[#4B5A73] dark:text-[#B3BFD3]">
                    <th className="px-4 py-2.5">Memória de Apuração Trimestral</th>
                    <th className="px-4 py-2.5">Regra Legal / Quotas</th>
                    <th className="px-4 py-2.5 text-right">Valor (R$)</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E0E4EC] dark:divide-[#22314D]">
                  <tr>
                    <td className="px-4 py-2 font-bold text-[#0B1F40] dark:text-[#F1F3F8]">
                      Base de Cálculo Presumida — IRPJ
                    </td>
                    <td className="px-4 py-2 text-[#4B5A73] dark:text-[#B3BFD3]">Art. 591 RIR/2018</td>
                    <td className="px-4 py-2 text-right font-mono-num font-bold">
                      {brl(presumedResult.basePresumidaIrpj)}
                    </td>
                  </tr>
                  <tr>
                    <td className="px-4 py-2">IRPJ Básico (15%)</td>
                    <td className="px-4 py-2 text-[#4B5A73] dark:text-[#B3BFD3]">15% sobre base presumida</td>
                    <td className="px-4 py-2 text-right font-mono-num">
                      {brl(presumedResult.irpjBasico15)}
                    </td>
                  </tr>
                  <tr>
                    <td className="px-4 py-2">Adicional de IRPJ (10%)</td>
                    <td className="px-4 py-2 text-[#4B5A73] dark:text-[#B3BFD3]">
                      Excedente acima de R$ 60.000,00: {brl(presumedResult.excedenteAdicionalIrpj)}
                    </td>
                    <td className="px-4 py-2 text-right font-mono-num">
                      {brl(presumedResult.adicionalIrpj10)}
                    </td>
                  </tr>
                  <tr className="bg-[#F8FAFD] dark:bg-[#17263F]/40 font-extrabold">
                    <td className="px-4 py-2.5 text-[#0B1F40] dark:text-[#F1F3F8]">
                      IRPJ Líquido a Recolher — DARF 2089
                    </td>
                    <td className="px-4 py-2.5 font-semibold text-[#4B5A73] dark:text-[#B3BFD3]">
                      {presumedResult.permiteQuotasIrpj
                        ? `Parcelável em 3 quotas de ${brl(presumedResult.valorQuotaIrpj3x)}`
                        : 'Quota única (valor < R$ 2.000,00)'}
                    </td>
                    <td className="px-4 py-2.5 text-right font-mono-num text-[#B03A2E] dark:text-[#F07B6E]">
                      {brl(presumedResult.irpjARecolher)}
                    </td>
                  </tr>
                  <tr>
                    <td className="px-4 py-2 font-bold text-[#0B1F40] dark:text-[#F1F3F8]">
                      Base de Cálculo Presumida — CSLL
                    </td>
                    <td className="px-4 py-2 text-[#4B5A73] dark:text-[#B3BFD3]">Lei nº 9.249/1995 (12% / 32% + 100%)</td>
                    <td className="px-4 py-2 text-right font-mono-num font-bold">
                      {brl(presumedResult.basePresumidaCsll)}
                    </td>
                  </tr>
                  <tr className="bg-[#F8FAFD] dark:bg-[#17263F]/40 font-extrabold">
                    <td className="px-4 py-2.5 text-[#0B1F40] dark:text-[#F1F3F8]">
                      CSLL Líquida a Recolher (9%) — DARF 2372
                    </td>
                    <td className="px-4 py-2.5 font-semibold text-[#4B5A73] dark:text-[#B3BFD3]">
                      {presumedResult.permiteQuotasCsll
                        ? `Parcelável em 3 quotas de ${brl(presumedResult.valorQuotaCsll3x)}`
                        : 'Quota única (valor < R$ 2.000,00)'}
                    </td>
                    <td className="px-4 py-2.5 text-right font-mono-num text-[#B03A2E] dark:text-[#F07B6E]">
                      {brl(presumedResult.csllARecolher)}
                    </td>
                  </tr>
                  <tr className="bg-[#0B1F40] text-white font-extrabold">
                    <td className="px-4 py-2.5" colSpan={2}>
                      TOTAL IRPJ + CSLL A RECOLHER ({presumedResult.periodoLabel})
                    </td>
                    <td className="px-4 py-2.5 text-right font-mono-num">
                      {brl(presumedResult.totalIrpjCsllARecolher)}
                    </td>
                  </tr>
                </tbody>
              </table>
            </div>

            <div className="flex flex-wrap items-center justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={handleRegisterPresumedDarfs}
                className="inline-flex items-center gap-1.5 rounded-xl border border-[#0E7A4F] text-[#0E7A4F] dark:text-[#4CC38A] px-3.5 py-2 text-xs font-bold hover:bg-[#0E7A4F]/10 cursor-pointer whitespace-nowrap"
              >
                <BellPlus className="h-3.5 w-3.5" />
                Registrar DARFs 2089 / 2372 na Agenda
              </button>
              <button
                type="button"
                onClick={handleBookPresumedProvision}
                className="inline-flex items-center gap-1.5 rounded-xl bg-[#0E7A4F] text-white px-3.5 py-2 text-xs font-bold hover:brightness-110 cursor-pointer whitespace-nowrap"
              >
                <BookCheck className="h-3.5 w-3.5" />
                Lançar Provisão Contábil (D 5.4.01.01 / C 2.1.03.03)
              </button>
            </div>
          </section>
        </div>
      )}
    </div>
  );
}
