import {
  ClientChatMessage,
  ClientChatSenderRole,
  ClientChatTopic,
  ClientDocRequest,
  ClientUploadItem,
  DocumentItem,
} from '../types/apex';
import { uid } from './format';

export const CLIENT_CHAT_TOPIC_LABELS: Record<ClientChatTopic, string> = {
  geral: 'Geral',
  documento: 'Documento',
  solicitacao: 'Solicitação',
  guia: 'Guia / Imposto',
};

export interface ClientChatRefOption {
  value: string;
  label: string;
  topic: ClientChatTopic;
}

export interface ClientChatStats {
  total: number;
  byAccountant: number;
  byClient: number;
  lastMessageAt: number | null;
}

export const getClientChatMessages = (
  messages: ClientChatMessage[],
  clientId: string,
  topicFilter: '' | ClientChatTopic = '',
  search = '',
): ClientChatMessage[] => {
  const query = search.trim().toLowerCase();

  return messages
    .filter((msg) => {
      if (msg.cli !== clientId) return false;
      if (topicFilter && msg.topic !== topicFilter) return false;
      if (query) {
        const hay = `${msg.senderName} ${msg.text} ${msg.refLabel || ''} ${CLIENT_CHAT_TOPIC_LABELS[msg.topic]}`.toLowerCase();
        if (!hay.includes(query)) return false;
      }
      return true;
    })
    .sort((a, b) => a.createdAt - b.createdAt);
};

export const createClientChatMessage = (input: {
  clientId: string;
  senderRole: ClientChatSenderRole;
  senderName: string;
  topic: ClientChatTopic;
  refLabel?: string;
  text: string;
  createdAt?: number;
  modelo?: boolean;
}): ClientChatMessage | null => {
  const cleanText = (input.text || '').trim();
  if (!input.clientId || !cleanText) return null;

  const cleanRef = (input.refLabel || '').trim();
  return {
    id: uid(),
    cli: input.clientId,
    senderRole: input.senderRole,
    senderName: (input.senderName || '').trim() || (input.senderRole === 'contador' ? 'Contador' : 'Cliente'),
    topic: input.topic,
    ...(cleanRef ? { refLabel: cleanRef } : {}),
    text: cleanText,
    createdAt: input.createdAt ?? Date.now(),
    ...(input.modelo ? { modelo: true } : {}),
  };
};

export const buildClientChatReferences = (params: {
  explicitDocRequests: ClientDocRequest[];
  receivedDocs: DocumentItem[];
  pendingPortalUploads: ClientUploadItem[];
  guides?: DocumentItem[];
}): ClientChatRefOption[] => {
  const opts: ClientChatRefOption[] = [];
  const seen = new Set<string>();

  const pushUnique = (topic: ClientChatTopic, rawTitle: string, prefix: string) => {
    const clean = (rawTitle || '').trim();
    if (!clean) return;
    const value = `${prefix}: ${clean}`;
    if (seen.has(value)) return;
    seen.add(value);
    opts.push({ value, label: value, topic });
  };

  params.explicitDocRequests.forEach((req) =>
    pushUnique('solicitacao', req.titulo, 'Solicitação'),
  );
  params.pendingPortalUploads.forEach((up) =>
    pushUnique('documento', up.n, 'Portal'),
  );
  params.receivedDocs.forEach((doc) =>
    pushUnique('documento', doc.nome, 'Documento'),
  );
  (params.guides || []).forEach((g) =>
    pushUnique('guia', g.nome, 'Guia'),
  );

  return opts;
};

export const getClientChatStats = (
  messages: ClientChatMessage[],
  clientId: string,
): ClientChatStats => {
  let total = 0;
  let byAccountant = 0;
  let byClient = 0;
  let lastMessageAt: number | null = null;

  messages.forEach((m) => {
    if (m.cli !== clientId) return;
    total += 1;
    if (m.senderRole === 'contador') byAccountant += 1;
    else byClient += 1;
    if (lastMessageAt === null || m.createdAt > lastMessageAt) {
      lastMessageAt = m.createdAt;
    }
  });

  return { total, byAccountant, byClient, lastMessageAt };
};
