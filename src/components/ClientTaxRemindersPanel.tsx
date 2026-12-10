import { FormEvent, useMemo, useState } from 'react';
import {
  AlertTriangle,
  BellRing,
  CalendarClock,
  CheckCircle2,
  Pencil,
  Plus,
  Sparkles,
  Trash2,
} from 'lucide-react';
import { AppState, Client, TaxObligationReminder } from '../types/apex';
import { brl, formatDate, formatReference, uid } from '../utils/format';
import {
  buildClientTaxAlertSummary,
  clampDueDay,
  clampNoticeDays,
  createDefaultClientTaxReminders,
  DEFAULT_TAX_TOLERANCE_DAYS,
  EvaluatedTaxReminder,
  formatTaxCountdown,
  resolveTaxDefaultTemplates,
  TaxDueUrgency,
} from '../utils/taxReminders';
import { useConfirmAction } from './ConfirmDialogContext';
import { ConfirmDeleteModal, Modal } from './Modal';
import { StatusLabel } from './StatusBadge';

interface ClientTaxRemindersProps {
  state: AppState;
  client: Client;
  today: string;
  canDelete: boolean;
  onUpdateState: (updater: (prev: AppState) => AppState, auditAction?: string) => void;
  onNavigateGuides?: () => void;
  onNotify: (msg: string, isOk?: boolean) => void;
}

const URGENCY_BADGE: Record<
  TaxDueUrgency,
  { tone: 'danger' | 'warning' | 'success' | 'neutral'; label: string }
> = {
  vencido: { tone: 'danger', label: 'Vencido' },
  vence_hoje: { tone: 'danger', label: 'Vence hoje' },
  proximo: { tone: 'warning', label: 'Próximo' },
  agendado: { tone: 'neutral', label: 'Agendado' },
  quitado: { tone: 'success', label: 'Pago no mês' },
  inativo: { tone: 'neutral', label: 'Inativo' },
};

