import React from 'react';
import { Flame, Hash, RotateCcw, Sliders } from 'lucide-react';
import { CrmAiAgent } from '../../types/crmApex';
import {
  AI_MAX_TOKENS_MAX,
  AI_MAX_TOKENS_MIN,
  AI_MAX_TOKENS_STEP,
  AI_PARAMS_PRESETS,
  AI_TEMPERATURE_MAX,
  AI_TEMPERATURE_MIN,
  AI_TEMPERATURE_STEP,
  clampAiMaxOutputTokens,
  clampAiTemperature,
  DEFAULT_AI_MAX_OUTPUT_TOKENS,
  DEFAULT_AI_TEMPERATURE,
  estimateWhatsappLengthFromTokens,
  getCreativityProfile,
  supportsDirectSamplingConfig,
} from '../../utils/crmAiParams';

export interface CrmAiParamsControlProps {
  temperature?: number;
  maxOutputTokens?: number;
  model?: string;
  agentName?: string;
  agents?: CrmAiAgent[];
  selectedAgentId?: string;
  onSelectAgent?: (agentId: string) => void;
  onChange: (next: { temperature: number; maxOutputTokens: number }) => void;
  title?: string;
  subtitle?: string;
  testIdPrefix?: string;
  compact?: boolean;
}

