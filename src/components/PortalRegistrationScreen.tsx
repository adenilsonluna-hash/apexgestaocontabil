import { FormEvent, useState } from 'react';
import {
  AlertTriangle,
  Building2,
  CheckCircle2,
  FileEdit,
  LogIn,
  Moon,
  Search,
  Send,
  ShieldCheck,
  Sun,
  SunMoon,
  UserPlus,
} from 'lucide-react';
import {
  AppState,
  LocalUser,
  PortalRequest,
  ThemeMode,
} from '../types/apex';
import { formatCpf, onlyDigits } from '../utils/brDocuments';
import {
  buildPortalRequestEvent,
  findComplementaryRequestByProtocolAndCpf,
  generateExternalUserRequestProtocol,
  normalizePortalRequestStatus,
  PORTAL_CLIENT_REQUEST_LABEL,
  PORTAL_REQUEST_STATUS_META,
  resubmitExternalRequestComplementation,
} from '../utils/externalUserOnboarding';
import { todayIso, uid } from '../utils/format';
import { validateSelfRegistrationInput } from '../utils/loginAccess';
import { ensurePortalToken } from '../utils/portalAccess';
import { buildSuggestedLogin } from '../utils/users';
import { BrandLogo } from './BrandLogo';
import { TypedDocumentInput, TypedPhoneInput } from './MaskedInputs';

interface PortalRegistrationScreenProps {
  state: AppState;
  authUsers?: LocalUser[];
  invalidCompanyReason?: string;
  themeMode: ThemeMode;
  onCycleTheme: () => void;
  onRegisterRequest: (req: PortalRequest) => void;
  onUpdateRequest?: (updatedReq: PortalRequest) => void;
  onDismissToOffice: () => void;
  onNotify: (msg: string, isOk?: boolean) => void;
}

