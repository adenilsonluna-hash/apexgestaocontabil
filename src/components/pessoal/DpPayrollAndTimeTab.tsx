import { ChangeEvent, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  BookCheck,
  Calculator,
  CheckCircle2,
  Clock,
  CreditCard,
  Download,
  Eye,
  FileSpreadsheet,
  FileUp,
  Lock,
  Play,
  Unlock,
} from 'lucide-react';
import {
  AppState,
  DpPayrollBatchKind,
  HrPayrollBatch,
  HrPayrollEmployeeLine,
  HrTimeRecord,
} from '../../types/apex';
import {
  buildCompanyChargesFromBatch,
  computeCompanyPayrollBatch,
  DP_PAYROLL_BATCH_KIND_LABELS,
} from '../../utils/dpCalculations';
import {
  DpDocumentTemplateId,
  getDpDocumentTemplateMeta,
} from '../../utils/dpDocumentTemplates';
import {
  AfdImportResult,
  buildPayrollAccountingEntries,
  buildPayrollBankPaymentExport,
  parseAfdOrAejFile,
} from '../../utils/dpIntelligence';
import { generateCompanyPayrollReportPdf } from '../../utils/dpPdfExports';
import { buildPdfPreviewTarget } from '../../utils/confirmDelete';
import { brl, formatDate, monthLabel, todayIso } from '../../utils/format';
import { ClientDriveSyncHandler } from '../../utils/googleDrive';
import {
  generateCompanyPayslipsBatchPdf,
  generatePayslipPdf,
} from '../../utils/payslipPdf';
import { TAX_REGIME_SHORT_LABELS } from '../../utils/regimeObligations';
import { triggerDownload } from '../../utils/storage';
import { PreviewTarget } from '../FilePreviewModal';
import { Modal } from '../Modal';
import { PayrollCalculatorTab } from '../PayrollCalculatorTab';
import { DpDocumentTemplatePicker } from './DpDocumentTemplatePicker';
import { SectionGuideBanner } from './DpFieldHelp';

interface DpPayrollAndTimeTabProps {
  state: AppState;
  selectedClientId: string;
  competencia: string;
  actorName: string;
  canEdit: boolean;
  mode?: 'folha' | 'ponto' | 'all';
  documentTemplate: DpDocumentTemplateId;
  onChangeDocumentTemplate: (next: DpDocumentTemplateId) => void;
  onUpdateState: (updater: (prev: AppState) => AppState, auditAction?: string) => void;
  onLogDpAudit: (params: {
    clientId: string;
    operacao: string;
    moduloInterno: string;
    alvo?: string;
    detalhes?: string;
  }) => void;
  onGenerateEsocialFromClosedBatch: (batch: HrPayrollBatch) => void;
  onReopenBatchEsocial?: (batch: HrPayrollBatch, motivo: string) => void;
  onPreviewFile: (target: PreviewTarget) => void;
  onSyncFileToClientDrive?: ClientDriveSyncHandler;
  onNotify: (msg: string, isOk?: boolean) => void;
}

const PAYMENT_STATUS_META: Record<
  NonNullable<HrPayrollBatch['pagamentoStatus']>,
  { label: string; tone: string }
> = {
  calculada: { label: 'Calculada', tone: 'text-slate-600 dark:text-slate-400' },
  aprovada: { label: 'Aprovada p/ Pgto', tone: 'text-sky-700 dark:text-sky-400' },
  fechada: { label: 'Fechada', tone: 'text-amber-700 dark:text-amber-400' },
  paga: { label: 'Paga / Quitada', tone: 'text-emerald-700 dark:text-emerald-400' },
};

