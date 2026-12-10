import { FormEvent, useMemo, useState } from 'react';
import {
  BookOpenCheck,
  CheckCircle2,
  Edit3,
  History,
  Lock,
  Scale,
  ShieldCheck,
  Unlock,
} from 'lucide-react';
import {
  AccountingStandardCode,
  AppState,
  Client,
  CompanyActivitySector,
  CompanySize,
  MonthlyClosingStepKey,
  MonthlyClosingStepState,
  NormativeRuleRecord,
  RecognitionBasis,
  TaxFilingPeriodicity,
} from '../types/apex';
import {
  ACCOUNTING_STANDARD_LABELS,
  buildMonthlyClosingChecklist,
  canCloseMonthlyCompetence,
  COMPANY_ACTIVITY_LABELS,
  COMPANY_SIZE_LABELS,
  createClosedMonthlyRecord,
  getClosingRecordId,
  mergeNormativeRules,
  NORMATIVE_SCOPE_LABELS,
  RECOGNITION_BASIS_LABELS,
  reopenMonthlyClosingRecord,
  resolveCompanyAccountingProfile,
  TAX_PERIODICITY_LABELS,
  updateNormativeRuleWithVersion,
} from '../utils/accountingGovernance';
import { TAX_REGIME_LABELS } from '../utils/regimeObligations';
import { Modal } from './Modal';

interface AccountingClosingAndRulesWorkspaceProps {
  state: AppState;
  selectedClientId: string;
  selectedClient: Client | null;
  competencia: string;
  onChangeCompetencia: (comp: string) => void;
  actorName: string;
  onUpdateState: (updater: (prev: AppState) => AppState, auditAction?: string) => void;
  onNotify: (msg: string, isOk?: boolean) => void;
  controlledTab?: InnerClosingTab;
  hideHeaderBar?: boolean;
}

export type InnerClosingTab = 'fechamento' | 'normas';

