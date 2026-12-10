import { FormEvent, useState } from 'react';
import {
  Building2,
  CheckCircle2,
  KeyRound,
  LogIn,
  Moon,
  ShieldCheck,
  Sun,
  SunMoon,
  UserPlus,
} from 'lucide-react';
import {
  AppState,
  Client,
  LocalUser,
  PortalRequest,
  ThemeMode,
  UserRole,
} from '../types/apex';
import {
  detectPhoneKind,
  formatBrPhone,
  onlyDigits,
} from '../utils/brDocuments';
import {
  EXTERNAL_USER_ALLOWED_ROLES,
  generateExternalUserRequestProtocol,
  isExternalClientCompany,
  validateExternalUserLoginAvailability,
} from '../utils/externalUserOnboarding';
import { todayIso, uid } from '../utils/format';
import { isValidRecoveryEmail, normalizeRecoveryEmail } from '../utils/passwordRecovery';
import { ensurePortalToken } from '../utils/portalAccess';
import { lookupCnpjReceitaFederal } from '../utils/receitaFederal';
import { hashPassword } from '../utils/storage';
import { buildSuggestedLogin } from '../utils/users';
import { BrandLogo } from './BrandLogo';
import { TypedDocumentInput, TypedPhoneInput } from './MaskedInputs';

interface PortalRegistrationScreenProps {
  state: AppState;
  authUsers?: LocalUser[];
  lockedCompany?: Client | null;
  invalidCompanyReason?: string;
  themeMode: ThemeMode;
  onCycleTheme: () => void;
  onRegisterRequest: (req: PortalRequest) => void;
  onDismissToOffice: () => void;
  onNotify: (msg: string, isOk?: boolean) => void;
}