export function ClientTaxAlertsBanner({
  state,
  client,
  today,
  onUpdateState,
  onNavigateGuides,
  onNotify,
}: Omit<ClientTaxRemindersProps, 'canDelete'>) {
  const { confirmAction } = useConfirmAction();
  const toleranceDays = state.config.taxToleranceDays ?? DEFAULT_TAX_TOLERANCE_DAYS;
  const summary = useMemo(
    () =>
      buildClientTaxAlertSummary(
        state.taxReminders || [],
        client.id,
        state.d || [],
        today,
        7,
        toleranceDays,
      ),
    [state.taxReminders, client.id, state.d, today, toleranceDays],
  );

  if (summary.totalAlerts === 0) return null;

  const handleMarkPaidInCompetence = async (item: EvaluatedTaxReminder) => {
    const comp = summary.competence;
    const confirmed = await confirmAction({
      title: 'Deseja confirmar a baixa deste imposto?',
      description: `Deseja marcar ${item.reminder.codigo} (${formatReference(comp)}) como pago para ${client.nome}?`,
      amount: item.reminder.valorEstimado || undefined,
      warningNote: 'Nenhuma conta ou guia é baixada sem sua confirmação.',
      confirmLabel: 'Sim, confirmar baixa',
      cancelLabel: 'Cancelar',
      tone: 'warning',
    });
    if (!confirmed) return;
    onUpdateState(
      (prev) => ({
        ...prev,
        taxReminders: (prev.taxReminders || []).map((r) =>
          r.id === item.reminder.id
            ? {
                ...r,
                competenciasPagas: [...new Set([...(r.competenciasPagas || []), comp])],
              }
            : r,
        ),
      }),
      `Marcou imposto mensal ${item.reminder.codigo} (${formatReference(comp)}) como pago para ${client.nome}`,
    );
    onNotify(`${item.reminder.codigo} (${formatReference(comp)}) marcado como pago.`, true);
  };

  const hasCritical = summary.overdueCount > 0 || summary.dueTodayCount > 0;

  return (
    <section
      role="region"
      aria-label="Alertas de vencimento de impostos do cliente"
      className={`rounded-xl border overflow-hidden ${
        hasCritical
          ? 'border-[#B03A2E]/40 dark:border-[#F07B6E]/40 bg-[#FEF2F2]/80 dark:bg-[#2A1B22]/85'
          : 'border-[#D97706]/40 dark:border-[#D4A437]/40 bg-[#FFFBEB]/85 dark:bg-[#192334]'
      }`}
    >
      <div
        className={`px-4 py-3 flex flex-wrap items-center justify-between gap-3 border-b ${
          hasCritical
            ? 'border-[#B03A2E]/20 dark:border-[#F07B6E]/25'
            : 'border-[#E5CFA0]/60 dark:border-[#26354F]'
        }`}
      >
        <div className="flex items-start sm:items-center gap-3 min-w-0">
          <div
            className={`h-8 w-8 rounded-lg flex items-center justify-center shrink-0 border ${
              hasCritical
                ? 'bg-[#FEE2E2] dark:bg-[#3A2029] border-[#B03A2E]/30 text-[#B03A2E] dark:text-[#F07B6E]'
                : 'bg-[#FEF3C7] dark:bg-[#2A261C] border-[#D97706]/30 text-[#B45309] dark:text-[#FBBF24]'
            }`}
          >
            {hasCritical ? <AlertTriangle className="h-4 w-4" /> : <BellRing className="h-4 w-4" />}
          </div>
          <div className="min-w-0">
            <h4 className="text-sm font-extrabold text-[#0B1F40] dark:text-[#F1F3F8]">
              Lembrete fiscal ao contador — Impostos com prazo próximo ({formatReference(summary.competence)})
            </h4>
            <p className="text-xs text-[#4B5A73] dark:text-[#B3BFD3] font-mono-num">
              {summary.totalAlerts} obrigação(ões) exigindo atenção
              {summary.overdueCount > 0 && ` · ${summary.overdueCount} vencida(s)`}
              {summary.dueTodayCount > 0 && ` · ${summary.dueTodayCount} vence(m) hoje`}
              {summary.upcomingCount > 0 && ` · ${summary.upcomingCount} próxima(s)`}
              {summary.estimatedAlertTotal > 0 && ` · Estimado: ${brl(summary.estimatedAlertTotal)}`}
            </p>
          </div>
        </div>

        {onNavigateGuides && (
          <button
            type="button"
            onClick={onNavigateGuides}
            className="rounded-lg border border-[#E0E4EC] dark:border-[#2A3B59] bg-white dark:bg-[#111F36] px-3 py-1.5 text-xs font-bold text-[#0B1F40] dark:text-[#F1F3F8] hover:bg-[#F1F3F9] dark:hover:bg-[#17263F] transition cursor-pointer whitespace-nowrap print:hidden"
          >
            Enviar guias do cliente
          </button>
        )}
      </div>

      <div
        className={`divide-y ${
          hasCritical
            ? 'divide-[#B03A2E]/15 dark:divide-[#F07B6E]/20'
            : 'divide-[#E5CFA0]/50 dark:divide-[#26354F]'
        }`}
      >
        {summary.activeAlerts.map((item) => (
          <div
            key={item.reminder.id}
            className="px-4 py-2.5 flex flex-wrap items-center justify-between gap-3 text-sm"
          >
            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-2 text-xs">
                <span
                  className={`font-extrabold ${
                    item.urgency === 'vencido' || item.urgency === 'vence_hoje'
                      ? 'text-[#B03A2E] dark:text-[#F07B6E]'
                      : 'text-[#B45309] dark:text-[#FBBF24]'
                  }`}
                >
                  {formatTaxCountdown(item.daysRemaining, item.businessDaysRemaining)}
                </span>
                <span className="font-mono-num text-[#4B5A73] dark:text-[#B3BFD3]">
                  Prazo legal: {formatDate(item.dueDateIso)}
                  {item.legalAdjusted && item.adjustmentReason ? ` (${item.adjustmentReason})` : ''}
                </span>
                <span className="font-bold text-[#0B1F40] dark:text-[#F1F3F8]">
                  [{item.reminder.codigo}]
                </span>
              </div>
              <div className="font-semibold text-[#0B1F40] dark:text-[#F1F3F8]">
                {item.reminder.nome}
              </div>
              {item.reminder.observacao && (
                <div className="text-xs text-[#4B5A73] dark:text-[#B3BFD3] truncate">
                  {item.reminder.observacao}
                </div>
              )}
            </div>

            <div className="flex items-center gap-3 shrink-0 ml-auto">
              {Boolean(item.reminder.valorEstimado) && (
                <span className="font-mono-num font-bold text-[#0B1F40] dark:text-[#F1F3F8]">
                  {brl(item.reminder.valorEstimado || 0)}
                </span>
              )}
              <button
                type="button"
                onClick={() => void handleMarkPaidInCompetence(item)}
                className="inline-flex items-center gap-1 rounded-lg bg-[#0E7A4F] text-white px-2.5 py-1 text-xs font-bold hover:brightness-110 transition cursor-pointer whitespace-nowrap print:hidden"
              >
                <CheckCircle2 className="h-3.5 w-3.5" />
                Marcar pago
              </button>
            </div>
          </div>
        ))}

        {summary.guideAlerts.map((ga) => (
          <div
            key={ga.guide.id}
            className="px-4 py-2.5 flex flex-wrap items-center justify-between gap-3 text-sm"
          >
            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-2 text-xs">
                <span
                  className={`font-extrabold ${
                    ga.urgency === 'vencido' || ga.urgency === 'vence_hoje'
                      ? 'text-[#B03A2E] dark:text-[#F07B6E]'
                      : 'text-[#B45309] dark:text-[#FBBF24]'
                  }`}
                >
                  {formatTaxCountdown(ga.daysRemaining, ga.businessDaysRemaining)}
                </span>
                <span className="font-mono-num text-[#4B5A73] dark:text-[#B3BFD3]">
                  Guia emitida · Vencimento: {formatDate(ga.dueDateIso)}
                </span>
              </div>
              <div className="font-semibold text-[#0B1F40] dark:text-[#F1F3F8]">
                {ga.guide.nome}
              </div>
            </div>

            <div className="flex items-center gap-3 shrink-0 ml-auto">
              {Boolean(ga.guide.valor) && (
                <span className="font-mono-num font-bold text-[#0B1F40] dark:text-[#F1F3F8]">
                  {brl(ga.guide.valor || 0)}
                </span>
              )}
              {onNavigateGuides && (
                <button
                  type="button"
                  onClick={onNavigateGuides}
                  className="rounded-lg border border-[#E0E4EC] dark:border-[#2A3B59] bg-white dark:bg-[#111F36] px-2.5 py-1 text-xs font-bold text-[#0B1F40] dark:text-[#F1F3F8] hover:bg-[#F1F3F9] dark:hover:bg-[#17263F] transition cursor-pointer whitespace-nowrap print:hidden"
                >
                  Abrir guia
                </button>
              )}
            </div>
          </div>
        ))}
      </div>
    </section>
  );
}

