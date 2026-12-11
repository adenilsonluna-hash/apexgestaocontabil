import fs from 'fs';
import path from 'path';
import QRCode from 'qrcode';
import { resolveServerDataDir } from './runtimePaths.js';
import { isBlockedInternalHostname } from './urlSafety.js';
import makeWASocket, {
  DisconnectReason,
  fetchLatestBaileysVersion,
  useMultiFileAuthState,
  type WASocket,
} from '@whiskeysockets/baileys';
import {
  buildBrazilianPhoneVariants,
  canonicalPhoneMatchKey,
} from '../utils/crmContactsSync.js';

export type WhatsappBridgeStatus =
  | 'disconnected'
  | 'connecting'
  | 'qr_ready'
  | 'connected'
  | 'error';

export type WhatsappBridgeMode = 'baileys' | 'evolution';

export interface IncomingWhatsappMessage {
  id: string;
  accountId?: string;
  phoneDigits: string;
  jid?: string;
  senderName: string;
  body: string;
  fromMe?: boolean;
  createdAtIso: string;
}

export interface WhatsappDiscoveredContact {
  jid: string;
  phoneDigits: string;
  formattedPhone: string;
  name: string;
  pushName?: string;
  lastMessagePreview?: string;
  lastActivityIso?: string;
  accountId?: string;
}

export interface WhatsappBridgeSnapshot {
  accountId: string;
  mode: WhatsappBridgeMode;
  status: WhatsappBridgeStatus;
  qrDataUrl: string | null;
  qrUpdatedAtIso: string | null;
  profileName: string;
  phoneNumber: string;
  connectedAtIso: string | null;
  lastError: string | null;
  evolutionBaseUrl: string;
  evolutionInstance: string;
  contactsCount: number;
  serverSentCount: number;
  serverReceivedTodayCount: number;
  lastCheckedAtIso: string;
  incomingMessages: IncomingWhatsappMessage[];
}

export const DEFAULT_WHATSAPP_ACCOUNT_ID = 'default';

const DATA_ROOT = resolveServerDataDir();
const LEGACY_AUTH_DIR = path.join(DATA_ROOT, 'whatsapp-auth');
const LEGACY_CONTACTS_CACHE_FILE = path.join(DATA_ROOT, 'whatsapp-contacts.json');
const SESSIONS_ROOT = path.join(DATA_ROOT, 'whatsapp-sessions');

/**
 * Sanitizes any caller-supplied WhatsApp account/session identifier to a strict
 * filesystem-safe allowlist token (`[a-zA-Z0-9_-]`, 1..64 chars).
 */
export function sanitizeWhatsappAccountId(raw?: string | null): string {
  const trimmed = String(raw || '').trim();
  if (!trimmed) return DEFAULT_WHATSAPP_ACCOUNT_ID;
  const cleaned = trimmed.replace(/[^a-zA-Z0-9_-]/g, '');
  if (!cleaned || cleaned === '.' || cleaned === '..') {
    return DEFAULT_WHATSAPP_ACCOUNT_ID;
  }
  return cleaned.slice(0, 64);
}

/**
 * Resolves isolated auth & contacts paths strictly confined inside `.data/`.
 * Keeps `'default'` on the legacy `.data/whatsapp-auth` path so existing paired
 * sessions survive upgrades seamlessly.
 */
export function resolveSessionPaths(rawAccountId?: string | null): {
  accountId: string;
  authDir: string;
  contactsFile: string;
  sessionRootDir: string;
} {
  const accountId = sanitizeWhatsappAccountId(rawAccountId);
  if (accountId === DEFAULT_WHATSAPP_ACCOUNT_ID) {
    return {
      accountId,
      authDir: LEGACY_AUTH_DIR,
      contactsFile: LEGACY_CONTACTS_CACHE_FILE,
      sessionRootDir: LEGACY_AUTH_DIR,
    };
  }
  const sessionRootDir = path.resolve(SESSIONS_ROOT, accountId);
  const authDir = path.resolve(sessionRootDir, 'auth');
  const contactsFile = path.resolve(sessionRootDir, 'contacts.json');

  const safePrefix = SESSIONS_ROOT + path.sep;
  if (
    !sessionRootDir.startsWith(safePrefix) ||
    !authDir.startsWith(safePrefix) ||
    !contactsFile.startsWith(safePrefix)
  ) {
    throw new Error('Identificador de sessão WhatsApp inválido.');
  }

  return {
    accountId,
    authDir,
    contactsFile,
    sessionRootDir,
  };
}

/**
 * Validates Evolution API base URLs against SSRF (restricts to http/https and
 * blocks loopback, link-local metadata, and private RFC1918 addresses).
 */
export function validateEvolutionBaseUrl(rawUrl: string): string {
  const cleanUrl = String(rawUrl || '').trim().replace(/\/+$/, '');
  let parsedUrl: URL;
  try {
    parsedUrl = new URL(cleanUrl);
  } catch {
    throw new Error('URL da Evolution API inválida. Use o formato https://seu-servidor.com');
  }
  if (parsedUrl.protocol !== 'https:' && parsedUrl.protocol !== 'http:') {
    throw new Error('URL da Evolution API inválida. Use protocolo https:// ou http://.');
  }
  if (parsedUrl.username || parsedUrl.password) {
    throw new Error('URL da Evolution API inválida: credenciais embutidas na URL não são permitidas.');
  }

  if (isBlockedInternalHostname(parsedUrl.hostname)) {
    throw new Error(
      'Endereço de servidor Evolution não permitido (endereços internos/locais são bloqueados por segurança).',
    );
  }

  return cleanUrl;
}

// Minimal silent logger compatible with Baileys' pino interface
const silentLogger = {
  level: 'silent',
  trace: () => {},
  debug: () => {},
  info: () => {},
  warn: () => {},
  error: () => {},
  fatal: () => {},
  child: () => silentLogger,
} as unknown as Parameters<typeof makeWASocket>[0]['logger'];

interface WhatsappSessionRuntime {
  accountId: string;
  authDir: string;
  contactsFile: string;
  sessionRootDir: string;
  activeSocket: WASocket | null;
  connectInFlight: Promise<void> | null;
  reconnectTimer: ReturnType<typeof setTimeout> | null;
  persistContactsTimer: ReturnType<typeof setTimeout> | null;
  reconnectAttempts: number;
  manualDisconnect: boolean;
  discoveredContacts: Map<string, WhatsappDiscoveredContact>;
  state: {
    mode: WhatsappBridgeMode;
    status: WhatsappBridgeStatus;
    qrDataUrl: string | null;
    qrUpdatedAtIso: string | null;
    profileName: string;
    phoneNumber: string;
    connectedAtIso: string | null;
    lastError: string | null;
    evolutionBaseUrl: string;
    evolutionInstance: string;
    evolutionApiKey: string;
    serverSentCount: number;
    incomingMessages: IncomingWhatsappMessage[];
  };
}