export function PortalRegistrationScreen({
  state,
  authUsers = [],
  lockedCompany = null,
  invalidCompanyReason,
  themeMode,
  onCycleTheme,
  onRegisterRequest,
  onDismissToOffice,
  onNotify,
}: PortalRegistrationScreenProps) {
  const [nome, setNome] = useState('');
  const [doc, setDoc] = useState('');
  const [cargo, setCargo] = useState('');
  const [tel, setTel] = useState('');
  const [phoneKind, setPhoneKind] = useState<'celular' | 'fixo'>('celular');
  const [email, setEmail] = useState('');
  const [loginDesejado, setLoginDesejado] = useState('');
  const [loginEditedManually, setLoginEditedManually] = useState(false);
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [papelSugerido, setPapelSugerido] = useState<Exclude<UserRole, 'auditor'>>('basico');

  const [empresa, setEmpresa] = useState(lockedCompany?.nome || '');
  const [empresaDoc, setEmpresaDoc] = useState(lockedCompany?.doc || '');
  const [empresaDocType, setEmpresaDocType] = useState<'cnpj' | 'cpf'>('cnpj');
  const [rfbLoading, setRfbLoading] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');
  const [submittedReq, setSubmittedReq] = useState<PortalRequest | null>(null);

  const resolvedCompanyName = lockedCompany?.nome || empresa.trim();
  const resolvedCompanyDoc = lockedCompany?.doc || empresaDoc.trim();

  const handleNameOrEmailChange = (nextNome: string, nextDoc: string) => {
    if (!loginEditedManually) {
      setLoginDesejado(buildSuggestedLogin(nextNome, nextDoc, 'cpf'));
    }
  };

  const handleLookupCompanyRfb = async () => {
    if (lockedCompany || empresaDocType !== 'cnpj') return;
    setRfbLoading(true);
    try {
      const res = await lookupCnpjReceitaFederal(empresaDoc);
      if (!res.ok) {
        onNotify(res.message);
        return;
      }
      setEmpresaDoc(res.data.cnpj);
      if (res.data.razaoSocial) setEmpresa(res.data.razaoSocial);
      if (res.data.telefone && !tel.trim()) {
        const pk = detectPhoneKind(res.data.telefone);
        setPhoneKind(pk);
        setTel(formatBrPhone(res.data.telefone, pk));
      }
      if (res.data.email && !email.trim()) setEmail(res.data.email);
      onNotify(`Dados da empresa carregados da Receita Federal (${res.data.razaoSocial}).`, true);
    } finally {
      setRfbLoading(false);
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
    setPassword('');
    setConfirmPassword('');
    setError('');
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError('');

    if (!nome.trim()) {
      setError('Informe o nome completo do usuário.');
      return;
    }
    if (!resolvedCompanyName) {
      setError('Informe a empresa solicitante.');
      return;
    }
    const cleanEmail = normalizeRecoveryEmail(email);
    const phoneDigits = onlyDigits(tel);
    if (!cleanEmail && phoneDigits.length < 10) {
      setError('Informe ao menos um e-mail válido ou celular com DDD (usados para recuperação de senha).');
      return;
    }
    if (cleanEmail && !isValidRecoveryEmail(cleanEmail)) {
      setError('Informe um endereço de e-mail válido.');
      return;
    }

    const loginCheck = validateExternalUserLoginAvailability({
      login: loginDesejado,
      authUsers,
      team: state.team,
      portalRequests: state.portalRequests || [],
    });
    if (!loginCheck.ok) {
      setError(loginCheck.error || 'Login inválido ou já utilizado.');
      return;
    }

    if (password.length < 6) {
      setError('Defina uma senha com no mínimo 6 caracteres.');
      return;
    }
    if (password !== confirmPassword) {
      setError('As senhas digitadas não conferem.');
      return;
    }

    // Match company automatically when CNPJ matches an existing external client
    let matchedCompanyId: string | undefined = lockedCompany?.id;
    if (!matchedCompanyId && resolvedCompanyDoc) {
      const targetDigits = onlyDigits(resolvedCompanyDoc);
      const found = state.c.find(
        (c) => isExternalClientCompany(c) && targetDigits.length >= 11 && onlyDigits(c.doc || '') === targetDigits,
      );
      if (found) matchedCompanyId = found.id;
    }

    setSubmitting(true);
    try {
      const salt = uid() + uid();
      const passwordHash = await hashPassword(password, salt);
      const protocolo = generateExternalUserRequestProtocol(state.portalRequests || []);

      const req: PortalRequest = {
        id: uid(),
        protocolo,
        tipoSolicitacao: 'usuario_externo',
        nome: nome.trim(),
        doc: doc.trim(),
        tel: tel.trim(),
        email: cleanEmail,
        cargo: cargo.trim() || undefined,
        loginDesejado: loginCheck.normalizedLogin,
        passwordSalt: salt,
        passwordHash,
        papelSugerido,
        empresa: resolvedCompanyName,
        empresaDoc: resolvedCompanyDoc,
        empresaOrigemLinkId: lockedCompany?.id,
        cli: matchedCompanyId,
        criado: todayIso(),
        status: 'pendente',
        perm: { ...state.config.padrao },
        portalToken: lockedCompany?.pt?.token || ensurePortalToken(),
      };

      onRegisterRequest(req);
      setSubmittedReq(req);
      onNotify(`Cadastro enviado ao Auditor Master (${protocolo}).`, true);
    } catch {
      setError('Não foi possível criptografar sua senha neste navegador. Tente novamente.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#F4F6FA] dark:bg-[#0A1424] text-[#0B1F40] dark:text-[#F1F3F8] flex flex-col">
      <header className="border-b border-[#E0E4EC] dark:border-[#22314D] bg-white dark:bg-[#111F36] px-4 sm:px-6 py-3">
        <div className="mx-auto max-w-4xl flex items-center justify-between gap-3">
          <BrandLogo
            brand={state.config.prest.brand}
            className="h-11 w-auto"
            subtitle="Portal do Cliente — Cadastro de Usuário Externo"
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
        <div className="w-full max-w-xl rounded-2xl border border-[#E0E4EC] dark:border-[#22314D] border-t-4 border-t-[#0D9488] dark:border-t-[#2DD4BF] bg-white dark:bg-[#111F36] p-6 sm:p-8 shadow-sm space-y-5">
          {invalidCompanyReason ? (
            <div className="space-y-4 text-center py-2">
              <ShieldCheck className="h-10 w-10 text-amber-500 mx-auto" />
              <div className="space-y-1">
                <h1 className="text-lg font-extrabold text-[#0B1F40] dark:text-[#F1F3F8]">
                  Link de cadastro indisponível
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
          ) : submittedReq ? (
            <div className="space-y-4" data-testid="external-registration-confirmed">
              <div className="flex items-center gap-3">
                <div className="h-11 w-11 rounded-xl bg-teal-600/15 text-teal-700 dark:text-teal-300 flex items-center justify-center shrink-0">
                  <CheckCircle2 className="h-6 w-6" />
                </div>
                <div>
                  <h1 className="text-lg font-extrabold text-[#0B1F40] dark:text-[#F1F3F8]">
                    Solicitação enviada ao Auditor Master!
                  </h1>
                  <p className="text-xs text-[#4B5A73] dark:text-[#B3BFD3]">
                    Protocolo:{' '}
                    <strong className="font-mono text-teal-700 dark:text-teal-300">
                      {submittedReq.protocolo}
                    </strong>
                  </p>
                </div>
              </div>

              <div className="rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50/80 dark:bg-slate-900/60 p-4 text-xs space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-slate-500 dark:text-slate-400">Usuário cadastrado:</span>
                  <strong className="text-slate-900 dark:text-white">{submittedReq.nome}</strong>
                </div>
                <div className="flex items-center justify-between gap-2">
                  <span className="text-slate-500 dark:text-slate-400">Login de acesso:</span>
                  <strong className="font-mono text-teal-700 dark:text-teal-300">
                    {submittedReq.loginDesejado}
                  </strong>
                </div>
                <div className="flex items-center justify-between gap-2">
                  <span className="text-slate-500 dark:text-slate-400">Empresa vinculada:</span>
                  <strong className="text-slate-900 dark:text-white">{submittedReq.empresa}</strong>
                </div>
              </div>

              <div className="rounded-xl border border-amber-300/70 dark:border-amber-500/30 bg-amber-50/80 dark:bg-amber-500/10 p-3.5 text-xs text-amber-950 dark:text-amber-200 leading-relaxed">
                Seu acesso está <strong>pendente de aprovação</strong>. Assim que o{' '}
                <strong>Auditor Master</strong> do escritório liberar este usuário e confirmar o
                vínculo com <strong>{submittedReq.empresa}</strong>, você poderá entrar diretamente
                na tela de login usando seu login e senha cadastrados.
              </div>

              <div className="flex flex-wrap items-center gap-2 pt-1">
                <button
                  type="button"
                  data-testid="external-reg-go-login-btn"
                  onClick={onDismissToOffice}
                  className="flex-1 inline-flex items-center justify-center gap-1.5 rounded-xl bg-teal-600 hover:bg-teal-700 text-white px-4 py-2.5 text-sm font-bold transition cursor-pointer"
                >
                  <LogIn className="h-4 w-4" />
                  <span>Ir para tela de login</span>
                </button>
                <button
                  type="button"
                  data-testid="external-reg-add-another-btn"
                  onClick={handleResetForAnotherUser}
                  className="rounded-xl border border-slate-200 dark:border-slate-700 px-4 py-2.5 text-xs font-bold hover:bg-slate-50 dark:hover:bg-slate-800 transition cursor-pointer"
                >
                  Cadastrar outro usuário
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
                <div className="h-10 w-10 rounded-xl bg-teal-600/15 text-teal-700 dark:text-teal-300 flex items-center justify-center shrink-0">
                  <UserPlus className="h-5 w-5" />
                </div>
                <div>
                  <h1 className="text-lg font-extrabold text-[#0B1F40] dark:text-[#F1F3F8]">
                    Cadastro de usuário externo da empresa
                  </h1>
                  <p className="text-xs text-[#4B5A73] dark:text-[#B3BFD3]">
                    Cadastre cada usuário que precisará acessar o portal desta empresa. Cada cadastro
                    será encaminhado ao <strong>Auditor Master</strong> para liberação e vínculo
                    seguro à empresa solicitante.
                  </p>
                </div>
              </div>

              {/* Company context banner (locked when opened via company portal link) */}
              {lockedCompany ? (
                <div
                  data-testid="external-reg-locked-company"
                  className="rounded-xl border border-teal-300 dark:border-teal-500/40 bg-teal-50/80 dark:bg-teal-500/10 p-3.5 flex items-start gap-2.5"
                >
                  <Building2 className="h-4 w-4 text-teal-700 dark:text-teal-300 shrink-0 mt-0.5" />
                  <div className="min-w-0 text-xs">
                    <div className="text-[11px] font-bold uppercase tracking-wider text-teal-700 dark:text-teal-300">
                      Empresa solicitante (identificada pelo link do portal)
                    </div>
                    <div className="font-extrabold text-slate-900 dark:text-white truncate">
                      {lockedCompany.codigo ? `${lockedCompany.codigo} · ` : ''}
                      {lockedCompany.nome}
                    </div>
                    {lockedCompany.doc && (
                      <div className="font-mono text-[11px] text-slate-600 dark:text-slate-300">
                        CNPJ/CPF: {lockedCompany.doc}
                      </div>
                    )}
                  </div>
                </div>
              ) : (
                <div className="space-y-3 rounded-xl border border-slate-200 dark:border-slate-700/80 bg-slate-50/60 dark:bg-slate-900/40 p-3.5">
                  <div className="text-[11px] font-extrabold uppercase tracking-wider text-slate-600 dark:text-slate-300">
                    1. Identificação da empresa solicitante
                  </div>
                  <TypedDocumentInput
                    label={empresaDocType === 'cnpj' ? 'CNPJ da empresa *' : 'CPF do titular *'}
                    docType={empresaDocType}
                    onDocTypeChange={(next) => {
                      if (next === 'cnpj' || next === 'cpf') setEmpresaDocType(next);
                    }}
                    allowedTypes={['cnpj', 'cpf']}
                    value={empresaDoc}
                    onChange={setEmpresaDoc}
                    onLookupRfb={
                      empresaDocType === 'cnpj' ? () => void handleLookupCompanyRfb() : undefined
                    }
                    lookupLoading={rfbLoading}
                    lookupLabel="Consultar RFB"
                  />
                  <label className="block text-xs font-bold text-[#4B5A73] dark:text-[#B3BFD3]">
                    Nome da empresa / Razão social *
                    <input
                      required
                      data-testid="external-reg-company-name"
                      value={empresa}
                      onChange={(e) => setEmpresa(e.target.value)}
                      placeholder="Ex.: Comércio Bom Preço Ltda"
                      className="mt-1 w-full rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-white dark:bg-[#0A1424] px-3 py-2 text-sm font-normal"
                    />
                  </label>
                </div>
              )}

              {/* User identification */}
              <div className="space-y-3">
                <div className="text-[11px] font-extrabold uppercase tracking-wider text-slate-600 dark:text-slate-300">
                  {lockedCompany ? '1. Dados do usuário' : '2. Dados do usuário'}
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <label className="block text-xs font-bold text-[#4B5A73] dark:text-[#B3BFD3]">
                    Nome completo do usuário *
                    <input
                      required
                      data-testid="external-reg-user-name"
                      value={nome}
                      onChange={(e) => {
                        setNome(e.target.value);
                        handleNameOrEmailChange(e.target.value, doc);
                      }}
                      placeholder="Ex.: Carlos Eduardo Souza"
                      className="mt-1 w-full rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-[#F4F6FA] dark:bg-[#0A1424] px-3 py-2 text-sm font-normal"
                    />
                  </label>
                  <TypedDocumentInput
                    label="CPF do usuário *"
                    docType="cpf"
                    allowedTypes={['cpf']}
                    value={doc}
                    onChange={(val) => {
                      setDoc(val);
                      handleNameOrEmailChange(nome, val);
                    }}
                  />
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <label className="block text-xs font-bold text-[#4B5A73] dark:text-[#B3BFD3]">
                    Cargo / Função na empresa
                    <input
                      type="text"
                      data-testid="external-reg-user-cargo"
                      value={cargo}
                      onChange={(e) => setCargo(e.target.value)}
                      placeholder="Ex.: Financeiro, Sócio, RH"
                      className="mt-1 w-full rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-[#F4F6FA] dark:bg-[#0A1424] px-3 py-2 text-sm font-normal"
                    />
                  </label>
                  <label className="block text-xs font-bold text-[#4B5A73] dark:text-[#B3BFD3]">
                    Perfil de acesso solicitado
                    <select
                      data-testid="external-reg-user-role"
                      value={papelSugerido}
                      onChange={(e) =>
                        setPapelSugerido(e.target.value as Exclude<UserRole, 'auditor'>)
                      }
                      className="mt-1 w-full rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-[#F4F6FA] dark:bg-[#0A1424] px-3 py-2 text-sm font-normal"
                    >
                      {EXTERNAL_USER_ALLOWED_ROLES.map((opt) => (
                        <option key={opt.value} value={opt.value}>
                          {opt.label}
                        </option>
                      ))}
                    </select>
                  </label>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <label className="block text-xs font-bold text-[#4B5A73] dark:text-[#B3BFD3]">
                    E-mail do usuário *
                    <input
                      type="email"
                      required={!onlyDigits(tel)}
                      data-testid="external-reg-user-email"
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      placeholder="usuario@empresa.com.br"
                      className="mt-1 w-full rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-[#F4F6FA] dark:bg-[#0A1424] px-3 py-2 text-sm font-normal"
                    />
                    <span className="mt-0.5 block text-[10.5px] font-normal text-slate-500">
                      Usado para recuperar sua senha caso esqueça.
                    </span>
                  </label>
                  <div>
                    <TypedPhoneInput
                      label="Celular / WhatsApp"
                      phoneKind={phoneKind}
                      onPhoneKindChange={setPhoneKind}
                      value={tel}
                      onChange={setTel}
                    />
                    <span className="mt-0.5 block text-[10.5px] text-slate-500">
                      Permite receber código de recuperação no celular.
                    </span>
                  </div>
                </div>
              </div>

              {/* Login credentials */}
              <div className="space-y-3 pt-2 border-t border-slate-200 dark:border-slate-800">
                <div className="flex items-center gap-1.5 text-[11px] font-extrabold uppercase tracking-wider text-slate-600 dark:text-slate-300">
                  <KeyRound className="h-3.5 w-3.5 text-teal-600 dark:text-teal-400" />
                  <span>Credenciais individuais de acesso</span>
                </div>

                <label className="block text-xs font-bold text-[#4B5A73] dark:text-[#B3BFD3]">
                  Login de acesso desejado *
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
                  <span className="mt-0.5 block text-[10.5px] font-normal text-slate-500">
                    Você usará este login e sua senha para entrar após a liberação do Auditor Master.
                  </span>
                </label>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <label className="block text-xs font-bold text-[#4B5A73] dark:text-[#B3BFD3]">
                    Senha pessoal *
                    <input
                      type="password"
                      required
                      minLength={6}
                      autoComplete="new-password"
                      data-testid="external-reg-password"
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      placeholder="Mínimo 6 caracteres"
                      className="mt-1 w-full rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-[#F4F6FA] dark:bg-[#0A1424] px-3 py-2 text-sm font-normal"
                    />
                  </label>
                  <label className="block text-xs font-bold text-[#4B5A73] dark:text-[#B3BFD3]">
                    Confirmar senha *
                    <input
                      type="password"
                      required
                      minLength={6}
                      autoComplete="new-password"
                      data-testid="external-reg-confirm-password"
                      value={confirmPassword}
                      onChange={(e) => setConfirmPassword(e.target.value)}
                      placeholder="Repita a senha"
                      className="mt-1 w-full rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-[#F4F6FA] dark:bg-[#0A1424] px-3 py-2 text-sm font-normal"
                    />
                  </label>
                </div>
              </div>

              {error && (
                <p className="text-xs font-semibold text-rose-600 dark:text-rose-400" role="alert">
                  {error}
                </p>
              )}

              <button
                type="submit"
                disabled={submitting}
                data-testid="external-reg-submit-btn"
                className="w-full rounded-xl bg-teal-600 hover:bg-teal-700 text-white py-2.5 text-sm font-extrabold transition cursor-pointer disabled:opacity-60"
              >
                {submitting
                  ? 'Enviando solicitação...'
                  : 'Cadastrar usuário e solicitar liberação ao Auditor Master'}
              </button>
            </form>
          )}
        </div>
      </main>
    </div>
  );
}
