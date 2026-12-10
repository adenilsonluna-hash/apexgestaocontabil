export const AI_TEMPERATURE_MIN = 0;
export const AI_TEMPERATURE_MAX = 1.5;
export const AI_TEMPERATURE_STEP = 0.1;
export const DEFAULT_AI_TEMPERATURE = 0.6;

export const AI_MAX_TOKENS_MIN = 64;
export const AI_MAX_TOKENS_MAX = 2048;
export const AI_MAX_TOKENS_STEP = 32;
export const DEFAULT_AI_MAX_OUTPUT_TOKENS = 320;

export interface CrmAiGenerationParams {
  temperature: number;
  maxOutputTokens: number;
}

export interface CrmAiCreativityProfile {
  id: 'precise' | 'balanced' | 'creative' | 'expressive';
  label: string;
  description: string;
}

export interface CrmAiParamsPreset {
  id: string;
  label: string;
  shortDesc: string;
  temperature: number;
  maxOutputTokens: number;
}

export const AI_PARAMS_PRESETS: CrmAiParamsPreset[] = [
  {
    id: 'preciso_curto',
    label: 'Preciso & Curto',
    shortDesc: 'Respostas diretas e factuais para boletos, guias e protocolos.',
    temperature: 0.2,
    maxOutputTokens: 160,
  },
  {
    id: 'equilibrado',
    label: 'Equilibrado',
    shortDesc: 'Clareza consultiva com naturalidade para WhatsApp.',
    temperature: 0.6,
    maxOutputTokens: 320,
  },
  {
    id: 'criativo_consultivo',
    label: 'Criativo & Detalhado',
    shortDesc: 'Mais fluidez persuasiva para propostas e pré-vendas.',
    temperature: 1.0,
    maxOutputTokens: 640,
  },
];

export function clampAiTemperature(value: unknown): number {
  const num = Number(value);
  if (!Number.isFinite(num)) return DEFAULT_AI_TEMPERATURE;
  const clamped = Math.max(AI_TEMPERATURE_MIN, Math.min(AI_TEMPERATURE_MAX, num));
  return Math.round(clamped * 10) / 10;
}

export function clampAiMaxOutputTokens(value: unknown): number {
  const num = Number(value);
  if (!Number.isFinite(num)) return DEFAULT_AI_MAX_OUTPUT_TOKENS;
  const clamped = Math.max(AI_MAX_TOKENS_MIN, Math.min(AI_MAX_TOKENS_MAX, Math.round(num)));
  return clamped;
}

export function normalizeAiGenerationParams(input?: {
  temperature?: unknown;
  maxOutputTokens?: unknown;
}): CrmAiGenerationParams {
  return {
    temperature: clampAiTemperature(input?.temperature),
    maxOutputTokens: clampAiMaxOutputTokens(input?.maxOutputTokens),
  };
}

export function getCreativityProfile(temperature: number): CrmAiCreativityProfile {
  const t = clampAiTemperature(temperature);
  if (t <= 0.3) {
    return {
      id: 'precise',
      label: 'Preciso e Factual',
      description: 'Baixa variação; prioriza respostas padronizadas e estritamente fiéis à base.',
    };
  }
  if (t <= 0.7) {
    return {
      id: 'balanced',
      label: 'Equilibrado',
      description: 'Combina precisão operacional com linguagem natural de WhatsApp.',
    };
  }
  if (t <= 1.1) {
    return {
      id: 'creative',
      label: 'Criativo e Consultivo',
      description: 'Maior variedade de abordagem, ideal para argumentação comercial e vendas.',
    };
  }
  return {
    id: 'expressive',
    label: 'Alta Criatividade',
    description: 'Máxima liberdade expressiva e formulações originais; revise ofertas sensíveis.',
  };
}

export function estimateWhatsappLengthFromTokens(maxOutputTokens: number): {
  approxWords: number;
  approxChars: number;
  label: string;
} {
  const tokens = clampAiMaxOutputTokens(maxOutputTokens);
  // Portuguese averages ~0.65 words/token (~4.0 chars/token)
  const approxWords = Math.max(25, Math.round(tokens * 0.65));
  const approxChars = Math.max(150, Math.round(tokens * 4));
  const label =
    tokens <= 192
      ? 'Curta (1–2 parágrafos)'
      : tokens <= 480
        ? 'Média (ideal WhatsApp)'
        : tokens <= 1024
          ? 'Detalhada'
          : 'Longa / Completa';
  return { approxWords, approxChars, label };
}

/**
 * Generates an explicit creativity and response-length directive for systemInstruction.
 * Essential for Gemini 4 models (which do not accept sampling parameters like `temperature`
 * and where thinking tokens share `maxOutputTokens`).
 */
export function buildAiParamsDirective(params: CrmAiGenerationParams): string {
  const normalized = normalizeAiGenerationParams(params);
  const profile = getCreativityProfile(normalized.temperature);
  const lengthEst = estimateWhatsappLengthFromTokens(normalized.maxOutputTokens);

  const styleInstruction =
    profile.id === 'precise'
      ? 'Mantenha estilo altamente objetivo, padronizado e estritamente factual, sem improvisos ou floreios.'
      : profile.id === 'balanced'
        ? 'Mantenha equilíbrio entre clareza objetiva e naturalidade cordial adequada ao WhatsApp.'
        : profile.id === 'creative'
          ? 'Adote linguagem criativa, persuasiva e envolvente, usando exemplos ou variações naturais mantendo a veracidade dos dados.'
          : 'Explore formulações altamente criativas, expressivas e cativantes sem inventar preços ou prazos inexistentes.';

  return [
    `Parâmetros de geração configurados pelo gestor: Temperatura ${normalized.temperature.toFixed(1)} (${profile.label}) e limite de ${normalized.maxOutputTokens} tokens.`,
    styleInstruction,
    `Respeite rigorosamente o teto de tamanho: escreva no máximo cerca de ${lengthEst.approxWords} palavras (${lengthEst.label}), finalizando a mensagem de forma completa e sem cortes abruptos.`,
  ].join(' ');
}

/**
 * Returns whether the given Gemini model supports direct sampling config (`temperature` / `maxOutputTokens`)
 * without conflicting with Gemini 4's deprecated-parameter rules or thinking-token budget.
 */
export function supportsDirectSamplingConfig(model: string): boolean {
  const m = String(model || '').trim().toLowerCase();
  if (
    m.startsWith('gemini-4-hydrogen') ||
    m.startsWith('gemini-4-neon') ||
    m.startsWith('gemini-4-argon') ||
    m.startsWith('gemini-4-carbon')
  ) {
    return false;
  }
  return true;
}
