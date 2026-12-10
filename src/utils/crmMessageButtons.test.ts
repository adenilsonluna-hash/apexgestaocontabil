import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import type { CrmContact, CrmConversation } from '../types/crmApex';
import {
  DEFAULT_FIRST_CONTACT_BUTTON_PRESETS,
  buildFirstContactMessageForRecipient,
  filterNeverMessagedContacts,
  formatMessageWithButtonsForWhatsapp,
  hasContactReceivedOutboundMessage,
  normalizeMessageButtons,
  resolveInteractiveButtonClick,
} from './crmMessageButtons';
import { resolveBroadcastRecipients } from './crmScheduledBroadcasts';

const CONTACTS: CrmContact[] = [
  {
    id: 'ct-messaged',
    name: 'Marina Vasconcelos',
    company: 'TechNova',
    phone: '+55 (11) 99142-8830',
    email: 'marina@technova.com.br',
    avatarInitials: 'MV',
    avatarTone: '#0D9488',
    notes: '',
    createdAtIso: '2026-01-01T10:00:00.000Z',
  },
  {
    id: 'ct-never-empty',
    name: 'Camila Freitas',
    company: 'Vida Plena',
    phone: '+55 (21) 98814-2090',
    email: 'camila@vidaplena.med.br',
    avatarInitials: 'CF',
    avatarTone: '#0284C7',
    notes: '',
    createdAtIso: '2026-01-02T10:00:00.000Z',
  },
  {
    id: 'ct-never-inbound',
    name: 'Lucas Prado',
    company: 'Prado Design',
    phone: '+55 (31) 98765-4321',
    email: 'lucas@prado.com.br',
    avatarInitials: 'LP',
    avatarTone: '#6366F1',
    notes: '',
    createdAtIso: '2026-01-03T10:00:00.000Z',
  },
  {
    id: 'ct-opted-out',
    name: 'Paulo Dias',
    company: 'Dias Comércio',
    phone: '+55 (41) 99111-2233',
    email: 'paulo@dias.com.br',
    avatarInitials: 'PD',
    avatarTone: '#64748B',
    notes: '',
    createdAtIso: '2026-01-04T10:00:00.000Z',
    optedOut: true,
    optedOutAtIso: '2026-01-05T10:00:00.000Z',
  },
];

const CONVERSATIONS: CrmConversation[] = [
  {
    id: 'conv-1',
    contactId: 'ct-messaged',
    status: 'aberta',
    unreadCount: 0,
    lastMessageAtIso: '2026-01-01T10:05:00.000Z',
    messages: [
      {
        id: 'm1',
        conversationId: 'conv-1',
        sender: 'humano',
        senderName: 'Equipe',
        body: 'Olá Marina!',
        createdAtIso: '2026-01-01T10:05:00.000Z',
      },
    ],
  },
  {
    id: 'conv-2',
    contactId: 'ct-never-empty',
    status: 'aberta',
    unreadCount: 0,
    lastMessageAtIso: '2026-01-02T10:00:00.000Z',
    messages: [],
  },
  {
    id: 'conv-3',
    contactId: 'ct-never-inbound',
    status: 'aberta',
    unreadCount: 1,
    lastMessageAtIso: '2026-01-03T10:02:00.000Z',
    messages: [
      {
        id: 'm2',
        conversationId: 'conv-3',
        sender: 'cliente',
        senderName: 'Lucas Prado',
        body: 'Oi, vi o anúncio de vocês!',
        createdAtIso: '2026-01-03T10:02:00.000Z',
      },
    ],
  },
];

