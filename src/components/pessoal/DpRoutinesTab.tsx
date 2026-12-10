import { FormEvent, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  CalendarClock,
  CheckCircle2,
  Download,
  Eye,
  Gift,
  HeartPulse,
  Plus,
  UserMinus,
} from 'lucide-react';
import {
  AppState,
  HrEmployee,
  HrLeaveReason,
  HrLeaveRecord,
  HrNoticeType,
  HrTerminationReason,
  HrTerminationRecord,
  HrVacationRecord,
  PessoalSubView,
} from '../../types/apex';
import {
  calculateAutomatic13thAvos,
  calculateTerminationValues,
  calculateVacationValues,
  DP_LEAVE_REASONS,
  evaluateEmployeeVacationAlert,
} from '../../utils/dpCalculations';
import {
  DpDocumentTemplateId,
  getDpDocumentTemplateMeta,
} from '../../utils/dpDocumentTemplates';
import { generateTrctPdf, generateVacationReceiptPdf } from '../../utils/dpPdfExports';
import { buildPdfPreviewTarget } from '../../utils/confirmDelete';
import { brl, formatDate, monthLabel, todayIso, uid } from '../../utils/format';
import { HR_NOTICE_LABELS, HR_TERMINATION_REASON_LABELS } from '../../utils/hr';
import { triggerDownload } from '../../utils/storage';
import { PreviewTarget } from '../FilePreviewModal';
import { DpDocumentTemplatePicker } from './DpDocumentTemplatePicker';
import { SectionGuideBanner } from './DpFieldHelp';

interface DpRoutinesTabProps {
  state: AppState;
  selectedClientId: string;
  competencia?: string;
  actorName: string;
  canEdit: boolean;
  mode?: 'ferias_decimo' | 'rescisoes_afastamentos' | 'all';
  documentTemplate: DpDocumentTemplateId;
  onChangeDocumentTemplate: (next: DpDocumentTemplateId) => void;
  onPreviewFile: (target: PreviewTarget) => void;
  onUpdateState: (updater: (prev: AppState) => AppState, auditAction?: string) => void;
  onLogDpAudit: (params: {
    clientId: string;
    operacao: string;
    moduloInterno: string;
    alvo?: string;
    detalhes?: string;
  }) => void;
  onQueueEsocialRoutine: (params: {
    code: 'S-2230' | 'S-2299' | 'S-2399';
    employee: HrEmployee;
    leave?: HrLeaveRecord;
    termination?: HrTerminationRecord;
  }) => void;
  onNavigateTab?: (tab: PessoalSubView) => void;
  onNotify: (msg: string, isOk?: boolean) => void;
}

const addDays = (iso: string, days: number): string => {
  const d = new Date(`${iso.slice(0, 10)}T12:00:00Z`);
  if (Number.isNaN(d.getTime())) return iso;
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
};