export const AccountingClosingAndRulesWorkspace = ({
  state,
  selectedClientId,
  selectedClient,
  competencia,
  onChangeCompetencia,
  actorName,
  onUpdateState,
  onNotify,
  controlledTab,
  hideHeaderBar = false,
}: AccountingClosingAndRulesWorkspaceProps) => {
  const [innerTab, setInnerTab] = useState<InnerClosingTab>('fechamento');
  const activeTab = controlledTab ?? innerTab;
  const [reopenModalOpen, setReopenModalOpen] = useState(false);
  const [reopenReason, setReopenReason] = useState('');

  // Quick framing editor
  const [framingModalOpen, setFramingModalOpen] = useState(false);
  const [fPorte, setFPorte] = useState<CompanySize>('me');
  const [fAtividade, setFAtividade] = useState<CompanyActivitySector>('servicos');
  const [fNorma, setFNorma] = useState<AccountingStandardCode>('nbc_tg_1002');
  const [fReconhecimento, setFReconhecimento] = useState<RecognitionBasis>('competencia');
  const [fPeriodicidade, setFPeriodicidade] = useState<TaxFilingPeriodicity>('mensal');
  const [fUsaEstoque, setFUsaEstoque] = useState(false);
  const [fPossuiFolha, setFPossuiFolha] = useState(true);
  const [fIe, setFIe] = useState('');
  const [fIm, setFIm] = useState('');
  const [fResp, setFResp] = useState('');

  // Normative rule version editor
  const [editingRule, setEditingRule] = useState<NormativeRuleRecord | null>(null);
  const [rVersao, setRVersao] = useState('');
  const [rVigInicio, setRVigInicio] = useState('');
  const [rVigFim, setRVigFim] = useState('');
  const [rDesc, setRDesc] = useState('');
  const [rResumo, setRResumo] = useState('');

  const closingData = useMemo(
    () =>
      selectedClientId
        ? buildMonthlyClosingChecklist(state, selectedClientId, competencia)
        : null,
    [state, selectedClientId, competencia],
  );

  const profile = useMemo(
    () =>
      resolveCompanyAccountingProfile(
        selectedClient,
        competencia,
        state.normativeRules,
        closingData?.record,
      ),
    [selectedClient, competencia, state.normativeRules, closingData?.record],
  );

  const allRules = useMemo(
    () => mergeNormativeRules(state.normativeRules),
    [state.normativeRules],
  );

  const isClosed = closingData?.record?.status === 'fechado';

  const handleToggleStep = (stepKey: MonthlyClosingStepKey) => {
    if (!selectedClientId || !closingData) return;
    if (isClosed) {
      onNotify('Esta competência está fechada. Reabra formalmente com justificativa para alterar etapas.');
      return;
    }

    const nowIso = new Date().toISOString();
    const nextSteps: MonthlyClosingStepState[] = closingData.steps.map((s) => {
      if (s.key !== stepKey) {
        return {
          key: s.key,
          concluido: s.concluido,
          validadoPor: s.validadoPor,
          validadoEm: s.validadoEm,
          observacao: s.observacao,
        };
      }
      const nextDone = !s.concluido;
      return {
        key: s.key,
        concluido: nextDone,
        validadoPor: nextDone ? actorName : undefined,
        validadoEm: nextDone ? nowIso : undefined,
        observacao: s.observacao,
      };
    });

    const recordId = getClosingRecordId(selectedClientId, competencia);
    onUpdateState(
      (prev) => {
        const list = prev.monthlyClosings || [];
        const exists = list.some((r) => r.cli === selectedClientId && r.competencia === competencia);
        const updatedRecord = {
          id: recordId,
          cli: selectedClientId,
          competencia,
          status: 'em_fechamento' as const,
          responsavel: selectedClient?.responsavelContabil || actorName,
          steps: nextSteps,
          reaberturas: closingData.record?.reaberturas || [],
          atualizadoEm: nowIso,
        };
        return {
          ...prev,
          monthlyClosings: exists
            ? list.map((r) =>
                r.cli === selectedClientId && r.competencia === competencia ? updatedRecord : r,
              )
            : [updatedRecord, ...list],
        };
      },
      `Atualizou etapa "${stepKey}" do fechamento mensal ${competencia}`,
    );
  };

  const handleValidateAllReady = () => {
    if (!selectedClientId || !closingData || isClosed) return;
    const nowIso = new Date().toISOString();
    const nextSteps: MonthlyClosingStepState[] = closingData.steps.map((s) => ({
      key: s.key,
      concluido: true,
      validadoPor: s.validadoPor || actorName,
      validadoEm: s.validadoEm || nowIso,
      observacao: s.observacao,
    }));
    const recordId = getClosingRecordId(selectedClientId, competencia);
    onUpdateState(
      (prev) => {
        const list = prev.monthlyClosings || [];
        const exists = list.some((r) => r.cli === selectedClientId && r.competencia === competencia);
        const updatedRecord = {
          id: recordId,
          cli: selectedClientId,
          competencia,
          status: 'em_fechamento' as const,
          responsavel: selectedClient?.responsavelContabil || actorName,
          steps: nextSteps,
          reaberturas: closingData.record?.reaberturas || [],
          atualizadoEm: nowIso,
        };
        return {
          ...prev,
          monthlyClosings: exists
            ? list.map((r) =>
                r.cli === selectedClientId && r.competencia === competencia ? updatedRecord : r,
              )
            : [updatedRecord, ...list],
        };
      },
      `Validou todas as 11 etapas do fechamento mensal ${competencia}`,
    );
    onNotify('Todas as 11 etapas foram validadas pelo responsável.', true);
  };

  const handleCloseMonth = () => {
    if (!selectedClientId || !closingData) return;
    const check = canCloseMonthlyCompetence(closingData.steps, closingData.pendingIntakesCount);
    if (!check.ok) {
      onNotify(check.reason);
      return;
    }

    const stepStates: MonthlyClosingStepState[] = closingData.steps.map((s) => ({
      key: s.key,
      concluido: true,
      validadoPor: s.validadoPor || actorName,
      validadoEm: s.validadoEm || new Date().toISOString(),
      observacao: s.observacao,
    }));

    const closedRec = createClosedMonthlyRecord(
      selectedClientId,
      competencia,
      closingData.record,
      stepStates,
      actorName,
      profile.normasAplicaveis,
    );

    // End of competence date for accountingLockDateByClient
    const [yr, mo] = competencia.split('-').map(Number);
    const lastDay = new Date(yr, mo, 0).getDate();
    const lockDate = `${competencia}-${String(lastDay).padStart(2, '0')}`;

    onUpdateState(
      (prev) => {
        const list = prev.monthlyClosings || [];
        const exists = list.some((r) => r.cli === selectedClientId && r.competencia === competencia);
        return {
          ...prev,
          monthlyClosings: exists
            ? list.map((r) =>
                r.cli === selectedClientId && r.competencia === competencia ? closedRec : r,
              )
            : [closedRec, ...list],
          accountingLockDateByClient: {
            ...(prev.accountingLockDateByClient || {}),
            [selectedClientId]:
              (prev.accountingLockDateByClient?.[selectedClientId] || '') > lockDate
                ? prev.accountingLockDateByClient![selectedClientId]
                : lockDate,
          },
        };
      },
      `Encerrou fechamento mensal de ${selectedClient?.nome || 'empresa'} — competência ${competencia}`,
    );
    onNotify(
      `Competência ${competencia} encerrada! Regras normativas congeladas e período protegido contra alterações retroativas.`,
      true,
    );
  };

  const handleConfirmReopen = (e: FormEvent) => {
    e.preventDefault();
    if (!closingData?.record) return;
    const res = reopenMonthlyClosingRecord(closingData.record, actorName, reopenReason);
    if (!res.ok) {
      onNotify(res.error);
      return;
    }

    onUpdateState(
      (prev) => ({
        ...prev,
        monthlyClosings: (prev.monthlyClosings || []).map((r) =>
          r.cli === selectedClientId && r.competencia === competencia ? res.record : r,
        ),
      }),
      `Reabriu competência ${competencia} com justificativa: ${reopenReason.trim()}`,
    );
    setReopenModalOpen(false);
    setReopenReason('');
    onNotify('Competência reaberta com registro formal no histórico de auditoria.', true);
  };

  const openFramingEditor = () => {
    setFPorte(profile.porte);
    setFAtividade(profile.atividadeEconomica);
    setFNorma(profile.enquadramentoContabil);
    setFReconhecimento(profile.regimeReconhecimento);
    setFPeriodicidade(profile.periodicidadeApuracao);
    setFUsaEstoque(profile.usaEstoque);
    setFPossuiFolha(profile.possuiFolha);
    setFIe(selectedClient?.inscricaoEstadual || '');
    setFIm(selectedClient?.inscricaoMunicipal || '');
    setFResp(selectedClient?.responsavelContabil || state.config.prest.contador || '');
    setFramingModalOpen(true);
  };

  const handleSaveFraming = (e: FormEvent) => {
    e.preventDefault();
    if (!selectedClientId) return;
    onUpdateState(
      (prev) => ({
        ...prev,
        c: prev.c.map((c) =>
          c.id === selectedClientId
            ? {
                ...c,
                porte: fPorte,
                atividadeEconomica: fAtividade,
                enquadramentoContabil: fNorma,
                regimeReconhecimento: fReconhecimento,
                periodicidadeApuracao: fPeriodicidade,
                usaEstoque: fUsaEstoque,
                possuiFolha: fPossuiFolha,
                inscricaoEstadual: fIe.trim() || undefined,
                inscricaoMunicipal: fIm.trim() || undefined,
                responsavelContabil: fResp.trim() || undefined,
              }
            : c,
        ),
      }),
      `Atualizou enquadramento contábil/fiscal de ${selectedClient?.nome || 'empresa'}`,
    );
    setFramingModalOpen(false);
    onNotify('Enquadramento da empresa atualizado! Demonstrações e obrigações ajustadas.', true);
  };

  const openRuleEditor = (rule: NormativeRuleRecord) => {
    setEditingRule(rule);
    setRVersao(rule.versao);
    setRVigInicio(rule.vigenciaInicio);
    setRVigFim(rule.vigenciaFim || '');
    setRDesc(rule.descricao);
    setRResumo('');
  };

  const handleSaveRuleVersion = (e: FormEvent) => {
    e.preventDefault();
    if (!editingRule) return;
    const updated = updateNormativeRuleWithVersion(editingRule, {
      vigenciaInicio: rVigInicio || editingRule.vigenciaInicio,
      vigenciaFim: rVigFim || undefined,
      versao: rVersao || editingRule.versao,
      descricao: rDesc,
      resumoAlteracao: rResumo || 'Atualização normativa com controle de vigência',
      usuario: actorName,
    });

    onUpdateState(
      (prev) => {
        const merged = mergeNormativeRules(prev.normativeRules);
        return {
          ...prev,
          normativeRules: merged.map((r) => (r.id === updated.id ? updated : r)),
        };
      },
      `Atualizou norma ${updated.codigo} para versão ${updated.versao} (vigência ${updated.vigenciaInicio})`,
    );
    setEditingRule(null);
    onNotify(
      `Regra ${updated.codigo} atualizada (v${updated.versao}). Competências já encerradas preservam a versão original.`,
      true,
    );
  };

  return (
    <div className="space-y-4" data-testid="accounting-closing-rules-workspace">
      {/* Header Switch */}
      {!hideHeaderBar && (
        <div className="rounded-xl border border-[#DCE3EE] dark:border-[#1E2E4A] bg-white dark:bg-[#0D192D] p-3.5 sm:p-4 flex flex-wrap items-center justify-between gap-3">
          <div className="inline-flex flex-wrap rounded-lg bg-[#F1F5FA] dark:bg-[#0A1424] p-1 border border-[#DCE3EE] dark:border-[#1E2E4A] gap-1">
            <button
              type="button"
              onClick={() => setInnerTab('fechamento')}
              data-testid="closing-tab-checklist"
              className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-extrabold transition cursor-pointer whitespace-nowrap ${
                activeTab === 'fechamento'
                  ? 'bg-[#0B1F40] text-white shadow-sm'
                  : 'text-[#475569] dark:text-[#A9BBD4] hover:text-[#0B1F40] dark:hover:text-white'
              }`}
            >
              <BookOpenCheck className="h-3.5 w-3.5" />
              Fechamento Mensal (11 Etapas)
            </button>
            <button
              type="button"
              onClick={() => setInnerTab('normas')}
              data-testid="closing-tab-normas"
              className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-extrabold transition cursor-pointer whitespace-nowrap ${
                activeTab === 'normas'
                  ? 'bg-[#0B1F40] text-white shadow-sm'
                  : 'text-[#475569] dark:text-[#A9BBD4] hover:text-[#0B1F40] dark:hover:text-white'
              }`}
            >
              <Scale className="h-3.5 w-3.5" />
              Enquadramento & Regras Normativas (CFC / SPED)
            </button>
          </div>

          <label className="inline-flex items-center gap-1.5 text-xs font-bold text-[#475569] dark:text-[#A9BBD4]">
            <span>Competência:</span>
            <input
              type="month"
              value={competencia}
              onChange={(e) => onChangeCompetencia(e.target.value)}
              className="rounded-lg border border-[#D8E0EC] dark:border-[#243656] bg-[#F8FAFD] dark:bg-[#0A1424] px-2.5 py-1.5 text-xs font-mono-num font-bold text-[#0B1F40] dark:text-white"
            />
          </label>
        </div>
      )}

      {/* TAB 1: 11-Item Monthly Closing Checklist */}
      {activeTab === 'fechamento' && closingData && (
        <div className="space-y-4">
          <div className="rounded-xl border border-[#DCE3EE] dark:border-[#1E2E4A] bg-white dark:bg-[#0D192D] p-4 space-y-3">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div>
                <div className="flex items-center gap-2">
                  <h4 className="text-sm font-extrabold text-[#0B1F40] dark:text-white">
                    Fechamento Mensal — {selectedClient?.nome} ({competencia})
                  </h4>
                  <span
                    className={`rounded border px-2 py-0.5 text-[11px] font-bold ${
                      isClosed
                        ? 'bg-emerald-50 text-emerald-800 border-emerald-200 dark:bg-emerald-950/40 dark:text-emerald-300 dark:border-emerald-800'
                        : 'bg-amber-50 text-amber-800 border-amber-200 dark:bg-amber-950/40 dark:text-amber-300 dark:border-amber-800'
                    }`}
                  >
                    {isClosed ? 'Competência Fechada' : 'Em Aberto / Conferência'}
                  </span>
                </div>
                <p className="text-xs text-[#5B6B85] dark:text-[#9BB0CC] mt-0.5">
                  {closingData.completedCount} de {closingData.totalCount} etapas validadas ({closingData.completionPct}%) ·{' '}
                  {closingData.pendingIntakesCount === 0
                    ? 'Fila de conferência zerada'
                    : `${closingData.pendingIntakesCount} item(ns) pendente(s) na fila`}
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                {!isClosed ? (
                  <>
                    <button
                      type="button"
                      onClick={handleValidateAllReady}
                      className="rounded-lg border border-[#D8E0EC] dark:border-[#243656] px-3 py-1.5 text-xs font-bold text-[#0B1F40] dark:text-[#DCE7F7] hover:bg-[#F1F5F9] dark:hover:bg-[#152742] cursor-pointer"
                    >
                      Validar todas as etapas
                    </button>
                    <button
                      type="button"
                      onClick={handleCloseMonth}
                      data-testid="btn-close-monthly-competence"
                      className="inline-flex items-center gap-1.5 rounded-lg bg-[#0E7A4F] hover:bg-[#0B6340] text-white px-3.5 py-1.5 text-xs font-extrabold cursor-pointer"
                    >
                      <Lock className="h-3.5 w-3.5" />
                      Encerrar Competência
                    </button>
                  </>
                ) : (
                  <button
                    type="button"
                    onClick={() => setReopenModalOpen(true)}
                    data-testid="btn-reopen-monthly-competence"
                    className="inline-flex items-center gap-1.5 rounded-lg border border-amber-300 bg-amber-50 dark:bg-amber-950/40 px-3.5 py-1.5 text-xs font-extrabold text-amber-900 dark:text-amber-200 cursor-pointer"
                  >
                    <Unlock className="h-3.5 w-3.5" />
                    Reabrir Competência (Justificado)
                  </button>
                )}
              </div>
            </div>

            <div className="h-2 w-full rounded-full bg-[#E5ECF5] dark:bg-[#1A2942] overflow-hidden">
              <div
                className="h-full bg-[#0E7A4F] transition-all"
                style={{ width: `${closingData.completionPct}%` }}
              />
            </div>

            {isClosed && closingData.record?.fechadoPor && (
              <div className="rounded-lg border border-emerald-200 dark:border-emerald-800 bg-emerald-50/60 dark:bg-emerald-950/25 px-3 py-2 text-xs text-emerald-900 dark:text-emerald-200 flex items-center gap-2">
                <ShieldCheck className="h-4 w-4 shrink-0" />
                <span>
                  Encerrada por <strong>{closingData.record.fechadoPor}</strong> em{' '}
                  {closingData.record.fechadoEm
                    ? new Date(closingData.record.fechadoEm).toLocaleString('pt-BR')
                    : '—'}
                  . Snapshot normativo congelado para esta competência.
                </span>
              </div>
            )}
          </div>

          <div className="rounded-xl border border-[#DCE3EE] dark:border-[#1E2E4A] bg-white dark:bg-[#0D192D] divide-y divide-[#EDF2F7] dark:divide-[#1A2942]">
            {closingData.steps.map((step) => (
              <div
                key={step.key}
                className="px-4 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5"
              >
                <label className="flex items-start gap-3 cursor-pointer flex-1 min-w-0">
                  <input
                    type="checkbox"
                    checked={step.concluido}
                    disabled={isClosed}
                    onChange={() => handleToggleStep(step.key)}
                    className="mt-0.5 h-4 w-4 accent-[#0E7A4F] shrink-0"
                  />
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-mono-num text-[11px] font-extrabold text-[#D4A437]">
                        {String(step.ordem).padStart(2, '0')}
                      </span>
                      <span className="text-xs font-extrabold text-[#0B1F40] dark:text-white">
                        {step.label}
                      </span>
                      <span className="rounded bg-[#F1F5FA] dark:bg-[#132542] px-1.5 py-0.5 text-[10px] font-bold text-[#475569] dark:text-[#A9BBD4]">
                        {step.area}
                      </span>
                    </div>
                    <div className="text-[11px] text-[#5B6B85] dark:text-[#9BB0CC] mt-0.5">
                      {step.autoSummary}
                    </div>
                  </div>
                </label>

                <div className="text-right shrink-0 text-[11px]">
                  {step.concluido ? (
                    <div className="text-emerald-700 dark:text-emerald-300 font-bold inline-flex items-center gap-1">
                      <CheckCircle2 className="h-3.5 w-3.5" />
                      <span>Validado por {step.validadoPor || actorName}</span>
                    </div>
                  ) : (
                    <span
                      className={`font-semibold ${
                        step.autoSignal === 'atencao'
                          ? 'text-amber-700 dark:text-amber-300'
                          : 'text-[#64748B]'
                      }`}
                    >
                      {step.autoSignal === 'atencao' ? 'Requer conferência' : 'Aguardando validação'}
                    </span>
                  )}
                </div>
              </div>
            ))}
          </div>

          {closingData.record?.reaberturas && closingData.record.reaberturas.length > 0 && (
            <div className="rounded-xl border border-[#DCE3EE] dark:border-[#1E2E4A] bg-white dark:bg-[#0D192D] p-4 space-y-2">
              <div className="flex items-center gap-1.5 text-xs font-extrabold text-[#0B1F40] dark:text-white">
                <History className="h-4 w-4 text-[#D4A437]" />
                Histórico de Reaberturas Formais desta Competência
              </div>
              {closingData.record.reaberturas.map((r) => (
                <div
                  key={r.id}
                  className="rounded-lg bg-[#F8FAFD] dark:bg-[#0A1424] border border-[#E5ECF5] dark:border-[#1E2E4A] px-3 py-2 text-xs"
                >
                  <div className="font-bold text-[#0B1F40] dark:text-white">
                    {r.usuario} · {new Date(r.dataHora).toLocaleString('pt-BR')}
                  </div>
                  <div className="text-[#475569] dark:text-[#B5C4DA]">Justificativa: {r.justificativa}</div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* TAB 2: Company Framing Profile + Normative Rules Catalog with Effective Dates */}
      {activeTab === 'normas' && (
        <div className="space-y-4">
          {/* Selected Company Framing Card */}
          <div className="rounded-xl border border-[#DCE3EE] dark:border-[#1E2E4A] bg-white dark:bg-[#0D192D] p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h4 className="text-sm font-extrabold text-[#0B1F40] dark:text-white">
                  Enquadramento Contábil e Operacional — {selectedClient?.nome}
                </h4>
                <p className="text-xs text-[#5B6B85] dark:text-[#9BB0CC]">
                  Define automaticamente normas aplicáveis, demonstrações exigidas, obrigações fiscais e rotinas de pessoal.
                </p>
              </div>
              <button
                type="button"
                onClick={openFramingEditor}
                data-testid="btn-edit-company-framing"
                className="inline-flex items-center gap-1.5 rounded-lg apex-btn-navy px-3 py-1.5 text-xs font-extrabold cursor-pointer"
              >
                <Edit3 className="h-3.5 w-3.5" />
                Ajustar Enquadramento
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5 text-xs">
              <div className="rounded-lg border border-[#E5ECF5] dark:border-[#1E2E4A] bg-[#F8FAFD] dark:bg-[#0A1424] p-2.5">
                <div className="text-[10px] font-bold uppercase text-[#64748B]">Regime & Porte</div>
                <div className="font-bold text-[#0B1F40] dark:text-white mt-0.5">
                  {TAX_REGIME_LABELS[profile.regime]}
                </div>
                <div className="text-[11px] text-[#5B6B85]">{COMPANY_SIZE_LABELS[profile.porte]}</div>
              </div>
              <div className="rounded-lg border border-[#E5ECF5] dark:border-[#1E2E4A] bg-[#F8FAFD] dark:bg-[#0A1424] p-2.5">
                <div className="text-[10px] font-bold uppercase text-[#64748B]">Norma Contábil CFC</div>
                <div className="font-bold text-[#0B1F40] dark:text-white mt-0.5">
                  {ACCOUNTING_STANDARD_LABELS[profile.enquadramentoContabil].split('—')[0].trim()}
                </div>
                <div className="text-[11px] text-[#5B6B85]">
                  {RECOGNITION_BASIS_LABELS[profile.regimeReconhecimento]}
                </div>
              </div>
              <div className="rounded-lg border border-[#E5ECF5] dark:border-[#1E2E4A] bg-[#F8FAFD] dark:bg-[#0A1424] p-2.5">
                <div className="text-[10px] font-bold uppercase text-[#64748B]">Atividade & Apuração</div>
                <div className="font-bold text-[#0B1F40] dark:text-white mt-0.5">
                  {COMPANY_ACTIVITY_LABELS[profile.atividadeEconomica]}
                </div>
                <div className="text-[11px] text-[#5B6B85]">
                  {TAX_PERIODICITY_LABELS[profile.periodicidadeApuracao]}
                </div>
              </div>
              <div className="rounded-lg border border-[#E5ECF5] dark:border-[#1E2E4A] bg-[#F8FAFD] dark:bg-[#0A1424] p-2.5">
                <div className="text-[10px] font-bold uppercase text-[#64748B]">Escopo Operacional</div>
                <div className="font-bold text-[#0B1F40] dark:text-white mt-0.5">
                  {profile.usaEstoque ? 'Controla Estoque' : 'Sem Estoque'} ·{' '}
                  {profile.possuiFolha ? 'Com Folha DP' : 'Sem Folha'}
                </div>
                <div className="text-[11px] text-[#5B6B85]">
                  Resp.: {selectedClient?.responsavelContabil || state.config.prest.contador || 'A definir'}
                </div>
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-3 pt-1 text-xs">
              <div className="rounded-lg border border-[#E5ECF5] dark:border-[#1E2E4A] p-3 space-y-1">
                <div className="font-extrabold text-[#0B1F40] dark:text-[#F0C85B]">
                  Demonstrações Aplicáveis
                </div>
                <ul className="space-y-0.5 text-[#334155] dark:text-[#C5D2E6]">
                  {profile.demonstracoesObrigatorias.map((d) => (
                    <li key={d}>• {d}</li>
                  ))}
                </ul>
              </div>
              <div className="rounded-lg border border-[#E5ECF5] dark:border-[#1E2E4A] p-3 space-y-1">
                <div className="font-extrabold text-[#0B1F40] dark:text-[#F0C85B]">
                  Obrigações Fiscais do Perfil
                </div>
                <ul className="space-y-0.5 text-[#334155] dark:text-[#C5D2E6]">
                  {profile.obrigacoesFiscais.map((o) => (
                    <li key={o}>• {o}</li>
                  ))}
                </ul>
              </div>
              <div className="rounded-lg border border-[#E5ECF5] dark:border-[#1E2E4A] p-3 space-y-1">
                <div className="font-extrabold text-[#0B1F40] dark:text-[#F0C85B]">
                  Obrigações Trabalhistas / DP
                </div>
                <ul className="space-y-0.5 text-[#334155] dark:text-[#C5D2E6]">
                  {profile.obrigacoesPessoal.map((p) => (
                    <li key={p}>• {p}</li>
                  ))}
                </ul>
              </div>
            </div>
          </div>

          {/* Normative Rules Registry with Effective-Date Control */}
          <div className="rounded-xl border border-[#DCE3EE] dark:border-[#1E2E4A] bg-white dark:bg-[#0D192D] overflow-hidden">
            <div className="px-4 py-3 border-b border-[#E5ECF5] dark:border-[#1E2E4A] flex flex-wrap items-center justify-between gap-2">
              <div>
                <h4 className="text-sm font-extrabold text-[#0B1F40] dark:text-white">
                  Regras Normativas e Conformidade Legal (Controle de Vigência)
                </h4>
                <p className="text-xs text-[#5B6B85] dark:text-[#9BB0CC]">
                  Atualizações de normas CFC, SPED e regimes tributários respeitam a competência de vigência e nunca alteram períodos já encerrados.
                </p>
              </div>
              <span className="text-xs font-bold text-[#0B1F40] dark:text-[#F0C85B]">
                {profile.normasAplicaveis.length} norma(s) vigente(s) para {selectedClient?.nome} em {competencia}
              </span>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="border-b border-[#E5ECF5] dark:border-[#1E2E4A] bg-[#F8FAFD] dark:bg-[#0A1424] text-[11px] font-bold uppercase tracking-wider text-[#5B6B85]">
                    <th className="py-2.5 px-3">Norma / Código</th>
                    <th className="py-2.5 px-3">Escopo</th>
                    <th className="py-2.5 px-3">Vigência</th>
                    <th className="py-2.5 px-3">Versão</th>
                    <th className="py-2.5 px-3">Aplica à Empresa</th>
                    <th className="py-2.5 px-3 text-right">Atualizar</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#EDF2F7] dark:divide-[#1A2942]">
                  {allRules.map((rule) => {
                    const matched = profile.normasAplicaveis.find((n) => n.id === rule.id);
                    return (
                      <tr key={rule.id} className="hover:bg-[#F9FBFE] dark:hover:bg-[#102038]/60">
                        <td className="py-2.5 px-3">
                          <div className="font-extrabold text-[#0B1F40] dark:text-white">
                            {rule.codigo} — {rule.titulo}
                          </div>
                          <div className="text-[11px] text-[#5B6B85] dark:text-[#9BB0CC] mt-0.5">
                            {rule.descricao}
                          </div>
                        </td>
                        <td className="py-2.5 px-3 whitespace-nowrap text-[#475569] dark:text-[#B5C4DA]">
                          {NORMATIVE_SCOPE_LABELS[rule.escopo]}
                        </td>
                        <td className="py-2.5 px-3 whitespace-nowrap font-mono-num">
                          {rule.vigenciaInicio} → {rule.vigenciaFim || 'Atual'}
                        </td>
                        <td className="py-2.5 px-3 whitespace-nowrap font-mono-num font-bold">
                          v{matched?.versao || rule.versao}
                        </td>
                        <td className="py-2.5 px-3 whitespace-nowrap">
                          {matched ? (
                            <span className="rounded bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800 px-2 py-0.5 text-[10px] font-bold text-emerald-800 dark:text-emerald-300">
                              Aplicável ({competencia})
                            </span>
                          ) : (
                            <span className="text-[11px] text-[#94A3B8]">Outro perfil/vigência</span>
                          )}
                        </td>
                        <td className="py-2.5 px-3 text-right whitespace-nowrap">
                          <button
                            type="button"
                            onClick={() => openRuleEditor(rule)}
                            className="rounded-md border border-[#D8E0EC] dark:border-[#243656] px-2.5 py-1 text-[11px] font-bold text-[#0B1F40] dark:text-[#DCE7F7] hover:bg-[#F1F5F9] dark:hover:bg-[#152742] cursor-pointer"
                          >
                            Editar vigência
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* Reopen Modal */}
      <Modal
        open={reopenModalOpen}
        onClose={() => setReopenModalOpen(false)}
        title={`Reabrir Competência ${competencia} — Registro Formal`}
      >
        <form onSubmit={handleConfirmReopen} className="space-y-3">
          <p className="text-xs text-[#5B6B85] dark:text-[#9BB0CC]">
            A reabertura preserva todo o histórico anterior de encerramento e grava a justificativa com data, hora e responsável.
          </p>
          <label className="block text-xs font-bold text-[#334155] dark:text-[#C5D2E6]">
            Justificativa formal da reabertura *
            <textarea
              rows={3}
              value={reopenReason}
              onChange={(e) => setReopenReason(e.target.value)}
              placeholder="Ex.: Recebimento de nota fiscal complementar emitida após o encerramento mensal."
              className="mt-1 w-full rounded-lg border border-[#D8E0EC] dark:border-[#243656] bg-[#F8FAFD] dark:bg-[#0A1424] px-3 py-2 text-xs"
            />
          </label>
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setReopenModalOpen(false)}
              className="rounded-lg border border-[#D8E0EC] dark:border-[#243656] px-3 py-1.5 text-xs font-bold cursor-pointer"
            >
              Cancelar
            </button>
            <button
              type="submit"
              className="rounded-lg bg-amber-600 hover:bg-amber-700 text-white px-4 py-1.5 text-xs font-extrabold cursor-pointer"
            >
              Confirmar Reabertura
            </button>
          </div>
        </form>
      </Modal>

      {/* Framing Editor Modal */}
      <Modal
        open={framingModalOpen}
        onClose={() => setFramingModalOpen(false)}
        title={`Enquadramento Contábil — ${selectedClient?.nome || ''}`}
      >
        <form onSubmit={handleSaveFraming} className="space-y-3">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <label className="block text-xs font-bold text-[#334155] dark:text-[#C5D2E6]">
              Porte da Empresa
              <select
                value={fPorte}
                onChange={(e) => setFPorte(e.target.value as CompanySize)}
                className="mt-1 w-full rounded-lg border border-[#D8E0EC] dark:border-[#243656] bg-[#F8FAFD] dark:bg-[#0A1424] px-3 py-2 text-xs"
              >
                {(Object.keys(COMPANY_SIZE_LABELS) as CompanySize[]).map((k) => (
                  <option key={k} value={k}>
                    {COMPANY_SIZE_LABELS[k]}
                  </option>
                ))}
              </select>
            </label>
            <label className="block text-xs font-bold text-[#334155] dark:text-[#C5D2E6]">
              Atividade Econômica
              <select
                value={fAtividade}
                onChange={(e) => setFAtividade(e.target.value as CompanyActivitySector)}
                className="mt-1 w-full rounded-lg border border-[#D8E0EC] dark:border-[#243656] bg-[#F8FAFD] dark:bg-[#0A1424] px-3 py-2 text-xs"
              >
                {(Object.keys(COMPANY_ACTIVITY_LABELS) as CompanyActivitySector[]).map((k) => (
                  <option key={k} value={k}>
                    {COMPANY_ACTIVITY_LABELS[k]}
                  </option>
                ))}
              </select>
            </label>
            <label className="block sm:col-span-2 text-xs font-bold text-[#334155] dark:text-[#C5D2E6]">
              Norma Contábil Aplicável (CFC)
              <select
                value={fNorma}
                onChange={(e) => setFNorma(e.target.value as AccountingStandardCode)}
                className="mt-1 w-full rounded-lg border border-[#D8E0EC] dark:border-[#243656] bg-[#F8FAFD] dark:bg-[#0A1424] px-3 py-2 text-xs"
              >
                {(Object.keys(ACCOUNTING_STANDARD_LABELS) as AccountingStandardCode[]).map((k) => (
                  <option key={k} value={k}>
                    {ACCOUNTING_STANDARD_LABELS[k]}
                  </option>
                ))}
              </select>
            </label>
            <label className="block text-xs font-bold text-[#334155] dark:text-[#C5D2E6]">
              Regime de Reconhecimento
              <select
                value={fReconhecimento}
                onChange={(e) => setFReconhecimento(e.target.value as RecognitionBasis)}
                className="mt-1 w-full rounded-lg border border-[#D8E0EC] dark:border-[#243656] bg-[#F8FAFD] dark:bg-[#0A1424] px-3 py-2 text-xs"
              >
                {(Object.keys(RECOGNITION_BASIS_LABELS) as RecognitionBasis[]).map((k) => (
                  <option key={k} value={k}>
                    {RECOGNITION_BASIS_LABELS[k]}
                  </option>
                ))}
              </select>
            </label>
            <label className="block text-xs font-bold text-[#334155] dark:text-[#C5D2E6]">
              Periodicidade de Apuração
              <select
                value={fPeriodicidade}
                onChange={(e) => setFPeriodicidade(e.target.value as TaxFilingPeriodicity)}
                className="mt-1 w-full rounded-lg border border-[#D8E0EC] dark:border-[#243656] bg-[#F8FAFD] dark:bg-[#0A1424] px-3 py-2 text-xs"
              >
                {(Object.keys(TAX_PERIODICITY_LABELS) as TaxFilingPeriodicity[]).map((k) => (
                  <option key={k} value={k}>
                    {TAX_PERIODICITY_LABELS[k]}
                  </option>
                ))}
              </select>
            </label>
            <label className="block text-xs font-bold text-[#334155] dark:text-[#C5D2E6]">
              Inscrição Estadual (IE)
              <input
                value={fIe}
                onChange={(e) => setFIe(e.target.value)}
                placeholder="Isento ou número"
                className="mt-1 w-full rounded-lg border border-[#D8E0EC] dark:border-[#243656] bg-[#F8FAFD] dark:bg-[#0A1424] px-3 py-2 text-xs font-mono-num"
              />
            </label>
            <label className="block text-xs font-bold text-[#334155] dark:text-[#C5D2E6]">
              Inscrição Municipal (IM)
              <input
                value={fIm}
                onChange={(e) => setFIm(e.target.value)}
                placeholder="Número municipal"
                className="mt-1 w-full rounded-lg border border-[#D8E0EC] dark:border-[#243656] bg-[#F8FAFD] dark:bg-[#0A1424] px-3 py-2 text-xs font-mono-num"
              />
            </label>
            <label className="block sm:col-span-2 text-xs font-bold text-[#334155] dark:text-[#C5D2E6]">
              Contador / Responsável Técnico da Empresa
              <input
                value={fResp}
                onChange={(e) => setFResp(e.target.value)}
                className="mt-1 w-full rounded-lg border border-[#D8E0EC] dark:border-[#243656] bg-[#F8FAFD] dark:bg-[#0A1424] px-3 py-2 text-xs"
              />
            </label>
          </div>
          <div className="flex flex-wrap gap-4 pt-1">
            <label className="inline-flex items-center gap-2 text-xs font-semibold cursor-pointer">
              <input
                type="checkbox"
                checked={fUsaEstoque}
                onChange={(e) => setFUsaEstoque(e.target.checked)}
                className="h-4 w-4 accent-[#0B1F40]"
              />
              Empresa controla estoque / mercadorias
            </label>
            <label className="inline-flex items-center gap-2 text-xs font-semibold cursor-pointer">
              <input
                type="checkbox"
                checked={fPossuiFolha}
                onChange={(e) => setFPossuiFolha(e.target.checked)}
                className="h-4 w-4 accent-[#0B1F40]"
              />
              Empresa possui folha de pagamento / pró-labore
            </label>
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setFramingModalOpen(false)}
              className="rounded-lg border border-[#D8E0EC] dark:border-[#243656] px-3 py-1.5 text-xs font-bold cursor-pointer"
            >
              Cancelar
            </button>
            <button
              type="submit"
              className="rounded-lg apex-btn-navy px-4 py-1.5 text-xs font-extrabold cursor-pointer"
            >
              Salvar Enquadramento
            </button>
          </div>
        </form>
      </Modal>

      {/* Normative Rule Version Editor Modal */}
      <Modal
        open={Boolean(editingRule)}
        onClose={() => setEditingRule(null)}
        title={`Atualizar Regra Normativa — ${editingRule?.codigo || ''}`}
      >
        {editingRule && (
          <form onSubmit={handleSaveRuleVersion} className="space-y-3">
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <label className="block text-xs font-bold text-[#334155] dark:text-[#C5D2E6]">
                Nova Versão
                <input
                  value={rVersao}
                  onChange={(e) => setRVersao(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-[#D8E0EC] dark:border-[#243656] bg-[#F8FAFD] dark:bg-[#0A1424] px-3 py-2 text-xs font-mono-num"
                />
              </label>
              <label className="block text-xs font-bold text-[#334155] dark:text-[#C5D2E6]">
                Vigência Início
                <input
                  type="month"
                  value={rVigInicio}
                  onChange={(e) => setRVigInicio(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-[#D8E0EC] dark:border-[#243656] bg-[#F8FAFD] dark:bg-[#0A1424] px-3 py-2 text-xs font-mono-num"
                />
              </label>
              <label className="block text-xs font-bold text-[#334155] dark:text-[#C5D2E6]">
                Vigência Fim (opcional)
                <input
                  type="month"
                  value={rVigFim}
                  onChange={(e) => setRVigFim(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-[#D8E0EC] dark:border-[#243656] bg-[#F8FAFD] dark:bg-[#0A1424] px-3 py-2 text-xs font-mono-num"
                />
              </label>
            </div>
            <label className="block text-xs font-bold text-[#334155] dark:text-[#C5D2E6]">
              Diretriz Técnica / Descrição
              <textarea
                rows={3}
                value={rDesc}
                onChange={(e) => setRDesc(e.target.value)}
                className="mt-1 w-full rounded-lg border border-[#D8E0EC] dark:border-[#243656] bg-[#F8FAFD] dark:bg-[#0A1424] px-3 py-2 text-xs"
              />
            </label>
            <label className="block text-xs font-bold text-[#334155] dark:text-[#C5D2E6]">
              Resumo da alteração normativa (histórico)
              <input
                value={rResumo}
                onChange={(e) => setRResumo(e.target.value)}
                placeholder="Ex.: Atualização de limite ou regra CFC vigente a partir da competência informada"
                className="mt-1 w-full rounded-lg border border-[#D8E0EC] dark:border-[#243656] bg-[#F8FAFD] dark:bg-[#0A1424] px-3 py-2 text-xs"
              />
            </label>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setEditingRule(null)}
                className="rounded-lg border border-[#D8E0EC] dark:border-[#243656] px-3 py-1.5 text-xs font-bold cursor-pointer"
              >
                Cancelar
              </button>
              <button
                type="submit"
                className="rounded-lg apex-btn-navy px-4 py-1.5 text-xs font-extrabold cursor-pointer"
              >
                Publicar Versão
              </button>
            </div>
          </form>
        )}
      </Modal>
    </div>
  );
};
