import { GoogleGenAI, ThinkingLevel, Type } from '@google/genai';
import type {
  VoiceFieldPatch,
  VoiceFormContext,
  VoiceInterpretApiResponse,
  VoiceTurnMemory,
} from '../types/voiceForm.js';

const MODEL_INTERPRET_PRIMARY = 'gemini-4-hydrogen';
const MODEL_INTERPRET_FALLBACK = 'gemini-3.1-flash-lite';
const MODEL_TRANSCRIBE_PRIMARY = 'gemini-3.5-transcribe';

export type VoiceAiErrorCode =
  | 'MISSING_KEY'
  | 'OVERLOADED'
  | 'AUTH_ERROR'
  | 'INVALID_RESPONSE'
  | 'UPSTREAM_ERROR';

export class VoiceAiServiceError extends Error {
  code: VoiceAiErrorCode;
  retryable: boolean;

  constructor(message: string, code: VoiceAiErrorCode, retryable = false) {
    super(message);
    this.name = 'VoiceAiServiceError';
    this.code = code;
    this.retryable = retryable;
  }
}

function isTransientOverloadError(err: unknown): boolean {
  const raw = err instanceof Error ? err.message : String(err || '');
  return /\b(500|502|503|504|429)\b|UNAVAILABLE|RESOURCE_EXHAUSTED|INTERNAL|DEADLINE|high demand|overloaded|timeout|ECONNRESET/i.test(
    raw,
  );
}

function isModelOrVersionRejectedError(err: unknown): boolean {
  const raw = err instanceof Error ? err.message : String(err || '');
  return /\b(400|404)\b|NOT_FOUND|INVALID_ARGUMENT|not supported/i.test(raw);
}

function formatFriendlyGeminiError(err: unknown, phase: 'transcribe' | 'interpret'): VoiceAiServiceError {
  if (err instanceof VoiceAiServiceError) {
    return err;
  }
  const raw = err instanceof Error ? err.message : String(err || '');
  if (/GEMINI_API_KEY/i.test(raw)) {
    return new VoiceAiServiceError(raw, 'MISSING_KEY', false);
  }
  if (isTransientOverloadError(err)) {
    return new VoiceAiServiceError(
      phase === 'transcribe'
        ? 'O serviço de transcrição por IA está com alta demanda momentânea. Aguarde alguns segundos e tente novamente.'
        : 'O serviço de Inteligência Artificial está com alta demanda momentânea (instabilidade temporária da API). Aguarde alguns segundos e clique em "Tentar novamente".',
      'OVERLOADED',
      true,
    );
  }
  if (/\b(401|403)\b|API_KEY_INVALID|PERMISSION_DENIED/i.test(raw)) {
    return new VoiceAiServiceError(
      'A credencial do serviço de IA não foi aceita pelo servidor. Verifique a configuração da chave GEMINI_API_KEY em Settings > Secrets.',
      'AUTH_ERROR',
      false,
    );
  }
  return new VoiceAiServiceError(
    phase === 'transcribe'
      ? 'Não foi possível transcrever o áudio gravado neste momento. Tente gravar novamente ou digite o comando na caixa de transcrição.'
      : 'Não foi possível interpretar o comando de voz neste momento. Revise o texto da transcrição e tente novamente.',
    'UPSTREAM_ERROR',
    true,
  );
}

let cachedAiClient: GoogleGenAI | null = null;
let cachedBetaAiClient: GoogleGenAI | null = null;

function getGeminiClient(useBeta = false): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey) {
    throw new VoiceAiServiceError(
      'GEMINI_API_KEY não configurada no servidor. Verifique Settings > Secrets para ativar a interpretação inteligente por voz.',
      'MISSING_KEY',
      false,
    );
  }
  if (useBeta) {
    if (!cachedBetaAiClient) {
      cachedBetaAiClient = new GoogleGenAI({
        apiKey,
        apiVersion: 'v1beta',
        httpOptions: {
          headers: {
            'User-Agent': 'aistudio-build',
          },
        },
      });
    }
    return cachedBetaAiClient;
  }
  if (!cachedAiClient) {
    cachedAiClient = new GoogleGenAI({
      apiKey,
      httpOptions: {
        headers: {
          'User-Agent': 'aistudio-build',
        },
      },
    });
  }
  return cachedAiClient;
}

