import { useMemo, useState } from 'react';
import { Calculator } from 'lucide-react';
import { todayIso } from '../utils/format';
import {
  calculateLateTaxGuide,
  calculateProLabore,
  calculateSimplesNacional,
  SIMPLES_TABLES,
  SimplesAnexoId,
} from '../utils/solutionsHub';

type CalculatorToolId = 'simples' | 'atraso' | 'prolabore';

const fmtMoney = (v: number): string =>
  new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(Number(v) || 0);

export function QuickCalculatorsWorkspace() {
  const [activeTool, setActiveTool] = useState<CalculatorToolId>('simples');

  // 1. Simples Nacional
  const [anexo, setAnexo] = useState<SimplesAnexoId>('III');
  const [rbt12, setRbt12] = useState('360000');
  const [faturamentoMes, setFaturamentoMes] = useState('30000');
  const [folha12, setFolha12] = useState('108000');

  // 2. Guia em Atraso
  const [principal, setPrincipal] = useState('1500');
  const [vencimentoIso, setVencimentoIso] = useState('2026-10-20');
  const [pagamentoIso, setPagamentoIso] = useState(todayIso());
  const [selicAcumulada, setSelicAcumulada] = useState('1.05');

  // 3. Pró-Labore
  const [proLaboreBruto, setProLaboreBruto] = useState('5000');
  const [dependentes, setDependentes] = useState('0');
  const [incideCpp, setIncideCpp] = useState(false);

  const simplesRes = useMemo(
    () =>
      calculateSimplesNacional({
        anexo,
        rbt12: Number(rbt12) || 0,
        faturamentoMes: Number(faturamentoMes) || 0,
        folha12Meses: Number(folha12) || 0,
      }),
    [anexo, rbt12, faturamentoMes, folha12],
  );

  const lateGuideRes = useMemo(
    () =>
      calculateLateTaxGuide({
        valorPrincipal: Number(principal) || 0,
        dataVencimentoIso: vencimentoIso,
        dataPagamentoIso: pagamentoIso,
        selicAcumuladaPercent: Number(selicAcumulada) || 0,
      }),
    [principal, vencimentoIso, pagamentoIso, selicAcumulada],
  );

  const proLaboreRes = useMemo(
    () =>
      calculateProLabore({
        valorBruto: Number(proLaboreBruto) || 0,
        dependentes: Number(dependentes) || 0,
        incideCppPatronal20: incideCpp,
      }),
    [proLaboreBruto, dependentes, incideCpp],
  );

  return (
    <div className="space-y-4">
      <div className="rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-white dark:bg-[#111F36] p-4 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h3 className="text-sm font-extrabold text-[#0B1F40] dark:text-[#F1F3F8] flex items-center gap-1.5">
            <Calculator className="h-4 w-4 text-[#8C6A12] dark:text-[#D4A437]" />
            <span>Calculadoras Contábeis Rápidas</span>
          </h3>
          <p className="text-xs text-[#5A6A85] dark:text-[#9AA8C0]">
            Simulações imediatas conforme LC 123/2006, regra oficial de mora DARF/DAS e retenções de
            pró-labore.
          </p>
        </div>

        <div
          role="tablist"
          aria-label="Selecionar calculadora contábil"
          className="inline-flex flex-wrap rounded-lg bg-[#F1F3F9] dark:bg-[#0A1526] p-1"
        >
          {(
            [
              { id: 'simples', label: 'Simples Nacional & Fator R' },
              { id: 'atraso', label: 'Guia em Atraso (DARF / DAS)' },
              { id: 'prolabore', label: 'Pró-Labore (INSS + IRRF)' },
            ] as Array<{ id: CalculatorToolId; label: string }>
          ).map((t) => (
            <button
              key={t.id}
              type="button"
              role="tab"
              aria-selected={activeTool === t.id}
              onClick={() => setActiveTool(t.id)}
              className={`px-3 py-1.5 rounded-md text-xs font-bold transition cursor-pointer whitespace-nowrap ${
                activeTool === t.id
                  ? 'bg-[#0B1F40] dark:bg-[#D4A437] text-white dark:text-[#1A1305]'
                  : 'text-[#4B5A73] dark:text-[#B3BFD3] hover:text-[#0B1F40] dark:hover:text-white'
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>
      </div>

      {/* 1. Simples Nacional */}
      {activeTool === 'simples' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
          <div className="lg:col-span-5 rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-white dark:bg-[#111F36] p-5 space-y-3">
            <h4 className="text-xs font-extrabold text-[#0B1F40] dark:text-[#F1F3F8]">
              Parâmetros do Simples Nacional
            </h4>

            <div>
              <label
                htmlFor="calc-simples-anexo"
                className="block text-xs font-semibold text-[#4B5A73] dark:text-[#B3BFD3] mb-1"
              >
                Anexo de atividade
              </label>
              <select
                id="calc-simples-anexo"
                value={anexo}
                onChange={(e) => setAnexo(e.target.value as SimplesAnexoId)}
                className="w-full rounded-lg border border-[#D4DCE8] dark:border-[#2A3D5E] bg-[#F8FAFD] dark:bg-[#0C182B] px-3 py-2 text-xs text-[#0B1F40] dark:text-[#F1F3F8]"
              >
                {(Object.keys(SIMPLES_TABLES) as SimplesAnexoId[]).map((key) => (
                  <option key={key} value={key}>
                    {SIMPLES_TABLES[key].label}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label
                htmlFor="calc-simples-rbt12"
                className="block text-xs font-semibold text-[#4B5A73] dark:text-[#B3BFD3] mb-1"
              >
                Receita Bruta 12 meses — RBT12 (R$)
              </label>
              <input
                id="calc-simples-rbt12"
                type="number"
                min={0}
                step="0.01"
                value={rbt12}
                onChange={(e) => setRbt12(e.target.value)}
                className="w-full rounded-lg border border-[#D4DCE8] dark:border-[#2A3D5E] bg-[#F8FAFD] dark:bg-[#0C182B] px-3 py-2 text-sm font-mono-num tabular-nums text-[#0B1F40] dark:text-[#F1F3F8]"
              />
            </div>

            <div>
              <label
                htmlFor="calc-simples-mes"
                className="block text-xs font-semibold text-[#4B5A73] dark:text-[#B3BFD3] mb-1"
              >
                Faturamento do mês de apuração (R$)
              </label>
              <input
                id="calc-simples-mes"
                type="number"
                min={0}
                step="0.01"
                value={faturamentoMes}
                onChange={(e) => setFaturamentoMes(e.target.value)}
                className="w-full rounded-lg border border-[#D4DCE8] dark:border-[#2A3D5E] bg-[#F8FAFD] dark:bg-[#0C182B] px-3 py-2 text-sm font-mono-num tabular-nums text-[#0B1F40] dark:text-[#F1F3F8]"
              />
            </div>

            {(anexo === 'III' || anexo === 'V') && (
              <div>
                <label
                  htmlFor="calc-simples-folha"
                  className="block text-xs font-semibold text-[#4B5A73] dark:text-[#B3BFD3] mb-1"
                >
                  Folha de salários + Pró-labore 12 meses — Fator R (R$)
                </label>
                <input
                  id="calc-simples-folha"
                  type="number"
                  min={0}
                  step="0.01"
                  value={folha12}
                  onChange={(e) => setFolha12(e.target.value)}
                  className="w-full rounded-lg border border-[#D4DCE8] dark:border-[#2A3D5E] bg-[#F8FAFD] dark:bg-[#0C182B] px-3 py-2 text-sm font-mono-num tabular-nums text-[#0B1F40] dark:text-[#F1F3F8]"
                />
              </div>
            )}
          </div>

          <div className="lg:col-span-7 rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-white dark:bg-[#111F36] p-5 space-y-4">
            <div className="flex flex-wrap items-baseline justify-between gap-2 pb-3 border-b border-[#E8EDF5] dark:border-[#1E2E4A]">
              <div>
                <div className="text-xs font-semibold text-[#5A6A85] dark:text-[#9AA8C0]">
                  DAS Mensal Estimado · Anexo {simplesRes.anexoAplicado} · {simplesRes.faixa}ª Faixa
                </div>
                <div
                  data-testid="simples-das-result"
                  className="text-3xl font-extrabold font-mono-num tabular-nums text-[#0B1F40] dark:text-[#F1F3F8] mt-1"
                >
                  {fmtMoney(simplesRes.dasEstimado)}
                </div>
              </div>
              <div className="text-right">
                <div className="text-xs font-semibold text-[#5A6A85] dark:text-[#9AA8C0]">
                  Alíquota Efetiva
                </div>
                <div
                  data-testid="simples-effective-rate"
                  className="text-2xl font-extrabold font-mono-num tabular-nums text-emerald-700 dark:text-emerald-300"
                >
                  {simplesRes.aliquotaEfetiva.toFixed(2).replace('.', ',')}%
                </div>
              </div>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-4 text-xs">
              <div>
                <div className="text-[#5A6A85] dark:text-[#9AA8C0]">Alíquota Nominal</div>
                <div className="font-mono-num tabular-nums font-bold text-[#0B1F40] dark:text-[#F1F3F8] mt-0.5">
                  {simplesRes.aliquotaNominal.toFixed(2).replace('.', ',')}%
                </div>
              </div>
              <div>
                <div className="text-[#5A6A85] dark:text-[#9AA8C0]">Parcela a Deduzir</div>
                <div className="font-mono-num tabular-nums font-bold text-[#0B1F40] dark:text-[#F1F3F8] mt-0.5">
                  {fmtMoney(simplesRes.parcelaDeduzir)}
                </div>
              </div>
              <div>
                <div className="text-[#5A6A85] dark:text-[#9AA8C0]">Fator R (12m)</div>
                <div className="font-mono-num tabular-nums font-bold text-[#0B1F40] dark:text-[#F1F3F8] mt-0.5">
                  {simplesRes.fatorRPercent !== null
                    ? `${simplesRes.fatorRPercent.toFixed(2).replace('.', ',')}%`
                    : 'N/A'}
                </div>
              </div>
              <div>
                <div className="text-[#5A6A85] dark:text-[#9AA8C0]">Enquadramento</div>
                <div className="font-bold text-[#0B1F40] dark:text-[#F1F3F8] mt-0.5">
                  Anexo {simplesRes.anexoAplicado}
                </div>
              </div>
            </div>

            {simplesRes.fatorRPercent !== null && (
              <div
                className={`rounded-lg border px-3.5 py-2.5 text-xs ${
                  simplesRes.enquadradoFatorR
                    ? 'border-emerald-200 bg-emerald-50/70 text-emerald-900 dark:border-emerald-900 dark:bg-emerald-950/30 dark:text-emerald-200'
                    : 'border-amber-200 bg-amber-50/70 text-amber-900 dark:border-amber-900 dark:bg-amber-950/30 dark:text-amber-200'
                }`}
              >
                {simplesRes.enquadradoFatorR
                  ? `Fator R atingido (${simplesRes.fatorRPercent.toFixed(2).replace('.', ',')}% ≥ 28%): tributação enquadrada no Anexo III com redução de carga tributária.`
                  : `Fator R abaixo de 28% (${simplesRes.fatorRPercent.toFixed(2).replace('.', ',')}%): atividades sujeitas ao Fator R permanecem tributadas no Anexo V.`}
              </div>
            )}

            {simplesRes.excedeTetoSimples && (
              <div className="rounded-lg border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs text-rose-800 dark:border-rose-900 dark:bg-rose-950/30 dark:text-rose-200">
                Atenção: RBT12 acima de R$ 4.800.000,00 excede o teto do Simples Nacional. Avalie
                migração para Lucro Presumido ou Lucro Real.
              </div>
            )}
            {!simplesRes.excedeTetoSimples && simplesRes.excedeSublimiteIcmsIss && (
              <div className="rounded-lg border border-amber-200 bg-amber-50 px-3.5 py-2.5 text-xs text-amber-900 dark:border-amber-900 dark:bg-amber-950/30 dark:text-amber-200">
                Sublimite estadual/municipal ultrapassado (&gt; R$ 3.600.000,00): ICMS e ISS passam
                a ser recolhidos fora do DAS.
              </div>
            )}
          </div>
        </div>
      )}

      {/* 2. Guia em Atraso */}
      {activeTool === 'atraso' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
          <div className="lg:col-span-5 rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-white dark:bg-[#111F36] p-5 space-y-3">
            <h4 className="text-xs font-extrabold text-[#0B1F40] dark:text-[#F1F3F8]">
              Cálculo de Acréscimos Legais (RFB / DARF / DAS)
            </h4>

            <div>
              <label
                htmlFor="calc-late-principal"
                className="block text-xs font-semibold text-[#4B5A73] dark:text-[#B3BFD3] mb-1"
              >
                Valor principal do tributo (R$)
              </label>
              <input
                id="calc-late-principal"
                type="number"
                min={0}
                step="0.01"
                value={principal}
                onChange={(e) => setPrincipal(e.target.value)}
                className="w-full rounded-lg border border-[#D4DCE8] dark:border-[#2A3D5E] bg-[#F8FAFD] dark:bg-[#0C182B] px-3 py-2 text-sm font-mono-num tabular-nums text-[#0B1F40] dark:text-[#F1F3F8]"
              />
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label
                  htmlFor="calc-late-due"
                  className="block text-xs font-semibold text-[#4B5A73] dark:text-[#B3BFD3] mb-1"
                >
                  Data de vencimento
                </label>
                <input
                  id="calc-late-due"
                  type="date"
                  value={vencimentoIso}
                  onChange={(e) => setVencimentoIso(e.target.value)}
                  className="w-full rounded-lg border border-[#D4DCE8] dark:border-[#2A3D5E] bg-[#F8FAFD] dark:bg-[#0C182B] px-3 py-2 text-xs font-mono-num text-[#0B1F40] dark:text-[#F1F3F8]"
                />
              </div>
              <div>
                <label
                  htmlFor="calc-late-pay"
                  className="block text-xs font-semibold text-[#4B5A73] dark:text-[#B3BFD3] mb-1"
                >
                  Data de pagamento
                </label>
                <input
                  id="calc-late-pay"
                  type="date"
                  value={pagamentoIso}
                  onChange={(e) => setPagamentoIso(e.target.value)}
                  className="w-full rounded-lg border border-[#D4DCE8] dark:border-[#2A3D5E] bg-[#F8FAFD] dark:bg-[#0C182B] px-3 py-2 text-xs font-mono-num text-[#0B1F40] dark:text-[#F1F3F8]"
                />
              </div>
            </div>

            <div>
              <label
                htmlFor="calc-late-selic"
                className="block text-xs font-semibold text-[#4B5A73] dark:text-[#B3BFD3] mb-1"
              >
                SELIC acumulada dos meses intermediários (%)
              </label>
              <input
                id="calc-late-selic"
                type="number"
                min={0}
                step="0.01"
                value={selicAcumulada}
                onChange={(e) => setSelicAcumulada(e.target.value)}
                className="w-full rounded-lg border border-[#D4DCE8] dark:border-[#2A3D5E] bg-[#F8FAFD] dark:bg-[#0C182B] px-3 py-2 text-sm font-mono-num tabular-nums text-[#0B1F40] dark:text-[#F1F3F8]"
              />
              <p className="text-[11px] text-[#5A6A85] dark:text-[#9AA8C0] mt-1">
                O sistema soma automaticamente +1,00% referente ao mês do pagamento quando pago em mês
                posterior ao vencimento.
              </p>
            </div>
          </div>

          <div className="lg:col-span-7 rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-white dark:bg-[#111F36] p-5 space-y-4">
            <div className="pb-3 border-b border-[#E8EDF5] dark:border-[#1E2E4A] flex flex-wrap items-baseline justify-between gap-2">
              <div>
                <div className="text-xs font-semibold text-[#5A6A85] dark:text-[#9AA8C0]">
                  Total Atualizado da Guia ({lateGuideRes.diasAtraso} dia(s) de atraso)
                </div>
                <div
                  data-testid="late-guide-total"
                  className="text-3xl font-extrabold font-mono-num tabular-nums text-[#0B1F40] dark:text-[#F1F3F8] mt-1"
                >
                  {fmtMoney(lateGuideRes.totalAtualizado)}
                </div>
              </div>
              <div className="text-xs text-[#5A6A85] dark:text-[#9AA8C0] text-right">
                Multa 0,33%/dia (teto 20%) + Juros SELIC
              </div>
            </div>

            <div className="grid grid-cols-3 gap-4 text-xs">
              <div>
                <div className="text-[#5A6A85] dark:text-[#9AA8C0]">Principal</div>
                <div className="font-mono-num tabular-nums font-bold text-[#0B1F40] dark:text-[#F1F3F8] mt-0.5">
                  {fmtMoney(lateGuideRes.principal)}
                </div>
              </div>
              <div>
                <div className="text-[#5A6A85] dark:text-[#9AA8C0]">
                  Multa ({lateGuideRes.multaPercent.toFixed(2).replace('.', ',')}%)
                </div>
                <div className="font-mono-num tabular-nums font-bold text-amber-700 dark:text-amber-300 mt-0.5">
                  {fmtMoney(lateGuideRes.multaValor)}
                </div>
              </div>
              <div>
                <div className="text-[#5A6A85] dark:text-[#9AA8C0]">
                  Juros ({lateGuideRes.jurosPercent.toFixed(2).replace('.', ',')}%)
                </div>
                <div className="font-mono-num tabular-nums font-bold text-rose-700 dark:text-rose-300 mt-0.5">
                  {fmtMoney(lateGuideRes.jurosValor)}
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* 3. Pró-Labore */}
      {activeTool === 'prolabore' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
          <div className="lg:col-span-5 rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-white dark:bg-[#111F36] p-5 space-y-3">
            <h4 className="text-xs font-extrabold text-[#0B1F40] dark:text-[#F1F3F8]">
              Simulador de Pró-Labore do Sócio
            </h4>

            <div>
              <label
                htmlFor="calc-prolabore-bruto"
                className="block text-xs font-semibold text-[#4B5A73] dark:text-[#B3BFD3] mb-1"
              >
                Valor bruto do Pró-Labore (R$)
              </label>
              <input
                id="calc-prolabore-bruto"
                type="number"
                min={0}
                step="0.01"
                value={proLaboreBruto}
                onChange={(e) => setProLaboreBruto(e.target.value)}
                className="w-full rounded-lg border border-[#D4DCE8] dark:border-[#2A3D5E] bg-[#F8FAFD] dark:bg-[#0C182B] px-3 py-2 text-sm font-mono-num tabular-nums text-[#0B1F40] dark:text-[#F1F3F8]"
              />
            </div>

            <div>
              <label
                htmlFor="calc-prolabore-dep"
                className="block text-xs font-semibold text-[#4B5A73] dark:text-[#B3BFD3] mb-1"
              >
                Dependentes para IRRF
              </label>
              <input
                id="calc-prolabore-dep"
                type="number"
                min={0}
                max={20}
                value={dependentes}
                onChange={(e) => setDependentes(e.target.value)}
                className="w-full rounded-lg border border-[#D4DCE8] dark:border-[#2A3D5E] bg-[#F8FAFD] dark:bg-[#0C182B] px-3 py-2 text-sm font-mono-num tabular-nums text-[#0B1F40] dark:text-[#F1F3F8]"
              />
            </div>

            <label className="flex items-center gap-2 text-xs text-[#0B1F40] dark:text-[#F1F3F8] pt-1 cursor-pointer">
              <input
                type="checkbox"
                checked={incideCpp}
                onChange={(e) => setIncideCpp(e.target.checked)}
                className="rounded border-[#D4DCE8]"
              />
              <span>Incluir 20% INSS Patronal (Lucro Presumido / Real / Anexo IV)</span>
            </label>
          </div>

          <div className="lg:col-span-7 rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-white dark:bg-[#111F36] p-5 space-y-4">
            <div className="pb-3 border-b border-[#E8EDF5] dark:border-[#1E2E4A] flex flex-wrap items-baseline justify-between gap-2">
              <div>
                <div className="text-xs font-semibold text-[#5A6A85] dark:text-[#9AA8C0]">
                  Valor Líquido ao Sócio
                </div>
                <div
                  data-testid="prolabore-net-result"
                  className="text-3xl font-extrabold font-mono-num tabular-nums text-emerald-700 dark:text-emerald-300 mt-1"
                >
                  {fmtMoney(proLaboreRes.liquidoSocio)}
                </div>
              </div>
              <div className="text-right">
                <div className="text-xs font-semibold text-[#5A6A85] dark:text-[#9AA8C0]">
                  Custo Total Empresa
                </div>
                <div className="text-xl font-extrabold font-mono-num tabular-nums text-[#0B1F40] dark:text-[#F1F3F8]">
                  {fmtMoney(proLaboreRes.custoTotalEmpresa)}
                </div>
              </div>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-4 text-xs">
              <div>
                <div className="text-[#5A6A85] dark:text-[#9AA8C0]">INSS Retido (11%)</div>
                <div className="font-mono-num tabular-nums font-bold text-[#0B1F40] dark:text-[#F1F3F8] mt-0.5">
                  {fmtMoney(proLaboreRes.inssRetido)}
                </div>
              </div>
              <div>
                <div className="text-[#5A6A85] dark:text-[#9AA8C0]">
                  IRRF ({proLaboreRes.metodoIrrf === 'simplificado' ? 'Simplificado' : 'Legal'})
                </div>
                <div className="font-mono-num tabular-nums font-bold text-[#0B1F40] dark:text-[#F1F3F8] mt-0.5">
                  {fmtMoney(proLaboreRes.irrfRetido)}
                </div>
              </div>
              <div>
                <div className="text-[#5A6A85] dark:text-[#9AA8C0]">Base IRRF</div>
                <div className="font-mono-num tabular-nums font-bold text-[#0B1F40] dark:text-[#F1F3F8] mt-0.5">
                  {fmtMoney(proLaboreRes.baseIrrf)}
                </div>
              </div>
              <div>
                <div className="text-[#5A6A85] dark:text-[#9AA8C0]">CPP Patronal (20%)</div>
                <div className="font-mono-num tabular-nums font-bold text-[#0B1F40] dark:text-[#F1F3F8] mt-0.5">
                  {fmtMoney(proLaboreRes.cppPatronal)}
                </div>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