export function DpPayrollAndTimeTab({
  state,
  selectedClientId,
  competencia,
  actorName,
  canEdit,
  mode = 'all',
  documentTemplate,
  onChangeDocumentTemplate,
  onUpdateState,
  onLogDpAudit,
  onGenerateEsocialFromClosedBatch,
  onReopenBatchEsocial,
  onPreviewFile,
  onSyncFileToClientDrive,
  onNotify,
}: DpPayrollAndTimeTabProps) {
  const today = todayIso();
  const [innerTab, setInnerTab] = useState<'folha' | 'ponto' | 'simulador'>(
    mode === 'ponto' ? 'ponto' : 'folha',
  );
  const [batchKind, setBatchKind] = useState<DpPayrollBatchKind>('mensal');
  const [meses13, setMeses13] = useState('12');

  // Modals: Memória de Cálculo & Reabertura com Justificativa
  const [memoryLine, setMemoryLine] = useState<HrPayrollEmployeeLine | null>(null);
  const [reopenBatch, setReopenBatch] = useState<HrPayrollBatch | null>(null);
  const [reopenReason, setReopenReason] = useState('');

  // AFD / AEJ Portaria 671 parser state
  const [afdResult, setAfdResult] = useState<AfdImportResult | null>(null);

  useEffect(() => {
    if (mode === 'ponto') {
      setInnerTab('ponto');
    } else if (mode === 'folha' && innerTab === 'ponto') {
      setInnerTab('folha');
    }
  }, [mode, innerTab]);

  const activeClient = useMemo(
    () => (selectedClientId ? state.c.find((c) => c.id === selectedClientId) : undefined),
    [state.c, selectedClientId],
  );

  const companyEmployees = useMemo(
    () =>
      (state.hrEmployees || []).filter(
        (e) =>
          (!selectedClientId || e.cli === selectedClientId) &&
          e.status !== 'desligado',
      ),
    [state.hrEmployees, selectedClientId],
  );

  const scopedBatches = useMemo(
    () =>
      (state.hrPayrollBatches || [])
        .filter((b) => !selectedClientId || b.cli === selectedClientId)
        .sort(
          (a, b) =>
            b.competencia.localeCompare(a.competencia) ||
            b.atualizadoEm.localeCompare(a.atualizadoEm),
        ),
    [state.hrPayrollBatches, selectedClientId],
  );

  const currentBatch = useMemo(
    () =>
      selectedClientId
        ? (state.hrPayrollBatches || []).find(
            (b) => b.cli === selectedClientId && b.competencia === competencia && b.tipo === batchKind,
          )
        : undefined,
    [state.hrPayrollBatches, selectedClientId, competencia, batchKind],
  );

  const timeRecordsMap = useMemo(() => {
    const map = new Map<string, HrTimeRecord>();
    for (const rec of state.hrTimeRecords || []) {
      if ((!selectedClientId || rec.cli === selectedClientId) && rec.competencia === competencia) {
        map.set(rec.employeeId, rec);
      }
    }
    return map;
  }, [state.hrTimeRecords, selectedClientId, competencia]);

  const handleRunCollectivePayroll = () => {
    if (!activeClient) {
      onNotify('Selecione uma empresa cliente na barra superior para processar a folha coletiva.');
      return;
    }
    if (currentBatch?.status === 'fechada') {
      onNotify('Esta folha já está fechada. Use "Reabrir Folha" informando justificativa (gera S-1298).');
      return;
    }

    const computed = computeCompanyPayrollBatch({
      client: activeClient,
      employees: state.hrEmployees || [],
      timeRecords: state.hrTimeRecords || [],
      leaves: state.hrLeaves || [],
      unionsCct: state.hrUnionsCct || [],
      competencia,
      tipo: batchKind,
      createdBy: actorName,
      existingBatchId: currentBatch?.id,
      today,
      meses13: Number(meses13) || 12,
    });

    onUpdateState((prev) => {
      const others = (prev.hrPayrollBatches || []).filter((b) => b.id !== computed.id);
      return {
        ...prev,
        hrPayrollBatches: [computed, ...others],
      };
    }, `Processou ${DP_PAYROLL_BATCH_KIND_LABELS[batchKind]} (${monthLabel(competencia)}) — ${activeClient.nome}`);

    onLogDpAudit({
      clientId: activeClient.id,
      operacao: `Processamento de ${DP_PAYROLL_BATCH_KIND_LABELS[batchKind]}`,
      moduloInterno: 'Folha de Pagamento',
      alvo: `${monthLabel(competencia)} · ${computed.linhas.length} funcionário(s)`,
      detalhes: `Líquido ${brl(computed.totalLiquido)} · Sal. Família ${brl(computed.totalSalarioFamilia || 0)} · FGTS ${brl(computed.totalFgts)}`,
    });

    onNotify(
      `Prévia da ${DP_PAYROLL_BATCH_KIND_LABELS[batchKind]} calculada para ${computed.linhas.length} colaborador(es) de ${activeClient.nome} (Vigência ${computed.vigenciaId || '2026'}).`,
      true,
    );
  };

  const handleUpdateBatchStatus = (batch: HrPayrollBatch, nextStatus: HrPayrollBatch['status']) => {
    const client = state.c.find((c) => c.id === batch.cli);
    if (!client) return;

    const updated: HrPayrollBatch = {
      ...batch,
      status: nextStatus,
      pagamentoStatus: nextStatus === 'fechada' ? 'fechada' : batch.pagamentoStatus || 'calculada',
      atualizadoEm: today,
      ...(nextStatus === 'fechada' ? { fechadoPor: actorName, fechadoEm: today } : {}),
    };

    const generatedGuides =
      nextStatus === 'fechada'
        ? buildCompanyChargesFromBatch(updated, client, actorName, today)
        : [];

    onUpdateState((prev) => {
      const nextBatches = (prev.hrPayrollBatches || []).map((b) =>
        b.id === batch.id ? updated : b,
      );
      let nextCharges = prev.hrCharges || [];
      if (generatedGuides.length > 0) {
        const newIds = new Set(generatedGuides.map((g) => g.id));
        nextCharges = [
          ...generatedGuides,
          ...nextCharges.filter((existing) => !newIds.has(existing.id)),
        ];
      }
      return {
        ...prev,
        hrPayrollBatches: nextBatches,
        hrCharges: nextCharges,
      };
    }, `${nextStatus === 'fechada' ? 'Fechou' : 'Atualizou'} folha ${monthLabel(batch.competencia)} (${client.nome})`);

    onLogDpAudit({
      clientId: client.id,
      operacao:
        nextStatus === 'fechada'
          ? 'Fechamento de folha e geração de guias FGTS/DCTFWeb'
          : `Alteração de status da folha para ${nextStatus}`,
      moduloInterno: 'Folha de Pagamento',
      alvo: `${DP_PAYROLL_BATCH_KIND_LABELS[batch.tipo]} · ${monthLabel(batch.competencia)}`,
      detalhes: `Líquido ${brl(batch.totalLiquido)}`,
    });

    if (nextStatus === 'fechada') {
      onGenerateEsocialFromClosedBatch(updated);
      onNotify(
        `Folha ${monthLabel(batch.competencia)} fechada! Guias FGTS Digital/DCTFWeb (já com deduções de Salário-Família/Maternidade) e eventos S-1200/S-1299 preparados.`,
        true,
      );
    } else {
      onNotify(`Status da folha atualizado para "${nextStatus}".`, true);
    }
  };

  const handleConfirmReopenBatch = () => {
    if (!reopenBatch) return;
    if (reopenReason.trim().length < 5) {
      onNotify('Informe uma justificativa clara (mínimo 5 caracteres) para reabrir a folha fechada.');
      return;
    }
    const client = state.c.find((c) => c.id === reopenBatch.cli);
    const motivo = reopenReason.trim();
    const updated: HrPayrollBatch = {
      ...reopenBatch,
      status: 'previa',
      atualizadoEm: today,
      reaberturas: [
        ...(reopenBatch.reaberturas || []),
        { data: today, usuario: actorName, motivo },
      ],
    };
    onUpdateState((prev) => ({
      ...prev,
      hrPayrollBatches: (prev.hrPayrollBatches || []).map((b) =>
        b.id === reopenBatch.id ? updated : b,
      ),
    }), `Reabriu folha ${monthLabel(reopenBatch.competencia)} — ${client?.nome || ''}`);

    onLogDpAudit({
      clientId: reopenBatch.cli,
      operacao: 'Reabertura de folha fechada (S-1298)',
      moduloInterno: 'Folha de Pagamento',
      alvo: `${DP_PAYROLL_BATCH_KIND_LABELS[reopenBatch.tipo]} · ${monthLabel(reopenBatch.competencia)}`,
      detalhes: `Justificativa: ${motivo}`,
    });

    onReopenBatchEsocial?.(updated, motivo);
    setReopenBatch(null);
    setReopenReason('');
    onNotify('Folha reaberta com justificativa registrada e evento S-1298 preparado no eSocial.', true);
  };

  const handlePostToAccounting = (batch: HrPayrollBatch) => {
    const client = state.c.find((c) => c.id === batch.cli);
    if (!client) return;
    const result = buildPayrollAccountingEntries(
      batch,
      client,
      state.chartAccounts || [],
      state.journalEntries || [],
      actorName,
      today,
    );
    if (result.alreadyPosted) {
      onNotify('Esta folha já foi contabilizada anteriormente (proteção contra duplicidade ativa).', true);
      return;
    }
    onUpdateState((prev) => ({
      ...prev,
      journalEntries: [...result.entries, ...(prev.journalEntries || [])],
      hrPayrollBatches: (prev.hrPayrollBatches || []).map((b) =>
        b.id === batch.id ? { ...b, contabilizadoEm: today, contabilizadoPor: actorName } : b,
      ),
    }), `Contabilizou folha ${monthLabel(batch.competencia)} (${client.nome})`);

    onLogDpAudit({
      clientId: client.id,
      operacao: 'Contabilização automática da folha no Diário Contábil',
      moduloInterno: 'Folha → Contabilidade',
      alvo: `${monthLabel(batch.competencia)} · ${result.entries.length} lançamento(s)`,
      detalhes: `Salários, INSS, IRRF, FGTS e encargos patronais`,
    });
    onNotify(
      `Folha contabilizada com sucesso! ${result.entries.length} lançamento(s) integrados ao módulo Contabilidade (sem duplicidade).`,
      true,
    );
  };

  const handleUpdatePaymentStatus = (
    batch: HrPayrollBatch,
    nextPayStatus: NonNullable<HrPayrollBatch['pagamentoStatus']>,
  ) => {
    onUpdateState((prev) => ({
      ...prev,
      hrPayrollBatches: (prev.hrPayrollBatches || []).map((b) =>
        b.id === batch.id
          ? {
              ...b,
              pagamentoStatus: nextPayStatus,
              dataPagamento: nextPayStatus === 'paga' ? today : b.dataPagamento,
              atualizadoEm: today,
            }
          : b,
      ),
    }));
    onNotify(`Status de pagamento atualizado para "${PAYMENT_STATUS_META[nextPayStatus].label}".`, true);
  };

  const handleExportBankRelation = async (batch: HrPayrollBatch) => {
    const client = state.c.find((c) => c.id === batch.cli);
    if (!client) return;
    const out = buildPayrollBankPaymentExport(batch, client, state.hrEmployees || []);
    const rowCount = out.comDadosBancarios + out.semDadosBancarios;
    const blob = new Blob([out.csvContent], { type: 'text/csv;charset=utf-8' });
    await triggerDownload(out.filename, blob);
    onLogDpAudit({
      clientId: client.id,
      operacao: 'Exportação de relação bancária / PIX da folha',
      moduloInterno: 'Pagamentos DP',
      alvo: `${monthLabel(batch.competencia)} · ${rowCount} pagamento(s)`,
      detalhes: `Total líquido ${brl(out.totalLiquido)} · ${out.comDadosBancarios} com banco/PIX · ${out.semDadosBancarios} sem dados bancários`,
    });
    onNotify(
      `Relação Bancária / PIX (${rowCount} colaborador(es) · ${brl(out.totalLiquido)}) baixada.`,
      true,
    );
  };

  const handleSaveTimeField = (
    employeeId: string,
    clientId: string,
    patch: Partial<HrTimeRecord>,
  ) => {
    const existing = timeRecordsMap.get(employeeId);
    const merged: HrTimeRecord = {
      id: existing?.id || `tr-${clientId}-${employeeId}-${competencia}`,
      cli: clientId,
      employeeId,
      competencia,
      horasNormais: existing?.horasNormais ?? 220,
      horasExtras50: existing?.horasExtras50 ?? 0,
      horasExtras100: existing?.horasExtras100 ?? 0,
      adicionalNoturnoHoras: existing?.adicionalNoturnoHoras ?? 0,
      sobreavisoHoras: existing?.sobreavisoHoras ?? 0,
      faltasDias: existing?.faltasDias ?? 0,
      descontarDsrFaltas: existing?.descontarDsrFaltas ?? true,
      atrasosMinutos: existing?.atrasosMinutos ?? 0,
      comissoesValor: existing?.comissoesValor ?? 0,
      premioValor: existing?.premioValor ?? 0,
      quebraCaixaValor: existing?.quebraCaixaValor ?? 0,
      outrosAdicionaisValor: existing?.outrosAdicionaisValor ?? 0,
      adiantamentoValor: existing?.adiantamentoValor ?? 0,
      outrosDescontosValor: existing?.outrosDescontosValor ?? 0,
      bancoHorasSaldoAnterior: existing?.bancoHorasSaldoAnterior ?? 0,
      bancoHorasCredito: existing?.bancoHorasCredito ?? 0,
      bancoHorasDebito: existing?.bancoHorasDebito ?? 0,
      bancoHorasSaldoAtual: 0,
      ...patch,
      atualizadoEm: today,
      atualizadoPor: actorName,
    };
    merged.bancoHorasSaldoAtual = Number(
      (
        merged.bancoHorasSaldoAnterior +
        merged.bancoHorasCredito -
        merged.bancoHorasDebito
      ).toFixed(2),
    );

    onUpdateState((prev) => {
      const others = (prev.hrTimeRecords || []).filter(
        (r) => !(r.cli === clientId && r.employeeId === employeeId && r.competencia === competencia),
      );
      return {
        ...prev,
        hrTimeRecords: [merged, ...others],
      };
    });
  };

  const handleUploadAfdFile = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (!activeClient) {
      onNotify('Selecione uma empresa cliente antes de importar o arquivo AFD/AEJ/CSV.');
      e.target.value = '';
      return;
    }
    const text = await file.text();
    const parsed = parseAfdOrAejFile(
      text,
      state.hrEmployees || [],
      activeClient.id,
      competencia,
      actorName,
      today,
    );
    setAfdResult(parsed);
    if (parsed.registrosAtualizados.length > 0) {
      onUpdateState((prev) => {
        const updatedEmpIds = new Set(parsed.registrosAtualizados.map((r) => r.employeeId));
        const others = (prev.hrTimeRecords || []).filter(
          (r) => !(r.cli === activeClient.id && r.competencia === competencia && updatedEmpIds.has(r.employeeId)),
        );
        return {
          ...prev,
          hrTimeRecords: [...parsed.registrosAtualizados, ...others],
        };
      }, `Importou ponto ${parsed.formatoDetectado} (${activeClient.nome} · ${monthLabel(competencia)})`);
    }
    onNotify(parsed.resumo, parsed.inconsistencias.length === 0);
    e.target.value = '';
  };

  const handleExportCompanyPayrollPdf = async (batch: HrPayrollBatch, preview = false) => {
    const client = state.c.find((c) => c.id === batch.cli);
    if (!client) return;
    const generated = generateCompanyPayrollReportPdf(batch, client, state.config.prest, {
      template: documentTemplate,
      employees: state.hrEmployees || [],
      leaves: state.hrLeaves || [],
      vacations: state.hrVacations || [],
      terminations: state.hrTerminations || [],
      operatorName: actorName,
    });
    const tplMeta = getDpDocumentTemplateMeta(documentTemplate);
    if (preview) {
      onPreviewFile(buildPdfPreviewTarget({ name: generated.filename, blob: generated.blob }));
    } else {
      await triggerDownload(generated.filename, generated.blob);
      onNotify(`Folha de Pagamento PDF (${tplMeta.codigo} · ${monthLabel(batch.competencia)}) baixada.`, true);
    }
  };

  const handleExportCompanyPayslipsBatch = async (batch: HrPayrollBatch, preview = false) => {
    const client = state.c.find((c) => c.id === batch.cli);
    if (!client) return;
    const generated = generateCompanyPayslipsBatchPdf({
      batch,
      client,
      employees: state.hrEmployees || [],
      leaves: state.hrLeaves || [],
      provider: state.config.prest,
      template: documentTemplate,
    });
    const tplMeta = getDpDocumentTemplateMeta(documentTemplate);
    if (preview) {
      onPreviewFile(buildPdfPreviewTarget({ name: generated.filename, blob: generated.blob }));
    } else {
      await triggerDownload(generated.filename, generated.blob);
      onNotify(`Lote de Holerites PDF (${tplMeta.codigo} · ${batch.linhas.length} func.) baixado.`, true);
    }
  };

  const handleExportEmployeePayslip = async (
    batch: HrPayrollBatch,
    line: HrPayrollEmployeeLine,
    preview = false,
  ) => {
    const client = state.c.find((c) => c.id === batch.cli);
    const emp = (state.hrEmployees || []).find((e) => e.id === line.employeeId);
    if (!client) return;
    const activeLeave = (state.hrLeaves || []).find(
      (l) => l.employeeId === line.employeeId && l.status === 'ativo',
    );
    const kindMap =
      batch.tipo === 'adiantamento' || batch.tipo === 'complementar' ? 'mensal' : batch.tipo;
    const generated = generatePayslipPdf({
      client,
      employee: {
        nome: line.nome,
        cpf: line.cpf,
        cargo: line.cargo,
        dataAdmissao: emp?.dataAdmissao || today,
        salario: line.salarioBase,
        matricula: line.matricula || emp?.matricula,
        cbo: emp?.cbo,
        ctps: emp?.ctps,
        ctpsSerie: emp?.ctpsSerie,
        ctpsUf: emp?.ctpsUf,
        departamento: emp?.departamento,
        dadosBancarios: emp?.dadosBancarios,
        afastamentoAviso: activeLeave
          ? `Funcionário(a) encontra-se em afastamento desde ${formatDate(activeLeave.dataInicio)}${activeLeave.dataPrevisaoRetorno ? ` (prev. retorno ${formatDate(activeLeave.dataPrevisaoRetorno)})` : ''}.`
          : undefined,
      },
      competencia: batch.competencia,
      calc: {
        kind: kindMap,
        competencia: batch.competencia,
        vigenciaId: batch.vigenciaId || 'vig-2026-01',
        itens: line.itens,
        totalProventos: line.totalProventos,
        totalDescontos: line.totalDescontos,
        valorLiquido: line.valorLiquido,
        baseInss: line.baseInss,
        valorInss: line.valorInss,
        baseIrrf: line.baseIrrf,
        valorIrrf: line.valorIrrf,
        faixaIrrf: line.faixaIrrf,
        baseFgts: line.baseFgts,
        valorFgts: line.valorFgts,
        salarioFamiliaCotas: line.salarioFamiliaCotas || 0,
        salarioFamiliaValor: line.salarioFamiliaValor || 0,
        memoriaCalculo: line.memoriaCalculo || [],
      },
      provider: state.config.prest,
      template: documentTemplate,
    });
    const tplMeta = getDpDocumentTemplateMeta(documentTemplate);
    if (preview) {
      onPreviewFile(buildPdfPreviewTarget({ name: generated.filename, blob: generated.blob }));
    } else {
      await triggerDownload(generated.filename, generated.blob);
      onNotify(`Holerite de ${line.nome} (${tplMeta.codigo}) baixado.`, true);
    }
  };

  const visibleInnerTabs =
    mode === 'ponto'
      ? []
      : mode === 'folha'
        ? [
            { id: 'folha', label: 'Folha Coletiva, Fechamento e Pagamento', icon: FileSpreadsheet },
            { id: 'simulador', label: 'Simulador Individual e Holerite', icon: Calculator },
          ]
        : [
            { id: 'folha', label: 'Folha Coletiva e Fechamento', icon: FileSpreadsheet },
            { id: 'ponto', label: 'Jornada, Horas Extras e Ponto', icon: Clock },
            { id: 'simulador', label: 'Simulador Individual e Holerite', icon: Calculator },
          ];

  return (
    <div className="space-y-5" data-testid="dp-payroll-panel">
      {/* Sub-view selector (hidden when single-mode 'ponto') */}
      {visibleInnerTabs.length > 1 && (
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-1 p-1 rounded-lg bg-slate-100 dark:bg-slate-800">
            {visibleInnerTabs.map((tab) => {
              const Icon = tab.icon;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setInnerTab(tab.id as typeof innerTab)}
                  className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-md transition whitespace-nowrap cursor-pointer ${
                    innerTab === tab.id
                      ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-xs'
                      : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                  }`}
                >
                  <Icon className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>{tab.label}</span>
                </button>
              );
            })}
          </div>
        </div>
      )}

      {innerTab === 'folha' && (
        <div className="space-y-4">
          <SectionGuideBanner
            title="Folha de Pagamento — Cálculo Automático (Tabelas 2026 + Lei 15.270/2025)"
            description="Passo 1: Escolha o tipo de folha (Mensal, 13º, Adiantamento, Complementar ou Pró-Labore). Passo 2: Clique em Processar para conferir cada colaborador (incluindo Memória de Cálculo e Salário-Família). Passo 3: Feche a folha para gerar guias FGTS/DCTFWeb, eventos eSocial e contabilizar."
            tip="Use o botão 'Memória' na tabela para ver exatamente como INSS, IRRF, Salário-Família, Maternidade e DSR foram calculados."
          />

          <DpDocumentTemplatePicker
            value={documentTemplate}
            onChange={onChangeDocumentTemplate}
          />

          {/* Batch Controls */}
          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 flex flex-wrap items-end justify-between gap-3">
            <div className="flex flex-wrap items-end gap-3">
              <div>
                <label className="block text-[11px] font-semibold text-slate-500 dark:text-slate-400 mb-1">
                  Tipo de Processamento
                </label>
                <select
                  value={batchKind}
                  onChange={(e) => setBatchKind(e.target.value as DpPayrollBatchKind)}
                  aria-label="Tipo de folha"
                  className="px-2.5 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-white"
                >
                  {Object.entries(DP_PAYROLL_BATCH_KIND_LABELS).map(([k, lbl]) => (
                    <option key={k} value={k}>
                      {lbl}
                    </option>
                  ))}
                </select>
                <p className="mt-0.5 text-[10px] text-slate-500">
                  Mensal, Adiantamento (40%), 13º, Complementar ou Pró-Labore.
                </p>
              </div>
              {(batchKind === 'decimo_terceiro_1' || batchKind === 'decimo_terceiro_2') && (
                <div>
                  <label className="block text-[11px] font-semibold text-slate-500 dark:text-slate-400 mb-1">
                    Avos padrão (1–12)
                  </label>
                  <input
                    type="number"
                    min="1"
                    max="12"
                    value={meses13}
                    onChange={(e) => setMeses13(e.target.value)}
                    className="w-20 px-2.5 py-2 text-xs font-mono rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800"
                  />
                  <p className="mt-0.5 text-[10px] text-slate-500">Admitidos no ano ajustam automático.</p>
                </div>
              )}
              <div className="text-xs text-slate-500 dark:text-slate-400 pb-4">
                {activeClient ? (
                  <span>
                    Empresa: <strong className="text-slate-900 dark:text-white">{activeClient.nome}</strong> ·{' '}
                    {TAX_REGIME_SHORT_LABELS[activeClient.regime || 'simples_nacional']} ·{' '}
                    {companyEmployees.length} colaborador(es) ativo(s)
                  </span>
                ) : (
                  <span className="text-amber-700 dark:text-amber-400 font-medium">
                    Selecione uma empresa cliente no topo para processar a folha coletiva.
                  </span>
                )}
              </div>
            </div>

            {canEdit && (
              <button
                type="button"
                data-testid="dp-run-payroll-btn"
                onClick={handleRunCollectivePayroll}
                disabled={!activeClient}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-teal-700 hover:bg-teal-800 text-white text-xs font-semibold transition whitespace-nowrap cursor-pointer disabled:opacity-50"
              >
                <Play className="h-3.5 w-3.5" aria-hidden="true" />
                <span>
                  {currentBatch ? 'Recalcular Prévia da Empresa' : 'Processar Folha da Empresa'}
                </span>
              </button>
            )}
          </div>

          {/* Active Batch Preview & Closing */}
          {currentBatch && (
            <section
              data-testid="dp-active-payroll-batch"
              className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden"
            >
              <div className="px-4 py-3.5 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3">
                <div>
                  <div className="flex flex-wrap items-center gap-2 text-sm font-bold text-slate-900 dark:text-white">
                    <span>
                      {DP_PAYROLL_BATCH_KIND_LABELS[currentBatch.tipo]} — {monthLabel(currentBatch.competencia)}
                    </span>
                    <span
                      className={`text-xs font-semibold ${
                        currentBatch.status === 'fechada'
                          ? 'text-emerald-700 dark:text-emerald-400'
                          : currentBatch.status === 'conferida'
                            ? 'text-sky-700 dark:text-sky-400'
                            : 'text-amber-700 dark:text-amber-400'
                      }`}
                    >
                      · {currentBatch.status === 'fechada' ? 'Fechada' : currentBatch.status === 'conferida' ? 'Conferida' : 'Prévia'}
                    </span>
                    {currentBatch.pagamentoStatus && (
                      <span className={`text-xs font-semibold ${PAYMENT_STATUS_META[currentBatch.pagamentoStatus].tone}`}>
                        · Pgto: {PAYMENT_STATUS_META[currentBatch.pagamentoStatus].label}
                      </span>
                    )}
                    {currentBatch.contabilizadoEm && (
                      <span className="text-xs font-semibold text-teal-700 dark:text-teal-400">
                        · Contabilizada ({formatDate(currentBatch.contabilizadoEm)})
                      </span>
                    )}
                  </div>
                  <div className="text-xs text-slate-500 dark:text-slate-400 font-mono tabular-nums mt-0.5">
                    Proventos {brl(currentBatch.totalProventos)} · Descontos {brl(currentBatch.totalDescontos)} · Líquido {brl(currentBatch.totalLiquido)} · FGTS {brl(currentBatch.totalFgts)}
                    {(currentBatch.totalSalarioFamilia || 0) > 0 && ` · Sal. Família (-) ${brl(currentBatch.totalSalarioFamilia || 0)}`}
                    {(currentBatch.totalSalarioMaternidade || 0) > 0 && ` · Maternidade (-) ${brl(currentBatch.totalSalarioMaternidade || 0)}`}
                    {' · '}Custo Empresa {brl(currentBatch.custoTotalEmpresa)}
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    data-testid="dp-preview-payroll-pdf-btn"
                    onClick={() => handleExportCompanyPayrollPdf(currentBatch, true)}
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer whitespace-nowrap"
                  >
                    <Eye className="h-3.5 w-3.5" /> Prévia Folha
                  </button>
                  <button
                    type="button"
                    data-testid="dp-download-payroll-pdf-btn"
                    onClick={() => handleExportCompanyPayrollPdf(currentBatch, false)}
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer whitespace-nowrap"
                  >
                    <Download className="h-3.5 w-3.5" /> Folha PDF
                  </button>
                  <button
                    type="button"
                    data-testid="dp-preview-payslips-batch-btn"
                    onClick={() => handleExportCompanyPayslipsBatch(currentBatch, true)}
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-teal-200 dark:border-teal-800 text-xs font-semibold text-teal-700 dark:text-teal-300 hover:bg-teal-50 dark:hover:bg-teal-950/30 cursor-pointer whitespace-nowrap"
                  >
                    <Eye className="h-3.5 w-3.5" /> Prévia Holerites
                  </button>
                  <button
                    type="button"
                    data-testid="dp-download-payslips-batch-btn"
                    onClick={() => handleExportCompanyPayslipsBatch(currentBatch, false)}
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-teal-200 dark:border-teal-800 text-xs font-semibold text-teal-700 dark:text-teal-300 hover:bg-teal-50 dark:hover:bg-teal-950/30 cursor-pointer whitespace-nowrap"
                  >
                    <Download className="h-3.5 w-3.5" /> Holerites (Lote)
                  </button>
                  {canEdit && currentBatch.status !== 'fechada' && (
                    <>
                      <button
                        type="button"
                        onClick={() => handleUpdateBatchStatus(currentBatch, 'conferida')}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-sky-300 dark:border-sky-800 text-xs font-semibold text-sky-700 dark:text-sky-300 hover:bg-sky-50 dark:hover:bg-sky-950/30 cursor-pointer whitespace-nowrap"
                      >
                        <CheckCircle2 className="h-3.5 w-3.5" /> Conferir
                      </button>
                      <button
                        type="button"
                        data-testid="dp-close-payroll-btn"
                        onClick={() => handleUpdateBatchStatus(currentBatch, 'fechada')}
                        className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-semibold cursor-pointer whitespace-nowrap"
                      >
                        <Lock className="h-3.5 w-3.5" /> Fechar Folha e Gerar Guias
                      </button>
                    </>
                  )}
                  {canEdit && currentBatch.status === 'fechada' && (
                    <>
                      <button
                        type="button"
                        data-testid="dp-post-accounting-btn"
                        onClick={() => handlePostToAccounting(currentBatch)}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-teal-300 dark:border-teal-700 bg-teal-50/70 dark:bg-teal-950/30 text-xs font-semibold text-teal-800 dark:text-teal-200 hover:bg-teal-100 cursor-pointer whitespace-nowrap"
                      >
                        <BookCheck className="h-3.5 w-3.5" />
                        {currentBatch.contabilizadoEm ? 'Contabilizada' : 'Contabilizar Folha'}
                      </button>
                      <button
                        type="button"
                        data-testid="dp-export-bank-btn"
                        onClick={() => handleExportBankRelation(currentBatch)}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-100 cursor-pointer whitespace-nowrap"
                      >
                        <CreditCard className="h-3.5 w-3.5" /> Relação Bancária / PIX
                      </button>
                      {currentBatch.pagamentoStatus !== 'paga' && (
                        <button
                          type="button"
                          onClick={() =>
                            handleUpdatePaymentStatus(
                              currentBatch,
                              currentBatch.pagamentoStatus === 'aprovada' ? 'paga' : 'aprovada',
                            )
                          }
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-slate-900 dark:bg-sky-700 text-white text-xs font-semibold cursor-pointer whitespace-nowrap"
                        >
                          <CheckCircle2 className="h-3.5 w-3.5" />
                          {currentBatch.pagamentoStatus === 'aprovada'
                            ? 'Confirmar Pagamento'
                            : 'Aprovar Pgto'}
                        </button>
                      )}
                      <button
                        type="button"
                        data-testid="dp-reopen-payroll-btn"
                        onClick={() => {
                          setReopenBatch(currentBatch);
                          setReopenReason('');
                        }}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-amber-300 dark:border-amber-800 text-xs font-semibold text-amber-800 dark:text-amber-300 cursor-pointer whitespace-nowrap"
                      >
                        <Unlock className="h-3.5 w-3.5" /> Reabrir (S-1298)
                      </button>
                    </>
                  )}
                </div>
              </div>

              {currentBatch.alertasLegais.length > 0 && (
                <div className="px-4 py-2.5 bg-amber-50/70 dark:bg-amber-950/30 border-b border-amber-200 dark:border-amber-900/50 text-xs text-amber-900 dark:text-amber-200 flex items-start gap-2">
                  <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5" />
                  <div className="space-y-0.5">
                    {currentBatch.alertasLegais.map((alerta, i) => (
                      <div key={i}>{alerta}</div>
                    ))}
                  </div>
                </div>
              )}

              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr className="border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950/60 text-[11px] font-semibold text-slate-500">
                      <th className="py-2.5 px-4">Colaborador</th>
                      <th className="py-2.5 px-3 text-right">Salário Base</th>
                      <th className="py-2.5 px-3 text-right">Adic. / Sal. Fam.</th>
                      <th className="py-2.5 px-3 text-right">Proventos</th>
                      <th className="py-2.5 px-3 text-right">INSS</th>
                      <th className="py-2.5 px-3 text-right">IRRF</th>
                      <th className="py-2.5 px-3 text-right">FGTS</th>
                      <th className="py-2.5 px-3 text-right">Líquido</th>
                      <th className="py-2.5 px-4 text-right">Memória / Holerite</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80">
                    {currentBatch.linhas.map((line) => {
                      const extrasSum =
                        line.horasExtras50Valor +
                        line.horasExtras100Valor +
                        line.dsrValor +
                        line.adicionalNoturnoValor +
                        (line.sobreavisoValor || 0) +
                        (line.premioValor || 0) +
                        (line.quebraCaixaValor || 0) +
                        line.comissoesValor +
                        line.insalubridadeValor +
                        line.periculosidadeValor +
                        (line.salarioFamiliaValor || 0) +
                        (line.salarioMaternidadeValor || 0) +
                        line.outrosAdicionaisValor;
                      return (
                        <tr key={line.employeeId} className="hover:bg-slate-50/80 dark:hover:bg-slate-800/40">
                          <td className="py-2.5 px-4">
                            <div className="font-semibold text-slate-900 dark:text-white">
                              {line.nome}
                            </div>
                            <div className="text-[11px] text-slate-500">
                              {line.cargo}
                              {(line.salarioFamiliaCotas || 0) > 0 && (
                                <span className="text-emerald-700 dark:text-emerald-400 font-semibold ml-1">
                                  · SF ({line.salarioFamiliaCotas} cota)
                                </span>
                              )}
                              {line.alertasLegais.length > 0 && (
                                <span className="text-amber-600 dark:text-amber-400 ml-1">
                                  · {line.alertasLegais.length} alerta(s)
                                </span>
                              )}
                            </div>
                          </td>
                          <td className="py-2.5 px-3 text-right font-mono tabular-nums">
                            {brl(line.salarioBase)}
                          </td>
                          <td className="py-2.5 px-3 text-right font-mono tabular-nums text-teal-700 dark:text-teal-400">
                            {extrasSum > 0 ? brl(extrasSum) : '—'}
                          </td>
                          <td className="py-2.5 px-3 text-right font-mono tabular-nums font-semibold">
                            {brl(line.totalProventos)}
                          </td>
                          <td className="py-2.5 px-3 text-right font-mono tabular-nums text-rose-700 dark:text-rose-400">
                            {brl(line.valorInss)}
                          </td>
                          <td className="py-2.5 px-3 text-right font-mono tabular-nums text-rose-700 dark:text-rose-400">
                            {brl(line.valorIrrf)}
                          </td>
                          <td className="py-2.5 px-3 text-right font-mono tabular-nums text-slate-600 dark:text-slate-300">
                            {brl(line.valorFgts)}
                          </td>
                          <td className="py-2.5 px-3 text-right font-mono tabular-nums font-bold text-slate-900 dark:text-white">
                            {brl(line.valorLiquido)}
                          </td>
                          <td className="py-2.5 px-4 text-right">
                            <div className="inline-flex items-center gap-1">
                              <button
                                type="button"
                                data-testid={`dp-memory-btn-${line.employeeId}`}
                                onClick={() => setMemoryLine(line)}
                                title="Ver memória de cálculo detalhada"
                                aria-label={`Ver memória de cálculo de ${line.nome}`}
                                className="p-1.5 rounded-md border border-teal-200 dark:border-teal-800 text-teal-700 dark:text-teal-300 hover:bg-teal-50 dark:hover:bg-teal-950/30 cursor-pointer"
                              >
                                <Calculator className="h-3.5 w-3.5" />
                              </button>
                              <button
                                type="button"
                                onClick={() => handleExportEmployeePayslip(currentBatch, line, true)}
                                aria-label={`Visualizar holerite de ${line.nome}`}
                                className="p-1.5 rounded-md border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                              >
                                <Eye className="h-3.5 w-3.5" />
                              </button>
                              <button
                                type="button"
                                onClick={() => handleExportEmployeePayslip(currentBatch, line, false)}
                                aria-label={`Baixar holerite de ${line.nome}`}
                                className="p-1.5 rounded-md border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                              >
                                <Download className="h-3.5 w-3.5" />
                              </button>
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </section>
          )}

          {/* Historical Processed Batches */}
          <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
            <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 text-xs font-bold text-slate-900 dark:text-white">
              Histórico de Folhas Processadas por Competência ({scopedBatches.length})
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950/60 text-[11px] font-semibold text-slate-500">
                    <th className="py-2.5 px-4">Competência / Tipo</th>
                    <th className="py-2.5 px-3">Empresa</th>
                    <th className="py-2.5 px-3 text-right">Funcs.</th>
                    <th className="py-2.5 px-3 text-right">Líquido</th>
                    <th className="py-2.5 px-3 text-right">FGTS</th>
                    <th className="py-2.5 px-3 text-right">INSS Total</th>
                    <th className="py-2.5 px-3">Situação</th>
                    <th className="py-2.5 px-4 text-right">PDF / Banco</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80">
                  {scopedBatches.length === 0 ? (
                    <tr>
                      <td colSpan={8} className="py-7 px-4 text-center text-slate-500">
                        Nenhuma folha coletiva processada ainda. Selecione uma empresa e clique em &ldquo;Processar Folha da Empresa&rdquo;.
                      </td>
                    </tr>
                  ) : (
                    scopedBatches.map((batch) => {
                      const companyName = state.c.find((c) => c.id === batch.cli)?.nome || 'Empresa';
                      return (
                        <tr key={batch.id} className="hover:bg-slate-50/80 dark:hover:bg-slate-800/40">
                          <td className="py-2.5 px-4">
                            <div className="font-semibold text-slate-900 dark:text-white">
                              {monthLabel(batch.competencia)}
                            </div>
                            <div className="text-[11px] text-slate-500">
                              {DP_PAYROLL_BATCH_KIND_LABELS[batch.tipo]}
                            </div>
                          </td>
                          <td className="py-2.5 px-3 text-slate-700 dark:text-slate-300">
                            {companyName}
                          </td>
                          <td className="py-2.5 px-3 text-right font-mono tabular-nums">
                            {batch.linhas.length}
                          </td>
                          <td className="py-2.5 px-3 text-right font-mono tabular-nums font-bold">
                            {brl(batch.totalLiquido)}
                          </td>
                          <td className="py-2.5 px-3 text-right font-mono tabular-nums">
                            {brl(batch.totalFgts)}
                          </td>
                          <td className="py-2.5 px-3 text-right font-mono tabular-nums">
                            {brl(batch.totalInssSegurados + batch.totalInssPatronal + batch.totalRatTerceiros)}
                          </td>
                          <td className="py-2.5 px-3">
                            <span
                              className={`font-semibold ${
                                batch.status === 'fechada'
                                  ? 'text-emerald-700 dark:text-emerald-400'
                                  : 'text-amber-700 dark:text-amber-400'
                              }`}
                            >
                              {batch.status === 'fechada' ? 'Fechada' : 'Em conferência'}
                            </span>
                            {batch.contabilizadoEm && (
                              <div className="text-[10px] text-teal-600">Contabilizada</div>
                            )}
                          </td>
                          <td className="py-2.5 px-4 text-right">
                            <div className="inline-flex items-center gap-1">
                              <button
                                type="button"
                                onClick={() => handleExportCompanyPayrollPdf(batch, false)}
                                className="inline-flex items-center gap-1 px-2 py-1 rounded-md border border-slate-200 dark:border-slate-700 text-[11px] font-semibold hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                              >
                                <Download className="h-3 w-3" /> Folha
                              </button>
                              <button
                                type="button"
                                onClick={() => handleExportCompanyPayslipsBatch(batch, false)}
                                className="inline-flex items-center gap-1 px-2 py-1 rounded-md border border-teal-200 dark:border-teal-800 text-[11px] font-semibold text-teal-700 dark:text-teal-300 hover:bg-teal-50 dark:hover:bg-teal-950/30 cursor-pointer"
                              >
                                <Download className="h-3 w-3" /> Holerites
                              </button>
                            </div>
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
          </section>
        </div>
      )}

      {innerTab === 'ponto' && (
        <div className="space-y-4">
          <SectionGuideBanner
            title={`Ponto, Jornada e Variáveis da Folha — ${monthLabel(competencia)}`}
            description="Lance horas extras, adicional noturno, sobreaviso, faltas, prêmios (Art. 457 §2º) e banco de horas, ou importe arquivos de relógio de ponto AFD/AEJ (Portaria MTP 671/2021)."
            tip="Tudo o que você digitar aqui entra automaticamente no próximo processamento da Folha Coletiva."
          />

          {/* AFD / AEJ Portaria 671 Importer */}
          <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h4 className="text-xs font-bold text-slate-900 dark:text-white flex items-center gap-1.5">
                  <FileUp className="h-4 w-4 text-teal-600" />
                  <span>Importar Espelho de Ponto — AFD / AEJ / CSV (Portaria MTP 671/2021)</span>
                </h4>
                <p className="text-[11px] text-slate-500">
                  Dica: envie o arquivo .txt/.afd do REP-C/REP-P ou planilha .csv para detectar automaticamente batida ímpar, HE acima de 2h/dia (Art. 59 CLT) e interjornada inferior a 11h (Art. 66 CLT).
                </p>
              </div>
              <label className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-900 dark:bg-teal-700 text-white text-xs font-semibold cursor-pointer hover:bg-slate-800 whitespace-nowrap">
                <FileUp className="h-3.5 w-3.5" />
                <span>Selecionar AFD / AEJ / CSV</span>
                <input
                  type="file"
                  accept=".txt,.afd,.aej,.csv"
                  onChange={handleUploadAfdFile}
                  className="hidden"
                />
              </label>
            </div>

            {afdResult && (
              <div className="rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/60 p-3 text-xs space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2 font-semibold text-slate-800 dark:text-slate-100">
                  <span>
                    {afdResult.formatoDetectado}: {afdResult.linhasLidas} linha(s) lida(s) ·{' '}
                    {afdResult.registrosAtualizados.length} espelho(s) atualizado(s)
                  </span>
                  <span
                    className={
                      afdResult.inconsistencias.length > 0
                        ? 'text-amber-700 dark:text-amber-400'
                        : 'text-emerald-700 dark:text-emerald-400'
                    }
                  >
                    {afdResult.inconsistencias.length} inconsistência(s)
                  </span>
                </div>
                {afdResult.inconsistencias.length > 0 && (
                  <div className="space-y-1 text-[11px] text-amber-800 dark:text-amber-300">
                    {afdResult.inconsistencias.slice(0, 6).map((inc, idx) => (
                      <div key={idx}>
                        • [{inc.tipo}] {inc.employeeName} ({inc.data}): {inc.mensagem}
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}
          </section>

          <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
            <div className="px-4 py-3.5 border-b border-slate-200 dark:border-slate-800">
              <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                Lançamento Rápido de Jornada, Variáveis e Banco de Horas — {monthLabel(competencia)}
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Dica: &ldquo;Prêmio (457 §2º)&rdquo; não incide INSS/FGTS; &ldquo;Desc. DSR&rdquo; desconta automaticamente o DSR quando há faltas injustificadas.
              </p>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950/60 text-[11px] font-semibold text-slate-500">
                    <th className="py-2.5 px-4">Colaborador / Empresa</th>
                    <th className="py-2.5 px-2 text-right">HE 50% (h)</th>
                    <th className="py-2.5 px-2 text-right">HE 100% (h)</th>
                    <th className="py-2.5 px-2 text-right">Noturno (h)</th>
                    <th className="py-2.5 px-2 text-right">Sobreav. (h)</th>
                    <th className="py-2.5 px-2 text-right">Faltas (d)</th>
                    <th className="py-2.5 px-2 text-center">Desc. DSR</th>
                    <th className="py-2.5 px-2 text-right">Comiss. (R$)</th>
                    <th className="py-2.5 px-2 text-right">Prêmio (R$)</th>
                    <th className="py-2.5 px-2 text-right">Adiant. (R$)</th>
                    <th className="py-2.5 px-2 text-right">BH Créd./Déb.</th>
                    <th className="py-2.5 px-4 text-right">Saldo BH</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80">
                  {companyEmployees.length === 0 ? (
                    <tr>
                      <td colSpan={12} className="py-8 px-4 text-center text-slate-500">
                        Nenhum funcionário ativo neste escopo para lançamento de ponto.
                      </td>
                    </tr>
                  ) : (
                    companyEmployees.map((emp) => {
                      const tr = timeRecordsMap.get(emp.id);
                      const companyName = state.c.find((c) => c.id === emp.cli)?.nome || '';
                      return (
                        <tr key={emp.id} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/30">
                          <td className="py-2 px-4">
                            <div className="font-semibold text-slate-900 dark:text-white">{emp.nome}</div>
                            <div className="text-[11px] text-slate-500">{companyName}</div>
                          </td>
                          <td className="py-2 px-2 text-right">
                            <input
                              type="number"
                              step="0.5"
                              min="0"
                              disabled={!canEdit}
                              value={tr?.horasExtras50 ?? 0}
                              onChange={(e) =>
                                handleSaveTimeField(emp.id, emp.cli, {
                                  horasExtras50: Number(e.target.value) || 0,
                                })
                              }
                              aria-label={`Horas extras 50% de ${emp.nome}`}
                              className="w-14 px-1.5 py-1 text-right font-mono rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950"
                            />
                          </td>
                          <td className="py-2 px-2 text-right">
                            <input
                              type="number"
                              step="0.5"
                              min="0"
                              disabled={!canEdit}
                              value={tr?.horasExtras100 ?? 0}
                              onChange={(e) =>
                                handleSaveTimeField(emp.id, emp.cli, {
                                  horasExtras100: Number(e.target.value) || 0,
                                })
                              }
                              aria-label={`Horas extras 100% de ${emp.nome}`}
                              className="w-14 px-1.5 py-1 text-right font-mono rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950"
                            />
                          </td>
                          <td className="py-2 px-2 text-right">
                            <input
                              type="number"
                              step="0.5"
                              min="0"
                              disabled={!canEdit}
                              value={tr?.adicionalNoturnoHoras ?? 0}
                              onChange={(e) =>
                                handleSaveTimeField(emp.id, emp.cli, {
                                  adicionalNoturnoHoras: Number(e.target.value) || 0,
                                })
                              }
                              aria-label={`Horas noturnas de ${emp.nome}`}
                              className="w-14 px-1.5 py-1 text-right font-mono rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950"
                            />
                          </td>
                          <td className="py-2 px-2 text-right">
                            <input
                              type="number"
                              step="0.5"
                              min="0"
                              disabled={!canEdit}
                              value={tr?.sobreavisoHoras ?? 0}
                              onChange={(e) =>
                                handleSaveTimeField(emp.id, emp.cli, {
                                  sobreavisoHoras: Number(e.target.value) || 0,
                                })
                              }
                              aria-label={`Horas de sobreaviso de ${emp.nome}`}
                              className="w-14 px-1.5 py-1 text-right font-mono rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950"
                            />
                          </td>
                          <td className="py-2 px-2 text-right">
                            <input
                              type="number"
                              step="1"
                              min="0"
                              max="30"
                              disabled={!canEdit}
                              value={tr?.faltasDias ?? 0}
                              onChange={(e) =>
                                handleSaveTimeField(emp.id, emp.cli, {
                                  faltasDias: Number(e.target.value) || 0,
                                })
                              }
                              aria-label={`Faltas em dias de ${emp.nome}`}
                              className="w-12 px-1.5 py-1 text-right font-mono rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950"
                            />
                          </td>
                          <td className="py-2 px-2 text-center">
                            <input
                              type="checkbox"
                              disabled={!canEdit}
                              checked={tr?.descontarDsrFaltas ?? true}
                              onChange={(e) =>
                                handleSaveTimeField(emp.id, emp.cli, {
                                  descontarDsrFaltas: e.target.checked,
                                })
                              }
                              aria-label={`Descontar DSR sobre faltas de ${emp.nome}`}
                            />
                          </td>
                          <td className="py-2 px-2 text-right">
                            <input
                              type="number"
                              step="0.01"
                              min="0"
                              disabled={!canEdit}
                              value={tr?.comissoesValor ?? 0}
                              onChange={(e) =>
                                handleSaveTimeField(emp.id, emp.cli, {
                                  comissoesValor: Number(e.target.value) || 0,
                                })
                              }
                              aria-label={`Comissões de ${emp.nome}`}
                              className="w-20 px-1.5 py-1 text-right font-mono rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950"
                            />
                          </td>
                          <td className="py-2 px-2 text-right">
                            <input
                              type="number"
                              step="0.01"
                              min="0"
                              disabled={!canEdit}
                              value={tr?.premioValor ?? 0}
                              onChange={(e) =>
                                handleSaveTimeField(emp.id, emp.cli, {
                                  premioValor: Number(e.target.value) || 0,
                                })
                              }
                              aria-label={`Prêmio Art. 457 de ${emp.nome}`}
                              className="w-20 px-1.5 py-1 text-right font-mono rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950"
                            />
                          </td>
                          <td className="py-2 px-2 text-right">
                            <input
                              type="number"
                              step="0.01"
                              min="0"
                              disabled={!canEdit}
                              value={tr?.adiantamentoValor ?? 0}
                              onChange={(e) =>
                                handleSaveTimeField(emp.id, emp.cli, {
                                  adiantamentoValor: Number(e.target.value) || 0,
                                })
                              }
                              aria-label={`Adiantamento de ${emp.nome}`}
                              className="w-20 px-1.5 py-1 text-right font-mono rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950"
                            />
                          </td>
                          <td className="py-2 px-2 text-right">
                            <div className="inline-flex items-center gap-1">
                              <input
                                type="number"
                                step="0.5"
                                min="0"
                                disabled={!canEdit}
                                value={tr?.bancoHorasCredito ?? 0}
                                onChange={(e) =>
                                  handleSaveTimeField(emp.id, emp.cli, {
                                    bancoHorasCredito: Number(e.target.value) || 0,
                                  })
                                }
                                title="Crédito banco de horas"
                                aria-label={`Crédito banco de horas de ${emp.nome}`}
                                className="w-12 px-1 py-1 text-right font-mono rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950"
                              />
                              <input
                                type="number"
                                step="0.5"
                                min="0"
                                disabled={!canEdit}
                                value={tr?.bancoHorasDebito ?? 0}
                                onChange={(e) =>
                                  handleSaveTimeField(emp.id, emp.cli, {
                                    bancoHorasDebito: Number(e.target.value) || 0,
                                  })
                                }
                                title="Débito banco de horas"
                                aria-label={`Débito banco de horas de ${emp.nome}`}
                                className="w-12 px-1 py-1 text-right font-mono rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950"
                              />
                            </div>
                          </td>
                          <td className="py-2 px-4 text-right font-mono tabular-nums font-bold">
                            <span
                              className={
                                (tr?.bancoHorasSaldoAtual ?? 0) < 0
                                  ? 'text-rose-600'
                                  : 'text-teal-700 dark:text-teal-400'
                              }
                            >
                              {(tr?.bancoHorasSaldoAtual ?? 0).toFixed(1)}h
                            </span>
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
          </section>
        </div>
      )}

      {innerTab === 'simulador' && (
        <div className="space-y-4">
          <DpDocumentTemplatePicker
            value={documentTemplate}
            onChange={onChangeDocumentTemplate}
            compact
          />
          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
            <PayrollCalculatorTab
              state={state}
              scopeClientId={selectedClientId || undefined}
              documentTemplate={documentTemplate}
              onUpdateState={onUpdateState}
              onSyncFileToClientDrive={onSyncFileToClientDrive}
              onPreviewFile={onPreviewFile}
              onNotify={onNotify}
            />
          </div>
        </div>
      )}

      {/* Memória de Cálculo Modal */}
      <Modal
        open={Boolean(memoryLine)}
        onClose={() => setMemoryLine(null)}
        title={`Memória de Cálculo Auditável — ${memoryLine?.nome || ''}`}
        maxWidthClass="max-w-2xl"
      >
        {memoryLine && (
          <div className="space-y-3 text-xs" data-testid="dp-memory-modal-body">
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 p-3 rounded-lg bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700 font-mono tabular-nums">
              <div>
                <div className="font-sans text-[10px] text-slate-500">Proventos</div>
                <div className="font-bold text-slate-900 dark:text-white">{brl(memoryLine.totalProventos)}</div>
              </div>
              <div>
                <div className="font-sans text-[10px] text-slate-500">INSS / IRRF</div>
                <div className="font-bold text-rose-700 dark:text-rose-400">
                  {brl(memoryLine.valorInss)} / {brl(memoryLine.valorIrrf)}
                </div>
              </div>
              <div>
                <div className="font-sans text-[10px] text-slate-500">FGTS (8%)</div>
                <div className="font-bold text-teal-700 dark:text-teal-400">{brl(memoryLine.valorFgts)}</div>
              </div>
              <div>
                <div className="font-sans text-[10px] text-slate-500">Líquido</div>
                <div className="font-bold text-emerald-700 dark:text-emerald-400">{brl(memoryLine.valorLiquido)}</div>
              </div>
            </div>

            <div className="space-y-1.5">
              <div className="font-bold text-slate-800 dark:text-slate-200">
                Passo a passo do cálculo ({memoryLine.faixaIrrf})
              </div>
              <ul className="space-y-1 rounded-lg border border-slate-200 dark:border-slate-800 p-3 bg-white dark:bg-slate-950 font-mono text-[11px] leading-relaxed">
                {(memoryLine.memoriaCalculo || []).length === 0 ? (
                  <li className="text-slate-500 font-sans">
                    Recalcule a folha para gerar a memória detalhada desta competência.
                  </li>
                ) : (
                  (memoryLine.memoriaCalculo || []).map((step, idx) => (
                    <li key={idx} className="text-slate-700 dark:text-slate-300">
                      {idx + 1}. {step}
                    </li>
                  ))
                )}
              </ul>
            </div>

            {memoryLine.alertasLegais.length > 0 && (
              <div className="rounded-lg border border-amber-200 dark:border-amber-800 bg-amber-50/70 dark:bg-amber-950/30 p-3 text-amber-900 dark:text-amber-200 space-y-1">
                <div className="font-bold">Alertas Legais / Conferência</div>
                {memoryLine.alertasLegais.map((a, idx) => (
                  <div key={idx}>• {a}</div>
                ))}
              </div>
            )}
          </div>
        )}
      </Modal>

      {/* Mandatory Reopen Justification Modal (S-1298) */}
      <Modal
        open={Boolean(reopenBatch)}
        onClose={() => setReopenBatch(null)}
        title={`Reabrir Folha Fechada (eSocial S-1298)`}
      >
        <div className="space-y-3 text-xs">
          <p className="text-slate-600 dark:text-slate-300">
            Reabrir uma folha já fechada registra justificativa na trilha de auditoria e prepara automaticamente o evento <strong>S-1298 (Reabertura dos Eventos Periódicos)</strong> no eSocial.
          </p>
          <div>
            <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-300 mb-1">
              Justificativa Obrigatória da Reabertura *
            </label>
            <textarea
              rows={3}
              value={reopenReason}
              onChange={(e) => setReopenReason(e.target.value)}
              placeholder="Ex.: Inclusão de atestado/horas extras entregues após o fechamento."
              className="w-full px-2.5 py-2 rounded-lg border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900"
            />
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setReopenBatch(null)}
              className="px-3.5 py-2 rounded-lg border border-slate-300 dark:border-slate-700 font-semibold cursor-pointer"
            >
              Cancelar
            </button>
            <button
              type="button"
              onClick={handleConfirmReopenBatch}
              className="px-4 py-2 rounded-lg bg-amber-600 hover:bg-amber-700 text-white font-semibold cursor-pointer"
            >
              Confirmar Reabertura e Gerar S-1298
            </button>
          </div>
        </div>
      </Modal>
    </div>
  );
}

