import { useMemo } from 'react';
import { ArrowDownLeft, ArrowUpRight, BellRing, Lock, RotateCcw } from 'lucide-react';
import { LedgerEntry } from '../types/apex';
import {
  clampPayableAlertDays,
  clampReceivableAlertDays,
  DEFAULT_PAYABLE_ALERT_DAYS,
  DEFAULT_RECEIVABLE_ALERT_DAYS,
  getDueSoonSummary,
  MAX_PAYABLE_ALERT_DAYS,
  MIN_PAYABLE_ALERT_DAYS,
  PAYABLE_ALERT_PRESET_DAYS,
} from '../utils/finance';
import { brl, formatDate } from '../utils/format';

interface PayableAlertSettingsSectionProps {
  value: number;
  receivableValue?: number;
  entries: LedgerEntry[];
  today: string;
  disabled?: boolean;
  onChange: (days: number) => void;
  onReceivableChange?: (days: number) => void;
}

export function PayableAlertSettingsSection({
  value,
  receivableValue = DEFAULT_RECEIVABLE_ALERT_DAYS,
  entries,
  today,
  disabled = false,
  onChange,
  onReceivableChange,
}: PayableAlertSettingsSectionProps) {
  const normalizedPayableDays = clampPayableAlertDays(value);
  const normalizedReceivableDays = clampReceivableAlertDays(receivableValue);

  const previewSummary = useMemo(
    () =>
      getDueSoonSummary(
        entries,
        today,
        normalizedReceivableDays,
        normalizedPayableDays,
      ),
    [entries, today, normalizedReceivableDays, normalizedPayableDays],
  );

  const isCustom =
    normalizedPayableDays !== DEFAULT_PAYABLE_ALERT_DAYS ||
    normalizedReceivableDays !== DEFAULT_RECEIVABLE_ALERT_DAYS;

  const handleResetDefaults = () => {
    if (disabled) return;
    onChange(DEFAULT_PAYABLE_ALERT_DAYS);
    onReceivableChange?.(DEFAULT_RECEIVABLE_ALERT_DAYS);
  };

  return (
    <section
      aria-label="Alertas de Contas a Pagar e a Receber"
      className="rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-white dark:bg-[#111F36] p-4 sm:p-5 space-y-4"
    >
      <div className="flex flex-wrap items-start justify-between gap-3 border-b border-[#E0E4EC] dark:border-[#22314D] pb-3">
        <div className="flex items-center gap-2.5">
          <div className="h-9 w-9 rounded-xl bg-[#FEF3C7] dark:bg-[#2A261C] border border-[#D97706]/30 dark:border-[#D4A437]/35 text-[#B45309] dark:text-[#FBBF24] flex items-center justify-center shrink-0">
            <BellRing className="h-4 w-4" aria-hidden="true" />
          </div>
          <div>
            <h3 className="text-sm font-extrabold text-[#0B1F40] dark:text-[#F1F3F8]">
              Alertas de Contas a Pagar e a Receber (Antecedência)
            </h3>
            <p className="text-xs text-[#4B5A73] dark:text-[#B3BFD3]">
              Defina com quantos dias de antecedência o sistema deve gerar alertas de vencimento no Painel Geral, nas notificações e nas telas financeiras.
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {disabled && (
            <span className="inline-flex items-center gap-1 rounded-lg border border-[#E0E4EC] dark:border-[#22314D] bg-[#F4F6FA] dark:bg-[#0D192D] px-2.5 py-1.5 text-xs font-bold text-[#4B5A73] dark:text-[#B3BFD3]">
              <Lock className="h-3.5 w-3.5" aria-hidden="true" />
              Somente administradores
            </span>
          )}
          {!disabled && isCustom && (
            <button
              type="button"
              onClick={handleResetDefaults}
              className="inline-flex items-center gap-1.5 rounded-lg border border-[#E0E4EC] dark:border-[#22314D] bg-[#F4F6FA] dark:bg-[#0D192D] px-3 py-1.5 text-xs font-bold text-[#4B5A73] dark:text-[#B3BFD3] hover:text-[#0B1F40] dark:hover:text-white transition cursor-pointer whitespace-nowrap"
            >
              <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
              Restaurar padrão ({DEFAULT_PAYABLE_ALERT_DAYS} dias)
            </button>
          )}
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
        {/* Controls Column: Independent Payables & Receivables configuration */}
        <div className="lg:col-span-7 grid grid-cols-1 md:grid-cols-2 gap-3.5">
          {/* Contas a Pagar Card */}
          <div className="rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-[#F8FAFD] dark:bg-[#0D192D] p-3.5 space-y-3">
            <div className="flex items-center gap-2">
              <span className="h-7 w-7 rounded-lg bg-[#B03A2E]/12 dark:bg-[#F07B6E]/15 text-[#B03A2E] dark:text-[#F07B6E] flex items-center justify-center shrink-0">
                <ArrowUpRight className="h-4 w-4" aria-hidden="true" />
              </span>
              <div>
                <h4 className="text-xs font-extrabold text-[#0B1F40] dark:text-[#F1F3F8]">
                  Contas a Pagar
                </h4>
                <p className="text-[11px] text-[#4B5A73] dark:text-[#B3BFD3]">
                  Fornecedores, guias e despesas
                </p>
              </div>
            </div>

            <div
              role="group"
              aria-label="Atalhos de antecedência de alertas de Contas a Pagar"
              className="flex flex-wrap gap-1.5"
            >
              {PAYABLE_ALERT_PRESET_DAYS.map((preset) => {
                const isSelected = normalizedPayableDays === preset;
                return (
                  <button
                    key={`pay-${preset}`}
                    type="button"
                    disabled={disabled}
                    aria-pressed={isSelected}
                    onClick={() => onChange(preset)}
                    className={`rounded-lg border px-2.5 py-1.5 text-xs font-bold transition cursor-pointer whitespace-nowrap disabled:opacity-50 disabled:cursor-not-allowed ${
                      isSelected
                        ? 'border-[#0B1F40] dark:border-[#D4A437] bg-[#0B1F40] dark:bg-[#D4A437] text-white dark:text-[#1A1305] shadow-xs'
                        : 'border-[#E0E4EC] dark:border-[#22314D] bg-white dark:bg-[#111F36] text-[#0B1F40] dark:text-[#F1F3F8] hover:border-[#8C6A12]/60 dark:hover:border-[#D4A437]/60'
                    }`}
                  >
                    {preset}d
                  </button>
                );
              })}
            </div>

            <label className="block text-xs font-bold text-[#4B5A73] dark:text-[#B3BFD3]">
              Antecedência — Contas a Pagar (dias)
              <input
                type="number"
                min={MIN_PAYABLE_ALERT_DAYS}
                max={MAX_PAYABLE_ALERT_DAYS}
                step={1}
                disabled={disabled}
                value={normalizedPayableDays}
                onChange={(e) => {
                  const raw = Number(e.target.value);
                  if (Number.isFinite(raw)) {
                    onChange(clampPayableAlertDays(raw));
                  }
                }}
                className="mt-1 w-full rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-white dark:bg-[#0A1424] px-3 py-2 text-sm font-semibold font-mono-num text-[#0B1F40] dark:text-[#F1F3F8] disabled:opacity-60"
              />
            </label>
          </div>

          {/* Contas a Receber Card */}
          <div className="rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-[#F8FAFD] dark:bg-[#0D192D] p-3.5 space-y-3">
            <div className="flex items-center gap-2">
              <span className="h-7 w-7 rounded-lg bg-[#0E7A4F]/12 dark:bg-[#4CC38A]/15 text-[#0E7A4F] dark:text-[#4CC38A] flex items-center justify-center shrink-0">
                <ArrowDownLeft className="h-4 w-4" aria-hidden="true" />
              </span>
              <div>
                <h4 className="text-xs font-extrabold text-[#0B1F40] dark:text-[#F1F3F8]">
                  Contas a Receber
                </h4>
                <p className="text-[11px] text-[#4B5A73] dark:text-[#B3BFD3]">
                  Honorários e cobranças de clientes
                </p>
              </div>
            </div>

            <div
              role="group"
              aria-label="Atalhos de antecedência de alertas de Contas a Receber"
              className="flex flex-wrap gap-1.5"
            >
              {PAYABLE_ALERT_PRESET_DAYS.map((preset) => {
                const isSelected = normalizedReceivableDays === preset;
                return (
                  <button
                    key={`rec-${preset}`}
                    type="button"
                    disabled={disabled || !onReceivableChange}
                    aria-pressed={isSelected}
                    onClick={() => onReceivableChange?.(preset)}
                    className={`rounded-lg border px-2.5 py-1.5 text-xs font-bold transition cursor-pointer whitespace-nowrap disabled:opacity-50 disabled:cursor-not-allowed ${
                      isSelected
                        ? 'border-[#0E7A4F] dark:border-[#4CC38A] bg-[#0E7A4F] dark:bg-[#4CC38A] text-white dark:text-[#071D13] shadow-xs'
                        : 'border-[#E0E4EC] dark:border-[#22314D] bg-white dark:bg-[#111F36] text-[#0B1F40] dark:text-[#F1F3F8] hover:border-[#0E7A4F]/60 dark:hover:border-[#4CC38A]/60'
                    }`}
                  >
                    {preset}d
                  </button>
                );
              })}
            </div>

            <label className="block text-xs font-bold text-[#4B5A73] dark:text-[#B3BFD3]">
              Antecedência — Contas a Receber (dias)
              <input
                type="number"
                min={MIN_PAYABLE_ALERT_DAYS}
                max={MAX_PAYABLE_ALERT_DAYS}
                step={1}
                disabled={disabled || !onReceivableChange}
                value={normalizedReceivableDays}
                onChange={(e) => {
                  const raw = Number(e.target.value);
                  if (Number.isFinite(raw)) {
                    onReceivableChange?.(clampReceivableAlertDays(raw));
                  }
                }}
                className="mt-1 w-full rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-white dark:bg-[#0A1424] px-3 py-2 text-sm font-semibold font-mono-num text-[#0B1F40] dark:text-[#F1F3F8] disabled:opacity-60"
              />
            </label>
          </div>

          <div className="md:col-span-2 rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-[#F8FAFD] dark:bg-[#0D192D] px-3.5 py-2.5 text-xs text-[#4B5A73] dark:text-[#B3BFD3]">
            <span className="font-bold text-[#0B1F40] dark:text-[#F1F3F8]">
              Regra ativa ({MIN_PAYABLE_ALERT_DAYS} a {MAX_PAYABLE_ALERT_DAYS} dias):
            </span>{' '}
            Contas a pagar disparam alerta com{' '}
            <strong className="font-mono-num text-[#B03A2E] dark:text-[#F07B6E]">
              {normalizedPayableDays} {normalizedPayableDays === 1 ? 'dia' : 'dias'}
            </strong>{' '}
            de antecedência e contas a receber com{' '}
            <strong className="font-mono-num text-[#0E7A4F] dark:text-[#4CC38A]">
              {normalizedReceivableDays} {normalizedReceivableDays === 1 ? 'dia' : 'dias'}
            </strong>
            .
          </div>
        </div>

        {/* Live Simulation Column */}
        <div
          data-testid="payable-alert-live-preview"
          className="lg:col-span-5 rounded-xl border border-[#D97706]/35 dark:border-[#D4A437]/35 bg-[#FFFBEB]/80 dark:bg-[#192334] p-3.5 space-y-2.5"
        >
          <div className="flex items-center justify-between gap-2 text-xs">
            <span className="font-extrabold uppercase tracking-wider text-[#B45309] dark:text-[#FBBF24]">
              Simulação em tempo real
            </span>
            <span className="font-mono-num font-bold text-[#0B1F40] dark:text-[#F1F3F8]">
              Pagar {normalizedPayableDays}d · Receber {normalizedReceivableDays}d
            </span>
          </div>

          <div className="grid grid-cols-2 gap-2">
            <div className="rounded-lg border border-[#E5CFA0]/60 dark:border-[#26354F] bg-white/85 dark:bg-[#111F36] px-2.5 py-2">
              <div className="text-[11px] font-bold text-[#4B5A73] dark:text-[#B3BFD3]">
                A pagar ({normalizedPayableDays}d)
              </div>
              <div className="text-sm font-extrabold font-mono-num text-[#B03A2E] dark:text-[#F07B6E]">
                {previewSummary.payableCount}{' '}
                <span className="text-xs font-semibold">({brl(previewSummary.payableTotal)})</span>
              </div>
            </div>
            <div className="rounded-lg border border-[#E5CFA0]/60 dark:border-[#26354F] bg-white/85 dark:bg-[#111F36] px-2.5 py-2">
              <div className="text-[11px] font-bold text-[#4B5A73] dark:text-[#B3BFD3]">
                A receber ({normalizedReceivableDays}d)
              </div>
              <div className="text-sm font-extrabold font-mono-num text-[#0E7A4F] dark:text-[#4CC38A]">
                {previewSummary.receivableCount}{' '}
                <span className="text-xs font-semibold">
                  ({brl(previewSummary.receivableTotal)})
                </span>
              </div>
            </div>
          </div>

          {previewSummary.items.length > 0 ? (
            <div className="divide-y divide-[#E5CFA0]/50 dark:divide-[#26354F] rounded-lg border border-[#E5CFA0]/60 dark:border-[#26354F] bg-white/80 dark:bg-[#111F36]">
              {previewSummary.items.slice(0, 3).map(({ entry, daysRemaining, remainingAmount }) => {
                const isRec = entry.tipo === 'r';
                return (
                  <div
                    key={entry.id}
                    className="px-2.5 py-1.5 flex items-center justify-between gap-2 text-xs"
                  >
                    <div className="min-w-0">
                      <div className="font-semibold text-[#0B1F40] dark:text-[#F1F3F8] truncate">
                        {entry.desc}
                      </div>
                      <div className="text-[11px] text-[#4B5A73] dark:text-[#B3BFD3] font-mono-num">
                        <span
                          className={
                            isRec
                              ? 'font-bold text-[#0E7A4F] dark:text-[#4CC38A]'
                              : 'font-bold text-[#B03A2E] dark:text-[#F07B6E]'
                          }
                        >
                          {isRec ? 'A receber' : 'A pagar'}
                        </span>{' '}
                        · {formatDate(entry.venc)} ·{' '}
                        {daysRemaining === 0
                          ? 'Vence hoje'
                          : daysRemaining === 1
                            ? 'Vence amanhã'
                            : `Em ${daysRemaining}d`}
                      </div>
                    </div>
                    <span
                      className={`font-bold font-mono-num shrink-0 ${
                        isRec
                          ? 'text-[#0E7A4F] dark:text-[#4CC38A]'
                          : 'text-[#B03A2E] dark:text-[#F07B6E]'
                      }`}
                    >
                      {brl(remainingAmount)}
                    </span>
                  </div>
                );
              })}
            </div>
          ) : (
            <p className="text-xs text-[#4B5A73] dark:text-[#B3BFD3]">
              Nenhuma conta a pagar ({normalizedPayableDays}d) ou a receber (
              {normalizedReceivableDays}d) em aberto vence dentro das janelas configuradas.
            </p>
          )}
        </div>
      </div>
    </section>
  );
}