export function PortalRegistrationScreen({
  state,
  authUsers = [],
  invalidCompanyReason,
  themeMode,
  onCycleTheme,
  onRegisterRequest,
  onUpdateRequest,
  onDismissToOffice,
  onNotify,
}: PortalRegistrationScreenProps) {
  const [tab, setTab] = useState<'nova' | 'complementar'>('nova');

  // New request form state (NO company dropdown, NO CNPJ lookup, NO pre-binding)
  const [nome, setNome] = useState('');
  const [doc, setDoc] = useState('');
  const [cargo, setCargo] = useState('');
  const [tel, setTel] = useState('');
  const [phoneKind, setPhoneKind] = useState<'celular' | 'fixo'>('celular');
  const [email, setEmail] = useState('');
  const [loginDesejado, setLoginDesejado] = useState('');
  const [loginEditedManually, setLoginEditedManually] = useState(false);
  const [empresaInformada, setEmpresaInformada] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');
  const [submittedReq, setSubmittedReq] = useState<PortalRequest | null>(null);

  // Complementation lookup & edit state
  const [lookupProtocol, setLookupProtocol] = useState('');
  const [lookupCpf, setLookupCpf] = useState('');
  const [lookupError, setLookupError] = useState('');
  const [foundRequest, setFoundRequest] = useState<PortalRequest | null>(null);
  const [compNome, setCompNome] = useState('');
  const [compTel, setCompTel] = useState('');
  const [compPhoneKind, setCompPhoneKind] = useState<'celular' | 'fixo'>('celular');
  const [compEmail, setCompEmail] = useState('');
  const [compLogin, setCompLogin] = useState('');
  const [compCargo, setCompCargo] = useState('');
  const [compEmpresa, setCompEmpresa] = useState('');
  const [compNote, setCompNote] = useState('');
  const [compSuccessReq, setCompSuccessReq] = useState<PortalRequest | null>(null);

  const handleNameOrDocChange = (nextNome: string, nextDoc: string) => {
    if (!loginEditedManually) {
      setLoginDesejado(buildSuggestedLogin(nextNome, nextDoc, 'cpf'));
    }
  };

  const handleResetForAnotherUser = () => {
    setSubmittedReq(null);
    setNome('');
    setDoc('');
    setCargo('');
    setTel('');
    setEmail('');
    setLoginDesejado('');
    setLoginEditedManually(false);
    setEmpresaInformada('');
    setError('');
  };

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    setError('');

    const validation = validateSelfRegistrationInput({
      nome,
      cpf: doc,
      email,
      telefone: tel,
      cargo,
      username: loginDesejado,
      empresaInformada,
      requirePassword: false,
      authUsers,
      team: state.team,
      portalRequests: state.portalRequests || [],
    });

    if (!validation.ok) {
      setError(validation.error);
      return;
    }

    setSubmitting(true);
    try {
      const protocolo = generateExternalUserRequestProtocol(state.portalRequests || []);
      const createdEvent = buildPortalRequestEvent({
        tipo: 'solicitacao_criada',
        ator: validation.data.nome,
        descricao: `Solicitação pública enviada para o Portal do Cliente (empresa informada como referência: "${validation.data.empresaInformada}").`,
        statusNovo: 'pendente',
      });

      const req: PortalRequest = {
        id: uid(),
        protocolo,
        tipoSolicitacao: 'usuario_externo',
        categoriaSolicitacao: 'portal_cliente_cadastro',
        nome: validation.data.nome,
        doc: validation.data.cpfFormatted,
        tel: validation.data.telefoneFormatted,
        email: validation.data.email,
        cargo: validation.data.cargo,
        loginDesejado: validation.data.username,
        papelSugerido: 'basico',
        empresa: validation.data.empresaInformada,
        empresaInformada: validation.data.empresaInformada,
        criado: todayIso(),
        status: 'pendente',
        historicoEventos: [createdEvent],
        perm: { ...state.config.padrao },
        portalToken: ensurePortalToken(),
      };

      onRegisterRequest(req);
      setSubmittedReq(req);
      onNotify(`Solicitação registrada (${protocolo}) e encaminhada ao Auditor Master.`, true);
    } finally {
      setSubmitting(false);
    }
  };

  const handleLookupComplementation = (e: FormEvent) => {
    e.preventDefault();
    setLookupError('');
    setCompSuccessReq(null);
    const match = findComplementaryRequestByProtocolAndCpf(
      state.portalRequests || [],
      lookupProtocol,
      lookupCpf,
    );
    if (!match) {
      setFoundRequest(null);
      setLookupError(
        'Solicitação não encontrada. Confira o número do protocolo (ex.: EXT-202612-001) e o CPF cadastrado.',
      );
      return;
    }
    setFoundRequest(match);
    setCompNome(match.nome || '');
    setCompTel(match.tel || '');
    setCompEmail(match.email || '');
    setCompLogin(match.loginDesejado || '');
    setCompCargo(match.cargo || '');
    setCompEmpresa(match.empresaInformada || match.empresa || '');
    setCompNote('');
  };

  const handleSubmitComplementation = (e: FormEvent) => {
    e.preventDefault();
    if (!foundRequest || !onUpdateRequest) return;
    setLookupError('');

    const res = resubmitExternalRequestComplementation({
      protocolo: foundRequest.protocolo || lookupProtocol,
      cpf: lookupCpf || foundRequest.doc,
      nome: compNome,
      telefone: compTel,
      email: compEmail,
      username: compLogin,
      cargo: compCargo,
      empresaInformada: compEmpresa,
      observacaoSolicitante: compNote,
      authUsers,
      team: state.team,
      portalRequests: state.portalRequests || [],
    });

    if (!res.ok) {
      setLookupError(res.error);
      return;
    }

    onUpdateRequest(res.updatedRequest);
    setFoundRequest(res.updatedRequest);
    setCompSuccessReq(res.updatedRequest);
    onNotify(
      `Complementação da solicitação ${res.updatedRequest.protocolo} reenviada para nova análise do Auditor Master.`,
      true,
    );
  };

  const foundStatus = foundRequest
    ? normalizePortalRequestStatus(foundRequest.status)
    : null;
  const foundStatusMeta = foundStatus ? PORTAL_REQUEST_STATUS_META[foundStatus] : null;

  return (
    <div className="min-h-screen bg-[#F4F6FA] dark:bg-[#0A1424] text-[#0B1F40] dark:text-[#F1F3F8] flex flex-col">
      <header className="border-b border-[#E0E4EC] dark:border-[#22314D] bg-white dark:bg-[#111F36] px-4 sm:px-6 py-3">
        <div className="mx-auto max-w-4xl flex items-center justify-between gap-3">
          <BrandLogo
            brand={state.config.prest.brand}
            className="h-11 w-auto"
            subtitle="Portal do Cliente — Solicitação de Acesso"
          />
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onCycleTheme}
              aria-label="Alternar tema"
              className="p-2 rounded-xl border border-[#E0E4EC] dark:border-[#22314D] hover:bg-[#F1F3F9] dark:hover:bg-[#17263F] cursor-pointer"
            >
              {themeMode === 'dark' ? (
                <Moon className="h-4 w-4" />
              ) : themeMode === 'light' ? (
                <Sun className="h-4 w-4" />
              ) : (
                <SunMoon className="h-4 w-4" />
              )}
            </button>
            <button
              type="button"
              onClick={onDismissToOffice}
              className="inline-flex items-center gap-1.5 rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-[#F1F3F9] dark:bg-[#17263F] px-3 py-1.5 text-xs font-bold cursor-pointer whitespace-nowrap"
            >
              <LogIn className="h-3.5 w-3.5" />
              <span>Entrar no sistema</span>
            </button>
          </div>
        </div>
      </header>

      <main className="flex-1 flex items-center justify-center p-4 py-8">
        <div className="w-full max-w-xl rounded-2xl border border-[#E0E4EC] dark:border-[#22314D] border-t-4 border-t-[#D4A437] bg-white dark:bg-[#111F36] p-6 sm:p-8 shadow-sm space-y-5">
          {invalidCompanyReason ? (
            <div className="space-y-4 text-center py-2">
              <ShieldCheck className="h-10 w-10 text-amber-500 mx-auto" />
              <div className="space-y-1">
                <h1 className="text-lg font-extrabold text-[#0B1F40] dark:text-[#F1F3F8]">
                  Link indisponível
                </h1>
                <p className="text-xs text-[#4B5A73] dark:text-[#B3BFD3]">
                  {invalidCompanyReason}
                </p>
              </div>
              <button
                type="button"
                onClick={onDismissToOffice}
                className="w-full rounded-xl bg-[#0B1F40] dark:bg-[#D4A437] text-white dark:text-[#1A1305] py-2.5 text-sm font-bold cursor-pointer"
              >
                Ir para a tela de login
              </button>
            </div>
          ) : (
            <>
              {/* Mode switcher: Nova solicitação vs Complementar solicitação */}
              <div className="grid grid-cols-2 gap-1.5 rounded-xl bg-[#EEF2F8] dark:bg-[#0A1424] p-1">
                <button
                  type="button"
                  data-testid="portal-reg-tab-nova"
                  onClick={() => {
                    setTab('nova');
                    setError('');
                  }}
                  className={`inline-flex items-center justify-center gap-1.5 rounded-lg py-2 px-3 text-xs font-bold transition cursor-pointer ${
                    tab === 'nova'
                      ? 'bg-[#0B1F40] text-white shadow-xs'
                      : 'text-[#4B5A73] dark:text-[#B3BFD3] hover:text-[#0B1F40]'
                  }`}
                >
                  <UserPlus className="h-3.5 w-3.5" />
                  <span>Nova solicitação</span>
                </button>
                <button
                  type="button"
                  data-testid="portal-reg-tab-complementar"
                  onClick={() => {
                    setTab('complementar');
                    setLookupError('');
                  }}
                  className={`inline-flex items-center justify-center gap-1.5 rounded-lg py-2 px-3 text-xs font-bold transition cursor-pointer ${
                    tab === 'complementar'
                      ? 'bg-[#0B1F40] text-white shadow-xs'
                      : 'text-[#4B5A73] dark:text-[#B3BFD3] hover:text-[#0B1F40]'
                  }`}
                >
                  <FileEdit className="h-3.5 w-3.5" />
                  <span>Complementar / Acompanhar</span>
                </button>
              </div>

              {tab === 'nova' ? (
                submittedReq ? (
                  <div className="space-y-4" data-testid="external-registration-confirmed">
                    <div className="flex items-center gap-3">
                      <div className="h-11 w-11 rounded-xl bg-emerald-600/15 text-emerald-700 dark:text-emerald-300 flex items-center justify-center shrink-0">
                        <CheckCircle2 className="h-6 w-6" />
                      </div>
                      <div>
                        <h1 className="text-lg font-extrabold text-[#0B1F40] dark:text-[#F1F3F8]">
                          Solicitação enviada com sucesso!
                        </h1>
                        <p className="text-xs text-[#4B5A73] dark:text-[#B3BFD3]">
                          Protocolo:{' '}
                          <strong
                            data-testid="external-reg-protocol"
                            className="font-mono text-[#0B1F40] dark:text-[#E5BD59]"
                          >
                            {submittedReq.protocolo}
                          </strong>
                        </p>
                      </div>
                    </div>

                    <div className="rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50/80 dark:bg-slate-900/60 p-4 text-xs space-y-2">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-slate-500 dark:text-slate-400">Tipo:</span>
                        <strong className="text-slate-900 dark:text-white text-right">
                          {PORTAL_CLIENT_REQUEST_LABEL}
                        </strong>
                      </div>
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-slate-500 dark:text-slate-400">Solicitante:</span>
                        <strong className="text-slate-900 dark:text-white">{submittedReq.nome}</strong>
                      </div>
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-slate-500 dark:text-slate-400">CPF:</span>
                        <strong className="font-mono text-slate-900 dark:text-white">
                          {submittedReq.doc}
                        </strong>
                      </div>
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-slate-500 dark:text-slate-400">Usuário desejado:</span>
                        <strong className="font-mono text-teal-700 dark:text-teal-300">
                          {submittedReq.loginDesejado}
                        </strong>
                      </div>
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-slate-500 dark:text-slate-400">
                          Empresa informada (referência):
                        </span>
                        <strong className="text-slate-900 dark:text-white text-right">
                          {submittedReq.empresaInformada || submittedReq.empresa}
                        </strong>
                      </div>
                    </div>

                    <div className="rounded-xl border border-amber-300/70 dark:border-amber-500/30 bg-amber-50/80 dark:bg-amber-500/10 p-3.5 text-xs text-amber-950 dark:text-amber-200 leading-relaxed space-y-1.5">
                      <p>
                        Seu acesso permanece <strong>bloqueado</strong> até análise e aprovação do{' '}
                        <strong>Auditor Master</strong>. Guarde seu protocolo{' '}
                        <strong className="font-mono">{submittedReq.protocolo}</strong> caso precise
                        acompanhar ou enviar dados complementares.
                      </p>
                      <p>
                        Assim que aprovado, você entrará no sistema com seu CPF ou usuário e
                        confirmará sua identidade por <strong>SMS ou e-mail</strong> para definir sua
                        nova senha pessoal.
                      </p>
                    </div>

                    <div className="flex flex-wrap items-center gap-2 pt-1">
                      <button
                        type="button"
                        data-testid="external-reg-go-login-btn"
                        onClick={onDismissToOffice}
                        className="flex-1 inline-flex items-center justify-center gap-1.5 rounded-xl bg-[#0B1F40] hover:bg-[#132E5B] text-white px-4 py-2.5 text-sm font-bold transition cursor-pointer"
                      >
                        <LogIn className="h-4 w-4" />
                        <span>Ir para a tela de login</span>
                      </button>
                      <button
                        type="button"
                        data-testid="external-reg-add-another-btn"
                        onClick={handleResetForAnotherUser}
                        className="rounded-xl border border-slate-200 dark:border-slate-700 px-4 py-2.5 text-xs font-bold hover:bg-slate-50 dark:hover:bg-slate-800 transition cursor-pointer"
                      >
                        Nova solicitação
                      </button>
                    </div>
                  </div>
                ) : (
                  <form
                    onSubmit={handleSubmit}
                    data-testid="external-user-registration-form"
                    className="space-y-4"
                  >
                    <div className="flex items-start gap-3">
                      <div className="h-10 w-10 rounded-xl bg-[#0B1F40]/10 dark:bg-[#D4A437]/20 text-[#0B1F40] dark:text-[#E5BD59] flex items-center justify-center shrink-0">
                        <UserPlus className="h-5 w-5" />
                      </div>
                      <div>
                        <h1 className="text-base sm:text-lg font-extrabold text-[#0B1F40] dark:text-[#F1F3F8]">
                          {PORTAL_CLIENT_REQUEST_LABEL}
                        </h1>
                        <p className="text-xs text-[#4B5A73] dark:text-[#B3BFD3]">
                          Preencha seus dados para solicitar acesso. O pedido será analisado pelo{' '}
                          <strong>Auditor Master</strong>, que fará a conferência e o vínculo à sua
                          empresa cadastrada no APEX.
                        </p>
                      </div>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <label className="block text-xs font-bold text-[#4B5A73] dark:text-[#B3BFD3]">
                        Nome completo *
                        <input
                          required
                          data-testid="external-reg-user-name"
                          value={nome}
                          onChange={(e) => {
                            setNome(e.target.value);
                            handleNameOrDocChange(e.target.value, doc);
                          }}
                          placeholder="Ex.: Carlos Eduardo Souza"
                          className="mt-1 w-full rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-[#F4F6FA] dark:bg-[#0A1424] px-3 py-2 text-sm font-normal"
                        />
                      </label>
                      <TypedDocumentInput
                        label="CPF *"
                        docType="cpf"
                        allowedTypes={['cpf']}
                        value={doc}
                        onChange={(val) => {
                          setDoc(val);
                          handleNameOrDocChange(nome, val);
                        }}
                      />
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <div>
                        <TypedPhoneInput
                          label="Celular (com DDD) *"
                          phoneKind={phoneKind}
                          onPhoneKindChange={setPhoneKind}
                          value={tel}
                          onChange={setTel}
                        />
                        <span className="mt-0.5 block text-[10.5px] text-slate-500">
                          Usado para confirmação de identidade por SMS no primeiro acesso.
                        </span>
                      </div>
                      <label className="block text-xs font-bold text-[#4B5A73] dark:text-[#B3BFD3]">
                        E-mail *
                        <input
                          type="email"
                          required
                          data-testid="external-reg-user-email"
                          value={email}
                          onChange={(e) => setEmail(e.target.value)}
                          placeholder="usuario@empresa.com.br"
                          className="mt-1 w-full rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-[#F4F6FA] dark:bg-[#0A1424] px-3 py-2 text-sm font-normal"
                        />
                        <span className="mt-0.5 block text-[10.5px] font-normal text-slate-500">
                          Usado para notificação e confirmação de identidade por e-mail.
                        </span>
                      </label>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <label className="block text-xs font-bold text-[#4B5A73] dark:text-[#B3BFD3]">
                        Nome de usuário desejado *
                        <input
                          type="text"
                          required
                          data-testid="external-reg-login"
                          value={loginDesejado}
                          onChange={(e) => {
                            setLoginEditedManually(true);
                            setLoginDesejado(e.target.value.toLowerCase().replace(/\s+/g, ''));
                          }}
                          placeholder="Ex.: carlos.souza"
                          className="mt-1 w-full rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-[#F4F6FA] dark:bg-[#0A1424] px-3 py-2 text-sm font-mono font-normal"
                        />
                      </label>
                      <label className="block text-xs font-bold text-[#4B5A73] dark:text-[#B3BFD3]">
                        Cargo / Função (opcional)
                        <input
                          type="text"
                          data-testid="external-reg-user-cargo"
                          value={cargo}
                          onChange={(e) => setCargo(e.target.value)}
                          placeholder="Ex.: Financeiro, Sócio, RH"
                          className="mt-1 w-full rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-[#F4F6FA] dark:bg-[#0A1424] px-3 py-2 text-sm font-normal"
                        />
                      </label>
                    </div>

                    {/* Open reference text field — NEVER displays a company list or auto-binds */}
                    <div className="rounded-xl border border-[#D4A437]/40 bg-[#FFFDF7] dark:bg-[#16243E] p-3.5 space-y-1.5">
                      <label className="block text-xs font-bold text-[#0B1F40] dark:text-[#F1F3F8]">
                        <span className="inline-flex items-center gap-1.5">
                          <Building2 className="h-3.5 w-3.5 text-[#B8860B] dark:text-[#E5BD59]" />
                          Nome da empresa à qual deseja solicitar acesso *
                        </span>
                        <input
                          type="text"
                          required
                          data-testid="external-reg-company-name"
                          value={empresaInformada}
                          onChange={(e) => setEmpresaInformada(e.target.value)}
                          placeholder="Digite o nome ou razão social da sua empresa"
                          className="mt-1.5 w-full rounded-xl border border-[#D8E1EE] dark:border-[#243B60] bg-white dark:bg-[#0A1424] px-3 py-2 text-sm font-normal"
                        />
                      </label>
                      <p className="text-[11px] text-[#4B5A73] dark:text-[#B3BFD3]">
                        Informação usada apenas como referência. O vínculo oficial com a empresa
                        cadastrada no APEX será conferido e realizado exclusivamente pelo Auditor
                        Master.
                      </p>
                    </div>

                    {error && (
                      <p
                        data-testid="external-reg-error"
                        className="text-xs font-semibold text-rose-600 dark:text-rose-400"
                        role="alert"
                      >
                        {error}
                      </p>
                    )}

                    <button
                      type="submit"
                      disabled={submitting}
                      data-testid="external-reg-submit-btn"
                      className="w-full inline-flex items-center justify-center gap-2 rounded-xl bg-[#0B1F40] hover:bg-[#132E5B] text-white py-2.5 text-sm font-extrabold uppercase tracking-wide transition cursor-pointer disabled:opacity-60"
                    >
                      <Send className="h-4 w-4 text-[#D4A437]" />
                      <span>{submitting ? 'Enviando solicitação...' : 'ENVIAR SOLICITAÇÃO'}</span>
                    </button>
                  </form>
                )
              ) : (
                <div className="space-y-4" data-testid="external-reg-complementation-panel">
                  <div>
                    <h2 className="text-base font-extrabold text-[#0B1F40] dark:text-[#F1F3F8]">
                      Acompanhar ou complementar solicitação
                    </h2>
                    <p className="text-xs text-[#4B5A73] dark:text-[#B3BFD3]">
                      Informe o número do protocolo e seu CPF para consultar o status ou enviar
                      dados complementares sem duplicar sua solicitação original.
                    </p>
                  </div>

                  <form onSubmit={handleLookupComplementation} className="grid grid-cols-1 sm:grid-cols-12 gap-2.5 items-end">
                    <label className="sm:col-span-5 block text-xs font-bold text-[#4B5A73] dark:text-[#B3BFD3]">
                      Protocolo *
                      <input
                        type="text"
                        required
                        data-testid="comp-lookup-protocol"
                        value={lookupProtocol}
                        onChange={(e) => setLookupProtocol(e.target.value.toUpperCase())}
                        placeholder="Ex.: EXT-202612-001"
                        className="mt-1 w-full rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-[#F4F6FA] dark:bg-[#0A1424] px-3 py-2 text-sm font-mono font-normal"
                      />
                    </label>
                    <label className="sm:col-span-4 block text-xs font-bold text-[#4B5A73] dark:text-[#B3BFD3]">
                      CPF *
                      <input
                        type="text"
                        required
                        data-testid="comp-lookup-cpf"
                        value={lookupCpf}
                        onChange={(e) => {
                          const d = onlyDigits(e.target.value).slice(0, 11);
                          setLookupCpf(d.length === 11 ? formatCpf(d) : e.target.value);
                        }}
                        placeholder="000.000.000-00"
                        className="mt-1 w-full rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-[#F4F6FA] dark:bg-[#0A1424] px-3 py-2 text-sm font-mono font-normal"
                      />
                    </label>
                    <button
                      type="submit"
                      data-testid="comp-lookup-btn"
                      className="sm:col-span-3 inline-flex items-center justify-center gap-1.5 rounded-xl bg-[#0B1F40] hover:bg-[#132E5B] text-white px-3 py-2.5 text-xs font-extrabold cursor-pointer"
                    >
                      <Search className="h-3.5 w-3.5" />
                      <span>Localizar</span>
                    </button>
                  </form>

                  {lookupError && (
                    <p
                      data-testid="comp-lookup-error"
                      className="text-xs font-semibold text-rose-600 dark:text-rose-400"
                      role="alert"
                    >
                      {lookupError}
                    </p>
                  )}

                  {compSuccessReq && (
                    <div
                      data-testid="comp-resubmit-success"
                      className="rounded-xl border border-emerald-300 dark:border-emerald-500/40 bg-emerald-50/80 dark:bg-emerald-500/10 p-3.5 text-xs text-emerald-950 dark:text-emerald-200 space-y-1"
                    >
                      <div className="font-extrabold flex items-center gap-1.5">
                        <CheckCircle2 className="h-4 w-4 text-emerald-600" />
                        <span>Complementação enviada com sucesso!</span>
                      </div>
                      <p>
                        A solicitação original <strong className="font-mono">{compSuccessReq.protocolo}</strong>{' '}
                        retornou para <strong>Pendente de análise</strong> no painel do Auditor
                        Master (sem duplicidade).
                      </p>
                    </div>
                  )}

                  {foundRequest && foundStatus && foundStatusMeta && !compSuccessReq && (
                    <div className="space-y-4 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50/70 dark:bg-slate-900/40 p-4">
                      <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                        <div>
                          <span className="font-mono font-extrabold text-[#0B1F40] dark:text-[#E5BD59]">
                            {foundRequest.protocolo}
                          </span>{' '}
                          · <strong>{foundRequest.nome}</strong>
                        </div>
                        <span
                          data-testid="comp-found-status"
                          className={`rounded-lg px-2.5 py-0.5 text-[11px] font-extrabold ${
                            foundStatus === 'aprovado'
                              ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-500/20 dark:text-emerald-200'
                              : foundStatus === 'indeferido'
                                ? 'bg-rose-100 text-rose-800 dark:bg-rose-500/20 dark:text-rose-200'
                                : 'bg-amber-100 text-amber-800 dark:bg-amber-500/20 dark:text-amber-200'
                          }`}
                        >
                          {foundStatusMeta.label}
                        </span>
                      </div>

                      {foundStatus === 'aguardando_complementacao' ? (
                        <form onSubmit={handleSubmitComplementation} className="space-y-3">
                          <div className="rounded-lg border border-amber-300 dark:border-amber-500/40 bg-amber-50 dark:bg-amber-500/10 p-3 text-xs text-amber-950 dark:text-amber-100 space-y-1">
                            <div className="font-extrabold flex items-center gap-1.5">
                              <AlertTriangle className="h-3.5 w-3.5 text-amber-600" />
                              <span>Orientação do Auditor Master:</span>
                            </div>
                            <p data-testid="comp-master-instruction">
                              {foundRequest.solicitacaoComplementacao ||
                                foundRequest.observacaoMaster ||
                                'Revise e complemente os dados solicitados abaixo.'}
                            </p>
                          </div>

                          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                            <label className="block text-xs font-bold text-[#4B5A73] dark:text-[#B3BFD3]">
                              Nome completo *
                              <input
                                required
                                data-testid="comp-edit-name"
                                value={compNome}
                                onChange={(e) => setCompNome(e.target.value)}
                                className="mt-1 w-full rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-white dark:bg-[#0A1424] px-3 py-2 text-sm font-normal"
                              />
                            </label>
                            <label className="block text-xs font-bold text-[#4B5A73] dark:text-[#B3BFD3]">
                              Usuário desejado *
                              <input
                                required
                                data-testid="comp-edit-login"
                                value={compLogin}
                                onChange={(e) =>
                                  setCompLogin(e.target.value.toLowerCase().replace(/\s+/g, ''))
                                }
                                className="mt-1 w-full rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-white dark:bg-[#0A1424] px-3 py-2 text-sm font-mono font-normal"
                              />
                            </label>
                          </div>

                          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                            <TypedPhoneInput
                              label="Celular (com DDD) *"
                              phoneKind={compPhoneKind}
                              onPhoneKindChange={setCompPhoneKind}
                              value={compTel}
                              onChange={setCompTel}
                            />
                            <label className="block text-xs font-bold text-[#4B5A73] dark:text-[#B3BFD3]">
                              E-mail *
                              <input
                                type="email"
                                required
                                data-testid="comp-edit-email"
                                value={compEmail}
                                onChange={(e) => setCompEmail(e.target.value)}
                                className="mt-1 w-full rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-white dark:bg-[#0A1424] px-3 py-2 text-sm font-normal"
                              />
                            </label>
                          </div>

                          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                            <label className="block text-xs font-bold text-[#4B5A73] dark:text-[#B3BFD3]">
                              Nome da empresa à qual deseja solicitar acesso *
                              <input
                                required
                                data-testid="comp-edit-company"
                                value={compEmpresa}
                                onChange={(e) => setCompEmpresa(e.target.value)}
                                className="mt-1 w-full rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-white dark:bg-[#0A1424] px-3 py-2 text-sm font-normal"
                              />
                            </label>
                            <label className="block text-xs font-bold text-[#4B5A73] dark:text-[#B3BFD3]">
                              Cargo / Função
                              <input
                                value={compCargo}
                                onChange={(e) => setCompCargo(e.target.value)}
                                className="mt-1 w-full rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-white dark:bg-[#0A1424] px-3 py-2 text-sm font-normal"
                              />
                            </label>
                          </div>

                          <label className="block text-xs font-bold text-[#4B5A73] dark:text-[#B3BFD3]">
                            Observação complementar (opcional)
                            <textarea
                              rows={2}
                              data-testid="comp-edit-note"
                              value={compNote}
                              onChange={(e) => setCompNote(e.target.value)}
                              placeholder="Informe esclarecimentos adicionais solicitados pelo Auditor Master"
                              className="mt-1 w-full rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-white dark:bg-[#0A1424] px-3 py-2 text-xs font-normal"
                            />
                          </label>

                          <button
                            type="submit"
                            data-testid="comp-resubmit-btn"
                            className="w-full inline-flex items-center justify-center gap-2 rounded-xl bg-[#0B1F40] hover:bg-[#132E5B] text-white py-2.5 text-xs font-extrabold uppercase tracking-wide cursor-pointer"
                          >
                            <Send className="h-3.5 w-3.5 text-[#D4A437]" />
                            <span>REENVIAR COMPLEMENTAÇÃO</span>
                          </button>
                        </form>
                      ) : foundStatus === 'aprovado' ? (
                        <div className="text-xs text-emerald-800 dark:text-emerald-200 space-y-2">
                          <p>
                            Sua solicitação foi <strong>aprovada</strong>! Retorne à tela de login e
                            entre com seu CPF ou usuário para confirmar sua identidade e definir sua
                            senha pessoal.
                          </p>
                          <button
                            type="button"
                            onClick={onDismissToOffice}
                            className="inline-flex items-center gap-1.5 rounded-lg bg-[#0B1F40] text-white px-3 py-1.5 text-xs font-bold cursor-pointer"
                          >
                            <LogIn className="h-3.5 w-3.5" />
                            <span>Ir para o login</span>
                          </button>
                        </div>
                      ) : foundStatus === 'indeferido' ? (
                        <div className="text-xs text-rose-800 dark:text-rose-200 space-y-1">
                          <p className="font-bold">Esta solicitação foi indeferida pelo Auditor Master.</p>
                          {(foundRequest.motivoIndeferimento || foundRequest.observacaoMaster) && (
                            <p>
                              Justificativa:{' '}
                              <strong>
                                {foundRequest.motivoIndeferimento || foundRequest.observacaoMaster}
                              </strong>
                            </p>
                          )}
                        </div>
                      ) : (
                        <p className="text-xs text-slate-600 dark:text-slate-300">
                          Sua solicitação está atualmente com status{' '}
                          <strong>{foundStatusMeta.label}</strong> pelo Auditor Master. O acesso ao
                          Portal do Cliente permanece bloqueado até a conclusão da análise.
                        </p>
                      )}
                    </div>
                  )}
                </div>
              )}
            </>
          )}
        </div>
      </main>
    </div>
  );
}
