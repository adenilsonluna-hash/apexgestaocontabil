import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  BarChart3,
  Bell,
  Bot,
  Briefcase,
  Building2,
  Calculator,
  CalendarClock,
  CalendarDays,
  ChevronDown,
  ChevronRight,
  Contact2,
  FileCode2,
  FolderOpen,
  GitBranch,
  HardDrive,
  Headphones,
  KanbanSquare,
  Layers,
  LayoutDashboard,
  LifeBuoy,
  LogOut,
  Menu,
  MessageSquare,
  Moon,
  Newspaper,
  QrCode,
  ReceiptText,
  RefreshCw,
  ScrollText,
  Settings,
  ShieldCheck,
  SlidersHorizontal,
  Sun,
  SunMoon,
  Truck,
  Users,
  Wallet,
  X,
  Zap,
} from 'lucide-react';
import type { CrmApexSubView } from './types/crmApex';
import {
  ensureContactConversation,
  ensureErpClientInCrm,
  normalizeCrmApexState,
} from './utils/crmApexEngine';
import {
  AccountingSubView,
  ApoioSubView,
  AppState,
  ClientAreaSubView,
  ClientUploadItem,
  FinanceSubView,
  FiscalSubView,
  LocalUser,
  MainView,
  ManagementSubView,
  PessoalSubView,
  PortalRequest,
  ScheduledBackupConfig,
  SettingsSubView,
  SupportSubView,
  ThemeMode,
  UserRole,
  UsersSubView,
} from './types/apex';
import {
  clampPayableAlertDays,
  clampReceivableAlertDays,
  getDueSoonSummary,
  resolveStaffPermissions,
  ROLE_LABELS,
} from './utils/finance';
import { brl, formatDate, todayIso, uid } from './utils/format';
import {
  buildPasswordRevocationRequest,
  countPendingRevocationRequests,
} from './utils/passwordRecovery';
import { countPendingExternalUserRequests } from './utils/externalUserOnboarding';
import { resolvePostLoginMainView } from './utils/loginAccess';
import {
  recordFailedLoginAttempt,
  resetFailedLoginAttemptsOnSuccess,
} from './utils/authSecurity';
import {
  AUTH_STORAGE_KEY,
  buildBackupJson,
  deleteStoredBlob,
  getLocalStateSyncMeta,
  getSessionUserKey,
  loadAppState,
  loadAuthUsers,
  loadTheme,
  markLocalStateUserEdited,
  parseBackupJson,
  ParsedBackupResult,
  restoreEmbeddedBlobs,
  saveAppState,
  saveAuthUsers,
  saveTheme,
  setLocalStateRestoredMeta,
  setSessionUserKey,
  STATE_STORAGE_KEY,
  storeUploadedBlob,
} from './utils/storage';
import {
  clearPreSyncRollbackBackup,
  evaluateVercelBaseSync,
  getAppliedVercelSnapshotMeta,
  loadPreSyncRollbackBackup,
  ParsedVercelSnapshotResult,
  parseVercelSnapshotOrBackup,
  savePreSyncRollbackBackup,
  setAppliedVercelSnapshotMeta,
  VERCEL_BASE_PUBLIC_PATH,
} from './utils/vercelBaseSync';
import { BrandLogo } from './components/BrandLogo';
import { BrowserPushNotificationsPanel } from './components/BrowserPushNotificationsPanel';
import { useConfirmAction } from './components/ConfirmDialogContext';
import { FilePreviewModal, PreviewTarget } from './components/FilePreviewModal';
import { GlobalSearchBar } from './components/GlobalSearchBar';
import { GoogleDriveConnectModal } from './components/GoogleDriveConnectModal';
import {
  LoginScreen,
  RevocationRequestSubmission,
  RevocationSubmissionOutcome,
} from './components/LoginScreen';
import { Modal } from './components/Modal';
import { PortalRegistrationScreen } from './components/PortalRegistrationScreen';
import type { CrmAgendaDraftSeed } from './components/crm/CrmAgendaView';
import { DashboardView } from './views/DashboardView';
import {
  getRadarNicheShortLabel,
  toggleRadarItemNicheTag,
} from './utils/documentTemplates';
import { resolveCrmHubRoute } from './utils/crmHubNavigation';
import { IndividualClientDashboardPanel } from './components/IndividualClientDashboardPanel';

const PortalPreview = lazy(() =>
  import('./components/PortalPreview').then((m) => ({ default: m.PortalPreview })),
);
const PessoalView = lazy(() =>
  import('./views/PessoalView').then((m) => ({ default: m.PessoalView })),
);
const AccountingView = lazy(() =>
  import('./views/AccountingView').then((m) => ({ default: m.AccountingView })),
);
const ApoioView = lazy(() =>
  import('./views/ApoioView').then((m) => ({ default: m.ApoioView })),
);
const ClientAreaView = lazy(() =>
  import('./views/ClientAreaView').then((m) => ({ default: m.ClientAreaView })),
);
const ClientsView = lazy(() =>
  import('./views/ClientsView').then((m) => ({ default: m.ClientsView })),
);
const CrmApexView = lazy(() =>
  import('./views/CrmApexView').then((m) => ({ default: m.CrmApexView })),
);
const CrmAgendaView = lazy(() =>
  import('./components/crm/CrmAgendaView').then((m) => ({ default: m.CrmAgendaView })),
);
const FinanceView = lazy(() =>
  import('./views/FinanceView').then((m) => ({ default: m.FinanceView })),
);
const FiscalView = lazy(() =>
  import('./views/FiscalView').then((m) => ({ default: m.FiscalView })),
);
const IntelligenceHubView = lazy(() =>
  import('./views/IntelligenceHubView').then((m) => ({ default: m.IntelligenceHubView })),
);
const ReportsView = lazy(() =>
  import('./views/ReportsView').then((m) => ({ default: m.ReportsView })),
);
const SettingsView = lazy(() =>
  import('./views/SettingsView').then((m) => ({ default: m.SettingsView })),
);
const SupportView = lazy(() =>
  import('./views/SupportView').then((m) => ({ default: m.SupportView })),
);
const UsersView = lazy(() =>
  import('./views/UsersView').then((m) => ({ default: m.UsersView })),
);

const LazyModuleFallback = () => (
  <div className="flex min-h-[240px] items-center justify-center p-8 text-sm text-[#4B5A73] dark:text-[#98A9C2]">
    Carregando módulo...
  </div>
);
import { GlobalSearchResult } from './utils/globalSearch';
import { TAX_REGIME_SHORT_LABELS } from './utils/regimeObligations';
import {
  ClientDriveSyncHandler,
  downloadDriveFileText,
  DriveAuthExpiredError,
  DriveFileItem,
  findLatestDriveStateBackup,
  getGoogleDriveAccessToken,
  GoogleDriveUser,
  googleDriveSignIn,
  initGoogleDriveAuth,
  logoutGoogleDrive,
  uploadBlobToDriveFolder,
  uploadExportFilesToDrive,
  upsertAutoBackupJsonToDrive,
} from './utils/googleDrive';
import {
  LIVE_AUTO_BACKUP_FILENAME,
  shouldAutoSyncClientToDrive,
} from './utils/googleDriveHelpers';
import {
  buildDriveBackupSignature,
  emailsMatch,
  evaluateDriveAutoRestoreDecision,
  normalizeDriveAutoRestoreConfig,
} from './utils/driveAutoRestore';
import {
  appendScheduledExecutionHistory,
  buildScheduledBackupFilesPayload,
  formatIsoDateTimePtBr,
  isScheduledBackupDue,
  normalizeScheduledBackupConfig,
} from './utils/scheduledDriveBackup';
import { parsePortalQuery, validatePortalLinkAccess } from './utils/portalAccess';
import { buildRecurringTaskAlerts } from './utils/recurringTasks';
import {
  buildDashboardTaxAlerts,
  DEFAULT_TAX_TOLERANCE_DAYS,
  formatTaxCountdown,
} from './utils/taxReminders';
import { normalizeDocIdentifier } from './utils/users';
import { ensureSelfOfficeClientInState, SELF_OFFICE_CLIENT_ID } from './utils/selfOfficeClient';
import { applyFinancialIntegrationToState } from './utils/receivablesSync';
import { isolatePortalAppState, scopeAppStateToClient } from './utils/companyScope';
import {
  SigningUserProvider,
  type SigningUserContextValue,
} from './contexts/SigningUserContext';
import {
  applyOwnManualSignatureUpdate,
  buildUserManualSignatureAuditMessage,
  type SigningUserProfile,
} from './utils/userManualSignature';
import {
  canUserAccessMainView,
  getFirstAllowedMainView,
  resolveAuditCompany,
  resolveUserAllowedModules,
  resolveUserCompanyBinding,
  ROLE_SHORT_LABELS,
} from './utils/teamAccess';
import { SuppliersWorkspace } from './components/SuppliersWorkspace';
import { getInitials } from './utils/executivePresentation';
import {
  DEFAULT_BROWSER_PUSH_PREFERENCES,
  buildAccountingProcessSnapshot,
  buildCategoryTestCandidate,
  buildFlowCompletionSnapshot,
  dispatchBrowserPushNotification,
  extractAccountingProcessCompletionCandidates,
  extractCashFlowPushCandidates,
  extractCompletedFlowPushCandidates,
  extractUrgentTaxPushCandidates,
  filterUndispatchedPushCandidates,
  getBrowserPushPermission,
  loadBrowserPushPreferences,
  loadDispatchedPushKeys,
  loadPushHistory,
  normalizeBrowserPushPreferences,
  registerNotificationServiceWorker,
  requestBrowserPushPermission,
  saveBrowserPushPreferences,
  saveDispatchedPushKeys,
  savePushHistory,
  shouldDeliverPushNow,
  type AccountingProcessSnapshot,
  type BrowserPushAlertCandidate,
  type BrowserPushCategory,
  type BrowserPushHistoryEntry,
  type BrowserPushPermissionState,
  type BrowserPushPreferences,
  type BrowserPushTargetView,
  type FlowCompletionSnapshot,
} from './utils/browserPushNotifications';

import {
  formatActorWithCode,
  generateNextUserCode,
} from './utils/entityCodes';

const DEMO_USER: LocalUser = {
  id: 'demo-auditor',
  codigo: 'USR-0000',
  nome: 'Administrador Demo',
  user: 'demo',
  papel: 'auditor',
  salt: '',
  h: '',
};

const VIEW_TITLES: Record<MainView, string> = {
  painel: 'Painel Geral',
  crm: 'CRM APEX',
  fin: 'Financeiro',
  fornecedores: 'Fornecedores',
  gestao: 'Clientes',
  contabil: 'Módulo Contábil',
  fiscal: 'Módulo Fiscal',
  area: 'Área e Portal do Cliente',
  apoio: 'Central de Soluções',
  inteligencia: 'RADAR',
  agenda: 'Agendamentos',
  rh: 'Departamento Pessoal',
  pessoal: 'Departamento Pessoal',
  relat: 'Relatórios Gerenciais',
  usuarios: 'Equipe e Auditoria',
  configuracoes: 'Configurações do Sistema',
  suporte: 'Fale Conosco',
};

const FIN_SUB_TITLES: Record<FinanceSubView, string> = {
  receber: 'Contas a Receber',
  pagar: 'Contas a Pagar',
  planos: 'Planos e Contratos',
  conciliacao: 'Empresas & Conciliação',
};

