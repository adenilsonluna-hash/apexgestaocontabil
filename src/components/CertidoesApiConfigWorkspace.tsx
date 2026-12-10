import { FormEvent, useCallback, useEffect, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  ExternalLink,
  Eye,
  EyeOff,
  KeyRound,
  Loader2,
  Lock,
  RefreshCw,
  ShieldCheck,
  Trash2,
} from 'lucide-react';
import { useConfirmAction } from './ConfirmDialogContext';

type ApiProviderId = 'serpro' | 'infosimples';
type CredentialSource = 'cofre_servidor' | 'variavel_ambiente' | 'nao_configurada';

interface ProviderVaultPublicState {
  id: ApiProviderId;
  configured: boolean;
  source: CredentialSource;
  hasVaultOverride: boolean;
  hasEnvFallback: boolean;
  updatedAtIso?: string;
  updatedBy?: string;
  maskedFields: Record<string, string>;
  timeoutSeconds?: number;
}

interface ApiIntegrationResponse {
  ok?: boolean;
  error?: string;
  serproCndConfigured?: boolean;
  infosimplesConfigured?: boolean;
  anyApiConfigured?: boolean;
  activeProviders?: ApiProviderId[];
  supportedCertidaoIds?: string[];
  vault?: {
    encryptionAlgorithm: string;
    persistentKeyConfigured: boolean;
    providers: Record<ApiProviderId, ProviderVaultPublicState>;
  };
  results?: ProviderLiveTestResult[];
  testedAtIso?: string;
}

interface ProviderLiveTestResult {
  id: ApiProviderId;
  nome: string;
  status: 'ok' | 'nao_configurada' | 'erro_autenticacao' | 'erro_conexao';
  message: string;
  httpStatus?: number;
}

interface CertidoesApiConfigWorkspaceProps {
  actorName?: string;
  onNotify: (msg: string, isOk?: boolean) => void;
  onAudit?: (action: string) => void;
  onOpenCertidoes?: () => void;
}

const CERTIFICATE_COVERAGE_LIST: Array<{
  id: string;
  nome: string;
  orgao: string;
  provedores: string;
}> = [
  {
    id: 'cnd_federal',
    nome: 'CND Conjunta Federal (Tributos e Dívida Ativa)',
    orgao: 'Receita Federal / PGFN',
    provedores: 'SERPRO ou Infosimples',
  },
  {
    id: 'crf_fgts',
    nome: 'CRF — Certificado de Regularidade do FGTS',
    orgao: 'Caixa Econômica Federal',
    provedores: 'Infosimples',
  },
  {
    id: 'cndt_trabalhista',
    nome: 'CNDT — Certidão Negativa de Débitos Trabalhistas',
    orgao: 'Tribunal Superior do Trabalho (TST)',
    provedores: 'Infosimples',
  },
  {
    id: 'cnd_estadual',
    nome: 'CND Estadual (ICMS / Dívida Ativa)',
    orgao: 'SEFAZ (27 UFs)',
    provedores: 'Infosimples',
  },
  {
    id: 'sintegra_ccc',
    nome: 'SINTEGRA / Cadastro Centralizado de Contribuintes',
    orgao: 'SEFAZ Estadual / SVRS',
    provedores: 'Infosimples',
  },
  {
    id: 'cnd_municipal',
    nome: 'CND Municipal (ISS / Tributos Mobiliários)',
    orgao: 'Prefeituras integradas (SP, RJ, BH, Curitiba, DF)',
    provedores: 'Infosimples',
  },
  {
    id: 'cartao_cnpj',
    nome: 'Comprovante de Inscrição e Situação Cadastral (CNPJ)',
    orgao: 'Receita Federal do Brasil',
    provedores: 'Infosimples',
  },
  {
    id: 'simples_nacional',
    nome: 'Consulta Optantes pelo Simples Nacional / SIMEI',
    orgao: 'Receita Federal / CGSN',
    provedores: 'Infosimples',
  },
];

const formatSourceLabel = (source?: CredentialSource): string => {
  if (source === 'cofre_servidor') return 'Ativa · Cofre Criptografado';
  if (source === 'variavel_ambiente') return 'Ativa · Variável de Ambiente';
  return 'Não configurada';
};

