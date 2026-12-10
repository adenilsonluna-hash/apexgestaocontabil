import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  BookOpen,
  Bot,
  CheckCircle2,
  Copy,
  FileText,
  Loader2,
  MessageSquare,
  Plus,
  RotateCcw,
  Send,
  SlidersHorizontal,
  Sparkles,
  Trash2,
  Upload,
  Volume2,
  X,
} from 'lucide-react';
import {
  CrmAiAgent,
  CrmAiKnowledgeDocument,
  CrmAiToneOfVoice,
  CrmApexState,
} from '../../types/crmApex';
import {
  buildTestChatCopilotPayload,
  compileAgentKnowledgeContext,
  CrmTestChatMessage,
  getTonePresetMeta,
  TONE_OF_VOICE_PRESETS,
} from '../../utils/crmApexEngine';
import {
  DEFAULT_AI_MAX_OUTPUT_TOKENS,
  DEFAULT_AI_TEMPERATURE,
} from '../../utils/crmAiParams';
import { uid } from '../../utils/format';
import { CrmAiParamsControl } from './CrmAiParamsControl';
import { useConfirmAction } from '../ConfirmDialogContext';

export interface IA_Agent_SettingsProps {
  crmState: CrmApexState;
  onUpdateCrmState: (updater: (prev: CrmApexState) => CrmApexState) => void;
  onNotify: (msg: string, isOk?: boolean) => void;
}

const DOC_CATEGORIES: CrmAiKnowledgeDocument['category'][] = [
  'Planos & Preços',
  'Processos & SLA',
  'FAQ & Objeções',
  'Política Comercial',
  'Manual Técnico',
];

const PERSONA_STARTERS = [
  {
    label: 'Pré-Vendas B2B',
    prompt:
      'Você é um especialista em pré-vendas da empresa. Acolha o lead, identifique regime tributário, faturamento médio mensal, número de colaboradores e principal dor antes de agendar diagnóstico com um consultor.',
  },
  {
    label: 'Consultor Contábil',
    prompt:
      'Atue como consultor contábil e tributário sênior. Esclareça dúvidas sobre Simples Nacional, Fator R, Lucro Presumido, Lucro Real e obrigações acessórias com base exclusiva nos documentos oficiais da empresa.',
  },
  {
    label: 'Suporte & Onboarding',
    prompt:
      'Você é o assistente de onboarding e suporte ao cliente. Oriente passo a passo sobre envio de documentos, certificado digital A1, acesso ao Portal do Cliente e prazos de entrega de guias.',
  },
];

const QUICK_TEST_PROMPTS = [
  'Faturamos R$ 280 mil/mês no Lucro Presumido. Qual plano vocês indicam?',
  'Como funciona a troca de contador e qual o prazo de resposta?',
  'Quero um desconto especial fora da tabela para fechar hoje.',
];

function formatTimeHm(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });
}