export const CrmAiParamsControl: React.FC<CrmAiParamsControlProps> = ({
  temperature,
  maxOutputTokens,
  model = 'gemini-4-hydrogen',
  agentName,
  agents,
  selectedAgentId,
  onSelectAgent,
  onChange,
  title = 'Parâmetros da IA (Criatividade & Tokens)',
  subtitle = 'Ajuste fino da temperatura e do limite de tokens para as respostas automáticas no WhatsApp',
  testIdPrefix = 'ai-param',
  compact = false,
}) => {
  const safeTemp = clampAiTemperature(temperature);
  const safeMaxTokens = clampAiMaxOutputTokens(maxOutputTokens);
  const creativity = getCreativityProfile(safeTemp);
  const lengthEst = estimateWhatsappLengthFromTokens(safeMaxTokens);
  const directSampling = supportsDirectSamplingConfig(model);
  const isDefault =
    safeTemp === DEFAULT_AI_TEMPERATURE && safeMaxTokens === DEFAULT_AI_MAX_OUTPUT_TOKENS;

  const handleTemperatureChange = (raw: string | number) => {
    const nextTemp = clampAiTemperature(raw);
    onChange({ temperature: nextTemp, maxOutputTokens: safeMaxTokens });
  };

  const handleMaxTokensChange = (raw: string | number) => {
    const nextTokens = clampAiMaxOutputTokens(raw);
    onChange({ temperature: safeTemp, maxOutputTokens: nextTokens });
  };

  const handleReset = () => {
    onChange({
      temperature: DEFAULT_AI_TEMPERATURE,
      maxOutputTokens: DEFAULT_AI_MAX_OUTPUT_TOKENS,
    });
  };

  return (
    <section
      className="apex-crm-card rounded-2xl overflow-hidden"
      data-testid={`${testIdPrefix}-panel`}
    >
      <div className="px-5 py-3.5 border-b border-slate-200 dark:border-slate-800 bg-slate-50/90 dark:bg-[#0E1729] flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2.5 min-w-0">
          <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-[#1D4ED8]/30 to-[#10B981]/30 border border-[#38BDF8]/35 text-teal-700 dark:text-teal-300">
            <Sliders className="h-4 w-4" />
          </div>
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <h3 className="text-sm font-extrabold text-slate-900 dark:text-slate-100 truncate">{title}</h3>
              {agentName && (
                <span className="text-[11px] font-semibold text-teal-700 dark:text-teal-300 truncate">
                  · {agentName}
                </span>
              )}
            </div>
            <p className="text-[11px] text-slate-600 dark:text-slate-300 truncate">{subtitle}</p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {agents && agents.length > 1 && onSelectAgent && (
            <select
              aria-label="Selecionar agente de IA para configurar parâmetros"
              value={selectedAgentId || agents[0]?.id || ''}
              onChange={(e) => onSelectAgent(e.target.value)}
              data-testid={`${testIdPrefix}-agent-select`}
              className="rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0B1120] px-2.5 py-1.5 text-xs font-semibold text-slate-900 dark:text-slate-100 focus:border-teal-500 dark:focus:border-teal-400 focus:outline-none cursor-pointer"
            >
              {agents.map((ag) => (
                <option key={ag.id} value={ag.id}>
                  {ag.name}
                </option>
              ))}
            </select>
          )}

          <button
            type="button"
            disabled={isDefault}
            onClick={handleReset}
            data-testid={`${testIdPrefix}-reset-btn`}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0B1120] px-3 py-1.5 text-[11px] font-bold text-slate-600 dark:text-slate-300 hover:border-teal-500 dark:hover:border-teal-400 hover:text-[#ECFDF5] disabled:opacity-45 transition cursor-pointer whitespace-nowrap"
          >
            <RotateCcw className="h-3.5 w-3.5" />
            <span>Restaurar padrão</span>
          </button>
        </div>
      </div>

      <div className="p-4 sm:p-5 space-y-4">
        {/* Perfis Rápidos */}
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
          {AI_PARAMS_PRESETS.map((preset) => {
            const isSelected =
              safeTemp === preset.temperature && safeMaxTokens === preset.maxOutputTokens;
            return (
              <button
                key={preset.id}
                type="button"
                onClick={() =>
                  onChange({
                    temperature: preset.temperature,
                    maxOutputTokens: preset.maxOutputTokens,
                  })
                }
                data-testid={`${testIdPrefix}-preset-${preset.id}`}
                aria-pressed={isSelected}
                className={`rounded-xl border p-3 text-left transition cursor-pointer ${
                  isSelected
                    ? 'border-teal-500 dark:border-teal-400 bg-teal-50/80 dark:bg-[#0D282C]'
                    : 'border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#0B1120] hover:border-[#245356]'
                }`}
              >
                <div className="flex flex-wrap items-center justify-between gap-1.5">
                  <span
                    className={`text-xs font-extrabold ${
                      isSelected ? 'text-teal-700 dark:text-teal-300' : 'text-slate-900 dark:text-slate-100'
                    }`}
                  >
                    {preset.label}
                  </span>
                  <span className="font-mono-num tabular-nums text-[10px] font-bold text-slate-600 dark:text-slate-300 whitespace-nowrap">
                    {preset.temperature.toFixed(1)} · {preset.maxOutputTokens} tok
                  </span>
                </div>
                <p className="mt-1 text-[11px] leading-snug text-slate-600 dark:text-slate-300">{preset.shortDesc}</p>
              </button>
            );
          })}
        </div>

        {/* Sliders de Temperatura & Tokens Máximos */}
        <div className={`grid grid-cols-1 ${compact ? '' : 'md:grid-cols-2'} gap-4`}>
          {/* Temperatura */}
          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#0B1120] p-3.5 space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <label
                htmlFor={`${testIdPrefix}-temp-slider`}
                className="inline-flex items-center gap-1.5 text-xs font-bold text-slate-900 dark:text-slate-100"
              >
                <Flame className="h-3.5 w-3.5 text-teal-600 dark:text-teal-400" />
                <span>Temperatura (Criatividade)</span>
              </label>

              <div className="flex items-center gap-2">
                <span
                  data-testid={`${testIdPrefix}-creativity-label`}
                  className="text-[11px] font-bold text-teal-700 dark:text-teal-300"
                >
                  {creativity.label}
                </span>
                <input
                  type="number"
                  aria-label="Valor numérico da temperatura"
                  min={AI_TEMPERATURE_MIN}
                  max={AI_TEMPERATURE_MAX}
                  step={AI_TEMPERATURE_STEP}
                  value={safeTemp}
                  data-testid={`${testIdPrefix}-temp-input`}
                  onChange={(e) => {
                    if (e.target.value === '') return;
                    handleTemperatureChange(e.target.value);
                  }}
                  className="w-16 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#111A2E] px-2 py-1 text-right font-mono-num tabular-nums text-xs font-extrabold text-slate-900 dark:text-slate-100 focus:border-teal-500 dark:focus:border-teal-400 focus:outline-none"
                />
              </div>
            </div>

            <input
              id={`${testIdPrefix}-temp-slider`}
              type="range"
              min={AI_TEMPERATURE_MIN}
              max={AI_TEMPERATURE_MAX}
              step={AI_TEMPERATURE_STEP}
              value={safeTemp}
              data-testid={`${testIdPrefix}-temp-slider`}
              onChange={(e) => handleTemperatureChange(e.target.value)}
              className="w-full accent-[#10B981] cursor-pointer"
            />

            <div className="flex items-center justify-between text-[10px] font-mono-num tabular-nums text-slate-500 dark:text-slate-400">
              <span>0.0 · Preciso</span>
              <span>0.6 · Equilibrado</span>
              <span>1.5 · Criativo</span>
            </div>

            <p className="text-[11px] leading-relaxed text-slate-600 dark:text-slate-300">{creativity.description}</p>
          </div>

          {/* Tokens Máximos */}
          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#0B1120] p-3.5 space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <label
                htmlFor={`${testIdPrefix}-tokens-slider`}
                className="inline-flex items-center gap-1.5 text-xs font-bold text-slate-900 dark:text-slate-100"
              >
                <Hash className="h-3.5 w-3.5 text-teal-600 dark:text-teal-400" />
                <span>Tokens Máximos</span>
              </label>

              <div className="flex items-center gap-2">
                <span
                  data-testid={`${testIdPrefix}-length-label`}
                  className="text-[11px] font-bold text-teal-700 dark:text-teal-300"
                >
                  {lengthEst.label}
                </span>
                <input
                  type="number"
                  aria-label="Valor numérico de tokens máximos"
                  min={AI_MAX_TOKENS_MIN}
                  max={AI_MAX_TOKENS_MAX}
                  step={AI_MAX_TOKENS_STEP}
                  value={safeMaxTokens}
                  data-testid={`${testIdPrefix}-tokens-input`}
                  onChange={(e) => {
                    if (e.target.value === '') return;
                    handleMaxTokensChange(e.target.value);
                  }}
                  className="w-20 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#111A2E] px-2 py-1 text-right font-mono-num tabular-nums text-xs font-extrabold text-slate-900 dark:text-slate-100 focus:border-teal-500 dark:focus:border-teal-400 focus:outline-none"
                />
              </div>
            </div>

            <input
              id={`${testIdPrefix}-tokens-slider`}
              type="range"
              min={AI_MAX_TOKENS_MIN}
              max={AI_MAX_TOKENS_MAX}
              step={AI_MAX_TOKENS_STEP}
              value={safeMaxTokens}
              data-testid={`${testIdPrefix}-tokens-slider`}
              onChange={(e) => handleMaxTokensChange(e.target.value)}
              className="w-full accent-[#10B981] cursor-pointer"
            />

            <div className="flex items-center justify-between text-[10px] font-mono-num tabular-nums text-slate-500 dark:text-slate-400">
              <span>64 · Curta</span>
              <span>320 · WhatsApp</span>
              <span>2048 · Completa</span>
            </div>

            <p className="text-[11px] leading-relaxed text-slate-600 dark:text-slate-300">
              Limite aproximado de{' '}
              <strong className="font-mono-num tabular-nums text-teal-900 dark:text-teal-100">
                ~{lengthEst.approxWords} palavras
              </strong>{' '}
              por mensagem enviada no WhatsApp.
            </p>
          </div>
        </div>

        {/* Rodapé técnico objetivo */}
        <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-500 dark:text-slate-400 pt-0.5">
          <span>
            Modelo ativo: <strong className="font-mono-num text-teal-700 dark:text-teal-300">{model}</strong> ·{' '}
            {directSampling
              ? 'Amostragem direta + diretriz de estilo aplicadas no motor Gemini'
              : 'Diretriz calibrada de criatividade e tamanho aplicada ao motor Gemini 4'}
          </span>
          <span className="font-mono-num tabular-nums text-slate-600 dark:text-slate-300">
            Temp {safeTemp.toFixed(1)} · Máx {safeMaxTokens} tokens
          </span>
        </div>
      </div>
    </section>
  );
};
