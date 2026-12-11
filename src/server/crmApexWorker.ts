import { GoogleGenAI, ThinkingLevel, Type } from '@google/genai';
import {
  buildAiParamsDirective,
  normalizeAiGenerationParams,
  supportsDirectSamplingConfig,
} from '../utils/crmAiParams.js';

export type CrmCopilotAction = 'summarize' | 'fix_tone' | 'suggest_reply' | 'auto_reply';

export interface CrmCopilotRequest {
  action: CrmCopilotAction;
  contactName: string;
  companyName?: string;
  draftText?: string;
  messages: Array<{
    sender: string;
    senderName: string;
    body: string;
    createdAtIso?: string;
  }>;
  agentPrompt?: string;
  toneOfVoice?: string;
  toneInstructions?: string;
  knowledgeBase?: string;
  ruleGuidance?: string;
  matchedKeywords?: string[];
  model?: string;
  temperature?: number;
  maxOutputTokens?: number;
}

export interface CrmCopilotResponse {
  ok: boolean;
  output: string;
  tokensEstimate: number;
  model: string;
  appliedTemperature: number;
  appliedMaxOutputTokens: number;
}

export interface CrmGeminiChatTurn {
  role: 'user' | 'model';
  text: string;
}

export interface CrmGeminiChatRequest {
  message: string;
  history: CrmGeminiChatTurn[];
  systemInstruction: string;
  model?: string;
}

export interface CrmGeminiChatResponse {
  ok: boolean;
  reply: string;
  tokensEstimate: number;
  model: string;
}

function createServerGeminiClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey || !apiKey.trim()) {
    throw new Error(
      'GEMINI_API_KEY não configurada no ambiente do servidor. Configure a chave em Settings > Secrets para usar os recursos de IA.',
    );
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

const ALLOWED_COPILOT_MODELS = new Set(['gemini-4-hydrogen', 'gemini-3.1-flash-lite']);

async function withTransientRetry<T>(fn: () => Promise<T>): Promise<T> {
  try {
    return await fn();
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    const isTransient =
      /500|502|503|504|INTERNAL|UNAVAILABLE|DEADLINE|timeout|ECONNRESET/i.test(msg);
    if (!isTransient) throw err;
    await new Promise((resolve) => setTimeout(resolve, 750));
    return await fn();
  }
}

export async function runCrmApexCopilot(
  payload: CrmCopilotRequest,
): Promise<CrmCopilotResponse> {
  const ai = createServerGeminiClient();
  const model =
    payload.model && ALLOWED_COPILOT_MODELS.has(payload.model)
      ? payload.model
      : 'gemini-4-hydrogen';

  const aiParams = normalizeAiGenerationParams({
    temperature: payload.temperature,
    maxOutputTokens: payload.maxOutputTokens,
  });

  const transcript = (payload.messages || [])
    .slice(-15)
    .map((m) => `[${m.sender.toUpperCase()} - ${m.senderName}]: ${m.body}`)
    .join('\n');

  const systemInstruction = [
    payload.agentPrompt ||
      'Você é o assistente de atendimento do CRM APEX, especialista em atendimento comercial B2B no Brasil.',
    payload.toneOfVoice ? `Tom de voz configurado: ${payload.toneOfVoice}` : '',
    payload.toneInstructions ? `Diretrizes de tom de voz:\n${payload.toneInstructions}` : '',
    payload.knowledgeBase ? `Documentos e base de conhecimento da empresa:\n${payload.knowledgeBase}` : '',
    payload.ruleGuidance ? `Diretriz da regra de Auto-Responder acionada:\n${payload.ruleGuidance}` : '',
    buildAiParamsDirective(aiParams),
    'Responda sempre em português brasileiro claro, direto e pronto para envio no WhatsApp (sem markdown complexo como asteriscos duplos).',
  ]
    .filter(Boolean)
    .join('\n\n');

  let userPrompt = '';
  if (payload.action === 'summarize') {
    userPrompt = `Resuma a conversa abaixo com ${payload.contactName} (${payload.companyName || 'Lead'}) em 3 pontos objetivos: necessidade, dúvidas e próximo passo.\n\nHistórico:\n${transcript}`;
  } else if (payload.action === 'fix_tone') {
    userPrompt = `Reescreva a mensagem abaixo aplicando o tom de voz configurado para WhatsApp (retorne apenas o texto revisado, sem aspas).\n\nRascunho:\n${payload.draftText || ''}\n\nContexto:\n${transcript}`;
  } else if (payload.action === 'auto_reply') {
    const kwNote =
      Array.isArray(payload.matchedKeywords) && payload.matchedKeywords.length > 0
        ? ` Palavras-chave gatilho detectadas: ${payload.matchedKeywords.join(', ')}.`
        : '';
    userPrompt = `Responda diretamente ao cliente ${payload.contactName} (${payload.companyName || 'Lead'}) usando a persona, o tom de voz e os documentos de conhecimento configurados.${kwNote} Retorne apenas a mensagem pronta para WhatsApp, sem aspas.\n\nHistórico:\n${transcript}`;
  } else {
    userPrompt = `Sugira uma próxima resposta curta e objetiva para enviar no WhatsApp a ${payload.contactName} (${payload.companyName || 'Lead'}). Retorne apenas a mensagem sugerida, sem aspas.\n\nHistórico:\n${transcript}`;
  }

  const directSampling = supportsDirectSamplingConfig(model);
  const config = directSampling
    ? {
        systemInstruction,
        temperature: aiParams.temperature,
        maxOutputTokens: aiParams.maxOutputTokens,
        thinkingConfig: { thinkingLevel: ThinkingLevel.MINIMAL },
      }
    : {
        systemInstruction,
        thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
      };

  const response = await withTransientRetry(() =>
    ai.models.generateContent({
      model,
      contents: userPrompt,
      config,
    }),
  );

  const output = (response.text || '').trim();
  if (!output) {
    throw new Error('O Copiloto IA retornou uma resposta vazia.');
  }

  const usage = response.usageMetadata;
  const tokensEstimate =
    usage?.totalTokenCount && Number.isFinite(usage.totalTokenCount)
      ? usage.totalTokenCount
      : Math.max(120, Math.round((userPrompt.length + output.length) / 3));

  return {
    ok: true,
    output,
    tokensEstimate,
    model,
    appliedTemperature: aiParams.temperature,
    appliedMaxOutputTokens: aiParams.maxOutputTokens,
  };
}

/**
 * Multi-turn Gemini chat backed by `@google/genai` `ai.chats.create`,
 * preserving full conversation history and applying role-based systemInstruction.
 */
export async function runCrmGeminiChat(
  payload: CrmGeminiChatRequest,
): Promise<CrmGeminiChatResponse> {
  const ai = createServerGeminiClient();
  const model =
    payload.model && ALLOWED_COPILOT_MODELS.has(payload.model)
      ? payload.model
      : 'gemini-4-hydrogen';

  const cleanMessage = (payload.message || '').trim();
  if (!cleanMessage) {
    throw new Error('Digite uma mensagem para conversar com o assistente.');
  }

  // Ensure strictly alternating user -> model turns ending on model before sending the new user message
  const filtered = (payload.history || [])
    .slice(-24)
    .filter((turn) => (turn.role === 'user' || turn.role === 'model') && turn.text.trim().length > 0);
  const alternating: Array<{ role: 'user' | 'model'; parts: Array<{ text: string }> }> = [];
  for (const turn of filtered) {
    if (alternating.length === 0 && turn.role !== 'user') continue;
    const prev = alternating[alternating.length - 1];
    if (prev && prev.role === turn.role) {
      prev.parts[0].text = `${prev.parts[0].text}\n${turn.text.trim()}`;
    } else {
      alternating.push({ role: turn.role, parts: [{ text: turn.text.trim() }] });
    }
  }
  if (alternating.length > 0 && alternating[alternating.length - 1].role === 'user') {
    alternating.pop();
  }

  const response = await withTransientRetry(async () => {
    const chat = ai.chats.create({
      model,
      history: alternating,
      config: {
        systemInstruction:
          (payload.systemInstruction || '').trim() ||
          'Você é um assistente especialista do CRM APEX. Responda em português brasileiro de forma clara, objetiva e consultiva.',
        thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
      },
    });
    return await chat.sendMessage({ message: cleanMessage });
  });

  const reply = (response.text || '').trim();
  if (!reply) {
    throw new Error('O assistente retornou uma resposta vazia.');
  }

  const usage = response.usageMetadata;
  const tokensEstimate =
    usage?.totalTokenCount && Number.isFinite(usage.totalTokenCount)
      ? usage.totalTokenCount
      : Math.max(80, Math.round((cleanMessage.length + reply.length) / 3));

  return {
    ok: true,
    reply,
    tokensEstimate,
    model,
  };
}

export interface CrmFlowGenerateAiRequest {
  businessName: string;
  nicheId: string;
  nicheLabel: string;
  subniche?: string;
  routineDescription: string;
  productsOrPrices?: string;
  commercialGoal?: string;
  tonePreference?: string;
}

export interface CrmFlowGenerateAiResponse {
  ok: boolean;
  model: string;
  flow: {
    name: string;
    description: string;
    triggerType: 'qualquer_mensagem' | 'palavras_chave' | 'fora_horario';
    triggerKeywords: string[];
    steps: Array<{
      type:
        | 'mensagem'
        | 'menu_opcoes'
        | 'coleta_dados'
        | 'condicao'
        | 'midia'
        | 'temporizador'
        | 'resposta_ia'
        | 'acao_crm'
        | 'transferir_humano';
      title: string;
      salesStage?: string;
      message?: string;
      options?: Array<{
        key: string;
        label: string;
        keywords: string[];
        replyText?: string;
        handoffToHuman?: boolean;
      }>;
      collectFieldKey?: string;
      collectFieldLabel?: string;
      aiPromptGuidance?: string;
      targetStageId?: string;
      dealPriority?: 'alta' | 'media' | 'baixa';
      serviceTag?: string;
      handoffDepartment?: string;
      mediaType?: 'imagem' | 'video' | 'audio' | 'pdf' | 'catalogo' | 'link';
      mediaCaption?: string;
      mediaFileName?: string;
      delaySeconds?: number;
      waitTimeoutMinutes?: number;
      conditionField?: string;
      conditionOperator?: 'contem' | 'nao_contem' | 'igual' | 'maior_que' | 'preenchido';
      conditionValue?: string;
    }>;
    humanization?: {
      personaName: string;
      toneOfVoice: string;
      languageStyle: string;
      emojiLevel: string;
      messageLength: string;
      commercialApproach: string;
      handoffRules: string;
      handoffKeywords: string[];
    };
    timing?: {
      replyDelaySeconds: number;
      betweenMessagesSeconds: number;
      waitResponseTimeoutMinutes: number;
      humanEscalationMinutes: number;
      businessHoursStart: string;
      businessHoursEnd: string;
      aiTimingRationale: string;
    };
    knowledgeItems?: Array<{
      category: string;
      title: string;
      content: string;
      priceText?: string;
      turnaroundText?: string;
    }>;
    followUps?: Array<{
      trigger: 'sem_resposta' | 'orcamento_pendente' | 'abandono_compra';
      delayMinutes: number;
      maxAttempts: number;
      message: string;
    }>;
  };
}

export async function generateFlowWithGemini(
  payload: CrmFlowGenerateAiRequest,
): Promise<CrmFlowGenerateAiResponse> {
  const ai = createServerGeminiClient();
  const model = 'gemini-4-hydrogen';

  const systemInstruction = [
    'Você é um estrategista sênior de vendas consultivas no WhatsApp e arquiteto de fluxos de conversão para negócios brasileiros.',
    'Crie um fluxo prático, humanizado, estratégico e completo com 6 a 8 etapas cobrindo: acolhimento, menu ou qualificação de necessidades, envio de catálogo/mídia ou oferta, tratamento de objeções/IA, ação no Funil Kanban e encaminhamento humano para fechamento.',
    'Use variáveis válidas como {{primeiro_nome}} e {{empresa}} nas mensagens.',
    'NUNCA invente preços ou prazos específicos se o usuário não informou — quando não informado, use linguagem transparente indicando que o orçamento exato será passado após a coleta dos dados.',
    'Retorne estritamente JSON válido seguindo o schema solicitado, em português brasileiro.',
  ].join('\n');

  const userPrompt = [
    `Empresa: ${payload.businessName || 'Minha Empresa'}`,
    `Nicho: ${payload.nicheLabel} (${payload.nicheId})`,
    payload.subniche ? `Subnicho: ${payload.subniche}` : '',
    payload.commercialGoal ? `Objetivo principal: ${payload.commercialGoal}` : '',
    payload.tonePreference ? `Preferência de tom: ${payload.tonePreference}` : '',
    `Descrição da rotina e atendimento do negócio:\n${payload.routineDescription}`,
    payload.productsOrPrices
      ? `Produtos, serviços, preços e prazos reais informados:\n${payload.productsOrPrices}`
      : 'Produtos/preços: não informados detalhadamente (não invente valores).',
  ]
    .filter(Boolean)
    .join('\n\n');

  const response = await withTransientRetry(() =>
    ai.models.generateContent({
      model,
      contents: userPrompt,
      config: {
        systemInstruction,
        thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
        responseMimeType: 'application/json',
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            name: { type: Type.STRING },
            description: { type: Type.STRING },
            triggerType: { type: Type.STRING },
            triggerKeywords: { type: Type.ARRAY, items: { type: Type.STRING } },
            steps: {
              type: Type.ARRAY,
              items: {
                type: Type.OBJECT,
                properties: {
                  type: { type: Type.STRING },
                  title: { type: Type.STRING },
                  salesStage: { type: Type.STRING },
                  message: { type: Type.STRING },
                  options: {
                    type: Type.ARRAY,
                    items: {
                      type: Type.OBJECT,
                      properties: {
                        key: { type: Type.STRING },
                        label: { type: Type.STRING },
                        keywords: { type: Type.ARRAY, items: { type: Type.STRING } },
                        replyText: { type: Type.STRING },
                        handoffToHuman: { type: Type.BOOLEAN },
                      },
                      required: ['key', 'label', 'keywords'],
                    },
                  },
                  collectFieldKey: { type: Type.STRING },
                  collectFieldLabel: { type: Type.STRING },
                  aiPromptGuidance: { type: Type.STRING },
                  targetStageId: { type: Type.STRING },
                  dealPriority: { type: Type.STRING },
                  serviceTag: { type: Type.STRING },
                  handoffDepartment: { type: Type.STRING },
                  mediaType: { type: Type.STRING },
                  mediaCaption: { type: Type.STRING },
                  mediaFileName: { type: Type.STRING },
                  delaySeconds: { type: Type.NUMBER },
                  waitTimeoutMinutes: { type: Type.NUMBER },
                  conditionField: { type: Type.STRING },
                  conditionOperator: { type: Type.STRING },
                  conditionValue: { type: Type.STRING },
                },
                required: ['type', 'title'],
              },
            },
            humanization: {
              type: Type.OBJECT,
              properties: {
                personaName: { type: Type.STRING },
                toneOfVoice: { type: Type.STRING },
                languageStyle: { type: Type.STRING },
                emojiLevel: { type: Type.STRING },
                messageLength: { type: Type.STRING },
                commercialApproach: { type: Type.STRING },
                handoffRules: { type: Type.STRING },
                handoffKeywords: { type: Type.ARRAY, items: { type: Type.STRING } },
              },
              required: ['personaName', 'toneOfVoice', 'commercialApproach'],
            },
            timing: {
              type: Type.OBJECT,
              properties: {
                replyDelaySeconds: { type: Type.NUMBER },
                betweenMessagesSeconds: { type: Type.NUMBER },
                waitResponseTimeoutMinutes: { type: Type.NUMBER },
                humanEscalationMinutes: { type: Type.NUMBER },
                businessHoursStart: { type: Type.STRING },
                businessHoursEnd: { type: Type.STRING },
                aiTimingRationale: { type: Type.STRING },
              },
            },
            knowledgeItems: {
              type: Type.ARRAY,
              items: {
                type: Type.OBJECT,
                properties: {
                  category: { type: Type.STRING },
                  title: { type: Type.STRING },
                  content: { type: Type.STRING },
                  priceText: { type: Type.STRING },
                  turnaroundText: { type: Type.STRING },
                },
                required: ['category', 'title', 'content'],
              },
            },
            followUps: {
              type: Type.ARRAY,
              items: {
                type: Type.OBJECT,
                properties: {
                  trigger: { type: Type.STRING },
                  delayMinutes: { type: Type.NUMBER },
                  maxAttempts: { type: Type.NUMBER },
                  message: { type: Type.STRING },
                },
                required: ['trigger', 'delayMinutes', 'maxAttempts', 'message'],
              },
            },
          },
          required: ['name', 'description', 'triggerType', 'triggerKeywords', 'steps'],
        },
      },
    }),
  );

  const rawText = (response.text || '').trim();
  if (!rawText) {
    throw new Error('A IA não retornou a estrutura do fluxo. Tente detalhar um pouco mais o negócio.');
  }

  let parsed: CrmFlowGenerateAiResponse['flow'];
  try {
    parsed = JSON.parse(rawText) as CrmFlowGenerateAiResponse['flow'];
  } catch {
    throw new Error('A resposta estruturada da IA veio incompleta. Tente gerar novamente.');
  }

  if (!parsed || !Array.isArray(parsed.steps) || parsed.steps.length === 0) {
    throw new Error('A IA não gerou etapas válidas para o fluxo.');
  }

  return {
    ok: true,
    model,
    flow: parsed,
  };
}

