import { FormEvent, useMemo, useState } from 'react';
import { CalendarClock, CheckCircle2, PauseCircle, PlayCircle, Plus, Sparkles, Trash2 } from 'lucide-react';
import {
  AppState,
  RecurringTask,
  RecurringTaskCategory,
  RecurringTaskFrequency,
} from '../types/apex';
import { formatDate, todayIso, uid } from '../utils/format';
import {
  evaluateRecurringTaskStatus,
  RECURRING_CATEGORY_LABELS,
  RECURRING_FREQUENCY_LABELS,
  RECURRING_TASK_PRESETS,
  RecurringTaskPreset,
  toggleRecurringTaskCycleCompletion,
  WEEKDAY_LABELS,
} from '../utils/recurringTasks';
import {
  generateRecurringTasksForClientRegime,
  generateTaxRemindersForClientRegime,
  TAX_REGIME_SHORT_LABELS,
} from '../utils/regimeObligations';
import { ConfirmDeleteModal, Modal } from './Modal';
import { KpiCard, StatusLabel } from './StatusBadge';

interface RecurringTasksPanelProps {
  state: AppState;
  canDelete: boolean;
  onUpdateState: (updater: (prev: AppState) => AppState, auditAction?: string) => void;
  onNotify: (msg: string, isOk?: boolean) => void;
}

const MONTH_OPTIONS = [
  [1, 'Janeiro'],
  [2, 'Fevereiro'],
  [3, 'Março'],
  [4, 'Abril'],
  [5, 'Maio'],
  [6, 'Junho'],
  [7, 'Julho'],
  [8, 'Agosto'],
  [9, 'Setembro'],
  [10, 'Outubro'],
  [11, 'Novembro'],
  [12, 'Dezembro'],
] as const;

