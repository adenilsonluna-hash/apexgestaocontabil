import {
  Client,
  RecurringTask,
  RecurringTaskCategory,
  RecurringTaskFrequency,
} from '../types/apex.js';
import { daysBetween } from './finance.js';
import { dueDate, formatDate, iso, todayIso } from './format.js';

export const RECURRING_CATEGORY_LABELS: Record<RecurringTaskCategory, string> = {
  folha: 'Folha / Pessoal',
  fiscal: 'Fiscal / Tributos',
  contabil: 'Contábil',
  financeiro: 'Financeiro',
  societario: 'Societário',
};

export const RECURRING_FREQUENCY_LABELS: Record<RecurringTaskFrequency, string> = {
  semanal: 'Semanal',
  mensal: 'Mensal',
  trimestral: 'Trimestral',
  anual: 'Anual',
};

export const WEEKDAY_LABELS = [
  'Domingo',
  'Segunda-feira',
  'Terça-feira',
  'Quarta-feira',
  'Quinta-feira',
  'Sexta-feira',
  'Sábado',
];

export interface RecurringTaskPreset {
  id: string;
  titulo: string;
  categoria: RecurringTaskCategory;
  frequencia: RecurringTaskFrequency;
  diaVencimento: number;
  antecedenciaDias: number;
  descricao: string;
}

export const RECURRING_TASK_PRESETS: RecurringTaskPreset[] = [
  {
    id: 'preset-folha',
    titulo: 'Fechamento mensal de folha',
    categoria: 'folha',
    frequencia: 'mensal',
    diaVencimento: 25,
    antecedenciaDias: 5,
    descricao: 'Conferência de ponto, eventos, encargos (INSS/FGTS) e liberação dos holerites.',
  },
  {
    id: 'preset-guias',
    titulo: 'Apuração fiscal e envio de guias (DAS / DARF / ISS)',
    categoria: 'fiscal',
    frequencia: 'mensal',
    diaVencimento: 15,
    antecedenciaDias: 5,
    descricao: 'Apuração dos tributos mensais e disponibilização das guias no portal.',
  },
  {
    id: 'preset-extratos',
    titulo: 'Coleta de extratos bancários e notas fiscais',
    categoria: 'contabil',
    frequencia: 'mensal',
    diaVencimento: 5,
    antecedenciaDias: 3,
    descricao: 'Solicitação e conferência do movimento financeiro do mês anterior.',
  },
  {
    id: 'preset-trimestral',
    titulo: 'Fechamento e conciliação contábil trimestral',
    categoria: 'contabil',
    frequencia: 'trimestral',
    diaVencimento: 20,
    antecedenciaDias: 7,
    descricao: 'Revisão de balancete trimestral e apuração IRPJ/CSLL.',
  },
];

const getWeekStartDate = (refDate: Date): Date => {
  const d = new Date(refDate.getFullYear(), refDate.getMonth(), refDate.getDate(), 12);
  const day = d.getDay();
  const diffToMonday = day === 0 ? -6 : 1 - day;
  d.setDate(d.getDate() + diffToMonday);
  return d;
};

export const getTaskCycleKey = (
  task: Pick<RecurringTask, 'frequencia'>,
  refToday = todayIso(),
): string => {
  const refDate = new Date(`${refToday}T12:00:00`);
  const year = refDate.getFullYear();
  const month = refDate.getMonth() + 1;

  if (task.frequencia === 'mensal') {
    return `${year}-${String(month).padStart(2, '0')}`;
  }
  if (task.frequencia === 'trimestral') {
    const quarter = Math.floor((month - 1) / 3) + 1;
    return `${year}-Q${quarter}`;
  }
  if (task.frequencia === 'anual') {
    return String(year);
  }
  // Semanal anchored to Monday of current week
  const monday = getWeekStartDate(refDate);
  const startOfYear = new Date(monday.getFullYear(), 0, 1, 12);
  const weekNum = Math.ceil(((monday.getTime() - startOfYear.getTime()) / 864e5 + startOfYear.getDay() + 1) / 7);
  return `${monday.getFullYear()}-W${String(Math.max(1, weekNum)).padStart(2, '0')}`;
};

