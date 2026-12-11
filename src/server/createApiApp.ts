import 'dotenv/config';
import fs from 'node:fs';
import path from 'node:path';
import express from 'express';
import { GoogleGenAI } from '@google/genai';
import {
  checkFirstAccessResendCooldown,
  createFirstAccessChallenge,
  createMasterAssistedFirstAccessCode,
  dispatchAccessApprovedNotifications,
  dispatchFirstAccessVerificationCode,
  dispatchVerificationTestCode,
  type FirstAccessChannel,
  FIRST_ACCESS_RESEND_COOLDOWN_MS,
  getVerificationDeliveryConfigStatus,
  isValidFirstAccessDestination,
  listDeliveryAttempts,
  markFirstAccessResendCooldown,
  maskEmailAddress,
  maskPhoneNumber,
  normalizeFirstAccessDestination,
  verifyFirstAccessChallenge,
} from './verificationDelivery.js';
import {
  formatMessageWithButtonsForWhatsapp,
  sanitizeMessageButtons,
} from '../utils/crmMessageButtons.js';
import { type AuthRequest, requireAuth } from '../middleware/auth.js';
import {
  getOrCreateUser,
  listCompaniesByUserUid,
  TenantOwnershipError,
  upsertCompanyForUserUid,
} from '../db/users.js';
import {
  formatCpf,
  getCpfFiscalRegion,
  onlyDigits,
  validateCnpj,
  validateCpf,
} from '../utils/brDocuments.js';
import {
  normalizeBrasilApiCnpj,
  normalizeCnpjWsResponse,
  RFB_CPF_OFFICIAL_URL,
  type RfbCnpjData,
} from '../utils/receitaFederal.js';
import {
  canRoleManageCertificates,
  generateDemoA1Pfx,
  isValidCertificateId,
  sharedA1Vault,
} from './certVault.js';
import {
  BRAZIL_STATE_PORTALS,
  buildRequiredCertidoesCatalog,
  normalizeUf,
  validateCertidaoQuery,
} from '../utils/certidoes.js';
import {
  fetchInfosimplesOfficialCertidao,
  fetchSerproOfficialCnd,
  getCertidoesApiStatus,
  type OfficialApiProviderId,
  testConfiguredApisLive,
} from './certidoesApiProviders.js';
import { sharedApiCredentialsVault } from './apiCredentialsVault.js';
import {
  interpretVoiceFormCommandWithGemini,
  transcribeVoiceAudioWithGemini,
} from './voiceFormAiService.js';
import type { VoiceFormContext, VoiceTurnMemory } from '../types/voiceForm.js';
import {
  listIntelligenceSyncRuns,
  queryIntelligenceItems,
  recordIntelligenceItemAccess,
} from '../db/intelligence.js';
import type {
  IntelligenceFilterCategory,
  IntelligenceMediaType,
} from './intelligenceClassifier.js';
import {
  authorizeCronTriggerRequest,
  extractCronTokenFromHeaders,
} from './intelligenceCronJob.js';
import {
  checkRecoveryDispatchRateLimit,
  createRecoveryChallengeToken,
  dispatchRecoveryCode,
  isValidServerRecoveryDestination,
  normalizeServerRecoveryDestination,
  type ServerRecoveryChannel,
  verifyRecoveryChallengeToken,
} from './passwordRecoveryService.js';
import {
  getIntelligenceCronMeta,
  getIntelligenceCronStatus,
  getIntelligenceInternalCronSecret,
  runIntelligenceSync,
  startIntelligenceCronWorker,
  stopIntelligenceCronWorker,
} from './intelligenceCurator.js';
import {
  evaluateServerAuthorization,
  getCompanyAccessPolicy,
  listGovernanceAuditEntries,
  sanitizeGranularPermissionsInput,
  saveCompanyAccessPolicy,
} from './governancePolicy.js';
import {
  canRoleManageTutorialPolicies,
  evaluateTutorialServerAuthorization,
  getClientTutorialPolicy,
  listTutorialGovernanceAudit,
  saveClientTutorialPolicy,
} from './tutorialPolicy.js';
import type { ClientActionKey, ClientModuleKey, ClientStatus } from '../types/apex.js';
import {
  type CrmCopilotAction,
  generateFlowWithGemini,
  optimizeFlowWithGemini,
  runCrmApexCopilot,
  runCrmGeminiChat,
  suggestFlowTimingWithGemini,
} from './crmApexWorker.js';
import {
  isServerlessRuntime,
  resolveConfiguredCronSecret,
} from './runtimePaths.js';
import { isSafeExternalUrl } from './urlSafety.js';

let whatsappQrServicePromise: Promise<typeof import('./whatsappQrService.js')> | null = null;
const loadWhatsappQrService = () => {
  if (!whatsappQrServicePromise) {
    whatsappQrServicePromise = import('./whatsappQrService.js');
  }
  return whatsappQrServicePromise;
};

const isSameOriginApiMutation = (req: express.Request): boolean => {
  const requestedWith = String(req.headers['x-requested-with'] || '').trim().toLowerCase();
  if (requestedWith === 'apex-ui') return true;
  const rawHost = String(req.headers['x-forwarded-host'] || req.headers.host || '').trim();
  const host = rawHost.split(',')[0].trim().toLowerCase();
  if (!host) return false;
  const origin = typeof req.headers.origin === 'string' ? req.headers.origin.trim() : '';
  if (origin) {
    try {
      if (new URL(origin).host.toLowerCase() === host) return true;
    } catch {
      return false;
    }
  }
  const referer = typeof req.headers.referer === 'string' ? req.headers.referer.trim() : '';
  if (referer) {
    try {
      if (new URL(referer).host.toLowerCase() === host) return true;
    } catch {
      return false;
    }
  }
  return false;
};

const extractRequestIp = (req: express.Request): string => {
  const forwarded = req.headers['x-forwarded-for'];
  const rawForwarded = Array.isArray(forwarded) ? forwarded[0] : forwarded;
  const firstForwarded =
    typeof rawForwarded === 'string' && rawForwarded.trim()
      ? rawForwarded.split(',')[0].trim()
      : '';
  const rawIp =
    firstForwarded ||
    (typeof req.ip === 'string' ? req.ip : '') ||
    req.socket?.remoteAddress ||
    '127.0.0.1';
  const normalizedIp = rawIp.startsWith('::ffff:') ? rawIp.slice(7) : rawIp;
  return normalizedIp === '::1' ? '127.0.0.1' : normalizedIp || '127.0.0.1';
};

const isSafeExternalHttpsUrl = (rawUrl: string): boolean =>
  isSafeExternalUrl(rawUrl, { allowHttp: false });

const GOVERNANCE_ALLOWED_ROLES = new Set([
  'admin',
  'auditor',
  'auditor_master',
  'contador',
  'master',
]);

async function fetchRfbCnpjFromAllowlistedMirrors(
  cleanCnpj: string,
): Promise<{ data?: RfbCnpjData; notFound?: boolean }> {
  const mirrors: Array<{
    url: string;
    label: string;
    parse: (raw: Record<string, unknown>) => RfbCnpjData;
  }> = [
    {
      url: `https://brasilapi.com.br/api/cnpj/v1/${cleanCnpj}`,
      label: 'Receita Federal (BrasilAPI)',
      parse: (raw) => normalizeBrasilApiCnpj(raw, 'Receita Federal (BrasilAPI)'),
    },
    {
      url: `https://publica.cnpj.ws/cnpj/${cleanCnpj}`,
      label: 'Receita Federal (CNPJ.ws)',
      parse: (raw) => normalizeCnpjWsResponse(raw, 'Receita Federal (CNPJ.ws)'),
    },
    {
      url: `https://minhareceita.org/${cleanCnpj}`,
      label: 'Receita Federal (Minha Receita)',
      parse: (raw) => normalizeBrasilApiCnpj(raw, 'Receita Federal (Minha Receita)'),
    },
  ];

  let sawNotFound = false;
  for (const mirror of mirrors) {
    try {
      const response = await fetch(mirror.url, {
        headers: {
          Accept: 'application/json',
          'User-Agent': 'APEX-Contabilidade/1.0',
        },
        signal: AbortSignal.timeout(7000),
      });
      if (response.status === 404) {
        sawNotFound = true;
        continue;
      }
      if (!response.ok) {
        continue;
      }
      const raw = (await response.json()) as Record<string, unknown>;
      const normalized = mirror.parse(raw);
      if (normalized.razaoSocial || normalized.cnpj) {
        return { data: normalized };
      }
    } catch {
      // Try next mirror
    }
  }
  return { notFound: sawNotFound };
}