export function RecurringTasksPanel({
  state,
  canDelete,
  onUpdateState,
  onNotify,
}: RecurringTasksPanelProps) {
  const today = todayIso();
  const tasks = state.recurringTasks || [];
  const [filterCli, setFilterCli] = useState('');
  const [filterStatus, setFilterStatus] = useState('');

  // Modal state
  const [modalOpen, setModalOpen] = useState(false);
  const [cli, setCli] = useState('__all__');
  const [titulo, setTitulo] = useState('');
  const [categoria, setCategoria] = useState<RecurringTaskCategory>('folha');
  const [frequencia, setFrequencia] = useState<RecurringTaskFrequency>('mensal');
  const [diaVencimento, setDiaVencimento] = useState('25');
  const [diaSemana, setDiaSemana] = useState('5');
  const [mesAnual, setMesAnual] = useState('1');
  const [antecedenciaDias, setAntecedenciaDias] = useState('5');
  const [responsavel, setResponsavel] = useState(state.config.prest.contador || '');
  const [descricao, setDescricao] = useState('');
  const [deleteTarget, setDeleteTarget] = useState<RecurringTask | null>(null);

  const clientName = (id: string) => {
    if (id === '__all__') return 'Todas as empresas ativas';
    return state.c.find((c) => c.id === id)?.nome || 'Empresa removida';
  };

  const evaluatedList = useMemo(
    () =>
      tasks.map((task) => ({
        task,
        clientLabel: clientName(task.cli),
        evaluation: evaluateRecurringTaskStatus(task, today),
      })),
    [tasks, state.c, today],
  );

  const filtered = evaluatedList.filter(({ task, evaluation }) => {
    if (filterCli && task.cli !== filterCli) return false;
    if (filterStatus === 'alertas' && !evaluation.shouldNotify) return false;
    if (filterStatus === 'concluidos' && evaluation.status !== 'concluido') return false;
    if (filterStatus === 'pausados' && evaluation.status !== 'pausado') return false;
    return true;
  });

  const activeCount = evaluatedList.filter((x) => x.task.ativo).length;
  const alertCount = evaluatedList.filter((x) => x.evaluation.shouldNotify).length;
  const completedCycleCount = evaluatedList.filter((x) => x.evaluation.status === 'concluido').length;

  const openNewModal = (preset?: RecurringTaskPreset) => {
    setCli('__all__');
    setTitulo(preset?.titulo || '');
    setCategoria(preset?.categoria || 'folha');
    setFrequencia(preset?.frequencia || 'mensal');
    setDiaVencimento(String(preset?.diaVencimento || 25));
    setDiaSemana('5');
    setMesAnual('1');
    setAntecedenciaDias(String(preset?.antecedenciaDias || 5));
    setResponsavel(state.config.prest.contador || '');
    setDescricao(preset?.descricao || '');
    setModalOpen(true);
  };

  const handleQuickCreatePreset = (preset: RecurringTaskPreset) => {
    const newTask: RecurringTask = {
      id: uid(),
      cli: filterCli || '__all__',
      titulo: preset.titulo,
      categoria: preset.categoria,
      descricao: preset.descricao,
      frequencia: preset.frequencia,
      diaVencimento: preset.diaVencimento,
      antecedenciaDias: preset.antecedenciaDias,
      responsavel: state.config.prest.contador || 'Equipe APEX',
      ativo: true,
      concluidos: [],
      criadoEm: today,
    };
    onUpdateState(
      (prev) => ({ ...prev, recurringTasks: [newTask, ...(prev.recurringTasks || [])] }),
      `Agendou tarefa recorrente "${newTask.titulo}"`,
    );
    onNotify(`Tarefa "${newTask.titulo}" agendada com lembrete automático.`, true);
  };

  const handleGenerateByRegime = () => {
    const targets =
      filterCli && filterCli !== '__all__'
        ? state.c.filter((c) => c.id === filterCli)
        : state.c.filter((c) => c.st !== 'inativo');
    if (targets.length === 0) {
      onNotify('Nenhuma empresa ativa encontrada para gerar checklist.');
      return;
    }

    let runningTasks = [...(state.recurringTasks || [])];
    let runningTaxes = [...(state.taxReminders || [])];
    let addedTasksCount = 0;
    let addedTaxesCount = 0;
    const resp = state.config.prest.contador || 'Equipe Fiscal / Contábil';

    for (const target of targets) {
      const createdTasks = generateRecurringTasksForClientRegime(target, runningTasks, resp, today);
      const createdTaxes = generateTaxRemindersForClientRegime(target, runningTaxes);
      runningTasks = [...createdTasks, ...runningTasks];
      runningTaxes = [...createdTaxes, ...runningTaxes];
      addedTasksCount += createdTasks.length;
      addedTaxesCount += createdTaxes.length;
    }

    if (addedTasksCount === 0 && addedTaxesCount === 0) {
      onNotify('As obrigações correspondentes ao regime tributário já estão geradas.', true);
      return;
    }

    onUpdateState(
      (prev) => ({
        ...prev,
        recurringTasks: runningTasks,
        taxReminders: runningTaxes,
      }),
      `Gerou ${addedTasksCount} rotina(s) e ${addedTaxesCount} alerta(s) por regime tributário`,
    );
    onNotify(
      `Checklist por regime gerado: ${addedTasksCount} rotina(s) e ${addedTaxesCount} alerta(s) fiscal(is).`,
      true,
    );
  };

  const handleSaveTask = (e: FormEvent) => {
    e.preventDefault();
    if (!titulo.trim()) {
      onNotify('Informe o título da tarefa recorrente.');
      return;
    }
    const newTask: RecurringTask = {
      id: uid(),
      cli,
      titulo: titulo.trim(),
      categoria,
      descricao: descricao.trim() || undefined,
      frequencia,
      diaVencimento: Math.min(31, Math.max(1, Number(diaVencimento) || 20)),
      diaSemana: frequencia === 'semanal' ? Number(diaSemana) : undefined,
      mesAnual: frequencia === 'anual' ? Number(mesAnual) : undefined,
      antecedenciaDias: Math.min(30, Math.max(0, Number(antecedenciaDias) || 0)),
      responsavel: responsavel.trim() || undefined,
      ativo: true,
      concluidos: [],
      criadoEm: today,
    };
    onUpdateState(
      (prev) => ({
        ...prev,
        recurringTasks: [newTask, ...(prev.recurringTasks || [])],
      }),
      `Agendou tarefa recorrente "${newTask.titulo}" (${clientName(newTask.cli)})`,
    );
    setModalOpen(false);
    onNotify('Tarefa recorrente agendada com sucesso.', true);
  };

  const handleToggleCompleted = (task: RecurringTask, cycleKey: string) => {
    const updated = toggleRecurringTaskCycleCompletion(task, cycleKey);
    const done = updated.concluidos.includes(cycleKey);
    onUpdateState(
      (prev) => ({
        ...prev,
        recurringTasks: (prev.recurringTasks || []).map((t) =>
          t.id === task.id ? updated : t,
        ),
      }),
      `${done ? 'Concluiu' : 'Reabriu'} tarefa "${task.titulo}" no ciclo ${cycleKey}`,
    );
    onNotify(
      done ? `Ciclo ${cycleKey} marcado como concluído.` : `Ciclo ${cycleKey} reaberto.`,
      true,
    );
  };

  const handleToggleActive = (task: RecurringTask) => {
    const nextActive = !task.ativo;
    onUpdateState(
      (prev) => ({
        ...prev,
        recurringTasks: (prev.recurringTasks || []).map((t) =>
          t.id === task.id ? { ...t, ativo: nextActive } : t,
        ),
      }),
      `${nextActive ? 'Reativou' : 'Pausou'} tarefa recorrente "${task.titulo}"`,
    );
    onNotify(nextActive ? 'Tarefa reativada.' : 'Tarefa pausada.', true);
  };

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
        <KpiCard
          title="Rotinas ativas"
          value={String(activeCount)}
          subtitle={`${tasks.length} cadastrada(s)`}
          accentColor="#0B1F40"
        />
        <KpiCard
          title="Notificações ativas no ciclo"
          value={String(alertCount)}
          subtitle={alertCount > 0 ? 'Vencidas, hoje ou próximas' : 'Tudo em dia'}
          accentColor={alertCount > 0 ? '#B03A2E' : '#0E7A4F'}
        />
        <KpiCard
          title="Concluídas no ciclo atual"
          value={String(completedCycleCount)}
          subtitle="Competência / semana corrente"
          accentColor="#0E7A4F"
        />
      </div>

      {/* Quick presets strip */}
      <section className="rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-white dark:bg-[#111F36] p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Sparkles className="h-4 w-4 text-[#8C6A12] dark:text-[#D4A437]" />
            <div>
              <h3 className="text-sm font-extrabold text-[#0B1F40] dark:text-[#F1F3F8]">
                Modelos rápidos de agendamento automático
              </h3>
              <p className="text-xs text-[#4B5A73] dark:text-[#B3BFD3]">
                Adicione rotinas recorrentes com 1 clique para gerar lembretes e alertas no sino do cabeçalho e no Painel.
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={handleGenerateByRegime}
              className="inline-flex items-center gap-1.5 rounded-xl border border-[#8C6A12]/40 dark:border-[#D4A437]/40 bg-[#FDF8EC] dark:bg-[#1D1B14] text-[#8C6A12] dark:text-[#D4A437] px-3.5 py-2 text-xs font-bold hover:brightness-95 transition cursor-pointer whitespace-nowrap"
            >
              <Sparkles className="h-3.5 w-3.5" />
              Gerar checklist por regime
            </button>
            <button
              type="button"
              onClick={() => openNewModal()}
              className="inline-flex items-center gap-1.5 rounded-xl bg-[#0B1F40] dark:bg-[#D4A437] text-white dark:text-[#1A1305] px-3.5 py-2 text-xs font-bold hover:brightness-110 transition cursor-pointer whitespace-nowrap"
            >
              <Plus className="h-3.5 w-3.5" />
              Nova tarefa recorrente
            </button>
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-2.5">
          {RECURRING_TASK_PRESETS.map((preset) => (
            <button
              key={preset.id}
              type="button"
              onClick={() => handleQuickCreatePreset(preset)}
              className="rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-[#F8FAFD] dark:bg-[#0D192D] p-3 text-left hover:border-[#8C6A12] dark:hover:border-[#D4A437] transition cursor-pointer space-y-1"
            >
              <div className="flex items-center justify-between gap-1">
                <span className="text-[10px] font-extrabold uppercase tracking-wider text-[#8C6A12] dark:text-[#D4A437]">
                  {RECURRING_CATEGORY_LABELS[preset.categoria]} · {RECURRING_FREQUENCY_LABELS[preset.frequencia]}
                </span>
                <Plus className="h-3.5 w-3.5 text-[#0B1F40] dark:text-[#D4A437]" />
              </div>
              <div className="text-xs font-extrabold text-[#0B1F40] dark:text-[#F1F3F8]">
                {preset.titulo}
              </div>
              <div className="text-[11px] text-[#4B5A73] dark:text-[#B3BFD3]">
                Dia {preset.diaVencimento} · aviso {preset.antecedenciaDias}d antes
              </div>
            </button>
          ))}
        </div>
      </section>

      {/* Filters & Tasks Table */}
      <section className="rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-white dark:bg-[#111F36] overflow-x-auto">
        <div className="px-4 py-3 border-b border-[#E0E4EC] dark:border-[#22314D] flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <CalendarClock className="h-4 w-4 text-[#0B1F40] dark:text-[#D4A437]" />
            <h3 className="text-sm font-extrabold text-[#0B1F40] dark:text-[#F1F3F8]">
              Agenda de tarefas recorrentes ({filtered.length})
            </h3>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <select
              aria-label="Filtrar por cliente"
              value={filterCli}
              onChange={(e) => setFilterCli(e.target.value)}
              className="rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-[#F4F6FA] dark:bg-[#0A1424] px-3 py-1.5 text-xs font-bold"
            >
              <option value="">Todos escopos</option>
              <option value="__all__">Todas as empresas ativas</option>
              {state.c.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.nome} ({TAX_REGIME_SHORT_LABELS[c.regime || 'simples_nacional']})
                </option>
              ))}
            </select>
            <select
              aria-label="Filtrar status da rotina"
              value={filterStatus}
              onChange={(e) => setFilterStatus(e.target.value)}
              className="rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-[#F4F6FA] dark:bg-[#0A1424] px-3 py-1.5 text-xs font-bold"
            >
              <option value="">Todas situações</option>
              <option value="alertas">Alertas ativos / atrasadas</option>
              <option value="concluidos">Concluídas no ciclo</option>
              <option value="pausados">Pausadas</option>
            </select>
          </div>
        </div>

        {filtered.length > 0 ? (
          <table className="w-full text-sm border-collapse min-w-[760px]">
            <thead>
              <tr className="bg-[#F1F3F9] dark:bg-[#17263F] text-left text-xs font-bold uppercase tracking-wider text-[#4B5A73] dark:text-[#B3BFD3]">
                <th className="px-4 py-2.5">Rotina / Descrição</th>
                <th className="px-4 py-2.5">Empresa</th>
                <th className="px-4 py-2.5">Recorrência</th>
                <th className="px-4 py-2.5">Vencimento do ciclo</th>
                <th className="px-4 py-2.5">Status / Lembrete</th>
                <th className="px-4 py-2.5 text-right">Ações</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#E0E4EC] dark:divide-[#22314D]">
              {filtered.map(({ task, clientLabel, evaluation }) => {
                const tone =
                  evaluation.status === 'vencido' || evaluation.status === 'vence_hoje'
                    ? 'danger'
                    : evaluation.status === 'proximo'
                      ? 'warning'
                      : evaluation.status === 'concluido'
                        ? 'success'
                        : 'neutral';

                return (
                  <tr
                    key={task.id}
                    className="hover:bg-[#F1F3F9]/60 dark:hover:bg-[#17263F]/60"
                  >
                    <td className="px-4 py-2.5">
                      <div className="font-bold text-[#0B1F40] dark:text-[#F1F3F8]">
                        {task.titulo}
                      </div>
                      <div className="text-xs text-[#4B5A73] dark:text-[#B3BFD3]">
                        {RECURRING_CATEGORY_LABELS[task.categoria]}
                        {task.responsavel ? ` · Resp.: ${task.responsavel}` : ''}
                      </div>
                    </td>
                    <td className="px-4 py-2.5 text-xs font-semibold">{clientLabel}</td>
                    <td className="px-4 py-2.5 text-xs">
                      <div>{RECURRING_FREQUENCY_LABELS[task.frequencia]}</div>
                      <div className="text-[11px] text-[#4B5A73] dark:text-[#B3BFD3]">
                        {task.frequencia === 'semanal'
                          ? WEEKDAY_LABELS[task.diaSemana ?? 5]
                          : `Dia ${task.diaVencimento}`}{' '}
                        · aviso {task.antecedenciaDias}d
                      </div>
                    </td>
                    <td className="px-4 py-2.5 font-mono-num text-xs whitespace-nowrap">
                      <div>{formatDate(evaluation.dueDate)}</div>
                      <div className="text-[11px] text-[#4B5A73] dark:text-[#B3BFD3]">
                        Ciclo {evaluation.cycleKey}
                      </div>
                    </td>
                    <td className="px-4 py-2.5">
                      <StatusLabel
                        tone={tone}
                        label={evaluation.statusLabel}
                        showCheck={evaluation.status === 'concluido'}
                      />
                    </td>
                    <td className="px-4 py-2.5 text-right whitespace-nowrap space-x-2">
                      {task.ativo && (
                        <button
                          type="button"
                          onClick={() => handleToggleCompleted(task, evaluation.cycleKey)}
                          className={`inline-flex items-center gap-1 rounded-lg px-2.5 py-1 text-xs font-bold cursor-pointer ${
                            evaluation.isCompleted
                              ? 'border border-[#E0E4EC] dark:border-[#22314D] text-[#4B5A73] dark:text-[#B3BFD3]'
                              : 'bg-[#0E7A4F] text-white'
                          }`}
                        >
                          <CheckCircle2 className="h-3.5 w-3.5" />
                          {evaluation.isCompleted ? 'Reabrir' : 'Concluir ciclo'}
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => handleToggleActive(task)}
                        title={task.ativo ? 'Pausar rotina' : 'Reativar rotina'}
                        className="p-1.5 rounded-lg hover:bg-[#F1F3F9] dark:hover:bg-[#17263F] cursor-pointer"
                      >
                        {task.ativo ? (
                          <PauseCircle className="h-4 w-4 text-[#B86E00]" />
                        ) : (
                          <PlayCircle className="h-4 w-4 text-[#0E7A4F]" />
                        )}
                      </button>
                      {canDelete && (
                        <button
                          type="button"
                          onClick={() => setDeleteTarget(task)}
                          title="Excluir rotina recorrente"
                          className="p-1.5 rounded-lg text-[#B03A2E] dark:text-[#F07B6E] hover:bg-[#FEF2F2] dark:hover:bg-[#2A1B22] cursor-pointer"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        ) : (
          <div className="p-8 text-center text-sm text-[#4B5A73] dark:text-[#B3BFD3]">
            Nenhuma tarefa recorrente encontrada para o filtro selecionado.
          </div>
        )}
      </section>

      <Modal
        open={modalOpen}
        title="Agendar nova tarefa recorrente"
        onClose={() => setModalOpen(false)}
      >
        <form onSubmit={handleSaveTask} className="space-y-3.5">
          <label className="block text-xs font-bold text-[#4B5A73] dark:text-[#B3BFD3]">
            Título da rotina *
            <input
              required
              value={titulo}
              onChange={(e) => setTitulo(e.target.value)}
              placeholder="Ex.: Fechamento mensal de folha"
              className="mt-1 w-full rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-[#F4F6FA] dark:bg-[#0A1424] px-3 py-2 text-sm font-normal"
            />
          </label>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <label className="block text-xs font-bold text-[#4B5A73] dark:text-[#B3BFD3]">
              Empresa / Escopo
              <select
                value={cli}
                onChange={(e) => setCli(e.target.value)}
                className="mt-1 w-full rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-[#F4F6FA] dark:bg-[#0A1424] px-3 py-2 text-sm font-normal"
              >
                <option value="__all__">Todas as empresas ativas</option>
                {state.c.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.nome}
                  </option>
                ))}
              </select>
            </label>
            <label className="block text-xs font-bold text-[#4B5A73] dark:text-[#B3BFD3]">
              Categoria
              <select
                value={categoria}
                onChange={(e) => setCategoria(e.target.value as RecurringTaskCategory)}
                className="mt-1 w-full rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-[#F4F6FA] dark:bg-[#0A1424] px-3 py-2 text-sm font-normal"
              >
                {Object.entries(RECURRING_CATEGORY_LABELS).map(([k, lbl]) => (
                  <option key={k} value={k}>
                    {lbl}
                  </option>
                ))}
              </select>
            </label>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <label className="block text-xs font-bold text-[#4B5A73] dark:text-[#B3BFD3]">
              Frequência
              <select
                value={frequencia}
                onChange={(e) => setFrequencia(e.target.value as RecurringTaskFrequency)}
                className="mt-1 w-full rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-[#F4F6FA] dark:bg-[#0A1424] px-3 py-2 text-sm font-normal"
              >
                {Object.entries(RECURRING_FREQUENCY_LABELS).map(([k, lbl]) => (
                  <option key={k} value={k}>
                    {lbl}
                  </option>
                ))}
              </select>
            </label>

            {frequencia === 'semanal' ? (
              <label className="block text-xs font-bold text-[#4B5A73] dark:text-[#B3BFD3]">
                Dia da semana
                <select
                  value={diaSemana}
                  onChange={(e) => setDiaSemana(e.target.value)}
                  className="mt-1 w-full rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-[#F4F6FA] dark:bg-[#0A1424] px-3 py-2 text-sm font-normal"
                >
                  {WEEKDAY_LABELS.map((lbl, idx) => (
                    <option key={lbl} value={idx}>
                      {lbl}
                    </option>
                  ))}
                </select>
              </label>
            ) : (
              <label className="block text-xs font-bold text-[#4B5A73] dark:text-[#B3BFD3]">
                Dia limite (1–31)
                <input
                  type="number"
                  min={1}
                  max={31}
                  value={diaVencimento}
                  onChange={(e) => setDiaVencimento(e.target.value)}
                  className="mt-1 w-full rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-[#F4F6FA] dark:bg-[#0A1424] px-3 py-2 text-sm font-normal font-mono-num"
                />
              </label>
            )}

            <label className="block text-xs font-bold text-[#4B5A73] dark:text-[#B3BFD3]">
              Notificar antes (dias)
              <input
                type="number"
                min={0}
                max={30}
                value={antecedenciaDias}
                onChange={(e) => setAntecedenciaDias(e.target.value)}
                className="mt-1 w-full rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-[#F4F6FA] dark:bg-[#0A1424] px-3 py-2 text-sm font-normal font-mono-num"
              />
            </label>
          </div>

          {frequencia === 'anual' && (
            <label className="block text-xs font-bold text-[#4B5A73] dark:text-[#B3BFD3]">
              Mês do vencimento anual
              <select
                value={mesAnual}
                onChange={(e) => setMesAnual(e.target.value)}
                className="mt-1 w-full rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-[#F4F6FA] dark:bg-[#0A1424] px-3 py-2 text-sm font-normal"
              >
                {MONTH_OPTIONS.map(([m, name]) => (
                  <option key={m} value={m}>
                    {name}
                  </option>
                ))}
              </select>
            </label>
          )}

          <label className="block text-xs font-bold text-[#4B5A73] dark:text-[#B3BFD3]">
            Responsável
            <input
              value={responsavel}
              onChange={(e) => setResponsavel(e.target.value)}
              placeholder="Ex.: Equipe Fiscal / Contador"
              className="mt-1 w-full rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-[#F4F6FA] dark:bg-[#0A1424] px-3 py-2 text-sm font-normal"
            />
          </label>

          <label className="block text-xs font-bold text-[#4B5A73] dark:text-[#B3BFD3]">
            Descrição / Checklist
            <textarea
              rows={2}
              value={descricao}
              onChange={(e) => setDescricao(e.target.value)}
              className="mt-1 w-full rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-[#F4F6FA] dark:bg-[#0A1424] px-3 py-2 text-sm font-normal"
            />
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
              Agendar rotina
            </button>
          </div>
        </form>
      </Modal>

      <ConfirmDeleteModal
        open={Boolean(deleteTarget)}
        description={
          deleteTarget ? `Excluir a rotina recorrente "${deleteTarget.titulo}"?` : undefined
        }
        onConfirm={() => {
          if (!deleteTarget) return;
          onUpdateState(
            (prev) => ({
              ...prev,
              recurringTasks: (prev.recurringTasks || []).filter(
                (t) => t.id !== deleteTarget.id,
              ),
            }),
            `Excluiu rotina recorrente "${deleteTarget.titulo}"`,
          );
          setDeleteTarget(null);
          onNotify('Rotina removida.', true);
        }}
        onCancel={() => setDeleteTarget(null)}
      />
    </div>
  );
}