const sessions = new Map<string, WhatsappSessionRuntime>();

function getOrCreateSession(rawAccountId?: string | null): WhatsappSessionRuntime {
  const paths = resolveSessionPaths(rawAccountId);
  const existing = sessions.get(paths.accountId);
  if (existing) return existing;

  const runtime: WhatsappSessionRuntime = {
    accountId: paths.accountId,
    authDir: paths.authDir,
    contactsFile: paths.contactsFile,
    sessionRootDir: paths.sessionRootDir,
    activeSocket: null,
    connectInFlight: null,
    reconnectTimer: null,
    persistContactsTimer: null,
    reconnectAttempts: 0,
    manualDisconnect: false,
    discoveredContacts: new Map<string, WhatsappDiscoveredContact>(),
    state: {
      mode: 'baileys',
      status: 'disconnected',
      qrDataUrl: null,
      qrUpdatedAtIso: null,
      profileName: '',
      phoneNumber: '',
      connectedAtIso: null,
      lastError: null,
      evolutionBaseUrl: '',
      evolutionInstance: '',
      evolutionApiKey: '',
      serverSentCount: 0,
      incomingMessages: [],
    },
  };
  sessions.set(paths.accountId, runtime);
  loadContactsCacheFromDisk(runtime);
  return runtime;
}

function formatPhoneDigits(rawDigits: string): string {
  const raw = rawDigits.replace(/\D/g, '');
  if (!raw) return '';
  if (raw.startsWith('55') && raw.length === 13) {
    return `+55 (${raw.slice(2, 4)}) ${raw.slice(4, 9)}-${raw.slice(9)}`;
  }
  if (raw.startsWith('55') && raw.length === 12) {
    return `+55 (${raw.slice(2, 4)}) ${raw.slice(4, 8)}-${raw.slice(8)}`;
  }
  return `+${raw}`;
}

function extractPhoneDigitsFromJid(jid?: string | null): string {
  if (!jid) return '';
  if (jid.endsWith('@g.us') || jid === 'status@broadcast' || jid.endsWith('@broadcast')) {
    return '';
  }
  if (jid.endsWith('@lid')) return '';
  const raw = jid.split('@')[0].split(':')[0].replace(/\D/g, '');
  if (raw.length < 8 || raw.length > 15) return '';
  return raw;
}

function formatPhoneFromJid(jid?: string | null): string {
  const digits = extractPhoneDigitsFromJid(jid);
  return digits ? formatPhoneDigits(digits) : '';
}

function normalizePhoneDigits(raw: string): string {
  const digits = String(raw || '').replace(/\D/g, '');
  if (!digits) return '';
  if (digits.length === 10 || digits.length === 11) {
    return `55${digits}`;
  }
  return digits;
}

function loadContactsCacheFromDisk(session: WhatsappSessionRuntime) {
  try {
    if (!fs.existsSync(session.contactsFile)) return;
    const raw = fs.readFileSync(session.contactsFile, 'utf8');
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return;
    for (const item of parsed) {
      if (item && typeof item === 'object' && typeof item.phoneDigits === 'string') {
        const key = canonicalPhoneMatchKey(item.phoneDigits) || item.phoneDigits;
        session.discoveredContacts.set(key, {
          ...(item as WhatsappDiscoveredContact),
          accountId: session.accountId,
        });
      }
    }
  } catch {
    // Ignore corrupted cache
  }
}

function schedulePersistContactsCache(session: WhatsappSessionRuntime) {
  if (session.persistContactsTimer) return;
  session.persistContactsTimer = setTimeout(() => {
    session.persistContactsTimer = null;
    try {
      fs.mkdirSync(path.dirname(session.contactsFile), { recursive: true });
      fs.writeFileSync(
        session.contactsFile,
        JSON.stringify(Array.from(session.discoveredContacts.values()).slice(0, 1500), null, 2),
        'utf8',
      );
    } catch {
      // Ignore write failures
    }
  }, 1500);
}

function upsertDiscoveredContact(
  session: WhatsappSessionRuntime,
  input: {
    jid?: string | null;
    phoneDigits?: string;
    name?: string | null;
    pushName?: string | null;
    lastMessagePreview?: string;
    lastActivityIso?: string;
  },
) {
  const digits = input.phoneDigits?.replace(/\D/g, '') || extractPhoneDigitsFromJid(input.jid);
  if (!digits || digits.length < 8) return;

  const key = canonicalPhoneMatchKey(digits) || digits;
  const existing = session.discoveredContacts.get(key);
  const formattedPhone = formatPhoneDigits(digits);

  const incomingName = (input.name || '').trim();
  const incomingPush = (input.pushName || '').trim();

  const resolvedName =
    incomingName ||
    existing?.name ||
    incomingPush ||
    existing?.pushName ||
    formattedPhone;

  const next: WhatsappDiscoveredContact = {
    jid:
      (input.jid && input.jid.includes('@s.whatsapp.net') ? input.jid : undefined) ||
      existing?.jid ||
      `${digits}@s.whatsapp.net`,
    phoneDigits:
      existing?.phoneDigits && existing.phoneDigits.length >= digits.length
        ? existing.phoneDigits
        : digits,
    formattedPhone: existing?.formattedPhone || formattedPhone,
    name: resolvedName,
    pushName: incomingPush || existing?.pushName,
    lastMessagePreview: input.lastMessagePreview || existing?.lastMessagePreview,
    lastActivityIso: input.lastActivityIso || existing?.lastActivityIso || new Date().toISOString(),
    accountId: session.accountId,
  };

  session.discoveredContacts.set(key, next);
  schedulePersistContactsCache(session);
}

function clearReconnectTimer(session: WhatsappSessionRuntime) {
  if (session.reconnectTimer) {
    clearTimeout(session.reconnectTimer);
    session.reconnectTimer = null;
  }
}

function clearAuthFolder(session: WhatsappSessionRuntime, removeEntireRoot = false) {
  try {
    if (removeEntireRoot && session.accountId !== DEFAULT_WHATSAPP_ACCOUNT_ID) {
      if (
        session.sessionRootDir.startsWith(SESSIONS_ROOT + path.sep) &&
        fs.existsSync(session.sessionRootDir)
      ) {
        fs.rmSync(session.sessionRootDir, { recursive: true, force: true });
      }
    } else {
      if (fs.existsSync(session.authDir)) {
        fs.rmSync(session.authDir, { recursive: true, force: true });
      }
      if (fs.existsSync(session.contactsFile)) {
        fs.rmSync(session.contactsFile, { force: true });
      }
    }
  } catch {
    // Ignore cleanup errors
  }
  session.discoveredContacts.clear();
}

