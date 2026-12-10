import { useMemo, useState } from 'react';
import { CalendarDays, CheckCircle2, Circle, ExternalLink } from 'lucide-react';
import type { AppState } from '../types/apex';
import { formatDate, todayIso } from '../utils/format';
import { AgendaArea, AgendaRegimeLabel, buildMonthlyTaxAgenda } from '../utils/solutionsHub';
import { APPOINTMENT_STATUS_META, normalizeCrmAppointments } from '../utils/crmAgenda';

interface TaxAgendaWorkspaceProps {
  state: AppState;
  onUpdateState: (updater: (prev: AppState) => AppState, auditAction?: string) => void;
  onOpenPortals?: () => void;
}

export function TaxAgendaWorkspace({
  state,
  onUpdateState,
  onOpenPortals,
}: TaxAgendaWorkspaceProps) {
  const currentToday = todayIso();
  const [yearMonth, setYearMonth] = useState<string>(currentToday.slice(0, 7));
  const [regimeFilter, setRegimeFilter] = useState<AgendaRegimeLabel>('Todos');
  const [areaFilter, setAreaFilter] = useState<AgendaArea | 'Todas'>('Todas');

  const completedKeys = state.completedAgendaKeys || [];
  const completedSet = useMemo(() => new Set(completedKeys), [completedKeys]);

  const items = useMemo(
    () =>
      buildMonthlyTaxAgenda({
        yearMonth,
        todayIso: currentToday,
        regimeFilter,
        areaFilter,
      }),
    [yearMonth, currentToday, regimeFilter, areaFilter],
  );

  const completedCount = useMemo(
    () => items.filter((item) => completedSet.has(`${yearMonth}:${item.id}`)).length,
    [items, completedSet, yearMonth],
  );

  const syncedCrmAppointments = useMemo(() => {
    const crm = state.crmApex;
    if (!crm) return [];
    return normalizeCrmAppointments(
      crm.appointments,
      crm.contacts || [],
      crm.conversations || [],
      currentToday,
    ).filter(
      (a) =>
        a.syncWithSystemCalendar !== false &&
        a.status !== 'cancelado' &&
        a.dateIso.startsWith(yearMonth),
    );
  }, [state.crmApex, currentToday, yearMonth]);

  const toggleItemCompleted = (itemId: string) => {
    const key = `${yearMonth}:${itemId}`;
    const alreadyDone = completedSet.has(key);
    onUpdateState((prev) => {
      const curr = prev.completedAgendaKeys || [];
      return {
        ...prev,
        completedAgendaKeys: alreadyDone ? curr.filter((k) => k !== key) : [...curr, key],
      };
    });
  };

  return (
    <div className="space-y-4">
      <div className="rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-white dark:bg-[#111F36] p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="text-sm font-extrabold text-[#0B1F40] dark:text-[#F1F3F8] flex items-center gap-1.5">
              <CalendarDays className="h-4 w-4 text-[#8C6A12] dark:text-[#D4A437]" />
              <span>Agenda Tributária e Obrigações do Mês</span>
            </h3>
            <p className="text-xs text-[#5A6A85] dark:text-[#9AA8C0]">
              Controle mensal de prazos federais, trabalhistas e contábeis. Concluídas nesta
              competência:{' '}
              <strong className="font-mono-num tabular-nums text-[#0B1F40] dark:text-[#F1F3F8]">
                {completedCount}/{items.length}
              </strong>
              .
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <input
              type="month"
              aria-label="Mês de competência da agenda tributária"
              value={yearMonth}
              onChange={(e) => setYearMonth(e.target.value)}
              className="rounded-lg border border-[#D4DCE8] dark:border-[#2A3D5E] bg-[#F8FAFD] dark:bg-[#0C182B] px-3 py-1.5 text-xs font-mono-num font-bold text-[#0B1F40] dark:text-[#F1F3F8]"
            />

            {onOpenPortals && (
              <button
                type="button"
                onClick={onOpenPortals}
                className="inline-flex items-center gap-1.5 rounded-lg border border-[#D4DCE8] dark:border-[#2A3D5E] bg-white dark:bg-[#0C182B] px-3 py-1.5 text-xs font-bold text-[#0B1F40] dark:text-[#F1F3F8] hover:border-[#0B1F40] cursor-pointer whitespace-nowrap"
              >
                <ExternalLink className="h-3.5 w-3.5 text-[#8C6A12] dark:text-[#D4A437]" />
                <span>Abrir Portais Oficiais</span>
              </button>
            )}
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-[#EDF1F7] dark:border-[#1E2E4A]">
          <div className="flex flex-wrap items-center gap-1 rounded-lg bg-[#F1F3F9] dark:bg-[#0A1526] p-1">
            {(['Todos', 'Simples Nacional', 'MEI', 'Lucro Presumido', 'Lucro Real'] as const).map(
              (reg) => (
                <button
                  key={reg}
                  type="button"
                  onClick={() => setRegimeFilter(reg)}
                  className={`px-2.5 py-1 rounded-md text-xs font-semibold transition cursor-pointer whitespace-nowrap ${
                    regimeFilter === reg
                      ? 'bg-[#0B1F40] dark:bg-[#D4A437] text-white dark:text-[#1A1305]'
                      : 'text-[#4B5A73] dark:text-[#B3BFD3] hover:text-[#0B1F40] dark:hover:text-white'
                  }`}
                >
                  {reg}
                </button>
              ),
            )}
          </div>

          <div className="flex flex-wrap items-center gap-1 rounded-lg bg-[#F1F3F9] dark:bg-[#0A1526] p-1">
            {(['Todas', 'Fiscal', 'Trabalhista / DP', 'Contábil / Societário'] as const).map(
              (area) => (
                <button
                  key={area}
                  type="button"
                  onClick={() => setAreaFilter(area)}
                  className={`px-2.5 py-1 rounded-md text-xs font-semibold transition cursor-pointer whitespace-nowrap ${
                    areaFilter === area
                      ? 'bg-[#0B1F40] dark:bg-[#D4A437] text-white dark:text-[#1A1305]'
                      : 'text-[#4B5A73] dark:text-[#B3BFD3] hover:text-[#0B1F40] dark:hover:text-white'
                  }`}
                >
                  {area}
                </button>
              ),
            )}
          </div>
        </div>
      </div>

      <div className="rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-white dark:bg-[#111F36] overflow-x-auto">
        <table className="w-full text-left border-collapse">
          <thead>
            <tr className="border-b border-[#E0E4EC] dark:border-[#22314D] text-[11px] font-bold text-[#5A6A85] dark:text-[#9AA8C0]">
              <th className="py-3 pl-4 pr-2 w-10">Feito</th>
              <th className="py-3 px-3">Vencimento</th>
              <th className="py-3 px-3">Obrigação / Órgão</th>
              <th className="py-3 px-3">Área & Regimes</th>
              <th className="py-3 pl-3 pr-4 text-right">Situação</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[#EDF1F7] dark:divide-[#1C2C47] text-xs">
            {items.map((item) => {
              const done = completedSet.has(`${yearMonth}:${item.id}`);
              const statusText = done
                ? 'Concluída'
                : item.status === 'hoje'
                  ? 'Vence hoje'
                  : item.status === 'proxima'
                    ? `Em ${item.daysUntilDue} dia(s)`
                    : item.status === 'vencida'
                      ? `Venceu há ${Math.abs(item.daysUntilDue)} dia(s)`
                      : `Em ${item.daysUntilDue} dias`;

              const statusColor = done
                ? 'text-emerald-700 dark:text-emerald-300'
                : item.status === 'vencida'
                  ? 'text-rose-700 dark:text-rose-300'
                  : item.status === 'hoje' || item.status === 'proxima'
                    ? 'text-amber-700 dark:text-amber-300'
                    : 'text-[#4B5A73] dark:text-[#B3BFD3]';

              return (
                <tr
                  key={item.id}
                  className={`transition hover:bg-[#F8FAFD] dark:hover:bg-[#0D1A2E]/70 ${
                    done ? 'opacity-70' : ''
                  }`}
                >
                  <td className="py-3 pl-4 pr-2">
                    <button
                      type="button"
                      onClick={() => toggleItemCompleted(item.id)}
                      aria-label={done ? `Desmarcar ${item.sigla}` : `Marcar ${item.sigla} como concluída`}
                      className="text-[#0B1F40] dark:text-[#D4A437] cursor-pointer"
                    >
                      {done ? (
                        <CheckCircle2 className="h-4 w-4 text-emerald-600 dark:text-emerald-400" />
                      ) : (
                        <Circle className="h-4 w-4 text-[#94A3B8]" />
                      )}
                    </button>
                  </td>
                  <td className="py-3 px-3 whitespace-nowrap">
                    <div className="font-mono-num tabular-nums font-bold text-[#0B1F40] dark:text-[#F1F3F8]">
                      {formatDate(item.dueIso)}
                    </div>
                    <div className="text-[11px] text-[#5A6A85] dark:text-[#9AA8C0]">
                      Dia {String(item.diaVencimento).padStart(2, '0')}
                    </div>
                  </td>
                  <td className="py-3 px-3">
                    <div
                      className={`font-bold text-[#0B1F40] dark:text-[#F1F3F8] ${
                        done ? 'line-through' : ''
                      }`}
                    >
                      {item.sigla} — {item.titulo}
                    </div>
                    <div className="text-[11px] text-[#5A6A85] dark:text-[#9AA8C0] mt-0.5">
                      {item.orgao} · {item.regraVencimento}
                    </div>
                  </td>
                  <td className="py-3 px-3 text-[11px] text-[#5A6A85] dark:text-[#9AA8C0]">
                    <div className="font-semibold text-[#0B1F40] dark:text-[#DCE5F4]">
                      {item.area}
                    </div>
                    <div>{item.regimes.join(' · ')}</div>
                  </td>
                  <td className={`py-3 pl-3 pr-4 text-right font-bold whitespace-nowrap ${statusColor}`}>
                    {statusText}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      {syncedCrmAppointments.length > 0 && (
        <div
          data-testid="system-calendar-synced-crm-section"
          className="rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-white dark:bg-[#111F36] overflow-hidden"
        >
          <div className="px-4 py-3 border-b border-[#E0E4EC] dark:border-[#22314D] flex flex-wrap items-center justify-between gap-2">
            <div>
              <h4 className="text-xs font-extrabold text-[#0B1F40] dark:text-[#F1F3F8]">
                Atendimentos e Compromissos Sincronizados do CRM ({syncedCrmAppointments.length})
              </h4>
              <p className="text-[11px] text-[#5A6A85] dark:text-[#9AA8C0]">
                Compromissos agendados na Agenda do CRM com integração ativa para este mês
              </p>
            </div>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-[#E0E4EC] dark:border-[#22314D] text-[11px] font-bold text-[#5A6A85] dark:text-[#9AA8C0]">
                  <th className="py-2.5 pl-4 pr-3">Data / Hora</th>
                  <th className="py-2.5 px-3">Compromisso</th>
                  <th className="py-2.5 px-3">Contato / Setor</th>
                  <th className="py-2.5 pl-3 pr-4 text-right">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#EEF2F8] dark:divide-[#1D2D49]">
                {syncedCrmAppointments.map((appt) => (
                  <tr key={appt.id}>
                    <td className="py-2.5 pl-4 pr-3 whitespace-nowrap font-mono-num tabular-nums font-bold text-[#0B1F40] dark:text-[#F1F3F8]">
                      {formatDate(appt.dateIso)} · {appt.startTime}
                    </td>
                    <td className="py-2.5 px-3">
                      <div className="font-bold text-[#0B1F40] dark:text-[#F1F3F8]">
                        {appt.title}
                      </div>
                      {appt.description && (
                        <div className="text-[11px] text-[#5A6A85] dark:text-[#9AA8C0] truncate max-w-[360px]">
                          {appt.description}
                        </div>
                      )}
                    </td>
                    <td className="py-2.5 px-3 text-[11px] text-[#5A6A85] dark:text-[#9AA8C0]">
                      <span className="font-semibold text-[#0B1F40] dark:text-[#DCE5F4]">
                        {appt.contactName}
                      </span>
                      {appt.sector ? ` · Setor ${appt.sector}` : ''}
                    </td>
                    <td className="py-2.5 pl-3 pr-4 text-right font-bold whitespace-nowrap">
                      <span className={APPOINTMENT_STATUS_META[appt.status].toneClass}>
                        {APPOINTMENT_STATUS_META[appt.status].label}
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}
