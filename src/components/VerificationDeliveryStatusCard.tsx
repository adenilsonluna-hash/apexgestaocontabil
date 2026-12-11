import { FormEvent, useCallback, useEffect, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Mail,
  RefreshCw,
  Send,
  ShieldCheck,
  Smartphone,
} from 'lucide-react';

interface VerificationStatusResponse {
  ok: boolean;
  apiOnline: boolean;
  serverlessRuntime: boolean;
  signingSecretConfigured: boolean;
  email: {
    configured: boolean;
    activeProvider: 'resend' | 'brevo' | 'sendgrid' | 'email_webhook' | 'none';
    fromEmailConfigured: boolean;
    fromEmailMasked: string | null;
    warning: string | null;
  };
  sms: {
    configured: boolean;
    activeProvider: 'twilio' | 'webhook' | 'whatsapp_fallback';
    warning: string | null;
  };
}

interface VerificationDeliveryStatusCardProps {
  officeName?: string;
  defaultEmail?: string;
  defaultPhone?: string;
}

const EMAIL_PROVIDER_LABELS: Record<
  VerificationStatusResponse['email']['activeProvider'],
  string
> = {
  resend: 'Resend',
  brevo: 'Brevo',
  sendgrid: 'SendGrid',
  email_webhook: 'Webhook HTTPS de E-mail',
  none: 'Não configurado',
};

const SMS_PROVIDER_LABELS: Record<
  VerificationStatusResponse['sms']['activeProvider'],
  string
> = {
  twilio: 'Twilio SMS',
  webhook: 'Webhook HTTPS de SMS',
  whatsapp_fallback: 'WhatsApp do Escritório (fallback)',
};