export function DpRoutinesTab({
  state,
  selectedClientId,
  competencia,
  actorName,
  canEdit,
  mode = 'all',
  documentTemplate,
  onChangeDocumentTemplate,
  onPreviewFile,
  onUpdateState,
  onLogDpAudit,
  onQueueEsocialRoutine,
  onNavigateTab,
  onNotify,
}: DpRoutinesTabProps) {
  const today = todayIso();
  const activeCompetencia = competencia || today.slice(0, 7);

  const [routineTab, setRoutineTab] = useState<'ferias' | 'decimo' | 'rescisoes' | 'afastamentos'>(
    mode === 'rescisoes_afastamentos' ? 'rescisoes' : 'ferias',
  );

  useEffect(() => {
    if (mode === 'ferias_decimo' && routineTab !== 'ferias' && routineTab !== 'decimo') {
      setRoutineTab('ferias');
    } else if (
      mode === 'rescisoes_afastamentos' &&
      routineTab !== 'rescisoes' &&
      routineTab !== 'afastamentos'
    ) {
      setRoutineTab('rescisoes');
    }
  }, [mode, routineTab]);

  const activeEmployees = useMemo(
    () =>
      (state.hrEmployees || []).filter(
        (e) => (!selectedClientId || e.cli === selectedClientId) && e.status !== 'desligado',
      ),
    [state.hrEmployees, selectedClientId],
  );

  // Vacation form state
  const [vacEmpId, setVacEmpId] = useState(activeEmployees[0]?.id || '');
  const [vacStart, setVacStart] = useState(addDays(today, 30));
  const [vacDiasGozo, setVacDiasGozo] = useState('20');
  const [vacAbonoDias, setVacAbonoDias] = useState('10');
  const [vacAdiantar13, setVacAdiantar13] = useState(false);
  const [vacEmDobro, setVacEmDobro] = useState(false);
  const [vacMediaVariaveis, setVacMediaVariaveis] = useState('0');
  const [vacFracionamento, setVacFracionamento] = useState<'' | '1' | '2' | '3'>('');
  const [vacColetiva, setVacColetiva] = useState(false);

  const selectedVacEmp = useMemo(
    () => activeEmployees.find((e) => e.id === vacEmpId) || activeEmployees[0],
    [activeEmployees, vacEmpId],
  );

  const vacPreview = useMemo(() => {
    if (!selectedVacEmp) return null;
    return calculateVacationValues({
      salario: selectedVacEmp.salario,
      diasGozo: Number(vacDiasGozo) || 20,
      abonoPecuniarioDias: Number(vacAbonoDias) || 0,
      adiantar13: vacAdiantar13,
      dependentes: selectedVacEmp.dependentes,
      tipoContrato: selectedVacEmp.tipoContrato,
      competencia: activeCompetencia,
      inicioGozo: vacStart,
      emDobro: vacEmDobro,
      mediaVariaveis: Number(vacMediaVariaveis) || 0,
      fracionamento:
        vacFracionamento === '1'
          ? '1_periodo'
          : vacFracionamento === '2'
            ? '2_periodo'
            : vacFracionamento === '3'
              ? '3_periodo'
              : undefined,
      coletiva: vacColetiva,
    });
  }, [
    selectedVacEmp,
    vacDiasGozo,
    vacAbonoDias,
    vacAdiantar13,
    activeCompetencia,
    vacStart,
    vacEmDobro,
    vacMediaVariaveis,
    vacFracionamento,
    vacColetiva,
  ]);

  // Leave form state
  const [leaveEmpId, setLeaveEmpId] = useState(activeEmployees[0]?.id || '');
  const [leaveReason, setLeaveReason] = useState<HrLeaveReason>('auxilio_doenca');
  const [leaveStart, setLeaveStart] = useState(today);
  const [leaveExpectedReturn, setLeaveExpectedReturn] = useState(addDays(today, 20));
  const [leaveCid, setLeaveCid] = useState('');
  const [leaveInssNum, setLeaveInssNum] = useState('');
  const [leaveObs, setLeaveObs] = useState('');

  // Termination (TRCT) form state
  const [termEmpId, setTermEmpId] = useState(activeEmployees[0]?.id || '');
  const [termReason, setTermReason] = useState<HrTerminationReason>('sem_justa_causa');
  const [termNotice, setTermNotice] = useState<HrNoticeType>('indenizado');
  const [termNoticeDate, setTermNoticeDate] = useState(today);
  const [termDate, setTermDate] = useState(today);
  const [termDataFimContrato, setTermDataFimContrato] = useState('');
  const [termFeriasVencDias, setTermFeriasVencDias] = useState('0');
  const [termMediaVariaveis, setTermMediaVariaveis] = useState('0');
  const [termSaldoFgts, setTermSaldoFgts] = useState('');
  const [termOutrosDesc, setTermOutrosDesc] = useState('0');

  const selectedTermEmp = useMemo(
    () => activeEmployees.find((e) => e.id === termEmpId) || activeEmployees[0],
    [activeEmployees, termEmpId],
  );

  const termPreview = useMemo(() => {
    if (!selectedTermEmp) return null;
    return calculateTerminationValues({
      employee: selectedTermEmp,
      motivo: termReason,
      avisoPrevio: termNotice,
      dataAviso: termNoticeDate,
      dataDesligamento: termDate,
      dataFimContrato: termDataFimContrato || undefined,
      feriasVencidasDias: Number(termFeriasVencDias) || 0,
      mediaVariaveis: Number(termMediaVariaveis) || 0,
      saldoFgtsBase: termSaldoFgts ? Number(termSaldoFgts) : undefined,
      outrosDescontos: Number(termOutrosDesc) || 0,
    });
  }, [
    selectedTermEmp,
    termReason,
    termNotice,
    termNoticeDate,
    termDate,
    termDataFimContrato,
    termFeriasVencDias,
    termMediaVariaveis,
    termSaldoFgts,
    termOutrosDesc,
  ]);

  const scopedVacations = useMemo(
    () =>
      (state.hrVacations || []).filter(
        (v) => !selectedClientId || v.cli === selectedClientId,
      ),
    [state.hrVacations, selectedClientId],
  );

  const scopedLeaves = useMemo(
    () =>
      (state.hrLeaves || []).filter(
        (l) => !selectedClientId || l.cli === selectedClientId,
      ),
    [state.hrLeaves, selectedClientId],
  );

  const scopedTerminations = useMemo(
    () =>
      (state.hrTerminations || []).filter(
        (t) => !selectedClientId || t.cli === selectedClientId,
      ),
    [state.hrTerminations, selectedClientId],
  );

  const handleSaveVacation = (e: FormEvent) => {
    e.preventDefault();
    if (!selectedVacEmp || !vacPreview) return;

    const alert = evaluateEmployeeVacationAlert(selectedVacEmp, state.hrVacations || [], today);
    const diasGozo = Math.max(5, Math.min(30, Number(vacDiasGozo) || 20));
    const abonoDias = Math.max(0, Math.min(10, Number(vacAbonoDias) || 0));

    const record: HrVacationRecord = {
      id: uid(),
      cli: selectedVacEmp.cli,
      employeeId: selectedVacEmp.id,
      funcionarioNome: selectedVacEmp.nome,
      inicioAquisitivo: alert?.inicioAquisitivo || selectedVacEmp.dataAdmissao,
      fimAquisitivo: alert?.fimAquisitivo || addDays(selectedVacEmp.dataAdmissao, 364),
      limiteConcessivo: alert?.limiteConcessivo || addDays(selectedVacEmp.dataAdmissao, 729),
      inicioGozo: vacStart,
      fimGozo: addDays(vacStart, diasGozo - 1),
      diasGozo,
      abonoPecuniarioDias: abonoDias,
      adiantar13: vacAdiantar13,
      emDobro: vacEmDobro,
      coletiva: vacColetiva,
      fracionamento: vacFracionamento ? (Number(vacFracionamento) as 1 | 2 | 3) : undefined,
      ...vacPreview,
      mediaVariaveis: Number(vacMediaVariaveis) || 0,
      status: vacStart <= today ? 'em_gozo' : 'programada',
      criadoEm: today,
      criadoPor: actorName,
    };

    onUpdateState((prev) => ({
      ...prev,
      hrVacations: [record, ...(prev.hrVacations || [])],
      hrEmployees: (prev.hrEmployees || []).map((emp) =>
        emp.id === selectedVacEmp.id
          ? {
              ...emp,
              status: record.status === 'em_gozo' ? 'ferias' : emp.status,
              historicoFuncional: [
                {
                  id: uid(),
                  data: today,
                  tipo: 'ferias',
                  descricao: `Férias programadas (${diasGozo}d gozo${abonoDias > 0 ? ` + ${abonoDias}d abono` : ''}${vacEmDobro ? ' · EM DOBRO' : ''}) — Líq. ${brl(record.valorLiquido)}`,
                  usuario: actorName,
                },
                ...(emp.historicoFuncional || []),
              ],
            }
          : emp,
      ),
    }), `Programou férias de ${selectedVacEmp.nome}`);

    onLogDpAudit({
      clientId: selectedVacEmp.cli,
      operacao: 'Programação e cálculo de férias / abono pecuniário',
      moduloInterno: 'Férias',
      alvo: selectedVacEmp.nome,
      detalhes: `${diasGozo}d + ${abonoDias}d abono · Líq. ${brl(record.valorLiquido)}`,
    });

    onQueueEsocialRoutine({ code: 'S-2230', employee: selectedVacEmp });
    onNotify(`Férias de ${selectedVacEmp.nome} calculadas e evento S-2230 preparado.`, true);
  };

  const handleSaveLeave = (e: FormEvent) => {
    e.preventDefault();
    const emp = activeEmployees.find((item) => item.id === leaveEmpId) || activeEmployees[0];
    if (!emp) return;
    const reasonMeta = DP_LEAVE_REASONS[leaveReason];

    const record: HrLeaveRecord = {
      id: uid(),
      cli: emp.cli,
      employeeId: emp.id,
      funcionarioNome: emp.nome,
      motivo: leaveReason,
      codigoEsocial: reasonMeta.codigoEsocial,
      dataInicio: leaveStart,
      dataPrevisaoRetorno: leaveExpectedReturn || undefined,
      diasEmpresa: reasonMeta.empresaDiasPadrao,
      cid: leaveCid.trim() || undefined,
      numeroBeneficioInss: leaveInssNum.trim() || undefined,
      status: 'ativo',
      observacoes: leaveObs.trim() || undefined,
      criadoEm: today,
      criadoPor: actorName,
    };

    onUpdateState((prev) => ({
      ...prev,
      hrLeaves: [record, ...(prev.hrLeaves || [])],
      hrEmployees: (prev.hrEmployees || []).map((item) =>
        item.id === emp.id
          ? {
              ...item,
              status: 'afastado',
              historicoFuncional: [
                {
                  id: uid(),
                  data: leaveStart,
                  tipo: 'afastamento',
                  descricao: `${reasonMeta.label} (Cód. eSocial ${reasonMeta.codigoEsocial})`,
                  usuario: actorName,
                },
                ...(item.historicoFuncional || []),
              ],
            }
          : item,
      ),
    }), `Registrou afastamento de ${emp.nome}`);

    onLogDpAudit({
      clientId: emp.cli,
      operacao: 'Registro de afastamento / licença (S-2230)',
      moduloInterno: 'Afastamentos',
      alvo: emp.nome,
      detalhes: `${reasonMeta.label} · Início ${formatDate(leaveStart)}`,
    });

    onQueueEsocialRoutine({ code: 'S-2230', employee: emp, leave: record });
    setLeaveCid('');
    setLeaveInssNum('');
    setLeaveObs('');
    onNotify(`Afastamento de ${emp.nome} registrado e evento S-2230 gerado.`, true);
  };

  const handleCloseLeave = (leave: HrLeaveRecord) => {
    onUpdateState((prev) => ({
      ...prev,
      hrLeaves: (prev.hrLeaves || []).map((l) =>
        l.id === leave.id ? { ...l, status: 'encerrado', dataRetornoEfetivo: today } : l,
      ),
      hrEmployees: (prev.hrEmployees || []).map((e) =>
        e.id === leave.employeeId
          ? {
              ...e,
              status: 'ativo',
              historicoFuncional: [
                {
                  id: uid(),
                  data: today,
                  tipo: 'retorno_afastamento',
                  descricao: `Retorno ao trabalho registrado após ${DP_LEAVE_REASONS[leave.motivo].label}`,
                  usuario: actorName,
                },
                ...(e.historicoFuncional || []),
              ],
            }
          : e,
      ),
    }), `Registrou retorno de afastamento de ${leave.funcionarioNome}`);
    onNotify(`Retorno de ${leave.funcionarioNome} confirmado.`, true);
  };

  const handleSaveTermination = (e: FormEvent) => {
    e.preventDefault();
    if (!selectedTermEmp || !termPreview) return;

    const record: HrTerminationRecord = {
      id: uid(),
      ...termPreview,
      status: 'conferida',
      criadoEm: today,
      criadoPor: actorName,
    };

    const esocialCode = record.eventoEsocialAplicavel || 'S-2299';

    onUpdateState((prev) => ({
      ...prev,
      hrTerminations: [record, ...(prev.hrTerminations || [])],
      hrEmployees: (prev.hrEmployees || []).map((emp) =>
        emp.id === selectedTermEmp.id
          ? {
              ...emp,
              status: 'em_rescisao',
              dataDesligamento: termDate,
              historicoFuncional: [
                {
                  id: uid(),
                  data: termDate,
                  tipo: 'rescisao',
                  descricao: `Rescisão calculada (${HR_TERMINATION_REASON_LABELS[termReason]}) — Líq. TRCT ${brl(record.valorLiquidoTrct)}`,
                  usuario: actorName,
                },
                ...(emp.historicoFuncional || []),
              ],
            }
          : emp,
      ),
    }), `Calculou rescisão TRCT de ${selectedTermEmp.nome}`);

    onLogDpAudit({
      clientId: selectedTermEmp.cli,
      operacao: `Cálculo de rescisão trabalhista (TRCT / ${esocialCode})`,
      moduloInterno: 'Rescisões',
      alvo: selectedTermEmp.nome,
      detalhes: `${HR_TERMINATION_REASON_LABELS[termReason]} · Líq. ${brl(record.valorLiquidoTrct)}`,
    });

    onQueueEsocialRoutine({ code: esocialCode, employee: selectedTermEmp, termination: record });
    onNotify(`TRCT de ${selectedTermEmp.nome} calculado e evento ${esocialCode} preparado.`, true);
  };

  const handleHomologateTermination = (term: HrTerminationRecord) => {
    onUpdateState((prev) => ({
      ...prev,
      hrTerminations: (prev.hrTerminations || []).map((t) =>
        t.id === term.id ? { ...t, status: 'homologada' } : t,
      ),
      hrEmployees: (prev.hrEmployees || []).map((emp) =>
        emp.id === term.employeeId
          ? { ...emp, status: 'desligado', dataDesligamento: term.dataDesligamento }
          : emp,
      ),
    }), `Homologou desligamento de ${term.funcionarioNome}`);
    onNotify(`Rescisão de ${term.funcionarioNome} homologada e vínculo encerrado.`, true);
  };

  const tabsToRender =
    mode === 'ferias_decimo'
      ? [
          { id: 'ferias', label: 'Férias, Abono e Dobra (CLT)', icon: CalendarClock },
          { id: 'decimo', label: '13º Salário Automático (Avos)', icon: Gift },
        ]
      : mode === 'rescisoes_afastamentos'
        ? [
            { id: 'rescisoes', label: 'Rescisões e Aviso-Prévio (TRCT)', icon: UserMinus },
            { id: 'afastamentos', label: 'Afastamentos e Licenças (S-2230)', icon: HeartPulse },
          ]
        : [
            { id: 'ferias', label: 'Férias e Abono Pecuniário', icon: CalendarClock },
            { id: 'decimo', label: '13º Salário Automático', icon: Gift },
            { id: 'rescisoes', label: 'Rescisões e Aviso-Prévio (TRCT)', icon: UserMinus },
            { id: 'afastamentos', label: 'Afastamentos e Licenças', icon: HeartPulse },
          ];

  const isFixedTermReason =
    termReason === 'termino_contrato' ||
    termReason === 'rescisao_antecipada_empregador' ||
    termReason === 'rescisao_antecipada_empregado' ||
    termReason === 'antecipada_empregador' ||
    termReason === 'antecipada_empregado';

  return (
    <div className="space-y-5" data-testid="dp-routines-panel">
      <SectionGuideBanner
        title={
          mode === 'rescisoes_afastamentos'
            ? 'Rescisões (TRCT) e Afastamentos / Licenças (Tabela 18 eSocial)'
            : 'Férias (CLT Art. 130–145) e 13º Salário Proporcional Automático'
        }
        description={
          mode === 'rescisoes_afastamentos'
            ? 'Calcule todas as 10 modalidades de desligamento (incluindo acordo Art. 484-A, Art. 479/480, projeção de aviso e S-2299/S-2399) e registre afastamentos (Licença-Maternidade, Auxílio-Doença, Acidente) que refletem automaticamente na Folha.'
            : 'Programe férias individuais ou coletivas com validação de fracionamento (Art. 134 §3º), dobra (Art. 137), prazo de pagamento (Art. 145) e confira automaticamente os avos de 13º de cada colaborador.'
        }
        tip="Todos os recibos (Férias e TRCT) respeitam o modelo contábil selecionado abaixo."
      />

      {/* Sub-tabs */}
      <div className="flex flex-wrap items-center gap-1 p-1 rounded-lg bg-slate-100 dark:bg-slate-800 w-fit">
        {tabsToRender.map((tab) => {
          const Icon = tab.icon;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => setRoutineTab(tab.id as typeof routineTab)}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-md transition whitespace-nowrap cursor-pointer ${
                routineTab === tab.id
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

      {(routineTab === 'ferias' || routineTab === 'rescisoes') && (
        <DpDocumentTemplatePicker
          value={documentTemplate}
          onChange={onChangeDocumentTemplate}
          compact
        />
      )}

      {/* 1. FÉRIAS */}
      {routineTab === 'ferias' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
          {canEdit && (
            <form
              onSubmit={handleSaveVacation}
              className="lg:col-span-5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 space-y-3"
            >
              <div className="text-sm font-bold text-slate-900 dark:text-white">
                Programar e Calcular Férias (CLT Art. 134 / 137 / 143)
              </div>
              <div>
                <label className="block text-[11px] font-semibold text-slate-500 mb-1">
                  Funcionário
                </label>
                <select
                  value={selectedVacEmp?.id || ''}
                  onChange={(e) => setVacEmpId(e.target.value)}
                  className="w-full px-2.5 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800"
                >
                  {activeEmployees.map((e) => (
                    <option key={e.id} value={e.id}>
                      {e.nome} — {state.c.find((c) => c.id === e.cli)?.nome || ''}
                    </option>
                  ))}
                </select>
              </div>
              <div className="grid grid-cols-3 gap-2.5">
                <div>
                  <label className="block text-[11px] font-semibold text-slate-500 mb-1">
                    Início do Gozo
                  </label>
                  <input
                    type="date"
                    value={vacStart}
                    onChange={(e) => setVacStart(e.target.value)}
                    required
                    className="w-full px-2 py-1.5 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950"
                  />
                  <p className="mt-0.5 text-[10px] text-slate-500">Evite 2d antes de folga.</p>
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-slate-500 mb-1">
                    Dias Gozo
                  </label>
                  <input
                    type="number"
                    min="5"
                    max="30"
                    value={vacDiasGozo}
                    onChange={(e) => setVacDiasGozo(e.target.value)}
                    className="w-full px-2 py-1.5 text-xs font-mono rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950"
                  />
                  <p className="mt-0.5 text-[10px] text-slate-500">5 a 30 dias.</p>
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-slate-500 mb-1">
                    Abono (máx 10d)
                  </label>
                  <input
                    type="number"
                    min="0"
                    max="10"
                    value={vacAbonoDias}
                    onChange={(e) => setVacAbonoDias(e.target.value)}
                    className="w-full px-2 py-1.5 text-xs font-mono rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950"
                  />
                  <p className="mt-0.5 text-[10px] text-slate-500">Isento INSS/IRRF.</p>
                </div>
              </div>
              <div className="grid grid-cols-2 gap-2.5">
                <div>
                  <label className="block text-[11px] font-semibold text-slate-500 mb-1">
                    Média Variáveis (R$)
                  </label>
                  <input
                    type="number"
                    step="0.01"
                    min="0"
                    value={vacMediaVariaveis}
                    onChange={(e) => setVacMediaVariaveis(e.target.value)}
                    className="w-full px-2 py-1.5 text-xs font-mono rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950"
                  />
                  <p className="mt-0.5 text-[10px] text-slate-500">Média de HE/comissões do período.</p>
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-slate-500 mb-1">
                    Fracionamento (Art. 134 §1º)
                  </label>
                  <select
                    value={vacFracionamento}
                    onChange={(e) => setVacFracionamento(e.target.value as typeof vacFracionamento)}
                    className="w-full px-2 py-1.5 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950"
                  >
                    <option value="">Integral (parcela única)</option>
                    <option value="1">1ª Parcela (mín. 14 dias)</option>
                    <option value="2">2ª Parcela (mín. 5 dias)</option>
                    <option value="3">3ª Parcela (mín. 5 dias)</option>
                  </select>
                </div>
              </div>
              <div className="flex flex-wrap gap-x-4 gap-y-1.5 text-xs text-slate-700 dark:text-slate-300">
                <label className="flex items-center gap-1.5">
                  <input
                    type="checkbox"
                    checked={vacAdiantar13}
                    onChange={(e) => setVacAdiantar13(e.target.checked)}
                  />
                  <span>Adiantar 1ª parc. 13º</span>
                </label>
                <label className="flex items-center gap-1.5">
                  <input
                    type="checkbox"
                    checked={vacEmDobro}
                    onChange={(e) => setVacEmDobro(e.target.checked)}
                  />
                  <span>Férias em Dobro (Art. 137)</span>
                </label>
                <label className="flex items-center gap-1.5">
                  <input
                    type="checkbox"
                    checked={vacColetiva}
                    onChange={(e) => setVacColetiva(e.target.checked)}
                  />
                  <span>Coletivas</span>
                </label>
              </div>

              {vacPreview && (
                <div className="rounded-lg bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700 p-3 space-y-1 text-xs font-mono tabular-nums">
                  <div className="flex justify-between">
                    <span className="font-sans text-slate-500">Férias + 1/3 Const.:</span>
                    <span>{brl(vacPreview.valorFerias + vacPreview.tercoConstitucional)}</span>
                  </div>
                  {(vacPreview.valorDobra || 0) > 0 && (
                    <div className="flex justify-between text-amber-700 dark:text-amber-400">
                      <span className="font-sans">Dobra Art. 137 (Indenizada):</span>
                      <span>{brl(vacPreview.valorDobra || 0)}</span>
                    </div>
                  )}
                  {vacPreview.valorAbono > 0 && (
                    <div className="flex justify-between">
                      <span className="font-sans text-slate-500">Abono Pecuniário + 1/3:</span>
                      <span>{brl(vacPreview.valorAbono + vacPreview.tercoAbono)}</span>
                    </div>
                  )}
                  <div className="flex justify-between text-rose-700 dark:text-rose-400">
                    <span className="font-sans">INSS + IRRF:</span>
                    <span>- {brl(vacPreview.valorInss + vacPreview.valorIrrf)}</span>
                  </div>
                  <div className="flex justify-between pt-1.5 border-t border-slate-200 dark:border-slate-700 font-bold text-slate-900 dark:text-white">
                    <span className="font-sans">Líquido (Pgto até {formatDate(vacPreview.prazoPagamento || vacStart)}):</span>
                    <span>{brl(vacPreview.valorLiquido)}</span>
                  </div>
                  {(vacPreview.alertasFracionamento || []).length > 0 && (
                    <div className="mt-2 pt-1.5 border-t border-amber-200 dark:border-amber-800 font-sans text-[11px] text-amber-800 dark:text-amber-300 space-y-0.5">
                      {(vacPreview.alertasFracionamento || []).map((a, idx) => (
                        <div key={idx} className="flex items-start gap-1">
                          <AlertTriangle className="h-3.5 w-3.5 shrink-0 mt-0.5" />
                          <span>{a}</span>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}

              <button
                type="submit"
                data-testid="dp-save-vacation-btn"
                disabled={!selectedVacEmp}
                className="w-full inline-flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-lg bg-teal-700 hover:bg-teal-800 text-white text-xs font-semibold cursor-pointer disabled:opacity-50"
              >
                <Plus className="h-3.5 w-3.5" /> Registrar Férias e Gerar S-2230
              </button>
            </form>
          )}

          <div className={`${canEdit ? 'lg:col-span-7' : 'lg:col-span-12'} rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden`}>
            <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 text-xs font-bold text-slate-900 dark:text-white">
              Férias Registradas ({scopedVacations.length})
            </div>
            <div className="divide-y divide-slate-100 dark:divide-slate-800">
              {scopedVacations.length === 0 ? (
                <div className="p-8 text-center text-xs text-slate-500">
                  Nenhuma programação de férias registrada neste escopo.
                </div>
              ) : (
                scopedVacations.map((vac) => {
                  const emp = (state.hrEmployees || []).find((e) => e.id === vac.employeeId);
                  const client = state.c.find((c) => c.id === vac.cli);
                  return (
                    <div key={vac.id} className="p-3.5 flex flex-wrap items-center justify-between gap-2 text-xs">
                      <div>
                        <div className="font-semibold text-slate-900 dark:text-white">
                          {vac.funcionarioNome} · {client?.nome || ''}
                          {vac.emDobro ? ' · EM DOBRO' : ''}
                        </div>
                        <div className="text-[11px] text-slate-500 font-mono tabular-nums">
                          Gozo: {formatDate(vac.inicioGozo)} a {formatDate(vac.fimGozo)} ({vac.diasGozo}d
                          {vac.abonoPecuniarioDias > 0 ? ` + ${vac.abonoPecuniarioDias}d abono` : ''}) · Líq.{' '}
                          {brl(vac.valorLiquido)}
                        </div>
                      </div>
                      {emp && client && (
                        <div className="inline-flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => {
                              const pdf = generateVacationReceiptPdf(
                                vac,
                                emp,
                                client,
                                state.config.prest,
                                documentTemplate,
                              );
                              onPreviewFile(buildPdfPreviewTarget({ name: pdf.filename, blob: pdf.blob }));
                            }}
                            className="inline-flex items-center gap-1 px-2 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-[11px] font-semibold hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
                          >
                            <Eye className="h-3.5 w-3.5" /> Prévia
                          </button>
                          <button
                            type="button"
                            onClick={async () => {
                              const pdf = generateVacationReceiptPdf(
                                vac,
                                emp,
                                client,
                                state.config.prest,
                                documentTemplate,
                              );
                              await triggerDownload(pdf.filename, pdf.blob);
                              const tplMeta = getDpDocumentTemplateMeta(documentTemplate);
                              onNotify(`Recibo de férias PDF (${tplMeta.codigo}) baixado.`, true);
                            }}
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-[11px] font-semibold hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
                          >
                            <Download className="h-3.5 w-3.5" /> Recibo PDF
                          </button>
                        </div>
                      )}
                    </div>
                  );
                })
              )}
            </div>
          </div>
        </div>
      )}

      {/* 1B. 13º SALÁRIO AUTOMÁTICO */}
      {routineTab === 'decimo' && (
        <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
          <div className="px-4 py-3.5 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3">
            <div>
              <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                Apuração Automática de Avos do 13º Salário — Exercício {activeCompetencia.slice(0, 4)}
              </h3>
              <p className="text-xs text-slate-500">
                Regra CLT/Lei 4.090/62: fração igual ou superior a 15 dias trabalhados no mês conta como 1/12 avo. 1ª parcela até 30/11 · 2ª parcela até 20/12.
              </p>
            </div>
            {onNavigateTab && (
              <button
                type="button"
                onClick={() => onNavigateTab('folha')}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-teal-700 hover:bg-teal-800 text-white text-xs font-semibold cursor-pointer whitespace-nowrap"
              >
                <Gift className="h-3.5 w-3.5" /> Processar 13º na Folha ({monthLabel(activeCompetencia)})
              </button>
            )}
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950/60 text-[11px] font-semibold text-slate-500">
                  <th className="py-2.5 px-4">Colaborador / Empresa</th>
                  <th className="py-2.5 px-3">Admissão</th>
                  <th className="py-2.5 px-3 text-right">Salário Base</th>
                  <th className="py-2.5 px-3 text-right">Avos ({activeCompetencia.slice(0, 4)})</th>
                  <th className="py-2.5 px-3 text-right">1ª Parcela (50%)</th>
                  <th className="py-2.5 px-4 text-right">Bruto Estimado 13º</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80">
                {activeEmployees.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="py-8 text-center text-slate-500">
                      Nenhum colaborador ativo neste escopo.
                    </td>
                  </tr>
                ) : (
                  activeEmployees.map((emp) => {
                    const avos = calculateAutomatic13thAvos(emp.dataAdmissao, `${activeCompetencia.slice(0, 4)}-12`);
                    const bruto13 = Number(((emp.salario / 12) * avos).toFixed(2));
                    const parc1 = Number((bruto13 / 2).toFixed(2));
                    const cliName = state.c.find((c) => c.id === emp.cli)?.nome || '';
                    return (
                      <tr key={emp.id}>
                        <td className="py-2.5 px-4">
                          <div className="font-semibold text-slate-900 dark:text-white">{emp.nome}</div>
                          <div className="text-[11px] text-slate-500">{cliName} · {emp.cargo}</div>
                        </td>
                        <td className="py-2.5 px-3 font-mono">{formatDate(emp.dataAdmissao)}</td>
                        <td className="py-2.5 px-3 text-right font-mono tabular-nums">{brl(emp.salario)}</td>
                        <td className="py-2.5 px-3 text-right font-mono tabular-nums font-bold text-teal-700 dark:text-teal-400">
                          {avos}/12
                        </td>
                        <td className="py-2.5 px-3 text-right font-mono tabular-nums">{brl(parc1)}</td>
                        <td className="py-2.5 px-4 text-right font-mono tabular-nums font-bold">{brl(bruto13)}</td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {/* 2. AFASTAMENTOS */}
      {routineTab === 'afastamentos' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
          {canEdit && (
            <form
              onSubmit={handleSaveLeave}
              className="lg:col-span-5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 space-y-3"
            >
              <div className="text-sm font-bold text-slate-900 dark:text-white">
                Registrar Afastamento / Licença (Tabela 18 eSocial)
              </div>
              <p className="text-[11px] text-slate-500">
                Dica: Licenças-Maternidade registradas aqui separam automaticamente os dias na Folha e deduzem o valor na guia INSS/DCTFWeb.
              </p>
              <div>
                <label className="block text-[11px] font-semibold text-slate-500 mb-1">
                  Funcionário
                </label>
                <select
                  value={leaveEmpId || activeEmployees[0]?.id || ''}
                  onChange={(e) => setLeaveEmpId(e.target.value)}
                  className="w-full px-2.5 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800"
                >
                  {activeEmployees.map((e) => (
                    <option key={e.id} value={e.id}>
                      {e.nome} — {state.c.find((c) => c.id === e.cli)?.nome || ''}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-[11px] font-semibold text-slate-500 mb-1">
                  Motivo do Afastamento
                </label>
                <select
                  value={leaveReason}
                  onChange={(e) => setLeaveReason(e.target.value as HrLeaveReason)}
                  className="w-full px-2.5 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800"
                >
                  {Object.entries(DP_LEAVE_REASONS).map(([k, meta]) => (
                    <option key={k} value={k}>
                      [{meta.codigoEsocial}] {meta.label}
                    </option>
                  ))}
                </select>
              </div>
              <div className="grid grid-cols-2 gap-2.5">
                <div>
                  <label className="block text-[11px] font-semibold text-slate-500 mb-1">
                    Data de Início
                  </label>
                  <input
                    type="date"
                    value={leaveStart}
                    onChange={(e) => setLeaveStart(e.target.value)}
                    required
                    className="w-full px-2 py-1.5 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-slate-500 mb-1">
                    Previsão Retorno
                  </label>
                  <input
                    type="date"
                    value={leaveExpectedReturn}
                    onChange={(e) => setLeaveExpectedReturn(e.target.value)}
                    className="w-full px-2 py-1.5 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950"
                  />
                </div>
              </div>
              <div className="grid grid-cols-2 gap-2.5">
                <input
                  type="text"
                  value={leaveCid}
                  onChange={(e) => setLeaveCid(e.target.value)}
                  placeholder="CID (opcional · LGPD)"
                  className="px-2.5 py-1.5 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950"
                />
                <input
                  type="text"
                  value={leaveInssNum}
                  onChange={(e) => setLeaveInssNum(e.target.value)}
                  placeholder="Nº Benefício INSS (NB)"
                  className="px-2.5 py-1.5 text-xs font-mono rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950"
                />
              </div>
              <button
                type="submit"
                disabled={activeEmployees.length === 0}
                className="w-full inline-flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-lg bg-teal-700 hover:bg-teal-800 text-white text-xs font-semibold cursor-pointer disabled:opacity-50"
              >
                <Plus className="h-3.5 w-3.5" /> Registrar Afastamento e Gerar S-2230
              </button>
            </form>
          )}

          <div className={`${canEdit ? 'lg:col-span-7' : 'lg:col-span-12'} rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden`}>
            <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 text-xs font-bold text-slate-900 dark:text-white">
              Afastamentos e Licenças ({scopedLeaves.length})
            </div>
            <div className="divide-y divide-slate-100 dark:divide-slate-800">
              {scopedLeaves.length === 0 ? (
                <div className="p-8 text-center text-xs text-slate-500">
                  Nenhum afastamento ativo ou histórico registrado.
                </div>
              ) : (
                scopedLeaves.map((leave) => (
                  <div key={leave.id} className="p-3.5 flex flex-wrap items-center justify-between gap-2 text-xs">
                    <div>
                      <div className="font-semibold text-slate-900 dark:text-white">
                        {leave.funcionarioNome} · {DP_LEAVE_REASONS[leave.motivo].label}
                      </div>
                      <div className="text-[11px] text-slate-500 font-mono">
                        eSocial Cód. {leave.codigoEsocial} · Início {formatDate(leave.dataInicio)}
                        {leave.dataPrevisaoRetorno ? ` · Prev. ${formatDate(leave.dataPrevisaoRetorno)}` : ''}
                        {' · '}
                        <span className={leave.status === 'ativo' ? 'text-amber-700 font-semibold' : 'text-emerald-700'}>
                          {leave.status === 'ativo' ? 'Ativo' : 'Encerrado'}
                        </span>
                      </div>
                    </div>
                    {canEdit && leave.status === 'ativo' && (
                      <button
                        type="button"
                        onClick={() => handleCloseLeave(leave)}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-emerald-700 text-white text-[11px] font-semibold hover:bg-emerald-800 cursor-pointer"
                      >
                        <CheckCircle2 className="h-3.5 w-3.5" /> Registrar Retorno
                      </button>
                    )}
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      )}

      {/* 3. RESCISÕES / TRCT */}
      {routineTab === 'rescisoes' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
          {canEdit && (
            <form
              onSubmit={handleSaveTermination}
              className="lg:col-span-5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 space-y-3"
            >
              <div className="text-sm font-bold text-slate-900 dark:text-white">
                Cálculo de Rescisão e Aviso-Prévio (TRCT · 10 Modalidades)
              </div>
              <div>
                <label className="block text-[11px] font-semibold text-slate-500 mb-1">
                  Funcionário
                </label>
                <select
                  value={selectedTermEmp?.id || ''}
                  onChange={(e) => setTermEmpId(e.target.value)}
                  className="w-full px-2.5 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800"
                >
                  {activeEmployees.map((e) => (
                    <option key={e.id} value={e.id}>
                      {e.nome} — {state.c.find((c) => c.id === e.cli)?.nome || ''}
                    </option>
                  ))}
                </select>
              </div>
              <div className="grid grid-cols-2 gap-2.5">
                <div>
                  <label className="block text-[11px] font-semibold text-slate-500 mb-1">
                    Motivo da Rescisão
                  </label>
                  <select
                    value={termReason}
                    onChange={(e) => setTermReason(e.target.value as HrTerminationReason)}
                    className="w-full px-2 py-1.5 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950"
                  >
                    {Object.entries(HR_TERMINATION_REASON_LABELS).map(([k, lbl]) => (
                      <option key={k} value={k}>
                        {lbl}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-slate-500 mb-1">
                    Aviso-Prévio
                  </label>
                  <select
                    value={termNotice}
                    onChange={(e) => setTermNotice(e.target.value as HrNoticeType)}
                    className="w-full px-2 py-1.5 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950"
                  >
                    {Object.entries(HR_NOTICE_LABELS).map(([k, lbl]) => (
                      <option key={k} value={k}>
                        {lbl}
                      </option>
                    ))}
                  </select>
                </div>
              </div>
              <div className="grid grid-cols-2 gap-2.5">
                <div>
                  <label className="block text-[11px] font-semibold text-slate-500 mb-1">
                    Data do Aviso
                  </label>
                  <input
                    type="date"
                    value={termNoticeDate}
                    onChange={(e) => setTermNoticeDate(e.target.value)}
                    className="w-full px-2 py-1.5 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-slate-500 mb-1">
                    Data do Desligamento
                  </label>
                  <input
                    type="date"
                    value={termDate}
                    onChange={(e) => setTermDate(e.target.value)}
                    required
                    className="w-full px-2 py-1.5 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950"
                  />
                </div>
              </div>
              {isFixedTermReason && (
                <div>
                  <label className="block text-[11px] font-semibold text-slate-500 mb-1">
                    Data Prevista de Término do Contrato (Art. 479/480 CLT)
                  </label>
                  <input
                    type="date"
                    value={termDataFimContrato}
                    onChange={(e) => setTermDataFimContrato(e.target.value)}
                    className="w-full px-2 py-1.5 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950"
                  />
                  <p className="mt-0.5 text-[10px] text-slate-500">
                    Usado para calcular automaticamente a indenização de 50% dos dias restantes.
                  </p>
                </div>
              )}
              <div className="grid grid-cols-4 gap-2">
                <div>
                  <label className="block text-[11px] font-semibold text-slate-500 mb-1">
                    Fér. Venc (d)
                  </label>
                  <input
                    type="number"
                    min="0"
                    max="60"
                    value={termFeriasVencDias}
                    onChange={(e) => setTermFeriasVencDias(e.target.value)}
                    className="w-full px-2 py-1.5 text-xs font-mono rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-slate-500 mb-1">
                    Média Var.
                  </label>
                  <input
                    type="number"
                    step="0.01"
                    min="0"
                    value={termMediaVariaveis}
                    onChange={(e) => setTermMediaVariaveis(e.target.value)}
                    className="w-full px-2 py-1.5 text-xs font-mono rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-slate-500 mb-1">
                    Saldo FGTS
                  </label>
                  <input
                    type="number"
                    step="0.01"
                    value={termSaldoFgts}
                    onChange={(e) => setTermSaldoFgts(e.target.value)}
                    placeholder="Auto"
                    className="w-full px-2 py-1.5 text-xs font-mono rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-slate-500 mb-1">
                    Outros Desc.
                  </label>
                  <input
                    type="number"
                    step="0.01"
                    value={termOutrosDesc}
                    onChange={(e) => setTermOutrosDesc(e.target.value)}
                    className="w-full px-2 py-1.5 text-xs font-mono rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950"
                  />
                </div>
              </div>

              {termPreview && (
                <div className="rounded-lg bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700 p-3 space-y-1 text-xs font-mono tabular-nums">
                  <div className="flex justify-between">
                    <span className="font-sans text-slate-500">Saldo Salário + Aviso ({termPreview.diasAvisoPrevio}d):</span>
                    <span>{brl(termPreview.saldoSalario + termPreview.avisoPrevioIndenizado)}</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="font-sans text-slate-500">13º Prop. + Férias (+1/3):</span>
                    <span>
                      {brl(
                        termPreview.decimoTerceiroProporcional +
                          termPreview.feriasVencidasComTerco +
                          termPreview.feriasProporcionaisComTerco,
                      )}
                    </span>
                  </div>
                  {(termPreview.indenizacaoArt479 || 0) > 0 && (
                    <div className="flex justify-between text-emerald-700 dark:text-emerald-400">
                      <span className="font-sans">Indenização Art. 479 CLT:</span>
                      <span>+ {brl(termPreview.indenizacaoArt479 || 0)}</span>
                    </div>
                  )}
                  {(termPreview.descontoArt480 || 0) > 0 && (
                    <div className="flex justify-between text-rose-700 dark:text-rose-400">
                      <span className="font-sans">Desconto Art. 480 CLT:</span>
                      <span>- {brl(termPreview.descontoArt480 || 0)}</span>
                    </div>
                  )}
                  <div className="flex justify-between text-amber-700 dark:text-amber-400">
                    <span className="font-sans">Multa FGTS ({termPreview.multaFgtsPercent}%) + FGTS Mês:</span>
                    <span>
                      {brl(termPreview.multaFgtsValor)} + {brl(termPreview.fgtsRescisorioMes || 0)}
                    </span>
                  </div>
                  <div className="flex justify-between pt-1.5 border-t border-slate-200 dark:border-slate-700 font-bold text-slate-900 dark:text-white">
                    <span className="font-sans">Líquido TRCT (Prazo {formatDate(termPreview.prazoPagamento)}):</span>
                    <span>{brl(termPreview.valorLiquidoTrct)}</span>
                  </div>
                  <div className="pt-1 text-[10px] font-sans text-slate-500 flex flex-wrap gap-x-3 gap-y-0.5">
                    <span>eSocial: <strong>{termPreview.eventoEsocialAplicavel || 'S-2299'}</strong></span>
                    {termPreview.dataProjetadaAviso && (
                      <span>Projeção Aviso: <strong>{formatDate(termPreview.dataProjetadaAviso)}</strong></span>
                    )}
                    <span>
                      Seguro-Desemprego:{' '}
                      <strong>{termPreview.direitoSeguroDesemprego ? 'Sim (Guias CD/SD)' : 'Não'}</strong>
                    </span>
                  </div>
                </div>
              )}

              <button
                type="submit"
                data-testid="dp-save-termination-btn"
                disabled={!selectedTermEmp}
                className="w-full inline-flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-lg bg-rose-700 hover:bg-rose-800 text-white text-xs font-semibold cursor-pointer disabled:opacity-50"
              >
                <Plus className="h-3.5 w-3.5" /> Salvar Rescisão e Preparar {termPreview?.eventoEsocialAplicavel || 'S-2299'}
              </button>
            </form>
          )}

          <div className={`${canEdit ? 'lg:col-span-7' : 'lg:col-span-12'} rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden`}>
            <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 text-xs font-bold text-slate-900 dark:text-white">
              Rescisões e TRCT ({scopedTerminations.length})
            </div>
            <div className="divide-y divide-slate-100 dark:divide-slate-800">
              {scopedTerminations.length === 0 ? (
                <div className="p-8 text-center text-xs text-slate-500">
                  Nenhuma rescisão em andamento ou concluída neste escopo.
                </div>
              ) : (
                scopedTerminations.map((term) => {
                  const client = state.c.find((c) => c.id === term.cli);
                  return (
                    <div key={term.id} className="p-3.5 flex flex-wrap items-center justify-between gap-2 text-xs">
                      <div>
                        <div className="font-semibold text-slate-900 dark:text-white">
                          {term.funcionarioNome} · {client?.nome || ''}
                        </div>
                        <div className="text-[11px] text-slate-500 font-mono tabular-nums">
                          {HR_TERMINATION_REASON_LABELS[term.motivo]} · Desl. {formatDate(term.dataDesligamento)} · Líq.{' '}
                          {brl(term.valorLiquidoTrct)} · Multa FGTS {brl(term.multaFgtsValor)} ·{' '}
                          <span className="font-sans font-semibold text-slate-700 dark:text-slate-300">
                            {term.status}
                          </span>
                        </div>
                      </div>
                      <div className="flex items-center gap-1.5">
                        {client && (
                          <>
                            <button
                              type="button"
                              onClick={() => {
                                const pdf = generateTrctPdf(
                                  term,
                                  client,
                                  state.config.prest,
                                  documentTemplate,
                                );
                                onPreviewFile(buildPdfPreviewTarget({ name: pdf.filename, blob: pdf.blob }));
                              }}
                              className="inline-flex items-center gap-1 px-2 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-[11px] font-semibold hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
                            >
                              <Eye className="h-3.5 w-3.5" /> Prévia
                            </button>
                            <button
                              type="button"
                              onClick={async () => {
                                const pdf = generateTrctPdf(
                                  term,
                                  client,
                                  state.config.prest,
                                  documentTemplate,
                                );
                                await triggerDownload(pdf.filename, pdf.blob);
                                const tplMeta = getDpDocumentTemplateMeta(documentTemplate);
                                onNotify(`TRCT PDF (${tplMeta.codigo}) baixado.`, true);
                              }}
                              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-[11px] font-semibold hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
                            >
                              <Download className="h-3.5 w-3.5" /> TRCT PDF
                            </button>
                          </>
                        )}
                        {canEdit && term.status !== 'homologada' && term.status !== 'paga' && (
                          <button
                            type="button"
                            onClick={() => handleHomologateTermination(term)}
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-emerald-700 text-white text-[11px] font-semibold hover:bg-emerald-800 cursor-pointer"
                          >
                            <CheckCircle2 className="h-3.5 w-3.5" /> Homologar
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

