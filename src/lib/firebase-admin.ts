import fs from 'fs';
import { cert, getApps, initializeApp, type ServiceAccount } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';

const loadFirebaseProjectId = (): string | undefined => {
  const fromEnv =
    process.env.FIREBASE_PROJECT_ID || process.env.GOOGLE_CLOUD_PROJECT || undefined;
  if (fromEnv) return fromEnv;
  try {
    const raw = fs.readFileSync(
      new URL('../../firebase-applet-config.json', import.meta.url),
      'utf8',
    );
    const parsed = JSON.parse(raw) as { projectId?: string };
    return parsed.projectId;
  } catch {
    return undefined;
  }
};

const normalizePrivateKey = (raw: string): string => {
  const trimmed = raw.trim().replace(/^['"]|['"]$/g, '');
  const normalized = trimmed.replace(/\\n/g, '\n').trim();
  if (
    !normalized.includes('-----BEGIN ') ||
    !normalized.includes('PRIVATE KEY-----') ||
    !normalized.includes('-----END ')
  ) {
    return '';
  }
  return normalized;
};

const loadServiceAccountFromEnv = (): ServiceAccount | null => {
  const rawJson = (process.env.FIREBASE_SERVICE_ACCOUNT_JSON || '').trim();
  if (rawJson) {
    try {
      const parsed = JSON.parse(rawJson) as Record<string, unknown>;
      const projectId = String(parsed.project_id || parsed.projectId || '').trim();
      const clientEmail = String(parsed.client_email || parsed.clientEmail || '').trim();
      const privateKey = normalizePrivateKey(
        String(parsed.private_key || parsed.privateKey || ''),
      );
      if (projectId && clientEmail && privateKey) {
        return { projectId, clientEmail, privateKey };
      }
    } catch {
      console.warn('FIREBASE_SERVICE_ACCOUNT_JSON inválido; usando inicialização padrão.');
    }
  }

  const projectId = (process.env.FIREBASE_PROJECT_ID || '').trim();
  const clientEmail = (process.env.FIREBASE_CLIENT_EMAIL || '').trim();
  const privateKey = normalizePrivateKey(process.env.FIREBASE_PRIVATE_KEY || '');
  if (projectId && clientEmail && privateKey) {
    return { projectId, clientEmail, privateKey };
  }

  return null;
};

let cachedAuth: ReturnType<typeof getAuth> | null = null;

export const getAdminAuth = (): ReturnType<typeof getAuth> => {
  if (cachedAuth) return cachedAuth;
  if (!getApps().length) {
    const serviceAccount = loadServiceAccountFromEnv();
    const projectId = serviceAccount?.projectId || loadFirebaseProjectId();
    let initialized = false;
    if (serviceAccount) {
      try {
        initializeApp({
          credential: cert(serviceAccount),
          projectId,
        });
        initialized = true;
      } catch (err) {
        console.warn(
          'Credencial Firebase Admin de ambiente inválida; usando inicialização padrão.',
          err instanceof Error ? err.message : err,
        );
      }
    }
    if (!initialized) {
      initializeApp(projectId ? { projectId } : undefined);
    }
  }
  cachedAuth = getAuth();
  return cachedAuth;
};

export const adminAuth = {
  verifyIdToken: (...args: Parameters<ReturnType<typeof getAuth>['verifyIdToken']>) =>
    getAdminAuth().verifyIdToken(...args),
};
