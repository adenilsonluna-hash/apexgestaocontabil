import type {
  CrmContact,
  CrmConversation,
  CrmMessageButton,
  CrmMessageButtonAction,
} from '../types/crmApex.js';

export interface FirstContactButtonPreset {
  id: string;
  name: string;
  description: string;
  suggestedMessage: string;
  buttons: CrmMessageButton[];
}

export interface InteractiveButtonClickResult {
  action: CrmMessageButtonAction;
  clientReplyText?: string;
  markOptOut: boolean;
  openUrl?: string;
  triggerHandoff: boolean;
  toastMessage: string;
}

export const MESSAGE_BUTTON_ACTION_LABELS: Record<CrmMessageButtonAction, string> = {
  entrar_grupo: 'Entrar no Grupo',
  continuar: 'Continuar Atendimento',
  sair: 'Sair / Não receber',
  falar_atendente: 'Falar com Atendente',
  abrir_link: 'Abrir Link / Catálogo',
  custom: 'Resposta Rápida',
};

export const DEFAULT_GROUP_INVITE_URL = 'https://chat.whatsapp.com/GrupoOficialClientes';

export const DEFAULT_FIRST_CONTACT_BUTTON_PRESETS: FirstContactButtonPreset[] = [
  {
    id: 'preset-primeiro-contato-completo',
    name: 'Primeiro Contato Completo',
    description: 'Ideal para quem você nunca enviou mensagem: entrar no grupo, continuar ou sair.',
    suggestedMessage:
      'Olá, {{primeiro_nome}}! Tudo bem? Este é nosso primeiro contato pelo canal oficial. Escolha abaixo como prefere seguir:',
    buttons: [
      {
        id: 'btn-entrar-grupo',
        label: 'Entrar no Grupo',
        action: 'entrar_grupo',
        url: DEFAULT_GROUP_INVITE_URL,
        style: 'primary',
      },
      {
        id: 'btn-continuar',
        label: 'Continuar',
        action: 'continuar',
        replyText: 'Quero continuar o atendimento por aqui.',
        style: 'secondary',
      },
      {
        id: 'btn-sair',
        label: 'Sair',
        action: 'sair',
        replyText: 'Prefiro sair e não receber mais mensagens.',
        style: 'danger',
      },
    ],
  },
  {
    id: 'preset-convite-grupo-vip',
    name: 'Convite para Grupo VIP',
    description: 'Convide novos contatos para a comunidade com opção de atendimento ou saída.',
    suggestedMessage:
      'Olá, {{primeiro_nome}}! Preparamos um grupo exclusivo com novidades, avisos e condições especiais. Gostaria de participar?',
    buttons: [
      {
        id: 'btn-vip-grupo',
        label: 'Entrar no Grupo VIP',
        action: 'entrar_grupo',
        url: DEFAULT_GROUP_INVITE_URL,
        style: 'primary',
      },
      {
        id: 'btn-vip-atendente',
        label: 'Falar com Atendente',
        action: 'falar_atendente',
        replyText: 'Quero falar com um atendente humano.',
        style: 'secondary',
      },
      {
        id: 'btn-vip-sair',
        label: 'Não receber avisos',
        action: 'sair',
        replyText: 'Sair da lista de contatos.',
        style: 'danger',
      },
    ],
  },
  {
    id: 'preset-optin-simples',
    name: 'Confirmação Simples (Continuar / Sair)',
    description: 'Abordagem educada de permissão para primeiro contato comercial.',
    suggestedMessage:
      'Olá, {{primeiro_nome}}! Ainda não conversamos por aqui. Posso te enviar as informações e condições da nossa equipe?',
    buttons: [
      {
        id: 'btn-optin-continuar',
        label: 'Sim, continuar',
        action: 'continuar',
        replyText: 'Sim, pode continuar e enviar as informações.',
        style: 'primary',
      },
      {
        id: 'btn-optin-atendente',
        label: 'Falar com Atendente',
        action: 'falar_atendente',
        replyText: 'Prefiro falar direto com um atendente.',
        style: 'secondary',
      },
      {
        id: 'btn-optin-sair',
        label: 'Sair',
        action: 'sair',
        replyText: 'Sair — não tenho interesse no momento.',
        style: 'danger',
      },
    ],
  },
];