export function ClientTaxRemindersPanel({
  state,
  client,
  today,
  canDelete,
  onUpdateState,
  onNotify,
}: Omit<ClientTaxRemindersProps, 'onNavigateGuides'>) {
  const { confirmAction } = useConfirmAction();
  const toleranceDays = state.config.taxToleranceDays ?? DEFAULT_TAX_TOLERANCE_DAYS;
  const summary = useMemo(
    () =>
      buildClientTaxAlertSummary(
        state.taxReminders || [],
        client.id,
        state.d || [],
        today,
        7,
        toleranceDays,
      ),
    [state.taxReminders, client.id, state.d, today, toleranceDays],
  );

  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<TaxObligationReminder | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<TaxObligationReminder | null>(null);

  // Modal fields
  const [codigo, setCodigo] = useState('DAS');
  const [nome, setNome] = useState('');
  const [diaVencimento, setDiaVencimento] = useState('20');
  const [antecedenciaDias, setAntecedenciaDias] = useState('5');
  const [valorEstimado, setValorEstimado] = useState('');
  const [observacao, setObservacao] = useState('');
  const [ativo, setAtivo] = useState(true);

  const configuredTemplates = useMemo(
    () => resolveTaxDefaultTemplates(state.config.taxDefaults).filter((t) => t.ativo !== false),
    [state.config.taxDefaults],
  );

  const existingCodes = new Set(
    summary.evaluated.map((e) => e.reminder.codigo.trim().toUpperCase()),
  );
  const missingDefaultsCount = configuredTemplates.filter(
    (t) => !existingCodes.has(t.codigo),
  ).length;

  const openCreateModal = () => {
    const first = configuredTemplates[0];
    setEditing(null);
    setCodigo(first?.codigo || 'DAS');
    setNome(first?.nome || 'DAS — Simples Nacional');
    setDiaVencimento(String(first?.diaVencimento ?? 20));
    setAntecedenciaDias(String(first?.antecedenciaDias ?? 5));
    setValorEstimado('');
    setObservacao(first?.observacao || 'Apuração mensal do Simples Nacional (PGDAS-D)');
    setAtivo(true);
    setModalOpen(true);
  };

  const openEditModal = (rem: TaxObligationReminder) => {
    setEditing(rem);
    setCodigo(rem.codigo);
    setNome(rem.nome);
    setDiaVencimento(String(rem.diaVencimento));
    setAntecedenciaDias(String(rem.antecedenciaDias));
    setValorEstimado(rem.valorEstimado ? String(rem.valorEstimado) : '');
    setObservacao(rem.observacao || '');
    setAtivo(rem.ativo);
    setModalOpen(true);
  };

  const applyTemplate = (tplCode: string) => {
    const tpl = configuredTemplates.find((t) => t.codigo === tplCode);
    if (!tpl) return;
    setCodigo(tpl.codigo);
    setNome(tpl.nome);
    setDiaVencimento(String(tpl.diaVencimento));
    setAntecedenciaDias(String(tpl.antecedenciaDias));
    setObservacao(tpl.observacao || '');
  };

  const handleLoadDefaults = () => {
    const added = createDefaultClientTaxReminders(
      client.id,
      state.taxReminders || [],
      'all',
      false,
      configuredTemplates,
    );
    if (!added.length) {
      onNotify('Os impostos mensais padrão já estão cadastrados para este cliente.', true);
      return;
    }
    onUpdateState(
      (prev) => ({
        ...prev,
        taxReminders: [...(prev.taxReminders || []), ...added],
      }),
      `Carregou ${added.length} lembrete(s) de impostos mensais padrão para ${client.nome}`,
    );
    onNotify(`${added.length} imposto(s) mensal(is) carregado(s) na agenda do cliente.`, true);
  };

  const handleSaveReminder = (e: FormEvent) => {
    e.preventDefault();
    if (!codigo.trim() || !nome.trim()) {
      onNotify('Informe a sigla e o nome do imposto.');
      return;
    }

    const day = clampDueDay(Number(diaVencimento));
    const notice = clampNoticeDays(Number(antecedenciaDias));
    const estValue = valorEstimado ? Number(valorEstimado) : undefined;

    if (editing) {
      onUpdateState(
        (prev) => ({
          ...prev,
          taxReminders: (prev.taxReminders || []).map((r) =>
            r.id === editing.id
              ? {
                  ...r,
                  codigo: codigo.trim().toUpperCase(),
                  nome: nome.trim(),
                  diaVencimento: day,
                  antecedenciaDias: notice,
                  valorEstimado: estValue,
                  observacao: observacao.trim() || undefined,
                  ativo,
                }
              : r,
          ),
        }),
        `Editou lembrete fiscal ${codigo.trim().toUpperCase()} (${client.nome}) — vence dia ${day}`,
      );
      onNotify('Lembrete de imposto atualizado.', true);
    } else {
      const novo: TaxObligationReminder = {
        id: uid(),
        cli: client.id,
        codigo: codigo.trim().toUpperCase(),
        nome: nome.trim(),
        diaVencimento: day,
        antecedenciaDias: notice,
        valorEstimado: estValue,
        ativo,
        competenciasPagas: [],
        observacao: observacao.trim() || undefined,
      };
      onUpdateState(
        (prev) => ({
          ...prev,
          taxReminders: [...(prev.taxReminders || []), novo],
        }),
        `Cadastrou lembrete de imposto mensal ${novo.codigo} (dia ${novo.diaVencimento}) para ${client.nome}`,
      );
      onNotify('Lembrete de imposto mensal cadastrado.', true);
    }
    setModalOpen(false);
  };

  const handleTogglePaid = async (item: EvaluatedTaxReminder) => {
    const comp = summary.competence;
    const isManualPaid = Boolean(item.reminder.competenciasPagas?.includes(comp));
    const confirmed = await confirmAction({
      title: isManualPaid
        ? 'Deseja confirmar a reabertura deste imposto?'
        : 'Deseja confirmar a baixa deste imposto?',
      description: isManualPaid
        ? `Deseja reabrir ${item.reminder.codigo} (${formatReference(comp)}) de ${client.nome}?`
        : `Deseja confirmar o pagamento de ${item.reminder.codigo} (${formatReference(comp)}) para ${client.nome}?`,
      amount: item.reminder.valorEstimado || undefined,
      warningNote: 'Nenhuma conta ou guia é baixada sem sua confirmação.',
      confirmLabel: isManualPaid ? 'Sim, reabrir' : 'Sim, confirmar baixa',
      cancelLabel: 'Cancelar',
      tone: 'warning',
    });
    if (!confirmed) return;
    onUpdateState(
      (prev) => ({
        ...prev,
        taxReminders: (prev.taxReminders || []).map((r) => {
          if (r.id !== item.reminder.id) return r;
          const currentList = r.competenciasPagas || [];
          const nextList = isManualPaid
            ? currentList.filter((c) => c !== comp)
            : [...new Set([...currentList, comp])];
          return { ...r, competenciasPagas: nextList };
        }),
      }),
      isManualPaid
        ? `Reabriu imposto ${item.reminder.codigo} (${formatReference(comp)}) de ${client.nome}`
        : `Marcou imposto ${item.reminder.codigo} (${formatReference(comp)}) como pago para ${client.nome}`,
    );
    onNotify(
      isManualPaid
        ? `${item.reminder.codigo} reaberto para ${formatReference(comp)}.`
        : `${item.reminder.codigo} marcado como pago em ${formatReference(comp)}.`,
      true,
    );
  };

  const handleConfirmDelete = () => {
    if (!deleteTarget) return;
    onUpdateState(
      (prev) => ({
        ...prev,
        taxReminders: (prev.taxReminders || []).filter((r) => r.id !== deleteTarget.id),
      }),
      `Removeu lembrete fiscal ${deleteTarget.codigo} de ${client.nome}`,
    );
    setDeleteTarget(null);
    onNotify('Lembrete de imposto removido.', true);
  };

  return (
    <section className="rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-white dark:bg-[#111F36] overflow-hidden">
      <div className="px-4 py-3.5 border-b border-[#E0E4EC] dark:border-[#22314D] flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2.5">
          <CalendarClock className="h-4 w-4 text-[#8C6A12] dark:text-[#D4A437]" />
          <div>
            <h3 className="text-sm font-extrabold text-[#0B1F40] dark:text-[#F1F3F8]">
              Agenda e lembretes de impostos mensais — {formatReference(summary.competence)}
            </h3>
            <p className="text-xs text-[#4B5A73] dark:text-[#B3BFD3]">
              Configure prazos recorrentes (DAS, PIS/COFINS, FGTS, INSS, ISS) para receber alertas antes do vencimento.
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 print:hidden">
          {missingDefaultsCount > 0 && (
            <button
              type="button"
              onClick={handleLoadDefaults}
              className="inline-flex items-center gap-1.5 rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-[#F4F6FA] dark:bg-[#0D192D] px-3 py-1.5 text-xs font-bold text-[#0B1F40] dark:text-[#F1F3F8] hover:bg-[#E7ECF5] dark:hover:bg-[#17263F] transition cursor-pointer whitespace-nowrap"
            >
              <Sparkles className="h-3.5 w-3.5 text-[#8C6A12] dark:text-[#D4A437]" />
              Carregar impostos padrão ({missingDefaultsCount})
            </button>
          )}
          <button
            type="button"
            onClick={openCreateModal}
            className="inline-flex items-center gap-1 rounded-xl bg-[#0B1F40] dark:bg-[#D4A437] text-white dark:text-[#1A1305] px-3 py-1.5 text-xs font-bold hover:brightness-110 transition cursor-pointer whitespace-nowrap"
          >
            <Plus className="h-3.5 w-3.5" />
            Novo imposto mensal
          </button>
        </div>
      </div>

      <div className="overflow-x-auto">
        {summary.evaluated.length > 0 ? (
          <table className="w-full text-sm border-collapse min-w-[700px]">
            <thead>
              <tr className="bg-[#F1F3F9] dark:bg-[#17263F] text-left text-xs font-bold uppercase tracking-wider text-[#4B5A73] dark:text-[#B3BFD3]">
                <th className="px-4 py-2.5">Imposto / Obrigação</th>
                <th className="px-4 py-2.5">Regra mensal</th>
                <th className="px-4 py-2.5">Vencimento ({formatReference(summary.competence)})</th>
                <th className="px-4 py-2.5">Situação</th>
                <th className="px-4 py-2.5 text-right">Valor estimado</th>
                <th className="px-4 py-2.5 text-right print:hidden">Ações</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#E0E4EC] dark:divide-[#22314D]">
              {summary.evaluated.map((item) => {
                const badge = URGENCY_BADGE[item.urgency];
                const isManualPaid = Boolean(
                  item.reminder.competenciasPagas?.includes(summary.competence),
                );
                return (
                  <tr
                    key={item.reminder.id}
                    className="hover:bg-[#F1F3F9]/50 dark:hover:bg-[#17263F]/50"
                  >
                    <td className="px-4 py-2.5">
                      <div className="font-bold text-[#0B1F40] dark:text-[#F1F3F8]">
                        {item.reminder.nome}
                      </div>
                      <div className="text-xs text-[#4B5A73] dark:text-[#B3BFD3]">
                        Sigla: {item.reminder.codigo}
                        {item.reminder.observacao ? ` · ${item.reminder.observacao}` : ''}
                      </div>
                    </td>
                    <td className="px-4 py-2.5 text-xs font-mono-num whitespace-nowrap">
                      Todo dia {String(item.reminder.diaVencimento).padStart(2, '0')} · alerta{' '}
                      {item.reminder.antecedenciaDias}d{item.toleranceDays > 0 ? ` (+${item.toleranceDays}d tol.)` : ''}
                    </td>
                    <td className="px-4 py-2.5 whitespace-nowrap">
                      <div className="font-mono-num font-bold">
                        {formatDate(item.dueDateIso)}
                        {item.legalAdjusted && item.adjustmentReason ? (
                          <span className="ml-1 text-[11px] font-normal text-[#4B5A73] dark:text-[#B3BFD3]">
                            ({item.adjustmentReason})
                          </span>
                        ) : null}
                      </div>
                      {!item.paidInCompetence && item.reminder.ativo && (
                        <div
                          className={`text-xs font-semibold ${
                            item.urgency === 'vencido' || item.urgency === 'vence_hoje'
                              ? 'text-[#B03A2E] dark:text-[#F07B6E]'
                              : item.urgency === 'proximo'
                                ? 'text-[#B45309] dark:text-[#FBBF24]'
                                : 'text-[#4B5A73] dark:text-[#B3BFD3]'
                          }`}
                        >
                          {formatTaxCountdown(item.daysRemaining, item.businessDaysRemaining)}
                        </div>
                      )}
                      {item.matchingGuidePaid && (
                        <div className="text-[11px] text-[#0E7A4F] dark:text-[#4CC38A]">
                          Confirmado por guia paga
                        </div>
                      )}
                    </td>
                    <td className="px-4 py-2.5 whitespace-nowrap">
                      <StatusLabel
                        tone={badge.tone}
                        label={badge.label}
                        showCheck={item.urgency === 'quitado'}
                      />
                    </td>
                    <td className="px-4 py-2.5 text-right font-mono-num font-bold whitespace-nowrap">
                      {item.reminder.valorEstimado ? brl(item.reminder.valorEstimado) : '—'}
                    </td>
                    <td className="px-4 py-2.5 text-right whitespace-nowrap print:hidden">
                      <div className="inline-flex items-center justify-end gap-1.5">
                        {item.reminder.ativo && !item.matchingGuidePaid && (
                          <button
                            type="button"
                            onClick={() => void handleTogglePaid(item)}
                            className="rounded-lg border border-[#E0E4EC] dark:border-[#22314D] px-2.5 py-1 text-xs font-bold hover:bg-[#F1F3F9] dark:hover:bg-[#17263F] cursor-pointer whitespace-nowrap"
                          >
                            {isManualPaid ? 'Reabrir' : 'Marcar pago'}
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => openEditModal(item.reminder)}
                          aria-label={`Editar imposto ${item.reminder.codigo}`}
                          className="p-1.5 rounded-lg border border-[#E0E4EC] dark:border-[#22314D] hover:bg-[#F1F3F9] dark:hover:bg-[#17263F] cursor-pointer"
                        >
                          <Pencil className="h-3.5 w-3.5" />
                        </button>
                        {canDelete && (
                          <button
                            type="button"
                            onClick={() => setDeleteTarget(item.reminder)}
                            aria-label={`Excluir imposto ${item.reminder.codigo}`}
                            className="p-1.5 rounded-lg text-[#B03A2E] dark:text-[#F07B6E] hover:bg-[#FEF2F2] dark:hover:bg-[#2A1B22] cursor-pointer"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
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
          <div className="p-6 text-center text-sm text-[#4B5A73] dark:text-[#B3BFD3] space-y-3">
            <p>Nenhum imposto mensal configurado na agenda de lembretes desta empresa.</p>
            <button
              type="button"
              onClick={handleLoadDefaults}
              className="inline-flex items-center gap-1.5 rounded-xl bg-[#0B1F40] dark:bg-[#D4A437] text-white dark:text-[#1A1305] px-4 py-2 text-xs font-bold cursor-pointer"
            >
              <Sparkles className="h-3.5 w-3.5" />
              Carregar impostos mensais padrão (DAS, PIS/COFINS, FGTS, INSS, ISS)
            </button>
          </div>
        )}
      </div>

      {/* Modal: Criar / Editar Lembrete de Imposto Mensal */}
      <Modal
        open={modalOpen}
        title={
          editing
            ? `Editar imposto mensal — ${client.nome}`
            : `Novo imposto mensal — ${client.nome}`
        }
        onClose={() => setModalOpen(false)}
      >
        <form onSubmit={handleSaveReminder} className="space-y-3.5">
          {!editing && configuredTemplates.length > 0 && (
            <div>
              <span className="block text-xs font-bold text-[#4B5A73] dark:text-[#B3BFD3] mb-1.5">
                Modelos rápidos (Configurações do sistema)
              </span>
              <div className="flex flex-wrap gap-1.5">
                {configuredTemplates.map((tpl) => (
                  <button
                    key={tpl.codigo}
                    type="button"
                    onClick={() => applyTemplate(tpl.codigo)}
                    className={`rounded-lg px-2.5 py-1 text-xs font-bold border transition cursor-pointer ${
                      codigo === tpl.codigo
                        ? 'bg-[#0B1F40] dark:bg-[#D4A437] text-white dark:text-[#1A1305] border-transparent'
                        : 'border-[#E0E4EC] dark:border-[#22314D] bg-[#F4F6FA] dark:bg-[#0D192D]'
                    }`}
                  >
                    {tpl.codigo}
                  </button>
                ))}
              </div>
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <label className="block text-xs font-bold text-[#4B5A73] dark:text-[#B3BFD3]">
              Sigla / Código *
              <input
                required
                placeholder="Ex.: DAS, PIS/COFINS"
                value={codigo}
                onChange={(e) => setCodigo(e.target.value)}
                className="mt-1 w-full rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-[#F4F6FA] dark:bg-[#0A1424] px-3 py-2 text-sm font-normal"
              />
            </label>
            <label className="block text-xs font-bold text-[#4B5A73] dark:text-[#B3BFD3] sm:col-span-2">
              Nome do imposto / obrigação *
              <input
                required
                placeholder="Ex.: DAS — Simples Nacional"
                value={nome}
                onChange={(e) => setNome(e.target.value)}
                className="mt-1 w-full rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-[#F4F6FA] dark:bg-[#0A1424] px-3 py-2 text-sm font-normal"
              />
            </label>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <label className="block text-xs font-bold text-[#4B5A73] dark:text-[#B3BFD3]">
              Dia de vencimento (1–31) *
              <input
                type="number"
                required
                min={1}
                max={31}
                value={diaVencimento}
                onChange={(e) => setDiaVencimento(e.target.value)}
                className="mt-1 w-full rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-[#F4F6FA] dark:bg-[#0A1424] px-3 py-2 text-sm font-normal font-mono-num"
              />
            </label>
            <label className="block text-xs font-bold text-[#4B5A73] dark:text-[#B3BFD3]">
              Alertar (dias antes) *
              <input
                type="number"
                required
                min={1}
                max={30}
                value={antecedenciaDias}
                onChange={(e) => setAntecedenciaDias(e.target.value)}
                className="mt-1 w-full rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-[#F4F6FA] dark:bg-[#0A1424] px-3 py-2 text-sm font-normal font-mono-num"
              />
            </label>
            <label className="block text-xs font-bold text-[#4B5A73] dark:text-[#B3BFD3]">
              Valor estimado (R$)
              <input
                type="number"
                min="0"
                step="0.01"
                placeholder="Opcional"
                value={valorEstimado}
                onChange={(e) => setValorEstimado(e.target.value)}
                className="mt-1 w-full rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-[#F4F6FA] dark:bg-[#0A1424] px-3 py-2 text-sm font-normal font-mono-num"
              />
            </label>
          </div>

          <label className="block text-xs font-bold text-[#4B5A73] dark:text-[#B3BFD3]">
            Observação
            <input
              placeholder="Ex.: Enviar guia por e-mail / WhatsApp ao responsável"
              value={observacao}
              onChange={(e) => setObservacao(e.target.value)}
              className="mt-1 w-full rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-[#F4F6FA] dark:bg-[#0A1424] px-3 py-2 text-sm font-normal"
            />
          </label>

          <label className="flex items-center gap-2 text-sm cursor-pointer">
            <input
              type="checkbox"
              checked={ativo}
              onChange={(e) => setAtivo(e.target.checked)}
              className="h-4 w-4 accent-[#0B1F40]"
            />
            <span>Lembrete mensal ativo</span>
          </label>

          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setModalOpen(false)}
              className="rounded-xl border border-[#E0E4EC] dark:border-[#22314D] px-4 py-2 text-sm font-bold cursor-pointer"
            >
              Cancelar
            </button>
            <button
              type="submit"
              className="rounded-xl bg-[#0B1F40] dark:bg-[#D4A437] text-white dark:text-[#1A1305] px-4 py-2 text-sm font-bold cursor-pointer"
            >
              {editing ? 'Salvar alterações' : 'Cadastrar lembrete'}
            </button>
          </div>
        </form>
      </Modal>

      <ConfirmDeleteModal
        open={Boolean(deleteTarget)}
        description={
          deleteTarget
            ? `Excluir lembrete mensal "${deleteTarget.nome}" (${deleteTarget.codigo})?`
            : undefined
        }
        onConfirm={handleConfirmDelete}
        onCancel={() => setDeleteTarget(null)}
      />
    </section>
  );
}
