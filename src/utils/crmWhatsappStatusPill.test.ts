import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildLinePatchForMonitorPillState,
  countLinesByMonitorPillState,
  getNextWhatsappMonitorPillState,
  resolveWhatsappMonitorPillState,
  WHATSAPP_MONITOR_PILL_META,
} from './crmWhatsappStatusPill';
import type { CrmWhatsappLine } from '../types/crmApex';

function makeLine(overrides: Partial<CrmWhatsappLine> = {}): CrmWhatsappLine {
  return {
    id: 'wa-line-1',
    label: 'WhatsApp 2 · Atendimento',
    phoneNumber: '11990002002',
    role: 'atendimento_humano',
    category: 'atendimento',
    attendantName: 'Marina Alves',
    attendantStatus: 'disponivel',
    connectionStatus: 'connected',
    active: true,
    ...overrides,
  };
}

test('resolveWhatsappMonitorPillState resolves online, offline, and aguardando_transbordo accurately', () => {
  const onlineLine = makeLine();
  assert.equal(
    resolveWhatsappMonitorPillState({
      line: onlineLine,
      effectiveConnectionStatus: 'connected',
      waitingChatsCount: 0,
      isOverloaded: false,
    }),
    'online',
  );

  // Waiting chats triggers 'aguardando_transbordo'
  assert.equal(
    resolveWhatsappMonitorPillState({
      line: onlineLine,
      effectiveConnectionStatus: 'connected',
      waitingChatsCount: 2,
      isOverloaded: false,
    }),
    'aguardando_transbordo',
  );

  // Busy attendant triggers 'aguardando_transbordo'
  assert.equal(
    resolveWhatsappMonitorPillState({
      line: makeLine({ attendantStatus: 'ocupado' }),
      effectiveConnectionStatus: 'connected',
      waitingChatsCount: 0,
      isOverloaded: false,
    }),
    'aguardando_transbordo',
  );

  // Disconnected or inactive triggers 'offline'
  assert.equal(
    resolveWhatsappMonitorPillState({
      line: makeLine({ active: false, connectionStatus: 'disconnected' }),
      effectiveConnectionStatus: 'disconnected',
      waitingChatsCount: 3,
      isOverloaded: true,
    }),
    'offline',
  );
});

test('getNextWhatsappMonitorPillState cycles cleanly Online -> Aguardando Transbordo -> Offline -> Online', () => {
  assert.equal(getNextWhatsappMonitorPillState('online'), 'aguardando_transbordo');
  assert.equal(getNextWhatsappMonitorPillState('aguardando_transbordo'), 'offline');
  assert.equal(getNextWhatsappMonitorPillState('offline'), 'online');
});

test('buildLinePatchForMonitorPillState updates line connection, active, attendantStatus, and override immutably', () => {
  const base = makeLine();
  const waitingPatch = buildLinePatchForMonitorPillState(base, 'aguardando_transbordo');
  assert.equal(waitingPatch.active, true);
  assert.equal(waitingPatch.attendantStatus, 'ocupado');
  assert.equal(waitingPatch.monitorStatusOverride, 'aguardando_transbordo');
  assert.equal(base.attendantStatus, 'disponivel');

  const offlinePatch = buildLinePatchForMonitorPillState(waitingPatch, 'offline');
  assert.equal(offlinePatch.active, false);
  assert.equal(offlinePatch.connectionStatus, 'disconnected');
  assert.equal(offlinePatch.attendantStatus, 'ausente');
  assert.equal(offlinePatch.monitorStatusOverride, 'offline');

  const onlinePatch = buildLinePatchForMonitorPillState(offlinePatch, 'online');
  assert.equal(onlinePatch.active, true);
  assert.equal(onlinePatch.connectionStatus, 'connected');
  assert.equal(onlinePatch.attendantStatus, 'disponivel');
  assert.equal(onlinePatch.monitorStatusOverride, 'online');

  const counts = countLinesByMonitorPillState(['online', 'aguardando_transbordo', 'offline', 'online']);
  assert.deepEqual(counts, { online: 2, aguardando_transbordo: 1, offline: 1 });
  assert.equal(WHATSAPP_MONITOR_PILL_META.aguardando_transbordo.label, 'Aguardando Transbordo');
});