export async function transcribeVoiceAudioWithGemini(input: {
  audioBase64: string;
  mimeType: string;
}): Promise<string> {
  const safeMime =
    input.mimeType && input.mimeType.startsWith('audio/')
      ? input.mimeType.split(';')[0]
      : 'audio/webm';

  const promptText =
    'Transcreva fielmente em português do Brasil o áudio falado pelo usuário para preenchimento de formulário empresarial/contábil. Corrija pontuação básica mantendo todos os números, valores, datas, nomes, CPF e CNPJ exatamente como ditados. Retorne somente o texto transcrito, sem prefixos ou explicações. Se o áudio estiver silencioso ou sem fala compreensível, retorne apenas uma string vazia.';

  const attempts: Array<{ model: string; useBeta: boolean; delayMs: number }> = [
    { model: MODEL_TRANSCRIBE_PRIMARY, useBeta: false, delayMs: 0 },
    { model: MODEL_TRANSCRIBE_PRIMARY, useBeta: true, delayMs: 300 },
    { model: MODEL_INTERPRET_PRIMARY, useBeta: false, delayMs: 500 },
    { model: MODEL_INTERPRET_FALLBACK, useBeta: false, delayMs: 800 },
  ];

  let lastError: unknown = null;

  for (let i = 0; i < attempts.length; i += 1) {
    const { model, useBeta, delayMs } = attempts[i];
    if (delayMs > 0) {
      await new Promise((r) => setTimeout(r, delayMs));
    }
    try {
      const ai = getGeminiClient(useBeta);
      const response = await ai.models.generateContent({
        model,
        contents: {
          parts: [
            {
              inlineData: {
                mimeType: safeMime,
                data: input.audioBase64,
              },
            },
            { text: promptText },
          ],
        },
      });

      return (response.text ?? '').trim();
    } catch (err) {
      lastError = err;
      const errSummary = err instanceof Error ? err.message.slice(0, 220) : String(err);
      console.warn(`[voiceFormAiService:transcribe] ${model} (beta=${useBeta}) failed:`, errSummary);
      if (
        !isTransientOverloadError(err) &&
        !isModelOrVersionRejectedError(err)
      ) {
        throw formatFriendlyGeminiError(err, 'transcribe');
      }
    }
  }

  throw formatFriendlyGeminiError(lastError, 'transcribe');
}