export const IA_Agent_Settings: React.FC<IA_Agent_SettingsProps> = ({
  crmState,
  onUpdateCrmState,
  onNotify,
}) => {
  const { confirmDelete } = useConfirmAction();
  const [selectedAgentId, setSelectedAgentId] = useState<string>(
    crmState.aiAgents[0]?.id || '',
  );
  const [newDocOpen, setNewDocOpen] = useState(false);
  const [newDocTitle, setNewDocTitle] = useState('');
  const [newDocCategory, setNewDocCategory] =
    useState<CrmAiKnowledgeDocument['category']>('Planos & Preços');
  const [newDocContent, setNewDocContent] = useState('');
  const [expandedDocId, setExpandedDocId] = useState<string | null>(null);

  // Interactive multi-turn "Chat de Teste" state keyed by agent id
  const [chatByAgent, setChatByAgent] = useState<Record<string, CrmTestChatMessage[]>>({});
  const [testInput, setTestInput] = useState('');
  const [testLoading, setTestLoading] = useState(false);
  const [testError, setTestError] = useState<string | null>(null);

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const chatEndRef = useRef<HTMLDivElement | null>(null);

  const selectedAgent = useMemo(
    () =>
      crmState.aiAgents.find((a) => a.id === selectedAgentId) ||
      crmState.aiAgents[0] ||
      null,
    [crmState.aiAgents, selectedAgentId],
  );

  const currentChatMessages = useMemo(
    () => (selectedAgent ? chatByAgent[selectedAgent.id] || [] : []),
    [chatByAgent, selectedAgent],
  );

  useEffect(() => {
    chatEndRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  }, [currentChatMessages.length, testLoading]);

  const updateSelectedAgent = (patch: Partial<CrmAiAgent>) => {
    if (!selectedAgent) return;
    onUpdateCrmState((prev) => ({
      ...prev,
      aiAgents: prev.aiAgents.map((a) =>
        a.id === selectedAgent.id ? { ...a, ...patch } : a,
      ),
    }));
  };

  const handleCreateAgent = () => {
    const newId = `ai-${uid()}`;
    const newAgent: CrmAiAgent = {
      id: newId,
      name: `Assistente IA #${crmState.aiAgents.length + 1}`,
      specialty: 'Atendimento Automatizado WhatsApp',
      model: 'gemini-4-hydrogen',
      active: true,
      autoQualify: true,
      handoffToHuman: true,
      autoReplyInChat: true,
      responseDelaySeconds: 4,
      temperature: DEFAULT_AI_TEMPERATURE,
      maxOutputTokens: DEFAULT_AI_MAX_OUTPUT_TOKENS,
      toneOfVoice: 'consultivo_executivo',
      toneInstructions:
        'Respostas curtas, cordiais e estruturadas em até 3 parágrafos, com fechamento claro para próximo passo.',
      systemPrompt:
        'Você é o assistente virtual oficial da empresa no WhatsApp Business. Atenda com cordialidade, responda utilizando a base de conhecimento configurada e encaminhe negociações complexas para a equipe humana.',
      knowledgeBase: '',
      knowledgeDocuments: [],
      conversationsToday: 0,
      tokensUsedToday: 0,
    };
    onUpdateCrmState((prev) => ({
      ...prev,
      aiAgents: [...prev.aiAgents, newAgent],
    }));
    setSelectedAgentId(newId);
    setTestError(null);
    onNotify(`Assistente "${newAgent.name}" criado e pronto para configuração.`);
  };

  const handleDuplicateAgent = (agent: CrmAiAgent) => {
    const copyId = `ai-${uid()}`;
    const copy: CrmAiAgent = {
      ...agent,
      id: copyId,
      name: `${agent.name} (Cópia)`,
      active: false,
      conversationsToday: 0,
      tokensUsedToday: 0,
      knowledgeDocuments: (agent.knowledgeDocuments || []).map((d) => ({
        ...d,
        id: `doc-${uid()}`,
      })),
    };
    onUpdateCrmState((prev) => ({
      ...prev,
      aiAgents: [...prev.aiAgents, copy],
    }));
    setSelectedAgentId(copyId);
    onNotify(`Assistente duplicado como "${copy.name}".`);
  };

  const handleDeleteAgent = async (agent: CrmAiAgent) => {
    if (crmState.aiAgents.length <= 1) {
      onNotify('Mantenha pelo menos um assistente virtual configurado no CRM.', false);
      return;
    }
    const ok = await confirmDelete({
      entityLabel: 'assistente virtual de IA',
      itemName: agent.name,
    });
    if (!ok) return;
    const remaining = crmState.aiAgents.filter((a) => a.id !== agent.id);
    onUpdateCrmState((prev) => ({
      ...prev,
      aiAgents: prev.aiAgents.filter((a) => a.id !== agent.id),
    }));
    if (selectedAgent?.id === agent.id) {
      setSelectedAgentId(remaining[0]?.id || '');
    }
    onNotify(`Assistente "${agent.name}" removido.`);
  };

  const handleAddManualDocument = (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedAgent || !newDocTitle.trim() || !newDocContent.trim()) return;
    const doc: CrmAiKnowledgeDocument = {
      id: `doc-${uid()}`,
      title: newDocTitle.trim(),
      category: newDocCategory,
      content: newDocContent.trim(),
      enabled: true,
      updatedAtIso: new Date().toISOString(),
    };
    updateSelectedAgent({
      knowledgeDocuments: [doc, ...(selectedAgent.knowledgeDocuments || [])],
    });
    setNewDocTitle('');
    setNewDocContent('');
    setNewDocOpen(false);
    onNotify(`Documento "${doc.title}" adicionado à base de conhecimento.`);
  };

  const handleUploadKnowledgeFiles = (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = e.target.files;
    if (!files || !files.length || !selectedAgent) return;
    Array.from(files).forEach((file) => {
      const reader = new FileReader();
      reader.onload = () => {
        const rawText = typeof reader.result === 'string' ? reader.result.trim() : '';
        if (!rawText) {
          onNotify(`Arquivo "${file.name}" não contém texto legível.`, false);
          return;
        }
        const doc: CrmAiKnowledgeDocument = {
          id: `doc-${uid()}`,
          title: file.name.replace(/\.[^/.]+$/, '').replace(/[_-]+/g, ' '),
          category: 'Manual Técnico',
          fileName: file.name,
          content: rawText.slice(0, 8000),
          enabled: true,
          updatedAtIso: new Date().toISOString(),
        };
        onUpdateCrmState((prev) => ({
          ...prev,
          aiAgents: prev.aiAgents.map((a) =>
            a.id === selectedAgent.id
              ? { ...a, knowledgeDocuments: [doc, ...(a.knowledgeDocuments || [])] }
              : a,
          ),
        }));
        onNotify(`Documento "${file.name}" importado para a base de conhecimento.`);
      };
      reader.readAsText(file);
    });
    e.target.value = '';
  };

  const handleToggleDocument = (docId: string) => {
    if (!selectedAgent) return;
    updateSelectedAgent({
      knowledgeDocuments: (selectedAgent.knowledgeDocuments || []).map((d) =>
        d.id === docId ? { ...d, enabled: !d.enabled } : d,
      ),
    });
  };

  const handleUpdateDocumentContent = (docId: string, content: string) => {
    if (!selectedAgent) return;
    updateSelectedAgent({
      knowledgeDocuments: (selectedAgent.knowledgeDocuments || []).map((d) =>
        d.id === docId ? { ...d, content, updatedAtIso: new Date().toISOString() } : d,
      ),
    });
  };

  const handleRemoveDocument = async (docId: string) => {
    if (!selectedAgent) return;
    const doc = (selectedAgent.knowledgeDocuments || []).find((d) => d.id === docId);
    const ok = await confirmDelete({
      entityLabel: 'documento da base de conhecimento',
      itemName: doc?.title || 'documento selecionado',
    });
    if (!ok) return;
    updateSelectedAgent({
      knowledgeDocuments: (selectedAgent.knowledgeDocuments || []).filter(
        (d) => d.id !== docId,
      ),
    });
    onNotify('Documento removido da base de conhecimento.');
  };

  const sendTestChatMessage = async (overrideText?: string) => {
    if (!selectedAgent || testLoading) return;
    const body = (overrideText !== undefined ? overrideText : testInput).trim();
    if (!body) return;

    const agentId = selectedAgent.id;
    const toneMeta = getTonePresetMeta(selectedAgent.toneOfVoice);
    const userMessage: CrmTestChatMessage = {
      id: `test-u-${uid()}`,
      sender: 'cliente',
      senderName: 'Você (Teste)',
      body,
      createdAtIso: new Date().toISOString(),
    };

    const prevHistory = chatByAgent[agentId] || [];
    setChatByAgent((prev) => ({
      ...prev,
      [agentId]: [...(prev[agentId] || []), userMessage],
    }));
    if (overrideText === undefined) {
      setTestInput('');
    }
    setTestError(null);
    setTestLoading(true);

    try {
      const requestPayload = buildTestChatCopilotPayload(
        selectedAgent,
        prevHistory,
        userMessage,
      );

      const res = await fetch('/api/crm-apex/copilot', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Requested-With': 'apex-ui',
        },
        body: JSON.stringify(requestPayload),
      });

      const payload = (await res.json()) as {
        ok?: boolean;
        output?: string;
        tokensEstimate?: number;
        model?: string;
        error?: string;
      };

      if (!res.ok || !payload.ok || !payload.output) {
        throw new Error(payload.error || 'Não foi possível gerar a resposta de teste da IA.');
      }

      const tokens = payload.tokensEstimate || 240;
      const aiMessage: CrmTestChatMessage = {
        id: `test-ai-${uid()}`,
        sender: 'ia',
        senderName: selectedAgent.name,
        body: payload.output,
        createdAtIso: new Date().toISOString(),
        toneLabel: toneMeta.label,
        model: payload.model || selectedAgent.model,
        tokensEstimate: tokens,
      };

      setChatByAgent((prev) => ({
        ...prev,
        [agentId]: [...(prev[agentId] || []), aiMessage],
      }));

      onUpdateCrmState((prev) => ({
        ...prev,
        aiAgents: prev.aiAgents.map((a) =>
          a.id === agentId ? { ...a, tokensUsedToday: (a.tokensUsedToday || 0) + tokens } : a,
        ),
      }));
    } catch (err) {
      setTestError(
        err instanceof Error ? err.message : 'Erro ao executar o Chat de Teste do assistente IA.',
      );
    } finally {
      setTestLoading(false);
    }
  };

  const handleTestChatSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    void sendTestChatMessage();
  };

  const handleClearTestChat = () => {
    if (!selectedAgent) return;
    setChatByAgent((prev) => ({
      ...prev,
      [selectedAgent.id]: [],
    }));
    setTestError(null);
  };

  if (!selectedAgent) {
    return (
      <div
        className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111A2E] p-8 text-center space-y-3"
        data-testid="ia-agent-settings"
      >
        <Bot className="h-8 w-8 mx-auto text-teal-600 dark:text-teal-400" />
        <p className="text-sm font-bold text-slate-900 dark:text-slate-100">
          Nenhum assistente virtual configurado ainda.
        </p>
        <button
          type="button"
          onClick={handleCreateAgent}
          className="inline-flex items-center gap-2 rounded-xl bg-teal-600 dark:bg-teal-500 px-4 py-2 text-xs font-extrabold text-white dark:text-slate-950 hover:bg-teal-700 dark:hover:bg-teal-400 transition cursor-pointer"
        >
          <Plus className="h-4 w-4" />
          Criar Primeiro Assistente IA
        </button>
      </div>
    );
  }

  const docs = selectedAgent.knowledgeDocuments || [];
  const activeDocsCount = docs.filter((d) => d.enabled).length;
  const toneValue: CrmAiToneOfVoice = selectedAgent.toneOfVoice || 'consultivo_executivo';
  const activeToneMeta = getTonePresetMeta(toneValue);
  const totalKnowledgeChars = compileAgentKnowledgeContext(selectedAgent).length;

  return (
    <div className="space-y-4" data-testid="ia-agent-settings">
      {/* Barra Superior: Seletor de Assistentes Virtuais */}
      <section className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111A2E] p-3.5">
        <div className="flex flex-wrap items-center justify-between gap-2.5 mb-3">
          <div className="flex items-center gap-2 min-w-0">
            <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-teal-50 dark:bg-teal-500/16 border border-teal-300 dark:border-teal-500/40 text-teal-600 dark:text-teal-400">
              <Bot className="h-4 w-4" />
            </div>
            <div className="min-w-0">
              <h2 className="text-sm font-extrabold text-slate-900 dark:text-slate-100 truncate">
                Assistentes Virtuais ({crmState.aiAgents.length})
              </h2>
              <p className="text-[11px] text-slate-600 dark:text-slate-300 truncate">
                Selecione um agente para ajustar persona, tom de voz, documentos de conhecimento e
                validar no Chat de Teste
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={handleCreateAgent}
            data-testid="ia-create-agent-btn"
            className="inline-flex items-center gap-1.5 rounded-xl bg-teal-600 dark:bg-teal-500 px-3.5 py-2 text-xs font-extrabold text-white dark:text-slate-950 hover:bg-teal-700 dark:hover:bg-teal-400 transition whitespace-nowrap cursor-pointer"
          >
            <Plus className="h-3.5 w-3.5" />
            <span>Novo Assistente</span>
          </button>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-2.5">
          {crmState.aiAgents.map((agent) => {
            const isSelected = agent.id === selectedAgent.id;
            const agentDocs = (agent.knowledgeDocuments || []).filter((d) => d.enabled).length;
            const toneLabel = getTonePresetMeta(agent.toneOfVoice).label;

            return (
              <div
                key={agent.id}
                onClick={() => {
                  setSelectedAgentId(agent.id);
                  setTestError(null);
                }}
                role="button"
                tabIndex={0}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    setSelectedAgentId(agent.id);
                  }
                }}
                data-testid={`ia-agent-card-${agent.id}`}
                className={`rounded-xl border p-3 transition cursor-pointer ${
                  isSelected
                    ? 'border-teal-500 dark:border-teal-400 bg-teal-50/80 dark:bg-[#0D282C]'
                    : 'border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#0B1120] hover:border-[#245356]'
                }`}
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="truncate text-xs font-extrabold text-slate-900 dark:text-slate-100">
                      {agent.name}
                    </div>
                    <div className="truncate text-[11px] text-slate-600 dark:text-slate-300">{agent.specialty}</div>
                  </div>
                  <span
                    className={`shrink-0 rounded-md px-2 py-0.5 text-[10px] font-extrabold uppercase tracking-wider ${
                      agent.active
                        ? 'bg-[#10B981]/18 text-teal-600 dark:text-teal-400 border border-teal-200 dark:border-teal-500/35'
                        : 'bg-teal-50/80 dark:bg-[#0D282C] text-slate-500 dark:text-slate-400 border border-[#1F4749]'
                    }`}
                  >
                    {agent.active ? 'Ativo' : 'Pausado'}
                  </span>
                </div>

                <div className="mt-2 pt-2 border-t border-slate-200 dark:border-slate-800 flex items-center justify-between gap-2 text-[10px] text-slate-600 dark:text-slate-300">
                  <span className="truncate">
                    Tom: <strong className="text-teal-700 dark:text-teal-300">{toneLabel}</strong> · {agentDocs}{' '}
                    doc(s)
                  </span>
                  <div className="flex items-center gap-1 shrink-0">
                    <button
                      type="button"
                      title="Duplicar assistente"
                      aria-label={`Duplicar ${agent.name}`}
                      onClick={(e) => {
                        e.stopPropagation();
                        handleDuplicateAgent(agent);
                      }}
                      className="rounded-md p-1 text-slate-600 dark:text-slate-300 hover:bg-[#102B2D] hover:text-[#ECFDF5] cursor-pointer"
                    >
                      <Copy className="h-3.5 w-3.5" />
                    </button>
                    <button
                      type="button"
                      title="Excluir assistente"
                      aria-label={`Excluir ${agent.name}`}
                      onClick={(e) => {
                        e.stopPropagation();
                        handleDeleteAgent(agent);
                      }}
                      className="rounded-md p-1 text-slate-600 dark:text-slate-300 hover:bg-rose-950/60 hover:text-rose-300 cursor-pointer"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      </section>

      {/* Layout Principal 2 Colunas: Configurações (7/12) + Chat de Teste ao Vivo (5/12) */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-4 items-start">
        {/* Coluna Esquerda (7/12): Persona, Tom de Voz, Conhecimento Base e Regras */}
        <section className="xl:col-span-7 space-y-4">
          {/* Card 1: Persona & Identidade */}
          <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111A2E] overflow-hidden">
            <div className="px-5 py-3.5 border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#0E1729] flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2.5 min-w-0">
                <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-teal-50 dark:bg-teal-500/16 border border-teal-300 dark:border-teal-500/40 text-teal-600 dark:text-teal-400">
                  <SlidersHorizontal className="h-4 w-4" />
                </div>
                <div className="min-w-0">
                  <h3 className="text-sm font-extrabold text-slate-900 dark:text-slate-100 truncate">
                    Persona &amp; Identidade do Assistente
                  </h3>
                  <p className="text-[11px] text-slate-600 dark:text-slate-300 truncate">
                    Defina o papel, limites de atuação e instruções principais do agente
                  </p>
                </div>
              </div>

              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() => {
                    updateSelectedAgent({ active: !selectedAgent.active });
                    onNotify(
                      `Assistente "${selectedAgent.name}" ${
                        selectedAgent.active ? 'pausado' : 'ativado'
                      }.`,
                    );
                  }}
                  data-testid="ia-toggle-active-btn"
                  className={`rounded-lg px-3 py-1.5 text-xs font-extrabold border transition cursor-pointer ${
                    selectedAgent.active
                      ? 'bg-[#10B981]/18 border-teal-300 dark:border-teal-500/45 text-teal-600 dark:text-teal-400'
                      : 'bg-teal-50/80 dark:bg-[#0D282C] border-[#1F4749] text-slate-600 dark:text-slate-300'
                  }`}
                >
                  {selectedAgent.active ? 'Assistente Ativo' : 'Pausado'}
                </button>
                <button
                  type="button"
                  onClick={() =>
                    onNotify(
                      `Configurações de "${selectedAgent.name}" salvas e aplicadas ao chat.`,
                    )
                  }
                  data-testid="ia-save-settings-btn"
                  className="inline-flex items-center gap-1.5 rounded-lg bg-teal-600 dark:bg-teal-500 px-3.5 py-1.5 text-xs font-extrabold text-white dark:text-slate-950 hover:bg-teal-700 dark:hover:bg-teal-400 transition cursor-pointer"
                >
                  <CheckCircle2 className="h-3.5 w-3.5" />
                  <span>Salvar</span>
                </button>
              </div>
            </div>

            <div className="p-4 sm:p-5 space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300">
                  Nome do Assistente
                  <input
                    type="text"
                    value={selectedAgent.name}
                    data-testid="ia-agent-name-input"
                    onChange={(e) => updateSelectedAgent({ name: e.target.value })}
                    className="mt-1 w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0B1120] px-3 py-2 text-xs text-slate-900 dark:text-slate-100 focus:border-teal-500 dark:focus:border-teal-400 focus:outline-none"
                  />
                </label>

                <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300">
                  Especialidade / Função
                  <input
                    type="text"
                    value={selectedAgent.specialty}
                    onChange={(e) => updateSelectedAgent({ specialty: e.target.value })}
                    className="mt-1 w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0B1120] px-3 py-2 text-xs text-slate-900 dark:text-slate-100 focus:border-teal-500 dark:focus:border-teal-400 focus:outline-none"
                  />
                </label>

                <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300">
                  Modelo de IA
                  <select
                    value={selectedAgent.model}
                    onChange={(e) => updateSelectedAgent({ model: e.target.value })}
                    className="mt-1 w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0B1120] px-3 py-2 font-mono-num text-xs text-teal-700 dark:text-teal-300 focus:border-teal-500 dark:focus:border-teal-400 focus:outline-none cursor-pointer"
                  >
                    <option value="gemini-4-hydrogen">gemini-4-hydrogen (Recomendado)</option>
                    <option value="gemini-3.1-flash-lite">
                      gemini-3.1-flash-lite (Ultra-rápido)
                    </option>
                  </select>
                </label>
              </div>

              <div>
                <div className="flex flex-wrap items-center justify-between gap-2 mb-1.5">
                  <label
                    htmlFor="ia-persona-textarea"
                    className="text-xs font-semibold text-slate-600 dark:text-slate-300"
                  >
                    Instruções de Persona (System Prompt)
                  </label>
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="text-[10px] font-semibold text-slate-500 dark:text-slate-400">
                      Modelos rápidos:
                    </span>
                    {PERSONA_STARTERS.map((starter) => (
                      <button
                        key={starter.label}
                        type="button"
                        onClick={() => updateSelectedAgent({ systemPrompt: starter.prompt })}
                        className="rounded-md border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0B1120] px-2 py-0.5 text-[10px] font-bold text-teal-700 dark:text-teal-300 hover:border-teal-500 dark:hover:border-teal-400 transition cursor-pointer"
                      >
                        {starter.label}
                      </button>
                    ))}
                  </div>
                </div>
                <textarea
                  id="ia-persona-textarea"
                  rows={4}
                  value={selectedAgent.systemPrompt}
                  data-testid="ia-agent-persona-input"
                  onChange={(e) => updateSelectedAgent({ systemPrompt: e.target.value })}
                  placeholder="Descreva quem é o assistente, objetivo comercial, perguntas de triagem e regras de atendimento..."
                  className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0B1120] p-3 text-xs leading-relaxed text-slate-900 dark:text-slate-100 placeholder:text-[#5F8E88] focus:border-teal-500 dark:focus:border-teal-400 focus:outline-none"
                />
                <div className="mt-1 flex items-center justify-between text-[10px] text-slate-500 dark:text-slate-400">
                  <span>Reflete em tempo real no Chat de Teste e no Inbox WhatsApp.</span>
                  <span className="font-mono-num tabular-nums">
                    {selectedAgent.systemPrompt.length} caracteres
                  </span>
                </div>
              </div>
            </div>
          </div>

          {/* Card 2: Tom de Voz & Estilo de Comunicação */}
          <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111A2E] overflow-hidden">
            <div className="px-5 py-3.5 border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#0E1729] flex items-center gap-2.5">
              <Volume2 className="h-4 w-4 text-teal-600 dark:text-teal-400 shrink-0" />
              <div>
                <h3 className="text-sm font-extrabold text-slate-900 dark:text-slate-100">
                  Tom de Voz &amp; Estilo de Comunicação
                </h3>
                <p className="text-[11px] text-slate-600 dark:text-slate-300">
                  Padronize como a IA escreve nas conversas e teste ao lado instantaneamente
                </p>
              </div>
            </div>

            <div className="p-4 sm:p-5 space-y-4">
              <div
                className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-2"
                role="radiogroup"
                aria-label="Selecionar tom de voz do assistente"
              >
                {TONE_OF_VOICE_PRESETS.map((preset) => {
                  const active = toneValue === preset.id;
                  return (
                    <button
                      key={preset.id}
                      type="button"
                      role="radio"
                      aria-checked={active}
                      data-testid={`ia-tone-option-${preset.id}`}
                      onClick={() => updateSelectedAgent({ toneOfVoice: preset.id })}
                      className={`rounded-xl border p-2.5 text-left transition cursor-pointer ${
                        active
                          ? 'border-teal-500 dark:border-teal-400 bg-teal-50/80 dark:bg-[#0D282C]'
                          : 'border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#0B1120] hover:border-[#245356]'
                      }`}
                    >
                      <div
                        className={`text-[11px] font-extrabold ${
                          active ? 'text-teal-700 dark:text-teal-300' : 'text-slate-900 dark:text-slate-100'
                        }`}
                      >
                        {preset.label}
                      </div>
                      <p className="mt-1 text-[10px] leading-snug text-slate-600 dark:text-slate-300">
                        {preset.shortDesc}
                      </p>
                    </button>
                  );
                })}
              </div>

              <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300">
                Diretrizes Complementares de Tom de Voz (saudação, tamanho das mensagens e
                restrições)
                <textarea
                  rows={2}
                  value={selectedAgent.toneInstructions || ''}
                  data-testid="ia-agent-tone-input"
                  onChange={(e) => updateSelectedAgent({ toneInstructions: e.target.value })}
                  placeholder="Ex: Chame o lead pelo primeiro nome, use frases curtas sem jargão excessivo e finalize com convite objetivo."
                  className="mt-1 w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0B1120] p-3 text-xs leading-relaxed text-slate-900 dark:text-slate-100 placeholder:text-[#5F8E88] focus:border-teal-500 dark:focus:border-teal-400 focus:outline-none"
                />
              </label>
            </div>
          </div>

          {/* Card 2.5: Parâmetros de Geração da IA (Temperatura & Tokens Máximos) */}
          <CrmAiParamsControl
            temperature={selectedAgent.temperature}
            maxOutputTokens={selectedAgent.maxOutputTokens}
            model={selectedAgent.model}
            compact
            onChange={(next) =>
              updateSelectedAgent({
                temperature: next.temperature,
                maxOutputTokens: next.maxOutputTokens,
              })
            }
            testIdPrefix="ia-agent-param"
          />

          {/* Card 3: Documentos de Conhecimento (Conhecimento Base) */}
          <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111A2E] overflow-hidden">
            <div className="px-5 py-3.5 border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#0E1729] flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2.5 min-w-0">
                <BookOpen className="h-4 w-4 text-teal-600 dark:text-teal-400 shrink-0" />
                <div className="min-w-0">
                  <h3 className="text-sm font-extrabold text-slate-900 dark:text-slate-100 truncate">
                    Documentos de Conhecimento ({activeDocsCount}/{docs.length} ativos)
                  </h3>
                  <p className="text-[11px] text-slate-600 dark:text-slate-300 truncate">
                    Base institucional (planos, FAQs, políticas e manuais) consultada pela IA
                  </p>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2 shrink-0">
                <input
                  ref={fileInputRef}
                  type="file"
                  accept=".txt,.md,.csv,.json"
                  multiple
                  onChange={handleUploadKnowledgeFiles}
                  className="hidden"
                />
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  data-testid="ia-upload-doc-btn"
                  className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-teal-50/80 dark:bg-[#0D282C] px-3 py-1.5 text-xs font-bold text-teal-900 dark:text-teal-100 hover:border-teal-500 dark:hover:border-teal-400 transition cursor-pointer"
                >
                  <Upload className="h-3.5 w-3.5 text-teal-600 dark:text-teal-400" />
                  <span>Importar (.txt/.md)</span>
                </button>
                <button
                  type="button"
                  onClick={() => setNewDocOpen((v) => !v)}
                  data-testid="ia-add-doc-btn"
                  className="inline-flex items-center gap-1.5 rounded-lg bg-teal-600 dark:bg-teal-500 px-3 py-1.5 text-xs font-extrabold text-white dark:text-slate-950 hover:bg-teal-700 dark:hover:bg-teal-400 transition cursor-pointer"
                >
                  <Plus className="h-3.5 w-3.5" />
                  <span>Novo Documento</span>
                </button>
              </div>
            </div>

            <div className="p-4 sm:p-5 space-y-4">
              {newDocOpen && (
                <form
                  onSubmit={handleAddManualDocument}
                  data-testid="ia-new-doc-form"
                  className="rounded-xl border border-teal-300 dark:border-teal-500/40 bg-teal-50/80 dark:bg-[#0D282C] p-4 space-y-3"
                >
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-extrabold text-teal-700 dark:text-teal-300">
                      Cadastrar Documento de Conhecimento
                    </span>
                    <button
                      type="button"
                      onClick={() => setNewDocOpen(false)}
                      className="text-slate-600 dark:text-slate-300 hover:text-white cursor-pointer"
                    >
                      <X className="h-4 w-4" />
                    </button>
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                    <label className="sm:col-span-2 block text-[11px] font-semibold text-slate-600 dark:text-slate-300">
                      Título do Documento
                      <input
                        type="text"
                        required
                        value={newDocTitle}
                        data-testid="ia-new-doc-title"
                        onChange={(e) => setNewDocTitle(e.target.value)}
                        placeholder="Ex: Política de Onboarding & Prazos Fiscais"
                        className="mt-1 w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#111A2E] px-3 py-2 text-xs text-slate-900 dark:text-slate-100 focus:border-teal-500 dark:focus:border-teal-400 focus:outline-none"
                      />
                    </label>
                    <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-300">
                      Categoria
                      <select
                        value={newDocCategory}
                        onChange={(e) =>
                          setNewDocCategory(e.target.value as CrmAiKnowledgeDocument['category'])
                        }
                        className="mt-1 w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#111A2E] px-3 py-2 text-xs text-slate-900 dark:text-slate-100"
                      >
                        {DOC_CATEGORIES.map((cat) => (
                          <option key={cat} value={cat}>
                            {cat}
                          </option>
                        ))}
                      </select>
                    </label>
                  </div>
                  <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-300">
                    Conteúdo de Referência (fatos, tabela de valores, regras e respostas oficiais)
                    <textarea
                      rows={3}
                      required
                      value={newDocContent}
                      data-testid="ia-new-doc-content"
                      onChange={(e) => setNewDocContent(e.target.value)}
                      placeholder="Cole aqui o texto do documento, tabela de serviços ou perguntas frequentes da empresa..."
                      className="mt-1 w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#111A2E] p-3 text-xs text-slate-900 dark:text-slate-100 focus:border-teal-500 dark:focus:border-teal-400 focus:outline-none"
                    />
                  </label>
                  <div className="flex justify-end gap-2">
                    <button
                      type="button"
                      onClick={() => setNewDocOpen(false)}
                      className="rounded-lg border border-slate-200 dark:border-slate-700 px-3 py-1.5 text-xs font-bold text-slate-600 dark:text-slate-300 hover:text-white cursor-pointer"
                    >
                      Cancelar
                    </button>
                    <button
                      type="submit"
                      data-testid="ia-new-doc-submit"
                      className="rounded-lg bg-teal-600 dark:bg-teal-500 px-4 py-1.5 text-xs font-extrabold text-white dark:text-slate-950 hover:bg-teal-700 dark:hover:bg-teal-400 cursor-pointer"
                    >
                      Adicionar Documento
                    </button>
                  </div>
                </form>
              )}

              {docs.length === 0 ? (
                <div className="rounded-xl border border-dashed border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0B1120] p-5 text-center text-xs text-slate-500 dark:text-slate-400">
                  Nenhum documento anexado a este assistente. Importe um arquivo <code>.txt</code> /{' '}
                  <code>.md</code> ou clique em <strong>Novo Documento</strong>.
                </div>
              ) : (
                <div className="divide-y divide-[#163436] rounded-xl border border-slate-200 dark:border-slate-800 overflow-hidden">
                  {docs.map((doc) => {
                    const isExpanded = expandedDocId === doc.id;
                    return (
                      <div
                        key={doc.id}
                        data-testid={`ia-doc-item-${doc.id}`}
                        className="bg-slate-50 dark:bg-[#0B1120] p-3.5 space-y-2"
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div className="flex items-center gap-2.5 min-w-0">
                            <input
                              type="checkbox"
                              checked={doc.enabled}
                              onChange={() => handleToggleDocument(doc.id)}
                              aria-label={`Ativar documento ${doc.title}`}
                              className="accent-[#10B981] cursor-pointer"
                            />
                            <FileText className="h-4 w-4 text-teal-600 dark:text-teal-400 shrink-0" />
                            <div className="min-w-0">
                              <div className="truncate text-xs font-extrabold text-slate-900 dark:text-slate-100">
                                {doc.title}
                              </div>
                              <div className="flex flex-wrap items-center gap-1.5 text-[10px] text-slate-500 dark:text-slate-400">
                                <span className="font-bold text-teal-700 dark:text-teal-300">{doc.category}</span>
                                {doc.fileName && (
                                  <>
                                    <span>·</span>
                                    <span className="font-mono-num">{doc.fileName}</span>
                                  </>
                                )}
                                <span>·</span>
                                <span className="font-mono-num tabular-nums">
                                  {doc.content.length} chars
                                </span>
                              </div>
                            </div>
                          </div>

                          <div className="flex items-center gap-2 shrink-0">
                            <button
                              type="button"
                              onClick={() => setExpandedDocId(isExpanded ? null : doc.id)}
                              className="rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#111A2E] px-2.5 py-1 text-[11px] font-bold text-teal-900 dark:text-teal-100 hover:border-teal-500 dark:hover:border-teal-400 cursor-pointer"
                            >
                              {isExpanded ? 'Ocultar' : 'Editar'}
                            </button>
                            <button
                              type="button"
                              onClick={() => handleRemoveDocument(doc.id)}
                              title="Remover documento"
                              aria-label={`Remover documento ${doc.title}`}
                              className="rounded-md p-1.5 text-slate-600 dark:text-slate-300 hover:text-rose-300 cursor-pointer"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          </div>
                        </div>

                        {!isExpanded ? (
                          <p className="pl-7 line-clamp-2 text-[11px] leading-relaxed text-slate-600 dark:text-slate-300">
                            {doc.content}
                          </p>
                        ) : (
                          <div className="pl-7 pt-1">
                            <textarea
                              rows={4}
                              value={doc.content}
                              onChange={(e) =>
                                handleUpdateDocumentContent(doc.id, e.target.value)
                              }
                              className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#111A2E] p-2.5 text-xs leading-relaxed text-slate-900 dark:text-slate-100 focus:border-teal-500 dark:focus:border-teal-400 focus:outline-none"
                            />
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}

              <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300">
                Notas Rápidas da Base de Conhecimento (regras gerais sempre injetadas)
                <textarea
                  rows={2}
                  value={selectedAgent.knowledgeBase}
                  onChange={(e) => updateSelectedAgent({ knowledgeBase: e.target.value })}
                  placeholder="Ex: Horário de atendimento 08h–18h, atendimento nacional digital, link de agenda oficial..."
                  className="mt-1 w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0B1120] p-3 text-xs leading-relaxed text-teal-900 dark:text-teal-100 placeholder:text-[#5F8E88] focus:border-teal-500 dark:focus:border-teal-400 focus:outline-none"
                />
              </label>

              <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-600 dark:text-slate-300">
                <span>
                  Contexto compilado enviado à IA:{' '}
                  <strong className="font-mono-num tabular-nums text-teal-700 dark:text-teal-300">
                    {totalKnowledgeChars.toLocaleString('pt-BR')}
                  </strong>{' '}
                  caracteres ({activeDocsCount} documento(s) ativo(s))
                </span>
              </div>
            </div>
          </div>

          {/* Card 4: Automação no Chat */}
          <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111A2E] p-4 sm:p-5 space-y-3">
            <div className="flex items-center gap-2">
              <Sparkles className="h-4 w-4 text-teal-600 dark:text-teal-400" />
              <h3 className="text-sm font-extrabold text-slate-900 dark:text-slate-100">
                Comportamento de Automação no Inbox
              </h3>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 text-xs">
              <label className="flex items-start gap-2.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#0B1120] p-3 cursor-pointer">
                <input
                  type="checkbox"
                  checked={Boolean(selectedAgent.autoReplyInChat)}
                  data-testid="ia-auto-reply-toggle"
                  onChange={(e) =>
                    updateSelectedAgent({ autoReplyInChat: e.target.checked })
                  }
                  className="mt-0.5 accent-[#10B981]"
                />
                <span>
                  <strong className="block text-slate-900 dark:text-slate-100">Automatizar respostas no chat</strong>
                  <span className="text-[11px] text-slate-600 dark:text-slate-300">
                    Habilita auto-resposta no Inbox WhatsApp
                  </span>
                </span>
              </label>

              <label className="flex items-start gap-2.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#0B1120] p-3 cursor-pointer">
                <input
                  type="checkbox"
                  checked={selectedAgent.autoQualify}
                  onChange={(e) => updateSelectedAgent({ autoQualify: e.target.checked })}
                  className="mt-0.5 accent-[#10B981]"
                />
                <span>
                  <strong className="block text-slate-900 dark:text-slate-100">Qualificação automática</strong>
                  <span className="text-[11px] text-slate-600 dark:text-slate-300">
                    Coleta regime, porte e urgência do lead
                  </span>
                </span>
              </label>

              <label className="flex items-start gap-2.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#0B1120] p-3 cursor-pointer">
                <input
                  type="checkbox"
                  checked={selectedAgent.handoffToHuman}
                  onChange={(e) =>
                    updateSelectedAgent({ handoffToHuman: e.target.checked })
                  }
                  className="mt-0.5 accent-[#10B981]"
                />
                <span>
                  <strong className="block text-slate-900 dark:text-slate-100">Transferência para humano</strong>
                  <span className="text-[11px] text-slate-600 dark:text-slate-300">
                    Escala negociações fora da tabela ou temas sensíveis
                  </span>
                </span>
              </label>

              <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#0B1120] p-3 flex flex-col justify-between">
                <div className="flex items-center justify-between text-xs font-bold text-slate-900 dark:text-slate-100">
                  <span>Delay humanizado</span>
                  <span className="font-mono-num tabular-nums text-teal-600 dark:text-teal-400">
                    {selectedAgent.responseDelaySeconds ?? 4}s
                  </span>
                </div>
                <input
                  type="range"
                  min={1}
                  max={15}
                  value={selectedAgent.responseDelaySeconds ?? 4}
                  onChange={(e) =>
                    updateSelectedAgent({ responseDelaySeconds: Number(e.target.value) })
                  }
                  className="mt-2 w-full accent-[#10B981]"
                />
              </div>
            </div>
          </div>
        </section>

        {/* Coluna Direita (5/12, Sticky): ÁREA DE CHAT DE TESTE EM TEMPO REAL */}
        <aside
          className="xl:col-span-5 xl:sticky xl:top-4 rounded-2xl border border-teal-300 dark:border-teal-500/40 bg-white dark:bg-[#111A2E] overflow-hidden flex flex-col h-[680px] shadow-[0_18px_40px_-24px_rgba(0,0,0,0.75)]"
          data-testid="ia-test-chat-area"
          aria-label="Chat de Teste do Assistente IA"
        >
          {/* Header do Chat de Teste */}
          <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 bg-gradient-to-r from-[#0A2E2A] via-[#0C2526] to-[#061120] flex items-center justify-between gap-2">
            <div className="flex items-center gap-2.5 min-w-0">
              <div className="relative flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-teal-50 dark:bg-teal-500/20 border border-teal-300 dark:border-teal-500/50 text-teal-600 dark:text-teal-400">
                <MessageSquare className="h-4 w-4" />
                <span className="absolute -bottom-0.5 -right-0.5 h-2.5 w-2.5 rounded-full bg-teal-600 dark:bg-teal-500 ring-2 ring-[#0A2E2A]" />
              </div>
              <div className="min-w-0">
                <div className="flex items-center gap-1.5">
                  <h3 className="text-sm font-extrabold text-slate-900 dark:text-slate-100 truncate">
                    Chat de Teste
                  </h3>
                  <span className="rounded bg-teal-50 dark:bg-teal-500/20 border border-teal-300 dark:border-teal-500/40 px-1.5 py-0.5 text-[9px] font-extrabold uppercase tracking-wider text-teal-700 dark:text-teal-300">
                    Prévia IA
                  </span>
                </div>
                <p className="text-[11px] text-slate-600 dark:text-slate-300 truncate">
                  Testando <strong className="text-teal-900 dark:text-teal-100">{selectedAgent.name}</strong>
                </p>
              </div>
            </div>

            <button
              type="button"
              onClick={handleClearTestChat}
              disabled={currentChatMessages.length === 0 && !testError}
              data-testid="ia-test-chat-clear-btn"
              title="Reiniciar conversa de teste"
              className="inline-flex items-center gap-1 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0B1120] px-2.5 py-1.5 text-[11px] font-bold text-slate-600 dark:text-slate-300 hover:border-teal-500 dark:hover:border-teal-400 hover:text-[#ECFDF5] disabled:opacity-40 transition cursor-pointer shrink-0"
            >
              <RotateCcw className="h-3 w-3" />
              <span>Limpar</span>
            </button>
          </div>

          {/* Faixa de Configurações Aplicadas em Tempo Real */}
          <div
            className="px-4 py-2 border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#0B1120] flex flex-wrap items-center gap-1.5 text-[10px]"
            data-testid="ia-test-chat-config-bar"
          >
            <span className="inline-flex items-center gap-1 rounded-md bg-teal-50 dark:bg-teal-500/16 border border-teal-200 dark:border-teal-500/35 px-2 py-0.5 font-bold text-teal-700 dark:text-teal-300">
              <Volume2 className="h-2.5 w-2.5" />
              Tom: {activeToneMeta.label}
            </span>
            <span className="inline-flex items-center gap-1 rounded-md bg-teal-50/80 dark:bg-[#0D282C] border border-slate-200 dark:border-slate-700 px-2 py-0.5 font-bold text-slate-600 dark:text-slate-300">
              <BookOpen className="h-2.5 w-2.5 text-teal-600 dark:text-teal-400" />
              {activeDocsCount} doc(s) ativos
            </span>
            <span className="inline-flex items-center gap-1 rounded-md bg-teal-50/80 dark:bg-[#0D282C] border border-slate-200 dark:border-slate-700 px-2 py-0.5 font-mono-num font-bold text-slate-600 dark:text-slate-300">
              {selectedAgent.model}
            </span>
          </div>

          {/* Thread de Mensagens do Chat de Teste */}
          <div
            className="flex-1 overflow-y-auto p-4 space-y-3 bg-slate-50 dark:bg-[#0B1120]"
            data-testid="ia-test-chat-messages"
          >
            {/* Card introdutório explicando o uso de persona + tom de voz */}
            <div className="mx-auto max-w-[94%] rounded-xl border border-slate-200 dark:border-slate-800 bg-teal-50/80 dark:bg-[#0D282C] px-3.5 py-2.5 text-[11px] leading-relaxed text-slate-600 dark:text-slate-300 text-center">
              <span className="font-bold text-teal-700 dark:text-teal-300">Demonstração em tempo real:</span> cada
              mensagem enviada abaixo utiliza imediatamente a{' '}
              <strong className="text-slate-900 dark:text-slate-100">persona</strong>, o tom{' '}
              <strong className="text-slate-900 dark:text-slate-100">{activeToneMeta.label}</strong> e os{' '}
              <strong className="text-slate-900 dark:text-slate-100">{activeDocsCount} documento(s)</strong> ativos ao
              lado.
            </div>

            {currentChatMessages.length === 0 && (
              <div className="pt-2 space-y-2">
                <div className="text-[10px] font-extrabold uppercase tracking-wider text-slate-500 dark:text-slate-400 px-1">
                  Sugestões rápidas para testar agora
                </div>
                <div className="space-y-1.5">
                  {QUICK_TEST_PROMPTS.map((prompt, idx) => (
                    <button
                      key={prompt}
                      type="button"
                      disabled={testLoading}
                      data-testid={`ia-test-quick-prompt-${idx}`}
                      onClick={() => void sendTestChatMessage(prompt)}
                      className="w-full text-left rounded-xl border border-[#1A3F42] bg-white dark:bg-[#111A2E] px-3 py-2 text-[11px] font-medium text-teal-900 dark:text-teal-100 hover:border-teal-500 dark:hover:border-teal-400 hover:bg-[#103031] transition cursor-pointer"
                    >
                      “{prompt}”
                    </button>
                  ))}
                </div>
              </div>
            )}

            {currentChatMessages.map((msg) => {
              const isClient = msg.sender === 'cliente';
              return (
                <div
                  key={msg.id}
                  data-testid={`ia-test-msg-${msg.sender}`}
                  className={`flex flex-col ${isClient ? 'items-end' : 'items-start'}`}
                >
                  <div
                    className={`max-w-[88%] rounded-2xl px-3.5 py-2.5 text-xs leading-relaxed ${
                      isClient
                        ? 'bg-teal-50/80 dark:bg-[#0D282C] border border-teal-300 dark:border-teal-500/45 text-slate-900 dark:text-slate-100 rounded-tr-sm'
                        : 'bg-teal-50/80 dark:bg-[#0D282C] border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-slate-100 rounded-tl-sm'
                    }`}
                  >
                    <div className="mb-1 flex items-center justify-between gap-3 text-[10px] font-bold opacity-80">
                      <span className="inline-flex items-center gap-1">
                        {!isClient && <Bot className="h-3 w-3 text-teal-600 dark:text-teal-400" />}
                        {msg.senderName}
                      </span>
                      <span className="font-mono-num">{formatTimeHm(msg.createdAtIso)}</span>
                    </div>
                    <p className="whitespace-pre-wrap">{msg.body}</p>
                    {!isClient && msg.toneLabel && (
                      <div className="mt-2 pt-1.5 border-t border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2 text-[9px] text-slate-500 dark:text-slate-400">
                        <span className="text-teal-700 dark:text-teal-300 font-bold">Tom: {msg.toneLabel}</span>
                        {msg.tokensEstimate && (
                          <span className="font-mono-num">~{msg.tokensEstimate} tokens</span>
                        )}
                      </div>
                    )}
                  </div>
                </div>
              );
            })}

            {testLoading && (
              <div className="flex items-start" data-testid="ia-test-chat-typing">
                <div className="inline-flex items-center gap-2 rounded-2xl rounded-tl-sm border border-slate-200 dark:border-slate-700 bg-teal-50/80 dark:bg-[#0D282C] px-3.5 py-2.5 text-xs text-slate-600 dark:text-slate-300">
                  <Loader2 className="h-3.5 w-3.5 animate-spin text-teal-600 dark:text-teal-400" />
                  <span>{selectedAgent.name} está respondendo...</span>
                </div>
              </div>
            )}

            {testError && (
              <div
                data-testid="ia-test-chat-error"
                className="rounded-xl border border-rose-500/40 bg-rose-950/50 px-3.5 py-2.5 text-[11px] text-rose-200 flex items-start justify-between gap-2"
              >
                <span>{testError}</span>
                <button
                  type="button"
                  onClick={() => setTestError(null)}
                  className="text-rose-300 hover:text-white cursor-pointer shrink-0"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              </div>
            )}

            <div ref={chatEndRef} />
          </div>

          {/* Compositor do Chat de Teste */}
          <form
            onSubmit={handleTestChatSubmit}
            className="p-3 border-t border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#0E1729] space-y-2"
          >
            {currentChatMessages.length > 0 && (
              <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5">
                {QUICK_TEST_PROMPTS.map((prompt, idx) => (
                  <button
                    key={prompt}
                    type="button"
                    disabled={testLoading}
                    onClick={() => void sendTestChatMessage(prompt)}
                    className="shrink-0 rounded-md border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#0B1120] px-2 py-1 text-[10px] font-semibold text-slate-600 dark:text-slate-300 hover:border-teal-500 dark:hover:border-teal-400 hover:text-[#6EE7B7] transition cursor-pointer"
                  >
                    Teste #{idx + 1}
                  </button>
                ))}
              </div>
            )}
            <div className="flex items-end gap-2">
              <textarea
                rows={2}
                value={testInput}
                data-testid="ia-test-chat-input"
                onChange={(e) => setTestInput(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && !e.shiftKey) {
                    e.preventDefault();
                    void sendTestChatMessage();
                  }
                }}
                placeholder="Simule uma mensagem de cliente para testar persona e tom de voz..."
                className="flex-1 resize-none rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0B1120] px-3 py-2 text-xs text-slate-900 dark:text-slate-100 placeholder:text-[#5F8E88] focus:border-teal-500 dark:focus:border-teal-400 focus:outline-none"
              />
              <button
                type="submit"
                disabled={testLoading || !testInput.trim()}
                data-testid="ia-test-chat-send-btn"
                className="inline-flex h-10 items-center justify-center gap-1.5 rounded-xl bg-teal-600 dark:bg-teal-500 px-4 text-xs font-extrabold text-white dark:text-slate-950 hover:bg-teal-700 dark:hover:bg-teal-400 disabled:opacity-50 transition cursor-pointer shrink-0"
              >
                {testLoading ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <Send className="h-3.5 w-3.5" />
                )}
                <span>Testar</span>
              </button>
            </div>
          </form>
        </aside>
      </div>
    </div>
  );
};