describe('crmMessageButtons', () => {
  it('detects whether a contact has received an outbound message', () => {
    assert.equal(hasContactReceivedOutboundMessage('ct-messaged', CONVERSATIONS), true);
    assert.equal(hasContactReceivedOutboundMessage('ct-never-empty', CONVERSATIONS), false);
    assert.equal(hasContactReceivedOutboundMessage('ct-never-inbound', CONVERSATIONS), false);
    assert.equal(hasContactReceivedOutboundMessage('ct-unknown', CONVERSATIONS), false);
  });

  it('filters never-messaged contacts and excludes opted-out contacts by default', () => {
    const filtered = filterNeverMessagedContacts(CONTACTS, CONVERSATIONS);
    assert.deepEqual(
      filtered.map((c) => c.id),
      ['ct-never-empty', 'ct-never-inbound'],
    );

    const withOptOut = filterNeverMessagedContacts(CONTACTS, CONVERSATIONS, true);
    assert.deepEqual(
      withOptOut.map((c) => c.id),
      ['ct-never-empty', 'ct-never-inbound', 'ct-opted-out'],
    );
  });

  it('sanitizes unsafe URLs and normalizes interactive buttons', () => {
    const cleaned = normalizeMessageButtons([
      {
        id: 'b1',
        label: 'Entrar no Grupo',
        action: 'entrar_grupo',
        url: 'javascript:alert(1)',
      },
      {
        id: 'b2',
        label: 'Grupo Oficial',
        action: 'entrar_grupo',
        url: 'https://chat.whatsapp.com/TestInvite123',
      },
      {
        id: 'b3',
        label: '   ',
        action: 'continuar',
      },
      {
        id: 'b4',
        label: 'Sair',
        action: 'sair',
      },
    ]);

    assert.equal(cleaned.length, 3);
    assert.equal(cleaned[0].url, undefined);
    assert.equal(cleaned[1].url, 'https://chat.whatsapp.com/TestInvite123');
    assert.equal(cleaned[2].style, 'danger');
  });

  it('formats message with buttons cleanly for WhatsApp delivery', () => {
    const preset = DEFAULT_FIRST_CONTACT_BUTTON_PRESETS[0];
    const body = buildFirstContactMessageForRecipient(preset.suggestedMessage, 'Camila Freitas');
    assert.ok(body.includes('Olá, Camila!'));

    const whatsappText = formatMessageWithButtonsForWhatsapp(body, preset.buttons);
    assert.ok(whatsappText.includes('[1] Entrar no Grupo: https://chat.whatsapp.com/'));
    assert.ok(whatsappText.includes('[2] Continuar'));
    assert.ok(whatsappText.includes('[3] Sair'));
  });

  it('resolves interactive button clicks for entrar_grupo, continuar, falar_atendente, and sair', () => {
    const preset = DEFAULT_FIRST_CONTACT_BUTTON_PRESETS[0];
    const groupClick = resolveInteractiveButtonClick(preset.buttons[0], 'Camila');
    assert.equal(groupClick.markOptOut, false);
    assert.ok(groupClick.openUrl?.startsWith('https://'));

    const continueClick = resolveInteractiveButtonClick(preset.buttons[1], 'Camila');
    assert.equal(continueClick.markOptOut, false);
    assert.ok(continueClick.clientReplyText?.includes('continuar'));

    const exitClick = resolveInteractiveButtonClick(preset.buttons[2], 'Camila');
    assert.equal(exitClick.markOptOut, true);
  });

  it('resolves broadcast recipients for nunca_enviei audience excluding messaged & opted-out contacts', () => {
    const recipients = resolveBroadcastRecipients(
      {
        audienceType: 'nunca_enviei',
        targetContactIds: [],
      },
      {
        contacts: CONTACTS,
        deals: [],
        conversations: CONVERSATIONS,
      },
      [],
    );

    assert.deepEqual(
      recipients.map((r) => r.contactId),
      ['ct-never-empty', 'ct-never-inbound'],
    );
  });

  it('preserves interactive buttons, opt-out status, and nunca_enviei broadcasts across normalizeCrmApexState', async () => {
    const { createInitialCrmApexState, normalizeCrmApexState } = await import('./crmApexEngine');
    const base = createInitialCrmApexState();
    const presetButtons = DEFAULT_FIRST_CONTACT_BUTTON_PRESETS[0].buttons;

    const mutated = {
      ...base,
      contacts: base.contacts.map((c, idx) =>
        idx === 0 ? { ...c, optedOut: true, optedOutAtIso: '2026-12-01T10:00:00.000Z' } : c,
      ),
      conversations: base.conversations.map((conv) =>
        conv.id === 'conv-3'
          ? {
              ...conv,
              messages: [
                {
                  id: 'msg-btn-test',
                  conversationId: 'conv-3',
                  sender: 'humano' as const,
                  senderName: 'Equipe',
                  body: 'Olá! Escolha uma opção:',
                  createdAtIso: '2026-12-01T10:00:00.000Z',
                  buttons: presetButtons,
                  isFirstContactTemplate: true,
                  clickedButtonId: presetButtons[1].id,
                },
              ],
            }
          : conv,
      ),
      scheduledBroadcasts: [
        {
          id: 'bcast-fc-1',
          title: 'Boas-vindas 1º Contato',
          messageTemplate: 'Olá {{primeiro_nome}}!',
          audienceType: 'nunca_enviei' as const,
          targetContactIds: [],
          scheduledForIso: '2026-12-02T10:00:00.000Z',
          recurrence: 'unico' as const,
          intervalSeconds: 3,
          status: 'agendado' as const,
          createdBy: 'Equipe',
          createdAtIso: '2026-12-01T10:00:00.000Z',
          updatedAtIso: '2026-12-01T10:00:00.000Z',
          totalRecipients: 1,
          sentCount: 0,
          failedCount: 0,
          results: [],
          buttons: presetButtons,
          onlyFirstContact: true,
        },
      ],
    };

    const normalized = normalizeCrmApexState(mutated);
    assert.equal(normalized.contacts[0].optedOut, true);
    const conv3 = normalized.conversations.find((c) => c.id === 'conv-3');
    assert.equal(conv3?.messages[0]?.buttons?.length, 3);
    assert.equal(conv3?.messages[0]?.clickedButtonId, presetButtons[1].id);
    assert.equal(normalized.scheduledBroadcasts?.[0]?.audienceType, 'nunca_enviei');
    assert.equal(normalized.scheduledBroadcasts?.[0]?.buttons?.length, 3);
    assert.equal(normalized.scheduledBroadcasts?.[0]?.onlyFirstContact, true);
  });
});
