import { useEffect, useMemo, useState } from 'react';
import { CalendarClock, Plus, RotateCcw, Save, ShieldAlert, Trash2 } from 'lucide-react';
import { TaxObligationTemplate } from '../types/apex';
import { formatDate } from '../utils/format';
import {
  clampDueDay,
  clampNoticeDays,
  clampToleranceDays,
  DEFAULT_TAX_OBLIGATION_TEMPLATES,
  DEFAULT_TAX_TOLERANCE_DAYS,
  resolveLegalTaxDueDate,
  resolveTaxDefaultTemplates,
} from '../utils/taxReminders';
import { useConfirmAction } from './ConfirmDialogContext';

interface TaxDefaultsConfigSectionProps {
  taxDefaults?: TaxObligationTemplate[];
  taxToleranceDays?: number;
  today: string;
  onSaveTaxDefaults: (
    nextDefaults: TaxObligationTemplate[],
    syncClients: boolean,
    nextToleranceDays: number,
  ) => void;
  onNotify: (msg: string, isOk?: boolean) => void;
}

export function TaxDefaultsConfigSection({
  taxDefaults,
  taxToleranceDays,
  today,
  onSaveTaxDefaults,
  onNotify,
}: TaxDefaultsConfigSectionProps) {
  const { confirmDelete } = useConfirmAction();
  const persisted = useMemo(
    () => resolveTaxDefaultTemplates(taxDefaults),
    [taxDefaults],
  );
  const persistedTolerance = useMemo(
    () => clampToleranceDays(taxToleranceDays ?? DEFAULT_TAX_TOLERANCE_DAYS),
    [taxToleranceDays],
  );

  const [drafts, setDrafts] = useState<TaxObligationTemplate[]>(persisted);
  const [toleranceDays, setToleranceDays] = useState<number>(persistedTolerance);
  const [syncClients, setSyncClients] = useState(true);
  const [showAddForm, setShowAddForm] = useState(false);

  // Add-new form fields
  const [newCodigo, setNewCodigo] = useState('');
  const [newNome, setNewNome] = useState('');
  const [newDia, setNewDia] = useState('20');
  const [newAntecedencia, setNewAntecedencia] = useState('5');
  const [newObs, setNewObs] = useState('');

  useEffect(() => {
    setDrafts(persisted);
  }, [persisted]);

  useEffect(() => {
    setToleranceDays(persistedTolerance);
  }, [persistedTolerance]);

  const normalizedTolerance = clampToleranceDays(toleranceDays);

  const isDirty = useMemo(
    () =>
      JSON.stringify(drafts) !== JSON.stringify(persisted) ||
      normalizedTolerance !== persistedTolerance,
    [drafts, persisted, normalizedTolerance, persistedTolerance],
  );

  const [yearStr, monthStr] = today.slice(0, 7).split('-');
  const currentYear = Number(yearStr);
  const currentMonthIdx = Number(monthStr) - 1;

  const activeCount = drafts.filter((d) => d.ativo !== false).length;

  const handleFieldChange = (
    codigo: string,
    patch: Partial<TaxObligationTemplate>,
  ) => {
    setDrafts((prev) =>
      prev.map((item) => (item.codigo === codigo ? { ...item, ...patch } : item)),
    );
  };

  const handleDeleteRow = async (codigo: string) => {
    const row = drafts.find((item) => item.codigo === codigo);
    const confirmed = await confirmDelete({
      entityKind: 'imposto padrão',
      entityName: row ? `${row.codigo} — ${row.nome}` : codigo,
    });
    if (!confirmed) return;
    setDrafts((prev) => prev.filter((item) => item.codigo !== codigo));
  };

  const handleAddCustomTax = () => {
    const code = newCodigo.trim().toUpperCase();
    const name = newNome.trim();
    if (!code || !name) {
      onNotify('Informe a sigla e o nome do imposto recorrente.');
      return;
    }
    if (drafts.some((d) => d.codigo.toUpperCase() === code)) {
      onNotify(`Já existe um imposto padrão cadastrado com a sigla "${code}".`);
      return;
    }

    const nextItem: TaxObligationTemplate = {
      codigo: code,
      nome: name,
      diaVencimento: clampDueDay(Number(newDia)),
      antecedenciaDias: clampNoticeDays(Number(newAntecedencia)),
      ativo: true,
      ...(newObs.trim() ? { observacao: newObs.trim() } : {}),
    };

    setDrafts((prev) => [...prev, nextItem]);
    setNewCodigo('');
    setNewNome('');
    setNewDia('20');
    setNewAntecedencia('5');
    setNewObs('');
    setShowAddForm(false);
    onNotify(`Imposto "${code}" adicionado à lista. Clique em "Salvar configurações de impostos" para aplicar.`, true);
  };

  const handleRestoreOfficialDefaults = () => {
    const official = resolveTaxDefaultTemplates(DEFAULT_TAX_OBLIGATION_TEMPLATES);
    setDrafts(official);
    setToleranceDays(DEFAULT_TAX_TOLERANCE_DAYS);
    onNotify('Datas padrão oficiais e tolerância restauradas. Clique em "Salvar configurações de impostos" para aplicar.', true);
  };

  const handleSave = () => {
    const normalized = resolveTaxDefaultTemplates(drafts);
    const nextTol = clampToleranceDays(toleranceDays);
    setDrafts(normalized);
    setToleranceDays(nextTol);
    onSaveTaxDefaults(normalized, syncClients, nextTol);
  };

  return (
    <section
      aria-label="Datas padrão de vencimento para impostos recorrentes"
      className="rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-white dark:bg-[#111F36] p-5 space-y-4"
    >
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex items-start gap-3">
          <div className="h-10 w-10 rounded-xl bg-[#0B1F40] text-[#D4A437] dark:bg-[#17263F] flex items-center justify-center shrink-0">
            <CalendarClock className="h-5 w-5" />
          </div>
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h3 className="text-sm font-extrabold text-[#0B1F40] dark:text-[#F1F3F8]">
                Datas Padrão e Tolerância de Impostos Recorrentes (Alertas no Dashboard)
              </h3>
              <span className="text-[11px] font-bold font-mono-num text-[#4B5A73] dark:text-[#B3BFD3]">
                {activeCount} ativo(s) de {drafts.length}
              </span>
              {isDirty && (
                <span className="text-[11px] font-extrabold text-[#B45309] dark:text-[#FBBF24]">
                  · Alterações pendentes
                </span>
              )}
            </div>
            <p className="text-xs text-[#4B5A73] dark:text-[#B3BFD3] mt-0.5">
              Defina o dia mensal de vencimento, a antecedência de cada tributo e o período de tolerância global. Os prazos legais consideram fins de semana e feriados nacionais automaticamente.
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={handleRestoreOfficialDefaults}
            className="inline-flex items-center gap-1.5 rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-[#F4F6FA] dark:bg-[#0D192D] px-3 py-1.5 text-xs font-bold text-[#4B5A73] dark:text-[#B3BFD3] hover:text-[#0B1F40] dark:hover:text-[#F1F3F8] transition cursor-pointer whitespace-nowrap"
          >
            <RotateCcw className="h-3.5 w-3.5" />
            Restaurar padrão oficial
          </button>
          <button
            type="button"
            onClick={() => setShowAddForm((prev) => !prev)}
            className="inline-flex items-center gap-1.5 rounded-xl bg-[#0B1F40] dark:bg-[#D4A437] text-white dark:text-[#1A1305] px-3 py-1.5 text-xs font-bold hover:brightness-110 transition cursor-pointer whitespace-nowrap"
          >
            <Plus className="h-3.5 w-3.5" />
            {showAddForm ? 'Fechar novo imposto' : 'Adicionar imposto'}
          </button>
        </div>
      </div>

      {/* Campo: Período de Tolerância (em dias) */}
      <div className="rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-[#F8FAFD] dark:bg-[#0D192D] p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="flex items-start gap-3 min-w-0">
          <div className="h-9 w-9 rounded-lg bg-[#FDF9EC] dark:bg-[#2A261C] border border-[#E5CFA0]/70 dark:border-[#D4A437]/30 text-[#8C6A12] dark:text-[#D4A437] flex items-center justify-center shrink-0">
            <ShieldAlert className="h-4 w-4" />
          </div>
          <div className="min-w-0">
            <label
              htmlFor="tax-tolerance-days-input"
              className="block text-xs font-extrabold text-[#0B1F40] dark:text-[#F1F3F8]"
            >
              Período de Tolerância (dias)
            </label>
            <p className="text-xs text-[#4B5A73] dark:text-[#B3BFD3] mt-0.5">
              Dias extras adicionados à antecedência de cada imposto para iniciar as notificações do Dashboard com antecedência sobre o prazo legal.
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2.5 shrink-0">
          <input
            id="tax-tolerance-days-input"
            type="number"
            min={0}
            max={30}
            value={toleranceDays}
            onChange={(e) => {
              const raw = e.target.value;
              setToleranceDays(
                raw === '' ? 0 : clampToleranceDays(Number(raw)),
              );
            }}
            onBlur={() => setToleranceDays((prev) => clampToleranceDays(prev))}
            className="w-24 rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-white dark:bg-[#111F36] px-3 py-2 text-sm font-extrabold font-mono-num text-[#0B1F40] dark:text-[#F1F3F8]"
          />
          <div className="text-xs text-[#4B5A73] dark:text-[#B3BFD3] leading-tight">
            <div className="font-bold text-[#0B1F40] dark:text-[#F1F3F8]">
              {normalizedTolerance === 0
                ? 'Sem margem extra'
                : `+${normalizedTolerance} ${normalizedTolerance === 1 ? 'dia extra' : 'dias extras'}`}
            </div>
            <div className="text-[11px]">Máximo: 30 dias</div>
          </div>
        </div>
      </div>

      {showAddForm && (
        <div className="rounded-xl border border-[#8C6A12]/40 dark:border-[#D4A437]/35 bg-[#FDF9EC]/80 dark:bg-[#0D192D] p-4 space-y-3">
          <div className="text-xs font-extrabold uppercase tracking-wider text-[#8C6A12] dark:text-[#D4A437]">
            Novo imposto recorrente padrão
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-12 gap-3">
            <label className="block text-xs font-bold text-[#4B5A73] dark:text-[#B3BFD3] lg:col-span-2">
              Sigla / Código *
              <input
                type="text"
                placeholder="Ex.: ICMS"
                value={newCodigo}
                onChange={(e) => setNewCodigo(e.target.value)}
                className="mt-1 w-full rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-white dark:bg-[#111F36] px-3 py-2 text-sm font-normal uppercase"
              />
            </label>
            <label className="block text-xs font-bold text-[#4B5A73] dark:text-[#B3BFD3] lg:col-span-4">
              Nome / Descrição *
              <input
                type="text"
                placeholder="Ex.: ICMS Estadual Mensal"
                value={newNome}
                onChange={(e) => setNewNome(e.target.value)}
                className="mt-1 w-full rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-white dark:bg-[#111F36] px-3 py-2 text-sm font-normal"
              />
            </label>
            <label className="block text-xs font-bold text-[#4B5A73] dark:text-[#B3BFD3] lg:col-span-2">
              Dia vencimento (1–31) *
              <input
                type="number"
                min={1}
                max={31}
                value={newDia}
                onChange={(e) => setNewDia(e.target.value)}
                className="mt-1 w-full rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-white dark:bg-[#111F36] px-3 py-2 text-sm font-normal font-mono-num"
              />
            </label>
            <label className="block text-xs font-bold text-[#4B5A73] dark:text-[#B3BFD3] lg:col-span-2">
              Alertar (dias antes) *
              <input
                type="number"
                min={1}
                max={30}
                value={newAntecedencia}
                onChange={(e) => setNewAntecedencia(e.target.value)}
                className="mt-1 w-full rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-white dark:bg-[#111F36] px-3 py-2 text-sm font-normal font-mono-num"
              />
            </label>
            <div className="flex items-end lg:col-span-2">
              <button
                type="button"
                onClick={handleAddCustomTax}
                className="w-full rounded-xl bg-[#0E7A4F] text-white px-3 py-2 text-xs font-bold hover:brightness-110 transition cursor-pointer whitespace-nowrap"
              >
                Incluir na lista
              </button>
            </div>
          </div>
          <label className="block text-xs font-bold text-[#4B5A73] dark:text-[#B3BFD3]">
            Observação (opcional)
            <input
              type="text"
              placeholder="Ex.: Guia emitida via SEFAZ estadual"
              value={newObs}
              onChange={(e) => setNewObs(e.target.value)}
              className="mt-1 w-full rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-white dark:bg-[#111F36] px-3 py-2 text-sm font-normal"
            />
          </label>
        </div>
      )}

      {drafts.length > 0 ? (
        <div className="overflow-x-auto rounded-xl border border-[#E0E4EC] dark:border-[#22314D]">
          <table className="w-full text-sm border-collapse min-w-[780px]">
            <thead>
              <tr className="bg-[#F1F3F9] dark:bg-[#17263F] text-left text-[11px] font-extrabold uppercase tracking-wider text-[#4B5A73] dark:text-[#B3BFD3]">
                <th className="px-3 py-2.5 w-14 text-center">Ativo</th>
                <th className="px-3 py-2.5 w-32">Sigla</th>
                <th className="px-3 py-2.5">Nome / Observação</th>
                <th className="px-3 py-2.5 w-48">Dia padrão (1–31)</th>
                <th className="px-3 py-2.5 w-44">Alertar antes</th>
                <th className="px-3 py-2.5 w-16 text-right">Ação</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#E0E4EC] dark:divide-[#22314D]">
              {drafts.map((item) => {
                const isActive = item.ativo !== false;
                const resolvedLegal = resolveLegalTaxDueDate(
                  currentYear,
                  currentMonthIdx,
                  clampDueDay(item.diaVencimento),
                  item.codigo,
                );
                const baseNotice = clampNoticeDays(item.antecedenciaDias);
                const effectiveNotice = baseNotice + normalizedTolerance;
                return (
                  <tr
                    key={item.codigo}
                    className={`transition ${
                      isActive
                        ? 'hover:bg-[#F8FAFD] dark:hover:bg-[#0D192D]/60'
                        : 'opacity-60 bg-[#F4F6FA]/60 dark:bg-[#0A1424]/50'
                    }`}
                  >
                    <td className="px-3 py-2.5 text-center align-top pt-3.5">
                      <input
                        type="checkbox"
                        checked={isActive}
                        aria-label={`Ativar alertas para ${item.codigo}`}
                        onChange={(e) =>
                          handleFieldChange(item.codigo, { ativo: e.target.checked })
                        }
                        className="h-4 w-4 accent-[#0B1F40] dark:accent-[#D4A437] cursor-pointer"
                      />
                    </td>
                    <td className="px-3 py-2.5 align-top pt-3">
                      <span className="inline-block font-mono-num text-xs font-extrabold text-[#0B1F40] dark:text-[#D4A437]">
                        {item.codigo}
                      </span>
                    </td>
                    <td className="px-3 py-2.5 space-y-1.5">
                      <input
                        type="text"
                        aria-label={`Nome do imposto ${item.codigo}`}
                        value={item.nome}
                        onChange={(e) =>
                          handleFieldChange(item.codigo, { nome: e.target.value })
                        }
                        className="w-full rounded-lg border border-[#E0E4EC] dark:border-[#22314D] bg-[#F8FAFD] dark:bg-[#0A1424] px-2.5 py-1.5 text-xs font-bold text-[#0B1F40] dark:text-[#F1F3F8]"
                      />
                      <input
                        type="text"
                        placeholder="Observação do alerta (opcional)"
                        aria-label={`Observação do imposto ${item.codigo}`}
                        value={item.observacao || ''}
                        onChange={(e) =>
                          handleFieldChange(item.codigo, { observacao: e.target.value })
                        }
                        className="w-full rounded-lg border border-[#E0E4EC] dark:border-[#22314D] bg-[#F8FAFD] dark:bg-[#0A1424] px-2.5 py-1 text-[11px] text-[#4B5A73] dark:text-[#B3BFD3]"
                      />
                    </td>
                    <td className="px-3 py-2.5 align-top">
                      <input
                        type="number"
                        min={1}
                        max={31}
                        aria-label={`Dia padrão de vencimento de ${item.codigo}`}
                        value={item.diaVencimento || ''}
                        onChange={(e) => {
                          const raw = e.target.value;
                          handleFieldChange(item.codigo, {
                            diaVencimento: raw === '' ? 0 : Math.min(31, Math.max(0, Math.round(Number(raw)))),
                          });
                        }}
                        onBlur={() =>
                          handleFieldChange(item.codigo, {
                            diaVencimento: clampDueDay(item.diaVencimento),
                          })
                        }
                        className="w-24 rounded-lg border border-[#E0E4EC] dark:border-[#22314D] bg-[#F8FAFD] dark:bg-[#0A1424] px-2.5 py-1.5 text-xs font-bold font-mono-num text-[#0B1F40] dark:text-[#F1F3F8]"
                      />
                      <div className="mt-1 text-[11px] font-mono-num text-[#4B5A73] dark:text-[#B3BFD3]">
                        {resolvedLegal.adjusted ? (
                          <span>
                            Prazo legal: <strong className="text-[#0B1F40] dark:text-[#F1F3F8]">{formatDate(resolvedLegal.legalDueDateIso)}</strong> ({resolvedLegal.adjustmentReason})
                          </span>
                        ) : (
                          <span>Prazo legal: {formatDate(resolvedLegal.legalDueDateIso)}</span>
                        )}
                      </div>
                    </td>
                    <td className="px-3 py-2.5 align-top">
                      <div className="flex items-center gap-1.5">
                        <input
                          type="number"
                          min={1}
                          max={30}
                          aria-label={`Dias de antecedência de alerta para ${item.codigo}`}
                          value={item.antecedenciaDias || ''}
                          onChange={(e) => {
                            const raw = e.target.value;
                            handleFieldChange(item.codigo, {
                              antecedenciaDias:
                                raw === '' ? 0 : Math.min(30, Math.max(0, Math.round(Number(raw)))),
                            });
                          }}
                          onBlur={() =>
                            handleFieldChange(item.codigo, {
                              antecedenciaDias: clampNoticeDays(item.antecedenciaDias),
                            })
                          }
                          className="w-20 rounded-lg border border-[#E0E4EC] dark:border-[#22314D] bg-[#F8FAFD] dark:bg-[#0A1424] px-2.5 py-1.5 text-xs font-bold font-mono-num text-[#0B1F40] dark:text-[#F1F3F8]"
                        />
                        <span className="text-[11px] text-[#4B5A73] dark:text-[#B3BFD3]">
                          dias
                        </span>
                      </div>
                      {normalizedTolerance > 0 && (
                        <div className="mt-1 text-[11px] font-mono-num text-[#8C6A12] dark:text-[#D4A437] font-semibold">
                          +{normalizedTolerance}d tol. = {effectiveNotice}d antes
                        </div>
                      )}
                    </td>
                    <td className="px-3 py-2.5 text-right align-top pt-3">
                      <button
                        type="button"
                        onClick={() => handleDeleteRow(item.codigo)}
                        aria-label={`Remover imposto padrão ${item.codigo}`}
                        className="p-1.5 rounded-lg text-[#B03A2E] dark:text-[#F07B6E] hover:bg-[#FEF2F2] dark:hover:bg-[#2A1B22] cursor-pointer"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      ) : (
        <div className="rounded-xl border border-dashed border-[#E0E4EC] dark:border-[#22314D] p-5 text-center text-xs text-[#4B5A73] dark:text-[#B3BFD3]">
          Nenhum imposto recorrente padrão configurado. Clique em{' '}
          <strong>Adicionar imposto</strong> ou <strong>Restaurar padrão oficial</strong>.
        </div>
      )}

      <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-[#E0E4EC] dark:border-[#22314D]">
        <label className="flex items-center gap-2 text-xs text-[#4B5A73] dark:text-[#B3BFD3] cursor-pointer">
          <input
            type="checkbox"
            checked={syncClients}
            onChange={(e) => setSyncClients(e.target.checked)}
            className="h-4 w-4 accent-[#0B1F40] dark:accent-[#D4A437]"
          />
          <span>
            Sincronizar alterações de dia e antecedência nas agendas das empresas já cadastradas com o mesmo código
          </span>
        </label>

        <div className="flex flex-wrap items-center gap-2 ml-auto">
          {isDirty && (
            <button
              type="button"
              onClick={() => {
                setDrafts(persisted);
                setToleranceDays(persistedTolerance);
              }}
              className="rounded-xl border border-[#E0E4EC] dark:border-[#22314D] px-3.5 py-2 text-xs font-bold text-[#4B5A73] dark:text-[#B3BFD3] hover:text-[#0B1F40] dark:hover:text-[#F1F3F8] cursor-pointer"
            >
              Descartar alterações
            </button>
          )}
          <button
            type="button"
            onClick={handleSave}
            className="inline-flex items-center gap-1.5 rounded-xl bg-[#0B1F40] dark:bg-[#D4A437] text-white dark:text-[#1A1305] px-4 py-2 text-xs font-bold hover:brightness-110 transition cursor-pointer whitespace-nowrap"
          >
            <Save className="h-3.5 w-3.5" />
            Salvar configurações de impostos
          </button>
        </div>
      </div>
    </section>
  );
}