export function VerificationDeliveryStatusCard({
  officeName,
  defaultEmail,
  defaultPhone,
}: VerificationDeliveryStatusCardProps) {
  const [status, setStatus] = useState<VerificationStatusResponse | null>(null);
  const [loadingStatus, setLoadingStatus] = useState(true);
  const [statusError, setStatusError] = useState<string | null>(null);

  const [testChannel, setTestChannel] = useState<'email' | 'sms'>('email');
  const [testDestination, setTestDestination] = useState(defaultEmail || '');
  const [sendingTest, setSendingTest] = useState(false);
  const [testResult, setTestResult] = useState<{
    ok: boolean;
    delivered: boolean;
    detail: string;
  } | null>(null);

  const fetchStatus = useCallback(async () => {
    setLoadingStatus(true);
    setStatusError(null);
    try {
      const res = await fetch('/api/auth/verification/status', {
        headers: { Accept: 'application/json' },
      });
      if (!res.ok) {
        setStatus(null);
        setStatusError(
          `A rota de verificação respondeu com HTTP ${res.status}. Verifique se o backend/Vercel Functions está publicado corretamente.`,
        );
        return;
      }
      const data = (await res.json()) as VerificationStatusResponse;
      if (!data.ok) {
        setStatus(null);
        setStatusError('Não foi possível consultar o status dos canais de verificação.');
        return;
      }
      setStatus(data);
    } catch {
      setStatus(null);
      setStatusError('Falha ao consultar a API de envio de códigos de verificação.');
    } finally {
      setLoadingStatus(false);
    }
  }, []);

  useEffect(() => {
    void fetchStatus();
  }, [fetchStatus]);

  const handleSelectChannel = (next: 'email' | 'sms') => {
    setTestChannel(next);
    setTestResult(null);
    if (next === 'email') {
      setTestDestination(defaultEmail || '');
    } else {
      setTestDestination(defaultPhone || '');
    }
  };

  const handleTestDispatch = async (e: FormEvent) => {
    e.preventDefault();
    setTestResult(null);
    const trimmed = testDestination.trim();
    if (!trimmed) {
      setTestResult({
        ok: false,
        delivered: false,
        detail:
          testChannel === 'email'
            ? 'Informe um endereço de e-mail para realizar o teste.'
            : 'Informe um celular com DDD para realizar o teste.',
      });
      return;
    }

    setSendingTest(true);
    try {
      const res = await fetch('/api/auth/verification/test-dispatch', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Requested-With': 'apex-ui',
        },
        body: JSON.stringify({
          channel: testChannel,
          destination: trimmed,
          officeName: officeName || 'APEX Inteligência Empresarial',
        }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        delivered?: boolean;
        detail?: string;
        error?: string;
      };
      if (!res.ok || !data.ok) {
        setTestResult({
          ok: false,
          delivered: false,
          detail:
            data.error ||
            `A API retornou HTTP ${res.status} ao testar o envio do código.`,
        });
        return;
      }
      setTestResult({
        ok: true,
        delivered: Boolean(data.delivered),
        detail:
          data.detail ||
          (data.delivered
            ? 'Código de teste enviado com sucesso.'
            : 'Provedor não configurado neste servidor.'),
      });
    } catch {
      setTestResult({
        ok: false,
        delivered: false,
        detail: 'Falha de comunicação ao solicitar o envio de teste.',
      });
    } finally {
      setSendingTest(false);
    }
  };

  return (
    <section
      data-testid="verification-delivery-status-card"
      className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111C31] p-5 space-y-4 shadow-xs"
    >
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="space-y-1">
          <div className="flex items-center gap-2">
            <ShieldCheck className="h-4.5 w-4.5 text-teal-600 dark:text-teal-400 shrink-0" />
            <h3 className="text-sm font-extrabold text-[#0B1F40] dark:text-slate-100">
              Envio de Códigos de Verificação (Primeiro Acesso, 2FA e Recuperação)
            </h3>
          </div>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Diagnóstico em tempo real dos canais configurados nas variáveis de ambiente do servidor (Vercel / Secrets). Chaves nunca são exibidas ou gravadas no navegador.
          </p>
        </div>
        <button
          type="button"
          onClick={() => void fetchStatus()}
          disabled={loadingStatus}
          data-testid="verification-status-refresh-btn"
          className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/70 px-3 py-1.5 text-xs font-bold text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition cursor-pointer disabled:opacity-60"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${loadingStatus ? 'animate-spin' : ''}`} />
          <span>Atualizar status</span>
        </button>
      </div>

      {statusError && (
        <div
          data-testid="verification-status-error"
          className="rounded-xl border border-rose-200 dark:border-rose-500/40 bg-rose-50 dark:bg-rose-500/10 px-3.5 py-2.5 text-xs font-semibold text-rose-800 dark:text-rose-200 flex items-start gap-2"
        >
          <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5" />
          <span>{statusError}</span>
        </div>
      )}

      {status && (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          {/* Email channel card */}
          <div
            data-testid="verification-email-status"
            className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/40 p-3.5 space-y-2"
          >
            <div className="flex items-center justify-between gap-2">
              <span className="inline-flex items-center gap-1.5 text-xs font-bold text-[#0B1F40] dark:text-slate-100">
                <Mail className="h-3.5 w-3.5 text-teal-600 dark:text-teal-400" />
                Canal de E-mail
              </span>
              <span
                className={`inline-flex items-center gap-1 rounded-lg px-2 py-0.5 text-[11px] font-bold ${
                  status.email.configured
                    ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-500/20 dark:text-emerald-300'
                    : 'bg-amber-100 text-amber-800 dark:bg-amber-500/20 dark:text-amber-300'
                }`}
              >
                {status.email.configured ? (
                  <>
                    <CheckCircle2 className="h-3 w-3" />
                    Ativo · {EMAIL_PROVIDER_LABELS[status.email.activeProvider]}
                  </>
                ) : (
                  <>
                    <AlertTriangle className="h-3 w-3" />
                    Aguardando variável no servidor
                  </>
                )}
              </span>
            </div>

            {status.email.warning && (
              <p className="text-[11px] font-semibold text-amber-700 dark:text-amber-300">
                {status.email.warning}
              </p>
            )}

            <p className="text-[11px] text-slate-600 dark:text-slate-400 leading-relaxed">
              {status.email.configured ? (
                <>
                  Remetente:{' '}
                  <strong className="text-slate-800 dark:text-slate-200">
                    {status.email.fromEmailMasked || 'padrão do provedor'}
                  </strong>
                  . Códigos de primeiro acesso, 2FA e recuperação serão enviados automaticamente.
                </>
              ) : (
                <>
                  Defina nas variáveis de ambiente da Vercel (ou Secrets) uma das opções:{' '}
                  <code className="font-mono text-[10.5px]">RESEND_API_KEY</code>,{' '}
                  <code className="font-mono text-[10.5px]">BREVO_API_KEY</code>,{' '}
                  <code className="font-mono text-[10.5px]">SENDGRID_API_KEY</code> ou{' '}
                  <code className="font-mono text-[10.5px]">EMAIL_WEBHOOK_URL</code>, junto com{' '}
                  <code className="font-mono text-[10.5px]">RECOVERY_FROM_EMAIL</code>.
                </>
              )}
            </p>
          </div>

          {/* SMS / WhatsApp channel card */}
          <div
            data-testid="verification-sms-status"
            className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/40 p-3.5 space-y-2"
          >
            <div className="flex items-center justify-between gap-2">
              <span className="inline-flex items-center gap-1.5 text-xs font-bold text-[#0B1F40] dark:text-slate-100">
                <Smartphone className="h-3.5 w-3.5 text-teal-600 dark:text-teal-400" />
                Canal de SMS / Celular
              </span>
              <span
                className={`inline-flex items-center gap-1 rounded-lg px-2 py-0.5 text-[11px] font-bold ${
                  status.sms.configured
                    ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-500/20 dark:text-emerald-300'
                    : 'bg-sky-100 text-sky-800 dark:bg-sky-500/20 dark:text-sky-300'
                }`}
              >
                {status.sms.configured ? (
                  <>
                    <CheckCircle2 className="h-3 w-3" />
                    Ativo · {SMS_PROVIDER_LABELS[status.sms.activeProvider]}
                  </>
                ) : (
                  <>Fallback · WhatsApp / Master</>
                )}
              </span>
            </div>

            {status.sms.warning && (
              <p className="text-[11px] font-semibold text-amber-700 dark:text-amber-300">
                {status.sms.warning}
              </p>
            )}

            <p className="text-[11px] text-slate-600 dark:text-slate-400 leading-relaxed">
              {status.sms.configured ? (
                <>
                  Envio automático de SMS habilitado via{' '}
                  <strong className="text-slate-800 dark:text-slate-200">
                    {SMS_PROVIDER_LABELS[status.sms.activeProvider]}
                  </strong>
                  .
                </>
              ) : (
                <>
                  Para envio direto por SMS, configure{' '}
                  <code className="font-mono text-[10.5px]">TWILIO_ACCOUNT_SID</code>,{' '}
                  <code className="font-mono text-[10.5px]">TWILIO_AUTH_TOKEN</code> e{' '}
                  <code className="font-mono text-[10.5px]">TWILIO_FROM_NUMBER</code> (ou{' '}
                  <code className="font-mono text-[10.5px]">SMS_WEBHOOK_URL</code>). Sem gateway SMS, o sistema tenta o WhatsApp conectado do escritório ou permite o código do Auditor Master.
                </>
              )}
            </p>
          </div>
        </div>
      )}

      {status && !status.signingSecretConfigured && (
        <div className="rounded-xl border border-amber-200 dark:border-amber-500/30 bg-amber-50/70 dark:bg-amber-500/10 px-3.5 py-2 text-[11px] text-amber-900 dark:text-amber-200">
          <strong>Recomendação para Vercel:</strong> defina a variável de ambiente{' '}
          <code className="font-mono">RECOVERY_SIGNING_SECRET</code> (mínimo 16 caracteres) para manter os códigos de confirmação válidos entre reinícios serverless.
        </div>
      )}

      {/* Diagnostic test form (no API key fields — destination only) */}
      <form
        onSubmit={(e) => void handleTestDispatch(e)}
        className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/60 dark:bg-slate-900/30 p-3.5 space-y-2.5"
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="text-xs font-bold text-[#0B1F40] dark:text-slate-100">
            Testar envio de código de verificação
          </span>
          <div className="inline-flex rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 p-0.5 text-[11px] font-bold">
            <button
              type="button"
              data-testid="verification-test-channel-email"
              onClick={() => handleSelectChannel('email')}
              className={`rounded-md px-2.5 py-1 transition cursor-pointer ${
                testChannel === 'email'
                  ? 'bg-[#0B1F40] text-white dark:bg-teal-600'
                  : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
              }`}
            >
              E-mail
            </button>
            <button
              type="button"
              data-testid="verification-test-channel-sms"
              onClick={() => handleSelectChannel('sms')}
              className={`rounded-md px-2.5 py-1 transition cursor-pointer ${
                testChannel === 'sms'
                  ? 'bg-[#0B1F40] text-white dark:bg-teal-600'
                  : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
              }`}
            >
              SMS / Celular
            </button>
          </div>
        </div>

        <div className="flex flex-col sm:flex-row gap-2">
          <input
            type={testChannel === 'email' ? 'email' : 'tel'}
            data-testid="verification-test-destination-input"
            value={testDestination}
            onChange={(e) => setTestDestination(e.target.value)}
            placeholder={
              testChannel === 'email' ? 'destinatario@empresa.com.br' : '(11) 99999-0000'
            }
            className="flex-1 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-xs text-slate-900 dark:text-slate-100 focus:border-teal-500 focus:outline-none"
          />
          <button
            type="submit"
            disabled={sendingTest}
            data-testid="verification-test-send-btn"
            className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-[#0B1F40] hover:bg-[#132E5B] dark:bg-teal-600 dark:hover:bg-teal-500 px-4 py-2 text-xs font-bold text-white transition cursor-pointer disabled:opacity-60 whitespace-nowrap"
          >
            <Send className="h-3.5 w-3.5" />
            <span>{sendingTest ? 'Enviando teste...' : 'Enviar código de teste'}</span>
          </button>
        </div>

        {testResult && (
          <div
            data-testid="verification-test-result"
            className={`rounded-lg px-3 py-2 text-[11.5px] font-semibold ${
              testResult.delivered
                ? 'border border-emerald-200 bg-emerald-50 text-emerald-800 dark:border-emerald-500/40 dark:bg-emerald-500/10 dark:text-emerald-200'
                : 'border border-amber-200 bg-amber-50 text-amber-900 dark:border-amber-500/40 dark:bg-amber-500/10 dark:text-amber-200'
            }`}
          >
            {testResult.detail}
          </div>
        )}
      </form>
    </section>
  );
}
