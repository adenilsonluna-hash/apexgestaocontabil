import { FormEvent, useEffect, useMemo, useRef, useState } from 'react';
import { MessageSquare, Search, Send, Trash2 } from 'lucide-react';
import {
  AppState,
  Client,
  ClientChatSenderRole,
  ClientChatTopic,
} from '../types/apex';
import {
  buildClientChatReferences,
  CLIENT_CHAT_TOPIC_LABELS,
  createClientChatMessage,
  getClientChatMessages,
  getClientChatStats,
} from '../utils/clientChat';
import { StatusLabel } from './StatusBadge';
import { useConfirmAction } from './ConfirmDialogContext';

interface ClientChatPanelProps {
  state: AppState;
  client: Client;
  senderRole?: ClientChatSenderRole;
  senderName: string;
  canDelete?: boolean;
  isReadOnly?: boolean;
  onUpdateState?: (updater: (prev: AppState) => AppState, auditAction?: string) => void;
  onNotify: (msg: string, isOk?: boolean) => void;
}

const QUICK_PHRASES = [
  'Favor enviar o documento pendente.',
  'Documento conferido e validado.',
  'Guia emitida e disponível para pagamento.',
];

export function ClientChatPanel({
  state,
  client,
  senderRole = 'contador',
  senderName,
  canDelete = false,
  isReadOnly = false,
  onUpdateState,
  onNotify,
}: ClientChatPanelProps) {
  const { confirmDelete } = useConfirmAction();
  const [topicFilter, setTopicFilter] = useState<'' | ClientChatTopic>('');
  const [search, setSearch] = useState('');
  const [topic, setTopic] = useState<ClientChatTopic>('solicitacao');
  const [refLabel, setRefLabel] = useState('');
  const [text, setText] = useState('');

  const listRef = useRef<HTMLDivElement>(null);

  const clientMessages = useMemo(
    () =>
      getClientChatMessages(
        state.clientMessages || [],
        client.id,
        topicFilter,
        search,
      ),
    [state.clientMessages, client.id, topicFilter, search],
  );

  const stats = useMemo(
    () => getClientChatStats(state.clientMessages || [], client.id),
    [state.clientMessages, client.id],
  );

  const refOptions = useMemo(() => {
    const explicitDocRequests = (state.docRequests || []).filter((r) => r.cli === client.id);
    const pendingPortalUploads = (state.clientUploads || []).filter((u) => u.cli === client.id);
    const clientDocs = (state.d || []).filter((d) => d.cli === client.id);
    const receivedDocs = clientDocs.filter((d) => d.cat === 'doc' && (!d.dir || d.dir === 'r'));
    const guides = clientDocs.filter((d) => d.cat === 'guia');
    return buildClientChatReferences({
      explicitDocRequests,
      receivedDocs,
      pendingPortalUploads,
      guides,
    });
  }, [state.docRequests, state.clientUploads, state.d, client.id]);

  useEffect(() => {
    setRefLabel('');
    setTopicFilter('');
    setSearch('');
  }, [client.id]);

  useEffect(() => {
    if (listRef.current) {
      listRef.current.scrollTop = listRef.current.scrollHeight;
    }
  }, [clientMessages.length, client.id]);

  const handleSelectReference = (val: string) => {
    setRefLabel(val);
    const matched = refOptions.find((o) => o.value === val);
    if (matched) {
      setTopic(matched.topic);
    }
  };

  const handleSend = (e: FormEvent) => {
    e.preventDefault();
    if (isReadOnly || !onUpdateState) {
      onNotify('Modo apenas leitura — envio de mensagem indisponível.');
      return;
    }
    const novo = createClientChatMessage({
      clientId: client.id,
      senderRole,
      senderName,
      topic,
      refLabel,
      text,
    });
    if (!novo) {
      onNotify('Digite uma mensagem antes de enviar.');
      return;
    }
    onUpdateState(
      (prev) => ({
        ...prev,
        clientMessages: [...(prev.clientMessages || []), novo],
      }),
      `Enviou mensagem no chat de ${client.nome} (${CLIENT_CHAT_TOPIC_LABELS[topic]}${refLabel ? ` · ${refLabel}` : ''})`,
    );
    setText('');
    onNotify('Mensagem registrada no histórico do cliente.', true);
  };

  const handleDeleteMessage = async (msgId: string) => {
    if (!onUpdateState) return;
    const msg = (state.clientMessages || []).find((m) => m.id === msgId);
    const confirmed = await confirmDelete({
      entityKind: 'mensagem do histórico',
      entityName: msg?.text ? msg.text.slice(0, 60) : 'mensagem selecionada',
      extraDetail: `Cliente: ${client.nome}.`,
    });
    if (!confirmed) return;
    onUpdateState(
      (prev) => ({
        ...prev,
        clientMessages: (prev.clientMessages || []).filter((m) => m.id !== msgId),
      }),
      `Removeu mensagem do chat de ${client.nome}`,
    );
    onNotify('Mensagem removida.', true);
  };

  return (
    <section
      aria-label={`Chat sobre documentos e solicitações — ${client.nome}`}
      className="rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-white dark:bg-[#111F36] overflow-hidden"
    >
      {/* Header */}
      <div className="px-4 py-3.5 border-b border-[#E0E4EC] dark:border-[#22314D] flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2.5">
          <div className="h-8 w-8 rounded-lg bg-[#0B1F40] text-[#D4A437] dark:bg-[#17263F] flex items-center justify-center shrink-0">
            <MessageSquare className="h-4 w-4" />
          </div>
          <div>
            <h3 className="text-sm font-extrabold text-[#0B1F40] dark:text-[#F1F3F8]">
              Chat rápido — Documentos e solicitações ({stats.total})
            </h3>
            <p className="text-xs text-[#4B5A73] dark:text-[#B3BFD3]">
              Canal direto com {client.nome} para alinhar documentos, guias e solicitações pendentes.
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 print:hidden">
          <select
            aria-label="Filtrar mensagens por assunto"
            value={topicFilter}
            onChange={(e) => setTopicFilter(e.target.value as '' | ClientChatTopic)}
            className="rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-[#F4F6FA] dark:bg-[#0A1424] px-2.5 py-1.5 text-xs font-bold text-[#0B1F40] dark:text-[#F1F3F8]"
          >
            <option value="">Todos os assuntos</option>
            {(Object.keys(CLIENT_CHAT_TOPIC_LABELS) as ClientChatTopic[]).map((tKey) => (
              <option key={tKey} value={tKey}>
                {CLIENT_CHAT_TOPIC_LABELS[tKey]}
              </option>
            ))}
          </select>

          <div className="relative">
            <Search className="h-3.5 w-3.5 text-[#7D8B9F] absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="search"
              aria-label="Buscar no chat do cliente"
              placeholder="Buscar mensagem..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              className="w-44 rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-[#F4F6FA] dark:bg-[#0A1424] pl-8 pr-2.5 py-1.5 text-xs"
            />
          </div>
        </div>
      </div>

      {/* Messages Timeline */}
      <div
        ref={listRef}
        className="p-4 space-y-3 max-h-[340px] overflow-y-auto bg-[#F4F6FA]/50 dark:bg-[#0A1424]/45"
      >
        {clientMessages.length > 0 ? (
          clientMessages.map((msg) => {
            const isMine = msg.senderRole === senderRole;
            const isAccountant = msg.senderRole === 'contador';
            return (
              <div
                key={msg.id}
                className={`flex ${isMine ? 'justify-end' : 'justify-start'}`}
              >
                <div
                  className={`max-w-[85%] sm:max-w-[75%] rounded-2xl px-3.5 py-2.5 border text-sm space-y-1 ${
                    isMine
                      ? 'bg-[#EAF0FA] text-[#0B1F40] border-[#C5D2E8] dark:bg-[#17263F] dark:text-[#F1F3F8] dark:border-[#D4A437]/40'
                      : 'bg-white dark:bg-[#111F36] text-[#0B1F40] dark:text-[#F1F3F8] border-[#E0E4EC] dark:border-[#22314D]'
                  }`}
                >
                  <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
                    <span
                      className={`font-extrabold ${
                        isAccountant
                          ? 'text-[#0B1F40] dark:text-[#D4A437]'
                          : 'text-[#0E7A4F] dark:text-[#4CC38A]'
                      }`}
                    >
                      {msg.senderName} · {isAccountant ? 'Contador' : 'Cliente'}
                    </span>
                    <div className="flex items-center gap-1.5">
                      <span className="font-mono-num text-[#4B5A73] dark:text-[#B3BFD3]">
                        {new Date(msg.createdAt).toLocaleString('pt-BR', {
                          day: '2-digit',
                          month: '2-digit',
                          hour: '2-digit',
                          minute: '2-digit',
                        })}
                      </span>
                      {canDelete && !isReadOnly && onUpdateState && (
                        <button
                          type="button"
                          onClick={() => handleDeleteMessage(msg.id)}
                          aria-label={`Excluir mensagem de ${msg.senderName}`}
                          className="p-0.5 rounded hover:opacity-80 cursor-pointer print:hidden text-[#B03A2E] dark:text-[#F07B6E]"
                        >
                          <Trash2 className="h-3 w-3" />
                        </button>
                      )}
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-1.5">
                    <StatusLabel
                      tone={msg.topic === 'solicitacao' ? 'warning' : msg.topic === 'guia' ? 'success' : 'neutral'}
                      label={CLIENT_CHAT_TOPIC_LABELS[msg.topic]}
                    />
                    {msg.refLabel && (
                      <span className="text-[11px] font-semibold truncate max-w-full text-[#4B5A73] dark:text-[#B3BFD3]">
                        {msg.refLabel}
                      </span>
                    )}
                  </div>

                  <p className="whitespace-pre-wrap leading-relaxed break-words">{msg.text}</p>
                </div>
              </div>
            );
          })
        ) : (
          <div className="py-8 text-center text-xs text-[#4B5A73] dark:text-[#B3BFD3]">
            Nenhuma mensagem encontrada para este filtro. Envie uma mensagem abaixo para iniciar o histórico com {client.nome}.
          </div>
        )}
      </div>

      {/* Composer */}
      {!isReadOnly && (
        <form
          onSubmit={handleSend}
          className="p-4 border-t border-[#E0E4EC] dark:border-[#22314D] space-y-2.5 bg-white dark:bg-[#111F36] print:hidden"
        >
          <div className="flex flex-wrap items-center gap-2">
            <select
              aria-label="Assunto da mensagem"
              value={topic}
              onChange={(e) => setTopic(e.target.value as ClientChatTopic)}
              className="rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-[#F4F6FA] dark:bg-[#0A1424] px-2.5 py-1.5 text-xs font-bold text-[#0B1F40] dark:text-[#F1F3F8]"
            >
              {(Object.keys(CLIENT_CHAT_TOPIC_LABELS) as ClientChatTopic[]).map((tKey) => (
                <option key={tKey} value={tKey}>
                  Assunto: {CLIENT_CHAT_TOPIC_LABELS[tKey]}
                </option>
              ))}
            </select>

            <select
              aria-label="Vincular documento ou solicitação"
              value={refLabel}
              onChange={(e) => handleSelectReference(e.target.value)}
              className="flex-1 min-w-[200px] rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-[#F4F6FA] dark:bg-[#0A1424] px-2.5 py-1.5 text-xs text-[#0B1F40] dark:text-[#F1F3F8]"
            >
              <option value="">Sem vínculo específico (mensagem livre)</option>
              {refOptions.map((opt) => (
                <option key={opt.value} value={opt.value}>
                  {opt.label}
                </option>
              ))}
            </select>
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            {QUICK_PHRASES.map((phrase) => (
              <button
                key={phrase}
                type="button"
                onClick={() => setText((prev) => (prev.trim() ? `${prev.trim()} ${phrase}` : phrase))}
                className="rounded-lg border border-[#E0E4EC] dark:border-[#22314D] bg-[#F4F6FA] dark:bg-[#0D192D] px-2 py-1 text-[11px] font-semibold text-[#4B5A73] dark:text-[#B3BFD3] hover:text-[#0B1F40] dark:hover:text-white transition cursor-pointer"
              >
                + {phrase}
              </button>
            ))}
          </div>

          <div className="flex flex-wrap sm:flex-nowrap items-center gap-2">
            <input
              type="text"
              aria-label="Mensagem rápida para o cliente"
              placeholder="Escreva uma mensagem rápida sobre um documento ou solicitação..."
              value={text}
              onChange={(e) => setText(e.target.value)}
              className="flex-1 min-w-[220px] rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-[#F4F6FA] dark:bg-[#0A1424] px-3.5 py-2 text-sm text-[#0B1F40] dark:text-[#F1F3F8]"
            />
            <button
              type="submit"
              className="inline-flex items-center gap-1.5 rounded-xl bg-[#0B1F40] dark:bg-[#D4A437] text-white dark:text-[#1A1305] px-4 py-2 text-xs font-bold hover:brightness-110 transition cursor-pointer whitespace-nowrap"
            >
              <Send className="h-3.5 w-3.5" />
              Enviar mensagem
            </button>
          </div>
        </form>
      )}
    </section>
  );
}