const formatDateTimeBr = (iso?: string): string => {
  if (!iso) return '';
  const dt = new Date(iso);
  if (Number.isNaN(dt.getTime())) return '';
  return dt.toLocaleString('pt-BR', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
};

export function CertidoesApiConfigWorkspace({
  actorName,
  onNotify,
  onAudit,
  onOpenCertidoes,
}: CertidoesApiConfigWorkspaceProps) {
  const { confirmDelete } = useConfirmAction();
  const [loading, setLoading] = useState(true);
  const [statusData, setStatusData] = useState<ApiIntegrationResponse | null>(null);

  // Infosimples form state (always cleared right after saving)
  const [infosimplesToken, setInfosimplesToken] = useState('');
  const [infosimplesTimeout, setInfosimplesTimeout] = useState('90');
  const [showInfosimplesToken, setShowInfosimplesToken] = useState(false);
  const [savingInfosimples, setSavingInfosimples] = useState(false);
  const [infosimplesError, setInfosimplesError] = useState('');

  // SERPRO form state (always cleared right after saving)
  const [serproKey, setSerproKey] = useState('');
  const [serproSecret, setSerproSecret] = useState('');
  const [showSerproKey, setShowSerproKey] = useState(false);
  const [showSerproSecret, setShowSerproSecret] = useState(false);
  const [savingSerpro, setSavingSerpro] = useState(false);
  const [serproError, setSerproError] = useState('');

  // Connection testing & removal states
  const [testingTarget, setTestingTarget] = useState<'all' | ApiProviderId | null>(null);
  const [removingProvider, setRemovingProvider] = useState<ApiProviderId | null>(null);
  const [testResultsByProvider, setTestResultsByProvider] = useState<
    Partial<Record<ApiProviderId, ProviderLiveTestResult>>
  >({});

  const loadIntegrationStatus = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch('/api/certidoes/integracoes', {
        headers: { Accept: 'application/json' },
      });
      const data = (await res.json()) as ApiIntegrationResponse;
      if (res.ok && data.ok) {
        setStatusData(data);
        const savedTimeout = data.vault?.providers?.infosimples?.timeoutSeconds;
        if (typeof savedTimeout === 'number' && savedTimeout >= 20) {
          setInfosimplesTimeout(String(savedTimeout));
        }
      }
    } catch {
      onNotify('Não foi possível carregar o status das integrações no servidor.', false);
    } finally {
      setLoading(false);
    }
  }, [onNotify]);

  useEffect(() => {
    void loadIntegrationStatus();
  }, [loadIntegrationStatus]);

  const infosimplesVault = statusData?.vault?.providers?.infosimples;
  const serproVault = statusData?.vault?.providers?.serpro;
  const activeProvidersCount = statusData?.activeProviders?.length || 0;
  const supportedCertIds = new Set(statusData?.supportedCertidaoIds || []);

  const handleSaveInfosimples = async (e: FormEvent) => {
    e.preventDefault();
    setInfosimplesError('');

    const cleanToken = infosimplesToken.trim();
    if (cleanToken.length < 4) {
      setInfosimplesError('Informe o Token da API Infosimples com pelo menos 4 caracteres.');
      return;
    }

    setSavingInfosimples(true);
    try {
      const res = await fetch('/api/certidoes/credenciais', {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          Accept: 'application/json',
          'X-Requested-With': 'apex-ui',
        },
        body: JSON.stringify({
          provider: 'infosimples',
          infosimplesToken: cleanToken,
          infosimplesTimeoutSeconds: Number(infosimplesTimeout) || 90,
          updatedBy: actorName || 'Administrador',
        }),
      });
      const data = (await res.json()) as ApiIntegrationResponse;
      if (!res.ok || !data.ok) {
        setInfosimplesError(data.error || 'Não foi possível salvar o Token da Infosimples.');
        return;
      }

      setStatusData(data);
      // Clear secret from browser memory immediately after server encryption
      setInfosimplesToken('');
      setShowInfosimplesToken(false);
      setTestResultsByProvider((prev) => ({ ...prev, infosimples: undefined }));
      onAudit?.('Credencial Infosimples API v2 salva no cofre criptografado do servidor');
      onNotify('Token da Infosimples criptografado e salvo no servidor com sucesso.', true);
    } catch {
      setInfosimplesError('Falha de comunicação com o servidor ao salvar o token.');
    } finally {
      setSavingInfosimples(false);
    }
  };

  const handleSaveSerpro = async (e: FormEvent) => {
    e.preventDefault();
    setSerproError('');

    const cleanKey = serproKey.trim();
    const cleanSecret = serproSecret.trim();
    if (cleanKey.length < 4 || cleanSecret.length < 4) {
      setSerproError('Informe Consumer Key e Consumer Secret válidos do portal SERPRO.');
      return;
    }

    setSavingSerpro(true);
    try {
      const res = await fetch('/api/certidoes/credenciais', {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          Accept: 'application/json',
          'X-Requested-With': 'apex-ui',
        },
        body: JSON.stringify({
          provider: 'serpro',
          serproConsumerKey: cleanKey,
          serproConsumerSecret: cleanSecret,
          updatedBy: actorName || 'Administrador',
        }),
      });
      const data = (await res.json()) as ApiIntegrationResponse;
      if (!res.ok || !data.ok) {
        setSerproError(data.error || 'Não foi possível salvar as credenciais SERPRO.');
        return;
      }

      setStatusData(data);
      // Clear secrets from browser memory immediately after server encryption
      setSerproKey('');
      setSerproSecret('');
      setShowSerproKey(false);
      setShowSerproSecret(false);
      setTestResultsByProvider((prev) => ({ ...prev, serpro: undefined }));
      onAudit?.('Credenciais SERPRO Consulta CND salvas no cofre criptografado do servidor');
      onNotify('Credenciais SERPRO criptografadas e salvas no servidor com sucesso.', true);
    } catch {
      setSerproError('Falha de comunicação com o servidor ao salvar as credenciais SERPRO.');
    } finally {
      setSavingSerpro(false);
    }
  };

  const handleRemoveProvider = async (provider: ApiProviderId) => {
    const label = provider === 'infosimples' ? 'Infosimples API v2' : 'SERPRO Consulta CND';
    const confirmed = await confirmDelete({
      entityKind: 'credenciais da API',
      entityName: label,
      verb: 'remover',
      extraDetail: 'A consulta automática de certidões por este provedor será desativada.',
    });
    if (!confirmed) return;
    setRemovingProvider(provider);
    try {
      const res = await fetch(`/api/certidoes/credenciais/${provider}`, {
        method: 'DELETE',
        headers: {
          Accept: 'application/json',
          'X-Requested-With': 'apex-ui',
        },
      });
      const data = (await res.json()) as ApiIntegrationResponse;
      if (!res.ok || !data.ok) {
        onNotify(data.error || 'Não foi possível remover a credencial do cofre.', false);
        return;
      }
      setStatusData(data);
      setTestResultsByProvider((prev) => ({ ...prev, [provider]: undefined }));
      const label = provider === 'infosimples' ? 'Infosimples API v2' : 'SERPRO Consulta CND';
      onAudit?.(`Credenciais da API ${label} removidas do cofre do servidor`);
      onNotify(`Credenciais de ${label} removidas do cofre do servidor.`, true);
    } catch {
      onNotify('Falha de comunicação ao remover credenciais do servidor.', false);
    } finally {
      setRemovingProvider(null);
    }
  };

  const handleTestApis = async (target: 'all' | ApiProviderId) => {
    setTestingTarget(target);
    try {
      const res = await fetch('/api/certidoes/testar-integracoes', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Accept: 'application/json',
          'X-Requested-With': 'apex-ui',
        },
        body: JSON.stringify(target === 'all' ? {} : { provider: target }),
      });
      const data = (await res.json()) as ApiIntegrationResponse;
      if (!res.ok || !data.ok) {
        onNotify(data.error || 'Não foi possível testar as integrações no momento.', false);
        return;
      }

      setStatusData(data);
      const nextMap: Partial<Record<ApiProviderId, ProviderLiveTestResult>> = {
        ...testResultsByProvider,
      };
      for (const item of data.results || []) {
        nextMap[item.id] = item;
      }
      setTestResultsByProvider(nextMap);

      const okCount = (data.results || []).filter((r) => r.status === 'ok').length;
      if (okCount > 0) {
        onNotify(
          `${okCount} integração(ões) autenticada(s) com sucesso para emissão automática de certidões.`,
          true,
        );
      } else {
        onNotify(
          'Teste concluído: revise o retorno de autenticação abaixo ou informe credenciais válidas.',
          false,
        );
      }
    } catch {
      onNotify('Falha de comunicação ao testar as APIs no servidor.', false);
    } finally {
      setTestingTarget(null);
    }
  };

  const renderTestFeedback = (providerId: ApiProviderId) => {
    const result = testResultsByProvider[providerId];
    if (!result) return null;

    const tone =
      result.status === 'ok'
        ? 'border-emerald-200 bg-emerald-50/70 text-emerald-900 dark:border-emerald-800/70 dark:bg-emerald-950/30 dark:text-emerald-200'
        : result.status === 'nao_configurada'
          ? 'border-amber-200 bg-amber-50/70 text-amber-900 dark:border-amber-800/70 dark:bg-amber-950/30 dark:text-amber-200'
          : 'border-rose-200 bg-rose-50/70 text-rose-900 dark:border-rose-800/70 dark:bg-rose-950/30 dark:text-rose-200';

    return (
      <div
        role="status"
        className={`rounded-lg border px-3 py-2 text-xs leading-relaxed flex items-start gap-2 ${tone}`}
      >
        {result.status === 'ok' ? (
          <CheckCircle2 className="h-4 w-4 shrink-0 mt-0.5 text-emerald-600 dark:text-emerald-400" />
        ) : (
          <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" />
        )}
        <div>
          <div className="font-bold">
            {result.status === 'ok'
              ? 'Conexão autenticada'
              : result.status === 'nao_configurada'
                ? 'Credencial ausente'
                : result.status === 'erro_autenticacao'
                  ? 'Falha na autenticação'
                  : 'Falha de conexão'}
            {result.httpStatus ? ` (HTTP ${result.httpStatus})` : ''}
          </div>
          <p className="mt-0.5 opacity-95">{result.message}</p>
        </div>
      </div>
    );
  };

  return (
    <div className="space-y-4">
      {/* Header & Security Vault Overview */}
      <div className="rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-white dark:bg-[#111F36] p-4 space-y-3.5">
        <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-3">
          <div className="flex items-start gap-3 min-w-0 flex-1">
            <div className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-[#D4DCE8] dark:border-[#2A3D5E] bg-[#F4F7FC] dark:bg-[#0C182B] text-[#0B1F40] dark:text-[#D4A437]">
              <KeyRound className="h-4 w-4" />
            </div>
            <div className="min-w-0">
              <h3 className="text-sm font-extrabold text-[#0B1F40] dark:text-[#F1F3F8]">
                Configuração de Chaves de API — Certidões Automatizadas
              </h3>
              <p className="text-xs text-[#5A6A85] dark:text-[#9AA8C0] mt-0.5">
                Cadastre suas credenciais oficiais da <strong>Infosimples API v2</strong> e/ou{' '}
                <strong>SERPRO Consulta CND</strong>. As chaves são criptografadas no cofre do
                servidor (AES-256-GCM) e nunca são salvas no navegador.
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => void handleTestApis('all')}
              disabled={testingTarget !== null || loading}
              className="inline-flex items-center gap-1.5 rounded-lg border border-[#D4DCE8] dark:border-[#2A3D5E] bg-[#F8FAFD] dark:bg-[#0C182B] px-3 py-1.5 text-xs font-bold text-[#0B1F40] dark:text-[#F1F3F8] hover:border-[#0B1F40] dark:hover:border-[#D4A437] transition cursor-pointer disabled:opacity-60 whitespace-nowrap"
            >
              {testingTarget === 'all' ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <RefreshCw className="h-3.5 w-3.5" />
              )}
              <span>Testar Todas as APIs</span>
            </button>

            {onOpenCertidoes && (
              <button
                type="button"
                onClick={onOpenCertidoes}
                className="inline-flex items-center gap-1.5 rounded-lg bg-[#0B1F40] hover:bg-[#132E5C] dark:bg-[#D4A437] dark:hover:bg-[#E0B347] text-white dark:text-[#1A1305] px-3.5 py-1.5 text-xs font-bold transition cursor-pointer whitespace-nowrap"
              >
                <ShieldCheck className="h-3.5 w-3.5" />
                <span>Abrir Certidões (CNDs)</span>
              </button>
            )}
          </div>
        </div>

        {/* Unboxed operational metrics strip */}
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 pt-3 border-t border-[#EDF1F7] dark:border-[#1E2E4A] text-xs">
          <div>
            <div className="text-[11px] font-semibold text-[#5A6A85] dark:text-[#9AA8C0]">
              Provedores conectados
            </div>
            <div className="mt-0.5 font-mono-num tabular-nums text-base font-extrabold text-[#0B1F40] dark:text-[#F1F3F8]">
              {loading ? '—' : `${activeProvidersCount}/2`}
            </div>
          </div>

          <div>
            <div className="text-[11px] font-semibold text-[#5A6A85] dark:text-[#9AA8C0]">
              Certidões com download automático
            </div>
            <div className="mt-0.5 font-mono-num tabular-nums text-base font-extrabold text-[#0B1F40] dark:text-[#F1F3F8]">
              {loading ? '—' : `${supportedCertIds.size} de ${CERTIFICATE_COVERAGE_LIST.length}`}
            </div>
          </div>

          <div>
            <div className="text-[11px] font-semibold text-[#5A6A85] dark:text-[#9AA8C0]">
              Armazenamento no backend
            </div>
            <div className="mt-0.5 flex items-center gap-1.5 font-bold text-[#0B1F40] dark:text-[#F1F3F8]">
              <Lock className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400 shrink-0" />
              <span>Cofre {statusData?.vault?.encryptionAlgorithm || 'AES-256-GCM'}</span>
            </div>
          </div>
        </div>
      </div>

      {/* Provider Credential Forms */}
      <div className="grid grid-cols-1 xl:grid-cols-2 gap-4 items-start">
        {/* Card 1: Infosimples API v2 */}
        <section
          aria-labelledby="infosimples-config-heading"
          className="rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-white dark:bg-[#111F36] p-5 space-y-4"
        >
          <div className="flex items-start justify-between gap-3 pb-3 border-b border-[#EDF1F7] dark:border-[#1E2E4A]">
            <div className="min-w-0">
              <div className="text-[11px] font-bold text-[#8C6A12] dark:text-[#D4A437]">
                INFOSIMPLES API v2 · 8 CERTIDÕES OFICIAIS
              </div>
              <h4
                id="infosimples-config-heading"
                className="text-sm font-extrabold text-[#0B1F40] dark:text-[#F1F3F8] mt-0.5"
              >
                Infosimples — Certidões Federais, FGTS, TST e SEFAZ
              </h4>
            </div>
            <div
              className={`text-[11px] font-bold shrink-0 whitespace-nowrap ${
                infosimplesVault?.configured
                  ? 'text-emerald-700 dark:text-emerald-300'
                  : 'text-[#5A6A85] dark:text-[#9AA8C0]'
              }`}
            >
              {formatSourceLabel(infosimplesVault?.source)}
            </div>
          </div>

          <p className="text-xs text-[#5A6A85] dark:text-[#9AA8C0] leading-relaxed">
            Emite e baixa os PDFs oficiais diretamente da Receita Federal/PGFN, Caixa (CRF FGTS),
            TST (CNDT), SEFAZ (27 UFs), SINTEGRA/CCC, Cartão CNPJ, Simples Nacional e prefeituras
            compatíveis.
          </p>

          {infosimplesVault?.configured && (
            <div className="rounded-lg border border-emerald-200/80 dark:border-emerald-900/60 bg-emerald-50/40 dark:bg-emerald-950/20 px-3 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs">
              <div className="space-y-0.5">
                <div className="font-semibold text-emerald-900 dark:text-emerald-200">
                  Token ativo:{' '}
                  <code className="font-mono-num font-bold">
                    {infosimplesVault.maskedFields.INFOSIMPLES_API_TOKEN || '••••••••'}
                  </code>{' '}
                  · Timeout:{' '}
                  <span className="font-mono-num tabular-nums font-bold">
                    {infosimplesVault.timeoutSeconds || 90}s
                  </span>
                </div>
                {infosimplesVault.updatedAtIso && (
                  <div className="text-[11px] text-emerald-800/80 dark:text-emerald-300/80">
                    Atualizado em {formatDateTimeBr(infosimplesVault.updatedAtIso)}
                    {infosimplesVault.updatedBy ? ` por ${infosimplesVault.updatedBy}` : ''}
                  </div>
                )}
              </div>

              {infosimplesVault.hasVaultOverride && (
                <button
                  type="button"
                  onClick={() => void handleRemoveProvider('infosimples')}
                  disabled={removingProvider === 'infosimples'}
                  className="inline-flex items-center gap-1 rounded-md border border-rose-200 dark:border-rose-800/70 bg-white dark:bg-[#0C182B] px-2.5 py-1 text-[11px] font-bold text-rose-700 dark:text-rose-300 hover:bg-rose-50 dark:hover:bg-rose-950/40 cursor-pointer disabled:opacity-60"
                >
                  {removingProvider === 'infosimples' ? (
                    <Loader2 className="h-3 w-3 animate-spin" />
                  ) : (
                    <Trash2 className="h-3 w-3" />
                  )}
                  <span>Remover chave</span>
                </button>
              )}
            </div>
          )}

          <form onSubmit={handleSaveInfosimples} className="space-y-3" autoComplete="off">
            <div>
              <label
                htmlFor="api-infosimples-token"
                className="block text-xs font-semibold text-[#4B5A73] dark:text-[#B3BFD3] mb-1"
              >
                Token da API Infosimples{' '}
                <span className="font-mono-num text-[11px] font-normal opacity-75">
                  (INFOSIMPLES_API_TOKEN)
                </span>
              </label>
              <div className="relative">
                <input
                  id="api-infosimples-token"
                  type={showInfosimplesToken ? 'text' : 'password'}
                  value={infosimplesToken}
                  onChange={(e) => {
                    setInfosimplesToken(e.target.value);
                    setInfosimplesError('');
                  }}
                  placeholder={
                    infosimplesVault?.configured
                      ? 'Digite um novo token para substituir o atual'
                      : 'Cole aqui o token gerado no painel Infosimples'
                  }
                  autoComplete="new-password"
                  spellCheck={false}
                  className="w-full rounded-lg border border-[#D4DCE8] dark:border-[#2A3D5E] bg-[#F8FAFD] dark:bg-[#0C182B] pl-3 pr-10 py-2 text-xs font-mono-num text-[#0B1F40] dark:text-[#F1F3F8] focus:outline-none focus:border-[#0B1F40] dark:focus:border-[#D4A437]"
                />
                <button
                  type="button"
                  onClick={() => setShowInfosimplesToken((v) => !v)}
                  aria-label={
                    showInfosimplesToken
                      ? 'Ocultar token da Infosimples'
                      : 'Mostrar token da Infosimples'
                  }
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[#5A6A85] hover:text-[#0B1F40] dark:text-[#9AA8C0] dark:hover:text-white cursor-pointer"
                >
                  {showInfosimplesToken ? (
                    <EyeOff className="h-4 w-4" />
                  ) : (
                    <Eye className="h-4 w-4" />
                  )}
                </button>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 items-end">
              <div>
                <label
                  htmlFor="api-infosimples-timeout"
                  className="block text-xs font-semibold text-[#4B5A73] dark:text-[#B3BFD3] mb-1"
                >
                  Tempo limite da consulta (20s a 300s)
                </label>
                <input
                  id="api-infosimples-timeout"
                  type="number"
                  min={20}
                  max={300}
                  value={infosimplesTimeout}
                  onChange={(e) => setInfosimplesTimeout(e.target.value)}
                  className="w-full rounded-lg border border-[#D4DCE8] dark:border-[#2A3D5E] bg-[#F8FAFD] dark:bg-[#0C182B] px-3 py-2 text-xs font-mono-num tabular-nums text-[#0B1F40] dark:text-[#F1F3F8]"
                />
              </div>

              <div className="text-[11px] text-[#5A6A85] dark:text-[#9AA8C0] pb-1.5">
                Padrão recomendado: <strong className="font-mono-num">90s</strong> para portais da
                Receita Federal e SEFAZ.
              </div>
            </div>

            {infosimplesError && (
              <p role="alert" className="text-xs font-semibold text-rose-700 dark:text-rose-300">
                {infosimplesError}
              </p>
            )}

            <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="submit"
                  disabled={savingInfosimples}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-[#0B1F40] hover:bg-[#132E5C] dark:bg-[#D4A437] dark:hover:bg-[#E0B347] text-white dark:text-[#1A1305] px-3.5 py-2 text-xs font-bold transition cursor-pointer disabled:opacity-60 whitespace-nowrap"
                >
                  {savingInfosimples ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <Lock className="h-3.5 w-3.5" />
                  )}
                  <span>Salvar Token Infosimples</span>
                </button>

                <button
                  type="button"
                  onClick={() => void handleTestApis('infosimples')}
                  disabled={testingTarget !== null}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-[#D4DCE8] dark:border-[#2A3D5E] bg-white dark:bg-[#0C182B] px-3 py-2 text-xs font-bold text-[#0B1F40] dark:text-[#F1F3F8] hover:border-[#0B1F40] dark:hover:border-[#D4A437] transition cursor-pointer disabled:opacity-60 whitespace-nowrap"
                >
                  {testingTarget === 'infosimples' ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <RefreshCw className="h-3.5 w-3.5" />
                  )}
                  <span>Testar Infosimples</span>
                </button>
              </div>

              <a
                href="https://infosimples.com/consultas/"
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1 text-[11px] font-bold text-[#0B1F40] dark:text-[#ECC662] hover:underline"
              >
                <span>Painel Infosimples</span>
                <ExternalLink className="h-3 w-3" />
              </a>
            </div>
          </form>

          {renderTestFeedback('infosimples')}
        </section>

        {/* Card 2: SERPRO Consulta CND */}
        <section
          aria-labelledby="serpro-config-heading"
          className="rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-white dark:bg-[#111F36] p-5 space-y-4"
        >
          <div className="flex items-start justify-between gap-3 pb-3 border-b border-[#EDF1F7] dark:border-[#1E2E4A]">
            <div className="min-w-0">
              <div className="text-[11px] font-bold text-[#8C6A12] dark:text-[#D4A437]">
                SERPRO OAUTH2 · API OFICIAL DO GOVERNO FEDERAL
              </div>
              <h4
                id="serpro-config-heading"
                className="text-sm font-extrabold text-[#0B1F40] dark:text-[#F1F3F8] mt-0.5"
              >
                SERPRO — Consulta CND (Receita Federal / PGFN)
              </h4>
            </div>
            <div
              className={`text-[11px] font-bold shrink-0 whitespace-nowrap ${
                serproVault?.configured
                  ? 'text-emerald-700 dark:text-emerald-300'
                  : 'text-[#5A6A85] dark:text-[#9AA8C0]'
              }`}
            >
              {formatSourceLabel(serproVault?.source)}
            </div>
          </div>

          <p className="text-xs text-[#5A6A85] dark:text-[#9AA8C0] leading-relaxed">
            Integração direta via OAuth2 com o gateway oficial do SERPRO para emissão e download
            automático em PDF da Certidão Conjunta de Débitos Federais (RFB/PGFN) para CNPJ e CPF.
          </p>

          {serproVault?.configured && (
            <div className="rounded-lg border border-emerald-200/80 dark:border-emerald-900/60 bg-emerald-50/40 dark:bg-emerald-950/20 px-3 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs">
              <div className="space-y-0.5">
                <div className="font-semibold text-emerald-900 dark:text-emerald-200">
                  Key:{' '}
                  <code className="font-mono-num font-bold">
                    {serproVault.maskedFields.SERPRO_CONSUMER_KEY || '••••••••'}
                  </code>{' '}
                  · Secret:{' '}
                  <code className="font-mono-num font-bold">
                    {serproVault.maskedFields.SERPRO_CONSUMER_SECRET || '••••••••'}
                  </code>
                </div>
                {serproVault.updatedAtIso && (
                  <div className="text-[11px] text-emerald-800/80 dark:text-emerald-300/80">
                    Atualizado em {formatDateTimeBr(serproVault.updatedAtIso)}
                    {serproVault.updatedBy ? ` por ${serproVault.updatedBy}` : ''}
                  </div>
                )}
              </div>

              {serproVault.hasVaultOverride && (
                <button
                  type="button"
                  onClick={() => void handleRemoveProvider('serpro')}
                  disabled={removingProvider === 'serpro'}
                  className="inline-flex items-center gap-1 rounded-md border border-rose-200 dark:border-rose-800/70 bg-white dark:bg-[#0C182B] px-2.5 py-1 text-[11px] font-bold text-rose-700 dark:text-rose-300 hover:bg-rose-50 dark:hover:bg-rose-950/40 cursor-pointer disabled:opacity-60"
                >
                  {removingProvider === 'serpro' ? (
                    <Loader2 className="h-3 w-3 animate-spin" />
                  ) : (
                    <Trash2 className="h-3 w-3" />
                  )}
                  <span>Remover chaves</span>
                </button>
              )}
            </div>
          )}

          <form onSubmit={handleSaveSerpro} className="space-y-3" autoComplete="off">
            <div>
              <label
                htmlFor="api-serpro-key"
                className="block text-xs font-semibold text-[#4B5A73] dark:text-[#B3BFD3] mb-1"
              >
                Consumer Key{' '}
                <span className="font-mono-num text-[11px] font-normal opacity-75">
                  (SERPRO_CONSUMER_KEY)
                </span>
              </label>
              <div className="relative">
                <input
                  id="api-serpro-key"
                  type={showSerproKey ? 'text' : 'password'}
                  value={serproKey}
                  onChange={(e) => {
                    setSerproKey(e.target.value);
                    setSerproError('');
                  }}
                  placeholder={
                    serproVault?.configured
                      ? 'Digite um novo Consumer Key para substituir'
                      : 'Chave do cliente obtida na Loja SERPRO'
                  }
                  autoComplete="new-password"
                  spellCheck={false}
                  className="w-full rounded-lg border border-[#D4DCE8] dark:border-[#2A3D5E] bg-[#F8FAFD] dark:bg-[#0C182B] pl-3 pr-10 py-2 text-xs font-mono-num text-[#0B1F40] dark:text-[#F1F3F8] focus:outline-none focus:border-[#0B1F40] dark:focus:border-[#D4A437]"
                />
                <button
                  type="button"
                  onClick={() => setShowSerproKey((v) => !v)}
                  aria-label={
                    showSerproKey ? 'Ocultar Consumer Key SERPRO' : 'Mostrar Consumer Key SERPRO'
                  }
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[#5A6A85] hover:text-[#0B1F40] dark:text-[#9AA8C0] dark:hover:text-white cursor-pointer"
                >
                  {showSerproKey ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                </button>
              </div>
            </div>

            <div>
              <label
                htmlFor="api-serpro-secret"
                className="block text-xs font-semibold text-[#4B5A73] dark:text-[#B3BFD3] mb-1"
              >
                Consumer Secret{' '}
                <span className="font-mono-num text-[11px] font-normal opacity-75">
                  (SERPRO_CONSUMER_SECRET)
                </span>
              </label>
              <div className="relative">
                <input
                  id="api-serpro-secret"
                  type={showSerproSecret ? 'text' : 'password'}
                  value={serproSecret}
                  onChange={(e) => {
                    setSerproSecret(e.target.value);
                    setSerproError('');
                  }}
                  placeholder={
                    serproVault?.configured
                      ? 'Digite um novo Consumer Secret para substituir'
                      : 'Segredo OAuth2 gerado na Loja SERPRO'
                  }
                  autoComplete="new-password"
                  spellCheck={false}
                  className="w-full rounded-lg border border-[#D4DCE8] dark:border-[#2A3D5E] bg-[#F8FAFD] dark:bg-[#0C182B] pl-3 pr-10 py-2 text-xs font-mono-num text-[#0B1F40] dark:text-[#F1F3F8] focus:outline-none focus:border-[#0B1F40] dark:focus:border-[#D4A437]"
                />
                <button
                  type="button"
                  onClick={() => setShowSerproSecret((v) => !v)}
                  aria-label={
                    showSerproSecret
                      ? 'Ocultar Consumer Secret SERPRO'
                      : 'Mostrar Consumer Secret SERPRO'
                  }
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[#5A6A85] hover:text-[#0B1F40] dark:text-[#9AA8C0] dark:hover:text-white cursor-pointer"
                >
                  {showSerproSecret ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                </button>
              </div>
            </div>

            {serproError && (
              <p role="alert" className="text-xs font-semibold text-rose-700 dark:text-rose-300">
                {serproError}
              </p>
            )}

            <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="submit"
                  disabled={savingSerpro}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-[#0B1F40] hover:bg-[#132E5C] dark:bg-[#D4A437] dark:hover:bg-[#E0B347] text-white dark:text-[#1A1305] px-3.5 py-2 text-xs font-bold transition cursor-pointer disabled:opacity-60 whitespace-nowrap"
                >
                  {savingSerpro ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <Lock className="h-3.5 w-3.5" />
                  )}
                  <span>Salvar Credenciais SERPRO</span>
                </button>

                <button
                  type="button"
                  onClick={() => void handleTestApis('serpro')}
                  disabled={testingTarget !== null}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-[#D4DCE8] dark:border-[#2A3D5E] bg-white dark:bg-[#0C182B] px-3 py-2 text-xs font-bold text-[#0B1F40] dark:text-[#F1F3F8] hover:border-[#0B1F40] dark:hover:border-[#D4A437] transition cursor-pointer disabled:opacity-60 whitespace-nowrap"
                >
                  {testingTarget === 'serpro' ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <RefreshCw className="h-3.5 w-3.5" />
                  )}
                  <span>Testar SERPRO</span>
                </button>
              </div>

              <a
                href="https://loja.serpro.gov.br/consultacnd"
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1 text-[11px] font-bold text-[#0B1F40] dark:text-[#ECC662] hover:underline"
              >
                <span>Loja SERPRO</span>
                <ExternalLink className="h-3 w-3" />
              </a>
            </div>
          </form>

          {renderTestFeedback('serpro')}
        </section>
      </div>

      {/* Coverage Matrix & Production Persistence Guidance */}
      <div className="rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-white dark:bg-[#111F36] overflow-x-auto">
        <div className="px-4 py-3 border-b border-[#E0E4EC] dark:border-[#22314D] flex flex-wrap items-center justify-between gap-2">
          <div>
            <h4 className="text-xs font-extrabold text-[#0B1F40] dark:text-[#F1F3F8]">
              Cobertura de Emissão Automática por Certidão
            </h4>
            <p className="text-[11px] text-[#5A6A85] dark:text-[#9AA8C0]">
              Quando SERPRO e Infosimples estiverem ativos simultaneamente, a CND Federal prioriza o
              SERPRO com fallback automático na Infosimples.
            </p>
          </div>
          <div className="text-[11px] text-[#5A6A85] dark:text-[#9AA8C0]">
            Para manter credenciais após reinicialização do servidor, você também pode defini-las nas
            variáveis de ambiente do projeto.
          </div>
        </div>

        <table className="w-full text-left border-collapse">
          <thead>
            <tr className="border-b border-[#E0E4EC] dark:border-[#22314D] text-[11px] font-bold text-[#5A6A85] dark:text-[#9AA8C0]">
              <th className="py-2.5 pl-4 pr-3">Certidão Oficial</th>
              <th className="py-2.5 px-3">Órgão Emissor</th>
              <th className="py-2.5 px-3">API Compatível</th>
              <th className="py-2.5 pl-3 pr-4 text-right">Modo Atual</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[#EDF1F7] dark:divide-[#1C2C47] text-xs">
            {CERTIFICATE_COVERAGE_LIST.map((cert) => {
              const automated = supportedCertIds.has(cert.id);
              return (
                <tr
                  key={cert.id}
                  className="hover:bg-[#F8FAFD] dark:hover:bg-[#0D1A2E]/70 transition"
                >
                  <td className="py-2.5 pl-4 pr-3 font-bold text-[#0B1F40] dark:text-[#F1F3F8]">
                    {cert.nome}
                  </td>
                  <td className="py-2.5 px-3 text-[#5A6A85] dark:text-[#9AA8C0]">{cert.orgao}</td>
                  <td className="py-2.5 px-3 text-[#5A6A85] dark:text-[#9AA8C0]">
                    {cert.provedores}
                  </td>
                  <td
                    className={`py-2.5 pl-3 pr-4 text-right font-bold whitespace-nowrap ${
                      automated
                        ? 'text-emerald-700 dark:text-emerald-300'
                        : 'text-[#5A6A85] dark:text-[#9AA8C0]'
                    }`}
                  >
                    {automated ? 'Download automático pronto' : 'Portal oficial direto'}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}