export const getTaskCycleDueDate = (
  task: Pick<RecurringTask, 'frequencia' | 'diaVencimento' | 'mesAnual' | 'diaSemana'>,
  refToday = todayIso(),
): string => {
  const refDate = new Date(`${refToday}T12:00:00`);
  const year = refDate.getFullYear();
  const zeroMonth = refDate.getMonth();
  const safeDay = Math.min(31, Math.max(1, Number(task.diaVencimento) || 1));

  if (task.frequencia === 'mensal') {
    return dueDate(year, zeroMonth, safeDay);
  }
  if (task.frequencia === 'trimestral') {
    const quarterLastZeroMonth = Math.floor(zeroMonth / 3) * 3 + 2;
    return dueDate(year, quarterLastZeroMonth, safeDay);
  }
  if (task.frequencia === 'anual') {
    const targetZeroMonth = Math.min(11, Math.max(0, (Number(task.mesAnual) || 1) - 1));
    return dueDate(year, targetZeroMonth, safeDay);
  }
  // Semanal: relative to Monday of current week (diaSemana 0=Dom..6=Sab; Dom is +6 after Monday)
  const monday = getWeekStartDate(refDate);
  const targetWeekday = Math.min(6, Math.max(0, Number(task.diaSemana ?? 5)));
  const offsetFromMonday = targetWeekday === 0 ? 6 : targetWeekday - 1;
  const target = new Date(monday.getFullYear(), monday.getMonth(), monday.getDate() + offsetFromMonday, 12);
  return iso(target);
};

export type RecurringTaskEvalStatus =
  | 'pausado'
  | 'concluido'
  | 'vencido'
  | 'vence_hoje'
  | 'proximo'
  | 'agendado';

export interface RecurringTaskEvaluation {
  cycleKey: string;
  dueDate: string;
  daysRemaining: number;
  isCompleted: boolean;
  status: RecurringTaskEvalStatus;
  shouldNotify: boolean;
  statusLabel: string;
}

export const evaluateRecurringTaskStatus = (
  task: RecurringTask,
  refToday = todayIso(),
): RecurringTaskEvaluation => {
  const cycleKey = getTaskCycleKey(task, refToday);
  const nextDue = getTaskCycleDueDate(task, refToday);
  const daysRemaining = daysBetween(refToday, nextDue);
  const isCompleted = Array.isArray(task.concluidos) && task.concluidos.includes(cycleKey);

  if (!task.ativo) {
    return {
      cycleKey,
      dueDate: nextDue,
      daysRemaining,
      isCompleted,
      status: 'pausado',
      shouldNotify: false,
      statusLabel: 'Pausada',
    };
  }

  if (isCompleted) {
    return {
      cycleKey,
      dueDate: nextDue,
      daysRemaining,
      isCompleted: true,
      status: 'concluido',
      shouldNotify: false,
      statusLabel: `Concluída (${cycleKey})`,
    };
  }

  const leadDays = Math.max(0, Number(task.antecedenciaDias) || 0);
  if (daysRemaining < 0) {
    const abs = Math.abs(daysRemaining);
    return {
      cycleKey,
      dueDate: nextDue,
      daysRemaining,
      isCompleted: false,
      status: 'vencido',
      shouldNotify: true,
      statusLabel: `Atrasada há ${abs} dia(s)`,
    };
  }

  if (daysRemaining === 0) {
    return {
      cycleKey,
      dueDate: nextDue,
      daysRemaining: 0,
      isCompleted: false,
      status: 'vence_hoje',
      shouldNotify: true,
      statusLabel: 'Vence hoje',
    };
  }

  if (daysRemaining <= leadDays) {
    return {
      cycleKey,
      dueDate: nextDue,
      daysRemaining,
      isCompleted: false,
      status: 'proximo',
      shouldNotify: true,
      statusLabel: `Lembrete · vence em ${daysRemaining} dia(s)`,
    };
  }

  return {
    cycleKey,
    dueDate: nextDue,
    daysRemaining,
    isCompleted: false,
    status: 'agendado',
    shouldNotify: false,
    statusLabel: `Previsto para ${formatDate(nextDue)}`,
  };
};

export interface RecurringTaskAlertItem {
  task: RecurringTask;
  clientName: string;
  evaluation: RecurringTaskEvaluation;
}

export const buildRecurringTaskAlerts = (
  tasks: RecurringTask[],
  clients: Client[],
  refToday = todayIso(),
): RecurringTaskAlertItem[] => {
  const nameOf = (cli: string) => {
    if (cli === '__all__') return 'Todas as empresas ativas';
    return clients.find((c) => c.id === cli)?.nome || 'Empresa não encontrada';
  };

  return (tasks || [])
    .map((task) => ({
      task,
      clientName: nameOf(task.cli),
      evaluation: evaluateRecurringTaskStatus(task, refToday),
    }))
    .filter((item) => item.evaluation.shouldNotify)
    .sort((a, b) => a.evaluation.daysRemaining - b.evaluation.daysRemaining);
};

export const toggleRecurringTaskCycleCompletion = (
  task: RecurringTask,
  cycleKey: string,
): RecurringTask => {
  const existing = Array.isArray(task.concluidos) ? task.concluidos : [];
  const has = existing.includes(cycleKey);
  return {
    ...task,
    concluidos: has ? existing.filter((k) => k !== cycleKey) : [...existing, cycleKey],
  };
};