export interface CrmFlowOptimizeAiRequest {
  businessName: string;
  nicheLabel: string;
  subniche?: string;
  flowSummaryJson: string;
}

export interface CrmFlowOptimizeAiResponse {
  ok: boolean;
  model: string;
  score: number;
  summary: string;
  suggestions: Array<{
    id: string;
    severity: 'alta' | 'media' | 'baixa';
    category: 'conversao' | 'abandono' | 'humanizacao' | 'tempo' | 'conhecimento';
    title: string;
    description: string;
    impactLabel: string;
    recommendedAction: string;
  }>;
}

export async function optimizeFlowWithGemini(
  payload: CrmFlowOptimizeAiRequest,
): Promise<CrmFlowOptimizeAiResponse> {
  const ai = createServerGeminiClient();
  const model = 'gemini-4-hydrogen';

  const systemInstruction =
    'Você é um auditor especialista em conversão de vendas no WhatsApp. Analise o fluxo fornecido, identifique gargalos de abandono, falhas de qualificação, oportunidades de humanização, objeções não tratadas e melhorias de follow-up. Seja objetivo, específico e prático em português brasileiro.';

  const userPrompt = [
    `Empresa: ${payload.businessName}`,
    `Nicho: ${payload.nicheLabel}${payload.subniche ? ` · ${payload.subniche}` : ''}`,
    `Estrutura atual do fluxo:\n${payload.flowSummaryJson}`,
  ].join('\n\n');

  const response = await withTransientRetry(() =>
    ai.models.generateContent({
      model,
      contents: userPrompt,
      config: {
        systemInstruction,
        thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
        responseMimeType: 'application/json',
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            score: { type: Type.NUMBER },
            summary: { type: Type.STRING },
            suggestions: {
              type: Type.ARRAY,
              items: {
                type: Type.OBJECT,
                properties: {
                  id: { type: Type.STRING },
                  severity: { type: Type.STRING },
                  category: { type: Type.STRING },
                  title: { type: Type.STRING },
                  description: { type: Type.STRING },
                  impactLabel: { type: Type.STRING },
                  recommendedAction: { type: Type.STRING },
                },
                required: ['id', 'severity', 'category', 'title', 'description', 'impactLabel', 'recommendedAction'],
              },
            },
          },
          required: ['score', 'summary', 'suggestions'],
        },
      },
    }),
  );

  const rawText = (response.text || '').trim();
  if (!rawText) {
    throw new Error('A IA não retornou sugestões de otimização.');
  }

  const parsed = JSON.parse(rawText) as Omit<CrmFlowOptimizeAiResponse, 'ok' | 'model'>;
  return {
    ok: true,
    model,
    score: Math.max(20, Math.min(100, Math.round(parsed.score || 70))),
    summary: parsed.summary || 'Análise concluída.',
    suggestions: Array.isArray(parsed.suggestions) ? parsed.suggestions.slice(0, 6) : [],
  };
}