export default function App() {
  const { confirmDelete } = useConfirmAction();
  const [authUsers, setAuthUsers] = useState<LocalUser[]>(() => loadAuthUsers());
  const [currentUser, setCurrentUser] = useState<LocalUser | null>(() => {
    const users = loadAuthUsers();
    const key = getSessionUserKey();
    if (!key) return null;
    if (users.length === 0 && key === 'demo') return DEMO_USER;
    const found = users.find((u) => u.user === key) || null;
    if (!found || found.ativo === false || found.mustChangePassword || found.firstAccessPending) {
      return null;
    }
    return found;
  });

  const [state, setState] = useState<AppState>(() =>
    applyFinancialIntegrationToState(ensureSelfOfficeClientInState(loadAppState())),
  );
  const [themeMode, setThemeMode] = useState<ThemeMode>(() => loadTheme());
  const [mainView, setMainView] = useState<MainView>('painel');
  const [crmSubView, setCrmSubView] = useState<CrmApexSubView>('painel');
  const [crmMenuOpen, setCrmMenuOpen] = useState<boolean>(false);
  const [crmExternalConvId, setCrmExternalConvId] = useState<string | null>(null);
  const [agendaDraft, setAgendaDraft] = useState<CrmAgendaDraftSeed | null>(null);
  const [finSub, setFinSub] = useState<FinanceSubView>('receber');
  const [requestedManagementTab, setRequestedManagementTab] = useState<ManagementSubView | undefined>(undefined);
  const [requestedUsersSubTab, setRequestedUsersSubTab] = useState<UsersSubView | undefined>(undefined);
  const [requestedAccountingSubTab, setRequestedAccountingSubTab] = useState<AccountingSubView | undefined>(undefined);
  const [requestedFiscalSubTab, setRequestedFiscalSubTab] = useState<FiscalSubView | undefined>(undefined);
  const [requestedPessoalSubTab, setRequestedPessoalSubTab] = useState<PessoalSubView | undefined>(undefined);
  const [requestedSettingsSubTab, setRequestedSettingsSubTab] = useState<SettingsSubView | undefined>(undefined);
  const [requestedSettingsFocusSection, setRequestedSettingsFocusSection] = useState<'radar_niches' | null>(null);
  const [requestedSupportSubTab, setRequestedSupportSubTab] = useState<SupportSubView | undefined>(undefined);
  const [requestedApoioSubTab, setRequestedApoioSubTab] = useState<ApoioSubView | undefined>(undefined);
  const [simulatedSessionRole, setSimulatedSessionRole] = useState<UserRole | null>(null);
  const [filterContractId, setFilterContractId] = useState<string | null>(null);
  const [requestedContractClientId, setRequestedContractClientId] = useState<string | null>(null);
  const [requestedClientFichaTab, setRequestedClientFichaTab] = useState<
    'painel' | 'planos_contratos' | 'cadastro'
  >('planos_contratos');
  const [activeClientId, setActiveClientId] = useState<string>('');
  const [selectedAreaClientId, setSelectedAreaClientId] = useState<string>(
    () => ensureSelfOfficeClientInState(loadAppState()).c[0]?.id || '',
  );
  const [areaRequestedSubTab, setAreaRequestedSubTab] = useState<ClientAreaSubView | undefined>(undefined);
  const [simulatingClientId, setSimulatingClientId] = useState<string | null>(null);
  const [externalPortalQuery, setExternalPortalQuery] = useState<{
    portalClientId: string | null;
    portalToken: string | null;
    portalEmpresaId: string | null;
  }>(() => parsePortalQuery(window.location.search));
  const [previewTarget, setPreviewTarget] = useState<PreviewTarget | null>(null);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [notifOpen, setNotifOpen] = useState(false);
  const notifRef = useRef<HTMLDivElement | null>(null);

  const [pushPermission, setPushPermission] = useState<BrowserPushPermissionState>(() =>
    getBrowserPushPermission(),
  );
  const [swReady, setSwReady] = useState(false);
  const swRegistrationRef = useRef<ServiceWorkerRegistration | null>(null);
  const [pushPrefs, setPushPrefs] = useState<BrowserPushPreferences>(() =>
    loadBrowserPushPreferences(),
  );
  const [pushHistory, setPushHistory] = useState<BrowserPushHistoryEntry[]>(() =>
    loadPushHistory(),
  );
  const [pushStatusMessage, setPushStatusMessage] = useState<string | null>(null);
  const dispatchedPushKeysRef = useRef<Set<string>>(new Set(loadDispatchedPushKeys()));
  const flowSnapshotRef = useRef<FlowCompletionSnapshot>(
    buildFlowCompletionSnapshot(
      state.crmApex?.flows || [],
      state.crmApex?.flowLogs || [],
    ),
  );
  const accountingSnapshotRef = useRef<AccountingProcessSnapshot>(
    buildAccountingProcessSnapshot(
      state.accountingIntakes || [],
      state.monthlyClosings || [],
    ),
  );

  const [toast, setToast] = useState<{ msg: string; isOk: boolean } | null>(null);
  const toastTimerRef = useRef<number | null>(null);

  const [driveUser, setDriveUser] = useState<GoogleDriveUser | null>(null);
  const [hasDriveToken, setHasDriveToken] = useState(false);
  const [driveModal, setDriveModal] = useState<{ open: boolean; clientId: string | null }>({
    open: false,
    clientId: null,
  });
  const clientsRef = useRef(state.c);
  clientsRef.current = state.c;
  const activeClientIdRef = useRef(activeClientId);
  activeClientIdRef.current = activeClientId;
  const stateRef = useRef(state);
  stateRef.current = state;
  const authUsersRef = useRef(authUsers);
  authUsersRef.current = authUsers;
  const scheduledExportBusyRef = useRef(false);
  const autoSyncBusyRef = useRef(false);
  const promptedAutoRestoreSigRef = useRef<string | null>(null);
  const lastAutoUploadedSigRef = useRef<string | null>(null);
  const [userMutationVersion, setUserMutationVersion] = useState(0);
  const [driveAutoSyncStatus, setDriveAutoSyncStatus] = useState<
    'idle' | 'syncing' | 'synced' | 'error'
  >('idle');
  const [autoRestorePrompt, setAutoRestorePrompt] = useState<{
    file: DriveFileItem;
    parsed: ParsedBackupResult;
    targetEmail: string;
    isRemoteNewer?: boolean;
  } | null>(null);

  const activeClientObj = useMemo(
    () => (activeClientId ? state.c.find((c) => c.id === activeClientId) || null : null),
    [state.c, activeClientId],
  );
  const scopedState = useMemo(
    () => scopeAppStateToClient(state, activeClientId),
    [state, activeClientId],
  );

  // Sync theme to document.documentElement
  useEffect(() => {
    const mq = window.matchMedia('(prefers-color-scheme: dark)');
    const apply = () => {
      const dark = themeMode === 'dark' || (themeMode === 'auto' && mq.matches);
      document.documentElement.classList.toggle('dark', dark);
    };
    apply();
    saveTheme(themeMode);
    mq.addEventListener('change', apply);
    return () => mq.removeEventListener('change', apply);
  }, [themeMode]);

  // Persist app state to localStorage
  useEffect(() => {
    saveAppState(state);
  }, [state]);

  // Sync changes across open tabs (e.g. external self-registration -> office approval -> client portal)
  useEffect(() => {
    const onStorage = (e: StorageEvent) => {
      if (e.key === STATE_STORAGE_KEY) {
        setState(applyFinancialIntegrationToState(ensureSelfOfficeClientInState(loadAppState())));
      } else if (e.key === AUTH_STORAGE_KEY) {
        setAuthUsers(loadAuthUsers());
      }
    };
    window.addEventListener('storage', onStorage);
    return () => window.removeEventListener('storage', onStorage);
  }, []);

  // Close notification popover on outside click / Escape
  useEffect(() => {
    if (!notifOpen) return;
    const onMouseDown = (e: MouseEvent) => {
      if (notifRef.current && !notifRef.current.contains(e.target as Node)) {
        setNotifOpen(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setNotifOpen(false);
    };
    document.addEventListener('mousedown', onMouseDown);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('mousedown', onMouseDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [notifOpen]);

  const notify = useCallback((msg: string, isOk = false) => {
    setToast({ msg, isOk });
    if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
    toastTimerRef.current = window.setTimeout(() => setToast(null), 3800);
  }, []);

  const applyFullDatabaseSnapshot = useCallback(
    async (
      parsed: ParsedVercelSnapshotResult,
      opts: { sourceLabel: string; isAutoVercelSync?: boolean; skipRollbackSave?: boolean },
    ) => {
      if (!opts.skipRollbackSave) {
        savePreSyncRollbackBackup(stateRef.current, authUsersRef.current);
      }

      const restoredBlobsCount = await restoreEmbeddedBlobs(parsed.embeddedBlobs);

      const sessionKeyNow = getSessionUserKey();
      const actorNow =
        authUsersRef.current.find((u) => u.user === sessionKeyNow)?.nome || 'Sistema';
      const nowIso = new Date().toISOString();
      const hydrated = applyFinancialIntegrationToState(
        ensureSelfOfficeClientInState({
          ...parsed.state,
          audit: [
            ...(parsed.state.audit || []),
            {
              id: uid(),
              q: actorNow,
              a: `${opts.isAutoVercelSync ? 'Atualizou base automaticamente pela publicação Vercel' : 'Substituiu base completa'} (${opts.sourceLabel} · ${parsed.summary.clients} empresas, ${parsed.summary.receivablesCount} a receber, ${parsed.summary.payablesCount} a pagar${restoredBlobsCount > 0 ? `, ${restoredBlobsCount} anexo(s)` : ''})`,
              t: Date.now(),
            },
          ].slice(-300),
        }),
      );

      saveAppState(hydrated);
      setLocalStateRestoredMeta(parsed.summary.exportedAt || nowIso);
      setState(hydrated);

      if (parsed.vercelMeta?.snapshotId) {
        setAppliedVercelSnapshotMeta(parsed.vercelMeta.snapshotId, nowIso);
      }

      if (parsed.authUsers && parsed.authUsers.length > 0) {
        saveAuthUsers(parsed.authUsers);
        setAuthUsers(parsed.authUsers);
        if (sessionKeyNow) {
          const matchedUser = parsed.authUsers.find((u) => u.user === sessionKeyNow) || null;
          if (!matchedUser) {
            setSessionUserKey(null);
            setCurrentUser(null);
          } else {
            setCurrentUser(matchedUser);
          }
        }
      }

      if (activeClientIdRef.current && !hydrated.c.some((c) => c.id === activeClientIdRef.current)) {
        setActiveClientId('');
      }
      if (hydrated.c[0]?.id) {
        setSelectedAreaClientId(hydrated.c[0].id);
      }
    },
    [],
  );

  const handleRollbackPreSync = useCallback(() => {
    const rollback = loadPreSyncRollbackBackup();
    if (!rollback) {
      notify('Nenhum backup anterior à substituição disponível neste navegador.');
      return;
    }
    const hydrated = applyFinancialIntegrationToState(
      ensureSelfOfficeClientInState(rollback.state),
    );
    saveAppState(hydrated);
    setState(hydrated);
    if (rollback.authUsers.length > 0) {
      saveAuthUsers(rollback.authUsers);
      setAuthUsers(rollback.authUsers);
    }
    clearPreSyncRollbackBackup();
    notify(
      `Base anterior restaurada (${rollback.summary.clients} empresas e ${rollback.summary.entries} lançamentos).`,
      true,
    );
  }, [notify]);

  // Automatically check /apex-vercel-base.json on startup so GitHub -> Vercel deploys replace older cached browser data
  useEffect(() => {
    let cancelled = false;
    const syncPublishedVercelBase = async () => {
      try {
        const res = await fetch(`${VERCEL_BASE_PUBLIC_PATH}?t=${Date.now()}`, {
          cache: 'no-store',
        });
        if (!res.ok || cancelled) return;
        const contentType = (res.headers.get('content-type') || '').toLowerCase();
        const rawText = await res.text();
        if (cancelled || !rawText.trim().startsWith('{')) return;
        if (contentType.includes('text/html')) return;

        const parsed = parseVercelSnapshotOrBackup(rawText);
        if (!parsed.ok || !parsed.vercelMeta) return;

        const applied = getAppliedVercelSnapshotMeta();
        const decision = evaluateVercelBaseSync({
          vercelMeta: parsed.vercelMeta,
          appliedSnapshotId: applied.snapshotId,
        });
        if (!decision.shouldApply || cancelled) return;

        await applyFullDatabaseSnapshot(parsed, {
          sourceLabel: parsed.vercelMeta.label || parsed.vercelMeta.snapshotId,
          isAutoVercelSync: true,
        });

        if (!cancelled) {
          setToast({
            msg: `Base atualizada automaticamente (${parsed.summary.clients} empresas, ${parsed.summary.receivablesCount} a receber e ${parsed.summary.payablesCount} a pagar).`,
            isOk: true,
          });
          if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
          toastTimerRef.current = window.setTimeout(() => setToast(null), 6500);
        }
      } catch {
        // Offline or file absent — ignore silently
      }
    };
    void syncPublishedVercelBase();
    return () => {
      cancelled = true;
    };
  }, [applyFullDatabaseSnapshot]);

  // Register dedicated Notification Service Worker for background Push delivery
  useEffect(() => {
    let active = true;
    registerNotificationServiceWorker().then((registration) => {
      if (!active) return;
      if (registration) {
        swRegistrationRef.current = registration;
        setSwReady(true);
      }
    });

    const handleSwMessage = (event: MessageEvent) => {
      const data = event.data;
      if (!data || data.type !== 'APEX_NOTIFICATION_CLICKED') return;
      if (data.targetView === 'crm_fluxos') {
        setCrmSubView('fluxos');
        setCrmMenuOpen(true);
        setMainView('crm');
      } else if (data.targetView === 'financeiro_fluxo') {
        setMainView('fin');
      } else if (data.targetView === 'contabil_processos') {
        setMainView('contabil');
      } else if (data.targetView === 'painel_impostos') {
        setMainView('painel');
      }
    };

    if (typeof navigator !== 'undefined' && 'serviceWorker' in navigator) {
      navigator.serviceWorker.addEventListener('message', handleSwMessage);
    }

    return () => {
      active = false;
      if (typeof navigator !== 'undefined' && 'serviceWorker' in navigator) {
        navigator.serviceWorker.removeEventListener('message', handleSwMessage);
      }
    };
  }, []);

  const appendPushHistory = useCallback((entry: BrowserPushHistoryEntry) => {
    setPushHistory((prev) => {
      const next = [entry, ...prev.filter((item) => item.id !== entry.id)].slice(0, 20);
      savePushHistory(next);
      return next;
    });
  }, []);

  const deliverPushCandidates = useCallback(
    async (candidates: BrowserPushAlertCandidate[]) => {
      const fresh = filterUndispatchedPushCandidates(candidates, dispatchedPushKeysRef.current);
      if (fresh.length === 0) return;

      for (const candidate of fresh) {
        dispatchedPushKeysRef.current.add(candidate.dedupeKey);
        const result = await dispatchBrowserPushNotification(
          candidate,
          swRegistrationRef.current,
        );
        appendPushHistory({
          id: uid(),
          dedupeKey: candidate.dedupeKey,
          category: candidate.category,
          title: candidate.title,
          body: candidate.body,
          targetView: candidate.targetView,
          deliveryMethod: result.deliveryMethod,
          dispatchedAtIso: new Date().toISOString(),
        });
      }
      saveDispatchedPushKeys(Array.from(dispatchedPushKeysRef.current));
    },
    [appendPushHistory],
  );

  // Monitor urgent tax obligations for Browser Push notifications (including background visibility changes)
  useEffect(() => {
    if (!currentUser || !pushPrefs.enabled || !pushPrefs.notifyUrgentTaxes) return;
    if (pushPermission !== 'granted') return;

    const evaluateUrgentTaxes = () => {
      const visibility =
        typeof document !== 'undefined' ? document.visibilityState : 'visible';
      if (!shouldDeliverPushNow(pushPrefs, visibility)) return;

      const todayStr = todayIso();
      const summary = buildDashboardTaxAlerts(
        state.config.taxDefaults,
        state.taxReminders || [],
        state.c,
        state.d || [],
        todayStr,
        state.config.taxToleranceDays ?? DEFAULT_TAX_TOLERANCE_DAYS,
      );
      const candidates = extractUrgentTaxPushCandidates(
        summary.alerts,
        pushPrefs.urgentTaxDaysThreshold,
        todayStr,
      );
      if (candidates.length > 0) {
        void deliverPushCandidates(candidates);
      }
    };

    evaluateUrgentTaxes();
    document.addEventListener('visibilitychange', evaluateUrgentTaxes);
    return () => {
      document.removeEventListener('visibilitychange', evaluateUrgentTaxes);
    };
  }, [
    currentUser,
    deliverPushCandidates,
    pushPermission,
    pushPrefs,
    state.c,
    state.config.taxDefaults,
    state.config.taxToleranceDays,
    state.d,
    state.taxReminders,
  ]);

  // Monitor newly completed/qualified CRM flows for Browser Push notifications
  useEffect(() => {
    const flows = state.crmApex?.flows || [];
    const flowLogs = state.crmApex?.flowLogs || [];
    const { candidates, nextSnapshot } = extractCompletedFlowPushCandidates(
      flows,
      flowLogs,
      flowSnapshotRef.current,
    );
    flowSnapshotRef.current = nextSnapshot;

    if (!currentUser || candidates.length === 0) return;
    if (!pushPrefs.enabled || !pushPrefs.notifyCompletedFlows) return;
    if (pushPermission !== 'granted') return;

    const visibility =
      typeof document !== 'undefined' ? document.visibilityState : 'visible';
    if (!shouldDeliverPushNow(pushPrefs, visibility)) return;

    void deliverPushCandidates(candidates);
  }, [
    currentUser,
    deliverPushCandidates,
    pushPermission,
    pushPrefs,
    state.crmApex?.flowLogs,
    state.crmApex?.flows,
  ]);

  // Monitor cash flow (payables/receivables overdue or due within threshold) for Browser Push notifications
  useEffect(() => {
    if (!currentUser || !pushPrefs.enabled || !pushPrefs.notifyCashFlow) return;
    if (pushPermission !== 'granted') return;

    const evaluateCashFlow = () => {
      const visibility =
        typeof document !== 'undefined' ? document.visibilityState : 'visible';
      if (!shouldDeliverPushNow(pushPrefs, visibility)) return;

      const todayStr = todayIso();
      const candidates = extractCashFlowPushCandidates(
        state.l || [],
        state.c || [],
        pushPrefs.cashFlowDaysThreshold,
        todayStr,
      );
      if (candidates.length > 0) {
        void deliverPushCandidates(candidates);
      }
    };

    evaluateCashFlow();
    document.addEventListener('visibilitychange', evaluateCashFlow);
    return () => {
      document.removeEventListener('visibilitychange', evaluateCashFlow);
    };
  }, [
    currentUser,
    deliverPushCandidates,
    pushPermission,
    pushPrefs,
    state.c,
    state.l,
  ]);

  // Monitor newly completed accounting processes (intakes approved/processed & monthly closings closed)
  useEffect(() => {
    const intakes = state.accountingIntakes || [];
    const closings = state.monthlyClosings || [];
    const { candidates, nextSnapshot } = extractAccountingProcessCompletionCandidates(
      intakes,
      closings,
      state.c || [],
      accountingSnapshotRef.current,
    );
    accountingSnapshotRef.current = nextSnapshot;

    if (!currentUser || candidates.length === 0) return;
    if (!pushPrefs.enabled || !pushPrefs.notifyAccountingProcesses) return;
    if (pushPermission !== 'granted') return;

    const visibility =
      typeof document !== 'undefined' ? document.visibilityState : 'visible';
    if (!shouldDeliverPushNow(pushPrefs, visibility)) return;

    void deliverPushCandidates(candidates);
  }, [
    currentUser,
    deliverPushCandidates,
    pushPermission,
    pushPrefs,
    state.accountingIntakes,
    state.c,
    state.monthlyClosings,
  ]);

  const handleToggleBrowserPush = useCallback(async () => {
    const currentPerm = getBrowserPushPermission();
    setPushPermission(currentPerm);

    if (currentPerm === 'unsupported') {
      setPushStatusMessage('Este navegador não oferece suporte à API de Notificações Push.');
      return;
    }

    if (currentPerm === 'denied') {
      setPushStatusMessage(
        'As notificações estão bloqueadas no navegador. Libere nas configurações do site.',
      );
      return;
    }

    if (currentPerm === 'default') {
      const requested = await requestBrowserPushPermission();
      setPushPermission(requested);
      if (requested === 'granted') {
        const nextPrefs = normalizeBrowserPushPreferences({ ...pushPrefs, enabled: true });
        setPushPrefs(nextPrefs);
        saveBrowserPushPreferences(nextPrefs);
        setPushStatusMessage(
          swReady
            ? 'Notificações Push ativadas! Alertas críticos também chegarão em segundo plano.'
            : 'Notificações Push ativadas no navegador.',
        );
        notify('Notificações Push ativadas com sucesso.', true);
      } else {
        setPushStatusMessage('Permissão não concedida. Você pode tentar novamente quando quiser.');
      }
      return;
    }

    // Already granted: toggle active/paused
    const nextEnabled = !pushPrefs.enabled;
    const nextPrefs = normalizeBrowserPushPreferences({ ...pushPrefs, enabled: nextEnabled });
    setPushPrefs(nextPrefs);
    saveBrowserPushPreferences(nextPrefs);
    setPushStatusMessage(
      nextEnabled
        ? 'Notificações Push retomadas conforme suas preferências de eventos.'
        : 'Notificações Push pausadas temporariamente.',
    );
  }, [notify, pushPrefs, swReady]);

  const handleUpdateBrowserPushPrefs = useCallback((patch: Partial<BrowserPushPreferences>) => {
    setPushPrefs((prev) => {
      const next = normalizeBrowserPushPreferences({ ...prev, ...patch });
      saveBrowserPushPreferences(next);
      return next;
    });
  }, []);

  const handleResetBrowserPushPrefs = useCallback(() => {
    setPushPrefs((prev) => {
      const next = normalizeBrowserPushPreferences({
        ...DEFAULT_BROWSER_PUSH_PREFERENCES,
        enabled: prev.enabled,
      });
      saveBrowserPushPreferences(next);
      return next;
    });
    setPushStatusMessage('Preferências de notificação restauradas para o padrão recomendado.');
    notify('Preferências de notificação restauradas.', true);
  }, [notify]);

  const handleSaveBrowserPushPrefs = useCallback(() => {
    saveBrowserPushPreferences(pushPrefs);
    setPushStatusMessage('Preferências de notificação push salvas neste navegador.');
    notify('Preferências de notificação salvas com sucesso.', true);
  }, [notify, pushPrefs]);

  const handleSendTestBrowserPush = useCallback(
    async (category: BrowserPushCategory = 'test') => {
      const nowIso = new Date().toISOString();
      const candidate = buildCategoryTestCandidate(category, nowIso);

      const currentPerm = getBrowserPushPermission();
      setPushPermission(currentPerm);

      const result = await dispatchBrowserPushNotification(
        candidate,
        swRegistrationRef.current,
      );

      appendPushHistory({
        id: uid(),
        dedupeKey: candidate.dedupeKey,
        category: candidate.category,
        title: candidate.title,
        body: candidate.body,
        targetView: candidate.targetView,
        deliveryMethod: result.deliveryMethod,
        dispatchedAtIso: nowIso,
      });

      if (result.delivered) {
        setPushStatusMessage(
          result.deliveryMethod === 'service_worker'
            ? 'Notificação de teste disparada via Service Worker (segundo plano pronto).'
            : 'Notificação de teste disparada no navegador.',
        );
        notify('Notificação Push de teste enviada!', true);
      } else {
        setPushStatusMessage(
          result.reason ||
            'Ative a permissão Push no botão acima para receber avisos fora da aba.',
        );
      }
    },
    [appendPushHistory, notify],
  );

  const handleClearPushHistory = useCallback(async () => {
    const confirmed = await confirmDelete({
      entityKind: 'histórico de notificações',
      entityName: 'avisos Push registrados',
      verb: 'limpar',
    });
    if (!confirmed) return;
    setPushHistory([]);
    savePushHistory([]);
    setPushStatusMessage('Histórico de avisos Push limpo.');
  }, [confirmDelete]);

  const updateState = useCallback(
    (
      updater: (prev: AppState) => AppState,
      auditAction?: string,
      auditCompany?: { empresaId?: string; empresaNome?: string },
    ) => {
      markLocalStateUserEdited();
      setState((prev) => {
        const rawNext = updater(prev);
        const financialTouched =
          rawNext.c !== prev.c ||
          rawNext.m !== prev.m ||
          rawNext.l !== prev.l ||
          rawNext.clientFinancialBills !== prev.clientFinancialBills ||
          rawNext.bookkeepingEntries !== prev.bookkeepingEntries;
        const next = financialTouched
          ? applyFinancialIntegrationToState(ensureSelfOfficeClientInState(rawNext))
          : rawNext;
        if (!auditAction) return next;
        const matchedActor = currentUser
          ? next.team.find(
              (m) =>
                m.id === currentUser.id ||
                m.user.toLowerCase() === currentUser.user.toLowerCase(),
            )
          : undefined;
        const actorCode = matchedActor?.codigo || currentUser?.codigo;
        const actor = currentUser ? formatActorWithCode(currentUser.nome, actorCode) : 'Sistema';
        const actorBinding = resolveUserCompanyBinding(
          matchedActor || currentUser,
          next.c,
          next.config.prest.nome,
        );
        const preferredCompanyId =
          auditCompany?.empresaId ||
          (actorBinding.isRestrictedToCompany ? actorBinding.empresaId : '') ||
          activeClientIdRef.current ||
          '';
        const resolvedCompany = resolveAuditCompany(
          {
            id: '',
            q: actor,
            a: auditAction,
            t: Date.now(),
            ...(preferredCompanyId ? { empresaId: preferredCompanyId } : {}),
            ...(auditCompany?.empresaNome ? { empresaNome: auditCompany.empresaNome } : {}),
          },
          next.c,
          next.config.prest.nome,
        );
        return {
          ...next,
          audit: [
            ...next.audit,
            {
              id: uid(),
              q: actor,
              a: auditAction,
              t: Date.now(),
              empresaId: resolvedCompany.empresaId,
              empresaNome: resolvedCompany.empresaNome,
            },
          ].slice(-300),
        };
      });
      setUserMutationVersion((v) => v + 1);
    },
    [currentUser],
  );

  // Listen to Firebase Google Auth state for Google Drive integration
  useEffect(() => {
    return initGoogleDriveAuth((user, tokenReady) => {
      setDriveUser(user);
      setHasDriveToken(tokenReady);
    });
  }, []);

  const checkAndPromptDriveAutoRestore = useCallback(
    async (
      token: string,
      signedInEmail: string | undefined,
      options?: { forceManual?: boolean; targetEmailOverride?: string },
    ): Promise<void> => {
      const current = stateRef.current;
      const cfg = normalizeDriveAutoRestoreConfig(
        current.config.driveAutoRestore,
        current.config.prest.email,
      );
      const effectiveTargetEmail = options?.targetEmailOverride?.trim() || cfg.targetEmail;

      if (!options?.forceManual && !cfg.enabled) {
        return;
      }

      try {
        const latest = await findLatestDriveStateBackup(token);
        if (!latest) {
          if (options?.forceManual) {
            notify('Nenhum arquivo de backup JSON do sistema APEX foi encontrado neste Google Drive.');
          }
          return;
        }

        const localMeta = getLocalStateSyncMeta();
        if (!options?.forceManual) {
          const preCheck = evaluateDriveAutoRestoreDecision({
            config: { ...cfg, targetEmail: effectiveTargetEmail },
            signedInEmail,
            latestBackup: latest,
            alreadyPromptedSignature: promptedAutoRestoreSigRef.current,
            lastAutoUploadedSignature: lastAutoUploadedSigRef.current,
            localLastUpdatedAtIso: localMeta.lastUpdatedAtIso,
            localHasUserEdits: localMeta.hasUserEdits,
          });
          if (!preCheck.shouldOffer) {
            return;
          }
        }

        const rawJson = await downloadDriveFileText(token, latest.id);
        const parsed = parseBackupJson(rawJson);
        if (!parsed.ok) {
          if (options?.forceManual) {
            notify(parsed.error);
          }
          return;
        }

        const finalDecision = evaluateDriveAutoRestoreDecision({
          config: { ...cfg, targetEmail: effectiveTargetEmail },
          signedInEmail,
          latestBackup: latest,
          alreadyPromptedSignature: promptedAutoRestoreSigRef.current,
          lastAutoUploadedSignature: lastAutoUploadedSigRef.current,
          localLastUpdatedAtIso: localMeta.lastUpdatedAtIso,
          localHasUserEdits: localMeta.hasUserEdits,
          remoteExportedAtIso: parsed.summary.exportedAt,
        });

        if (!options?.forceManual && !finalDecision.shouldOffer) {
          return;
        }

        promptedAutoRestoreSigRef.current = buildDriveBackupSignature(
          latest,
          parsed.summary.exportedAt,
        );
        setAutoRestorePrompt({
          file: latest,
          parsed,
          targetEmail: signedInEmail || effectiveTargetEmail || 'Conta Google conectada',
          isRemoteNewer: finalDecision.isRemoteNewer,
        });
      } catch (err) {
        if (err instanceof DriveAuthExpiredError) {
          setHasDriveToken(false);
          if (options?.forceManual) notify(err.message);
        } else if (options?.forceManual) {
          notify(
            err instanceof Error
              ? err.message
              : 'Não foi possível localizar o backup no Google Drive.',
          );
        }
      }
    },
    [notify],
  );

  const handleGoogleDriveSignIn = useCallback(
    async (loginHint?: string): Promise<string | null> => {
      try {
        const currentCfg = normalizeDriveAutoRestoreConfig(
          stateRef.current.config.driveAutoRestore,
          stateRef.current.config.prest.email,
        );
        const effectiveHint =
          loginHint?.trim() || currentCfg.targetEmail || stateRef.current.config.prest.email;
        const { user, token } = await googleDriveSignIn({ loginHint: effectiveHint });
        setDriveUser(user);
        setHasDriveToken(Boolean(token));
        if (token) {
          notify(
            `Google conectado como ${user?.email || user?.displayName || 'conta Google'}.`,
            true,
          );
          void checkAndPromptDriveAutoRestore(token, user?.email, { forceManual: false });
        } else {
          notify(
            'Conta conectada, mas o token de acesso do Google não foi concedido. Tente novamente.',
          );
        }
        return token;
      } catch (err) {
        const message =
          err instanceof Error ? err.message : 'Não foi possível conectar à conta Google.';
        notify(message);
        return null;
      }
    },
    [checkAndPromptDriveAutoRestore, notify],
  );

  const handleAutoRestoreFromDrive = useCallback(
    async (targetEmailOverride?: string): Promise<void> => {
      const currentCfg = normalizeDriveAutoRestoreConfig(
        stateRef.current.config.driveAutoRestore,
        stateRef.current.config.prest.email,
      );
      const desiredEmail = targetEmailOverride?.trim() || currentCfg.targetEmail;
      let token = getGoogleDriveAccessToken();
      let signedEmail = driveUser?.email;

      if (!token || (desiredEmail && !emailsMatch(signedEmail, desiredEmail))) {
        try {
          const res = await googleDriveSignIn({ loginHint: desiredEmail });
          setDriveUser(res.user);
          setHasDriveToken(Boolean(res.token));
          token = res.token;
          signedEmail = res.user?.email;
        } catch (err) {
          notify(
            err instanceof Error
              ? err.message
              : 'Não foi possível conectar ao Google Drive para restaurar.',
          );
          return;
        }
      }

      if (!token) {
        notify('Não foi possível obter autorização do Google Drive.');
        return;
      }

      if (desiredEmail && signedEmail && !emailsMatch(signedEmail, desiredEmail)) {
        notify(
          `A conta conectada (${signedEmail}) é diferente do e-mail cadastrado (${desiredEmail}). Buscando backup mesmo assim...`,
        );
      }

      await checkAndPromptDriveAutoRestore(token, signedEmail, {
        forceManual: true,
        targetEmailOverride: desiredEmail,
      });
    },
    [checkAndPromptDriveAutoRestore, driveUser?.email, notify],
  );

  const handleConfirmAutoRestore = () => {
    if (!autoRestorePrompt) return;
    const { file, parsed, targetEmail } = autoRestorePrompt;
    const nowIso = new Date().toISOString();
    const hydrated = applyFinancialIntegrationToState(
      ensureSelfOfficeClientInState({
      ...parsed.state,
      config: {
        ...parsed.state.config,
        driveAutoRestore: {
          ...normalizeDriveAutoRestoreConfig(
            parsed.state.config.driveAutoRestore,
            parsed.state.config.prest.email || targetEmail,
          ),
          targetEmail: targetEmail || parsed.state.config.prest.email || '',
          lastRestoredFileId: file.id,
          lastRestoredFileName: file.name,
          lastRestoredAtIso: nowIso,
        },
      },
      audit: [
        ...(parsed.state.audit || []),
        {
          id: uid(),
          q: currentUser?.nome || 'Sistema',
          a: `Restaurou backup automático do Google Drive (${file.name} · ${targetEmail})`,
          t: Date.now(),
        },
      ].slice(-300),
      }),
    );

    const restoredIso = parsed.summary.exportedAt || file.modifiedTime || nowIso;
    setLocalStateRestoredMeta(restoredIso);
    lastAutoUploadedSigRef.current = buildDriveBackupSignature(file, parsed.summary.exportedAt);

    setState(hydrated);
    if (activeClientId && !hydrated.c.some((c) => c.id === activeClientId)) {
      setActiveClientId('');
    }
    if (hydrated.c[0]?.id) setSelectedAreaClientId(hydrated.c[0].id);
    if (parsed.authUsers && parsed.authUsers.length > 0) {
      setAuthUsers(parsed.authUsers);
      saveAuthUsers(parsed.authUsers);
    }
    setAutoRestorePrompt(null);
    notify(`Backup "${file.name}" restaurado do Google Drive (${targetEmail}) com sucesso!`, true);
  };

  const handleGoogleDriveSignOut = useCallback(async () => {
    await logoutGoogleDrive();
    setDriveUser(null);
    setHasDriveToken(false);
    notify('Conta Google desconectada desta sessão.', true);
  }, [notify]);

  const syncFileToClientDrive = useCallback<ClientDriveSyncHandler>(
    async (payload) => {
      const client = clientsRef.current.find((c) => c.id === payload.clientId);
      const token = getGoogleDriveAccessToken();
      if (!client || !token || !shouldAutoSyncClientToDrive(client, Boolean(token))) {
        return;
      }
      const folder = client.driveFolder;
      if (!folder?.folderId) return;

      try {
        const uploaded = await uploadBlobToDriveFolder(
          token,
          folder.folderId,
          payload.filename,
          payload.blob,
          payload.description,
        );
        payload.onSynced?.({ id: uploaded.id, webViewLink: uploaded.webViewLink });
        updateState(
          (prev) => prev,
          `Enviou "${payload.filename}" para o Google Drive (${client.nome} / ${folder.folderName})`,
        );
        notify(`"${payload.filename}" enviado para o Google Drive (${folder.folderName}).`, true);
      } catch (err) {
        if (err instanceof DriveAuthExpiredError) {
          setHasDriveToken(false);
          notify(err.message);
        } else {
          notify(
            err instanceof Error
              ? `Falha no envio automático para o Drive: ${err.message}`
              : 'Falha no envio automático para o Google Drive.',
          );
        }
      }
    },
    [notify, updateState],
  );

  const runScheduledDriveExport = useCallback(
    async (
      trigger: 'agendado' | 'manual',
      overrideConfig?: ScheduledBackupConfig,
    ): Promise<boolean> => {
      if (scheduledExportBusyRef.current) return false;
      const currentState = stateRef.current;
      const cfg = normalizeScheduledBackupConfig(
        overrideConfig || currentState.config.scheduledBackup,
      );
      const token = getGoogleDriveAccessToken();
      const now = new Date();
      const nowIso = now.toISOString();

      if (!token) {
        if (trigger === 'manual') {
          notify('Conecte sua conta Google Drive antes de executar a exportação agendada.');
        } else if (cfg.lastRunStatus !== 'pendente_auth') {
          updateState((prev) => ({
            ...prev,
            config: {
              ...prev.config,
              scheduledBackup: {
                ...normalizeScheduledBackupConfig(prev.config.scheduledBackup),
                lastRunStatus: 'pendente_auth',
                lastRunSummary: 'Aguardando conexão com o Google Drive para enviar o backup programado.',
              },
            },
          }));
        }
        return false;
      }

      scheduledExportBusyRef.current = true;
      try {
        const filesToUpload = buildScheduledBackupFilesPayload(
          currentState,
          authUsersRef.current,
          cfg,
          now,
        );
        const result = await uploadExportFilesToDrive(token, {
          items: filesToUpload,
          targetMode: cfg.targetMode,
          customFolderId: cfg.customFolderId,
          customFolderName: cfg.customFolderName,
          description: `Exportação ${trigger === 'agendado' ? 'agendada' : 'manual'} (${cfg.format.toUpperCase()}) — APEX Gestão Inteligente`,
        });

        const updatedConfig = appendScheduledExecutionHistory(
          cfg,
          {
            id: uid(),
            executedAtIso: nowIso,
            trigger,
            format: cfg.format,
            folderName: result.resolvedFolderName,
            files: result.uploadedFiles,
            status: 'sucesso',
            message: `${result.uploadedFiles.length} arquivo(s) enviado(s) (${cfg.format.toUpperCase()})`,
          },
          now,
        );

        updateState(
          (prev) => ({
            ...prev,
            config: {
              ...prev.config,
              scheduledBackup: updatedConfig,
            },
          }),
          `Exportação ${trigger === 'agendado' ? 'agendada' : 'manual'} (${cfg.format.toUpperCase()}) enviada para o Google Drive (${result.resolvedFolderName} · ${result.uploadedFiles.length} arquivo(s))`,
        );

        notify(
          `Exportação ${trigger === 'agendado' ? 'agendada' : 'manual'} concluída: ${result.uploadedFiles.length} arquivo(s) salvo(s) no Google Drive (${result.resolvedFolderName}).`,
          true,
        );
        return true;
      } catch (err) {
        if (err instanceof DriveAuthExpiredError) {
          setHasDriveToken(false);
        }
        const msg =
          err instanceof Error
            ? err.message
            : 'Falha ao executar exportação agendada para o Google Drive.';
        updateState((prev) => {
          const cur = normalizeScheduledBackupConfig(prev.config.scheduledBackup);
          const merged = { ...cfg, history: cur.history };
          const updated = appendScheduledExecutionHistory(
            merged,
            {
              id: uid(),
              executedAtIso: nowIso,
              trigger,
              format: cfg.format,
              folderName: cfg.customFolderName || 'Google Drive',
              files: [],
              status: err instanceof DriveAuthExpiredError ? 'pendente_auth' : 'erro',
              message: msg,
            },
            now,
          );
          return {
            ...prev,
            config: {
              ...prev.config,
              scheduledBackup: updated,
            },
          };
        });
        notify(msg);
        return false;
      } finally {
        scheduledExportBusyRef.current = false;
      }
    },
    [notify, updateState],
  );

  useEffect(() => {
    if (!currentUser) return;
    const checkDueBackup = () => {
      const cfg = stateRef.current.config.scheduledBackup;
      if (isScheduledBackupDue(cfg, new Date())) {
        void runScheduledDriveExport('agendado');
      }
    };
    checkDueBackup();
    const timer = window.setInterval(checkDueBackup, 30_000);
    return () => window.clearInterval(timer);
  }, [currentUser, hasDriveToken, state.config.scheduledBackup?.enabled, state.config.scheduledBackup?.nextRunAtIso, runScheduledDriveExport]);

  // Shared continuous Google Drive backup runner (used both by automatic change sync and manual "Sincronizar Agora")
  const runContinuousDriveBackup = useCallback(
    async (opts?: { manual?: boolean }): Promise<void> => {
      const manual = Boolean(opts?.manual);
      if (!currentUser) return;
      if (autoSyncBusyRef.current) return;

      let token = getGoogleDriveAccessToken();
      if (!token) {
        if (!manual) return;
        autoSyncBusyRef.current = true;
        setDriveAutoSyncStatus('syncing');
        try {
          token = await handleGoogleDriveSignIn();
        } finally {
          autoSyncBusyRef.current = false;
        }
        if (!token) {
          setDriveAutoSyncStatus('idle');
          return;
        }
      }

      autoSyncBusyRef.current = true;
      setDriveAutoSyncStatus('syncing');
      try {
        const snapshotState = stateRef.current;
        const latestCfg = normalizeScheduledBackupConfig(snapshotState.config.scheduledBackup);
        const jsonContent = buildBackupJson(snapshotState, authUsersRef.current);
        const res = await upsertAutoBackupJsonToDrive(token, {
          jsonContent,
          filename: LIVE_AUTO_BACKUP_FILENAME,
          existingFileId: latestCfg.lastAutoSyncFileId,
          targetMode: latestCfg.targetMode,
          customFolderId: latestCfg.customFolderId,
          customFolderName: latestCfg.customFolderName,
          description: `Backup automático contínuo APEX — ${snapshotState.c.length} empresa(s), ${snapshotState.l.length} lançamento(s), ${snapshotState.d.length} documento(s)`,
        });

        const syncedAtIso = res.file.modifiedTime || new Date().toISOString();
        lastAutoUploadedSigRef.current = buildDriveBackupSignature(res.file, syncedAtIso);

        try {
          localStorage.setItem(
            'apex_last_drive_backup_meta',
            JSON.stringify({
              fileId: res.file.id,
              fileName: res.file.name || LIVE_AUTO_BACKUP_FILENAME,
              folderName: res.resolvedFolderName,
              webViewLink: res.file.webViewLink,
              exportedAtIso: syncedAtIso,
              sizeBytes: new Blob([jsonContent]).size,
            }),
          );
        } catch {
          // Ignore quota errors
        }

        // Persist auto-sync metadata silently without triggering another mutation cycle
        setState((prev) => ({
          ...prev,
          config: {
            ...prev.config,
            scheduledBackup: {
              ...normalizeScheduledBackupConfig(prev.config.scheduledBackup),
              lastAutoSyncAtIso: syncedAtIso,
              lastAutoSyncFileId: res.file.id,
              lastAutoSyncFileName: res.file.name || LIVE_AUTO_BACKUP_FILENAME,
              lastAutoSyncWebViewLink: res.file.webViewLink,
            },
          },
          audit: manual
            ? [
                {
                  id: uid(),
                  t: Date.now(),
                  q: currentUser.nome,
                  a: `Sincronizou backup contínuo manualmente no Google Drive (${res.resolvedFolderName})`,
                },
                ...(prev.audit || []),
              ].slice(0, 300)
            : prev.audit,
        }));
        setDriveAutoSyncStatus('synced');
        if (manual) {
          notify(
            `Backup contínuo sincronizado no Google Drive (${res.resolvedFolderName}).`,
            true,
          );
        }
      } catch (err) {
        if (err instanceof DriveAuthExpiredError) {
          setHasDriveToken(false);
        }
        setDriveAutoSyncStatus('error');
        if (manual) {
          const msg =
            err instanceof Error
              ? err.message
              : 'Não foi possível sincronizar o backup contínuo no Google Drive.';
          notify(msg);
        }
      } finally {
        autoSyncBusyRef.current = false;
      }
    },
    [currentUser, handleGoogleDriveSignIn, notify],
  );

  // Continuous automatic Google Drive backup whenever the user inserts or edits data
  useEffect(() => {
    if (!currentUser || !hasDriveToken || userMutationVersion === 0) return;
    const cfg = normalizeScheduledBackupConfig(stateRef.current.config.scheduledBackup);
    if (cfg.autoSyncOnChange === false) return;

    const timer = window.setTimeout(() => {
      void runContinuousDriveBackup({ manual: false });
    }, 4500);

    return () => window.clearTimeout(timer);
  }, [currentUser, hasDriveToken, userMutationVersion, runContinuousDriveBackup]);

  const handleCycleTheme = () => {
    setThemeMode((prev) => (prev === 'auto' ? 'light' : prev === 'light' ? 'dark' : 'auto'));
  };

  const handleCreateFirstAdmin = (user: LocalUser) => {
    const assignedCode =
      user.codigo || generateNextUserCode(state.team, authUsers);
    const enrichedUser: LocalUser = { ...user, codigo: assignedCode };
    const updated = [...authUsers, enrichedUser];
    setAuthUsers(updated);
    saveAuthUsers(updated);
    setSessionUserKey(enrichedUser.user);
    setCurrentUser(enrichedUser);
    updateState((prev) => {
      const existsInTeam = prev.team.some(
        (m) => m.user.toLowerCase() === enrichedUser.user.toLowerCase(),
      );
      if (existsInTeam) return prev;
      return {
        ...prev,
        team: [
          ...prev.team,
          {
            id: enrichedUser.id,
            codigo: assignedCode,
            nome: enrichedUser.nome,
            docTipo: enrichedUser.docTipo || 'cpf',
            documento: enrichedUser.documento || '',
            user: enrichedUser.user,
            email: enrichedUser.email || '',
            telefone: enrichedUser.telefone || '',
            cargo: 'Auditor Master',
            papel: 'auditor',
            empresaId: SELF_OFFICE_CLIENT_ID,
            ativo: true,
            permissions: { ...resolveStaffPermissions('auditor') },
            ultimoAcesso: Date.now(),
            criadoEm: todayIso(),
          },
        ],
      };
    }, `Cadastrou Auditor Master inicial ${enrichedUser.nome} (${assignedCode})`);
    notify(`Bem-vindo, ${enrichedUser.nome} (${assignedCode})!`, true);
  };

  const handleSyncAuthUsers = (updater: (prev: LocalUser[]) => LocalUser[]) => {
    markLocalStateUserEdited();
    setAuthUsers((prev) => {
      const next = updater(prev);
      saveAuthUsers(next);
      return next;
    });
    setUserMutationVersion((v) => v + 1);
  };

  const handleRecordFailedLogin = (userId: string) => {
    const res = recordFailedLoginAttempt({
      authUsers,
      team: stateRef.current.team,
      userId,
    });
    saveAuthUsers(res.nextAuthUsers);
    setAuthUsers(res.nextAuthUsers);
    setState((prev) => {
      const next: AppState = {
        ...prev,
        team: res.nextTeam,
        audit: res.locked
          ? [
              {
                id: uid(),
                q: 'Sistema de Segurança',
                a: `Bloqueou usuário (${userId}) após 5 tentativas incorretas de login (desbloqueio exclusivo pelo Auditor Master)`,
                t: Date.now(),
              },
              ...prev.audit,
            ]
          : prev.audit,
      };
      saveAppState(next);
      return next;
    });
    setUserMutationVersion((v) => v + 1);
    return {
      lockedNow: res.locked,
      remainingAttempts: res.remainingAttempts,
      failedCount: res.attempts,
    };
  };

  const handleResetFailedLogin = (userId: string) => {
    const res = resetFailedLoginAttemptsOnSuccess({
      authUsers,
      team: stateRef.current.team,
      userId,
    });
    if (!res.changed) return;
    saveAuthUsers(res.nextAuthUsers);
    setAuthUsers(res.nextAuthUsers);
    setState((prev) => {
      const next: AppState = { ...prev, team: res.nextTeam };
      saveAppState(next);
      return next;
    });
  };

  const handleLoginSuccess = (user: LocalUser) => {
    const matched = stateRef.current.team.find(
      (m) => m.id === user.id || m.user.toLowerCase() === user.user.toLowerCase(),
    );
    if (user.ativo === false || matched?.ativo === false) {
      notify('Este usuário está desativado. Solicite reativação ao Auditor Master.');
      return;
    }
    if (user.firstAccessPending || user.mustChangePassword) {
      notify(
        'Finalize a confirmação de identidade e a criação da sua nova senha pessoal antes de acessar o portal.',
      );
      return;
    }

    const binding = resolveUserCompanyBinding(
      matched || user,
      stateRef.current.c,
      stateRef.current.config.prest.nome,
    );
    const resolvedRole: UserRole =
      user.user === 'demo' ? 'auditor' : matched?.papel || user.papel;
    const resolvedPerms = resolveStaffPermissions(
      resolvedRole,
      user.user === 'demo'
        ? user.permissions
        : matched?.permissions || user.permissions,
    );
    const resolvedModules = resolveUserAllowedModules(
      user.user === 'demo' ? null : matched || user,
      resolvedRole,
      resolvedPerms,
      false,
    );
    const targetView = resolvePostLoginMainView({
      role: resolvedRole,
      isOriginalMaster: resolvedRole === 'auditor',
      isCompanyRestricted: binding.isRestrictedToCompany,
      allowedModules: resolvedModules,
    });

    setSessionUserKey(user.user);
    setCurrentUser(user);
    setSimulatedSessionRole(null);
    setMainView(targetView);
    if (binding.isRestrictedToCompany) {
      setActiveClientId(binding.empresaId);
      setSelectedAreaClientId(binding.empresaId);
    } else {
      setActiveClientId('');
    }

    const actor = formatActorWithCode(user.nome, matched?.codigo || user.codigo);
    setState((prev) => ({
      ...prev,
      team: prev.team.map((m) =>
        m.id === matched?.id ? { ...m, ultimoAcesso: Date.now() } : m,
      ),
      audit: [
        ...prev.audit,
        {
          id: uid(),
          q: actor,
          a: `Iniciou sessão no sistema (${ROLE_SHORT_LABELS[matched?.papel || user.papel]})`,
          t: Date.now(),
          empresaId: binding.empresaId,
          empresaNome: binding.empresaNome,
        },
      ].slice(-300),
    }));
    notify(`Sessão iniciada como ${user.nome}.`, true);
  };

  const handleRegisterNewUserRequest = (
    req: PortalRequest,
  ): { ok: true; protocol: string } | { ok: false; error: string } => {
    markLocalStateUserEdited();
    setState((prev) => ({
      ...prev,
      portalRequests: [req, ...prev.portalRequests],
      audit: [
        ...prev.audit,
        {
          id: uid(),
          q: req.nome,
          a: `Solicitou cadastro de usuário (${req.loginDesejado || req.email}) para "${req.empresa}" — Protocolo ${req.protocolo || 'EXT'}`,
          t: Date.now(),
          empresaId: req.cli,
          empresaNome: req.empresa,
        },
      ].slice(-300),
    }));
    setUserMutationVersion((v) => v + 1);
    notify(
      `Cadastro recebido (${req.protocolo || 'EXT'}). Aguarde aprovação do Auditor Master.`,
      true,
    );
    return { ok: true, protocol: req.protocolo || 'EXT' };
  };

  const handleUpdatePortalRequest = (updatedReq: PortalRequest) => {
    markLocalStateUserEdited();
    setState((prev) => ({
      ...prev,
      portalRequests: prev.portalRequests.map((r) =>
        r.id === updatedReq.id ? updatedReq : r,
      ),
      audit: [
        ...prev.audit,
        {
          id: uid(),
          q: updatedReq.nome,
          a: `Reenviou dados complementares da solicitação ${updatedReq.protocolo || updatedReq.id} (retornou para Pendente de análise)`,
          t: Date.now(),
          empresaNome: updatedReq.empresaInformada || updatedReq.empresa,
        },
      ].slice(-300),
    }));
    setUserMutationVersion((v) => v + 1);
    notify(
      `Complementação da solicitação ${updatedReq.protocolo || ''} reenviada ao Auditor Master.`,
      true,
    );
  };

  const handleCompletePasswordReset = (
    userId: string,
    newPasswordHash: { salt: string; h: string },
    context: {
      source: 'recovery_channel' | 'forced_change' | 'first_access_onboarding';
      channel?: 'email' | 'phone' | 'sms' | 'master_assisted';
      verifiedAtIso?: string;
    },
  ) => {
    markLocalStateUserEdited();
    const nowIso = new Date().toISOString();
    let targetUser: LocalUser | undefined;
    setAuthUsers((prev) => {
      const next = prev.map((u) => {
        if (u.id !== userId) return u;
        targetUser = {
          ...u,
          salt: newPasswordHash.salt,
          h: newPasswordHash.h,
          mustChangePassword: false,
          firstAccessPending: false,
          firstAccessMasterToken: undefined,
          firstAccessMasterTokenExpiresAt: undefined,
          passwordChangedAtIso: nowIso,
          ...(context.source === 'first_access_onboarding'
            ? {
                firstAccessVerifiedAtIso: context.verifiedAtIso || nowIso,
                firstAccessChannel:
                  context.channel === 'sms'
                    ? 'sms'
                    : context.channel === 'master_assisted'
                      ? 'master_assisted'
                      : 'email',
              }
            : {}),
        };
        return targetUser;
      });
      saveAuthUsers(next);
      return next;
    });
    setUserMutationVersion((v) => v + 1);

    const matchedTeam = stateRef.current.team.find(
      (m) => m.id === userId || (targetUser && m.user.toLowerCase() === targetUser.user.toLowerCase()),
    );
    const actorName = matchedTeam?.nome || targetUser?.nome || 'Usuário';
    const actorCode = matchedTeam?.codigo || targetUser?.codigo;
    const binding = resolveUserCompanyBinding(
      matchedTeam || targetUser || { empresaId: undefined },
      stateRef.current.c,
      stateRef.current.config.prest.nome,
    );
    const actionText =
      context.source === 'first_access_onboarding'
        ? `Confirmou identidade no primeiro acesso via ${
            context.channel === 'sms' ? 'SMS' : 'e-mail'
          } e criou nova senha pessoal (senha inicial invalidada)`
        : context.source === 'forced_change'
          ? 'Definiu nova senha pessoal após revogação autorizada pelo Auditor Master'
          : `Redefiniu a própria senha via código enviado ao ${context.channel === 'phone' ? 'celular' : 'e-mail'} cadastrado`;

    setState((prev) => ({
      ...prev,
      audit: [
        ...prev.audit,
        {
          id: uid(),
          q: formatActorWithCode(actorName, actorCode),
          a: actionText,
          t: Date.now(),
          empresaId: binding.empresaId,
          empresaNome: binding.empresaNome,
        },
      ].slice(-300),
    }));
    notify('Senha atualizada com sucesso.', true);
  };

  const handleRequestPasswordRevocation = (
    payload: RevocationRequestSubmission,
  ): RevocationSubmissionOutcome => {
    const result = buildPasswordRevocationRequest({
      existingRequests: stateRef.current.passwordRevocationRequests || [],
      authUsers: authUsersRef.current,
      team: stateRef.current.team,
      clients: stateRef.current.c,
      officeName: stateRef.current.config.prest.nome || 'APEX Inteligência Empresarial',
      identifier: payload.identifier,
      motivo: payload.motivo,
      contatoRetorno: payload.contatoRetorno,
      canalTentado: payload.canalTentado,
    });

    if (!result.ok) {
      return { ok: false, error: result.error };
    }

    if (!result.reusedExisting) {
      markLocalStateUserEdited();
      setState((prev) => ({
        ...prev,
        passwordRevocationRequests: [
          ...(prev.passwordRevocationRequests || []),
          result.request,
        ],
        audit: [
          ...prev.audit,
          {
            id: uid(),
            q: formatActorWithCode(result.request.targetUserName, result.request.targetUserCode),
            a: `Solicitou revogação de senha ao Auditor Master (${result.request.protocolo})`,
            t: Date.now(),
            empresaId: result.request.empresaId,
            empresaNome: result.request.empresaNome,
          },
        ].slice(-300),
      }));
      setUserMutationVersion((v) => v + 1);
    }

    notify(
      result.reusedExisting
        ? `Solicitação ${result.request.protocolo} já está pendente de análise pelo Auditor Master.`
        : `Solicitação ${result.request.protocolo} enviada ao Auditor Master.`,
      true,
    );
    return {
      ok: true,
      request: result.request,
      reusedExisting: result.reusedExisting,
    };
  };

  const handleLogout = () => {
    if (currentUser && currentUser.user !== 'demo') {
      const matched = stateRef.current.team.find(
        (m) => m.id === currentUser.id || m.user.toLowerCase() === currentUser.user.toLowerCase(),
      );
      const binding = resolveUserCompanyBinding(
        matched || currentUser,
        stateRef.current.c,
        stateRef.current.config.prest.nome,
      );
      const actor = formatActorWithCode(currentUser.nome, matched?.codigo || currentUser.codigo);
      setState((prev) => ({
        ...prev,
        audit: [
          ...prev.audit,
          {
            id: uid(),
            q: actor,
            a: 'Encerrou sessão no sistema',
            t: Date.now(),
            empresaId: binding.empresaId,
            empresaNome: binding.empresaNome,
          },
        ].slice(-300),
      }));
    }
    setSessionUserKey(null);
    setCurrentUser(null);
    setSimulatedSessionRole(null);
    setSimulatingClientId(null);
  };

  const handleSwitchSessionRole = (role: UserRole | null) => {
    setSimulatedSessionRole(role);
    if (!role) {
      notify('Visualização restaurada para Auditor Master.', true);
      return;
    }
    const nextPerms = resolveStaffPermissions(role);
    const nextMods = resolveUserAllowedModules(null, role, nextPerms, true);
    const nextCtx = {
      effectiveRole: role,
      isOriginalMaster: true,
      allowedModules: nextMods,
      isCompanyRestricted: false,
    };
    if (!canUserAccessMainView(mainView, nextCtx)) {
      setMainView(getFirstAllowedMainView(nextCtx));
    }
    notify(`Simulando visualização do perfil ${ROLE_SHORT_LABELS[role]}.`, true);
  };

  const uploadPortalFilesForClient = async (
    targetClientId: string,
    reqId: string,
    files: FileList,
    docTypeId: string,
  ) => {
    const today = todayIso();
    const newUploads: ClientUploadItem[] = [];
    const uploadedPairs: Array<{ item: ClientUploadItem; file: File }> = [];
    for (let i = 0; i < files.length; i++) {
      const f = files[i];
      const aid = uid();
      const stored = await storeUploadedBlob(aid, f);
      const item: ClientUploadItem = {
        id: uid(),
        reqId,
        cli: targetClientId,
        n: f.name,
        aid,
        u: stored.url,
        t: stored.sizeBytes,
        dt: today,
        tp: docTypeId || 'outros',
      };
      newUploads.push(item);
      uploadedPairs.push({ item, file: f });
    }
    updateState(
      (prev) => ({
        ...prev,
        clientUploads: [...prev.clientUploads, ...newUploads],
      }),
      `Cliente enviou ${newUploads.length} arquivo(s) pelo portal`,
    );
    notify(`${newUploads.length} arquivo(s) enviado(s) para o escritório.`, true);

    for (const pair of uploadedPairs) {
      void syncFileToClientDrive({
        clientId: targetClientId,
        filename: pair.file.name,
        blob: pair.file,
        description: `Enviado pelo portal do cliente (${docTypeId || 'outros'})`,
        onSynced: (driveFile) => {
          updateState((prev) => ({
            ...prev,
            clientUploads: prev.clientUploads.map((up) =>
              up.id === pair.item.id
                ? { ...up, driveFileId: driveFile.id, driveWebViewLink: driveFile.webViewLink }
                : up,
            ),
          }));
        },
      });
    }
  };

  const handlePortalClientUpload = async (files: FileList, docTypeId: string) => {
    if (!simulatingClientId) return;
    await uploadPortalFilesForClient(simulatingClientId, 'portal-sim', files, docTypeId);
  };

  const handleDeletePortalUpload = async (uploadId: string) => {
    const target = state.clientUploads.find((u) => u.id === uploadId);
    const confirmed = await confirmDelete({
      entityKind: 'documento enviado',
      entityName: target?.n || 'arquivo selecionado',
    });
    if (!confirmed) return;
    if (target) await deleteStoredBlob(target.aid);
    updateState((prev) => ({
      ...prev,
      clientUploads: prev.clientUploads.filter((u) => u.id !== uploadId),
    }));
    notify('Envio removido.', true);
  };

  const handleDismissExternalPortal = () => {
    setExternalPortalQuery({ portalClientId: null, portalToken: null, portalEmpresaId: null });
    window.history.replaceState({}, '', window.location.pathname);
  };

  // External Client Portal Access Route (?portal=<clientId>&token=<token> or ?portal=cadastro&empresa=<clientId>)
  // Evaluated BEFORE staff login so approved clients or external user registrations open cleanly.
  if (externalPortalQuery.portalClientId) {
    const validation = validatePortalLinkAccess(
      state,
      externalPortalQuery.portalClientId,
      externalPortalQuery.portalToken,
      externalPortalQuery.portalEmpresaId,
    );

    if (validation.mode === 'register') {
      return (
        <>
          <PortalRegistrationScreen
            state={state}
            authUsers={authUsers}
            themeMode={themeMode}
            onCycleTheme={handleCycleTheme}
            onRegisterRequest={(req) => {
              updateState(
                (prev) => ({
                  ...prev,
                  portalRequests: [req, ...prev.portalRequests],
                }),
                `Nova Solicitação de Cadastro de Usuário – Portal do Cliente (${req.protocolo || req.id}: ${req.nome} / referência "${req.empresaInformada || req.empresa}")`,
                { empresaNome: req.empresaInformada || req.empresa },
              );
            }}
            onUpdateRequest={handleUpdatePortalRequest}
            onDismissToOffice={handleDismissExternalPortal}
            onNotify={notify}
          />
          {toast && (
            <div
              role="status"
              className={`fixed bottom-4 right-4 z-50 rounded-xl px-4 py-2.5 text-sm font-bold shadow-lg ${
                toast.isOk ? 'bg-[#0E7A4F] text-white' : 'bg-[#B03A2E] text-white'
              }`}
            >
              {toast.msg}
            </div>
          )}
        </>
      );
    }

    if (!validation.allowed || !validation.client) {
      return (
        <div className="min-h-screen bg-[#F4F6FA] dark:bg-[#0A1424] text-[#0B1F40] dark:text-[#F1F3F8] flex flex-col">
          <header className="border-b border-[#E0E4EC] dark:border-[#22314D] bg-white dark:bg-[#111F36] px-4 sm:px-6 py-3">
            <div className="mx-auto max-w-4xl flex items-center justify-between gap-3">
              <BrandLogo
                brand={state.config.prest.brand}
                className="h-9 w-9"
                subtitle="Área do Cliente"
              />
              <button
                type="button"
                onClick={handleCycleTheme}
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
            </div>
          </header>

          <main className="flex-1 flex items-center justify-center p-4">
            <div className="w-full max-w-md rounded-2xl border border-[#E0E4EC] dark:border-[#22314D] bg-white dark:bg-[#111F36] p-6 sm:p-8 text-center space-y-4 shadow-sm">
              <div className="flex justify-center">
                <BrandLogo
                  framed
                  brand={state.config.prest.brand}
                />
              </div>
              <h1 className="text-lg font-extrabold text-[#0B1F40] dark:text-[#F1F3F8]">
                Acesso aguardando liberação do Auditor Master
              </h1>
              <p className="text-sm text-[#4B5A73] dark:text-[#B3BFD3]">
                {validation.reason ||
                  'Este link não está liberado no momento. Solicite ao Auditor Master a aprovação e vínculo à empresa.'}
              </p>
              <div className="space-y-2 pt-1">
                <button
                  type="button"
                  onClick={() => {
                    window.history.replaceState({}, '', `${window.location.pathname}?portal=cadastro`);
                    setExternalPortalQuery({
                      portalClientId: 'cadastro',
                      portalToken: null,
                      portalEmpresaId: null,
                    });
                  }}
                  className="w-full rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-[#F1F3F9] dark:bg-[#17263F] px-4 py-2 text-sm font-bold hover:brightness-95 cursor-pointer"
                >
                  Cadastrar usuário externo / solicitar liberação
                </button>
                <button
                  type="button"
                  onClick={handleDismissExternalPortal}
                  className="w-full rounded-xl bg-[#0B1F40] dark:bg-[#D4A437] text-white dark:text-[#1A1305] px-4 py-2.5 text-sm font-bold hover:brightness-110 cursor-pointer"
                >
                  Ir para tela de login
                </button>
              </div>
            </div>
          </main>
        </div>
      );
    }

    const portalClient = validation.client;
    return (
      <div className="min-h-screen text-slate-900 dark:text-slate-100">
        <div className="h-[2.5px] w-full apex-header-accent" aria-hidden="true" />
        <header className="apex-topbar-navy border-b border-slate-200/90 dark:border-slate-800 px-4 sm:px-6 py-3 text-slate-900 dark:text-slate-100">
          <div className="mx-auto max-w-6xl flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-3 min-w-0">
              <BrandLogo
                brand={state.config.prest.brand}
                className="h-9 w-9"
                showText={false}
              />
              <div className="min-w-0">
                <div className="font-display text-sm font-extrabold tracking-tight text-slate-900 dark:text-white truncate">
                  {state.config.prest.nome || 'APEX Inteligência Empresarial'}
                </div>
                <div className="text-[11px] font-semibold text-teal-700 dark:text-teal-300 flex items-center gap-1.5">
                  <ShieldCheck className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                  <span>Portal do Cliente · {portalClient.nome}</span>
                </div>
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-2 shrink-0">
              <button
                type="button"
                data-testid="portal-header-register-user-btn"
                onClick={() => {
                  const token = portalClient.pt?.token || externalPortalQuery.portalToken || '';
                  const params = new URLSearchParams();
                  params.set('portal', 'cadastro');
                  params.set('empresa', portalClient.id);
                  if (token) params.set('token', token);
                  window.history.replaceState({}, '', `${window.location.pathname}?${params.toString()}`);
                  setExternalPortalQuery({
                    portalClientId: 'cadastro',
                    portalToken: token || null,
                    portalEmpresaId: portalClient.id,
                  });
                }}
                className="inline-flex items-center gap-1.5 rounded-xl border border-teal-500/40 bg-teal-50 dark:bg-teal-500/15 px-3 py-1.5 text-xs font-extrabold text-teal-800 dark:text-teal-200 hover:bg-teal-100 dark:hover:bg-teal-500/25 transition cursor-pointer whitespace-nowrap"
              >
                <Users className="h-3.5 w-3.5" />
                <span>Cadastrar usuário da empresa</span>
              </button>
              <button
                type="button"
                onClick={handleCycleTheme}
                aria-label="Alternar tema"
                className="p-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/80 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition cursor-pointer"
              >
                {themeMode === 'dark' ? (
                  <Moon className="h-4 w-4 text-teal-500 dark:text-teal-300" />
                ) : themeMode === 'light' ? (
                  <Sun className="h-4 w-4 text-amber-500" />
                ) : (
                  <SunMoon className="h-4 w-4 text-teal-600 dark:text-teal-300" />
                )}
              </button>
              <button
                type="button"
                onClick={handleDismissExternalPortal}
                className="rounded-xl apex-btn-gold px-3.5 py-1.5 text-xs font-extrabold cursor-pointer whitespace-nowrap"
              >
                Entrar com login e senha
              </button>
            </div>
          </div>
        </header>

        <main className="mx-auto max-w-6xl p-4 sm:p-6">
          <Suspense fallback={<LazyModuleFallback />}>
            <PortalPreview
              client={portalClient}
              state={isolatePortalAppState(state, portalClient.id)}
              onPreviewFile={setPreviewTarget}
              onUploadFiles={(files, docTypeId) =>
                uploadPortalFilesForClient(portalClient.id, 'portal-link', files, docTypeId)
              }
              onDeleteUpload={handleDeletePortalUpload}
              onUpdateState={(updater, auditAction) =>
                setState((prev) => {
                  const next = updater(prev);
                  if (!auditAction) return next;
                  return {
                    ...next,
                    audit: [
                      ...next.audit,
                      { id: uid(), q: `${portalClient.nome} (Portal)`, a: auditAction, t: Date.now() },
                    ].slice(-300),
                  };
                })
              }
              onNotify={notify}
            />
          </Suspense>
        </main>

        <FilePreviewModal
          target={previewTarget}
          state={isolatePortalAppState(state, portalClient.id)}
          onClose={() => setPreviewTarget(null)}
          onNotify={notify}
        />

        {toast && (
          <div
            role="status"
            className={`fixed bottom-4 right-4 z-50 rounded-xl px-4 py-2.5 text-sm font-bold shadow-lg ${
              toast.isOk ? 'bg-[#0E7A4F] text-white' : 'bg-[#B03A2E] text-white'
            }`}
          >
            {toast.msg}
          </div>
        )}
      </div>
    );
  }

  if (!currentUser) {
    return (
      <>
        <LoginScreen
          users={authUsers}
          team={state.team}
          clients={state.c}
          portalRequests={state.portalRequests}
          officeName={state.config.prest.nome}
          brand={state.config.prest.brand}
          themeMode={themeMode}
          onCycleTheme={handleCycleTheme}
          onCreateFirstAdmin={handleCreateFirstAdmin}
          onLoginSuccess={handleLoginSuccess}
          onRecordFailedLogin={handleRecordFailedLogin}
          onResetFailedLogin={handleResetFailedLogin}
          onCompletePasswordReset={handleCompletePasswordReset}
          onRequestPasswordRevocation={handleRequestPasswordRevocation}
          onRegisterNewUserRequest={handleRegisterNewUserRequest}
          onUpdatePortalRequest={handleUpdatePortalRequest}
          onImportInitialSnapshot={async (fileName, rawText) => {
            const parsed = parseVercelSnapshotOrBackup(rawText);
            if (!parsed.ok) {
              return { ok: false, message: parsed.error };
            }
            await applyFullDatabaseSnapshot(parsed, { sourceLabel: fileName });
            return {
              ok: true,
              message: `Base "${fileName}" importada com sucesso (${parsed.summary.clients} empresas, ${parsed.summary.receivablesCount} a receber, ${parsed.summary.payablesCount} a pagar). Entre com seu login e senha cadastrados.`,
            };
          }}
        />
        {toast && (
          <div
            role="status"
            className={`fixed bottom-4 right-4 z-50 rounded-xl px-4 py-2.5 text-sm font-bold shadow-lg ${
              toast.isOk ? 'bg-[#0E7A4F] text-white' : 'bg-[#B03A2E] text-white'
            }`}
          >
            {toast.msg}
          </div>
        )}
      </>
    );
  }

  const currentNormDoc = normalizeDocIdentifier(currentUser.documento, currentUser.docTipo);
  const matchedTeamMember = state.team.find(
    (m) =>
      m.id === currentUser.id ||
      m.user.toLowerCase() === currentUser.user.toLowerCase() ||
      (currentNormDoc &&
        m.documento &&
        normalizeDocIdentifier(m.documento, m.docTipo) === currentNormDoc),
  );
  const activeUserCode =
    matchedTeamMember?.codigo || currentUser.codigo || 'USR-0000';
  const activeActorLabel = formatActorWithCode(currentUser.nome, activeUserCode);
  const baseRole =
    currentUser.user === 'demo'
      ? 'auditor'
      : matchedTeamMember?.papel || currentUser.papel;
  const isOriginalMaster = baseRole === 'auditor';
  const effectiveRole: UserRole = simulatedSessionRole || baseRole;
  const effectivePerms = simulatedSessionRole
    ? resolveStaffPermissions(simulatedSessionRole)
    : resolveStaffPermissions(
        baseRole,
        currentUser.user === 'demo'
          ? currentUser.permissions
          : matchedTeamMember?.permissions || currentUser.permissions,
      );
  const userCompanyBinding = resolveUserCompanyBinding(
    currentUser.user === 'demo' ? null : matchedTeamMember || currentUser,
    state.c,
    state.config.prest.nome,
  );
  const isCompanyRestricted = !simulatedSessionRole && userCompanyBinding.isRestrictedToCompany;
  const effectiveActiveClientId = isCompanyRestricted
    ? userCompanyBinding.empresaId
    : activeClientId;
  const effectiveSelectedAreaClientId = isCompanyRestricted
    ? userCompanyBinding.empresaId
    : selectedAreaClientId;
  const isRealMaster = isOriginalMaster && !simulatedSessionRole && effectiveRole === 'auditor';
  const effectiveViewState = isCompanyRestricted
    ? scopeAppStateToClient(state, userCompanyBinding.empresaId, {
        viewerUserId: currentUser.id,
        canManageAllUsers: isRealMaster,
      })
    : state;
  const effectiveScopedState = isCompanyRestricted ? effectiveViewState : scopedState;
  const boundClientObj = isCompanyRestricted
    ? state.c.find((c) => c.id === userCompanyBinding.empresaId) || null
    : null;

  const activeSigningUserProfile: SigningUserProfile = {
    id: matchedTeamMember?.id || currentUser.id,
    nome: matchedTeamMember?.nome || currentUser.nome,
    user: matchedTeamMember?.user || currentUser.user,
    documento: matchedTeamMember?.documento || currentUser.documento,
    cargo: matchedTeamMember?.cargo || ROLE_SHORT_LABELS[effectiveRole],
    papel: effectiveRole,
    empresaId: matchedTeamMember?.empresaId || currentUser.empresaId,
    assinaturaManualUrl:
      matchedTeamMember?.assinaturaManualUrl || currentUser.assinaturaManualUrl,
    assinaturaManualNome:
      matchedTeamMember?.assinaturaManualNome || currentUser.assinaturaManualNome,
    assinaturaManualAtualizadaEm:
      matchedTeamMember?.assinaturaManualAtualizadaEm || currentUser.assinaturaManualAtualizadaEm,
  };

  const handleSaveOwnManualSignature: NonNullable<
    SigningUserContextValue['onSaveOwnManualSignature']
  > = ({ imageUrl, signerName, company }) => {
    const targetCompany =
      company ||
      (userCompanyBinding.empresaId
        ? state.c.find((c) => c.id === userCompanyBinding.empresaId) || null
        : null);
    const res = applyOwnManualSignatureUpdate({
      actorUserId: activeSigningUserProfile.id,
      actorRole: effectiveRole,
      isOriginalMaster,
      simulatedRole: simulatedSessionRole,
      isActorInternalOffice: !isCompanyRestricted,
      company: targetCompany,
      team: state.team,
      authUsers,
      imageUrl,
      signerName,
    });
    if (!res.ok) {
      return { ok: false, error: res.error };
    }
    setAuthUsers(res.nextAuthUsers);
    saveAuthUsers(res.nextAuthUsers);
    setCurrentUser((prev) => {
      if (!prev) return prev;
      const updatedAuth = res.nextAuthUsers.find((u) => u.id === prev.id);
      return updatedAuth
        ? {
            ...prev,
            assinaturaManualUrl: updatedAuth.assinaturaManualUrl,
            assinaturaManualNome: updatedAuth.assinaturaManualNome,
            assinaturaManualAtualizadaEm: updatedAuth.assinaturaManualAtualizadaEm,
          }
        : prev;
    });
    updateState(
      (prev) => ({
        ...prev,
        team: res.nextTeam,
      }),
      res.auditMessage,
      targetCompany
        ? { empresaId: targetCompany.id, empresaNome: targetCompany.nome }
        : undefined,
    );
    return { ok: true };
  };

  const handleRecordDocumentSigningAudit: NonNullable<
    SigningUserContextValue['onRecordDocumentSigningAudit']
  > = ({ documentLabel, signatureSource, signerName, companyId, companyName }) => {
    const msg = buildUserManualSignatureAuditMessage({
      action: 'document_signed',
      targetUserName: signerName || activeSigningUserProfile.nome,
      targetUserLogin:
        signatureSource === 'user' ? activeSigningUserProfile.user : undefined,
      companyName,
      documentLabel,
      signatureSource,
    });
    updateState(
      (prev) => prev,
      msg,
      companyId || companyName ? { empresaId: companyId, empresaNome: companyName } : undefined,
    );
  };

  const signingUserContextValue: SigningUserContextValue = {
    currentUser: activeSigningUserProfile,
    isInternalOfficeUser: !isCompanyRestricted,
    isRealMaster,
    onSaveOwnManualSignature: handleSaveOwnManualSignature,
    onRecordDocumentSigningAudit: handleRecordDocumentSigningAudit,
  };

  const allowedModules = resolveUserAllowedModules(
    currentUser.user === 'demo' ? null : matchedTeamMember || currentUser,
    effectiveRole,
    effectivePerms,
    Boolean(simulatedSessionRole),
  );
  const accessCtx = {
    effectiveRole,
    isOriginalMaster,
    allowedModules,
    isCompanyRestricted,
  };

  const canDelete = effectivePerms.excluir;
  const canManagePortal = !isCompanyRestricted && effectivePerms.gerenciarPortal;
  const canSeePainel = canUserAccessMainView('painel', accessCtx);
  const canSeeCrm = canUserAccessMainView('crm', accessCtx);
  const canSeeClients = canUserAccessMainView('gestao', accessCtx);
  const canSeeArea = canUserAccessMainView('area', accessCtx);
  const canSeeApoio = canUserAccessMainView('apoio', accessCtx);
  const canSeeRadar = canUserAccessMainView('inteligencia', accessCtx);
  const canSeeAgenda = canUserAccessMainView('agenda', accessCtx);
  const canSeeFinance = canUserAccessMainView('fin', accessCtx);
  const canSeeSuppliers = canUserAccessMainView('fornecedores', accessCtx);
  const canSeeReports = canUserAccessMainView('relat', accessCtx);
  const canSeeRh = canUserAccessMainView('pessoal', accessCtx);
  const canSeeAccounting = canUserAccessMainView('contabil', accessCtx);
  const canSeeFiscal = canUserAccessMainView('fiscal', accessCtx);
  const canSeeAccountingFiscal = canSeeAccounting || canSeeFiscal;
  const canSeeUsers = canUserAccessMainView('usuarios', accessCtx);
  const canSeeSettings = canUserAccessMainView('configuracoes', accessCtx);
  const effectiveMainView: MainView = canUserAccessMainView(mainView, accessCtx)
    ? mainView
    : getFirstAllowedMainView(accessCtx);

  const simulatedClient = simulatingClientId
    ? state.c.find((c) => c.id === simulatingClientId)
    : null;

  if (simulatedClient) {
    const simulatedPortalSigningCtx: SigningUserContextValue = {
      currentUser: activeSigningUserProfile,
      isInternalOfficeUser: false,
      isRealMaster: false,
      onSaveOwnManualSignature: handleSaveOwnManualSignature,
      onRecordDocumentSigningAudit: handleRecordDocumentSigningAudit,
    };
    return (
      <SigningUserProvider value={simulatedPortalSigningCtx}>
      <div className="min-h-screen text-slate-900 dark:text-slate-100">
        <div className="h-[2.5px] w-full apex-header-accent" aria-hidden="true" />
        <header className="apex-topbar-navy border-b border-slate-200/90 dark:border-slate-800 px-4 sm:px-6 py-3 text-slate-900 dark:text-slate-100">
          <div className="mx-auto max-w-6xl flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-3 min-w-0">
              <BrandLogo
                brand={state.config.prest.brand}
                className="h-9 w-9"
                showText={false}
              />
              <div className="min-w-0">
                <div className="font-display text-sm font-extrabold tracking-tight text-slate-900 dark:text-white truncate">
                  {state.config.prest.nome || 'APEX Inteligência Empresarial'}
                </div>
                <div className="text-[11px] font-semibold text-teal-700 dark:text-teal-300 flex items-center gap-1.5">
                  <ShieldCheck className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                  <span>Portal do Cliente · Visualização da Empresa</span>
                </div>
              </div>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={handleCycleTheme}
                aria-label="Alternar tema"
                className="p-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/80 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition cursor-pointer"
              >
                {themeMode === 'dark' ? (
                  <Moon className="h-4 w-4 text-teal-500 dark:text-teal-300" />
                ) : themeMode === 'light' ? (
                  <Sun className="h-4 w-4 text-amber-500" />
                ) : (
                  <SunMoon className="h-4 w-4 text-teal-600 dark:text-teal-300" />
                )}
              </button>
              <button
                type="button"
                onClick={() => setSimulatingClientId(null)}
                className="rounded-xl apex-btn-gold px-3.5 py-1.5 text-xs font-extrabold cursor-pointer whitespace-nowrap"
              >
                Voltar ao escritório
              </button>
            </div>
          </div>
        </header>

        <main className="mx-auto max-w-6xl p-4 sm:p-6">
          <Suspense fallback={<LazyModuleFallback />}>
            <PortalPreview
              client={simulatedClient}
              state={isolatePortalAppState(state, simulatedClient.id, {
                viewerUserId: currentUser.id,
                canManageAllUsers: false,
              })}
              actorName={activeActorLabel}
              onPreviewFile={setPreviewTarget}
              onUploadFiles={handlePortalClientUpload}
              onDeleteUpload={handleDeletePortalUpload}
              onUpdateState={updateState}
              onNotify={notify}
            />
          </Suspense>
        </main>

        <FilePreviewModal
          target={previewTarget}
          state={isolatePortalAppState(state, simulatedClient.id, {
            viewerUserId: currentUser.id,
            canManageAllUsers: false,
          })}
          onClose={() => setPreviewTarget(null)}
          onNotify={notify}
        />

        {toast && (
          <div
            role="status"
            className={`fixed bottom-4 right-4 z-50 rounded-xl px-4 py-2.5 text-sm font-bold shadow-lg ${
              toast.isOk ? 'bg-[#0E7A4F] text-white' : 'bg-[#B03A2E] text-white'
            }`}
          >
            {toast.msg}
          </div>
        )}
      </div>
      </SigningUserProvider>
    );
  }

  const navigate = (
    view: MainView,
    sub?: FinanceSubView,
    mgmtSub?: ManagementSubView,
    usersSub?: UsersSubView,
    extra?: {
      accountingSub?: AccountingSubView;
      fiscalSub?: FiscalSubView;
      pessoalSub?: PessoalSubView;
      settingsSub?: SettingsSubView;
      supportSub?: SupportSubView;
      areaSub?: ClientAreaSubView;
      apoioSub?: ApoioSubView;
    },
  ) => {
    if (view === 'fin' && sub === 'planos') {
      if (!canSeeClients) {
        notify('Acesso não autorizado a este módulo. Solicite liberação ao Auditor Master.');
        return;
      }
      const targetClientId =
        effectiveActiveClientId ||
        effectiveScopedState.c.find((c) => effectiveScopedState.m.some((m) => m.cli === c.id))?.id ||
        effectiveScopedState.c[0]?.id ||
        null;
      setMainView('gestao');
      setRequestedManagementTab('clientes');
      if (targetClientId && !isCompanyRestricted) {
        setActiveClientId(targetClientId);
        setSelectedAreaClientId(targetClientId);
        setRequestedClientFichaTab('planos_contratos');
        setRequestedContractClientId(targetClientId);
      } else if (targetClientId) {
        setRequestedClientFichaTab('planos_contratos');
        setRequestedContractClientId(targetClientId);
      }
      setFilterContractId(null);
      setMobileMenuOpen(false);
      setNotifOpen(false);
      return;
    }
    if (!canUserAccessMainView(view, accessCtx)) {
      notify('Acesso não autorizado a este módulo. Solicite liberação ao Auditor Master.');
      return;
    }
    setMainView(view);
    if (sub) setFinSub(sub);
    setRequestedManagementTab(view === 'gestao' ? (mgmtSub === 'planos' ? 'clientes' : mgmtSub) : undefined);
    setRequestedUsersSubTab(view === 'usuarios' ? usersSub : undefined);
    setRequestedAccountingSubTab(view === 'contabil' ? extra?.accountingSub : undefined);
    setRequestedFiscalSubTab(view === 'fiscal' ? extra?.fiscalSub : undefined);
    setRequestedPessoalSubTab(view === 'pessoal' || view === 'rh' ? extra?.pessoalSub : undefined);
    setRequestedSettingsSubTab(view === 'configuracoes' ? extra?.settingsSub : undefined);
    setRequestedSupportSubTab(view === 'suporte' ? extra?.supportSub : undefined);
    setRequestedApoioSubTab(view === 'apoio' ? extra?.apoioSub : undefined);
    if (view !== 'fin') setFilterContractId(null);
    setAreaRequestedSubTab(view === 'area' ? extra?.areaSub : undefined);
    setMobileMenuOpen(false);
    setNotifOpen(false);
  };

  const handleGlobalSearchSelect = (result: GlobalSearchResult) => {
    if (result.clientId && (result.targetView === 'area' || result.targetView === 'gestao')) {
      setSelectedAreaClientId(result.clientId);
    }
    if (result.targetView === 'fin' && result.targetFinSub === 'planos') {
      const targetCid =
        result.clientId ||
        (result.contractId ? state.m.find((m) => m.id === result.contractId)?.cli : undefined);
      if (targetCid) {
        setActiveClientId(targetCid);
        setSelectedAreaClientId(targetCid);
        setRequestedClientFichaTab('planos_contratos');
        setRequestedContractClientId(targetCid);
      }
      setFilterContractId(null);
      navigate('gestao', undefined, 'clientes');
      return;
    }
    if (result.targetView === 'fin' && result.contractId) {
      setFilterContractId(null);
    }
    if (result.targetView === 'usuarios') {
      setRequestedUsersSubTab('equipe');
    }
    navigate(result.targetView, result.targetFinSub);
  };

  const today = todayIso();
  const recurringAlerts = buildRecurringTaskAlerts(
    scopedState.recurringTasks || [],
    scopedState.c,
    today,
  );
  const dashboardTaxSummary = buildDashboardTaxAlerts(
    scopedState.config.taxDefaults,
    scopedState.taxReminders || [],
    scopedState.c,
    scopedState.d || [],
    today,
    scopedState.config.taxToleranceDays ?? DEFAULT_TAX_TOLERANCE_DAYS,
  );
  const taxAlerts = dashboardTaxSummary.alerts;
  const payableAlertDays = clampPayableAlertDays(scopedState.config.payableAlertDays);
  const receivableAlertDays = clampReceivableAlertDays(scopedState.config.receivableAlertDays);
  const dueSoonSummary = getDueSoonSummary(
    scopedState.l,
    today,
    receivableAlertDays,
    payableAlertDays,
  );
  const scheduledBackupDueWaitingDrive =
    !hasDriveToken && isScheduledBackupDue(state.config.scheduledBackup, new Date());
  const totalAlertCount =
    recurringAlerts.length +
    taxAlerts.length +
    dueSoonSummary.items.length +
    (scheduledBackupDueWaitingDrive ? 1 : 0);

  const pendingReqCount = scopedState.portalRequests.filter((r) => r.status === 'pendente').length;
  const pendingHrCount = (scopedState.hrRequests || []).filter(
    (r) => r.status === 'pendente' || r.status === 'em_analise',
  ).length;
  const openTicketsCount = (scopedState.supportTickets || []).filter(
    (t) => t.status !== 'resolvido',
  ).length;
  const CRM_SUB_TITLES: Record<CrmApexSubView, string> = {
    painel: 'CRM APEX · Visão Geral',
    monitoramento_whatsapp: 'CRM APEX · Visão Geral',
    performance_whatsapp: 'CRM APEX · Performance WhatsApp',
    conversas: 'CRM APEX · Conversas',
    kanban: 'CRM APEX · Funil (Kanban)',
    disparos_agendados: 'CRM APEX · Disparos',
    contatos: 'CRM APEX · Contatos',
    importacao_sync: 'CRM APEX · Contatos',
    fluxos: 'CRM APEX · Automação & IA',
    auto_responder: 'CRM APEX · Automação & IA',
    agentes_ia: 'CRM APEX · Automação & IA',
    instrucoes_ia: 'CRM APEX · Automação & IA',
    performance_ia: 'CRM APEX · Visão Geral',
    historico_ia: 'CRM APEX · Visão Geral',
    whatsapp: 'CRM APEX · Configurações',
    configuracoes_crm: 'CRM APEX · Configurações',
  };
  const activeCrmHubId = resolveCrmHubRoute(crmSubView).hubId;
  const crmUnreadCount = (state.crmApex?.conversations || []).filter(
    (c) => (c.unreadCount || 0) > 0,
  ).length;
  const todayAgendaCount = (normalizeCrmApexState(state.crmApex).appointments || []).filter(
    (a) => a.dateIso === todayIso() && a.status !== 'cancelado' && a.status !== 'concluido',
  ).length;

  const handleOpenClientInCrm = (clientId: string) => {
    const targetClient = state.c.find((c) => c.id === clientId);
    if (!targetClient) {
      setCrmSubView('conversas');
      setCrmMenuOpen(true);
      navigate('crm');
      window.scrollTo({ top: 0, behavior: 'auto' });
      return;
    }

    const preEnsured = ensureErpClientInCrm(normalizeCrmApexState(state.crmApex), targetClient);
    updateState((prev) => {
      const normalizedCrm = normalizeCrmApexState(prev.crmApex);
      const ensured = ensureErpClientInCrm(normalizedCrm, targetClient);
      return {
        ...prev,
        crmApex: ensured.nextState,
      };
    });

    if (preEnsured.conversationId) {
      setCrmExternalConvId(preEnsured.conversationId);
    }
    setCrmSubView('conversas');
    setCrmMenuOpen(true);
    navigate('crm');
    window.scrollTo({ top: 0, behavior: 'auto' });
    notify(`Atendimento de ${targetClient.nome} aberto no CRM APEX.`, true);
  };

  const pageTitle =
    effectiveMainView === 'fin'
      ? FIN_SUB_TITLES[finSub]
      : effectiveMainView === 'crm'
        ? CRM_SUB_TITLES[crmSubView]
        : VIEW_TITLES[effectiveMainView];

  const isPessoalActive = effectiveMainView === 'pessoal' || effectiveMainView === 'rh';

  const navItemClass = (active: boolean) =>
    `w-full flex items-center gap-2 rounded-lg px-2.5 py-1.5 text-[13px] font-semibold leading-snug transition cursor-pointer ${
      active
        ? 'apex-nav-active'
        : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-white/8 hover:text-slate-900 dark:hover:text-white border border-transparent'
    }`;

  const navRowClass = (active: boolean) =>
    `w-full flex items-center justify-between gap-2 rounded-lg px-2.5 py-1.5 text-[13px] font-semibold leading-snug transition cursor-pointer ${
      active
        ? 'apex-nav-active'
        : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-white/8 hover:text-slate-900 dark:hover:text-white border border-transparent'
    }`;

  const navContent = (
    <nav className="space-y-2.5" aria-label="Navegação principal">
      {/* 1. ADMINISTRE */}
      {(canSeePainel ||
        canSeeCrm ||
        canSeeClients ||
        canSeeArea ||
        canSeeApoio ||
        canSeeRadar ||
        canSeeAgenda ||
        canSeeUsers) && (
        <div className="space-y-0.5">
          <div className="px-2.5 pb-0.5 text-[10px] font-extrabold uppercase tracking-widest text-teal-700 dark:text-teal-400">
            Administre
          </div>
          {canSeePainel && (
            <button
              type="button"
              onClick={() => navigate('painel')}
              className={navItemClass(effectiveMainView === 'painel')}
            >
              <LayoutDashboard className="h-3.5 w-3.5 shrink-0" />
              <span className="truncate">Painel Geral</span>
            </button>
          )}

          {canSeeCrm && (
            <div className="space-y-0.5">
              <button
                type="button"
                onClick={() => {
                  if (effectiveMainView !== 'crm') {
                    setCrmMenuOpen(true);
                    navigate('crm');
                  } else {
                    setCrmMenuOpen((open) => !open);
                  }
                }}
                aria-expanded={crmMenuOpen}
                data-testid="sidebar-nav-crm-apex"
                className={navRowClass(effectiveMainView === 'crm')}
              >
                <span className="flex items-center gap-2 min-w-0">
                  <MessageSquare className="h-3.5 w-3.5 shrink-0 text-teal-600 dark:text-teal-400" />
                  <span className="truncate">CRM APEX</span>
                </span>
                {crmMenuOpen ? (
                  <ChevronDown className="h-3.5 w-3.5 shrink-0 opacity-75" />
                ) : (
                  <ChevronRight className="h-3.5 w-3.5 shrink-0 opacity-75" />
                )}
              </button>

              {crmMenuOpen && (
                <div
                  className="ml-3 pl-2.5 border-l border-slate-200 dark:border-slate-700/80 space-y-0.5 py-0.5"
                  data-testid="sidebar-crm-dropdown"
                >
                  {(
                    [
                      { id: 'painel', label: 'Visão Geral', icon: Activity },
                      { id: 'performance_whatsapp', label: 'Performance WhatsApp', icon: BarChart3 },
                      { id: 'conversas', label: 'Conversas', icon: MessageSquare },
                      { id: 'kanban', label: 'Funil (Kanban)', icon: KanbanSquare },
                      { id: 'disparos_agendados', label: 'Disparos', icon: CalendarClock },
                      { id: 'contatos', label: 'Contatos', icon: Contact2 },
                      { id: 'auto_responder', label: 'Automação & IA', icon: Zap },
                      { id: 'configuracoes_crm', label: 'Configurações', icon: Settings },
                    ] as const
                  ).map((item) => {
                    const SubIcon = item.icon;
                    const active =
                      effectiveMainView === 'crm' &&
                      (item.id === 'performance_whatsapp'
                        ? crmSubView === 'performance_whatsapp'
                        : item.id === 'painel'
                          ? activeCrmHubId === 'painel' && crmSubView !== 'performance_whatsapp'
                          : activeCrmHubId === item.id);
                    return (
                      <button
                        key={item.id}
                        type="button"
                        onClick={() => {
                          setCrmSubView(item.id);
                          navigate('crm');
                        }}
                        data-testid={`crm-nav-${item.id}`}
                        className={`w-full flex items-center justify-between gap-2 rounded-md px-2 py-1 text-[12px] font-semibold transition cursor-pointer ${
                          active
                            ? 'bg-teal-50 dark:bg-teal-500/18 text-teal-800 dark:text-teal-300 font-bold'
                            : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-white/8 hover:text-slate-900 dark:hover:text-white'
                        }`}
                      >
                        <span className="flex items-center gap-2 min-w-0">
                          <SubIcon className="h-3.5 w-3.5 shrink-0" />
                          <span className="truncate">{item.label}</span>
                        </span>
                        {item.id === 'conversas' && crmUnreadCount > 0 && (
                          <span className="text-[11px] font-mono-num tabular-nums font-extrabold text-teal-700 dark:text-teal-300 shrink-0">
                            {crmUnreadCount}
                          </span>
                        )}
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
          )}

          {canSeeClients && (
            <button
              type="button"
              onClick={() => navigate('gestao')}
              className={navRowClass(effectiveMainView === 'gestao')}
            >
              <span className="flex items-center gap-2 min-w-0">
                <Building2 className="h-3.5 w-3.5 shrink-0" />
                <span className="truncate">Clientes</span>
              </span>
              {pendingReqCount > 0 && (
                <span className="text-[11px] font-mono-num font-extrabold text-amber-600 dark:text-amber-300 shrink-0">
                  {pendingReqCount}
                </span>
              )}
            </button>
          )}

          {canSeeArea && (
            <button
              type="button"
              onClick={() => navigate('area')}
              className={navItemClass(effectiveMainView === 'area')}
            >
              <FolderOpen className="h-3.5 w-3.5 shrink-0" />
              <span className="truncate">Área do Cliente</span>
            </button>
          )}

          {canSeeApoio && (
            <button
              type="button"
              onClick={() => navigate('apoio')}
              className={navItemClass(effectiveMainView === 'apoio')}
            >
              <Layers className="h-3.5 w-3.5 shrink-0" />
              <span className="truncate">Central de Soluções</span>
            </button>
          )}

          {canSeeRadar && (
            <button
              type="button"
              onClick={() => navigate('inteligencia')}
              className={navItemClass(effectiveMainView === 'inteligencia')}
            >
              <Newspaper className="h-3.5 w-3.5 shrink-0" />
              <span className="truncate text-left">RADAR</span>
            </button>
          )}

          {canSeeAgenda && (
            <button
              type="button"
              data-testid="sidebar-nav-agenda"
              onClick={() => navigate('agenda')}
              className={navRowClass(effectiveMainView === 'agenda')}
            >
              <span className="flex items-center gap-2 min-w-0">
                <CalendarDays className="h-3.5 w-3.5 shrink-0" />
                <span className="truncate text-left">Agendamentos</span>
              </span>
              {todayAgendaCount > 0 && (
                <span className="text-[11px] font-mono-num tabular-nums font-extrabold text-teal-700 dark:text-teal-300 shrink-0">
                  {todayAgendaCount}
                </span>
              )}
            </button>
          )}

          {canSeeUsers && (
            <button
              type="button"
              data-testid="sidebar-nav-usuarios"
              onClick={() => navigate('usuarios')}
              className={navItemClass(effectiveMainView === 'usuarios')}
            >
              <Users className="h-3.5 w-3.5 shrink-0" />
              <span className="truncate flex-1 text-left">Equipe e Auditoria</span>
              {isOriginalMaster &&
                !simulatedSessionRole &&
                countPendingRevocationRequests(state.passwordRevocationRequests) +
                  countPendingExternalUserRequests(state.portalRequests) >
                  0 && (
                  <span
                    title="Solicitações pendentes do Auditor Master (liberações externas e revogações)"
                    className="text-[11px] font-mono-num tabular-nums font-extrabold text-amber-600 dark:text-amber-300 shrink-0"
                  >
                    {countPendingRevocationRequests(state.passwordRevocationRequests) +
                      countPendingExternalUserRequests(state.portalRequests)}
                  </span>
                )}
            </button>
          )}
        </div>
      )}

      {/* 2. FINANCEIRO */}
      {(canSeeFinance || canSeeSuppliers || canSeeReports) && (
        <div className="space-y-0.5">
          <div className="px-2.5 pb-0.5 flex items-center gap-1.5 text-[10px] font-extrabold uppercase tracking-widest text-teal-700 dark:text-teal-400">
            <Wallet className="h-3 w-3" />
            <span>Financeiro</span>
          </div>
          {canSeeFinance &&
            (
              [
                ['receber', 'Contas a Receber'],
                ['pagar', 'Contas a Pagar'],
                ...(!isCompanyRestricted
                  ? ([['conciliacao', 'Empresas & Conciliação']] as const)
                  : []),
              ] as const
            ).map(([id, label]) => {
              const active = effectiveMainView === 'fin' && finSub === id;
              return (
                <button
                  key={id}
                  type="button"
                  onClick={() => navigate('fin', id)}
                  className={navRowClass(active)}
                >
                  <span className="truncate">{label}</span>
                  {active && <ChevronRight className="h-3.5 w-3.5 opacity-85 shrink-0" />}
                </button>
              );
            })}

          {canSeeSuppliers && (
            <button
              type="button"
              data-testid="sidebar-nav-fornecedores"
              onClick={() => navigate('fornecedores')}
              className={navRowClass(effectiveMainView === 'fornecedores')}
            >
              <span className="flex items-center gap-2 min-w-0">
                <Truck className="h-3.5 w-3.5 shrink-0" />
                <span className="truncate">Fornecedores</span>
              </span>
              {(effectiveViewState.suppliers || []).length > 0 && (
                <span className="text-[11px] font-mono-num tabular-nums font-bold opacity-80 shrink-0">
                  {(effectiveViewState.suppliers || []).length}
                </span>
              )}
            </button>
          )}

          {canSeeReports && (
            <button
              type="button"
              onClick={() => navigate('relat')}
              className={navItemClass(effectiveMainView === 'relat')}
            >
              <BarChart3 className="h-3.5 w-3.5 shrink-0" />
              <span className="truncate">Relatórios Gerenciais</span>
            </button>
          )}
        </div>
      )}

      {/* 3. PESSOAL */}
      {canSeeRh && (
        <div className="space-y-0.5">
          <div className="px-2.5 pb-0.5 text-[10px] font-extrabold uppercase tracking-widest text-teal-700 dark:text-teal-400">
            Pessoal
          </div>
          <button
            type="button"
            onClick={() => navigate('pessoal')}
            className={navRowClass(isPessoalActive)}
          >
            <span className="flex items-center gap-2 min-w-0">
              <Briefcase className="h-3.5 w-3.5 shrink-0" />
              <span className="truncate">Departamento Pessoal</span>
            </span>
            {pendingHrCount > 0 && (
              <span className="text-[11px] font-mono-num font-extrabold text-teal-600 dark:text-teal-300 shrink-0">
                {pendingHrCount}
              </span>
            )}
          </button>
        </div>
      )}

      {/* 4. CONTÁBIL & 5. FISCAL */}
      {canSeeAccountingFiscal && (
        <div className="space-y-0.5">
          <div className="px-2.5 pb-0.5 text-[10px] font-extrabold uppercase tracking-widest text-teal-700 dark:text-teal-400">
            Contábil &amp; Fiscal
          </div>
          {canSeeAccounting && (
            <button
              type="button"
              onClick={() => navigate('contabil')}
              className={navItemClass(effectiveMainView === 'contabil')}
            >
              <Calculator className="h-3.5 w-3.5 shrink-0" />
              <span className="truncate">Contábil</span>
            </button>
          )}
          {canSeeFiscal && (
            <button
              type="button"
              onClick={() => navigate('fiscal')}
              className={navItemClass(effectiveMainView === 'fiscal')}
            >
              <FileCode2 className="h-3.5 w-3.5 shrink-0" />
              <span className="truncate">Fiscal (XML e Guias)</span>
            </button>
          )}
        </div>
      )}

      {/* 6. CONFIGURAÇÕES & 7. SUPORTE */}
      <div className="space-y-0.5 pt-2 border-t border-slate-200 dark:border-slate-800">
        <div className="px-2.5 pb-0.5 text-[10px] font-extrabold uppercase tracking-widest text-teal-700 dark:text-teal-400">
          Sistema
        </div>
        {canSeeSettings && (
          <button
            type="button"
            onClick={() => navigate('configuracoes')}
            className={navItemClass(mainView === 'configuracoes')}
          >
            <Settings className="h-3.5 w-3.5 shrink-0" />
            <span className="truncate">Configurações</span>
          </button>
        )}
        <button
          type="button"
          data-testid="sidebar-nav-fale-conosco"
          onClick={() => navigate('suporte')}
          className={navRowClass(mainView === 'suporte')}
        >
          <span className="flex items-center gap-2 min-w-0">
            <LifeBuoy className="h-3.5 w-3.5 shrink-0" />
            <span className="truncate">Fale Conosco</span>
          </span>
          {openTicketsCount > 0 && (
            <span className="text-[11px] font-mono-num font-extrabold text-amber-600 dark:text-amber-300 shrink-0">
              {openTicketsCount}
            </span>
          )}
        </button>
      </div>
    </nav>
  );

  return (
    <SigningUserProvider value={signingUserContextValue}>
    <div className="min-h-screen text-slate-900 dark:text-slate-100 flex flex-col md:flex-row">
      {/* Desktop Sidebar */}
      <aside className="hidden md:flex md:w-[256px] md:flex-col md:shrink-0 border-r border-slate-200 dark:border-slate-800 apex-sidebar-gradient text-slate-800 dark:text-slate-100 p-3.5 justify-between">
        <div className="space-y-3 overflow-y-auto pr-0.5">
          <div className="space-y-1.5">
            <BrandLogo framed brand={state.config.prest.brand} />
            <p className="px-1 text-[11px] font-medium leading-snug text-slate-500 dark:text-slate-400">
              Decisões seguras começam na organização contábil.
            </p>
          </div>
          {navContent}
        </div>

        <div className="pt-3 border-t border-slate-200 dark:border-slate-800 space-y-2">
          <div className="rounded-xl border border-teal-200/80 dark:border-teal-500/25 bg-teal-50/70 dark:bg-teal-950/30 px-2.5 py-2">
            <div className="flex items-center gap-2">
              <ShieldCheck className="h-3.5 w-3.5 text-teal-600 dark:text-teal-400 shrink-0" aria-hidden="true" />
              <span className="text-xs font-extrabold text-teal-900 dark:text-teal-200">
                Juntos pelo seu crescimento
              </span>
            </div>
            <p className="mt-0.5 text-[11px] text-slate-600 dark:text-slate-400">
              Confiança, segurança e credibilidade em cada entrega.
            </p>
          </div>

          <button
            type="button"
            onClick={() =>
              setDriveModal({
                open: true,
                clientId: mainView === 'area' ? selectedAreaClientId || null : null,
              })
            }
            className={`w-full inline-flex items-center justify-between gap-2 rounded-xl border px-3 py-1.5 text-xs font-bold transition cursor-pointer ${
              hasDriveToken
                ? 'border-teal-300 dark:border-teal-500/40 bg-teal-50 dark:bg-teal-500/15 text-teal-800 dark:text-teal-200 hover:bg-teal-100 dark:hover:bg-teal-500/25'
                : 'border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/70 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800'
            }`}
          >
            <span className="inline-flex items-center gap-1.5 truncate">
              <HardDrive className="h-3.5 w-3.5 shrink-0" />
              Google Drive
            </span>
            <span className="text-[10px] font-extrabold shrink-0">
              {hasDriveToken ? 'Ativo' : driveUser ? 'Reconectar' : 'Conectar'}
            </span>
          </button>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={handleCycleTheme}
              title={`Tema: ${themeMode}`}
              data-testid="sidebar-theme-toggle"
              className="flex-1 inline-flex items-center justify-center gap-1.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/70 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 py-1.5 text-xs font-bold transition cursor-pointer"
            >
              {themeMode === 'dark' ? (
                <Moon className="h-3.5 w-3.5 text-teal-400" />
              ) : themeMode === 'light' ? (
                <Sun className="h-3.5 w-3.5 text-amber-500" />
              ) : (
                <SunMoon className="h-3.5 w-3.5 text-teal-600 dark:text-teal-400" />
              )}
              <span>{themeMode === 'auto' ? 'Auto' : themeMode === 'dark' ? 'Escuro' : 'Claro'}</span>
            </button>
            <button
              type="button"
              onClick={handleLogout}
              title="Sair"
              className="inline-flex items-center justify-center gap-1 rounded-xl border border-rose-200 dark:border-rose-500/30 bg-rose-50 dark:bg-rose-500/10 px-3 py-1.5 text-xs font-bold text-rose-700 dark:text-rose-300 hover:bg-rose-100 dark:hover:bg-rose-500/20 transition cursor-pointer"
            >
              <LogOut className="h-3.5 w-3.5" />
              <span>Sair</span>
            </button>
          </div>
        </div>
      </aside>

      {/* Main Content Area */}
      <div className="flex-1 min-w-0 flex flex-col">
        {/* Subtle Brand Top Accent Line */}
        <div className="h-[2.5px] w-full apex-header-accent shrink-0" aria-hidden="true" />
        <header className="apex-topbar-navy border-b border-slate-200 dark:border-slate-800 px-4 sm:px-6 py-2.5 flex flex-wrap items-center justify-between gap-3 text-slate-900 dark:text-slate-100">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileMenuOpen((v) => !v)}
              aria-label="Abrir menu"
              className="md:hidden p-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-700 dark:text-slate-100 cursor-pointer"
            >
              {mobileMenuOpen ? <X className="h-4 w-4" /> : <Menu className="h-4 w-4" />}
            </button>
            <div className="md:hidden">
              <BrandLogo brand={state.config.prest.brand} className="h-9 w-9" showText={false} />
            </div>
            <h1 className="font-display text-base sm:text-lg font-extrabold tracking-tight text-slate-900 dark:text-white truncate">
              {pageTitle}
            </h1>
          </div>

          <div className="flex items-center gap-2.5 flex-1 justify-end min-w-[200px]">
            {isCompanyRestricted ? (
              <div
                data-testid="header-locked-company"
                className="hidden sm:inline-flex items-center gap-1.5 max-w-[260px] rounded-xl border border-teal-400/70 dark:border-teal-500/50 bg-teal-50 dark:bg-teal-950/40 px-2.5 py-1.5 text-xs font-bold text-teal-800 dark:text-teal-200 truncate"
                title={`Acesso restrito à empresa ${userCompanyBinding.empresaNome}`}
              >
                <Building2 className="h-3.5 w-3.5 shrink-0" />
                <span className="truncate">{userCompanyBinding.empresaNome}</span>
              </div>
            ) : (
              state.c.length > 0 &&
              effectiveMainView !== 'painel' &&
              effectiveMainView !== 'area' &&
              effectiveMainView !== 'contabil' &&
              effectiveMainView !== 'fiscal' &&
              effectiveMainView !== 'crm' &&
              effectiveMainView !== 'inteligencia' &&
              effectiveMainView !== 'usuarios' && (
                <select
                  aria-label="Seletor rápido de empresa ativa"
                  value={activeClientId}
                  onChange={(e) => {
                    const cid = e.target.value;
                    setActiveClientId(cid);
                    if (cid) setSelectedAreaClientId(cid);
                  }}
                  className={`hidden sm:block max-w-[250px] truncate rounded-xl border px-2.5 py-1.5 text-xs font-bold focus:border-teal-500 transition ${
                    activeClientId
                      ? 'border-teal-400 dark:border-teal-500/60 bg-teal-50 dark:bg-teal-950/40 text-teal-800 dark:text-teal-200'
                      : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200'
                  }`}
                >
                  <option value="">
                    {effectiveMainView === 'fin' && (finSub === 'receber' || finSub === 'pagar')
                      ? 'Selecionar empresa individual...'
                      : `Empresa ativa: Todas (${state.c.length})`}
                  </option>
                  {state.c.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.codigo ? `${c.codigo} · ` : ''}
                      {c.nome} ({TAX_REGIME_SHORT_LABELS[c.regime || 'simples_nacional']})
                    </option>
                  ))}
                </select>
              )
            )}
            <GlobalSearchBar
              state={effectiveScopedState}
              variant="default"
              activeClientId={effectiveActiveClientId}
              activeClientName={boundClientObj?.nome || activeClientObj?.nome}
              onClearActiveClient={() => {
                if (!isCompanyRestricted) setActiveClientId('');
              }}
              onSelectResult={handleGlobalSearchSelect}
            />

            {/* Direct Light / Dark Theme Segmented Toggle */}
            <div
              role="group"
              aria-label="Escolher tema claro ou escuro"
              className="hidden sm:inline-flex items-center rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-100 dark:bg-slate-800/80 p-0.5 shrink-0"
            >
              <button
                type="button"
                onClick={() => setThemeMode('light')}
                data-testid="header-theme-light"
                aria-pressed={themeMode === 'light'}
                className={`inline-flex items-center gap-1 rounded-lg px-2 py-1 text-[11px] font-bold transition cursor-pointer ${
                  themeMode === 'light'
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                <Sun className="h-3.5 w-3.5 text-amber-500" aria-hidden="true" />
                <span>Claro</span>
              </button>
              <button
                type="button"
                onClick={() => setThemeMode('dark')}
                data-testid="header-theme-dark"
                aria-pressed={themeMode === 'dark'}
                className={`inline-flex items-center gap-1 rounded-lg px-2 py-1 text-[11px] font-bold transition cursor-pointer ${
                  themeMode === 'dark'
                    ? 'bg-slate-900 text-teal-300 shadow-xs'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                <Moon className="h-3.5 w-3.5 text-teal-500 dark:text-teal-400" aria-hidden="true" />
                <span>Escuro</span>
              </button>
            </div>

            {/* Notification Bell Popover */}
            <div className="relative shrink-0" ref={notifRef}>
              <button
                type="button"
                onClick={() => setNotifOpen((v) => !v)}
                aria-label="Notificações e lembretes"
                aria-expanded={notifOpen}
                className="relative inline-flex items-center justify-center gap-1 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/80 px-2.5 py-2 text-xs font-bold text-slate-700 dark:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-800 transition cursor-pointer"
              >
                <Bell className="h-4 w-4 text-teal-600 dark:text-teal-400" />
                {totalAlertCount > 0 && (
                  <span className="font-mono-num text-[11px] font-extrabold text-rose-600 dark:text-rose-400">
                    {totalAlertCount}
                  </span>
                )}
              </button>

              {notifOpen && (
                <div className="absolute right-0 mt-2 w-80 sm:w-96 max-h-[75vh] overflow-y-auto rounded-2xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#111A2E] text-slate-900 dark:text-slate-100 shadow-2xl z-50 p-3.5 space-y-3 text-left">
                  <div className="flex items-center justify-between border-b border-[#E0E4EC] dark:border-[#22314D] pb-2">
                    <div>
                      <div className="text-xs font-extrabold uppercase tracking-wider text-[#0B1F40] dark:text-[#F1F3F8]">
                        Central de lembretes
                      </div>
                      <div className="text-[11px] text-[#4B5A73] dark:text-[#B3BFD3]">
                        {totalAlertCount} alerta(s) ativo(s) hoje
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => setNotifOpen(false)}
                      aria-label="Fechar notificações"
                      className="p-1 rounded-lg hover:bg-[#F1F3F9] dark:hover:bg-[#17263F] cursor-pointer"
                    >
                      <X className="h-3.5 w-3.5" />
                    </button>
                  </div>

                  <BrowserPushNotificationsPanel
                    permission={pushPermission}
                    swReady={swReady}
                    prefs={pushPrefs}
                    history={pushHistory}
                    statusMessage={pushStatusMessage}
                    onToggleEnable={() => {
                      void handleToggleBrowserPush();
                    }}
                    onUpdatePrefs={handleUpdateBrowserPushPrefs}
                    onSendTest={() => {
                      void handleSendTestBrowserPush('test');
                    }}
                    onClearHistory={handleClearPushHistory}
                    onOpenPreferences={
                      canSeeSettings
                        ? () => {
                            setNotifOpen(false);
                            navigate('configuracoes', undefined, undefined, undefined, {
                              settingsSub: 'notificacoes',
                            });
                          }
                        : undefined
                    }
                    onNavigateTarget={(target: BrowserPushTargetView) => {
                      setNotifOpen(false);
                      if (target === 'crm_fluxos') {
                        setCrmSubView('fluxos');
                        setCrmMenuOpen(true);
                        navigate('crm');
                      } else if (target === 'financeiro_fluxo') {
                        navigate('fin');
                      } else if (target === 'contabil_processos') {
                        navigate('contabil');
                      } else {
                        navigate('painel');
                      }
                    }}
                  />

                  {totalAlertCount === 0 ? (
                    <div className="py-5 text-center text-xs text-[#4B5A73] dark:text-[#B3BFD3]">
                      Nenhum lembrete crítico pendente no momento.
                    </div>
                  ) : (
                    <div className="space-y-3 text-xs">
                      {recurringAlerts.length > 0 && (
                        <div className="space-y-1.5">
                          <div className="flex items-center gap-1.5 text-[11px] font-extrabold uppercase tracking-wider text-[#8C6A12] dark:text-[#D4A437]">
                            <CalendarClock className="h-3.5 w-3.5" />
                            Tarefas recorrentes ({recurringAlerts.length})
                          </div>
                          {recurringAlerts.slice(0, 5).map(({ task, clientName, evaluation }) => (
                            <button
                              key={task.id}
                              type="button"
                              onClick={() => navigate('gestao', undefined, 'tarefas')}
                              className="w-full text-left rounded-xl border border-[#E0E4EC] dark:border-[#22314D] p-2 hover:bg-[#F1F3F9] dark:hover:bg-[#17263F] cursor-pointer"
                            >
                              <div className="font-bold text-[#0B1F40] dark:text-[#F1F3F8]">
                                {task.titulo}
                              </div>
                              <div className="text-[11px] text-[#4B5A73] dark:text-[#B3BFD3]">
                                {clientName} · <strong className="text-[#B03A2E] dark:text-[#F07B6E]">{evaluation.statusLabel}</strong>
                              </div>
                            </button>
                          ))}
                        </div>
                      )}

                      {taxAlerts.length > 0 && (
                        <div className="space-y-1.5">
                          <div className="flex items-center gap-1.5 text-[11px] font-extrabold uppercase tracking-wider text-[#B03A2E] dark:text-[#F07B6E]">
                            <ReceiptText className="h-3.5 w-3.5" />
                            Impostos e guias ({taxAlerts.length})
                          </div>
                          {taxAlerts.slice(0, 5).map((item) => {
                            const targetClientId =
                              item.clientId || item.pendingClients[0]?.id;
                            const labelSuffix =
                              item.source === 'client' && item.clientName
                                ? item.clientName
                                : item.pendingClients.length > 0
                                  ? `${item.pendingClients.length} empresa(s)`
                                  : 'Regra padrão';
                            return (
                              <button
                                key={item.id}
                                type="button"
                                onClick={() => {
                                  if (targetClientId) setSelectedAreaClientId(targetClientId);
                                  setNotifOpen(false);
                                  navigate('painel');
                                }}
                                className="w-full text-left rounded-xl border border-[#E0E4EC] dark:border-[#22314D] p-2 hover:bg-[#F1F3F9] dark:hover:bg-[#17263F] cursor-pointer"
                              >
                                <div className="font-bold text-[#0B1F40] dark:text-[#F1F3F8]">
                                  {item.codigo} — {labelSuffix}
                                </div>
                                <div className="text-[11px] text-[#4B5A73] dark:text-[#B3BFD3]">
                                  Prazo {formatDate(item.dueDateIso)} · {formatTaxCountdown(item.daysRemaining, item.businessDaysRemaining)}
                                </div>
                              </button>
                            );
                          })}
                        </div>
                      )}

                      {dueSoonSummary.items.length > 0 && (
                        <div className="space-y-1.5">
                          <div className="flex items-center gap-1.5 text-[11px] font-extrabold uppercase tracking-wider text-[#0B1F40] dark:text-[#7FA6EB]">
                            <Wallet className="h-3.5 w-3.5" />
                            {payableAlertDays === receivableAlertDays
                              ? `Contas vencendo em até ${payableAlertDays} ${payableAlertDays === 1 ? 'dia' : 'dias'} (${dueSoonSummary.items.length})`
                              : `Contas vencendo (Contas a Pagar: ${payableAlertDays}d · Contas a Receber: ${receivableAlertDays}d) (${dueSoonSummary.items.length})`}
                          </div>
                          {dueSoonSummary.items.slice(0, 5).map(({ entry, daysRemaining, remainingAmount }) => (
                            <button
                              key={entry.id}
                              type="button"
                              onClick={() =>
                                navigate('fin', entry.tipo === 'r' ? 'receber' : 'pagar')
                              }
                              className="w-full text-left rounded-xl border border-[#E0E4EC] dark:border-[#22314D] p-2 hover:bg-[#F1F3F9] dark:hover:bg-[#17263F] cursor-pointer"
                            >
                              <div className="flex items-center justify-between gap-2">
                                <span className="font-bold text-[#0B1F40] dark:text-[#F1F3F8] truncate">
                                  {entry.desc}
                                </span>
                                <span
                                  className={`text-[10px] font-bold shrink-0 ${
                                    entry.tipo === 'r'
                                      ? 'text-[#0E7A4F] dark:text-[#4CC38A]'
                                      : 'text-[#B03A2E] dark:text-[#F07B6E]'
                                  }`}
                                >
                                  {entry.tipo === 'r' ? 'Contas a Receber' : 'Contas a Pagar'}
                                </span>
                              </div>
                              <div className="text-[11px] text-[#4B5A73] dark:text-[#B3BFD3] font-mono-num">
                                {brl(remainingAmount)} ·{' '}
                                {daysRemaining === 0
                                  ? 'Vence hoje'
                                  : daysRemaining === 1
                                    ? 'Vence amanhã'
                                    : `Em ${daysRemaining} dia(s)`}
                              </div>
                            </button>
                          ))}
                        </div>
                      )}
                      {scheduledBackupDueWaitingDrive && (
                        <div className="space-y-1.5">
                          <div className="flex items-center gap-1.5 text-[11px] font-extrabold uppercase tracking-wider text-[#0E7A4F] dark:text-[#4CC38A]">
                            <HardDrive className="h-3.5 w-3.5" />
                            Backup agendado aguardando Drive
                          </div>
                          <button
                            type="button"
                            onClick={() =>
                              navigate('configuracoes', undefined, undefined, undefined, {
                                settingsSub: 'backup',
                              })
                            }
                            className="w-full text-left rounded-xl border border-[#E0E4EC] dark:border-[#22314D] p-2 hover:bg-[#F1F3F9] dark:hover:bg-[#17263F] cursor-pointer"
                          >
                            <div className="font-bold text-[#0B1F40] dark:text-[#F1F3F8]">
                              Exportação agendada pendente ({state.config.scheduledBackup?.format.toUpperCase()})
                            </div>
                            <div className="text-[11px] text-[#4B5A73] dark:text-[#B3BFD3]">
                              Previsto para {formatIsoDateTimePtBr(state.config.scheduledBackup?.nextRunAtIso)} · Conecte o Google Drive
                            </div>
                          </button>
                        </div>
                      )}
                    </div>
                  )}
                </div>
              )}
            </div>

            {/* Desktop Executive User Lockup */}
            <div className="hidden lg:flex items-center gap-2.5 pl-2.5 border-l border-slate-200 dark:border-slate-700 shrink-0">
              <span
                aria-hidden="true"
                className="inline-flex h-8 w-8 items-center justify-center rounded-full border border-teal-300 dark:border-teal-500/50 bg-teal-50 dark:bg-teal-500/20 text-xs font-extrabold text-teal-800 dark:text-teal-200"
              >
                {getInitials(currentUser.nome)}
              </span>
              <div className="leading-tight max-w-[180px]">
                <div className="text-xs font-extrabold text-slate-900 dark:text-white truncate">
                  {currentUser.nome}
                </div>
                <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                  <span className="font-mono-num font-bold text-teal-700 dark:text-teal-300">
                    {activeUserCode}
                  </span>{' '}
                  · {ROLE_LABELS[effectiveRole]}
                </div>
              </div>
            </div>

            <div className="flex items-center gap-2 md:hidden shrink-0">
              <button
                type="button"
                onClick={handleCycleTheme}
                aria-label="Alternar tema"
                className="p-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-700 dark:text-slate-100 cursor-pointer"
              >
                {themeMode === 'dark' ? (
                  <Moon className="h-4 w-4 text-teal-400" />
                ) : themeMode === 'light' ? (
                  <Sun className="h-4 w-4 text-amber-500" />
                ) : (
                  <SunMoon className="h-4 w-4 text-teal-600 dark:text-teal-400" />
                )}
              </button>
              <button
                type="button"
                onClick={handleLogout}
                aria-label="Sair"
                className="p-1.5 rounded-lg border border-rose-200 dark:border-rose-500/30 bg-rose-50 dark:bg-rose-500/15 text-rose-600 dark:text-rose-300 cursor-pointer"
              >
                <LogOut className="h-4 w-4" />
              </button>
            </div>
          </div>
        </header>

        {/* Mobile Drawer Nav */}
        {mobileMenuOpen && (
          <div className="md:hidden border-b border-slate-200 dark:border-slate-800 apex-sidebar-gradient text-slate-800 dark:text-slate-100 p-4 space-y-3">
            {navContent}
            <div className="pt-2 border-t border-slate-200 dark:border-slate-800 flex items-center justify-between gap-2 text-xs text-slate-600 dark:text-slate-400">
              <span>
                Logado como{' '}
                <strong className="text-slate-900 dark:text-white">{currentUser.nome}</strong>{' '}
                <span className="font-mono-num font-bold text-teal-700 dark:text-teal-300">
                  ({activeUserCode})
                </span>{' '}
                · {ROLE_LABELS[effectiveRole]}
              </span>
              <button
                type="button"
                onClick={() => {
                  setMobileMenuOpen(false);
                  setDriveModal({
                    open: true,
                    clientId: mainView === 'area' ? selectedAreaClientId || null : null,
                  });
                }}
                className="inline-flex items-center gap-1 rounded-lg border border-teal-200 dark:border-teal-500/35 bg-teal-50 dark:bg-teal-500/15 px-2.5 py-1 text-xs font-bold text-teal-700 dark:text-teal-300 cursor-pointer"
              >
                <HardDrive className="h-3.5 w-3.5" />
                {hasDriveToken ? 'Drive ativo' : 'Google Drive'}
              </button>
            </div>
          </div>
        )}

        <main
          className={
            mainView === 'crm'
              ? 'flex-1 w-full apex-crm-canvas'
              : 'flex-1 p-4 sm:p-6 max-w-7xl w-full mx-auto'
          }
        >
          <Suspense fallback={<LazyModuleFallback />}>
          {effectiveMainView === 'crm' && canSeeCrm && (
            <CrmApexView
              state={effectiveViewState}
              subView={crmSubView}
              actorName={activeActorLabel}
              initialTargetConversationId={crmExternalConvId}
              onChangeSubView={(nextSub) => {
                setCrmSubView(nextSub);
                setCrmMenuOpen(true);
              }}
              onScheduleFromConversation={(draft) => {
                setAgendaDraft(draft);
                navigate('agenda');
              }}
              onUpdateState={updateState}
              onNotify={notify}
            />
          )}

          {effectiveMainView === 'painel' && canSeePainel && (
            isCompanyRestricted && boundClientObj ? (
              <div className="space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <div className="text-[11px] font-bold uppercase tracking-wider text-teal-700 dark:text-teal-400">
                      Painel exclusivo da empresa vinculada
                    </div>
                    <h2 className="text-lg font-extrabold tracking-tight text-slate-900 dark:text-white">
                      {boundClientObj.nome}
                    </h2>
                  </div>
                </div>
                <IndividualClientDashboardPanel
                  client={boundClientObj}
                  state={effectiveViewState}
                  today={today}
                  onOpenPlansTab={() => {
                    if (canSeeClients) {
                      setRequestedClientFichaTab('planos_contratos');
                      setRequestedContractClientId(boundClientObj.id);
                      navigate('gestao', undefined, 'clientes');
                    }
                  }}
                  onNavigateAccounting={
                    canSeeAccounting
                      ? (_cid, subTab) =>
                          navigate('contabil', undefined, undefined, undefined, {
                            accountingSub: subTab,
                          })
                      : undefined
                  }
                  onNavigateFiscal={canSeeFiscal ? () => navigate('fiscal') : undefined}
                  onNavigateHr={canSeeRh ? () => navigate('pessoal') : undefined}
                  onNavigateFinanceReceivables={
                    canSeeFinance ? () => navigate('fin', 'receber') : undefined
                  }
                  onGoToClientArea={(_cid, subTab) => {
                    if (canSeeArea) {
                      navigate('area', undefined, undefined, undefined, { areaSub: subTab });
                    }
                  }}
                />
              </div>
            ) : (
              <DashboardView
                state={effectiveViewState}
                activeClient={null}
                totalOfficeClientsCount={effectiveViewState.c.length}
                onClearClientFilter={() => {
                  if (!isCompanyRestricted) setActiveClientId('');
                }}
              driveAutoSyncStatus={driveAutoSyncStatus}
              driveAutoSyncAtIso={state.config.scheduledBackup?.lastAutoSyncAtIso}
              driveUser={driveUser}
              hasDriveToken={hasDriveToken}
              onDriveSignIn={handleGoogleDriveSignIn}
              onDriveSyncNow={() => runContinuousDriveBackup({ manual: true })}
              onDriveTokenExpired={() => setHasDriveToken(false)}
              onUpdateState={updateState}
              onNavigateFinance={(sub, clientId) => {
                if (clientId) {
                  setActiveClientId(clientId);
                  setSelectedAreaClientId(clientId);
                }
                navigate('fin', sub);
              }}
              onNavigateManagement={(tab) => navigate('gestao', undefined, tab)}
              onNavigateClientArea={(clientId, subTab) => {
                if (clientId) setSelectedAreaClientId(clientId);
                navigate('area', undefined, undefined, undefined, { areaSub: subTab });
              }}
              onNavigateTaxConfig={
                canSeeSettings
                  ? () =>
                      navigate('configuracoes', undefined, undefined, undefined, {
                        settingsSub: 'impostos',
                      })
                  : undefined
              }
              onNavigateSettings={
                canSeeSettings
                  ? (sub) =>
                      navigate('configuracoes', undefined, undefined, undefined, {
                        settingsSub: sub,
                      })
                  : undefined
              }
              onNavigateHr={(clientId) => {
                if (clientId) {
                  setActiveClientId(clientId);
                  setSelectedAreaClientId(clientId);
                }
                navigate('pessoal');
              }}
              onNavigateAccounting={
                canSeeAccountingFiscal
                  ? (clientId, subTab) => {
                      if (clientId) {
                        setActiveClientId(clientId);
                        setSelectedAreaClientId(clientId);
                      }
                      navigate('contabil', undefined, undefined, undefined, {
                        accountingSub: subTab,
                      });
                    }
                  : undefined
              }
              onNavigateFiscal={
                canSeeAccountingFiscal
                  ? (clientId) => {
                      if (clientId) {
                        setActiveClientId(clientId);
                        setSelectedAreaClientId(clientId);
                      }
                      navigate('fiscal');
                    }
                  : undefined
              }
              onNavigateReports={
                canSeeReports
                  ? (clientId) => {
                      if (clientId) {
                        setActiveClientId(clientId);
                        setSelectedAreaClientId(clientId);
                      }
                      navigate('relat');
                    }
                  : undefined
              }
              onOpenClientFicha={(clientId) => {
                setActiveClientId('');
                setSelectedAreaClientId(clientId);
                setRequestedClientFichaTab('painel');
                setRequestedContractClientId(clientId);
                navigate('gestao', undefined, 'clientes');
              }}
              onNavigateRadar={() => navigate('inteligencia')}
              onNavigateManageRadarNiches={
                canSeeSettings
                  ? () => {
                      setRequestedSettingsFocusSection('radar_niches');
                      navigate('configuracoes', undefined, undefined, undefined, {
                        settingsSub: 'escritorio',
                      });
                    }
                  : undefined
              }
                onNavigateSupport={() => navigate('suporte')}
                onPreviewFile={setPreviewTarget}
                onNotify={notify}
              />
            )
          )}

          {effectiveMainView === 'fin' && canSeeFinance && (
            <FinanceView
              state={effectiveViewState}
              subView={finSub}
              activeClientId={effectiveActiveClientId}
              actorName={activeActorLabel}
              onSelectActiveClient={(cid) => {
                if (isCompanyRestricted) return;
                setActiveClientId(cid);
                if (cid) setSelectedAreaClientId(cid);
              }}
              onClearActiveClient={() => {
                if (!isCompanyRestricted) setActiveClientId('');
              }}
              canDelete={canDelete}
              filterContractId={filterContractId}
              onClearContractFilter={() => setFilterContractId(null)}
              onSelectContractParcels={(contractId) => {
                const contract = state.m.find((m) => m.id === contractId);
                if (contract?.cli) {
                  setActiveClientId(contract.cli);
                  setSelectedAreaClientId(contract.cli);
                }
                setFilterContractId(contractId);
                setFinSub('receber');
              }}
              onOpenClientContracts={(clientId) => {
                setActiveClientId(clientId);
                setSelectedAreaClientId(clientId);
                setRequestedClientFichaTab('planos_contratos');
                setRequestedContractClientId(clientId);
                navigate('gestao', undefined, 'clientes');
              }}
              onOpenClientArea={(clientId) => {
                setSelectedAreaClientId(clientId);
                setActiveClientId(clientId);
                setAreaRequestedSubTab('painel_financeiro');
                navigate('area');
              }}
              onOpenSettings={
                canSeeSettings
                  ? () =>
                      navigate('configuracoes', undefined, undefined, undefined, {
                        settingsSub: 'escritorio',
                      })
                  : undefined
              }
              onUpdateState={updateState}
              onPreviewFile={setPreviewTarget}
              onNotify={notify}
              onSyncFileToClientDrive={syncFileToClientDrive}
            />
          )}

          {effectiveMainView === 'fornecedores' && canSeeSuppliers && (
            <SuppliersWorkspace
              state={effectiveViewState}
              mode="office"
              activeClientId={effectiveActiveClientId}
              actorName={activeActorLabel}
              canCreate={effectivePerms.editar}
              canEdit={effectivePerms.editar}
              canDelete={canDelete}
              onUpdateState={updateState}
              onPreviewFile={setPreviewTarget}
              onNotify={notify}
            />
          )}

          {effectiveMainView === 'gestao' && canSeeClients && (
            <ClientsView
              state={effectiveViewState}
              activeClientId={effectiveActiveClientId}
              requestedSubTab={requestedManagementTab}
              requestedContractClientId={requestedContractClientId}
              requestedClientFichaTab={requestedClientFichaTab}
              onClearRequestedContractClientId={() => setRequestedContractClientId(null)}
              canManagePortal={canManagePortal}
              canDelete={canDelete}
              onUpdateState={updateState}
              onNotify={notify}
              onPreviewFile={setPreviewTarget}
              onOpenClientSimulator={(clientId) => setSimulatingClientId(clientId)}
              onGoToClientArea={(clientId, subTab) => {
                setSelectedAreaClientId(clientId);
                setActiveClientId(clientId);
                navigate('area', undefined, undefined, undefined, { areaSub: subTab });
              }}
              onSelectContractParcels={(contractId) => {
                const contract = state.m.find((m) => m.id === contractId);
                if (contract?.cli) {
                  setActiveClientId(contract.cli);
                  setSelectedAreaClientId(contract.cli);
                }
                setFilterContractId(contractId);
                navigate('fin', 'receber');
              }}
              actorName={activeActorLabel}
              currentUserRole={effectiveRole}
              isOriginalMaster={isOriginalMaster}
              simulatedRole={simulatedSessionRole}
              authUsers={authUsers}
              onSyncAuthUsers={handleSyncAuthUsers}
              onOpenUsersPermissions={() => navigate('usuarios')}
              onOpenPortalRegistration={(clientId, token) => {
                const params = new URLSearchParams();
                params.set('portal', 'cadastro');
                if (clientId) params.set('empresa', clientId);
                if (token) params.set('token', token);
                window.history.replaceState({}, '', `${window.location.pathname}?${params.toString()}`);
                setExternalPortalQuery({
                  portalClientId: 'cadastro',
                  portalToken: token || null,
                  portalEmpresaId: clientId || null,
                });
              }}
              onNavigateFinance={(sub) => navigate('fin', sub)}
              onNavigateAccounting={
                canSeeAccountingFiscal
                  ? (clientId, subTab) => {
                      if (clientId) {
                        setActiveClientId(clientId);
                        setSelectedAreaClientId(clientId);
                      }
                      navigate('contabil', undefined, undefined, undefined, {
                        accountingSub: subTab,
                      });
                    }
                  : undefined
              }
              onNavigateFiscal={
                canSeeAccountingFiscal
                  ? (clientId) => {
                      if (clientId) {
                        setActiveClientId(clientId);
                        setSelectedAreaClientId(clientId);
                      }
                      navigate('fiscal');
                    }
                  : undefined
              }
              onNavigateHr={(clientId) => {
                if (clientId) {
                  setActiveClientId(clientId);
                  setSelectedAreaClientId(clientId);
                }
                navigate('pessoal');
              }}
              onOpenClientInCrm={handleOpenClientInCrm}
              driveUser={driveUser}
              hasDriveToken={hasDriveToken}
              onDriveSignIn={handleGoogleDriveSignIn}
              onDriveTokenExpired={() => setHasDriveToken(false)}
              onOpenClientDriveModal={(clientId) => setDriveModal({ open: true, clientId })}
              onSyncFileToClientDrive={syncFileToClientDrive}
            />
          )}

          {effectiveMainView === 'contabil' && canSeeAccounting && (
            <AccountingView
              state={effectiveViewState}
              activeClientId={effectiveActiveClientId}
              requestedSubTab={requestedAccountingSubTab}
              onSelectClient={(cid) => {
                if (isCompanyRestricted) return;
                setActiveClientId(cid);
                if (cid) setSelectedAreaClientId(cid);
              }}
              actorName={activeActorLabel}
              canDelete={canDelete}
              onUpdateState={updateState}
              onPreviewFile={setPreviewTarget}
              onNotify={notify}
              onSyncFileToClientDrive={syncFileToClientDrive}
              onNavigateExternalModule={(mod, cid) => {
                if (cid && !isCompanyRestricted) {
                  setActiveClientId(cid);
                  setSelectedAreaClientId(cid);
                }
                navigate(mod);
              }}
            />
          )}

          {effectiveMainView === 'fiscal' && canSeeFiscal && (
            <FiscalView
              state={effectiveViewState}
              activeClientId={effectiveActiveClientId}
              requestedSubTab={requestedFiscalSubTab}
              onSelectClient={(cid) => {
                if (isCompanyRestricted) return;
                setActiveClientId(cid);
                if (cid) setSelectedAreaClientId(cid);
              }}
              canDelete={canDelete}
              onUpdateState={updateState}
              onNavigateClientArea={(cid, subTab) => {
                if (cid && !isCompanyRestricted) setSelectedAreaClientId(cid);
                navigate('area', undefined, undefined, undefined, { areaSub: subTab });
              }}
              onNavigateTaxConfig={
                canSeeSettings
                  ? () =>
                      navigate('configuracoes', undefined, undefined, undefined, {
                        settingsSub: 'impostos',
                      })
                  : undefined
              }
              onPreviewFile={setPreviewTarget}
              onNotify={notify}
            />
          )}

          {effectiveMainView === 'area' && canSeeArea && (
            <ClientAreaView
              state={effectiveViewState}
              selectedClientId={effectiveSelectedAreaClientId}
              requestedSubTab={areaRequestedSubTab}
              actorName={activeActorLabel}
              currentUserRole={effectiveRole}
              isCompanyRestricted={isCompanyRestricted}
              canDelete={canDelete}
              driveUser={driveUser}
              hasDriveToken={hasDriveToken}
              onOpenClientDriveModal={(clientId) => setDriveModal({ open: true, clientId })}
              onSyncFileToClientDrive={syncFileToClientDrive}
              onSelectClient={(cid) => {
                if (isCompanyRestricted) return;
                setSelectedAreaClientId(cid);
                setActiveClientId(cid);
              }}
              onOpenClientSimulator={(clientId) => setSimulatingClientId(clientId)}
              onOpenPessoal={() => navigate('pessoal')}
              onOpenAccounting={(sub) => {
                if (effectiveSelectedAreaClientId && !isCompanyRestricted) {
                  setActiveClientId(effectiveSelectedAreaClientId);
                }
                navigate('contabil', undefined, undefined, undefined, { accountingSub: sub });
              }}
              onOpenClientInCrm={handleOpenClientInCrm}
              onUpdateState={updateState}
              onPreviewFile={setPreviewTarget}
              onNotify={notify}
            />
          )}

          {effectiveMainView === 'apoio' && canSeeApoio && (
            <ApoioView
              state={effectiveViewState}
              activeClientId={effectiveActiveClientId}
              requestedSubTab={requestedApoioSubTab}
              canDelete={canDelete}
              canConfigure={effectivePerms.configurarSistema}
              canSendToClientArea={effectiveRole === 'admin' || effectiveRole === 'auditor'}
              actorName={activeActorLabel}
              currentUserRole={effectiveRole}
              onUpdateState={updateState}
              onPreviewFile={setPreviewTarget}
              onNotify={notify}
              onSyncFileToClientDrive={syncFileToClientDrive}
            />
          )}

          {effectiveMainView === 'inteligencia' && canSeeRadar && (
            <IntelligenceHubView
              radarNiches={state.config.radarNiches}
              radarNicheTagsByUrl={state.radarNicheTagsByUrl}
              onToggleItemNiche={(item, nicheId) => {
                const nextMap = toggleRadarItemNicheTag(
                  state.radarNicheTagsByUrl,
                  item,
                  nicheId,
                  state.config.radarNiches,
                );
                const isAdded = (nextMap[item.url] || []).includes(nicheId);
                const nicheLabel = getRadarNicheShortLabel(nicheId, state.config.radarNiches);
                updateState(
                  (prev) => ({
                    ...prev,
                    radarNicheTagsByUrl: toggleRadarItemNicheTag(
                      prev.radarNicheTagsByUrl,
                      item,
                      nicheId,
                      prev.config.radarNiches,
                    ),
                  }),
                  `${isAdded ? 'Classificou' : 'Removeu'} nicho "${nicheLabel}" na notícia "${item.title}"`,
                );
                notify(
                  `${isAdded ? 'Adicionado' : 'Removido'} nicho ${nicheLabel} na notícia.`,
                  true,
                );
              }}
              onManageNiches={
                canSeeSettings
                  ? () => {
                      setRequestedSettingsFocusSection('radar_niches');
                      navigate('configuracoes', undefined, undefined, undefined, {
                        settingsSub: 'escritorio',
                      });
                    }
                  : undefined
              }
              onNotify={notify}
            />
          )}

          {effectiveMainView === 'agenda' && canSeeAgenda && (
            <CrmAgendaView
              crmState={normalizeCrmApexState(effectiveViewState.crmApex)}
              appState={effectiveViewState}
              actorName={activeActorLabel}
              initialDraft={agendaDraft}
              onConsumeInitialDraft={() => setAgendaDraft(null)}
              onUpdateCrmState={(updater) =>
                updateState((prev) => ({
                  ...prev,
                  crmApex: updater(normalizeCrmApexState(prev.crmApex)),
                }))
              }
              onUpdateAppState={updateState}
              onOpenContactChat={(contactId) => {
                const normalized = normalizeCrmApexState(state.crmApex);
                const ensured = ensureContactConversation(normalized, contactId);
                updateState((prev) => ({
                  ...prev,
                  crmApex: ensureContactConversation(
                    normalizeCrmApexState(prev.crmApex),
                    contactId,
                  ).nextState,
                }));
                if (ensured.conversationId) {
                  setCrmExternalConvId(ensured.conversationId);
                }
                setCrmSubView('conversas');
                setCrmMenuOpen(true);
                navigate('crm');
              }}
              onNotify={notify}
            />
          )}

          {(effectiveMainView === 'pessoal' || effectiveMainView === 'rh') &&
            canSeeRh &&
            !isCompanyRestricted && (
              <PessoalView
                state={effectiveViewState}
                actorName={activeActorLabel}
                actorRole={effectiveRole}
                isMaster={isOriginalMaster || effectiveRole === 'auditor'}
                canEdit={effectivePerms.editar}
                canDelete={canDelete}
                defaultCompanyFilter={effectiveActiveClientId}
                initialSubTab={requestedPessoalSubTab}
                onUpdateState={updateState}
                onPreviewFile={setPreviewTarget}
                onOpenUsersGovernance={canSeeUsers ? () => navigate('usuarios') : undefined}
                onNotify={notify}
                onSyncFileToClientDrive={syncFileToClientDrive}
              />
            )}

          {effectiveMainView === 'relat' && canSeeReports && (
            <ReportsView
              state={effectiveViewState}
              activeClientId={effectiveActiveClientId}
              currentUserName={currentUser.nome}
              onUpdateState={updateState}
              onPreviewFile={setPreviewTarget}
              onNotify={notify}
            />
          )}

          {effectiveMainView === 'usuarios' && canSeeUsers && (
            <UsersView
              state={state}
              currentRole={effectiveRole}
              currentUserName={currentUser.nome}
              canSwitchSessionRole={isOriginalMaster}
              simulatedRole={simulatedSessionRole}
              requestedSubTab={requestedUsersSubTab}
              effectivePerms={effectivePerms}
              authUsers={authUsers}
              onSyncAuthUsers={handleSyncAuthUsers}
              onSwitchSessionRole={handleSwitchSessionRole}
              onOpenCompanyRegistrationLink={(clientId, token) => {
                const params = new URLSearchParams();
                params.set('portal', 'cadastro');
                params.set('empresa', clientId);
                if (token) params.set('token', token);
                window.history.replaceState({}, '', `${window.location.pathname}?${params.toString()}`);
                setExternalPortalQuery({
                  portalClientId: 'cadastro',
                  portalToken: token || null,
                  portalEmpresaId: clientId,
                });
              }}
              onUpdateState={updateState}
              onNotify={notify}
            />
          )}

          {effectiveMainView === 'configuracoes' && canSeeSettings && (
            <SettingsView
              state={state}
              requestedSubTab={requestedSettingsSubTab}
              requestedFocusSection={requestedSettingsFocusSection}
              onClearFocusSection={() => setRequestedSettingsFocusSection(null)}
              effectivePerms={effectivePerms}
              authUsers={authUsers}
              driveUser={driveUser}
              hasDriveToken={hasDriveToken}
              onUpdateState={updateState}
              onImportState={(next) => {
                const hydrated = applyFinancialIntegrationToState(
                  ensureSelfOfficeClientInState(next),
                );
                saveAppState(hydrated);
                setLocalStateRestoredMeta();
                setState(hydrated);
                if (activeClientId && !hydrated.c.some((c) => c.id === activeClientId)) {
                  setActiveClientId('');
                }
                if (hydrated.c[0]?.id) setSelectedAreaClientId(hydrated.c[0].id);
              }}
              onImportFullSnapshot={async (parsed, sourceLabel) => {
                await applyFullDatabaseSnapshot(parsed, { sourceLabel });
                notify(
                  `Base substituída com sucesso (${parsed.summary.clients} empresas, ${parsed.summary.receivablesCount} a receber e ${parsed.summary.payablesCount} a pagar)!`,
                  true,
                );
              }}
              onRollbackPreSync={handleRollbackPreSync}
              onSyncAuthUsers={handleSyncAuthUsers}
              onOpenDriveModal={(clientId) => setDriveModal({ open: true, clientId: clientId ?? null })}
              onDriveSignIn={handleGoogleDriveSignIn}
              onDriveSignOut={handleGoogleDriveSignOut}
              onDriveTokenExpired={() => setHasDriveToken(false)}
              onAutoRestoreFromDrive={handleAutoRestoreFromDrive}
              onExecuteScheduledExport={runScheduledDriveExport}
              onPreviewFile={setPreviewTarget}
              onNotify={notify}
              pushPermission={pushPermission}
              swReady={swReady}
              pushPrefs={pushPrefs}
              pushHistory={pushHistory}
              pushStatusMessage={pushStatusMessage}
              onToggleBrowserPush={() => {
                void handleToggleBrowserPush();
              }}
              onUpdateBrowserPushPrefs={handleUpdateBrowserPushPrefs}
              onResetBrowserPushPrefs={handleResetBrowserPushPrefs}
              onSaveBrowserPushPrefs={handleSaveBrowserPushPrefs}
              onSendTestBrowserPush={(category) => {
                void handleSendTestBrowserPush(category);
              }}
              onClearPushHistory={handleClearPushHistory}
              onNavigatePushTarget={(target: BrowserPushTargetView) => {
                if (target === 'crm_fluxos') {
                  setCrmSubView('fluxos');
                  setCrmMenuOpen(true);
                  navigate('crm');
                } else if (target === 'financeiro_fluxo') {
                  navigate('fin');
                } else if (target === 'contabil_processos') {
                  navigate('contabil');
                } else {
                  navigate('painel');
                }
              }}
            />
          )}

          {effectiveMainView === 'suporte' && (
            <SupportView
              state={effectiveViewState}
              currentUserName={currentUser.nome}
              currentUserRole={effectiveRole}
              allowedSystemModules={allowedModules}
              isCompanyRestricted={isCompanyRestricted}
              hasDriveConnected={hasDriveToken}
              requestedSubTab={requestedSupportSubTab}
              onUpdateState={updateState}
              onNavigateModule={(view) => navigate(view)}
              onNotify={notify}
            />
          )}
          </Suspense>
        </main>
      </div>

      <GoogleDriveConnectModal
        open={driveModal.open}
        client={driveModal.clientId ? state.c.find((c) => c.id === driveModal.clientId) || null : null}
        state={state}
        driveUser={driveUser}
        hasDriveToken={hasDriveToken}
        onClose={() => setDriveModal({ open: false, clientId: null })}
        onSignIn={handleGoogleDriveSignIn}
        onSignOut={handleGoogleDriveSignOut}
        onAutoRestoreFromDrive={handleAutoRestoreFromDrive}
        onSelectClientForLinking={(clientId) => setDriveModal({ open: true, clientId })}
        onUpdateState={updateState}
        onNotify={notify}
      />

      <Modal
        open={Boolean(autoRestorePrompt)}
        title="Confirmar Restauração Automática do Google Drive"
        onClose={() => setAutoRestorePrompt(null)}
        maxWidthClass="max-w-lg"
      >
        {autoRestorePrompt && (
          <div className="space-y-4">
            <div className="rounded-xl border border-[#0D7B7B]/40 bg-[#F4FAF9] dark:bg-[#08222B] p-3.5 text-xs space-y-1.5">
              <div>
                <span className="text-[#4B5A73] dark:text-[#A5C3D4]">Conta Google identificada:</span>{' '}
                <strong className="text-[#071B2C] dark:text-[#EDF4F8]">
                  {autoRestorePrompt.targetEmail}
                </strong>
              </div>
              <div>
                <span className="text-[#4B5A73] dark:text-[#A5C3D4]">Backup mais recente encontrado:</span>{' '}
                <strong className="text-[#071B2C] dark:text-[#EDF4F8]">
                  {autoRestorePrompt.file.name}
                </strong>
              </div>
              {autoRestorePrompt.file.modifiedTime && (
                <div>
                  <span className="text-[#4B5A73] dark:text-[#A5C3D4]">Atualizado em:</span>{' '}
                  <strong className="font-mono-num">
                    {formatIsoDateTimePtBr(autoRestorePrompt.file.modifiedTime)}
                  </strong>
                </div>
              )}
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-xs text-center">
              <div className="rounded-lg bg-[#F4F8FB] dark:bg-[#081726] p-2">
                <span className="block text-[11px] text-[#4B5A73] dark:text-[#9AB7C9]">Clientes</span>
                <strong className="text-sm font-mono-num">{autoRestorePrompt.parsed.summary.clients}</strong>
              </div>
              <div className="rounded-lg bg-[#F4F8FB] dark:bg-[#081726] p-2">
                <span className="block text-[11px] text-[#4B5A73] dark:text-[#9AB7C9]">Lançamentos</span>
                <strong className="text-sm font-mono-num">{autoRestorePrompt.parsed.summary.entries}</strong>
              </div>
              <div className="rounded-lg bg-[#F4F8FB] dark:bg-[#081726] p-2">
                <span className="block text-[11px] text-[#4B5A73] dark:text-[#9AB7C9]">Contratos</span>
                <strong className="text-sm font-mono-num">{autoRestorePrompt.parsed.summary.contracts}</strong>
              </div>
              <div className="rounded-lg bg-[#F4F8FB] dark:bg-[#081726] p-2">
                <span className="block text-[11px] text-[#4B5A73] dark:text-[#9AB7C9]">Documentos</span>
                <strong className="text-sm font-mono-num">{autoRestorePrompt.parsed.summary.documents}</strong>
              </div>
            </div>

            <p className="text-xs text-[#4B5A73] dark:text-[#A5C3D4]">
              Ao confirmar, os dados atuais deste navegador serão substituídos pelo conteúdo deste backup salvo no Google Drive.
            </p>

            <div className="flex flex-wrap items-center justify-end gap-2 pt-2 border-t border-[#E2EAF2] dark:border-[#173044]">
              <button
                type="button"
                onClick={() => setAutoRestorePrompt(null)}
                className="rounded-xl border border-[#D4DFE9] dark:border-[#1E3B4F] px-3.5 py-2 text-xs font-bold cursor-pointer"
              >
                Agora não
              </button>
              <button
                type="button"
                onClick={handleConfirmAutoRestore}
                className="rounded-xl bg-[#0E7A4F] text-white px-4 py-2 text-xs font-extrabold hover:brightness-110 cursor-pointer"
              >
                Confirmar restauração agora
              </button>
            </div>
          </div>
        )}
      </Modal>

      <FilePreviewModal
        target={previewTarget}
        state={state}
        onClose={() => setPreviewTarget(null)}
        onNotify={notify}
      />

      {toast && (
        <div
          role="status"
          className={`fixed bottom-4 right-4 z-50 rounded-xl px-4 py-2.5 text-sm font-bold shadow-lg ${
            toast.isOk ? 'bg-[#0E7A4F] text-white' : 'bg-[#B03A2E] text-white'
          }`}
        >
          {toast.msg}
        </div>
      )}
    </div>
    </SigningUserProvider>
  );
}