function closeSocketQuietly(session: WhatsappSessionRuntime) {
  if (session.activeSocket) {
    try {
      session.activeSocket.ev.removeAllListeners('connection.update');
      session.activeSocket.ev.removeAllListeners('creds.update');
      session.activeSocket.ev.removeAllListeners('messages.upsert');
      session.activeSocket.ev.removeAllListeners('contacts.upsert');
      session.activeSocket.ev.removeAllListeners('contacts.update');
      session.activeSocket.ev.removeAllListeners('chats.upsert');
      session.activeSocket.ev.removeAllListeners('messaging-history.set');
      session.activeSocket.end(undefined);
    } catch {
      // Ignore socket close errors
    }
    session.activeSocket = null;
  }
}

function extractMessageBody(message: unknown): string {
  if (!message || typeof message !== 'object') return '';
  const m = message as Record<string, unknown>;
  if (typeof m.conversation === 'string') return m.conversation;
  const ext = m.extendedTextMessage as { text?: string } | undefined;
  if (ext?.text) return ext.text;
  const img = m.imageMessage as { caption?: string } | undefined;
  if (img?.caption) return img.caption;
  const vid = m.videoMessage as { caption?: string } | undefined;
  if (vid?.caption) return vid.caption;
  const doc = m.documentMessage as { caption?: string; fileName?: string } | undefined;
  if (doc?.caption) return doc.caption;
  if (doc?.fileName) return `[Arquivo: ${doc.fileName}]`;
  const ephemeral = m.ephemeralMessage as { message?: unknown } | undefined;
  if (ephemeral?.message) return extractMessageBody(ephemeral.message);
  const viewOnce = m.viewOnceMessage as { message?: unknown } | undefined;
  if (viewOnce?.message) return extractMessageBody(viewOnce.message);
  return '';
}

