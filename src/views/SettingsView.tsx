import { ChangeEvent, FormEvent, useEffect, useRef, useState } from 'react';
import {
  Building2,
  CalendarClock,
  CheckCircle2,
  DatabaseBackup,
  Download,
  HardDrive,
  Palette,
  Sparkles,
  Upload,
} from 'lucide-react';
import {
  AppState,
  BrandSettings,
  DocumentThemeId,
  LocalUser,
  PdfFooterConfig,
  PixKeyType,
  ScheduledBackupConfig,
  SettingsSubView,
  StaffPermissions,
  StructuredAddress,
  TaxObligationTemplate,
} from '../types/apex';
import {
  DEFAULT_CONFIGURABLE_PAYMENT_METHODS,
  getPixKeyTypeLabel,
  normalizePixKeyType,
  resolveConfiguredPaymentMethods,
} from '../utils/documentTemplates';
import {
  formatCityUf,
  formatStructuredAddress,
  normalizeStructuredAddress,
  resolveAddressForEdit,
} from '../utils/address';
import { GoogleDriveUser } from '../utils/googleDrive';
import {
  BackupSummary,
  buildBackupJson,
  exportAllStoredBlobs,
  triggerDownload,
} from '../utils/storage';
import {
  parseVercelSnapshotOrBackup,
  ParsedVercelSnapshotResult,
} from '../utils/vercelBaseSync';
import { applyTaxDefaultsToReminders } from '../utils/taxReminders';
import { clampPayableAlertDays, clampReceivableAlertDays } from '../utils/finance';
import { syncSelfOfficeClientWithProvider } from '../utils/selfOfficeClient';
import { normalizePdfFooterConfig } from '../utils/pdfFooter';
import { normalizeDocumentThemeId } from '../utils/documentThemes';
import {
  CommercialDocumentModelId,
  loadSavedCommercialAccentColor,
  loadSavedCommercialDocumentModel,
  normalizeCommercialDocumentModelId,
  normalizeCustomAccentHex,
  saveCommercialAccentColor,
  saveCommercialDocumentModel,
} from '../utils/receiptModels';
import {
  detectDocumentKind,
  detectPhoneKind,
  formatBrPhone,
  formatCpfOrCnpj,
} from '../utils/brDocuments';
import { lookupCnpjReceitaFederal } from '../utils/receitaFederal';
import { normalizeAlertRemindersConfig } from '../utils/alertReminders';
import { formatDate, brl, todayIso } from '../utils/format';
import { AlertRemindersSettingsSection } from '../components/AlertRemindersSettingsSection';
import { AddressFields } from '../components/AddressFields';
import { BrandCustomizationEditor } from '../components/BrandCustomizationModal';
import { CertificateVaultSection } from '../components/CertificateVaultSection';
import { DocumentThemeGallery } from '../components/DocumentThemeSelector';
import { DriveStateBackupCard } from '../components/DriveStateBackupCard';
import { VercelBaseSyncCard } from '../components/VercelBaseSyncCard';
import { GoogleSignInButton } from '../components/GoogleSignInButton';
import { TypedDocumentInput, TypedPhoneInput } from '../components/MaskedInputs';
import { ManualSignatureUploadField } from '../components/ManualSignatureUploadField';
import { Modal } from '../components/Modal';
import { OfficePixKeysManager } from '../components/OfficePixKeysManager';
import { PayableAlertSettingsSection } from '../components/PayableAlertSettingsSection';
import { PdfFooterSettingsSection } from '../components/PdfFooterSettingsSection';
import { RadarNichesManager } from '../components/RadarNichesManager';
import { ReceiptSettingsSection } from '../components/ReceiptSettingsSection';
import { NotificationPreferencesScreen } from '../components/NotificationPreferencesScreen';
import { VerificationDeliveryStatusCard } from '../components/VerificationDeliveryStatusCard';
import { TaxDefaultsConfigSection } from '../components/TaxDefaultsConfigSection';
import type {
  BrowserPushCategory,
  BrowserPushHistoryEntry,
  BrowserPushPermissionState,
  BrowserPushPreferences,
  BrowserPushTargetView,
} from '../utils/browserPushNotifications';

import type { PreviewTarget } from '../components/FilePreviewModal';

interface SettingsViewProps {
  state: AppState;
  requestedSubTab?: SettingsSubView;
  requestedFocusSection?: 'radar_niches' | null;
  onClearFocusSection?: () => void;
  effectivePerms: StaffPermissions;
  authUsers: LocalUser[];
  driveUser: GoogleDriveUser | null;
  hasDriveToken: boolean;
  onUpdateState: (updater: (prev: AppState) => AppState, auditAction?: string) => void;
  onImportState: (next: AppState) => void;
  onImportFullSnapshot?: (
    parsed: ParsedVercelSnapshotResult,
    sourceLabel: string,
  ) => Promise<void>;
  onRollbackPreSync?: () => void;
  onSyncAuthUsers: (updater: (prev: LocalUser[]) => LocalUser[]) => void;
  onOpenDriveModal: (clientId?: string | null) => void;
  onDriveSignIn: (loginHint?: string) => Promise<string | null>;
  onDriveSignOut: () => Promise<void>;
  onDriveTokenExpired: () => void;
  onAutoRestoreFromDrive?: (targetEmail?: string) => Promise<void>;
  onExecuteScheduledExport?: (
    trigger: 'agendado' | 'manual',
    overrideConfig?: ScheduledBackupConfig,
  ) => Promise<boolean>;
  onNotify: (msg: string, isOk?: boolean) => void;
  pushPermission: BrowserPushPermissionState;
  swReady: boolean;
  pushPrefs: BrowserPushPreferences;
  pushHistory: BrowserPushHistoryEntry[];
  pushStatusMessage?: string | null;
  onToggleBrowserPush: () => void;
  onUpdateBrowserPushPrefs: (patch: Partial<BrowserPushPreferences>) => void;
  onResetBrowserPushPrefs: () => void;
  onSaveBrowserPushPrefs: () => void;
  onSendTestBrowserPush: (category?: BrowserPushCategory) => void;
  onClearPushHistory: () => void;
  onNavigatePushTarget: (target: BrowserPushTargetView) => void;
  onPreviewFile?: (target: PreviewTarget) => void;
}

const SETTINGS_TABS: Array<{ id: SettingsSubView; label: string }> = [
  { id: 'escritorio', label: 'Escritório e Marca' },
  { id: 'assinatura', label: 'Certificados A1 / A3' },
  { id: 'notificacoes', label: 'Preferências de Notificação' },
  { id: 'alertas', label: 'Alertas e Lembretes' },
  { id: 'impostos', label: 'Impostos Padrão' },
  { id: 'drive', label: 'Google Drive' },
  { id: 'backup', label: 'Backup e Deploy Vercel' },
];