export interface CrmFlowTimingAiRequest {
  businessName: string;
  nicheLabel: string;
  subniche?: string;
  routineDescription?: string;
}

export interface CrmFlowTimingAiResponse {
  ok: boolean;
  model: string;
  timing: {
    replyDelaySeconds: number;
    betweenMessagesSeconds: number;
    waitResponseTimeoutMinutes: number;
    humanEscalationMinutes: number;
    businessHoursStart: string;
    businessHoursEnd: string;
    rationale: string;
  };
}

export async function suggestFlowTimingWithGemini(
  payload: CrmFlowTimingAiRequest,
): Promise<CrmFlowTimingAiResponse> {
  const ai = createServerGeminiClient();
  const model = 'gemini-4-hydrogen';

  const response = await withTransientRetry(() =>
    ai.models.generateContent({
      model,
      contents: `Sugira tempos humanizados e horários ideais de atendimento no WhatsApp para a empresa "${payload.businessName}", nicho "${payload.nicheLabel}"${payload.subniche ? ` (subnicho: ${payload.subniche})` : ''}.${payload.routineDescription ? `\nRotina: ${payload.routineDescription}` : ''}`,
      config: {
        systemInstruction:
          'Você é um especialista em cadência e SLA de atendimento comercial no WhatsApp. Retorne tempos realistas e humanizados (em segundos para digitação, minutos para espera/escalonamento) em português brasileiro.',
        thinkingConfig: { thinkingLevel: ThinkingLevel.MINIMAL },
        responseMimeType: 'application/json',
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            replyDelaySeconds: { type: Type.NUMBER },
            betweenMessagesSeconds: { type: Type.NUMBER },
            waitResponseTimeoutMinutes: { type: Type.NUMBER },
            humanEscalationMinutes: { type: Type.NUMBER },
            businessHoursStart: { type: Type.STRING },
            businessHoursEnd: { type: Type.STRING },
            rationale: { type: Type.STRING },
          },
          required: [
            'replyDelaySeconds',
            'betweenMessagesSeconds',
            'waitResponseTimeoutMinutes',
            'humanEscalationMinutes',
            'businessHoursStart',
            'businessHoursEnd',
            'rationale',
          ],
        },
      },
    }),
  );

  const rawText = (response.text || '').trim();
  if (!rawText) {
    throw new Error('A IA não retornou recomendação de tempos.');
  }
  const parsed = JSON.parse(rawText) as CrmFlowTimingAiResponse['timing'];
  return {
    ok: true,
    model,
    timing: {
      replyDelaySeconds: Math.max(1, Math.min(30, Math.round(parsed.replyDelaySeconds || 4))),
      betweenMessagesSeconds: Math.max(1, Math.min(15, Math.round(parsed.betweenMessagesSeconds || 3))),
      waitResponseTimeoutMinutes: Math.max(5, Math.min(1440, Math.round(parsed.waitResponseTimeoutMinutes || 30))),
      humanEscalationMinutes: Math.max(2, Math.min(240, Math.round(parsed.humanEscalationMinutes || 15))),
      businessHoursStart: parsed.businessHoursStart || '08:30',
      businessHoursEnd: parsed.businessHoursEnd || '18:00',
      rationale: parsed.rationale || 'Cadência calibrada para resposta rápida e natural.',
    },
  };
}