function recordWhatsappMessage(
  session: WhatsappSessionRuntime,
  msg: {
    key?: {
      id?: string | null;
      fromMe?: boolean | null;
      remoteJid?: string | null;
      remoteJidAlt?: string | null;
    };
    pushName?: string | null;
    message?: unknown;
    messageTimestamp?: number | { toNumber?: () => number } | null;
  },
) {
  if (!msg.message || !msg.key) return;
  const rawJid = msg.key.remoteJid || '';
  if (
    !rawJid ||
    rawJid.endsWith('@g.us') ||
    rawJid === 'status@broadcast' ||
    rawJid.endsWith('@broadcast')
  ) {
    return;
  }

  const effectiveJid =
    rawJid.endsWith('@lid') && msg.key.remoteJidAlt ? msg.key.remoteJidAlt : rawJid;
  const phoneDigits = extractPhoneDigitsFromJid(effectiveJid);
  if (!phoneDigits) return;

  const body = extractMessageBody(msg.message).trim();
  const tsRaw =
    typeof msg.messageTimestamp === 'number'
      ? msg.messageTimestamp
      : typeof msg.messageTimestamp === 'object' && msg.messageTimestamp?.toNumber
        ? msg.messageTimestamp.toNumber()
        : 0;
  const createdAtIso =
    tsRaw > 1_000_000_000 ? new Date(tsRaw * 1000).toISOString() : new Date().toISOString();

  upsertDiscoveredContact(session, {
    jid: effectiveJid,
    phoneDigits,
    pushName: !msg.key.fromMe ? msg.pushName : undefined,
    lastMessagePreview: body || undefined,
    lastActivityIso: createdAtIso,
  });

  if (!body) return;

  const id = msg.key.id || `wa-${session.accountId}-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
  if (session.state.incomingMessages.some((m) => m.id === id)) return;

  const incoming: IncomingWhatsappMessage = {
    id,
    accountId: session.accountId,
    phoneDigits,
    jid: effectiveJid,
    senderName: msg.key.fromMe
      ? session.state.profileName || 'Você (WhatsApp)'
      : msg.pushName || formatPhoneDigits(phoneDigits) || 'Contato WhatsApp',
    body,
    fromMe: Boolean(msg.key.fromMe),
    createdAtIso,
  };

  session.state.incomingMessages.push(incoming);
  if (incoming.fromMe) {
    session.state.serverSentCount += 1;
  }
  if (session.state.incomingMessages.length > 150) {
    session.state.incomingMessages.shift();
  }
}

function buildSnapshotForSession(session: WhatsappSessionRuntime): WhatsappBridgeSnapshot {
  const now = new Date();
  const serverReceivedTodayCount = session.state.incomingMessages.filter((m) => {
    if (m.fromMe) return false;
    const d = new Date(m.createdAtIso);
    return (
      !Number.isNaN(d.getTime()) &&
      d.getFullYear() === now.getFullYear() &&
      d.getMonth() === now.getMonth() &&
      d.getDate() === now.getDate()
    );
  }).length;

  return {
    accountId: session.accountId,
    mode: session.state.mode,
    status: session.state.status,
    qrDataUrl: session.state.qrDataUrl,
    qrUpdatedAtIso: session.state.qrUpdatedAtIso,
    profileName: session.state.profileName,
    phoneNumber: session.state.phoneNumber,
    connectedAtIso: session.state.connectedAtIso,
    lastError: session.state.lastError,
    evolutionBaseUrl: session.state.evolutionBaseUrl,
    evolutionInstance: session.state.evolutionInstance,
    contactsCount: session.discoveredContacts.size,
    serverSentCount: session.state.serverSentCount,
    serverReceivedTodayCount,
    lastCheckedAtIso: now.toISOString(),
    incomingMessages: session.state.incomingMessages.slice(-60),
  };
}

export function listWhatsappSessionsSnapshot(): WhatsappBridgeSnapshot[] {
  if (sessions.size === 0) {
    getOrCreateSession(DEFAULT_WHATSAPP_ACCOUNT_ID);
  }
  return Array.from(sessions.values()).map(buildSnapshotForSession);
}

/**
 * Returns the snapshot for a specific `accountId`, or—when omitted—returns the
 * primary connected session (or `'default'`) with incomingMessages aggregated
 * across all active sessions so polling receives messages from every logged-in WhatsApp.
 */
export function getWhatsappBridgeSnapshot(accountId?: string): WhatsappBridgeSnapshot {
  if (accountId) {
    return buildSnapshotForSession(getOrCreateSession(accountId));
  }
  const all = listWhatsappSessionsSnapshot();
  const preferred =
    all.find((s) => s.status === 'connected') ||
    all.find((s) => s.status === 'qr_ready' || s.status === 'connecting') ||
    all.find((s) => s.accountId === DEFAULT_WHATSAPP_ACCOUNT_ID) ||
    all[0];

  const mergedIncoming: IncomingWhatsappMessage[] = [];
  const seenIds = new Set<string>();
  let totalContacts = 0;
  let totalSent = 0;
  let totalReceivedToday = 0;

  for (const s of all) {
    totalContacts += s.contactsCount;
    totalSent += s.serverSentCount;
    totalReceivedToday += s.serverReceivedTodayCount;
    for (const msg of s.incomingMessages) {
      if (seenIds.has(msg.id)) continue;
      seenIds.add(msg.id);
      mergedIncoming.push(msg);
    }
  }
  mergedIncoming.sort((a, b) => a.createdAtIso.localeCompare(b.createdAtIso));

  return {
    ...preferred,
    contactsCount: Math.max(preferred.contactsCount, totalContacts),
    serverSentCount: Math.max(preferred.serverSentCount, totalSent),
    serverReceivedTodayCount: Math.max(preferred.serverReceivedTodayCount, totalReceivedToday),
    incomingMessages: mergedIncoming.slice(-100),
  };
}

async function refreshSingleSessionEvolutionStatus(session: WhatsappSessionRuntime) {
  if (
    session.state.mode === 'evolution' &&
    session.state.evolutionBaseUrl &&
    session.state.evolutionApiKey &&
    session.state.evolutionInstance
  ) {
    try {
      const res = await fetch(
        `${session.state.evolutionBaseUrl}/instance/connectionState/${encodeURIComponent(session.state.evolutionInstance)}`,
        {
          headers: { apikey: session.state.evolutionApiKey, Accept: 'application/json' },
          signal: AbortSignal.timeout(6000),
        },
      );
      if (res.ok) {
        const data = (await res.json()) as {
          instance?: { state?: string; owner?: string; profileName?: string };
          state?: string;
        };
        const evoState = data?.instance?.state || data?.state || '';
        if (evoState === 'open') {
          session.state.status = 'connected';
          session.state.qrDataUrl = null;
          session.state.lastError = null;
          if (!session.state.connectedAtIso) {
            session.state.connectedAtIso = new Date().toISOString();
          }
          if (data.instance?.profileName) session.state.profileName = data.instance.profileName;
          if (data.instance?.owner) {
            session.state.phoneNumber = formatPhoneFromJid(data.instance.owner);
          }
        }
      }
    } catch {
      // Keep last known snapshot if Evolution status poll times out momentarily
    }
  }
}

export async function refreshWhatsappBridgeStatus(
  accountId?: string,
): Promise<WhatsappBridgeSnapshot> {
  if (accountId) {
    const session = getOrCreateSession(accountId);
    await refreshSingleSessionEvolutionStatus(session);
    return buildSnapshotForSession(session);
  }
  if (sessions.size === 0) {
    getOrCreateSession(DEFAULT_WHATSAPP_ACCOUNT_ID);
  }
  await Promise.all(
    Array.from(sessions.values()).map((s) => refreshSingleSessionEvolutionStatus(s)),
  );
  return getWhatsappBridgeSnapshot();
}

function scheduleBaileysReconnect(session: WhatsappSessionRuntime, delayMs: number) {
  clearReconnectTimer(session);
  session.reconnectTimer = setTimeout(() => {
    session.reconnectTimer = null;
    if (session.manualDisconnect || session.state.mode !== 'baileys') return;
    startBaileysQrConnection(false, session.accountId).catch(() => {});
  }, delayMs);
}

export async function startBaileysQrConnection(
  forceReset = false,
  accountId?: string,
): Promise<WhatsappBridgeSnapshot> {
  const session = getOrCreateSession(accountId);
  session.manualDisconnect = false;
  clearReconnectTimer(session);
  session.state.mode = 'baileys';
  session.state.lastError = null;

  if (session.state.status === 'connected' && session.activeSocket && !forceReset) {
    return buildSnapshotForSession(session);
  }

  if (forceReset) {
    closeSocketQuietly(session);
    clearAuthFolder(session);
    session.reconnectAttempts = 0;
  }

  if (session.connectInFlight) {
    await session.connectInFlight;
    return buildSnapshotForSession(session);
  }

  session.state.status = 'connecting';
  if (forceReset) {
    session.state.qrDataUrl = null;
    session.state.qrUpdatedAtIso = null;
  }

  session.connectInFlight = (async () => {
    try {
      fs.mkdirSync(session.authDir, { recursive: true });
      loadContactsCacheFromDisk(session);
      const { state: authState, saveCreds } = await useMultiFileAuthState(session.authDir);

      let version: [number, number, number] = [2, 3000, 1023223821];
      try {
        const fetched = await Promise.race([
          fetchLatestBaileysVersion(),
          new Promise<never>((_, reject) => setTimeout(() => reject(new Error('timeout')), 4000)),
        ]);
        if (fetched?.version) {
          version = fetched.version;
        }
      } catch {
        // Fallback to pinned known-good WhatsApp Web protocol version
      }

      closeSocketQuietly(session);

      const sock = makeWASocket({
        version,
        auth: authState,
        logger: silentLogger,
        browser: [`APEX CRM (${session.accountId})`, 'Chrome', '1.0.0'],
        syncFullHistory: false,
        markOnlineOnConnect: false,
        connectTimeoutMs: 25_000,
        qrTimeout: 60_000,
      });

      session.activeSocket = sock;

      sock.ev.on('creds.update', () => {
        saveCreds().catch(() => {});
      });

      let resolveFirstSignal: (() => void) | null = null;
      const signalOnce = () => {
        if (resolveFirstSignal) {
          const fn = resolveFirstSignal;
          resolveFirstSignal = null;
          fn();
        }
      };

      const firstSignalPromise = new Promise<void>((resolve) => {
        resolveFirstSignal = resolve;
        setTimeout(resolve, 6500);
      });

      sock.ev.on('connection.update', async (update) => {
        if (session.activeSocket !== sock) return;
        const { connection, lastDisconnect, qr } = update;

        if (qr) {
          try {
            const dataUrl = await QRCode.toDataURL(qr, {
              width: 280,
              margin: 2,
              color: { dark: '#041C1E', light: '#FFFFFF' },
            });
            session.state.qrDataUrl = dataUrl;
            session.state.qrUpdatedAtIso = new Date().toISOString();
            session.state.status = 'qr_ready';
            session.state.lastError = null;
          } catch {
            session.state.lastError = 'Falha ao renderizar a imagem do QR Code.';
            session.state.status = 'error';
          }
          signalOnce();
        }

        if (connection === 'open') {
          session.reconnectAttempts = 0;
          session.state.status = 'connected';
          session.state.qrDataUrl = null;
          session.state.lastError = null;
          session.state.connectedAtIso = new Date().toISOString();
          session.state.phoneNumber = formatPhoneFromJid(sock.user?.id);
          session.state.profileName = sock.user?.name || 'WhatsApp Conectado';
          signalOnce();
        }

        if (connection === 'close') {
          const statusCode = (
            lastDisconnect?.error as { output?: { statusCode?: number } } | undefined
          )?.output?.statusCode;

          closeSocketQuietly(session);
          signalOnce();

          if (session.manualDisconnect) {
            session.state.status = 'disconnected';
            return;
          }

          if (statusCode === DisconnectReason.loggedOut) {
            clearAuthFolder(session);
            session.state.status = 'disconnected';
            session.state.qrDataUrl = null;
            session.state.phoneNumber = '';
            session.state.profileName = '';
            session.state.connectedAtIso = null;
            session.state.lastError =
              'Sessão desconectada no celular. Gere um novo QR Code para reconectar.';
            return;
          }

          const isRecoverable =
            statusCode === DisconnectReason.restartRequired ||
            statusCode === 515 ||
            statusCode === DisconnectReason.connectionClosed ||
            statusCode === DisconnectReason.connectionLost ||
            statusCode === DisconnectReason.timedOut ||
            statusCode === 428 ||
            statusCode === 408 ||
            statusCode === 500 ||
            statusCode === 503;

          if (isRecoverable && session.reconnectAttempts < 5) {
            session.reconnectAttempts += 1;
            session.state.status = 'connecting';
            session.state.qrDataUrl = null;
            session.state.lastError = null;
            const delay = statusCode === 515 ? 900 : 1800 * session.reconnectAttempts;
            scheduleBaileysReconnect(session, delay);
          } else {
            session.state.status = 'error';
            session.state.qrDataUrl = null;
            session.state.lastError =
              'A conexão com o WhatsApp Web foi interrompida. Clique em "Gerar QR Code" para reconectar.';
          }
        }
      });

      sock.ev.on('messaging-history.set', (history) => {
        if (Array.isArray(history.contacts)) {
          for (const ct of history.contacts) {
            upsertDiscoveredContact(session, {
              jid: ct.id || '',
              name: ct.name || ct.verifiedName,
              pushName: ct.notify,
            });
          }
        }
        if (Array.isArray(history.chats)) {
          for (const chat of history.chats) {
            upsertDiscoveredContact(session, {
              jid: chat.id || '',
              name: chat.name || undefined,
            });
          }
        }
        if (Array.isArray(history.messages)) {
          for (const msg of history.messages.slice(-60)) {
            recordWhatsappMessage(session, msg as Parameters<typeof recordWhatsappMessage>[1]);
          }
        }
      });

      sock.ev.on('contacts.upsert', (contacts) => {
        for (const ct of contacts || []) {
          upsertDiscoveredContact(session, {
            jid: ct.id,
            name: ct.name || ct.verifiedName,
            pushName: ct.notify,
          });
        }
      });

      sock.ev.on('contacts.update', (updates) => {
        for (const ct of updates || []) {
          if (!ct.id) continue;
          upsertDiscoveredContact(session, {
            jid: ct.id,
            name: ct.name || ct.verifiedName,
            pushName: ct.notify,
          });
        }
      });

      sock.ev.on('chats.upsert', (chats) => {
        for (const chat of chats || []) {
          if (!chat.id) continue;
          upsertDiscoveredContact(session, {
            jid: chat.id,
            name: chat.name || undefined,
          });
        }
      });

      sock.ev.on('messages.upsert', (event) => {
        for (const msg of event.messages || []) {
          recordWhatsappMessage(session, msg as Parameters<typeof recordWhatsappMessage>[1]);
        }
      });

      await firstSignalPromise;
    } catch (err) {
      closeSocketQuietly(session);
      session.state.status = 'error';
      session.state.qrDataUrl = null;
      session.state.lastError =
        err instanceof Error
          ? `Falha ao iniciar conexão WhatsApp: ${err.message}`
          : 'Não foi possível iniciar o QR Code do WhatsApp.';
    } finally {
      session.connectInFlight = null;
    }
  })();

  await session.connectInFlight;
  return buildSnapshotForSession(session);
}

/**
 * Restores all previously paired WhatsApp sessions (legacy default + multi-sessions)
 * when the server boots.
 */
export function autoRestoreWhatsappSessionIfPaired() {
  const tryRestore = (accountId: string, authDir: string) => {
    try {
      const credsPath = path.join(authDir, 'creds.json');
      if (!fs.existsSync(credsPath)) return;
      const raw = fs.readFileSync(credsPath, 'utf8');
      const parsed = JSON.parse(raw) as { registered?: boolean; me?: { id?: string } };
      if (parsed?.registered || parsed?.me?.id) {
        startBaileysQrConnection(false, accountId).catch(() => {});
      }
    } catch {
      // Ignore auto-restore errors; user can pair manually via QR code
    }
  };

  getOrCreateSession(DEFAULT_WHATSAPP_ACCOUNT_ID);
  tryRestore(DEFAULT_WHATSAPP_ACCOUNT_ID, LEGACY_AUTH_DIR);

  try {
    if (fs.existsSync(SESSIONS_ROOT)) {
      const entries = fs.readdirSync(SESSIONS_ROOT, { withFileTypes: true });
      for (const entry of entries) {
        if (!entry.isDirectory()) continue;
        const safeId = sanitizeWhatsappAccountId(entry.name);
        if (safeId === DEFAULT_WHATSAPP_ACCOUNT_ID) continue;
        const paths = resolveSessionPaths(safeId);
        getOrCreateSession(safeId);
        tryRestore(safeId, paths.authDir);
      }
    }
  } catch {
    // Ignore directory read failures
  }
}

export async function connectEvolutionApiQr(params: {
  baseUrl: string;
  apiKey: string;
  instanceName: string;
  accountId?: string;
}): Promise<WhatsappBridgeSnapshot> {
  const cleanInstance = params.instanceName.trim();
  const cleanKey = params.apiKey.trim();

  if (!params.baseUrl.trim() || !cleanInstance || !cleanKey) {
    throw new Error('Informe URL do servidor, Nome da Instância e API Key da Evolution API.');
  }

  const cleanUrl = validateEvolutionBaseUrl(params.baseUrl);
  const session = getOrCreateSession(params.accountId);

  session.manualDisconnect = false;
  clearReconnectTimer(session);
  closeSocketQuietly(session);
  session.state.mode = 'evolution';
  session.state.evolutionBaseUrl = cleanUrl;
  session.state.evolutionInstance = cleanInstance;
  session.state.evolutionApiKey = cleanKey;
  session.state.status = 'connecting';
  session.state.lastError = null;

  try {
    const res = await fetch(
      `${cleanUrl}/instance/connect/${encodeURIComponent(cleanInstance)}`,
      {
        headers: {
          apikey: cleanKey,
          Accept: 'application/json',
        },
        signal: AbortSignal.timeout(10_000),
      },
    );

    if (!res.ok) {
      const txt = await res.text().catch(() => '');
      throw new Error(
        `Servidor Evolution retornou HTTP ${res.status}${txt ? `: ${txt.slice(0, 120)}` : ''}`,
      );
    }

    const data = (await res.json()) as {
      base64?: string;
      code?: string;
      instance?: { state?: string };
    };

    if (data.instance?.state === 'open') {
      session.state.status = 'connected';
      session.state.qrDataUrl = null;
      session.state.profileName = cleanInstance;
      session.state.connectedAtIso = new Date().toISOString();
      return buildSnapshotForSession(session);
    }

    if (data.base64) {
      session.state.qrDataUrl = data.base64.startsWith('data:image')
        ? data.base64
        : `data:image/png;base64,${data.base64}`;
      session.state.qrUpdatedAtIso = new Date().toISOString();
      session.state.status = 'qr_ready';
      return buildSnapshotForSession(session);
    }

    if (data.code) {
      session.state.qrDataUrl = await QRCode.toDataURL(data.code, {
        width: 280,
        margin: 2,
      });
      session.state.qrUpdatedAtIso = new Date().toISOString();
      session.state.status = 'qr_ready';
      return buildSnapshotForSession(session);
    }

    throw new Error('A Evolution API não retornou um QR Code. Verifique se a instância já existe.');
  } catch (err) {
    session.state.status = 'error';
    session.state.qrDataUrl = null;
    session.state.lastError =
      err instanceof Error ? err.message : 'Falha ao conectar na Evolution API.';
    return buildSnapshotForSession(session);
  }
}

export async function disconnectWhatsappBridge(
  accountId?: string,
): Promise<WhatsappBridgeSnapshot> {
  const session = getOrCreateSession(accountId);
  session.manualDisconnect = true;
  clearReconnectTimer(session);

  if (session.state.mode === 'baileys' && session.activeSocket) {
    try {
      await session.activeSocket.logout();
    } catch {
      // Ignore logout failure if not authenticated yet
    }
  }
  closeSocketQuietly(session);
  clearAuthFolder(session);
  session.reconnectAttempts = 0;

  session.state.status = 'disconnected';
  session.state.qrDataUrl = null;
  session.state.qrUpdatedAtIso = null;
  session.state.profileName = '';
  session.state.phoneNumber = '';
  session.state.connectedAtIso = null;
  session.state.lastError = null;
  session.state.evolutionApiKey = '';
  session.state.incomingMessages = [];

  return buildSnapshotForSession(session);
}

export async function removeWhatsappSession(accountId: string): Promise<WhatsappBridgeSnapshot[]> {
  const safeId = sanitizeWhatsappAccountId(accountId);
  const existing = sessions.get(safeId);
  if (existing) {
    await disconnectWhatsappBridge(safeId);
    if (safeId !== DEFAULT_WHATSAPP_ACCOUNT_ID) {
      clearAuthFolder(existing, true);
      sessions.delete(safeId);
    }
  }
  return listWhatsappSessionsSnapshot();
}

async function waitForSocketConnected(
  session: WhatsappSessionRuntime,
  maxWaitMs = 4500,
): Promise<boolean> {
  const started = Date.now();
  while (Date.now() - started < maxWaitMs) {
    if (session.state.status === 'connected' && session.activeSocket) return true;
    if (session.state.status === 'disconnected' || session.state.status === 'error') return false;
    await new Promise((r) => setTimeout(r, 250));
  }
  return session.state.status === 'connected' && Boolean(session.activeSocket);
}

async function resolveCanonicalWhatsappJid(
  sock: WASocket,
  phone: string,
  preferredJid?: string,
): Promise<{ jid: string | null; checkedVariants: string[] }> {
  const variants = buildBrazilianPhoneVariants(phone);
  if (variants.length === 0) {
    return { jid: preferredJid || null, checkedVariants: [] };
  }

  try {
    const queryResult = await Promise.race([
      sock.onWhatsApp(...variants),
      new Promise<undefined>((_, reject) =>
        setTimeout(() => reject(new Error('timeout')), 8000),
      ),
    ]);

    if (Array.isArray(queryResult) && queryResult.length > 0) {
      const found = queryResult.find((entry) => entry?.exists && entry?.jid);
      if (found?.jid) {
        return { jid: found.jid, checkedVariants: variants };
      }
      return { jid: null, checkedVariants: variants };
    }
  } catch {
    // If onWhatsApp timed out, fall back to preferredJid or primary variant
  }

  if (preferredJid && (preferredJid.includes('@s.whatsapp.net') || preferredJid.includes('@lid'))) {
    return { jid: preferredJid, checkedVariants: variants };
  }
  return { jid: `${variants[0]}@s.whatsapp.net`, checkedVariants: variants };
}

function resolveSessionForOutbound(accountId?: string): WhatsappSessionRuntime {
  if (accountId) {
    const requested = getOrCreateSession(accountId);
    if (requested.state.status === 'connected' || requested.state.status === 'connecting') {
      return requested;
    }
    return requested;
  }
  // When no specific account was requested, use any connected session first
  for (const s of sessions.values()) {
    if (s.state.status === 'connected') return s;
  }
  for (const s of sessions.values()) {
    if (s.state.status === 'connecting') return s;
  }
  return getOrCreateSession(DEFAULT_WHATSAPP_ACCOUNT_ID);
}

export async function sendWhatsappTextMessage(
  phone: string,
  text: string,
  preferredJid?: string,
  accountId?: string,
): Promise<{
  ok: boolean;
  delivered: boolean;
  accountId?: string;
  messageId?: string;
  resolvedJid?: string;
  error?: string;
}> {
  const digits = normalizePhoneDigits(phone);
  if (!digits || digits.length < 10) {
    return {
      ok: false,
      delivered: false,
      error: 'Número de WhatsApp inválido. Informe DDD + número (ex: 11999998888).',
    };
  }
  const cleanText = text.trim();
  if (!cleanText) {
    return { ok: false, delivered: false, error: 'Digite uma mensagem para enviar.' };
  }

  const session = resolveSessionForOutbound(accountId);

  if (
    session.state.mode === 'evolution' &&
    session.state.evolutionBaseUrl &&
    session.state.evolutionApiKey
  ) {
    try {
      const endpoint = `${session.state.evolutionBaseUrl}/message/sendText/${encodeURIComponent(session.state.evolutionInstance)}`;
      let res = await fetch(endpoint, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          apikey: session.state.evolutionApiKey,
        },
        body: JSON.stringify({
          number: digits,
          text: cleanText,
        }),
        signal: AbortSignal.timeout(12_000),
      });

      if (res.status === 400) {
        res = await fetch(endpoint, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            apikey: session.state.evolutionApiKey,
          },
          body: JSON.stringify({
            number: digits,
            textMessage: { text: cleanText },
          }),
          signal: AbortSignal.timeout(12_000),
        });
      }

      if (!res.ok) {
        const bodyTxt = await res.text().catch(() => '');
        return {
          ok: false,
          delivered: false,
          accountId: session.accountId,
          error: `Falha ao enviar via Evolution API (HTTP ${res.status})${bodyTxt ? `: ${bodyTxt.slice(0, 120)}` : ''}.`,
        };
      }
      session.state.serverSentCount += 1;
      return {
        ok: true,
        delivered: true,
        accountId: session.accountId,
        messageId: `evo-${Date.now()}`,
        resolvedJid: `${digits}@s.whatsapp.net`,
      };
    } catch (err) {
      return {
        ok: false,
        delivered: false,
        accountId: session.accountId,
        error: err instanceof Error ? err.message : 'Erro ao enviar via Evolution API.',
      };
    }
  }

  if (session.state.status === 'connecting' || !session.activeSocket) {
    await waitForSocketConnected(session, 4500);
  }

  if (session.state.status !== 'connected' || !session.activeSocket) {
    return {
      ok: false,
      delivered: false,
      accountId: session.accountId,
      error: accountId
        ? `A conta WhatsApp selecionada (${session.accountId}) não está conectada. Escaneie o QR Code em Configurações → WhatsApp.`
        : 'Nenhum WhatsApp está conectado no servidor. Abra Configurações → WhatsApp e escaneie o QR Code.',
    };
  }

  try {
    const resolved = await resolveCanonicalWhatsappJid(session.activeSocket, digits, preferredJid);
    if (!resolved.jid) {
      return {
        ok: false,
        delivered: false,
        accountId: session.accountId,
        error:
          'Este número não foi encontrado no WhatsApp. Verifique o DDD e se o número possui conta ativa no WhatsApp.',
      };
    }

    const sent = await Promise.race([
      session.activeSocket.sendMessage(resolved.jid, { text: cleanText }),
      new Promise<never>((_, reject) =>
        setTimeout(() => reject(new Error('Tempo limite esgotado ao enviar para o WhatsApp.')), 15_000),
      ),
    ]);

    upsertDiscoveredContact(session, {
      jid: resolved.jid,
      phoneDigits: extractPhoneDigitsFromJid(resolved.jid) || digits,
      lastMessagePreview: cleanText,
      lastActivityIso: new Date().toISOString(),
    });

    session.state.serverSentCount += 1;
    return {
      ok: true,
      delivered: true,
      accountId: session.accountId,
      messageId: sent?.key?.id || `wa-${Date.now()}`,
      resolvedJid: resolved.jid,
    };
  } catch (err) {
    return {
      ok: false,
      delivered: false,
      accountId: session.accountId,
      error: err instanceof Error ? err.message : 'Erro ao enviar mensagem pelo WhatsApp.',
    };
  }
}

export async function getWhatsappContacts(accountId?: string): Promise<WhatsappDiscoveredContact[]> {
  const targetSessions = accountId
    ? [getOrCreateSession(accountId)]
    : sessions.size > 0
      ? Array.from(sessions.values())
      : [getOrCreateSession(DEFAULT_WHATSAPP_ACCOUNT_ID)];

  for (const session of targetSessions) {
    if (
      session.state.mode === 'evolution' &&
      session.state.evolutionBaseUrl &&
      session.state.evolutionApiKey &&
      session.state.evolutionInstance
    ) {
      try {
        const res = await fetch(
          `${session.state.evolutionBaseUrl}/chat/findContacts/${encodeURIComponent(session.state.evolutionInstance)}`,
          {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              apikey: session.state.evolutionApiKey,
            },
            body: JSON.stringify({}),
            signal: AbortSignal.timeout(10_000),
          },
        );
        if (res.ok) {
          const list = (await res.json()) as Array<{
            remoteJid?: string;
            id?: string;
            pushName?: string;
            name?: string;
          }>;
          if (Array.isArray(list)) {
            for (const item of list) {
              const jid = item.remoteJid || item.id || '';
              upsertDiscoveredContact(session, {
                jid,
                name: item.name,
                pushName: item.pushName,
              });
            }
          }
        }
      } catch {
        // Fall back to cached contacts
      }
    }
  }

  const merged = new Map<string, WhatsappDiscoveredContact>();
  for (const session of targetSessions) {
    for (const [key, contact] of session.discoveredContacts.entries()) {
      if (!merged.has(key)) {
        merged.set(key, contact);
      }
    }
  }

  return Array.from(merged.values()).sort((a, b) =>
    (b.lastActivityIso || '').localeCompare(a.lastActivityIso || ''),
  );
}

export interface WhatsappGroupMemberInfo {
  jid: string;
  phoneDigits: string;
  formattedPhone: string;
  name: string;
  isAdmin: boolean;
  groupId: string;
  groupSubject: string;
}

export interface WhatsappGroupSummary {
  id: string;
  subject: string;
  participantsCount: number;
  participants: WhatsappGroupMemberInfo[];
}

export async function getWhatsappGroupsWithMembers(accountId?: string): Promise<{
  connected: boolean;
  groups: WhatsappGroupSummary[];
  error?: string;
}> {
  const session = resolveSessionForOutbound(accountId);
  if (session.state.status !== 'connected') {
    return {
      connected: false,
      groups: [],
      error: 'Conecte um WhatsApp via QR Code para extrair os grupos em tempo real.',
    };
  }

  if (session.state.mode === 'baileys' && session.activeSocket) {
    try {
      const rawGroups = await Promise.race([
        session.activeSocket.groupFetchAllParticipating(),
        new Promise<Record<string, never>>((_, reject) =>
          setTimeout(() => reject(new Error('Tempo limite ao listar grupos do WhatsApp.')), 12_000),
        ),
      ]);

      const groups: WhatsappGroupSummary[] = [];
      for (const [groupId, meta] of Object.entries(rawGroups || {})) {
        const subject = (meta?.subject || 'Grupo sem nome').trim();
        const rawParticipants = Array.isArray(meta?.participants) ? meta.participants : [];
        const participants: WhatsappGroupMemberInfo[] = [];

        for (const p of rawParticipants) {
          const jid = String(p?.id || '');
          if (!jid || jid.endsWith('@lid')) continue;
          const phoneDigits = extractPhoneDigitsFromJid(jid);
          if (phoneDigits.length < 8) continue;
          const cached = session.discoveredContacts.get(phoneDigits);
          const formattedPhone = formatPhoneDigits(phoneDigits);
          participants.push({
            jid,
            phoneDigits,
            formattedPhone,
            name: cached?.name || cached?.pushName || formattedPhone,
            isAdmin: p?.admin === 'admin' || p?.admin === 'superadmin',
            groupId,
            groupSubject: subject,
          });
        }

        groups.push({
          id: groupId,
          subject,
          participantsCount: participants.length,
          participants,
        });
      }

      groups.sort((a, b) => b.participantsCount - a.participantsCount);
      return { connected: true, groups };
    } catch (err) {
      return {
        connected: true,
        groups: [],
        error:
          err instanceof Error
            ? err.message
            : 'Falha ao consultar grupos no WhatsApp conectado.',
      };
    }
  }

  if (
    session.state.mode === 'evolution' &&
    session.state.evolutionBaseUrl &&
    session.state.evolutionInstance &&
    session.state.evolutionApiKey
  ) {
    try {
      const res = await fetch(
        `${session.state.evolutionBaseUrl}/group/fetchAllGroups/${encodeURIComponent(session.state.evolutionInstance)}?getParticipants=true`,
        {
          headers: {
            apikey: session.state.evolutionApiKey,
            Accept: 'application/json',
          },
          signal: AbortSignal.timeout(12_000),
        },
      );
      if (!res.ok) {
        return {
          connected: true,
          groups: [],
          error: `Evolution API retornou HTTP ${res.status} ao listar grupos.`,
        };
      }
      const list = (await res.json()) as Array<{
        id?: string;
        subject?: string;
        participants?: Array<{ id?: string; admin?: string | null }>;
      }>;
      const groups: WhatsappGroupSummary[] = (Array.isArray(list) ? list : []).map((g) => {
        const groupId = String(g.id || '');
        const subject = (g.subject || 'Grupo sem nome').trim();
        const participants: WhatsappGroupMemberInfo[] = (Array.isArray(g.participants)
          ? g.participants
          : []
        )
          .map((p) => {
            const jid = String(p?.id || '');
            const phoneDigits = extractPhoneDigitsFromJid(jid);
            if (phoneDigits.length < 8) return null;
            const cached = session.discoveredContacts.get(phoneDigits);
            const formattedPhone = formatPhoneDigits(phoneDigits);
            return {
              jid,
              phoneDigits,
              formattedPhone,
              name: cached?.name || cached?.pushName || formattedPhone,
              isAdmin: p?.admin === 'admin' || p?.admin === 'superadmin',
              groupId,
              groupSubject: subject,
            };
          })
          .filter((x): x is WhatsappGroupMemberInfo => x !== null);

        return {
          id: groupId,
          subject,
          participantsCount: participants.length,
          participants,
        };
      });
      groups.sort((a, b) => b.participantsCount - a.participantsCount);
      return { connected: true, groups };
    } catch (err) {
      return {
        connected: true,
        groups: [],
        error:
          err instanceof Error
            ? err.message
            : 'Falha ao consultar grupos na Evolution API.',
      };
    }
  }

  return { connected: false, groups: [] };
}

export async function verifyPhonesOnWhatsapp(
  phones: string[],
  accountId?: string,
): Promise<Array<{ phone: string; canonicalKey: string; exists: boolean; jid?: string }>> {
  const uniquePhones = phones.slice(0, 80);
  const results: Array<{ phone: string; canonicalKey: string; exists: boolean; jid?: string }> = [];
  const session = resolveSessionForOutbound(accountId);

  if (
    session.state.mode !== 'baileys' ||
    session.state.status !== 'connected' ||
    !session.activeSocket
  ) {
    return results;
  }

  const variantToInput = new Map<string, { phone: string; canonicalKey: string }>();
  const allVariants: string[] = [];

  for (const phone of uniquePhones) {
    const key = canonicalPhoneMatchKey(phone);
    if (!key) continue;
    const variants = buildBrazilianPhoneVariants(phone);
    for (const v of variants) {
      if (!variantToInput.has(v)) {
        variantToInput.set(v, { phone, canonicalKey: key });
        allVariants.push(v);
      }
    }
  }

  const matchedByKey = new Map<string, string>();
  const CHUNK_SIZE = 35;

  for (let i = 0; i < allVariants.length; i += CHUNK_SIZE) {
    const chunk = allVariants.slice(i, i + CHUNK_SIZE);
    try {
      const checked = await Promise.race([
        session.activeSocket.onWhatsApp(...chunk),
        new Promise<undefined>((_, reject) => setTimeout(() => reject(new Error('timeout')), 8000)),
      ]);
      if (Array.isArray(checked)) {
        for (const item of checked) {
          if (!item?.exists || !item?.jid) continue;
          const jidDigits = extractPhoneDigitsFromJid(item.jid);
          const key = canonicalPhoneMatchKey(jidDigits);
          if (key) {
            matchedByKey.set(key, item.jid);
            upsertDiscoveredContact(session, { jid: item.jid, phoneDigits: jidDigits });
          }
        }
      }
    } catch {
      break;
    }
  }

  const seenKeys = new Set<string>();
  for (const phone of uniquePhones) {
    const key = canonicalPhoneMatchKey(phone);
    if (!key || seenKeys.has(key)) continue;
    seenKeys.add(key);
    const jid = matchedByKey.get(key);
    results.push({
      phone,
      canonicalKey: key,
      exists: Boolean(jid),
      jid,
    });
  }

  return results;
}

export function shutdownWhatsappBridge() {
  for (const session of sessions.values()) {
    clearReconnectTimer(session);
    closeSocketQuietly(session);
  }
}

export const WHATSAPP_AUTH_PATH = path.resolve(LEGACY_AUTH_DIR);
