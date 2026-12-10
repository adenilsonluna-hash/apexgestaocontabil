import { useMemo } from 'react';
import { ArrowRight, CalendarClock, CheckCircle2 } from 'lucide-react';
import { Client, RecurringTask } from '../types/apex';
import { formatDate } from '../utils/format';
import {
  buildRecurringTaskAlerts,
  toggleRecurringTaskCycleCompletion,
} from '../utils/recurringTasks';
import { StatusLabel } from './StatusBadge';

interface RecurringTasksAlertProps {
  tasks: RecurringTask[];
  clients: Client[];
  today: string;
  onToggleComplete: (updatedTask: RecurringTask, cycleKey: string) => void;
  onOpenSchedule?: () => void;
}

export function RecurringTasksAlert({
  tasks,
  clients,
  today,
  onToggleComplete,
  onOpenSchedule,
}: RecurringTasksAlertProps) {
  const alerts = useMemo(
    () => buildRecurringTaskAlerts(tasks, clients, today),
    [tasks, clients, today],
  );

  if (alerts.length === 0) return null;

  const formatShortMonth = (isoDate: string): string => {
    const monthNames = ['JAN', 'FEV', 'MAR', 'ABR', 'MAI', 'JUN', 'JUL', 'AGO', 'SET', 'OUT', 'NOV', 'DEZ'];
    const parts = isoDate.split('-');
    const monthIdx = Number(parts[1] || '1') - 1;
    return monthNames[monthIdx] || 'MÊS';
  };

  return (
    <section
      role="region"
      aria-label="Lembretes automáticos de rotinas recorrentes"
      className="space-y-3"
    >
      <div className="rounded-xl border border-[#E2E8F2] dark:border-[#1E3354] bg-[#F7FAFE] dark:bg-[#091529] px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2 text-xs">
          <CalendarClock className="h-4 w-4 text-[#8A6310] dark:text-[#F0C85B] shrink-0" aria-hidden="true" />
          <span className="font-extrabold text-[#0A1D3B] dark:text-[#F1F5FB]">
            {alerts.length} rotina{alerts.length === 1 ? '' : 's'} recorrente{alerts.length === 1 ? '' : 's'} pendente{alerts.length === 1 ? '' : 's'}
          </span>
        </div>

        {onOpenSchedule && (
          <button
            type="button"
            onClick={onOpenSchedule}
            className="inline-flex items-center gap-1 rounded-lg border border-[#DCE4F0] dark:border-[#243756] bg-white dark:bg-[#101E35] px-2.5 py-1 text-[11.5px] font-bold text-[#0A1D3B] dark:text-[#F5D374] hover:border-[#0B1F40]/40 dark:hover:border-[#D4A437]/50 cursor-pointer whitespace-nowrap"
          >
            Gerenciar rotinas
            <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
          </button>
        )}
      </div>

      <div className="rounded-xl border border-[#E2E8F2] dark:border-[#1E3354] bg-white dark:bg-[#0D1B33] divide-y divide-[#E8EEF6] dark:divide-[#192C4A] overflow-hidden">
        {alerts.slice(0, 5).map(({ task, clientName, evaluation }) => {
          const isOverdue = evaluation.status !== 'proximo';
          const dueDay = evaluation.dueDate.split('-')[2] || '--';
          const dueMonthShort = formatShortMonth(evaluation.dueDate);

          return (
            <div
              key={task.id}
              className="px-3.5 py-3 flex flex-wrap sm:flex-nowrap items-center gap-3 hover:bg-[#F7FAFE] dark:hover:bg-[#132542]/70 transition-colors"
            >
              <div
                className={`w-11 h-11 rounded-xl border flex flex-col items-center justify-center shrink-0 font-mono-num leading-none ${
                  isOverdue
                    ? 'bg-[#FEF2F2] dark:bg-[#2F1820] border-[#F6C8C8] dark:border-[#5C2935] text-[#B03A2E] dark:text-[#F87171]'
                    : 'bg-[#FFFBEB] dark:bg-[#2E2410] border-[#F3D89A] dark:border-[#5E481B] text-[#B45309] dark:text-[#FBBF24]'
                }`}
              >
                <span className="text-sm font-extrabold">{dueDay}</span>
                <span className="text-[9.5px] font-bold tracking-wider mt-0.5 opacity-85">
                  {dueMonthShort}
                </span>
              </div>

              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-[13px] font-bold text-[#0A1D3B] dark:text-[#F1F5FB] truncate">
                    {task.titulo}
                  </span>
                  <StatusLabel
                    tone={evaluation.status === 'proximo' ? 'warning' : 'danger'}
                    label={evaluation.statusLabel}
                  />
                </div>
                <div className="text-xs text-[#475569] dark:text-[#9DB2CE] mt-0.5 truncate">
                  {clientName} · Venc.{' '}
                  <span className="font-mono-num">{formatDate(evaluation.dueDate)}</span>
                </div>
              </div>

              <button
                type="button"
                onClick={() =>
                  onToggleComplete(
                    toggleRecurringTaskCycleCompletion(task, evaluation.cycleKey),
                    evaluation.cycleKey,
                  )
                }
                className="inline-flex items-center gap-1 rounded-lg bg-[#0E7A54] hover:bg-[#0B6646] text-white px-2.5 py-1.5 text-xs font-bold transition cursor-pointer whitespace-nowrap shrink-0"
              >
                <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
                Concluir ciclo
              </button>
            </div>
          );
        })}
      </div>
    </section>
  );
}