export function createApiApp(): express.Express {
  const app = express();

  app.disable('x-powered-by');
  app.set('trust proxy', 1);
  app.use((req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    if (req.path.startsWith('/api/')) {
      res.setHeader('Cache-Control', 'no-store');
    }
    next();
  });
  app.use(express.json({ limit: isServerlessRuntime() ? '4mb' : '25mb' }));

  app.get('/api/health', (_req, res) => {
    res.json({
      ok: true,
      service: 'apex-cloudsql-api',
      runtime: isServerlessRuntime() ? 'vercel-serverless' : 'node-server',
    });
  });

  app.get('/api/signature/client-meta', (req, res) => {
    const normalizedIp = extractRequestIp(req);
    const userAgent =
      typeof req.headers['user-agent'] === 'string'
        ? req.headers['user-agent'].slice(0, 320)
        : 'Navegador web';

    res.json({
      ok: true,
      ip: normalizedIp,
      serverTimestampIso: new Date().toISOString(),
      userAgent,
    });
  });

  const extractCertActor = (req: express.Request) => {
    const body = (req.body && typeof req.body === 'object' ? req.body : {}) as Record<string, unknown>;
    const headerRole = typeof req.headers['x-apex-role'] === 'string' ? req.headers['x-apex-role'].trim() : '';
    const bodyRole = typeof body.actorRole === 'string' ? body.actorRole.trim() : '';
    const headerActor = typeof req.headers['x-apex-actor'] === 'string' ? req.headers['x-apex-actor'].trim() : '';
    const bodyActor = typeof body.actorName === 'string' ? body.actorName.trim() : '';
    const actorRole = (bodyRole || headerRole || 'admin').slice(0, 40);
    const actorName = (bodyActor || headerActor || 'Administrador').slice(0, 120);
    return { actorRole, actorName };
  };

  app.get('/api/certificates/a1', (_req, res) => {
    res.json({
      ok: true,
      persistentStorage: sharedA1Vault.isPersistentStorageEnabled(),
      certificates: sharedA1Vault.listPublicMetadata(),
    });
  });

  app.get('/api/certificates/a1/logs', (req, res) => {
    const certId = typeof req.query.certId === 'string' ? req.query.certId.trim() : undefined;
    const companyId = typeof req.query.companyId === 'string' ? req.query.companyId.trim() : undefined;
    const limit = typeof req.query.limit === 'string' ? Number(req.query.limit) : 80;
    return res.json({
      ok: true,
      logs: sharedA1Vault.listUsageLogs({
        certId: certId || undefined,
        companyId: companyId || undefined,
        limit: Number.isFinite(limit) ? limit : 80,
      }),
    });
  });

  app.post('/api/certificates/a1', (req, res) => {
    if (!isSameOriginApiMutation(req)) {
      return res.status(403).json({
        ok: false,
        error: 'Origem da requisição não autorizada para cadastrar certificados digitais.',
      });
    }
    const { actorRole, actorName } = extractCertActor(req);
    if (!canRoleManageCertificates(actorRole)) {
      return res.status(403).json({
        ok: false,
        error: 'Usuário sem permissão para cadastrar ou gerenciar certificados digitais.',
      });
    }
    try {
      const { pfxBase64, password, fileName, label, companyId, companyName } = req.body || {};
      if (typeof pfxBase64 !== 'string' || !pfxBase64.trim()) {
        return res.status(400).json({ ok: false, error: 'Envie o arquivo de certificado A1 (.pfx ou .p12).' });
      }
      if (typeof password !== 'string') {
        return res.status(400).json({ ok: false, error: 'Informe a senha do certificado A1 para validá-lo e salvá-lo.' });
      }
      const certificate = sharedA1Vault.hostCertificate({
        pfxBase64,
        password,
        fileName: typeof fileName === 'string' ? fileName : 'certificado-a1.pfx',
        label: typeof label === 'string' ? label : undefined,
        companyId: typeof companyId === 'string' ? companyId : undefined,
        companyName: typeof companyName === 'string' ? companyName : undefined,
        actorName,
        actorRole,
        ip: extractRequestIp(req),
      });
      return res.status(201).json({ ok: true, certificate });
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Falha ao validar certificado A1.';
      sharedA1Vault.recordUsageLog({
        action: 'erro_validacao',
        status: 'erro',
        certType: 'a1',
        certLabel: typeof req.body?.label === 'string' && req.body.label.trim() ? req.body.label.trim() : 'Upload A1',
        actorName,
        actorRole,
        ip: extractRequestIp(req),
        detail: message,
      });
      return res.status(400).json({ ok: false, error: message });
    }
  });

  app.put('/api/certificates/a1/:id/replace', (req, res) => {
    if (!isSameOriginApiMutation(req)) {
      return res.status(403).json({
        ok: false,
        error: 'Origem da requisição não autorizada para substituir certificados digitais.',
      });
    }
    const { actorRole, actorName } = extractCertActor(req);
    if (!canRoleManageCertificates(actorRole)) {
      return res.status(403).json({
        ok: false,
        error: 'Usuário sem permissão para substituir certificados digitais.',
      });
    }
    if (!isValidCertificateId(req.params.id)) {
      return res.status(400).json({ ok: false, error: 'Identificador de certificado inválido.' });
    }
    try {
      const { pfxBase64, password, fileName, label, companyId, companyName, reason } = req.body || {};
      if (typeof pfxBase64 !== 'string' || !pfxBase64.trim()) {
        return res.status(400).json({ ok: false, error: 'Envie o novo arquivo .pfx ou .p12 para substituição.' });
      }
      if (typeof password !== 'string') {
        return res.status(400).json({ ok: false, error: 'Informe a senha do novo certificado A1.' });
      }
      const certificate = sharedA1Vault.replaceCertificate(req.params.id, {
        pfxBase64,
        password,
        fileName: typeof fileName === 'string' ? fileName : 'certificado-a1-renovado.pfx',
        label: typeof label === 'string' ? label : undefined,
        companyId: typeof companyId === 'string' ? companyId : undefined,
        companyName: typeof companyName === 'string' ? companyName : undefined,
        reason: typeof reason === 'string' ? reason : undefined,
        actorName,
        actorRole,
        ip: extractRequestIp(req),
      });
      return res.json({ ok: true, certificate });
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Não foi possível substituir o certificado A1.';
      return res.status(400).json({ ok: false, error: message });
    }
  });

  app.post('/api/certificates/a1/demo', (req, res) => {
    if (!isSameOriginApiMutation(req)) {
      return res.status(403).json({
        ok: false,
        error: 'Origem da requisição não autorizada.',
      });
    }
    const { actorRole, actorName } = extractCertActor(req);
    if (!canRoleManageCertificates(actorRole)) {
      return res.status(403).json({
        ok: false,
        error: 'Usuário sem permissão para gerar certificados digitais.',
      });
    }
    try {
      const { holderName, documentDigits, label, companyId, companyName } = req.body || {};
      const cleanName =
        typeof holderName === 'string' && holderName.trim()
          ? holderName.trim().slice(0, 90)
          : 'ADENILSON DE LIMA LUNA';
      const cleanDigits =
        typeof documentDigits === 'string' ? documentDigits.replace(/\D/g, '').slice(0, 14) : '';
      const oneTimePwd = `demo-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
      const pfx = generateDemoA1Pfx({
        holderName: cleanName,
        documentDigits: cleanDigits,
        password: oneTimePwd,
      });
      const certificate = sharedA1Vault.hostCertificate({
        pfxBase64: pfx.toString('base64'),
        password: oneTimePwd,
        fileName: 'certificado-a1-homologacao.pfx',
        label:
          typeof label === 'string' && label.trim()
            ? label.trim().slice(0, 90)
            : `${cleanName} (A1 Homologação)`,
        companyId: typeof companyId === 'string' ? companyId : undefined,
        companyName: typeof companyName === 'string' ? companyName : undefined,
        actorName,
        actorRole,
        ip: extractRequestIp(req),
        isDemo: true,
      });
      return res.status(201).json({ ok: true, certificate });
    } catch (err) {
      const message =
        err instanceof Error ? err.message : 'Não foi possível gerar o certificado A1 de homologação.';
      return res.status(500).json({ ok: false, error: message });
    }
  });

  app.get('/api/certificates/a1/:id/validate', (req, res) => {
    if (!isValidCertificateId(req.params.id)) {
      return res.status(400).json({ ok: false, error: 'Identificador de certificado inválido.' });
    }
    const report = sharedA1Vault.validateHostedCertificate(req.params.id);
    if (!report) {
      return res.status(404).json({
        ok: false,
        error: 'Certificado A1 não encontrado no cofre do servidor.',
      });
    }
    return res.json({ ok: true, report });
  });

  app.post('/api/certificates/a1/:id/default', (req, res) => {
    if (!isSameOriginApiMutation(req)) {
      return res.status(403).json({ ok: false, error: 'Origem da requisição não autorizada.' });
    }
    const { actorRole, actorName } = extractCertActor(req);
    if (!canRoleManageCertificates(actorRole)) {
      return res.status(403).json({
        ok: false,
        error: 'Usuário sem permissão para alterar o certificado padrão.',
      });
    }
    if (!isValidCertificateId(req.params.id)) {
      return res.status(400).json({ ok: false, error: 'Identificador de certificado inválido.' });
    }
    const updated = sharedA1Vault.setDefault(req.params.id, {
      actorName,
      actorRole,
      ip: extractRequestIp(req),
    });
    if (!updated) {
      return res.status(404).json({ ok: false, error: 'Certificado A1 não encontrado.' });
    }
    return res.json({ ok: true, certificate: updated });
  });

  app.delete('/api/certificates/a1/:id', (req, res) => {
    if (!isSameOriginApiMutation(req)) {
      return res.status(403).json({ ok: false, error: 'Origem da requisição não autorizada.' });
    }
    const { actorRole, actorName } = extractCertActor(req);
    if (!canRoleManageCertificates(actorRole)) {
      return res.status(403).json({
        ok: false,
        error: 'Usuário sem permissão para remover certificados digitais.',
      });
    }
    if (!isValidCertificateId(req.params.id)) {
      return res.status(400).json({ ok: false, error: 'Identificador de certificado inválido.' });
    }
    const removed = sharedA1Vault.removeCertificate(req.params.id, {
      actorName,
      actorRole,
      ip: extractRequestIp(req),
    });
    if (!removed) {
      return res.status(404).json({ ok: false, error: 'Certificado A1 não encontrado.' });
    }
    return res.json({ ok: true });
  });

  app.post('/api/certificates/a1/sign', async (req, res) => {
    if (!isSameOriginApiMutation(req)) {
      return res.status(403).json({ ok: false, error: 'Origem da requisição não autorizada para assinatura.' });
    }
    const { actorRole, actorName } = extractCertActor(req);
    if (!canRoleManageCertificates(actorRole)) {
      return res.status(403).json({
        ok: false,
        error: 'Usuário sem permissão para assinar documentos com o certificado do escritório.',
      });
    }
    try {
      const {
        certId,
        pdfBase64,
        protocol,
        placement,
        reason,
        location,
        companyId,
        companyName,
        documentName,
      } = req.body || {};
      if (typeof pdfBase64 !== 'string' || !pdfBase64.trim()) {
        return res.status(400).json({ ok: false, error: 'Documento PDF não informado para assinatura.' });
      }
      if (typeof certId === 'string' && certId.trim() && !isValidCertificateId(certId)) {
        return res.status(400).json({ ok: false, error: 'Identificador de certificado inválido.' });
      }
      const signerIp = extractRequestIp(req);
      const signed = await sharedA1Vault.signPdfWithHostedA1({
        certId: typeof certId === 'string' && certId.trim() ? certId.trim() : undefined,
        pdfBase64,
        protocol:
          typeof protocol === 'string' && protocol.trim()
            ? protocol.trim().slice(0, 40)
            : `ASS-${new Date().getUTCFullYear()}-${String(Math.floor(Math.random() * 9000) + 1000)}`,
        signerIp,
        placement: placement && typeof placement === 'object' ? placement : undefined,
        reason: typeof reason === 'string' ? reason.slice(0, 140) : undefined,
        location: typeof location === 'string' ? location.slice(0, 100) : undefined,
        actorName,
        actorRole,
        companyId: typeof companyId === 'string' ? companyId : undefined,
        companyName: typeof companyName === 'string' ? companyName : undefined,
        documentName: typeof documentName === 'string' ? documentName : undefined,
      });

      return res.json({
        ok: true,
        signedPdfBase64: Buffer.from(signed.signedPdfBytes).toString('base64'),
        cmsSignatureBase64: signed.cmsSignatureBase64,
        pdfSha256Hex: signed.pdfSha256Hex,
        signedAtIso: signed.signedAtIso,
        signerIp,
        certificate: signed.certificate,
        placement: signed.placement,
      });
    } catch (err) {
      const message =
        err instanceof Error ? err.message : 'Não foi possível assinar o documento com Certificado A1.';
      return res.status(400).json({ ok: false, error: message });
    }
  });

  app.post('/api/certificates/a3/log', (req, res) => {
    if (!isSameOriginApiMutation(req)) {
      return res.status(403).json({ ok: false, error: 'Origem da requisição não autorizada.' });
    }
    const { actorRole, actorName } = extractCertActor(req);
    const body = (req.body || {}) as Record<string, unknown>;
    const allowedActions = new Set([
      'cadastro',
      'substituicao',
      'preparo_a3',
      'importacao_a3',
      'erro_validacao',
    ]);
    const rawAction = typeof body.action === 'string' ? body.action.trim() : 'preparo_a3';
    const action = (allowedActions.has(rawAction) ? rawAction : 'preparo_a3') as
      | 'cadastro'
      | 'substituicao'
      | 'preparo_a3'
      | 'importacao_a3'
      | 'erro_validacao';
    const status =
      body.status === 'bloqueado' || body.status === 'erro' ? body.status : 'sucesso';

    const entry = sharedA1Vault.recordUsageLog({
      action,
      status,
      certType: 'a3',
      certId: 'token-a3',
      certLabel: typeof body.certLabel === 'string' ? body.certLabel : 'Token / Cartão A3',
      actorName,
      actorRole,
      companyId: typeof body.companyId === 'string' ? body.companyId : undefined,
      companyName: typeof body.companyName === 'string' ? body.companyName : undefined,
      documentName: typeof body.documentName === 'string' ? body.documentName : undefined,
      protocol: typeof body.protocol === 'string' ? body.protocol : undefined,
      ip: extractRequestIp(req),
      detail: typeof body.detail === 'string' ? body.detail : undefined,
    });
    return res.status(201).json({ ok: true, log: entry });
  });

  app.get('/api/rfb/cnpj/:cnpj', async (req, res) => {
    const cleanCnpj = onlyDigits(req.params.cnpj);
    if (!/^\d{14}$/.test(cleanCnpj) || !validateCnpj(cleanCnpj)) {
      return res.status(400).json({
        ok: false,
        error: 'CNPJ inválido. Informe 14 dígitos válidos conforme validação da Receita Federal.',
      });
    }

    const result = await fetchRfbCnpjFromAllowlistedMirrors(cleanCnpj);
    if (result.data) {
      return res.json({ ok: true, data: result.data });
    }
    if (result.notFound) {
      return res.status(404).json({
        ok: false,
        error: 'CNPJ não encontrado na base pública da Receita Federal.',
      });
    }
    return res.status(502).json({
      ok: false,
      error: 'Serviços públicos da Receita Federal temporariamente indisponíveis. Tente novamente.',
    });
  });

  app.get('/api/rfb/cpf/:cpf', async (req, res) => {
    const cleanCpf = onlyDigits(req.params.cpf);
    if (!/^\d{11}$/.test(cleanCpf) || !validateCpf(cleanCpf)) {
      return res.status(400).json({
        ok: false,
        error: 'CPF inválido. Confira os 11 dígitos e os dígitos verificadores.',
      });
    }

    const regiaoFiscal = getCpfFiscalRegion(cleanCpf) || {
      code: Number(cleanCpf[8]),
      states: 'BR',
      description: 'Região Fiscal RFB',
    };

    const configuredUrl = (process.env.RFB_CPF_API_URL || '').trim();
    const configuredToken = (process.env.RFB_CPF_API_TOKEN || '').trim();

    if (configuredUrl && configuredToken && isSafeExternalHttpsUrl(configuredUrl)) {
      try {
        const endpoint = configuredUrl.includes('{cpf}')
          ? configuredUrl.replace('{cpf}', cleanCpf)
          : `${configuredUrl.replace(/\/$/, '')}/${cleanCpf}`;

        if (isSafeExternalHttpsUrl(endpoint)) {
          const upstream = await fetch(endpoint, {
            headers: {
              Accept: 'application/json',
              Authorization: `Bearer ${configuredToken}`,
            },
            signal: AbortSignal.timeout(7000),
          });
          if (upstream.ok) {
            const payload = (await upstream.json()) as Record<string, unknown>;
            const nome = String(payload.nome || payload.name || '').trim();
            const situacaoCadastral = String(
              payload.situacao || payload.situacao_cadastral || payload.status || 'REGULAR',
            ).trim();
            const dataNascimento = String(
              payload.nascimento || payload.data_nascimento || '',
            ).trim();
            return res.json({
              ok: true,
              data: {
                cpfFormatado: formatCpf(cleanCpf),
                valid: true,
                regiaoFiscal,
                nome: nome || undefined,
                situacaoCadastral: situacaoCadastral || undefined,
                dataNascimento: dataNascimento || undefined,
                fonte: 'Receita Federal (API configurada)',
                lgpdRestricted: false,
                consultaOficialUrl: RFB_CPF_OFFICIAL_URL,
                message: nome
                  ? `CPF validado e dados retornados (${situacaoCadastral}).`
                  : `CPF validado na Receita Federal (${regiaoFiscal.description}).`,
                consultadoEm: new Date().toISOString(),
              },
            });
          }
        }
      } catch {
        // Fall through to standard RFB validation response
      }
    }

    return res.json({
      ok: true,
      data: {
        cpfFormatado: formatCpf(cleanCpf),
        valid: true,
        regiaoFiscal,
        fonte: 'Validação RFB (Dígitos & Região Fiscal)',
        lgpdRestricted: true,
        consultaOficialUrl: RFB_CPF_OFFICIAL_URL,
        message: `CPF válido na Receita Federal (${regiaoFiscal.description}). Devido à LGPD, dados pessoais de CPF não são expostos em API pública aberta; utilize o link oficial da RFB ou configure uma API conveniada.`,
        consultadoEm: new Date().toISOString(),
      },
    });
  });

  const canRoleAccessInternalPessoal = (role: string): boolean => {
    const normalized = String(role || '').trim().toLowerCase();
    return ['auditor', 'admin', 'contador', 'rh', 'funcionario'].includes(normalized);
  };

  app.get('/api/pessoal/cpf-lookup/:cpf', async (req, res) => {
    const { actorRole } = extractCertActor(req);
    if (!canRoleAccessInternalPessoal(actorRole)) {
      return res.status(403).json({
        ok: false,
        error: 'Acesso restrito à equipe interna do escritório APEX.',
      });
    }

    const cleanCpf = onlyDigits(req.params.cpf);
    if (!/^\d{11}$/.test(cleanCpf) || !validateCpf(cleanCpf)) {
      return res.status(400).json({
        ok: false,
        error: 'CPF inválido. Verifique os 11 dígitos e os dígitos verificadores.',
      });
    }

    const regiaoFiscal = getCpfFiscalRegion(cleanCpf) || {
      code: Number(cleanCpf[8]),
      states: 'BR',
      description: 'Região Fiscal RFB',
    };

    const officialLinks = {
      rfbCpf: RFB_CPF_OFFICIAL_URL,
      qualificacaoEsocial:
        'https://consultacadastral.inss.gov.br/Esocial/pages/index.xhtml',
      esocialWeb: 'https://login.esocial.gov.br/',
    };

    const providers: Array<{ url: string; token: string; label: string }> = [
      {
        url: (process.env.ESOCIAL_CPF_API_URL || '').trim(),
        token: (process.env.ESOCIAL_CPF_API_TOKEN || '').trim(),
        label: 'eSocial / Qualificação Cadastral (API Oficial Configurada)',
      },
      {
        url: (process.env.RFB_CPF_API_URL || '').trim(),
        token: (process.env.RFB_CPF_API_TOKEN || '').trim(),
        label: 'Receita Federal (API Conveniada Configurada)',
      },
    ];

    for (const provider of providers) {
      if (!provider.url || !provider.token || !isSafeExternalHttpsUrl(provider.url)) {
        continue;
      }
      try {
        const endpoint = provider.url.includes('{cpf}')
          ? provider.url.replace('{cpf}', cleanCpf)
          : `${provider.url.replace(/\/$/, '')}/${cleanCpf}`;
        if (!isSafeExternalHttpsUrl(endpoint)) continue;

        const upstream = await fetch(endpoint, {
          headers: {
            Accept: 'application/json',
            Authorization: `Bearer ${provider.token}`,
          },
          signal: AbortSignal.timeout(7000),
        });
        if (!upstream.ok) continue;

        const payload = (await upstream.json()) as Record<string, unknown>;
        const nome = String(payload.nome || payload.name || '').trim();
        const dataNascimento = String(
          payload.data_nascimento || payload.nascimento || payload.birthDate || '',
        ).trim();
        const pis = String(payload.pis || payload.nis || '').trim();
        const nomeMae = String(payload.nome_mae || payload.mae || '').trim();
        const situacaoCadastral = String(
          payload.situacao || payload.situacao_cadastral || payload.status || 'REGULAR',
        ).trim();

        return res.json({
          ok: true,
          data: {
            cpfFormatado: formatCpf(cleanCpf),
            valid: true,
            regiaoFiscal,
            nome: nome || undefined,
            dataNascimento: dataNascimento || undefined,
            pis: pis || undefined,
            nomeMae: nomeMae || undefined,
            situacaoCadastral,
            fonte: provider.label,
            lgpdRestricted: false,
            officialLinks,
            message: nome
              ? `Dados retornados via ${provider.label} (Situação: ${situacaoCadastral}). Confira antes de salvar.`
              : `CPF validado em ${provider.label}.`,
            consultadoEm: new Date().toISOString(),
          },
        });
      } catch {
        // Try next configured provider or fall back cleanly
      }
    }

    return res.json({
      ok: true,
      data: {
        cpfFormatado: formatCpf(cleanCpf),
        valid: true,
        regiaoFiscal,
        fonte: 'Validação Matemática RFB + Base Interna APEX',
        lgpdRestricted: true,
        officialLinks,
        message:
          `CPF matematicamente válido na Receita Federal (${regiaoFiscal.description}). Por proteção da LGPD, o preenchimento automático externo requer convênio/API oficial (ESOCIAL_CPF_API_URL ou RFB_CPF_API_URL); dados internos de vínculos anteriores serão aproveitados automaticamente quando existirem.`,
        consultadoEm: new Date().toISOString(),
      },
    });
  });

  app.post('/api/pessoal/esocial/validate-and-transmit', async (req, res) => {
    if (!isSameOriginApiMutation(req)) {
      return res.status(403).json({ ok: false, error: 'Origem da requisição não autorizada.' });
    }
    const { actorRole, actorName } = extractCertActor(req);
    if (!canRoleAccessInternalPessoal(actorRole)) {
      return res.status(403).json({
        ok: false,
        error: 'Somente colaboradores internos autorizados do escritório APEX podem validar ou transmitir eventos do eSocial.',
      });
    }

    const body = (req.body && typeof req.body === 'object' ? req.body : {}) as Record<string, unknown>;
    const codigoEvento = String(body.codigoEvento || '').trim();
    const empresaDocumento = onlyDigits(String(body.empresaDocumento || ''));
    const empresaNome = String(body.empresaNome || '').trim();
    const competencia = String(body.competencia || '').trim();
    const ambiente = body.ambiente === 'producao' ? 'producao' : 'producao_restrita';
    const xmlPayload = String(body.xmlPayload || '').trim();
    const certificadoId = String(body.certificadoId || '').trim();
    const procuracaoInfo = String(body.procuracaoInfo || '').trim();

    const errors: string[] = [];
    const validations: string[] = [];

    if (!/^S-\d{4}$/.test(codigoEvento)) {
      errors.push('Código de evento eSocial inválido (esperado formato S-XXXX).');
    } else {
      validations.push(`Leiaute eSocial S-1.3 reconhecido para evento ${codigoEvento}.`);
    }

    const validDoc =
      (empresaDocumento.length === 14 && validateCnpj(empresaDocumento)) ||
      (empresaDocumento.length === 11 && validateCpf(empresaDocumento));
    if (!validDoc) {
      errors.push('CNPJ/CPF da empresa empregadora inválido para transmissão.');
    } else {
      validations.push(`Empregador verificado (${empresaNome || empresaDocumento}).`);
    }

    if (!xmlPayload.includes('<eSocial') || !xmlPayload.includes('</eSocial>')) {
      errors.push('Estrutura XML do evento eSocial incompleta ou malformada.');
    } else {
      validations.push('Envelope XML S-1.3 íntegro e pronto para assinatura.');
    }

    let certTitular = '';
    if (certificadoId && isValidCertificateId(certificadoId)) {
      const report = sharedA1Vault.validateHostedCertificate(certificadoId);
      const certMeta = sharedA1Vault
        .listPublicMetadata()
        .find((item) => item.id === certificadoId);
      if (!report || !report.canSign || !certMeta) {
        errors.push(
          `Certificado digital selecionado indisponível ou vencido: ${report?.message || 'verifique o cofre de certificados'}.`,
        );
      } else {
        certTitular = certMeta.subjectCn || certMeta.label;
        validations.push(
          `Certificado A1 válido verificado no cofre criptografado (${certTitular}).`,
        );
        sharedA1Vault.recordUsageLog({
          action: 'assinatura_a1',
          status: 'sucesso',
          certType: 'a1',
          certId: certificadoId,
          certLabel: certTitular,
          actorName,
          actorRole,
          companyName: empresaNome || empresaDocumento,
          documentName: `eSocial ${codigoEvento} · ${empresaNome || empresaDocumento} (${competencia})`,
          ip: extractRequestIp(req),
          detail: `Validação e preparação de lote eSocial (${ambiente}).`,
        });
      }
    } else if (procuracaoInfo) {
      validations.push(`Procuração eletrônica vinculada: ${procuracaoInfo}.`);
    } else {
      errors.push(
        'Vincule um certificado digital A1/A3 válido ou procuração eletrônica do empregador antes da transmissão.',
      );
    }

    if (errors.length > 0) {
      return res.json({
        ok: true,
        officialConfirmed: false,
        status: 'erro_validacao',
        validations,
        rejeicoes: errors,
        certificadoTitular: certTitular || undefined,
        message: 'Falha na validação técnica pré-transmissão. Corrija os pontos listados antes do reenvio.',
      });
    }

    // Check if an official government/gateway eSocial WebService is configured via server env
    const esocialWsUrl = (process.env.ESOCIAL_WEBSERVICE_URL || '').trim();
    const esocialWsToken = (process.env.ESOCIAL_WEBSERVICE_TOKEN || '').trim();

    if (esocialWsUrl && isSafeExternalHttpsUrl(esocialWsUrl)) {
      try {
        const upstream = await fetch(esocialWsUrl, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Accept: 'application/json',
            ...(esocialWsToken ? { Authorization: `Bearer ${esocialWsToken}` } : {}),
          },
          body: JSON.stringify({
            codigoEvento,
            empresaDocumento,
            competencia,
            ambiente,
            xmlPayload,
          }),
          signal: AbortSignal.timeout(12000),
        });

        const payload = (await upstream.json().catch(() => ({}))) as Record<string, unknown>;
        if (upstream.ok && payload.protocolo) {
          return res.json({
            ok: true,
            officialConfirmed: true,
            status: 'transmitido_confirmado',
            protocolo: String(payload.protocolo),
            recibo: payload.recibo ? String(payload.recibo) : undefined,
            validations,
            rejeicoes: [],
            certificadoTitular: certTitular || undefined,
            message: `Evento ${codigoEvento} confirmado pelo WebService oficial com protocolo ${String(payload.protocolo)}.`,
          });
        }

        const remoteError = String(
          payload.error || payload.mensagem || `HTTP ${upstream.status} do ambiente oficial eSocial.`,
        );
        return res.json({
          ok: true,
          officialConfirmed: false,
          status: 'rejeitado_governo',
          validations,
          rejeicoes: [remoteError],
          certificadoTitular: certTitular || undefined,
          message: `Rejeição retornada pelo ambiente externo: ${remoteError}`,
        });
      } catch (err) {
        return res.json({
          ok: true,
          officialConfirmed: false,
          status: 'aguardando_envio_oficial',
          validations,
          rejeicoes: [
            `Não foi possível contatar o WebService oficial do eSocial (${err instanceof Error ? err.message : 'erro de rede'}). O evento NÃO foi marcado como transmitido.`,
          ],
          certificadoTitular: certTitular || undefined,
          message: 'Sem confirmação oficial do governo. XML validado mantido em fila segura.',
        });
      }
    }

    // Strict integrity rule: NEVER mark an event as transmitted/accepted without official confirmation
    return res.json({
      ok: true,
      officialConfirmed: false,
      status: 'aguardando_envio_oficial',
      validations,
      rejeicoes: [],
      certificadoTitular: certTitular || undefined,
      message:
        'XML S-1.3 e credenciais validados com sucesso. Nenhum protocolo oficial foi gerado porque o conector mTLS/WebService oficial do eSocial (ESOCIAL_WEBSERVICE_URL) não está configurado neste servidor — baixe o XML validado para envio no Portal Web do eSocial ou configure a integração oficial.',
    });
  });

  app.post('/api/pessoal/esocial/query-protocol', async (req, res) => {
    if (!isSameOriginApiMutation(req)) {
      return res.status(403).json({ ok: false, error: 'Origem da requisição não autorizada.' });
    }
    const { actorRole } = extractCertActor(req);
    if (!canRoleAccessInternalPessoal(actorRole)) {
      return res.status(403).json({
        ok: false,
        error: 'Acesso restrito ao Departamento Pessoal interno da APEX.',
      });
    }
    const protocolo = String(req.body?.protocolo || '').trim();
    if (!protocolo) {
      return res.status(400).json({
        ok: false,
        error: 'Informe o número do protocolo oficial do eSocial para consulta.',
      });
    }
    const esocialWsUrl = (process.env.ESOCIAL_WEBSERVICE_URL || '').trim();
    if (!esocialWsUrl || !isSafeExternalHttpsUrl(esocialWsUrl)) {
      return res.json({
        ok: true,
        officialConfirmed: false,
        message:
          'Consulta direta de protocolo requer ESOCIAL_WEBSERVICE_URL configurado no servidor. Consulte o recibo diretamente no Portal Oficial do eSocial.',
      });
    }
    try {
      const targetUrl = `${esocialWsUrl.replace(/\/$/, '')}/protocolos/${encodeURIComponent(protocolo)}`;
      if (!isSafeExternalHttpsUrl(targetUrl)) {
        return res.status(400).json({ ok: false, error: 'Endpoint de consulta inválido.' });
      }
      const token = (process.env.ESOCIAL_WEBSERVICE_TOKEN || '').trim();
      const upstream = await fetch(targetUrl, {
        headers: {
          Accept: 'application/json',
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        signal: AbortSignal.timeout(10000),
      });
      const payload = (await upstream.json().catch(() => ({}))) as Record<string, unknown>;
      return res.json({
        ok: upstream.ok,
        officialConfirmed: Boolean(upstream.ok && payload.recibo),
        recibo: payload.recibo ? String(payload.recibo) : undefined,
        message: String(payload.mensagem || payload.message || `Retorno HTTP ${upstream.status}`),
      });
    } catch (err) {
      return res.status(502).json({
        ok: false,
        error: err instanceof Error ? err.message : 'Falha ao consultar protocolo oficial.',
      });
    }
  });

  app.post('/api/pessoal/ai-audit', async (req, res) => {
    if (!isSameOriginApiMutation(req)) {
      return res.status(403).json({ ok: false, error: 'Origem da requisição não autorizada.' });
    }
    const { actorRole } = extractCertActor(req);
    if (!canRoleAccessInternalPessoal(actorRole)) {
      return res.status(403).json({
        ok: false,
        error: 'Acesso restrito ao Departamento Pessoal interno do escritório APEX.',
      });
    }

    const apiKey = (process.env.GEMINI_API_KEY || '').trim();
    if (!apiKey) {
      return res.status(503).json({
        ok: false,
        error:
          'Parecer assistido por IA indisponível neste ambiente porque GEMINI_API_KEY não está configurada no servidor. A auditoria determinística de regras CLT/eSocial continua 100% operacional.',
      });
    }

    const body = (req.body && typeof req.body === 'object' ? req.body : {}) as Record<string, unknown>;
    const empresaNome = String(body.empresaNome || 'Carteira Consolidada APEX').slice(0, 140);
    const competencia = String(body.competencia || '').slice(0, 10);
    const resumoNumerico = String(body.resumoNumerico || '').slice(0, 2000);
    const achados = Array.isArray(body.achados) ? body.achados.slice(0, 25) : [];
    const pergunta = String(body.pergunta || '').slice(0, 600);

    try {
      const ai = new GoogleGenAI({
        apiKey,
        httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
      });
      const prompt = [
        'Você é um Auditor Trabalhista e Previdenciário Sênior atuando exclusivamente em apoio técnico ao Departamento Pessoal interno do escritório contábil APEX.',
        'REGRAS OBRIGATÓRIAS: (1) Responda em português do Brasil, de forma objetiva, clara e prática; (2) Cite base legal real (CLT, Lei 8.213/91, Decreto 3.048/99, Lei 15.270/2025, Portaria MTP 671/2021, eSocial S-1.3); (3) NUNCA invente números que não constem no contexto; (4) NUNCA sugira pular validações legais ou simular envios governamentais.',
        `Empresa / Escopo: ${empresaNome} | Competência: ${competencia || 'Atual'}`,
        resumoNumerico ? `Resumo numérico: ${resumoNumerico}` : '',
        achados.length > 0 ? `Achados da conferência preventiva:\n${JSON.stringify(achados, null, 2)}` : 'Nenhum achado crítico listado na auditoria determinística.',
        pergunta ? `Dúvida específica do analista de DP: ${pergunta}` : 'Elabore um plano de ação priorizado em até 5 itens práticos para regularizar os riscos antes do fechamento da folha e do eSocial.',
      ]
        .filter(Boolean)
        .join('\n\n');

      const response = await ai.models.generateContent({
        model: 'gemini-4-hydrogen',
        contents: prompt,
      });

      return res.json({
        ok: true,
        parecer: response.text || 'Sem parecer gerado pelo modelo.',
        geradoEm: new Date().toISOString(),
      });
    } catch (err) {
      return res.status(502).json({
        ok: false,
        error:
          err instanceof Error
            ? `Não foi possível obter o parecer da IA no momento: ${err.message}`
            : 'Falha ao consultar o serviço de análise trabalhista.',
      });
    }
  });

  app.post('/api/certidoes/consultar', async (req, res) => {
    if (!isSameOriginApiMutation(req)) {
      return res.status(403).json({
        ok: false,
        error: 'Origem da requisição não autorizada para consultar certidões.',
      });
    }
    const rawKind = req.body?.searchKind;
    const searchKind =
      rawKind === 'cpf' || rawKind === 'ie' || rawKind === 'cnpj' ? rawKind : 'cnpj';
    const documentValue =
      typeof req.body?.documentValue === 'string' ? req.body.documentValue : '';
    const uf = typeof req.body?.uf === 'string' ? req.body.uf : '';

    const validation = validateCertidaoQuery({
      searchKind,
      documentValue,
      uf,
    });

    if (!validation.ok) {
      return res.status(400).json({
        ok: false,
        error: validation.error || 'Dados inválidos para consulta de certidões.',
      });
    }

    if (validation.searchKind === 'cnpj') {
      const result = await fetchRfbCnpjFromAllowlistedMirrors(validation.cleanDigits);
      const resolvedUf = validation.uf || normalizeUf(result.data?.endereco?.uf);
      const statePortal = resolvedUf ? BRAZIL_STATE_PORTALS[resolvedUf] || null : null;

      return res.json({
        ok: true,
        searchKind: 'cnpj',
        documentoFormatado: validation.formattedDoc,
        uf: resolvedUf,
        rfb: result.data || null,
        statePortal,
        avisoBase: result.data
          ? undefined
          : result.notFound
            ? 'CNPJ não localizado na base pública da Receita Federal. Você ainda pode emitir o controle de certidões com os dados cadastrais.'
            : 'Serviços públicos da Receita Federal temporariamente indisponíveis. Consulta mantida com validação estrutural.',
      });
    }

    if (validation.searchKind === 'ie') {
      const statePortal = BRAZIL_STATE_PORTALS[validation.uf] || null;
      return res.json({
        ok: true,
        searchKind: 'ie',
        documentoFormatado: validation.formattedDoc,
        uf: validation.uf,
        rfb: null,
        statePortal,
        avisoBase: statePortal
          ? `Inscrição Estadual validada no formato da ${statePortal.sefazNome} (${statePortal.nome}).`
          : undefined,
      });
    }

    const regiaoFiscal = getCpfFiscalRegion(validation.cleanDigits);
    const statePortal = validation.uf ? BRAZIL_STATE_PORTALS[validation.uf] || null : null;
    return res.json({
      ok: true,
      searchKind: 'cpf',
      documentoFormatado: validation.formattedDoc,
      uf: validation.uf,
      rfb: null,
      regiaoFiscal,
      statePortal,
    });
  });

  app.get('/api/certidoes/integracoes', (_req, res) => {
    const effectiveEnv = sharedApiCredentialsVault.resolveEffectiveEnv(process.env);
    const status = getCertidoesApiStatus(effectiveEnv);
    const vault = sharedApiCredentialsVault.getPublicSnapshot(process.env);
    return res.json({
      ok: true,
      ...status,
      vault,
    });
  });

  app.put('/api/certidoes/credenciais', (req, res) => {
    if (!isSameOriginApiMutation(req)) {
      return res.status(403).json({
        ok: false,
        error: 'Origem da requisição não autorizada para alterar credenciais.',
      });
    }

    const provider = req.body?.provider;
    const updatedBy = typeof req.body?.updatedBy === 'string' ? req.body.updatedBy : undefined;

    if (provider !== 'infosimples' && provider !== 'serpro') {
      return res.status(400).json({
        ok: false,
        error: 'Provedor de API inválido. Selecione Infosimples ou SERPRO.',
      });
    }

    try {
      if (provider === 'infosimples') {
        sharedApiCredentialsVault.saveInfosimplesCredentials({
          apiToken: req.body?.infosimplesToken,
          timeoutSeconds: req.body?.infosimplesTimeoutSeconds,
          updatedBy,
        });
      } else {
        sharedApiCredentialsVault.saveSerproCredentials({
          consumerKey: req.body?.serproConsumerKey,
          consumerSecret: req.body?.serproConsumerSecret,
          updatedBy,
        });
      }

      const effectiveEnv = sharedApiCredentialsVault.resolveEffectiveEnv(process.env);
      const status = getCertidoesApiStatus(effectiveEnv);
      const vault = sharedApiCredentialsVault.getPublicSnapshot(process.env);

      return res.json({
        ok: true,
        ...status,
        vault,
      });
    } catch (err) {
      const message =
        err instanceof Error ? err.message : 'Não foi possível salvar as credenciais no cofre.';
      return res.status(400).json({
        ok: false,
        error: message,
      });
    }
  });

  app.delete('/api/certidoes/credenciais/:provider', (req, res) => {
    if (!isSameOriginApiMutation(req)) {
      return res.status(403).json({
        ok: false,
        error: 'Origem da requisição não autorizada para remover credenciais.',
      });
    }

    const provider = req.params.provider;
    if (provider !== 'infosimples' && provider !== 'serpro') {
      return res.status(400).json({
        ok: false,
        error: 'Provedor de API inválido.',
      });
    }

    const removed = sharedApiCredentialsVault.removeProviderCredentials(provider);
    const effectiveEnv = sharedApiCredentialsVault.resolveEffectiveEnv(process.env);
    const status = getCertidoesApiStatus(effectiveEnv);
    const vault = sharedApiCredentialsVault.getPublicSnapshot(process.env);

    return res.json({
      ok: true,
      removed,
      ...status,
      vault,
    });
  });

  app.post('/api/certidoes/testar-integracoes', async (req, res) => {
    if (!isSameOriginApiMutation(req)) {
      return res.status(403).json({
        ok: false,
        error: 'Origem da requisição não autorizada para testar integrações oficiais.',
      });
    }
    try {
      const rawProvider = req.body?.provider;
      const providerFilter: OfficialApiProviderId | undefined =
        rawProvider === 'serpro' || rawProvider === 'infosimples' ? rawProvider : undefined;

      const effectiveEnv = sharedApiCredentialsVault.resolveEffectiveEnv(process.env);
      const results = await testConfiguredApisLive(effectiveEnv, providerFilter);
      const status = getCertidoesApiStatus(effectiveEnv);
      const vault = sharedApiCredentialsVault.getPublicSnapshot(process.env);
      return res.json({
        ok: true,
        ...status,
        vault,
        results,
        testedAtIso: new Date().toISOString(),
      });
    } catch {
      return res.status(500).json({
        ok: false,
        error: 'Não foi possível testar a conexão com as APIs oficiais no momento.',
      });
    }
  });

  app.post('/api/certidoes/emitir-oficial', async (req, res) => {
    if (!isSameOriginApiMutation(req)) {
      return res.status(403).json({
        ok: false,
        error: 'Origem da requisição não autorizada para emitir certidão oficial.',
      });
    }
    const rawKind = req.body?.searchKind;
    const searchKind =
      rawKind === 'cpf' || rawKind === 'ie' || rawKind === 'cnpj' ? rawKind : 'cnpj';
    const documentValue =
      typeof req.body?.documentValue === 'string' ? req.body.documentValue : '';
    const uf = typeof req.body?.uf === 'string' ? req.body.uf : '';
    const municipio = typeof req.body?.municipio === 'string' ? req.body.municipio : '';
    const inscricaoEstadual =
      typeof req.body?.inscricaoEstadual === 'string' ? req.body.inscricaoEstadual : '';
    const certidaoId =
      typeof req.body?.certidaoId === 'string' ? req.body.certidaoId.trim() : '';

    const validation = validateCertidaoQuery({ searchKind, documentValue, uf });
    if (!validation.ok) {
      return res.status(400).json({
        ok: false,
        error: validation.error || 'Dados inválidos para emissão de certidão oficial.',
      });
    }

    const catalog = buildRequiredCertidoesCatalog({
      searchKind: validation.searchKind,
      uf: validation.uf,
      municipio,
      documentDigits: validation.cleanDigits,
    });
    const item = catalog.find((c) => c.id === certidaoId);
    if (!item) {
      return res.status(400).json({
        ok: false,
        error: 'Tipo de certidão não aplicável ao documento informado.',
      });
    }

    const effectiveEnv = sharedApiCredentialsVault.resolveEffectiveEnv(process.env);
    const serproKey = (effectiveEnv.SERPRO_CONSUMER_KEY || '').trim();
    const serproSecret = (effectiveEnv.SERPRO_CONSUMER_SECRET || '').trim();
    const infosimplesToken = (effectiveEnv.INFOSIMPLES_API_TOKEN || '').trim();
    const infosimplesTimeout = Number(effectiveEnv.INFOSIMPLES_TIMEOUT_SECONDS || 90);

    let lastFailureReason: string | undefined;

    // 1. Official Federal Government SERPRO API for RFB/PGFN CND (when configured)
    if (
      item.id === 'cnd_federal' &&
      (validation.searchKind === 'cnpj' || validation.searchKind === 'cpf') &&
      serproKey &&
      serproSecret
    ) {
      const serproRes = await fetchSerproOfficialCnd({
        searchKind: validation.searchKind,
        cleanDigits: validation.cleanDigits,
        consumerKey: serproKey,
        consumerSecret: serproSecret,
        portalUrl: item.portalUrl,
      });
      if (serproRes.ok && serproRes.pdfBase64) {
        return res.json(serproRes);
      }
      lastFailureReason = serproRes.reason;
    }

    // 2. Official Automated Infosimples API v2 across RFB, Caixa FGTS, TST, SEFAZ, SINTEGRA, CNPJ, Simples, Prefeituras
    if (infosimplesToken && item.apiProviders?.includes('infosimples')) {
      const infoRes = await fetchInfosimplesOfficialCertidao({
        certidaoId: item.id,
        searchKind: validation.searchKind,
        cleanDigits: validation.cleanDigits,
        uf: validation.uf,
        municipio,
        inscricaoEstadual,
        token: infosimplesToken,
        portalUrl: item.portalUrl,
        timeoutSeconds: infosimplesTimeout,
      });
      if (infoRes.ok && infoRes.pdfBase64) {
        return res.json(infoRes);
      }
      if (infoRes.officialReceiptUrl || infoRes.reason) {
        return res.json({
          ...infoRes,
          orgao: item.orgao,
        });
      }
    }

    const missingEnvVars: string[] = [];
    if (item.apiProviders?.includes('serpro') && (!serproKey || !serproSecret)) {
      missingEnvVars.push('SERPRO_CONSUMER_KEY', 'SERPRO_CONSUMER_SECRET');
    }
    if (item.apiProviders?.includes('infosimples') && !infosimplesToken) {
      missingEnvVars.push('INFOSIMPLES_API_TOKEN');
    }

    return res.json({
      ok: false,
      requiresOfficialPortal: true,
      portalUrl: item.portalUrl,
      orgao: item.orgao,
      missingEnvVars,
      reason:
        lastFailureReason ||
        (missingEnvVars.length > 0
          ? `Para baixar automaticamente o PDF oficial de "${item.sigla}", configure as credenciais em Central de Soluções → Integrações API (ou via variáveis ${missingEnvVars.join(' / ')}) — ou clique em "Baixar no Site Oficial".`
          : `O órgão (${item.orgao}) requer emissão direta no portal oficial. Clique em "Baixar no Site Oficial" e anexe o PDF oficial baixado.`),
    });
  });

  app.get('/api/intelligence/items', async (req, res) => {
    try {
      const rawCat = typeof req.query.category === 'string' ? req.query.category : 'Todos';
      const allowedCategories: IntelligenceFilterCategory[] = [
        'Todos',
        'Contabilidade',
        'Trabalhista',
        'Economia & Investimentos',
        'Negócios',
      ];
      const category: IntelligenceFilterCategory = allowedCategories.includes(
        rawCat as IntelligenceFilterCategory,
      )
        ? (rawCat as IntelligenceFilterCategory)
        : 'Todos';

      const rawMedia = typeof req.query.mediaType === 'string' ? req.query.mediaType : 'todos';
      const mediaType: IntelligenceMediaType | 'todos' =
        rawMedia === 'artigo' || rawMedia === 'video' ? rawMedia : 'todos';

      const search = typeof req.query.search === 'string' ? req.query.search.slice(0, 120) : '';
      const limit = Number(req.query.limit) || 80;

      const data = await queryIntelligenceItems({ category, mediaType, search, limit });
      const cronMeta = getIntelligenceCronMeta();

      return res.json({
        ok: true,
        ...data,
        ...cronMeta,
      });
    } catch {
      return res.status(500).json({
        ok: false,
        error: 'Não foi possível consultar a Central de Atualizações & Inteligência.',
      });
    }
  });

  app.post('/api/intelligence/sync', async (req, res) => {
    if (!isSameOriginApiMutation(req)) {
      return res.status(403).json({
        ok: false,
        error: 'Origem da requisição não autorizada para atualizar a curadoria.',
      });
    }

    try {
      const syncSummary = await runIntelligenceSync('manual');
      const data = await queryIntelligenceItems({ limit: 100 });
      const cronMeta = getIntelligenceCronMeta();
      return res.json({
        ok: true,
        syncSummary,
        ...data,
        ...cronMeta,
      });
    } catch {
      return res.status(500).json({
        ok: false,
        error: 'Não foi possível atualizar as fontes de notícias e vídeos no momento.',
      });
    }
  });

  app.get('/api/intelligence/stats', async (_req, res) => {
    try {
      const data = await queryIntelligenceItems({ limit: 1 });
      return res.json({
        ok: true,
        stats: data.stats,
        storage: data.storage,
        lastSync: data.lastSync,
      });
    } catch {
      return res.status(500).json({
        ok: false,
        error: 'Não foi possível carregar o resumo estatístico dos conteúdos.',
      });
    }
  });

  app.post('/api/intelligence/access', async (req, res) => {
    if (!isSameOriginApiMutation(req)) {
      return res.status(403).json({
        ok: false,
        error: 'Origem da requisição não autorizada para registrar acesso.',
      });
    }

    const rawUrl = typeof req.body?.url === 'string' ? req.body.url.trim() : '';
    if (!rawUrl || rawUrl.length > 2048) {
      return res.status(400).json({
        ok: false,
        error: 'URL de conteúdo inválida para registro de acesso.',
      });
    }

    try {
      const recorded = await recordIntelligenceItemAccess(rawUrl);
      if (!recorded.ok) {
        return res.status(404).json({
          ok: false,
          error: 'Conteúdo não encontrado na base de inteligência.',
        });
      }
      const latest = await queryIntelligenceItems({ limit: 1 });
      return res.json({
        ok: true,
        access: recorded,
        stats: latest.stats,
      });
    } catch {
      return res.status(500).json({
        ok: false,
        error: 'Não foi possível registrar o acesso ao conteúdo.',
      });
    }
  });

  app.get('/api/intelligence/cron/status', async (req, res) => {
    try {
      const limit = Math.min(30, Math.max(1, Number(req.query.limit) || 10));
      const { runs, storage } = await listIntelligenceSyncRuns(limit);
      const status = getIntelligenceCronStatus();
      return res.json({
        ok: true,
        cron: status,
        storage,
        recentRuns: runs,
      });
    } catch {
      return res.status(500).json({
        ok: false,
        error: 'Não foi possível consultar o status do serviço agendado.',
      });
    }
  });

  // Secured HTTP trigger for Vercel Cron (GET), Cloud Scheduler (POST), and internal 2-hour job (POST loopback)
  app.all('/api/intelligence/cron/trigger', async (req, res) => {
    if (req.method !== 'POST' && req.method !== 'GET') {
      return res.status(405).json({
        ok: false,
        error: 'Método não permitido. Utilize GET ou POST.',
      });
    }

    const providedToken = extractCronTokenFromHeaders(
      req.headers as Record<string, string | string[] | undefined>,
    );
    const configuredSecret = resolveConfiguredCronSecret(process.env);
    const authResult = authorizeCronTriggerRequest({
      providedToken,
      configuredSecret,
      internalRuntimeSecret: getIntelligenceInternalCronSecret(),
      remoteAddress: req.socket?.remoteAddress,
    });

    if (!authResult.authorized) {
      return res.status(authResult.statusCode).json({
        ok: false,
        error: authResult.error || 'Não autorizado.',
      });
    }

    const rawTrigger = typeof req.headers['x-cron-trigger'] === 'string'
      ? req.headers['x-cron-trigger'].trim().toLowerCase()
      : 'cron';
    const trigger: 'cron' | 'startup' = rawTrigger === 'startup' ? 'startup' : 'cron';

    try {
      const syncSummary = await runIntelligenceSync(trigger);
      return res.json({
        ok: true,
        authorizedVia: authResult.source,
        syncSummary,
        cron: getIntelligenceCronStatus(),
      });
    } catch {
      return res.status(500).json({
        ok: false,
        error: 'Falha ao executar a rotina agendada de curadoria.',
      });
    }
  });

  // =========================================================================
  // Governança, Permissões Granulares por Empresa & Auditoria LGPD
  // =========================================================================

  app.get('/api/governance/permissions/:clientId', async (req, res) => {
    const clientId = String(req.params.clientId || '').trim();
    if (!clientId || clientId.length > 120) {
      return res.status(400).json({ ok: false, error: 'Identificador de empresa inválido.' });
    }
    try {
      const result = await getCompanyAccessPolicy(clientId);
      return res.json({ ok: true, ...result });
    } catch {
      return res.status(500).json({
        ok: false,
        error: 'Não foi possível consultar a política de permissões da empresa.',
      });
    }
  });

  app.put('/api/governance/permissions/:clientId', async (req, res) => {
    if (!isSameOriginApiMutation(req)) {
      return res.status(403).json({
        ok: false,
        error: 'Origem da requisição não autorizada para alterar permissões.',
      });
    }
    const clientId = String(req.params.clientId || '').trim();
    if (!clientId || clientId.length > 120) {
      return res.status(400).json({ ok: false, error: 'Identificador de empresa inválido.' });
    }
    const body = (req.body || {}) as Record<string, unknown>;
    const clientName = typeof body.clientName === 'string' ? body.clientName.slice(0, 180) : clientId;
    const portalEnabled = Boolean(body.portalEnabled);
    const rawStatus = typeof body.status === 'string' ? body.status : 'ativo';
    const status: ClientStatus =
      rawStatus === 'inativo' || rawStatus === 'em_implantacao' ? rawStatus : 'ativo';
    const actorName = typeof body.actorName === 'string' ? body.actorName.slice(0, 120) : 'Administrador';
    const actorRole = typeof body.actorRole === 'string' ? body.actorRole.trim().toLowerCase().slice(0, 40) : '';
    if (!GOVERNANCE_ALLOWED_ROLES.has(actorRole)) {
      return res.status(403).json({
        ok: false,
        error: 'Perfil sem permissão administrativa para alterar políticas de acesso por empresa.',
      });
    }
    const granular = sanitizeGranularPermissionsInput(body.granular);

    try {
      const saved = await saveCompanyAccessPolicy({
        clientId,
        clientName,
        portalEnabled,
        status,
        granular,
        actorName,
        actorRole,
      });
      return res.json({ ok: true, ...saved });
    } catch {
      return res.status(500).json({
        ok: false,
        error: 'Não foi possível salvar a política de permissões no servidor.',
      });
    }
  });

  app.post('/api/governance/authorize', async (req, res) => {
    const body = (req.body || {}) as Record<string, unknown>;
    const sessionRole = body.sessionRole === 'admin' ? 'admin' : 'client';
    const sessionClientId =
      typeof body.sessionClientId === 'string' ? body.sessionClientId.trim() : undefined;
    const targetClientId =
      typeof body.targetClientId === 'string' ? body.targetClientId.trim() : '';
    const moduleKey = (typeof body.moduleKey === 'string' ? body.moduleKey.trim() : '') as ClientModuleKey;
    const actionKey = (typeof body.actionKey === 'string' ? body.actionKey.trim() : '') as ClientActionKey;

    if (!targetClientId || !moduleKey || !actionKey) {
      return res.status(400).json({
        ok: false,
        allowed: false,
        reason: 'Parâmetros obrigatórios (targetClientId, moduleKey, actionKey) ausentes.',
      });
    }

    try {
      const { policy } = await getCompanyAccessPolicy(targetClientId);
      const decision = evaluateServerAuthorization({
        sessionRole,
        sessionClientId,
        targetClientId,
        moduleKey,
        actionKey,
        policy,
      });
      return res.status(decision.allowed ? 200 : 403).json({
        ok: decision.allowed,
        ...decision,
      });
    } catch {
      return res.status(500).json({
        ok: false,
        allowed: false,
        reason: 'Falha ao validar autorização no servidor.',
      });
    }
  });

  app.get('/api/governance/audit', async (req, res) => {
    const clientId =
      typeof req.query.clientId === 'string' ? req.query.clientId.trim() : undefined;
    const limit = Math.min(200, Math.max(1, Number(req.query.limit) || 50));
    try {
      const result = await listGovernanceAuditEntries(clientId, limit);
      return res.json({ ok: true, ...result });
    } catch {
      return res.status(500).json({
        ok: false,
        error: 'Não foi possível consultar a trilha de auditoria de governança.',
      });
    }
  });

  // =========================================================================
  // Central de Ajuda e Tutoriais — Controle por Módulo e Empresa (Backend)
  // =========================================================================

  app.get('/api/tutorials/policy/:clientId', async (req, res) => {
    const clientId = String(req.params.clientId || '').trim();
    if (!clientId || clientId.length > 120) {
      return res.status(400).json({ ok: false, error: 'Identificador de empresa inválido.' });
    }
    try {
      const result = await getClientTutorialPolicy(clientId);
      return res.json({ ok: true, ...result });
    } catch {
      return res.status(500).json({
        ok: false,
        error: 'Não foi possível consultar a política de tutoriais da empresa.',
      });
    }
  });

  app.put('/api/tutorials/policy/:clientId', async (req, res) => {
    if (!isSameOriginApiMutation(req)) {
      return res.status(403).json({
        ok: false,
        error: 'Origem da requisição não autorizada para alterar permissões de tutoriais.',
      });
    }
    const clientId = String(req.params.clientId || '').trim();
    if (!clientId || clientId.length > 120) {
      return res.status(400).json({ ok: false, error: 'Identificador de empresa inválido.' });
    }
    const body = (req.body || {}) as Record<string, unknown>;
    const actorRole = typeof body.actorRole === 'string' ? body.actorRole.trim() : '';
    if (!canRoleManageTutorialPolicies(actorRole)) {
      return res.status(403).json({
        ok: false,
        error: 'Somente o Auditor Master pode liberar ou bloquear tutoriais para empresas clientes.',
      });
    }
    const clientName =
      typeof body.clientName === 'string' ? body.clientName.slice(0, 180) : clientId;
    const actorName =
      typeof body.actorName === 'string' ? body.actorName.slice(0, 120) : 'Auditor Master';

    try {
      const saved = await saveClientTutorialPolicy({
        clientId,
        clientName,
        config: body.config,
        actorName,
        actorRole,
      });
      return res.json({ ok: true, ...saved });
    } catch (err) {
      const message = err instanceof Error ? err.message : '';
      if (message === 'FORBIDDEN_NOT_AUDITOR_MASTER') {
        return res.status(403).json({
          ok: false,
          error: 'Somente o Auditor Master pode alterar permissões de tutoriais.',
        });
      }
      return res.status(500).json({
        ok: false,
        error: 'Não foi possível salvar a política de tutoriais no servidor.',
      });
    }
  });

  app.post('/api/tutorials/authorize', async (req, res) => {
    const body = (req.body || {}) as Record<string, unknown>;
    const rawRole = typeof body.sessionRole === 'string' ? body.sessionRole.trim().toLowerCase() : 'client';
    const sessionRole: 'auditor' | 'office' | 'client' =
      rawRole === 'auditor' ? 'auditor' : rawRole === 'office' ? 'office' : 'client';
    const sessionClientId =
      typeof body.sessionClientId === 'string' ? body.sessionClientId.trim() : undefined;
    const targetClientId =
      typeof body.targetClientId === 'string' ? body.targetClientId.trim() : '';
    const tutorialId =
      typeof body.tutorialId === 'string' && body.tutorialId.trim()
        ? body.tutorialId.trim()
        : undefined;
    const moduleId =
      typeof body.moduleId === 'string' && body.moduleId.trim()
        ? body.moduleId.trim()
        : undefined;
    const clientActive = body.clientActive !== false;
    const portalEnabled = body.portalEnabled !== false;
    const contractedModuleIds = Array.isArray(body.contractedModuleIds)
      ? body.contractedModuleIds.filter((v): v is string => typeof v === 'string').slice(0, 40)
      : [];

    if (!targetClientId || targetClientId.length > 120) {
      return res.status(400).json({
        ok: false,
        allowed: false,
        visibleTutorialIds: [],
        reason: 'Identificador da empresa obrigatório para validação de tutoriais.',
      });
    }

    try {
      const { policy } = await getClientTutorialPolicy(targetClientId);
      const decision = evaluateTutorialServerAuthorization({
        sessionRole,
        sessionClientId,
        targetClientId,
        clientActive,
        portalEnabled,
        contractedModuleIds,
        tutorialId,
        moduleId,
        policy,
      });
      return res.status(decision.allowed ? 200 : 403).json({
        ok: decision.allowed,
        ...decision,
      });
    } catch {
      return res.status(500).json({
        ok: false,
        allowed: false,
        visibleTutorialIds: [],
        reason: 'Falha ao validar permissões de tutoriais no servidor.',
      });
    }
  });

  app.get('/api/tutorials/audit', async (req, res) => {
    const clientId =
      typeof req.query.clientId === 'string' ? req.query.clientId.trim() : undefined;
    const limit = Math.min(200, Math.max(1, Number(req.query.limit) || 50));
    try {
      const result = await listTutorialGovernanceAudit(clientId, limit);
      return res.json({ ok: true, ...result });
    } catch {
      return res.status(500).json({
        ok: false,
        error: 'Não foi possível consultar a auditoria de tutoriais.',
      });
    }
  });

  // =========================================================================
  // CRM APEX — Multi-WhatsApp QR Code Bridge & Server-Side Gemini Copiloto IA
  // =========================================================================
  app.get('/api/crm-apex/whatsapp/status', async (req, res) => {
    const accountId =
      typeof req.query.accountId === 'string' && req.query.accountId.trim()
        ? req.query.accountId.trim()
        : undefined;
    const wa = await loadWhatsappQrService();
    const whatsapp = await wa.refreshWhatsappBridgeStatus(accountId);
    return res.json({
      ok: true,
      whatsapp,
      sessions: wa.listWhatsappSessionsSnapshot(),
    });
  });

  app.get('/api/crm-apex/whatsapp/contacts', async (req, res) => {
    const accountId =
      typeof req.query.accountId === 'string' && req.query.accountId.trim()
        ? req.query.accountId.trim()
        : undefined;
    const wa = await loadWhatsappQrService();
    const contacts = await wa.getWhatsappContacts(accountId);
    return res.json({
      ok: true,
      contacts,
      whatsapp: wa.getWhatsappBridgeSnapshot(accountId),
      sessions: wa.listWhatsappSessionsSnapshot(),
    });
  });

  app.get('/api/crm-apex/whatsapp/groups', async (req, res) => {
    const accountId =
      typeof req.query.accountId === 'string' && req.query.accountId.trim()
        ? req.query.accountId.trim()
        : undefined;
    const wa = await loadWhatsappQrService();
    const result = await wa.getWhatsappGroupsWithMembers(accountId);
    return res.json({
      ok: true,
      ...result,
      whatsapp: wa.getWhatsappBridgeSnapshot(accountId),
      sessions: wa.listWhatsappSessionsSnapshot(),
    });
  });

  app.post('/api/crm-apex/whatsapp/check-numbers', async (req, res) => {
    if (!isSameOriginApiMutation(req)) {
      return res.status(403).json({
        ok: false,
        error: 'Origem da requisição não autorizada.',
      });
    }
    const rawPhones = Array.isArray(req.body?.phones) ? req.body.phones : [];
    const accountId =
      typeof req.body?.accountId === 'string' && req.body.accountId.trim()
        ? req.body.accountId.trim()
        : undefined;
    const phones = rawPhones
      .filter((p: unknown): p is string => typeof p === 'string' && p.trim().length >= 8)
      .slice(0, 80);
    const wa = await loadWhatsappQrService();
    const matches = await wa.verifyPhonesOnWhatsapp(phones, accountId);
    return res.json({
      ok: true,
      matches,
    });
  });

  app.post('/api/crm-apex/whatsapp/connect', async (req, res) => {
    if (!isSameOriginApiMutation(req)) {
      return res.status(403).json({
        ok: false,
        error: 'Origem da requisição não autorizada para conectar o WhatsApp.',
      });
    }
    const body = (req.body || {}) as Record<string, unknown>;
    const mode = body.mode === 'evolution' ? 'evolution' : 'baileys';
    const accountId =
      typeof body.accountId === 'string' && body.accountId.trim()
        ? body.accountId.trim()
        : undefined;

    const wa = await loadWhatsappQrService();
    try {
      if (mode === 'evolution') {
        const snapshot = await wa.connectEvolutionApiQr({
          baseUrl: typeof body.baseUrl === 'string' ? body.baseUrl : '',
          apiKey: typeof body.apiKey === 'string' ? body.apiKey : '',
          instanceName: typeof body.instanceName === 'string' ? body.instanceName : '',
          accountId,
        });
        return res.json({
          ok: true,
          whatsapp: snapshot,
          sessions: wa.listWhatsappSessionsSnapshot(),
        });
      }
      const forceReset = Boolean(body.forceReset);
      const snapshot = await wa.startBaileysQrConnection(forceReset, accountId);
      return res.json({
        ok: true,
        whatsapp: snapshot,
        sessions: wa.listWhatsappSessionsSnapshot(),
      });
    } catch (err) {
      const message =
        err instanceof Error ? err.message : 'Não foi possível gerar o QR Code do WhatsApp.';
      return res.status(400).json({
        ok: false,
        error: message,
        whatsapp: wa.getWhatsappBridgeSnapshot(accountId),
        sessions: wa.listWhatsappSessionsSnapshot(),
      });
    }
  });

  app.post('/api/crm-apex/whatsapp/disconnect', async (req, res) => {
    if (!isSameOriginApiMutation(req)) {
      return res.status(403).json({
        ok: false,
        error: 'Origem da requisição não autorizada para desconectar o WhatsApp.',
      });
    }
    const body = (req.body || {}) as Record<string, unknown>;
    const accountId =
      typeof body.accountId === 'string' && body.accountId.trim()
        ? body.accountId.trim()
        : undefined;
    const wa = await loadWhatsappQrService();
    const snapshot = await wa.disconnectWhatsappBridge(accountId);
    return res.json({
      ok: true,
      whatsapp: snapshot,
      sessions: wa.listWhatsappSessionsSnapshot(),
    });
  });

  app.post('/api/crm-apex/whatsapp/remove-session', async (req, res) => {
    if (!isSameOriginApiMutation(req)) {
      return res.status(403).json({
        ok: false,
        error: 'Origem da requisição não autorizada para remover sessão do WhatsApp.',
      });
    }
    const body = (req.body || {}) as Record<string, unknown>;
    const accountId = typeof body.accountId === 'string' ? body.accountId.trim() : '';
    if (!accountId) {
      return res.status(400).json({ ok: false, error: 'Informe o identificador da conta WhatsApp.' });
    }
    const wa = await loadWhatsappQrService();
    const sessionsList = await wa.removeWhatsappSession(accountId);
    return res.json({
      ok: true,
      whatsapp: wa.getWhatsappBridgeSnapshot(),
      sessions: sessionsList,
    });
  });

  app.post('/api/crm-apex/whatsapp/send', async (req, res) => {
    if (!isSameOriginApiMutation(req)) {
      return res.status(403).json({
        ok: false,
        error: 'Origem da requisição não autorizada para enviar mensagem.',
      });
    }
    const body = (req.body || {}) as Record<string, unknown>;
    const phone = typeof body.phone === 'string' ? body.phone : '';
    const rawText = typeof body.text === 'string' ? body.text : '';
    const jid = typeof body.jid === 'string' ? body.jid : undefined;
    const accountId =
      typeof body.accountId === 'string' && body.accountId.trim()
        ? body.accountId.trim()
        : undefined;
    const buttons = sanitizeMessageButtons(body.buttons);
    const text =
      buttons.length > 0
        ? formatMessageWithButtonsForWhatsapp(rawText, buttons)
        : rawText;
    const wa = await loadWhatsappQrService();
    const result = await wa.sendWhatsappTextMessage(phone, text, jid, accountId);
    return res.status(result.ok ? 200 : 400).json(result);
  });

  app.post('/api/crm-apex/copilot', async (req, res) => {
    if (!isSameOriginApiMutation(req)) {
      return res.status(403).json({
        ok: false,
        error: 'Origem da requisição não autorizada para acionar o Copiloto IA.',
      });
    }

    const body = (req.body || {}) as Record<string, unknown>;
    const rawAction = typeof body.action === 'string' ? body.action.trim() : '';
    const allowedActions: CrmCopilotAction[] = [
      'summarize',
      'fix_tone',
      'suggest_reply',
      'auto_reply',
    ];
    if (!allowedActions.includes(rawAction as CrmCopilotAction)) {
      return res.status(400).json({
        ok: false,
        error: 'Ação inválida do Copiloto IA. Use summarize, fix_tone, suggest_reply ou auto_reply.',
      });
    }

    const contactName =
      typeof body.contactName === 'string' && body.contactName.trim()
        ? body.contactName.trim().slice(0, 120)
        : 'Lead';
    const companyName =
      typeof body.companyName === 'string' ? body.companyName.trim().slice(0, 160) : undefined;
    const draftText =
      typeof body.draftText === 'string' ? body.draftText.slice(0, 2000) : undefined;
    const agentPrompt =
      typeof body.agentPrompt === 'string' ? body.agentPrompt.slice(0, 4000) : undefined;
    const toneOfVoice =
      typeof body.toneOfVoice === 'string' ? body.toneOfVoice.slice(0, 120) : undefined;
    const toneInstructions =
      typeof body.toneInstructions === 'string' ? body.toneInstructions.slice(0, 1500) : undefined;
    const knowledgeBase =
      typeof body.knowledgeBase === 'string' ? body.knowledgeBase.slice(0, 12000) : undefined;
    const ruleGuidance =
      typeof body.ruleGuidance === 'string' ? body.ruleGuidance.slice(0, 2000) : undefined;
    const matchedKeywords = Array.isArray(body.matchedKeywords)
      ? body.matchedKeywords
          .filter((k): k is string => typeof k === 'string' && k.trim().length > 0)
          .slice(0, 20)
      : undefined;
    const model = typeof body.model === 'string' ? body.model.trim().slice(0, 60) : undefined;
    const temperature =
      typeof body.temperature === 'number' && Number.isFinite(body.temperature)
        ? body.temperature
        : undefined;
    const maxOutputTokens =
      typeof body.maxOutputTokens === 'number' && Number.isFinite(body.maxOutputTokens)
        ? body.maxOutputTokens
        : undefined;
    const rawMessages = Array.isArray(body.messages) ? body.messages : [];
    const messages = rawMessages
      .slice(-20)
      .filter((m): m is Record<string, unknown> => Boolean(m && typeof m === 'object'))
      .map((m) => ({
        sender: typeof m.sender === 'string' ? m.sender.slice(0, 30) : 'cliente',
        senderName: typeof m.senderName === 'string' ? m.senderName.slice(0, 80) : 'Contato',
        body: typeof m.body === 'string' ? m.body.slice(0, 1500) : '',
        createdAtIso: typeof m.createdAtIso === 'string' ? m.createdAtIso : undefined,
      }));

    try {
      const result = await runCrmApexCopilot({
        action: rawAction as CrmCopilotAction,
        contactName,
        companyName,
        draftText,
        messages,
        agentPrompt,
        toneOfVoice,
        toneInstructions,
        knowledgeBase,
        ruleGuidance,
        matchedKeywords,
        model,
        temperature,
        maxOutputTokens,
      });
      return res.json(result);
    } catch (err) {
      const message =
        err instanceof Error
          ? err.message
          : 'Não foi possível processar a solicitação no Copiloto IA.';
      const status = message.includes('GEMINI_API_KEY') ? 503 : 500;
      return res.status(status).json({
        ok: false,
        error: message,
      });
    }
  });

  app.post('/api/crm-apex/gemini-chat', async (req, res) => {
    if (!isSameOriginApiMutation(req)) {
      return res.status(403).json({
        ok: false,
        error: 'Origem da requisição não autorizada para o chat de IA.',
      });
    }

    const body = (req.body || {}) as Record<string, unknown>;
    const message = typeof body.message === 'string' ? body.message.trim().slice(0, 4000) : '';
    if (!message) {
      return res.status(400).json({
        ok: false,
        error: 'Digite uma mensagem para enviar ao assistente.',
      });
    }

    const systemInstruction =
      typeof body.systemInstruction === 'string' ? body.systemInstruction.slice(0, 8000) : '';
    const model = typeof body.model === 'string' ? body.model.trim().slice(0, 60) : undefined;
    const rawHistory = Array.isArray(body.history) ? body.history : [];
    const history = rawHistory
      .slice(-24)
      .filter((h): h is Record<string, unknown> => Boolean(h && typeof h === 'object'))
      .map((h) => ({
        role: (h.role === 'model' ? 'model' : 'user') as 'user' | 'model',
        text: typeof h.text === 'string' ? h.text.slice(0, 4000) : '',
      }))
      .filter((h) => h.text.trim().length > 0);

    try {
      const result = await runCrmGeminiChat({
        message,
        history,
        systemInstruction,
        model,
      });
      return res.json(result);
    } catch (err) {
      const errMsg =
        err instanceof Error ? err.message : 'Não foi possível obter resposta do assistente IA.';
      const status = errMsg.includes('GEMINI_API_KEY') ? 503 : 500;
      return res.status(status).json({ ok: false, error: errMsg });
    }
  });

  app.post('/api/crm-apex/flow-ai/generate', async (req, res) => {
    if (!isSameOriginApiMutation(req)) {
      return res.status(403).json({
        ok: false,
        error: 'Origem da requisição não autorizada para gerar fluxo com IA.',
      });
    }
    const body = (req.body || {}) as Record<string, unknown>;
    const routineDescription =
      typeof body.routineDescription === 'string'
        ? body.routineDescription.trim().slice(0, 4000)
        : '';
    if (routineDescription.length < 10) {
      return res.status(400).json({
        ok: false,
        error: 'Descreva a rotina do seu negócio com pelo menos 10 caracteres para a IA criar o fluxo.',
      });
    }

    try {
      const result = await generateFlowWithGemini({
        businessName:
          typeof body.businessName === 'string' && body.businessName.trim()
            ? body.businessName.trim().slice(0, 140)
            : 'Minha Empresa',
        nicheId: typeof body.nicheId === 'string' ? body.nicheId.trim().slice(0, 60) : 'personalizado',
        nicheLabel:
          typeof body.nicheLabel === 'string' && body.nicheLabel.trim()
            ? body.nicheLabel.trim().slice(0, 120)
            : 'Negócio Personalizado',
        subniche: typeof body.subniche === 'string' ? body.subniche.trim().slice(0, 120) : undefined,
        routineDescription,
        productsOrPrices:
          typeof body.productsOrPrices === 'string'
            ? body.productsOrPrices.trim().slice(0, 3000)
            : undefined,
        commercialGoal:
          typeof body.commercialGoal === 'string'
            ? body.commercialGoal.trim().slice(0, 200)
            : undefined,
        tonePreference:
          typeof body.tonePreference === 'string'
            ? body.tonePreference.trim().slice(0, 120)
            : undefined,
      });
      return res.json(result);
    } catch (err) {
      const errMsg =
        err instanceof Error ? err.message : 'Não foi possível gerar o fluxo com IA.';
      const status = errMsg.includes('GEMINI_API_KEY') ? 503 : 500;
      return res.status(status).json({ ok: false, error: errMsg });
    }
  });

  app.post('/api/crm-apex/flow-ai/optimize', async (req, res) => {
    if (!isSameOriginApiMutation(req)) {
      return res.status(403).json({
        ok: false,
        error: 'Origem da requisição não autorizada para otimizar fluxo com IA.',
      });
    }
    const body = (req.body || {}) as Record<string, unknown>;
    const flowSummaryJson =
      typeof body.flowSummaryJson === 'string' ? body.flowSummaryJson.slice(0, 14000) : '';
    if (!flowSummaryJson.trim()) {
      return res.status(400).json({
        ok: false,
        error: 'Envie a estrutura do fluxo para análise.',
      });
    }

    try {
      const result = await optimizeFlowWithGemini({
        businessName:
          typeof body.businessName === 'string' && body.businessName.trim()
            ? body.businessName.trim().slice(0, 140)
            : 'Minha Empresa',
        nicheLabel:
          typeof body.nicheLabel === 'string' && body.nicheLabel.trim()
            ? body.nicheLabel.trim().slice(0, 120)
            : 'Atendimento Comercial',
        subniche: typeof body.subniche === 'string' ? body.subniche.trim().slice(0, 120) : undefined,
        flowSummaryJson,
      });
      return res.json(result);
    } catch (err) {
      const errMsg =
        err instanceof Error ? err.message : 'Não foi possível analisar o fluxo com IA.';
      const status = errMsg.includes('GEMINI_API_KEY') ? 503 : 500;
      return res.status(status).json({ ok: false, error: errMsg });
    }
  });

  app.post('/api/crm-apex/flow-ai/suggest-timing', async (req, res) => {
    if (!isSameOriginApiMutation(req)) {
      return res.status(403).json({
        ok: false,
        error: 'Origem da requisição não autorizada para sugerir tempos com IA.',
      });
    }
    const body = (req.body || {}) as Record<string, unknown>;

    try {
      const result = await suggestFlowTimingWithGemini({
        businessName:
          typeof body.businessName === 'string' && body.businessName.trim()
            ? body.businessName.trim().slice(0, 140)
            : 'Minha Empresa',
        nicheLabel:
          typeof body.nicheLabel === 'string' && body.nicheLabel.trim()
            ? body.nicheLabel.trim().slice(0, 120)
            : 'Atendimento Comercial',
        subniche: typeof body.subniche === 'string' ? body.subniche.trim().slice(0, 120) : undefined,
        routineDescription:
          typeof body.routineDescription === 'string'
            ? body.routineDescription.trim().slice(0, 1500)
            : undefined,
      });
      return res.json(result);
    } catch (err) {
      const errMsg =
        err instanceof Error ? err.message : 'Não foi possível sugerir tempos com IA.';
      const status = errMsg.includes('GEMINI_API_KEY') ? 503 : 500;
      return res.status(status).json({ ok: false, error: errMsg });
    }
  });

  // Centralized Voice AI — Transcribe Audio (gemini-3.5-transcribe)
  app.post('/api/voice-form/transcribe', async (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    if (!isSameOriginApiMutation(req)) {
      return res.status(403).json({
        ok: false,
        error: 'Origem da requisição não autorizada para transcrição por voz.',
        retryable: false,
      });
    }
    const body = (req.body || {}) as Record<string, unknown>;
    const audioBase64 = typeof body.audioBase64 === 'string' ? body.audioBase64.trim() : '';
    const mimeType = typeof body.mimeType === 'string' ? body.mimeType.trim() : 'audio/webm';

    if (!audioBase64 || audioBase64.length > 14_000_000) {
      return res.status(400).json({
        ok: false,
        error: 'Áudio ausente ou acima do limite permitido (10 MB).',
        retryable: false,
      });
    }

    try {
      const transcript = await transcribeVoiceAudioWithGemini({ audioBase64, mimeType });
      return res.json({ ok: true, transcript });
    } catch (err) {
      const errMsg =
        err instanceof Error ? err.message : 'Não foi possível transcrever o áudio com IA.';
      const code = (err as { code?: string })?.code;
      const retryable = Boolean((err as { retryable?: boolean })?.retryable);
      const status = code === 'OVERLOADED' ? 429 : code === 'MISSING_KEY' ? 503 : 500;
      return res.status(status).json({ ok: false, error: errMsg, code, retryable });
    }
  });

  // Centralized Voice AI — Contextual Form Interpretation (gemini-4-hydrogen)
  app.post('/api/voice-form/interpret', async (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    if (!isSameOriginApiMutation(req)) {
      return res.status(403).json({
        ok: false,
        error: 'Origem da requisição não autorizada para interpretação por voz.',
        retryable: false,
      });
    }
    const body = (req.body || {}) as Record<string, unknown>;
    const transcript = typeof body.transcript === 'string' ? body.transcript.trim().slice(0, 4000) : '';
    const context = body.context as VoiceFormContext | undefined;
    const memory = Array.isArray(body.memory) ? (body.memory as VoiceTurnMemory[]) : [];

    if (!transcript) {
      return res.status(400).json({
        ok: false,
        error: 'Informe o comando de voz ou texto transcrito para interpretar.',
        retryable: false,
      });
    }
    if (!context || typeof context.moduleId !== 'string' || !Array.isArray(context.fields)) {
      return res.status(400).json({
        ok: false,
        error: 'Contexto do formulário inválido para a IA central de voz.',
        retryable: false,
      });
    }

    try {
      const result = await interpretVoiceFormCommandWithGemini({
        transcript,
        context,
        memory,
      });
      return res.json(result);
    } catch (err) {
      const errMsg =
        err instanceof Error ? err.message : 'Não foi possível interpretar o comando de voz com IA.';
      const code = (err as { code?: string })?.code;
      const retryable = Boolean((err as { retryable?: boolean })?.retryable);
      const status = code === 'OVERLOADED' ? 429 : code === 'MISSING_KEY' ? 503 : 500;
      return res.status(status).json({ ok: false, error: errMsg, code, retryable });
    }
  });

  app.get('/api/companies', requireAuth, async (req: AuthRequest, res) => {
    try {
      const uid = req.user?.uid;
      if (!uid) {
        return res.status(401).json({ error: 'Unauthorized' });
      }
      await getOrCreateUser(uid, req.user?.email || '', req.user?.name);
      const rows = await listCompaniesByUserUid(uid);
      res.json(rows);
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Failed to fetch companies';
      res.status(500).json({ error: message });
    }
  });

  app.post('/api/companies', requireAuth, async (req: AuthRequest, res) => {
    try {
      const uid = req.user?.uid;
      const email = req.user?.email || '';
      if (!uid) {
        return res.status(401).json({ error: 'Unauthorized' });
      }
      const { externalId, razaoSocial, cnpj, regimeTributario, cnae, ativo } = req.body || {};
      if (!razaoSocial || typeof razaoSocial !== 'string' || !razaoSocial.trim()) {
        return res.status(400).json({ error: 'razaoSocial is required' });
      }
      const saved = await upsertCompanyForUserUid(uid, email, {
        externalId: typeof externalId === 'string' ? externalId.trim().slice(0, 120) : undefined,
        razaoSocial: razaoSocial.trim().slice(0, 200),
        cnpj: typeof cnpj === 'string' ? cnpj.trim().slice(0, 32) : undefined,
        regimeTributario:
          typeof regimeTributario === 'string' ? regimeTributario.trim().slice(0, 60) : undefined,
        cnae: typeof cnae === 'string' ? cnae.trim().slice(0, 40) : undefined,
        ativo: typeof ativo === 'boolean' ? ativo : true,
      });
      res.status(201).json(saved);
    } catch (error) {
      if (error instanceof TenantOwnershipError) {
        return res.status(403).json({ error: error.message });
      }
      res.status(500).json({ error: 'Failed to save company' });
    }
  });

  app.post('/api/auth/recovery/dispatch', async (req, res) => {
    if (!isSameOriginApiMutation(req)) {
      return res.status(403).json({
        ok: false,
        error: 'Origem da requisição não autorizada para recuperação de senha.',
      });
    }

    const body = (req.body || {}) as Record<string, unknown>;
    const channel: ServerRecoveryChannel | null =
      body.channel === 'email' || body.channel === 'phone' ? body.channel : null;
    const userId = typeof body.userId === 'string' ? body.userId.trim().slice(0, 120) : '';
    const userName = typeof body.userName === 'string' ? body.userName.trim().slice(0, 120) : 'Usuário';
    const officeName =
      typeof body.officeName === 'string'
        ? body.officeName.trim().slice(0, 140)
        : 'APEX Gestão Contábil Inteligente';
    const rawDestination = typeof body.destination === 'string' ? body.destination : '';

    if (!channel || !userId) {
      return res.status(400).json({
        ok: false,
        error: 'Canal de recuperação e identificação do usuário são obrigatórios.',
      });
    }

    const destinationNormalized = normalizeServerRecoveryDestination(channel, rawDestination);
    if (!isValidServerRecoveryDestination(channel, destinationNormalized)) {
      return res.status(400).json({
        ok: false,
        error:
          channel === 'email'
            ? 'Informe um endereço de e-mail válido cadastrado.'
            : 'Informe um número de celular válido com DDD.',
      });
    }

    const clientIp = String(req.ip || req.socket.remoteAddress || 'unknown');
    const rateCheck = checkRecoveryDispatchRateLimit(`${clientIp}:${channel}:${destinationNormalized}`);
    if (!rateCheck.allowed) {
      return res.status(429).json({
        ok: false,
        error: `Muitas solicitações de recuperação. Aguarde ${Math.ceil((rateCheck.retryAfterSec || 60) / 60)} minuto(s) e tente novamente.`,
      });
    }

    const challenge = createRecoveryChallengeToken({
      userId,
      channel,
      destinationNormalized,
    });

    const delivery = await dispatchRecoveryCode({
      channel,
      destinationNormalized,
      userName,
      officeName,
      code: challenge.code,
    });

    return res.status(200).json({
      ok: true,
      delivered: delivery.delivered,
      deliveryProvider: delivery.deliveryProvider,
      detail: delivery.detail,
      challengeToken: delivery.delivered ? challenge.token : undefined,
      expiresAt: delivery.delivered ? challenge.expiresAt : undefined,
    });
  });

  app.post('/api/auth/recovery/verify', (req, res) => {
    if (!isSameOriginApiMutation(req)) {
      return res.status(403).json({
        ok: false,
        error: 'Origem da requisição não autorizada para validar recuperação.',
      });
    }

    const body = (req.body || {}) as Record<string, unknown>;
    const channel: ServerRecoveryChannel | null =
      body.channel === 'email' || body.channel === 'phone' ? body.channel : null;
    const userId = typeof body.userId === 'string' ? body.userId.trim().slice(0, 120) : '';
    const token = typeof body.challengeToken === 'string' ? body.challengeToken.trim() : '';
    const code = typeof body.code === 'string' ? body.code.trim() : '';
    const rawDestination = typeof body.destination === 'string' ? body.destination : '';

    if (!channel || !userId || !token || !code) {
      return res.status(400).json({
        ok: false,
        error: 'Preencha o código de 6 dígitos recebido para concluir a recuperação.',
      });
    }

    const destinationNormalized = normalizeServerRecoveryDestination(channel, rawDestination);
    const verified = verifyRecoveryChallengeToken({
      token,
      code,
      userId,
      channel,
      destinationNormalized,
    });

    if (!verified.ok) {
      return res.status(verified.statusCode).json({
        ok: false,
        error: verified.error,
      });
    }

    return res.status(200).json({ ok: true, verified: true });
  });

  // =========================================================================
  // FIRST-ACCESS IDENTITY VERIFICATION (SMS / EMAIL) & APPROVAL NOTIFICATIONS
  // =========================================================================
  app.post('/api/auth/first-access/send-code', async (req, res) => {
    if (!isSameOriginApiMutation(req)) {
      return res.status(403).json({
        ok: false,
        error: 'Origem da requisição não autorizada para envio de código de verificação.',
      });
    }

    const body = (req.body || {}) as Record<string, unknown>;
    const channel: FirstAccessChannel | null =
      body.channel === 'email' || body.channel === 'sms' ? body.channel : null;
    const userId = typeof body.userId === 'string' ? body.userId.trim().slice(0, 120) : '';
    const userName =
      typeof body.userName === 'string' ? body.userName.trim().slice(0, 120) : 'Usuário';
    const officeName =
      typeof body.officeName === 'string'
        ? body.officeName.trim().slice(0, 140)
        : 'APEX Inteligência Empresarial';
    const rawDestination = typeof body.destination === 'string' ? body.destination : '';

    if (!channel || !userId) {
      return res.status(400).json({
        ok: false,
        error: 'Canal de verificação (SMS ou e-mail) e identificação do usuário são obrigatórios.',
      });
    }

    const destinationNormalized = normalizeFirstAccessDestination(channel, rawDestination);
    if (!isValidFirstAccessDestination(channel, destinationNormalized)) {
      return res.status(400).json({
        ok: false,
        error:
          channel === 'email'
            ? 'O e-mail cadastrado não é válido para envio de código.'
            : 'O celular cadastrado não é válido para envio de SMS.',
      });
    }

    const cooldownKey = `${userId}:${channel}`;
    const cooldown = checkFirstAccessResendCooldown(cooldownKey);
    if (!cooldown.allowed) {
      return res.status(429).json({
        ok: false,
        cooldownActive: true,
        retryAfterSec: cooldown.retryAfterSec,
        error: `Aguarde ${cooldown.retryAfterSec} segundo(s) antes de solicitar um novo código.`,
      });
    }

    const challenge = createFirstAccessChallenge({
      userId,
      channel,
      destinationNormalized,
    });

    const delivery = await dispatchFirstAccessVerificationCode({
      channel,
      destinationNormalized,
      userName,
      officeName,
      code: challenge.code,
    });

    // Only apply the full 60s resend cooldown after an actual successful dispatch;
    // when delivery fails or the provider is unconfigured, use a brief 3s anti-spam guard
    // so the user can immediately switch channels (SMS <-> E-mail) without being trapped.
    if (delivery.delivered) {
      markFirstAccessResendCooldown(cooldownKey, Date.now(), FIRST_ACCESS_RESEND_COOLDOWN_MS);
    } else {
      markFirstAccessResendCooldown(cooldownKey, Date.now(), 3_000);
    }

    const maskedDestination =
      channel === 'email'
        ? maskEmailAddress(destinationNormalized)
        : maskPhoneNumber(destinationNormalized);

    return res.status(200).json({
      ok: true,
      delivered: delivery.delivered,
      deliveryStatus: delivery.status,
      provider: delivery.provider,
      detail: delivery.detail,
      maskedDestination,
      resendCooldownSec: delivery.delivered
        ? Math.round(FIRST_ACCESS_RESEND_COOLDOWN_MS / 1000)
        : 0,
      challengeToken: delivery.delivered ? challenge.token : undefined,
      expiresAt: delivery.delivered ? challenge.expiresAt : undefined,
    });
  });

  app.post('/api/auth/first-access/master-code', (req, res) => {
    if (!isSameOriginApiMutation(req)) {
      return res.status(403).json({
        ok: false,
        error: 'Origem da requisição não autorizada para emissão de código do Auditor Master.',
      });
    }

    const body = (req.body || {}) as Record<string, unknown>;
    const userId = typeof body.userId === 'string' ? body.userId.trim().slice(0, 120) : '';
    if (!userId) {
      return res.status(400).json({
        ok: false,
        error: 'Identificação do usuário é obrigatória para gerar o código de primeiro acesso.',
      });
    }

    const challenge = createMasterAssistedFirstAccessCode({ userId });
    return res.status(200).json({
      ok: true,
      code: challenge.code,
      challengeToken: challenge.token,
      expiresAt: challenge.expiresAt,
    });
  });

  app.post('/api/auth/first-access/verify-code', (req, res) => {
    if (!isSameOriginApiMutation(req)) {
      return res.status(403).json({
        ok: false,
        error: 'Origem da requisição não autorizada para validação do código.',
      });
    }

    const body = (req.body || {}) as Record<string, unknown>;
    const channel: FirstAccessChannel | null =
      body.channel === 'email' || body.channel === 'sms' || body.channel === 'master_assisted'
        ? body.channel
        : null;
    const userId = typeof body.userId === 'string' ? body.userId.trim().slice(0, 120) : '';
    const token = typeof body.challengeToken === 'string' ? body.challengeToken.trim() : '';
    const code = typeof body.code === 'string' ? body.code.trim() : '';
    const rawDestination = typeof body.destination === 'string' ? body.destination : '';

    if (!channel || !userId || !code || (channel !== 'master_assisted' && !token)) {
      return res.status(400).json({
        ok: false,
        error: 'Informe o código de 6 dígitos recebido para confirmar sua identidade.',
      });
    }

    const destinationNormalized = normalizeFirstAccessDestination(channel, rawDestination);
    const verified = verifyFirstAccessChallenge({
      token,
      code,
      userId,
      channel,
      destinationNormalized,
    });

    if (!verified.ok) {
      return res.status(verified.statusCode).json({
        ok: false,
        error: verified.error,
        locked: verified.locked,
        remainingAttempts: verified.remainingAttempts,
      });
    }

    return res.status(200).json({
      ok: true,
      verified: true,
      verificationProof: verified.verificationProof,
      verifiedAtIso: verified.verifiedAtIso,
    });
  });

  app.post('/api/notifications/access-approved', async (req, res) => {
    if (!isSameOriginApiMutation(req)) {
      return res.status(403).json({
        ok: false,
        error: 'Origem da requisição não autorizada.',
      });
    }

    const body = (req.body || {}) as Record<string, unknown>;
    const userName = typeof body.userName === 'string' ? body.userName.trim().slice(0, 120) : '';
    const username = typeof body.username === 'string' ? body.username.trim().slice(0, 80) : '';
    const companyName =
      typeof body.companyName === 'string' ? body.companyName.trim().slice(0, 160) : '';
    const officeName =
      typeof body.officeName === 'string'
        ? body.officeName.trim().slice(0, 140)
        : 'APEX Inteligência Empresarial';
    const protocolo =
      typeof body.protocolo === 'string' ? body.protocolo.trim().slice(0, 40) : undefined;
    const email = typeof body.email === 'string' ? body.email.trim().slice(0, 160) : undefined;
    const phone = typeof body.phone === 'string' ? body.phone.trim().slice(0, 40) : undefined;

    if (!userName || !companyName) {
      return res.status(400).json({
        ok: false,
        error: 'Nome do usuário e empresa vinculada são obrigatórios para notificação.',
      });
    }

    const deliveries = await dispatchAccessApprovedNotifications({
      userName,
      username: username || userName,
      companyName,
      officeName,
      protocolo,
      email,
      phone,
    });

    return res.status(200).json({
      ok: true,
      deliveries,
    });
  });

  app.get('/api/auth/verification/status', (_req, res) => {
    return res.status(200).json({
      ok: true,
      ...getVerificationDeliveryConfigStatus(),
    });
  });

  app.post('/api/auth/verification/test-dispatch', async (req, res) => {
    if (!isSameOriginApiMutation(req)) {
      return res.status(403).json({
        ok: false,
        error: 'Origem da requisição não autorizada para teste de envio.',
      });
    }

    const body = (req.body || {}) as Record<string, unknown>;
    const channel: 'email' | 'sms' | null =
      body.channel === 'email' || body.channel === 'sms' ? body.channel : null;
    const rawDestination = typeof body.destination === 'string' ? body.destination : '';
    const officeName =
      typeof body.officeName === 'string' && body.officeName.trim()
        ? body.officeName.trim().slice(0, 140)
        : 'APEX Inteligência Empresarial';

    if (!channel) {
      return res.status(400).json({
        ok: false,
        error: 'Selecione o canal de teste (e-mail ou SMS).',
      });
    }

    const destinationNormalized = normalizeFirstAccessDestination(channel, rawDestination);
    if (!isValidFirstAccessDestination(channel, destinationNormalized)) {
      return res.status(400).json({
        ok: false,
        error:
          channel === 'email'
            ? 'Informe um endereço de e-mail válido para testar o envio.'
            : 'Informe um número de celular brasileiro válido (com DDD) para testar o envio.',
      });
    }

    const cooldownKey = `test-dispatch:${channel}:${destinationNormalized}`;
    const cooldown = checkFirstAccessResendCooldown(cooldownKey);
    if (!cooldown.allowed) {
      return res.status(429).json({
        ok: false,
        retryAfterSec: cooldown.retryAfterSec,
        error: `Aguarde ${cooldown.retryAfterSec} segundo(s) antes de repetir o teste para este destino.`,
      });
    }

    const result = await dispatchVerificationTestCode({
      channel,
      destinationNormalized,
      officeName,
    });
    markFirstAccessResendCooldown(cooldownKey, Date.now(), result.delivered ? 30_000 : 3_000);

    return res.status(200).json({
      ok: true,
      delivered: result.delivered,
      deliveryStatus: result.status,
      provider: result.provider,
      detail: result.detail,
      maskedDestination:
        channel === 'email'
          ? maskEmailAddress(destinationNormalized)
          : maskPhoneNumber(destinationNormalized),
    });
  });

  app.get('/api/notifications/delivery-logs', (_req, res) => {
    return res.status(200).json({
      ok: true,
      logs: listDeliveryAttempts(50),
    });
  });

  // =========================================================================
  // VERCEL / GITHUB BASE SNAPSHOT SYNC (public/apex-vercel-base.json)
  // =========================================================================
  const resolveVercelBaseFilePath = () =>
    path.resolve(process.cwd(), 'public', 'apex-vercel-base.json');

  app.get('/api/deploy/vercel-base-status', (_req, res) => {
    const writable = !isServerlessRuntime();
    const targetFile = resolveVercelBaseFilePath();
    try {
      if (!fs.existsSync(targetFile)) {
        return res.status(200).json({
          ok: true,
          writable,
          enabled: false,
          snapshotId: null,
          exportedAt: null,
          label: null,
          summary: null,
        });
      }
      const raw = fs.readFileSync(targetFile, 'utf8');
      const parsed = JSON.parse(raw) as Record<string, unknown>;
      const meta = (parsed._vercelBase || {}) as Record<string, unknown>;
      const enabled = meta.enabled === true;
      const clients = Array.isArray(parsed.c) ? parsed.c.length : 0;
      const entries = Array.isArray(parsed.l) ? parsed.l.length : 0;
      const bills = Array.isArray(parsed.clientFinancialBills)
        ? (parsed.clientFinancialBills as Array<Record<string, unknown>>)
        : [];
      const payablesCount =
        (Array.isArray(parsed.l)
          ? (parsed.l as Array<Record<string, unknown>>).filter((x) => x.tipo === 'p').length
          : 0) + bills.filter((b) => b.tipo === 'pagar').length;
      const receivablesCount =
        (Array.isArray(parsed.l)
          ? (parsed.l as Array<Record<string, unknown>>).filter((x) => x.tipo === 'r').length
          : 0) + bills.filter((b) => b.tipo === 'receber').length;
      const contracts = Array.isArray(parsed.m) ? parsed.m.length : 0;
      const documents =
        (Array.isArray(parsed.d) ? parsed.d.length : 0) +
        (Array.isArray(parsed.clientUploads) ? parsed.clientUploads.length : 0);
      const authUsersCount = Array.isArray(parsed._authUsers) ? parsed._authUsers.length : 0;
      const embeddedBlobsCount =
        parsed._embeddedBlobs && typeof parsed._embeddedBlobs === 'object'
          ? Object.keys(parsed._embeddedBlobs as Record<string, unknown>).length
          : 0;

      return res.status(200).json({
        ok: true,
        writable,
        enabled,
        snapshotId: typeof meta.snapshotId === 'string' && meta.snapshotId ? meta.snapshotId : null,
        exportedAt: typeof meta.exportedAt === 'string' && meta.exportedAt ? meta.exportedAt : null,
        label: typeof meta.label === 'string' && meta.label ? meta.label : null,
        sizeBytes: Buffer.byteLength(raw, 'utf8'),
        summary: enabled
          ? {
              clients,
              entries,
              payablesCount,
              receivablesCount,
              contracts,
              documents,
              authUsersCount,
              embeddedBlobsCount,
            }
          : null,
      });
    } catch {
      return res.status(200).json({
        ok: true,
        writable,
        enabled: false,
        snapshotId: null,
        exportedAt: null,
        label: null,
        summary: null,
      });
    }
  });

  app.post('/api/deploy/write-vercel-base', (req, res) => {
    if (isServerlessRuntime()) {
      return res.status(403).json({
        ok: false,
        writable: false,
        error:
          'Em produção na Vercel o sistema de arquivos é somente leitura. Baixe o arquivo apex-vercel-base.json e envie para public/apex-vercel-base.json no GitHub.',
      });
    }
    if (!isSameOriginApiMutation(req)) {
      return res.status(403).json({
        ok: false,
        error: 'Origem da requisição não autorizada para gravar a base de deploy.',
      });
    }

    const body = (req.body || {}) as Record<string, unknown>;
    const rawSnapshotJson =
      typeof body.snapshotJson === 'string' ? body.snapshotJson : '';
    if (!rawSnapshotJson || rawSnapshotJson.length > 15_000_000) {
      return res.status(400).json({
        ok: false,
        error: 'Pacote de dados ausente ou excede o limite seguro de 15 MB para publicação no GitHub/Vercel.',
      });
    }

    let parsed: Record<string, unknown>;
    try {
      const candidate = JSON.parse(rawSnapshotJson);
      if (!candidate || typeof candidate !== 'object' || Array.isArray(candidate)) {
        return res.status(400).json({ ok: false, error: 'Estrutura JSON inválida.' });
      }
      parsed = candidate as Record<string, unknown>;
    } catch {
      return res.status(400).json({ ok: false, error: 'JSON malformado.' });
    }

    const meta = parsed._vercelBase as Record<string, unknown> | undefined;
    if (
      !meta ||
      meta.enabled !== true ||
      typeof meta.snapshotId !== 'string' ||
      !meta.snapshotId.trim() ||
      !Array.isArray(parsed.c) ||
      !Array.isArray(parsed.l) ||
      !Array.isArray(parsed.m)
    ) {
      return res.status(400).json({
        ok: false,
        error: 'O pacote precisa conter os dados válidos do APEX e metadados _vercelBase ativos.',
      });
    }

    const stripUnsafeKeys = (val: unknown): unknown => {
      if (val === null || typeof val !== 'object') return val;
      if (Array.isArray(val)) return val.map(stripUnsafeKeys);
      const cleanObj: Record<string, unknown> = {};
      for (const [k, v] of Object.entries(val as Record<string, unknown>)) {
        if (k === '__proto__' || k === 'constructor' || k === 'prototype') continue;
        cleanObj[k] = stripUnsafeKeys(v);
      }
      return cleanObj;
    };

    try {
      const safeSerialized = JSON.stringify(stripUnsafeKeys(parsed), null, 2);
      const targetFile = resolveVercelBaseFilePath();
      const targetDir = path.dirname(targetFile);
      if (!fs.existsSync(targetDir)) {
        fs.mkdirSync(targetDir, { recursive: true });
      }
      const tempFile = `${targetFile}.tmp`;
      fs.writeFileSync(tempFile, safeSerialized, 'utf8');
      fs.renameSync(tempFile, targetFile);

      return res.status(200).json({
        ok: true,
        writable: true,
        path: 'public/apex-vercel-base.json',
        snapshotId: meta.snapshotId,
        exportedAt: meta.exportedAt || new Date().toISOString(),
        sizeBytes: Buffer.byteLength(safeSerialized, 'utf8'),
      });
    } catch (err) {
      console.error('Erro ao gravar public/apex-vercel-base.json:', err);
      return res.status(500).json({
        ok: false,
        error: 'Não foi possível gravar o arquivo de base no projeto.',
      });
    }
  });

  app.use('/api', (req, res) => {
    return res.status(404).json({
      ok: false,
      error: `Rota de API não encontrada (${req.method} ${req.originalUrl}).`,
    });
  });

  return app;
}