export function SettingsView({
  state,
  requestedSubTab,
  requestedFocusSection,
  onClearFocusSection,
  effectivePerms,
  authUsers,
  driveUser,
  hasDriveToken,
  onUpdateState,
  onImportState,
  onImportFullSnapshot,
  onRollbackPreSync,
  onSyncAuthUsers,
  onOpenDriveModal,
  onDriveSignIn,
  onDriveSignOut,
  onDriveTokenExpired,
  onAutoRestoreFromDrive,
  onExecuteScheduledExport,
  onNotify,
  pushPermission,
  swReady,
  pushPrefs,
  pushHistory,
  pushStatusMessage,
  onToggleBrowserPush,
  onUpdateBrowserPushPrefs,
  onResetBrowserPushPrefs,
  onSaveBrowserPushPrefs,
  onSendTestBrowserPush,
  onClearPushHistory,
  onNavigatePushTarget,
  onPreviewFile,
}: SettingsViewProps) {
  const today = todayIso();
  const [subTab, setSubTab] = useState<SettingsSubView>(requestedSubTab || 'escritorio');
  const restoreInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (requestedSubTab) {
      setSubTab(requestedSubTab);
    }
  }, [requestedSubTab]);

  useEffect(() => {
    if (requestedFocusSection !== 'radar_niches') return;
    setSubTab('escritorio');
    const timer = window.setTimeout(() => {
      document
        .getElementById('settings-radar-niches-panel')
        ?.scrollIntoView({ behavior: 'smooth', block: 'start' });
      onClearFocusSection?.();
    }, 80);
    return () => window.clearTimeout(timer);
  }, [requestedFocusSection, onClearFocusSection]);

  // Provider configuration form
  const [prestNome, setPrestNome] = useState(state.config.prest.nome);
  const [prestDocType, setPrestDocType] = useState<'cnpj' | 'cpf'>(() =>
    detectDocumentKind(state.config.prest.cpf, 'cpf'),
  );
  const [prestCpf, setPrestCpf] = useState(() =>
    state.config.prest.cpf ? formatCpfOrCnpj(state.config.prest.cpf) : '',
  );
  const [prestContador, setPrestContador] = useState(state.config.prest.contador);
  const [prestPhoneKind, setPrestPhoneKind] = useState<'celular' | 'fixo'>(() =>
    detectPhoneKind(state.config.prest.contato),
  );
  const [prestContato, setPrestContato] = useState(() =>
    state.config.prest.contato
      ? formatBrPhone(state.config.prest.contato, detectPhoneKind(state.config.prest.contato))
      : '',
  );
  const [prestRfbLoading, setPrestRfbLoading] = useState(false);
  const [prestEmail, setPrestEmail] = useState(state.config.prest.email || '');
  const [prestPixTipo, setPrestPixTipo] = useState<PixKeyType>(() =>
    normalizePixKeyType(state.config.prest.pixTipo || 'cnpj'),
  );
  const [prestPixChave, setPrestPixChave] = useState(state.config.prest.pixChave || '');
  const [prestPixChaves, setPrestPixChaves] = useState<Partial<Record<PixKeyType, string>>>(() => {
    const initial = { ...(state.config.prest.pixChaves || {}) };
    const norm = normalizePixKeyType(state.config.prest.pixTipo || 'cnpj');
    if (state.config.prest.pixChave && !initial[norm]) {
      initial[norm] = state.config.prest.pixChave;
    }
    return initial;
  });
  const [prestMeiosPagamento, setPrestMeiosPagamento] = useState<string[]>(() =>
    resolveConfiguredPaymentMethods(state.config.prest),
  );
  const [customPaymentMethod, setCustomPaymentMethod] = useState('');
  const [prestPixNome, setPrestPixNome] = useState(state.config.prest.pixNome || '');
  const [prestAddr, setPrestAddr] = useState<StructuredAddress>(() =>
    resolveAddressForEdit(state.config.prest.enderecoDetalhado, state.config.prest.endereco),
  );
  const [prestBrand, setPrestBrand] = useState<BrandSettings>(state.config.prest.brand || {});
  const [prestAssinaturaManualUrl, setPrestAssinaturaManualUrl] = useState<string | undefined>(
    state.config.prest.assinaturaManualUrl,
  );
  const [prestAssinaturaManualNome, setPrestAssinaturaManualNome] = useState(
    state.config.prest.assinaturaManualNome || '',
  );
  const [prestPdfFooter, setPrestPdfFooter] = useState<PdfFooterConfig>(() =>
    normalizePdfFooterConfig(state.config.prest.pdfFooter),
  );
  const [prestPdfTheme, setPrestPdfTheme] = useState<DocumentThemeId>(() =>
    normalizeDocumentThemeId(state.config.prest.pdfTheme),
  );
  const [prestReceiptModel, setPrestReceiptModel] = useState<CommercialDocumentModelId>(() =>
    state.config.prest.receiptModel
      ? normalizeCommercialDocumentModelId(state.config.prest.receiptModel)
      : loadSavedCommercialDocumentModel('padrao'),
  );
  const [prestReceiptAccentColor, setPrestReceiptAccentColor] = useState<string | undefined>(() =>
    normalizeCustomAccentHex(state.config.prest.receiptAccentColor) ??
    loadSavedCommercialAccentColor(),
  );
  const [payableAlertDays, setPayableAlertDays] = useState<number>(() =>
    clampPayableAlertDays(state.config.payableAlertDays),
  );
  const [receivableAlertDays, setReceivableAlertDays] = useState<number>(() =>
    clampReceivableAlertDays(state.config.receivableAlertDays),
  );

  useEffect(() => {
    setPrestNome(state.config.prest.nome);
    const dt = detectDocumentKind(state.config.prest.cpf, 'cpf');
    setPrestDocType(dt);
    setPrestCpf(state.config.prest.cpf ? formatCpfOrCnpj(state.config.prest.cpf) : '');
    setPrestContador(state.config.prest.contador);
    const pk = detectPhoneKind(state.config.prest.contato);
    setPrestPhoneKind(pk);
    setPrestContato(state.config.prest.contato ? formatBrPhone(state.config.prest.contato, pk) : '');
    setPrestEmail(state.config.prest.email || '');
    const normPixType = normalizePixKeyType(state.config.prest.pixTipo || 'cnpj');
    setPrestPixTipo(normPixType);
    setPrestPixChave(state.config.prest.pixChave || '');
    const nextMap = { ...(state.config.prest.pixChaves || {}) };
    if (state.config.prest.pixChave && !nextMap[normPixType]) {
      nextMap[normPixType] = state.config.prest.pixChave;
    }
    setPrestPixChaves(nextMap);
    setPrestMeiosPagamento(resolveConfiguredPaymentMethods(state.config.prest));
    setPrestPixNome(state.config.prest.pixNome || '');
    setPrestAddr(
      resolveAddressForEdit(state.config.prest.enderecoDetalhado, state.config.prest.endereco),
    );
    setPrestBrand(state.config.prest.brand || {});
    setPrestAssinaturaManualUrl(state.config.prest.assinaturaManualUrl);
    setPrestAssinaturaManualNome(state.config.prest.assinaturaManualNome || '');
    setPrestPdfFooter(normalizePdfFooterConfig(state.config.prest.pdfFooter));
    setPrestPdfTheme(normalizeDocumentThemeId(state.config.prest.pdfTheme));
    if (state.config.prest.receiptModel) {
      setPrestReceiptModel(normalizeCommercialDocumentModelId(state.config.prest.receiptModel));
    }
    setPrestReceiptAccentColor(
      normalizeCustomAccentHex(state.config.prest.receiptAccentColor) ??
        loadSavedCommercialAccentColor(),
    );
    setPayableAlertDays(clampPayableAlertDays(state.config.payableAlertDays));
    setReceivableAlertDays(clampReceivableAlertDays(state.config.receivableAlertDays));
  }, [state.config.prest, state.config.payableAlertDays, state.config.receivableAlertDays]);

  // Backup/Restore state
  const [restorePreview, setRestorePreview] = useState<{
    fileName: string;
    summary: BackupSummary;
    parsed: ParsedVercelSnapshotResult;
  } | null>(null);

  const canConfigure = effectivePerms.configurarSistema;
  const activeClients = state.c.filter((c) => c.st !== 'inativo');
  const linkedDriveClients = activeClients.filter((c) => Boolean(c.driveFolder?.folderId));

  const handleSaveProvider = (e: FormEvent) => {
    e.preventDefault();
    if (!canConfigure) {
      onNotify('Você não tem permissão para alterar as configurações do escritório.');
      return;
    }

    const normalizedAddr = normalizeStructuredAddress(prestAddr);
    const formattedAddress =
      formatStructuredAddress(normalizedAddr, state.config.prest.endereco) ||
      state.config.prest.endereco;
    const formattedCidade =
      formatCityUf(normalizedAddr, state.config.prest.cidade) ||
      state.config.prest.cidade;

    const normalizedPayableAlertDays = clampPayableAlertDays(payableAlertDays);
    const normalizedReceivableAlertDays = clampReceivableAlertDays(receivableAlertDays);

    onUpdateState(
      (prev) => {
        const nextPrest = {
          ...prev.config.prest,
          nome: prestNome.trim() || prev.config.prest.nome,
          cpf: prestCpf.trim(),
          contador: prestContador.trim(),
          contato: prestContato.trim(),
          email: prestEmail.trim(),
          pixTipo: prestPixTipo,
          pixChave: (prestPixChaves[prestPixTipo] || prestPixChave).trim(),
          pixChaves: Object.fromEntries(
            Object.entries(prestPixChaves)
              .map(([k, v]) => [k, String(v || '').trim()])
              .filter(([, v]) => Boolean(v)),
          ) as Partial<Record<PixKeyType, string>>,
          meiosPagamento: prestMeiosPagamento.length
            ? prestMeiosPagamento
            : [...DEFAULT_CONFIGURABLE_PAYMENT_METHODS],
          pixNome: prestPixNome.trim(),
          cidade: formattedCidade,
          endereco: formattedAddress,
          enderecoDetalhado: normalizedAddr,
          brand: prestBrand,
          assinaturaManualUrl: prestAssinaturaManualUrl || undefined,
          assinaturaManualNome: prestAssinaturaManualNome.trim() || undefined,
          pdfFooter: normalizePdfFooterConfig(prestPdfFooter),
          pdfTheme: prestPdfTheme,
          receiptModel: prestReceiptModel,
          receiptAccentColor: normalizeCustomAccentHex(prestReceiptAccentColor),
        };
        saveCommercialDocumentModel(prestReceiptModel);
        saveCommercialAccentColor(prestReceiptAccentColor);
        return {
          ...prev,
          c: syncSelfOfficeClientWithProvider(prev.c, nextPrest),
          config: {
            ...prev.config,
            prest: nextPrest,
            payableAlertDays: normalizedPayableAlertDays,
            receivableAlertDays: normalizedReceivableAlertDays,
            alertReminders: {
              ...normalizeAlertRemindersConfig(prev.config.alertReminders, {
                taxToleranceDays: prev.config.taxToleranceDays,
                receivableAlertDays: normalizedReceivableAlertDays,
                payableAlertDays: normalizedPayableAlertDays,
              }),
              payableDaysBefore: normalizedPayableAlertDays,
              receivableDaysBefore: normalizedReceivableAlertDays,
            },
          },
        };
      },
      `Atualizou dados do escritório, rodapé de PDFs e antecedência de alertas (A pagar: ${normalizedPayableAlertDays}d · A receber: ${normalizedReceivableAlertDays}d)`,
    );
    onNotify(
      `Configurações salvas! Alertas configurados: A pagar (${normalizedPayableAlertDays}d) e A receber (${normalizedReceivableAlertDays}d).`,
      true,
    );
  };

  const handleSaveTaxDefaults = (
    nextDefaults: TaxObligationTemplate[],
    syncClients: boolean,
    nextToleranceDays: number,
  ) => {
    if (!canConfigure) {
      onNotify('Você não tem permissão para alterar os impostos padrão do sistema.');
      return;
    }
    onUpdateState(
      (prev) => ({
        ...prev,
        config: {
          ...prev.config,
          taxDefaults: nextDefaults,
          taxToleranceDays: nextToleranceDays,
          alertReminders: {
            ...normalizeAlertRemindersConfig(prev.config.alertReminders, {
              taxToleranceDays: nextToleranceDays,
              receivableAlertDays: prev.config.receivableAlertDays,
              payableAlertDays: prev.config.payableAlertDays,
            }),
            taxToleranceDays: nextToleranceDays,
          },
        },
        taxReminders: syncClients
          ? applyTaxDefaultsToReminders(prev.taxReminders || [], nextDefaults)
          : prev.taxReminders,
      }),
      `Atualizou impostos padrão e tolerância (+${nextToleranceDays} dia(s))${
        syncClients ? ' com sincronização nas empresas' : ''
      }`,
    );
    onNotify(
      syncClients
        ? 'Impostos padrão, tolerância e agendas das empresas atualizados com sucesso.'
        : 'Impostos padrão e tolerância salvos.',
      true,
    );
  };

  const handleBackup = async () => {
    const exportedBlobs = await exportAllStoredBlobs();
    const jsonContent = buildBackupJson(state, authUsers, exportedBlobs.blobs);
    const blob = new Blob([jsonContent], { type: 'application/json;charset=utf-8' });
    await triggerDownload(`apex-backup-${today}.json`, blob);
    onUpdateState(
      (prev) => prev,
      `Gerou backup completo em JSON (${state.c.length} empresas, ${exportedBlobs.exportedCount} anexo(s))`,
    );
    onNotify('Backup completo exportado com sucesso (incluindo contas, clientes e anexos).', true);
  };

  const handlePrepareRestoreFromRaw = (fileName: string, rawText: string) => {
    const result = parseVercelSnapshotOrBackup(rawText);
    if (!result.ok) {
      onNotify(result.error);
      return;
    }
    setRestorePreview({
      fileName,
      summary: result.summary,
      parsed: result,
    });
  };

  const handleSelectRestoreFile = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      const text = await file.text();
      handlePrepareRestoreFromRaw(file.name, text);
    } catch {
      onNotify('Não foi possível ler o arquivo selecionado.');
    }
  };

  const handleConfirmRestore = async () => {
    if (!restorePreview) return;
    if (onImportFullSnapshot) {
      await onImportFullSnapshot(restorePreview.parsed, restorePreview.fileName);
    } else {
      onImportState(restorePreview.parsed.state);
      if (restorePreview.parsed.authUsers) {
        onSyncAuthUsers(() => restorePreview.parsed.authUsers as LocalUser[]);
      }
      onUpdateState(
        (prev) => prev,
        `Restaurou backup JSON "${restorePreview.fileName}" (${restorePreview.summary.clients} cliente(s))`,
      );
      onNotify('Dados restaurados com sucesso!', true);
    }
    setRestorePreview(null);
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-xl font-extrabold tracking-tight">Configurações do Sistema</h2>
          <p className="text-xs text-[#4B5A73] dark:text-[#B3BFD3]">
            Dados do escritório, marca institucional, alertas e lembretes de vencimentos, impostos padrão, Google Drive e backup.
          </p>
        </div>

        <div className="inline-flex flex-wrap gap-1 rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-[#F1F3F9] dark:bg-[#17263F] p-1">
          {SETTINGS_TABS.map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => setSubTab(t.id)}
              className={`px-3.5 py-1.5 rounded-lg text-xs font-bold transition cursor-pointer whitespace-nowrap shrink-0 ${
                subTab === t.id
                  ? 'bg-white dark:bg-[#111F36] text-[#0B1F40] dark:text-[#F1F3F8] shadow-xs'
                  : 'text-[#4B5A73] dark:text-[#B3BFD3] hover:text-[#0B1F40] dark:hover:text-white'
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>
      </div>

      {/* TAB 1: ESCRITÓRIO E MARCA */}
      {subTab === 'escritorio' && (
        <div className="space-y-4">
          <RadarNichesManager
            state={state}
            canConfigure={canConfigure}
            onUpdateState={onUpdateState}
            onNotify={onNotify}
          />

        <form onSubmit={handleSaveProvider} className="space-y-4">
          <section className="rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-white dark:bg-[#111F36] p-5 space-y-4">
            <div className="flex items-center gap-2.5 border-b border-[#E0E4EC] dark:border-[#22314D] pb-3">
              <div className="h-9 w-9 rounded-xl bg-[#0B1F40] text-[#D4A437] dark:bg-[#17263F] flex items-center justify-center shrink-0">
                <Building2 className="h-4 w-4" />
              </div>
              <div>
                <h3 className="text-sm font-extrabold text-[#0B1F40] dark:text-[#F1F3F8]">
                  Dados Cadastrais e Endereço do Escritório Prestador
                </h3>
                <p className="text-xs text-[#4B5A73] dark:text-[#B3BFD3]">
                  Utilizados no cabeçalho e rodapé de recibos em PDF, contratos societários, holerites e relatórios gerenciais.
                </p>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
              <label className="block text-xs font-bold text-[#4B5A73] dark:text-[#B3BFD3] sm:col-span-2">
                Razão social / Nome do escritório *
                <input
                  required
                  value={prestNome}
                  onChange={(e) => setPrestNome(e.target.value)}
                  className="mt-1 w-full rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-[#F4F6FA] dark:bg-[#0A1424] px-3 py-2 text-sm font-normal"
                />
              </label>

              <TypedDocumentInput
                label={prestDocType === 'cnpj' ? 'CNPJ do escritório' : 'CPF do titular'}
                docType={prestDocType}
                onDocTypeChange={(next) => {
                  if (next === 'cnpj' || next === 'cpf') setPrestDocType(next);
                }}
                allowedTypes={['cnpj', 'cpf']}
                value={prestCpf}
                onChange={setPrestCpf}
                onLookupRfb={
                  prestDocType === 'cnpj'
                    ? async () => {
                        setPrestRfbLoading(true);
                        try {
                          const res = await lookupCnpjReceitaFederal(prestCpf);
                          if (!res.ok) {
                            onNotify(res.message);
                            return;
                          }
                          setPrestCpf(res.data.cnpj);
                          if (res.data.razaoSocial) setPrestNome(res.data.razaoSocial);
                          if (res.data.telefone) {
                            const pk = detectPhoneKind(res.data.telefone);
                            setPrestPhoneKind(pk);
                            setPrestContato(formatBrPhone(res.data.telefone, pk));
                          }
                          if (res.data.email) setPrestEmail(res.data.email);
                          if (res.data.endereco.logradouro || res.data.endereco.cep) {
                            setPrestAddr(res.data.endereco);
                          }
                          onNotify('Dados do escritório atualizados pela Receita Federal.', true);
                        } finally {
                          setPrestRfbLoading(false);
                        }
                      }
                    : undefined
                }
                lookupLoading={prestRfbLoading}
                lookupLabel="RFB"
              />

              <label className="block text-xs font-bold text-[#4B5A73] dark:text-[#B3BFD3]">
                Contador responsável técnico
                <input
                  value={prestContador}
                  onChange={(e) => setPrestContador(e.target.value)}
                  className="mt-1 w-full rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-[#F4F6FA] dark:bg-[#0A1424] px-3 py-2 text-sm font-normal"
                />
              </label>

              <TypedPhoneInput
                label="Telefone / WhatsApp"
                phoneKind={prestPhoneKind}
                onPhoneKindChange={setPrestPhoneKind}
                value={prestContato}
                onChange={setPrestContato}
              />

              <label className="block text-xs font-bold text-[#4B5A73] dark:text-[#B3BFD3]">
                E-mail institucional
                <input
                  type="email"
                  value={prestEmail}
                  onChange={(e) => setPrestEmail(e.target.value)}
                  placeholder="contato@escritorio.com.br"
                  className="mt-1 w-full rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-[#F4F6FA] dark:bg-[#0A1424] px-3 py-2 text-sm font-normal"
                />
              </label>

            </div>

            <OfficePixKeysManager
              defaultPixType={prestPixTipo}
              pixKeys={prestPixChaves}
              beneficiaryName={prestPixNome}
              officeDoc={prestCpf}
              officePhone={prestContato}
              officeEmail={prestEmail}
              disabled={!canConfigure}
              onDefaultTypeChange={(nextType) => {
                setPrestPixTipo(nextType);
                setPrestPixChave(prestPixChaves[nextType] || '');
              }}
              onKeyChange={(type, val) => {
                setPrestPixChaves((prev) => ({ ...prev, [type]: val }));
                if (type === prestPixTipo) setPrestPixChave(val);
              }}
              onBeneficiaryChange={setPrestPixNome}
            />

            {/* Meios de pagamento configuráveis */}
            <div
              data-testid="settings-payment-config"
              className="rounded-xl border border-[#DCE5F2] dark:border-[#22314D] bg-[#FAFBFD] dark:bg-[#0A1424]/70 p-3.5 space-y-2.5"
            >
              <div className="space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-xs font-extrabold uppercase tracking-wider text-[#0B1F40] dark:text-[#F1F3F8]">
                    Meios de pagamento disponíveis nos documentos
                  </span>
                  <div className="flex items-center gap-1.5">
                    <input
                      type="text"
                      value={customPaymentMethod}
                      onChange={(e) => setCustomPaymentMethod(e.target.value)}
                      placeholder="Adicionar meio (ex.: Link de Pagamento)"
                      className="rounded-lg border border-[#E0E4EC] dark:border-[#22314D] bg-white dark:bg-[#0D1B33] px-2.5 py-1 text-xs text-[#0B1F40] dark:text-[#F1F3F8]"
                    />
                    <button
                      type="button"
                      onClick={() => {
                        const clean = customPaymentMethod.trim();
                        if (!clean) return;
                        setPrestMeiosPagamento((prev) =>
                          prev.some((m) => m.toLowerCase() === clean.toLowerCase())
                            ? prev
                            : [...prev, clean],
                        );
                        setCustomPaymentMethod('');
                      }}
                      className="rounded-lg bg-[#0B1F40] dark:bg-[#D4A437] text-white dark:text-[#1A1305] px-2.5 py-1 text-xs font-bold cursor-pointer"
                    >
                      Adicionar
                    </button>
                  </div>
                </div>
                <div className="flex flex-wrap gap-2">
                  {Array.from(
                    new Set([...DEFAULT_CONFIGURABLE_PAYMENT_METHODS, ...prestMeiosPagamento]),
                  ).map((method) => {
                    const active = prestMeiosPagamento.includes(method);
                    return (
                      <label
                        key={method}
                        className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1 text-xs font-semibold cursor-pointer transition ${
                          active
                            ? 'border-[#0B1F40]/40 dark:border-[#D4A437]/50 bg-[#EEF4FB] dark:bg-[#1B2A44] text-[#0B1F40] dark:text-[#F1F3F8]'
                            : 'border-[#E0E4EC] dark:border-[#22314D] bg-white dark:bg-[#0D1B33] text-[#64748B]'
                        }`}
                      >
                        <input
                          type="checkbox"
                          checked={active}
                          onChange={(e) => {
                            if (e.target.checked) {
                              setPrestMeiosPagamento((prev) => [...prev, method]);
                            } else if (prestMeiosPagamento.length > 1) {
                              setPrestMeiosPagamento((prev) => prev.filter((m) => m !== method));
                            }
                          }}
                          className="h-3.5 w-3.5 accent-[#0B1F40] dark:accent-[#D4A437]"
                        />
                        <span>{method}</span>
                      </label>
                    );
                  })}
                </div>
              </div>
            </div>

            <AddressFields
              title="Endereço completo do escritório"
              subtitle="Utilizado em contratos, recibos e cadastros oficiais"
              value={prestAddr}
              onChange={setPrestAddr}
              showSummaryPreview
            />
          </section>

          <section className="rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-white dark:bg-[#111F36] p-4 sm:p-5 space-y-4">
            <div className="flex items-center gap-2.5 border-b border-[#E0E4EC] dark:border-[#22314D] pb-3">
              <div className="h-9 w-9 rounded-xl bg-[#FDF9EC] dark:bg-[#2A261C] border border-[#E5CFA0]/70 dark:border-[#D4A437]/30 text-[#8C6A12] dark:text-[#D4A437] flex items-center justify-center shrink-0">
                <Sparkles className="h-4 w-4" />
              </div>
              <div>
                <h3 className="text-sm font-extrabold text-[#0B1F40] dark:text-[#F1F3F8]">
                  Logomarca e Slogan Institucional
                </h3>
                <p className="text-xs text-[#4B5A73] dark:text-[#B3BFD3]">
                  Defina a imagem e os textos exibidos ao lado da logomarca.
                </p>
              </div>
            </div>

            <BrandCustomizationEditor
              value={prestBrand}
              entityName={prestNome || 'Escritório'}
              allowResetDefault
              isClientEntity={false}
              onChange={setPrestBrand}
              onNotify={onNotify}
            />
          </section>

          <PayableAlertSettingsSection
            value={payableAlertDays}
            receivableValue={receivableAlertDays}
            entries={state.l}
            today={today}
            disabled={!canConfigure}
            onChange={setPayableAlertDays}
            onReceivableChange={setReceivableAlertDays}
          />

          <section className="rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-white dark:bg-[#111F36] p-4 sm:p-5 space-y-4">
            <div className="flex items-center gap-2.5 border-b border-[#E0E4EC] dark:border-[#22314D] pb-3">
              <div className="h-9 w-9 rounded-xl bg-[#EEF4FB] dark:bg-[#17263F] border border-[#D4E2EA] dark:border-[#22314D] text-[#0B1F40] dark:text-[#D4A437] flex items-center justify-center shrink-0">
                <Palette className="h-4 w-4" />
              </div>
              <div>
                <h3 className="text-sm font-extrabold text-[#0B1F40] dark:text-[#F1F3F8]">
                  Modelos Profissionais de Documentos e Relatórios (Fundo Branco)
                </h3>
                <p className="text-xs text-[#4B5A73] dark:text-[#B3BFD3]">
                  Defina o modelo visual padrão de folha branca aplicado em Balanço Patrimonial, DRE, Fluxo de Caixa (DFC), relatórios gerenciais, recibos e orçamentos.
                </p>
              </div>
            </div>

            <DocumentThemeGallery
              value={prestPdfTheme}
              onChange={setPrestPdfTheme}
              disabled={!canConfigure}
            />
          </section>

          <PdfFooterSettingsSection
            value={prestPdfFooter}
            providerPreview={{
              ...state.config.prest,
              nome: prestNome.trim() || state.config.prest.nome,
              contador: prestContador.trim() || state.config.prest.contador,
              contato: prestContato.trim(),
              email: prestEmail.trim(),
              enderecoDetalhado: normalizeStructuredAddress(prestAddr),
              endereco:
                formatStructuredAddress(normalizeStructuredAddress(prestAddr), state.config.prest.endereco) ||
                state.config.prest.endereco,
            }}
            onChange={setPrestPdfFooter}
          />

          <ReceiptSettingsSection
            modelId={prestReceiptModel}
            customAccentHex={prestReceiptAccentColor}
            onChangeModel={(nextModel) => {
              setPrestReceiptModel(nextModel);
              saveCommercialDocumentModel(nextModel);
            }}
            onChangeCustomAccentHex={(nextHex) => {
              const norm = normalizeCustomAccentHex(nextHex);
              setPrestReceiptAccentColor(norm);
              saveCommercialAccentColor(norm);
            }}
            brandName={prestNome.trim() || state.config.prest.nome}
            brandDoc={prestCpf.trim() || state.config.prest.cpf}
            brandAddress={
              formatStructuredAddress(normalizeStructuredAddress(prestAddr), state.config.prest.endereco) ||
              state.config.prest.endereco
            }
            pixKey={(prestPixChaves[prestPixTipo] || prestPixChave || state.config.prest.pixChave || '').trim()}
            pixTypeLabel={getPixKeyTypeLabel(prestPixTipo)}
            signerName={
              prestAssinaturaManualNome.trim() ||
              prestContador.trim() ||
              prestNome.trim() ||
              state.config.prest.nome
            }
            signerRole="Responsável Técnico"
            manualSignatureUrl={prestAssinaturaManualUrl}
            disabled={!canConfigure}
          />

          <ManualSignatureUploadField
            value={prestAssinaturaManualUrl}
            signerName={prestAssinaturaManualNome}
            onChange={({ imageUrl, signerName }) => {
              setPrestAssinaturaManualUrl(imageUrl);
              setPrestAssinaturaManualNome(signerName || '');
            }}
            title="Assinatura manual do escritório (imagem)"
            subtitle="Suba a imagem da assinatura do escritório/contador para aplicar ao finalizar recibos, orçamentos, contratos e declarações."
            placeholderSignerName={
              prestContador ? `${prestContador} — ${prestNome || 'APEX'}` : 'Ex.: Contador Responsável'
            }
            disabled={!canConfigure}
            testIdPrefix="office-manual-signature"
            onNotify={onNotify}
          />

          <div className="flex justify-end rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-white dark:bg-[#111F36] px-5 py-3.5">
            <button
              type="submit"
              disabled={!canConfigure}
              className="rounded-xl bg-[#0B1F40] dark:bg-[#D4A437] text-white dark:text-[#1A1305] px-5 py-2 text-sm font-bold hover:brightness-110 transition cursor-pointer whitespace-nowrap disabled:opacity-50"
            >
              Salvar alterações
            </button>
          </div>
        </form>
        </div>
      )}

      {/* TAB: CERTIFICADOS DIGITAIS A1 / TOKEN A3 */}
      {subTab === 'assinatura' && (
        <CertificateVaultSection
          state={state}
          canConfigure={canConfigure}
          actorName={state.config.prest.contador || state.config.prest.nome || 'Administrador'}
          actorRole={canConfigure ? 'admin' : 'operador'}
          onUpdateState={onUpdateState}
          onPreviewFile={onPreviewFile}
          onNotify={onNotify}
        />
      )}

      {/* TAB 2: PREFERÊNCIAS DE NOTIFICAÇÃO PUSH E VERIFICAÇÃO */}
      {subTab === 'notificacoes' && (
        <div className="space-y-5">
          <VerificationDeliveryStatusCard
            officeName={state.config.prest.nome}
            defaultEmail={state.config.prest.email}
            defaultPhone={state.config.prest.contato}
          />
          <NotificationPreferencesScreen
            permission={pushPermission}
            swReady={swReady}
            prefs={pushPrefs}
            history={pushHistory}
            statusMessage={pushStatusMessage}
            onToggleEnable={onToggleBrowserPush}
            onUpdatePrefs={onUpdateBrowserPushPrefs}
            onResetPrefs={onResetBrowserPushPrefs}
            onSaveConfirm={onSaveBrowserPushPrefs}
            onSendTest={onSendTestBrowserPush}
            onClearHistory={onClearPushHistory}
            onNavigateTarget={onNavigatePushTarget}
          />
        </div>
      )}

      {/* TAB 3: ALERTAS E LEMBRETES */}
      {subTab === 'alertas' && (
        <AlertRemindersSettingsSection
          state={state}
          today={today}
          canConfigure={canConfigure}
          driveUser={driveUser}
          hasDriveToken={hasDriveToken}
          onDriveSignIn={onDriveSignIn}
          onDriveTokenExpired={onDriveTokenExpired}
          onUpdateState={onUpdateState}
          onNotify={onNotify}
        />
      )}

      {/* TAB 3: IMPOSTOS PADRÃO */}
      {subTab === 'impostos' && (
        <div className="space-y-4">
          <div className="rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-white dark:bg-[#111F36] px-4 py-3 flex items-center gap-2.5 text-xs text-[#4B5A73] dark:text-[#B3BFD3]">
            <CalendarClock className="h-4 w-4 text-[#8C6A12] dark:text-[#D4A437] shrink-0" />
            <span>
              As datas padrão configuradas abaixo alimentam automaticamente os alertas de vencimento do Painel Geral e do Módulo Fiscal.
            </span>
          </div>

          <TaxDefaultsConfigSection
            taxDefaults={state.config.taxDefaults}
            taxToleranceDays={state.config.taxToleranceDays}
            today={today}
            onSaveTaxDefaults={handleSaveTaxDefaults}
            onNotify={onNotify}
          />
        </div>
      )}

      {/* TAB 3: GOOGLE DRIVE E PASTAS */}
      {subTab === 'drive' && (
        <section className="rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-white dark:bg-[#111F36] p-5 space-y-4">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="flex items-start gap-3">
              <div className="h-10 w-10 rounded-xl bg-[#0E7A4F]/15 text-[#0E7A4F] dark:text-[#4CC38A] flex items-center justify-center shrink-0">
                <HardDrive className="h-5 w-5" />
              </div>
              <div>
                <h3 className="text-sm font-extrabold text-[#0B1F40] dark:text-[#F1F3F8]">
                  Integração com Google Drive e Pastas por Cliente
                </h3>
                <p className="text-xs text-[#4B5A73] dark:text-[#B3BFD3] mt-0.5">
                  Conecte a conta Google do escritório para sincronizar automaticamente arquivos salvos na Área do Cliente, Folha e Recibos diretamente para a pasta vinculada de cada empresa.
                </p>
              </div>
            </div>

            <span
              className={`inline-flex items-center gap-1 rounded-lg px-2.5 py-1 text-xs font-bold shrink-0 ${
                driveUser && hasDriveToken
                  ? 'bg-[#0E7A4F]/15 text-[#0E7A4F] dark:text-[#4CC38A]'
                  : 'bg-[#F1F3F9] dark:bg-[#17263F] text-[#4B5A73] dark:text-[#B3BFD3]'
              }`}
            >
              {driveUser && hasDriveToken ? (
                <>
                  <CheckCircle2 className="h-3.5 w-3.5" />
                  Conectado ({driveUser.email})
                </>
              ) : (
                'Não conectado nesta sessão'
              )}
            </span>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-[#F8FAFD] dark:bg-[#0D192D] p-4">
            <div className="text-xs space-y-1">
              <div className="font-bold text-[#0B1F40] dark:text-[#F1F3F8]">
                {linkedDriveClients.length} de {activeClients.length} empresa(s) ativa(s) com pasta vinculada no Google Drive
              </div>
              <div className="text-[#4B5A73] dark:text-[#B3BFD3]">
                Você pode vincular pastas existentes ou criar subpastas exclusivas para cada cliente em um clique.
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {driveUser && hasDriveToken ? (
                <button
                  type="button"
                  onClick={() => void onDriveSignOut()}
                  className="rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-white dark:bg-[#111F36] px-3 py-2 text-xs font-bold text-[#B03A2E] dark:text-[#F07B6E] cursor-pointer"
                >
                  Desconectar conta Google
                </button>
              ) : (
                <GoogleSignInButton
                  label="Sign in with Google"
                  onClick={() => void onDriveSignIn()}
                />
              )}
              <button
                type="button"
                onClick={() => onOpenDriveModal(state.c[0]?.id || null)}
                className="inline-flex items-center gap-1.5 rounded-xl bg-[#0B1F40] dark:bg-[#D4A437] text-white dark:text-[#1A1305] px-4 py-2 text-xs font-bold hover:brightness-110 cursor-pointer whitespace-nowrap"
              >
                <HardDrive className="h-3.5 w-3.5" />
                Gerenciar pastas dos clientes
              </button>
            </div>
          </div>

          {linkedDriveClients.length > 0 && (
            <div className="divide-y divide-[#E0E4EC] dark:divide-[#22314D] rounded-xl border border-[#E0E4EC] dark:border-[#22314D]">
              {linkedDriveClients.map((c) => (
                <div
                  key={c.id}
                  className="px-4 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs"
                >
                  <div>
                    <span className="font-bold text-[#0B1F40] dark:text-[#F1F3F8]">{c.nome}</span>
                    <span className="text-[#4B5A73] dark:text-[#B3BFD3]">
                      {' · '}Pasta: <strong>{c.driveFolder?.folderName}</strong>
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={() => onOpenDriveModal(c.id)}
                    className="text-xs font-bold text-[#8C6A12] dark:text-[#D4A437] hover:underline cursor-pointer"
                  >
                    Alterar pasta
                  </button>
                </div>
              ))}
            </div>
          )}
        </section>
      )}

      {/* TAB 4: BACKUP DE ESTADO + PUBLICAÇÃO VERCEL / GITHUB */}
      {subTab === 'backup' && (
        <div className="space-y-4">
          <VercelBaseSyncCard
            state={state}
            authUsers={authUsers}
            canConfigure={canConfigure}
            onSelectLocalFileToReplace={() => restoreInputRef.current?.click()}
            onPrepareRestoreFromRaw={handlePrepareRestoreFromRaw}
            onRollbackPreSync={onRollbackPreSync}
            onAuditAction={(action) => onUpdateState((prev) => prev, action)}
            onNotify={onNotify}
          />

          <section className="rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-white dark:bg-[#111F36] p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-start gap-3">
                <div className="h-10 w-10 rounded-xl bg-[#0B1F40] text-[#D4A437] dark:bg-[#17263F] flex items-center justify-center shrink-0">
                  <DatabaseBackup className="h-5 w-5" />
                </div>
                <div>
                  <h3 className="text-sm font-extrabold text-[#0B1F40] dark:text-[#F1F3F8]">
                    Backup Local em Arquivo JSON & Restauração Segura
                  </h3>
                  <p className="text-xs text-[#4B5A73] dark:text-[#B3BFD3]">
                    Baixe uma cópia integral de clientes, lançamentos financeiros, contratos, documentos, departamento pessoal, módulo contábil/fiscal, chamados e usuários para guardar em segurança ou migrar de equipamento.
                  </p>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={handleBackup}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-[#0B1F40] dark:bg-[#D4A437] text-white dark:text-[#1A1305] px-4 py-2 text-xs font-bold hover:brightness-110 transition cursor-pointer whitespace-nowrap"
                >
                  <Download className="h-3.5 w-3.5" />
                  Exportar Backup JSON
                </button>
                <button
                  type="button"
                  onClick={() => restoreInputRef.current?.click()}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-[#F1F3F9] dark:bg-[#17263F] px-4 py-2 text-xs font-bold hover:brightness-95 transition cursor-pointer whitespace-nowrap"
                >
                  <Upload className="h-3.5 w-3.5" />
                  Restaurar JSON local
                </button>
                <input
                  ref={restoreInputRef}
                  type="file"
                  accept="application/json,.json"
                  className="hidden"
                  onChange={handleSelectRestoreFile}
                />
              </div>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
              <div className="rounded-xl bg-[#F4F6FA] dark:bg-[#0D192D] px-3 py-2.5">
                <span className="block text-[#4B5A73] dark:text-[#B3BFD3]">Clientes / Empresas</span>
                <strong className="text-base font-mono-num">{state.c.length}</strong>
              </div>
              <div className="rounded-xl bg-[#F4F6FA] dark:bg-[#0D192D] px-3 py-2.5">
                <span className="block text-[#4B5A73] dark:text-[#B3BFD3]">Financeiro / Contratos</span>
                <strong className="text-base font-mono-num">
                  {state.l.length + state.m.length}
                </strong>
              </div>
              <div className="rounded-xl bg-[#F4F6FA] dark:bg-[#0D192D] px-3 py-2.5">
                <span className="block text-[#4B5A73] dark:text-[#B3BFD3]">Docs / Pessoal / Fiscal</span>
                <strong className="text-base font-mono-num">
                  {state.d.length +
                    (state.hrEmployees || []).length +
                    (state.fiscalInvoices || []).length}
                </strong>
              </div>
              <div className="rounded-xl bg-[#F4F6FA] dark:bg-[#0D192D] px-3 py-2.5">
                <span className="block text-[#4B5A73] dark:text-[#B3BFD3]">Equipe / Auditoria</span>
                <strong className="text-base font-mono-num">
                  {state.team.length} · {state.audit.length} reg.
                </strong>
              </div>
            </div>
          </section>

          <DriveStateBackupCard
            state={state}
            authUsers={authUsers}
            driveUser={driveUser}
            hasDriveToken={hasDriveToken}
            canConfigureSchedule={canConfigure}
            onDriveSignIn={onDriveSignIn}
            onDriveTokenExpired={onDriveTokenExpired}
            onAutoRestoreFromDrive={onAutoRestoreFromDrive}
            onUpdateState={onUpdateState}
            onAuditExport={(filename, folderName) =>
              onUpdateState(
                (prev) => prev,
                `Exportou Backup de Estado (${filename}) para o Google Drive (${folderName})`,
              )
            }
            onExecuteScheduledExport={onExecuteScheduledExport}
            onRestoreFromJsonText={handlePrepareRestoreFromRaw}
            onNotify={onNotify}
          />
        </div>
      )}

      {/* Restore Confirmation Modal */}
      <Modal
        open={Boolean(restorePreview)}
        title="Confirmar restauração de Backup de Estado"
        onClose={() => setRestorePreview(null)}
        maxWidthClass="max-w-lg"
      >
        {restorePreview && (
          <div className="space-y-4">
            <div className="rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-[#F8FAFD] dark:bg-[#0D192D] p-3 text-xs space-y-1.5">
              <div>
                <span className="text-[#4B5A73] dark:text-[#B3BFD3]">Arquivo:</span>{' '}
                <strong className="text-[#0B1F40] dark:text-[#F1F3F8]">
                  {restorePreview.fileName}
                </strong>
              </div>
              {restorePreview.summary.exportedAt && (
                <div>
                  <span className="text-[#4B5A73] dark:text-[#B3BFD3]">Gerado em:</span>{' '}
                  <strong className="font-mono-num">
                    {formatDate(restorePreview.summary.exportedAt.slice(0, 10))}
                  </strong>
                </div>
              )}
              <div className="grid grid-cols-2 gap-2 pt-1">
                <div className="rounded-lg bg-white dark:bg-[#111F36] border border-[#E0E4EC] dark:border-[#22314D] px-2.5 py-1.5">
                  <span className="block text-[10px] text-[#4B5A73] dark:text-[#B3BFD3]">
                    Clientes / Empresas
                  </span>
                  <strong className="font-mono-num text-[#0B1F40] dark:text-[#F1F3F8]">
                    {restorePreview.summary.clients}
                  </strong>
                </div>
                <div className="rounded-lg bg-white dark:bg-[#111F36] border border-[#E0E4EC] dark:border-[#22314D] px-2.5 py-1.5">
                  <span className="block text-[10px] text-[#4B5A73] dark:text-[#B3BFD3]">
                    Usuários / Equipe
                  </span>
                  <strong className="font-mono-num text-[#0B1F40] dark:text-[#F1F3F8]">
                    {restorePreview.summary.authUsersCount} acessos · {restorePreview.summary.teamMembers} equipe
                  </strong>
                </div>
                <div className="rounded-lg bg-white dark:bg-[#111F36] border border-[#E0E4EC] dark:border-[#22314D] px-2.5 py-1.5">
                  <span className="block text-[10px] text-[#4B5A73] dark:text-[#B3BFD3]">
                    Contas a Receber
                  </span>
                  <strong className="font-mono-num text-emerald-700 dark:text-emerald-300">
                    {restorePreview.summary.receivablesCount} ({brl(restorePreview.summary.totalReceivablesValue)})
                  </strong>
                </div>
                <div className="rounded-lg bg-white dark:bg-[#111F36] border border-[#E0E4EC] dark:border-[#22314D] px-2.5 py-1.5">
                  <span className="block text-[10px] text-[#4B5A73] dark:text-[#B3BFD3]">
                    Contas a Pagar
                  </span>
                  <strong className="font-mono-num text-rose-700 dark:text-rose-300">
                    {restorePreview.summary.payablesCount} ({brl(restorePreview.summary.totalPayablesValue)})
                  </strong>
                </div>
                <div className="rounded-lg bg-white dark:bg-[#111F36] border border-[#E0E4EC] dark:border-[#22314D] px-2.5 py-1.5">
                  <span className="block text-[10px] text-[#4B5A73] dark:text-[#B3BFD3]">
                    Contratos / Fornecedores
                  </span>
                  <strong className="font-mono-num text-[#0B1F40] dark:text-[#F1F3F8]">
                    {restorePreview.summary.contracts} · {restorePreview.summary.suppliers}
                  </strong>
                </div>
                <div className="rounded-lg bg-white dark:bg-[#111F36] border border-[#E0E4EC] dark:border-[#22314D] px-2.5 py-1.5">
                  <span className="block text-[10px] text-[#4B5A73] dark:text-[#B3BFD3]">
                    Documentos / Anexos
                  </span>
                  <strong className="font-mono-num text-[#0B1F40] dark:text-[#F1F3F8]">
                    {restorePreview.summary.documents} docs · {restorePreview.summary.embeddedBlobsCount} anexos
                  </strong>
                </div>
              </div>
            </div>

            <p className="text-xs text-[#B03A2E] dark:text-[#F07B6E] font-semibold">
              Atenção: confirmar esta importação substituirá a base antiga deste navegador por
              todas as informações deste pacote (um backup de segurança automático é salvo antes da
              substituição).
            </p>

            <div className="flex justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={() => setRestorePreview(null)}
                className="rounded-xl border border-[#E0E4EC] dark:border-[#22314D] px-4 py-2 text-xs font-bold cursor-pointer"
              >
                Cancelar
              </button>
              <button
                type="button"
                data-testid="btn-confirm-restore-snapshot"
                onClick={() => void handleConfirmRestore()}
                className="rounded-xl bg-[#0B1F40] dark:bg-[#D4A437] text-white dark:text-[#1A1305] px-4 py-2 text-xs font-extrabold hover:brightness-110 cursor-pointer"
              >
                Confirmar e substituir base
              </button>
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
}