export async function interpretVoiceFormCommandWithGemini(input: {
  transcript: string;
  context: VoiceFormContext;
  memory?: VoiceTurnMemory[];
}): Promise<VoiceInterpretApiResponse> {
  const ai = getGeminiClient(false);
  const { transcript, context, memory = [] } = input;

  const compactFields = (context.fields || []).map((f) => ({
    key: f.key,
    label: f.label,
    type: f.type,
    required: Boolean(f.required),
    description: f.description,
    options: f.options?.slice(0, 60).map((o) => ({ value: o.value, label: o.label })),
    entityGroup: f.entityGroup,
    formatHint: f.formatHint,
  }));

  const compactEntities: Record<
    string,
    Array<{ id: string; label: string; doc?: string; phone?: string; email?: string; address?: string }>
  > = {};
  if (context.entities) {
    for (const [group, records] of Object.entries(context.entities)) {
      compactEntities[group] = (records || []).slice(0, 80).map((r) => ({
        id: r.id,
        label: r.label,
        doc: r.doc,
        phone: r.phone,
        email: r.email,
        address: r.address,
      }));
    }
  }

  const recentMemory = memory.slice(-8).map((m) => ({
    role: m.role,
    text: m.text.slice(0, 400),
    updatedFields: m.updatedFields,
  }));

  const systemInstruction = [
    'Você é a IA Central "CRIAR COM VOZ" do sistema APEX Gestão Contábil e Empresarial.',
    'Sua função é interpretar fala natural em português do Brasil e mapear EXCLUSIVAMENTE para os campos do formulário ativo fornecido no contexto JSON.',
    'REGRAS OBRIGATÓRIAS E INEGOCIÁVEIS:',
    '1. NUNCA invente dados cadastrais, CPF, CNPJ, endereços, telefones, e-mails, datas ou valores que não foram falados pelo usuário nem existam na lista "entities".',
    '2. Retorne patches SOMENTE para chaves ("key") que existam em "fields".',
    '3. Se um campo tiver "options" (type "select"), o valor retornado em "value" DEVE ser EXATAMENTE um dos "value" listados em "options". Se não houver opção compatível, não force valor inválido e explique em "clarifications".',
    '4. Se um campo for "entity_ref", procure na lista "entities[entityGroup]" por nome, parte do nome ou CPF/CNPJ. Se encontrar, preencha "matchedEntityId" e "value" com o "id" do registro encontrado; aproveite dados reais desse registro para preencher outros campos correspondentes (como nome, doc, telefone, email, endereço) quando fizer sentido ou quando o usuário pedir (ex: "preencha o endereço com os dados cadastrados do cliente").',
    '5. Suporte comandos parciais e de alteração: use action="set" para definir/alterar um campo, action="append" para acrescentar texto ao valor atual (ex: "acrescente na descrição..."), e action="clear" para limpar um campo (ex: "limpe o campo de observações"). Preserve TODOS os outros campos já preenchidos em "currentValues" simplesmente não retornando patch para eles.',
    '6. Converta valores falados por extenso (ex: "dois mil e quinhentos reais" -> "2500.00"), datas relativas usando "todayIso" (ex: "hoje", "amanhã", "dia 15 de dezembro" -> "YYYY-MM-DD"), horários ("HH:MM") e documentos (apenas dígitos ou formatados).',
    '7. Para campos de texto livre (como descrição, título, histórico, observações), corrija erros naturais de fala e redija com clareza e linguagem profissional sem mudar o sentido pedido pelo usuário.',
    '8. Se o usuário disser "finalize o preenchimento", "pode finalizar", "concluir preenchimento" ou equivalente, marque finalizeRequested=true (mas lembre que o sistema sempre exige conferência manual antes de salvar).',
    '9. Liste em "missingRequired" os campos obrigatórios que continuam vazios após aplicar os patches. Liste em "clarifications" dúvidas objetivas caso algo tenha ficado ambíguo ou incompleto.',
    '10. Escreva "summary" em português do Brasil claro, breve e objetivo (1 a 2 frases) confirmando o que foi preenchido ou alterado.',
  ].join('\n');

  const userPayload = JSON.stringify({
    module: {
      id: context.moduleId,
      title: context.moduleTitle,
      operation: context.operationLabel,
      purpose: context.purpose,
      todayIso: context.todayIso,
      rules: context.rules || [],
    },
    fields: compactFields,
    currentValues: context.currentValues || {},
    entities: compactEntities,
    conversationMemory: recentMemory,
    userSpokenCommand: transcript,
  });

  const responseSchema = {
    type: Type.OBJECT,
    properties: {
      summary: {
        type: Type.STRING,
        description: 'Resumo curto em pt-BR do que foi preenchido ou alterado.',
      },
      patches: {
        type: Type.ARRAY,
        items: {
          type: Type.OBJECT,
          properties: {
            key: { type: Type.STRING },
            action: { type: Type.STRING, description: 'set, append ou clear' },
            value: {
              type: Type.STRING,
              description:
                'Valor normalizado como string (para moeda use 2500.00, para data YYYY-MM-DD, para boolean true/false, para clear deixe vazio).',
            },
            matchedEntityId: {
              type: Type.STRING,
              description: 'ID exato da entidade em entities quando aplicável.',
            },
            confidence: { type: Type.STRING, description: 'high, medium ou low' },
          },
          required: ['key', 'action'],
        },
      },
      clarifications: {
        type: Type.ARRAY,
        items: { type: Type.STRING },
      },
      unrecognizedNotes: {
        type: Type.ARRAY,
        items: { type: Type.STRING },
      },
      finalizeRequested: {
        type: Type.BOOLEAN,
      },
    },
    required: ['summary', 'patches', 'clarifications', 'unrecognizedNotes'],
  };

  const attempts: Array<{ model: string; delayMs: number }> = [
    { model: MODEL_INTERPRET_PRIMARY, delayMs: 0 },
    { model: MODEL_INTERPRET_FALLBACK, delayMs: 450 },
    { model: MODEL_INTERPRET_PRIMARY, delayMs: 900 },
    { model: MODEL_INTERPRET_FALLBACK, delayMs: 1400 },
  ];

  let response: Awaited<ReturnType<typeof ai.models.generateContent>> | null = null;
  let lastError: unknown = null;

  for (let i = 0; i < attempts.length; i += 1) {
    const { model, delayMs } = attempts[i];
    if (delayMs > 0) {
      await new Promise((r) => setTimeout(r, delayMs));
    }
    try {
      response = await ai.models.generateContent({
        model,
        contents: userPayload,
        config: {
          systemInstruction,
          ...(model.startsWith('gemini-4-')
            ? { thinkingConfig: { thinkingLevel: ThinkingLevel.LOW } }
            : {}),
          responseMimeType: 'application/json',
          responseSchema,
        },
      });
      break;
    } catch (err) {
      lastError = err;
      const errSummary = err instanceof Error ? err.message.slice(0, 220) : String(err);
      console.warn(`[voiceFormAiService:interpret] attempt ${i + 1} (${model}) failed:`, errSummary);
      if (!isTransientOverloadError(err) || i === attempts.length - 1) {
        throw formatFriendlyGeminiError(err, 'interpret');
      }
    }
  }

  if (!response) {
    throw formatFriendlyGeminiError(lastError, 'interpret');
  }

  const rawText = (response.text ?? '{}').trim();
  let parsed: {
    summary?: string;
    patches?: Array<{
      key?: string;
      action?: string;
      value?: string;
      matchedEntityId?: string;
      confidence?: string;
    }>;
    clarifications?: string[];
    unrecognizedNotes?: string[];
    finalizeRequested?: boolean;
  };

  try {
    parsed = JSON.parse(rawText);
  } catch {
    throw new VoiceAiServiceError(
      'A IA retornou uma resposta inválida ao interpretar o comando de voz. Tente novamente.',
      'INVALID_RESPONSE',
      true,
    );
  }

  const normalizedPatches: VoiceFieldPatch[] = (parsed.patches || [])
    .filter((p) => typeof p?.key === 'string' && p.key.trim().length > 0)
    .map((p) => {
      const action =
        p.action === 'clear' || p.action === 'append' ? p.action : 'set';
      const confidence =
        p.confidence === 'high' || p.confidence === 'medium' || p.confidence === 'low'
          ? p.confidence
          : 'high';
      return {
        key: p.key!.trim(),
        action,
        value: action === 'clear' ? '' : p.value ?? '',
        matchedEntityId: p.matchedEntityId?.trim() || undefined,
        confidence,
      };
    });

  return {
    ok: true,
    transcript,
    summary:
      parsed.summary?.trim() ||
      (normalizedPatches.length
        ? `${normalizedPatches.length} campo(s) interpretado(s) com sucesso.`
        : 'Nenhuma alteração de campo identificada neste comando.'),
    patches: normalizedPatches,
    missingRequired: [],
    clarifications: (parsed.clarifications || []).filter(Boolean),
    unrecognizedNotes: (parsed.unrecognizedNotes || []).filter(Boolean),
    readyToReview: true,
    finalizeRequested: Boolean(parsed.finalizeRequested),
  };
}