export function isValidSafeHttpUrl(raw?: string): boolean {
  if (!raw || !raw.trim()) return false;
  try {
    const parsed = new URL(raw.trim());
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

export function normalizeMessageButtons(
  buttons?: CrmMessageButton[] | unknown,
  maxButtons = 5,
): CrmMessageButton[] {
  if (!Array.isArray(buttons) || buttons.length === 0) return [];
  const seen = new Set<string>();
  const clean: CrmMessageButton[] = [];

  for (let i = 0; i < buttons.length; i += 1) {
    const raw = (buttons[i] || {}) as Partial<CrmMessageButton>;
    const label = String(raw?.label || '').trim();
    if (!label) continue;

    const action: CrmMessageButtonAction = raw.action || 'custom';
    const baseId = String(raw.id || `btn-${action}-${i + 1}`).trim();
    const id = seen.has(baseId) ? `${baseId}-${i + 1}` : baseId;
    seen.add(id);

    const style: 'primary' | 'secondary' | 'danger' =
      raw.style ||
      (action === 'sair'
        ? 'danger'
        : action === 'entrar_grupo'
          ? 'primary'
          : 'secondary');

    const rawUrl = typeof raw.url === 'string' ? raw.url.trim() : '';
    const safeUrl = isValidSafeHttpUrl(rawUrl) ? rawUrl : undefined;
    const replyText =
      typeof raw.replyText === 'string' && raw.replyText.trim()
        ? raw.replyText.trim()
        : undefined;

    clean.push({
      id,
      label: label.slice(0, 40),
      action,
      url: safeUrl,
      replyText,
      style,
    });

    if (clean.length >= maxButtons) break;
  }

  return clean;
}

export const sanitizeMessageButtons = normalizeMessageButtons;

/**
 * Checks whether the company (humano or ia) has ever sent an outbound message
 * to the specified contact across all CRM conversations.
 */
export function hasContactReceivedOutboundMessage(
  contactId: string | undefined,
  conversations: CrmConversation[] = [],
): boolean {
  if (!contactId) return false;
  for (const conv of conversations) {
    if (conv.contactId !== contactId) continue;
    for (const msg of conv.messages || []) {
      if (msg.sender === 'humano' || msg.sender === 'ia') {
        return true;
      }
    }
  }
  return false;
}

/**
 * Returns contacts that have NEVER received an outbound message from the business.
 * Excludes contacts who opted out via "Sair" unless includeOptedOut is true.
 */
export function filterNeverMessagedContacts(
  contacts: CrmContact[] = [],
  conversations: CrmConversation[] = [],
  includeOptedOut = false,
): CrmContact[] {
  return contacts.filter((contact) => {
    if (!includeOptedOut && contact.optedOut) return false;
    return !hasContactReceivedOutboundMessage(contact.id, conversations);
  });
}

export function countNeverMessagedContacts(
  contacts: CrmContact[] = [],
  conversations: CrmConversation[] = [],
): number {
  return filterNeverMessagedContacts(contacts, conversations, false).length;
}

export function buildFirstContactMessageForRecipient(
  template: string,
  contactName?: string,
): string {
  const firstName = (contactName || 'Cliente').trim().split(/\s+/)[0] || 'Cliente';
  return String(template || '')
    .replace(/\{\{\s*primeiro_nome\s*\}\}/gi, firstName)
    .replace(/\{\{\s*nome\s*\}\}/gi, (contactName || 'Cliente').trim());
}

/**
 * Serializes a message body + interactive buttons into a universally legible
 * WhatsApp text payload (compatible with Baileys, Evolution API, and every
 * WhatsApp mobile/web client) while keeping structured buttons[] in CRM UI.
 */
export function formatMessageWithButtonsForWhatsapp(
  body: string,
  buttons?: CrmMessageButton[],
): string {
  const cleanBody = String(body || '').trim();
  const normalized = normalizeMessageButtons(buttons);
  if (normalized.length === 0) return cleanBody;

  const lines = normalized.map((btn, idx) => {
    const num = idx + 1;
    if ((btn.action === 'entrar_grupo' || btn.action === 'abrir_link') && btn.url) {
      return `[${num}] ${btn.label}: ${btn.url}`;
    }
    return `[${num}] ${btn.label}`;
  });

  const block = `Escolha uma opção abaixo:\n${lines.join('\n')}`;
  return cleanBody ? `${cleanBody}\n\n${block}` : block;
}

/**
 * Resolves the state transition when an interactive button inside a message
 * bubble is clicked (for live preview/simulation or customer interaction logging).
 */
export function resolveInteractiveButtonClick(
  button: CrmMessageButton,
  contactName: string,
): InteractiveButtonClickResult {
  const safeName = contactName || 'Contato';

  if (button.action === 'entrar_grupo') {
    return {
      action: 'entrar_grupo',
      clientReplyText: `Cliquei em "${button.label}" para entrar no grupo.`,
      markOptOut: false,
      openUrl: button.url,
      triggerHandoff: false,
      toastMessage: button.url
        ? `Link do grupo pronto (${button.url}). Ação registrada para ${safeName}.`
        : `Ação "${button.label}" registrada para ${safeName}.`,
    };
  }

  if (button.action === 'abrir_link') {
    return {
      action: 'abrir_link',
      clientReplyText: `Cliquei no link "${button.label}".`,
      markOptOut: false,
      openUrl: button.url,
      triggerHandoff: false,
      toastMessage: button.url
        ? `Link "${button.label}" copiado/registrado (${button.url}).`
        : `Ação "${button.label}" registrada.`,
    };
  }

  if (button.action === 'sair') {
    return {
      action: 'sair',
      clientReplyText: button.replyText || 'Sair — prefiro não receber novas mensagens.',
      markOptOut: true,
      triggerHandoff: false,
      toastMessage: `${safeName} marcou "${button.label}" e foi removido(a) de futuros disparos.`,
    };
  }

  if (button.action === 'falar_atendente') {
    return {
      action: 'falar_atendente',
      clientReplyText: button.replyText || 'Quero falar com um atendente humano.',
      markOptOut: false,
      triggerHandoff: true,
      toastMessage: `${safeName} solicitou atendimento humano via botão "${button.label}".`,
    };
  }

  return {
    action: button.action,
    clientReplyText: button.replyText || `Selecionei "${button.label}".`,
    markOptOut: false,
    triggerHandoff: false,
    toastMessage: `${safeName} escolheu "${button.label}" — conversa pronta para continuar.`,
  };
}
