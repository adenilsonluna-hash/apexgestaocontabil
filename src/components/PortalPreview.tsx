import { DragEvent, useMemo, useRef, useState } from 'react';
import {
  ArrowDownCircle,
  ArrowDownUp,
  ArrowRight,
  ArrowUpCircle,
  BarChart3,
  BookOpen,
  Briefcase,
  Building2,
  CalendarClock,
  CheckCircle2,
  ClipboardList,
  FileCheck2,
  FileSignature,
  FileSpreadsheet,
  FolderOpen,
  Image as ImageIcon,
  Mail,
  MessageSquare,
  Newspaper,
  PenTool,
  Phone,
  ReceiptText,
  Search,
  ShieldCheck,
  TrendingUp,
  Truck,
  Upload,
  UserPlus,
  Users,
  Wallet,
  X,
} from 'lucide-react';
import { AppState, Client, ClientUploadItem, DocumentItem } from '../types/apex';
import {
  buildClientPortalSnapshot,
  buildWhatsAppUrl,
  getClientInfo,
  getDocCategory,
} from '../utils/finance';
import { buildClientPortalSummaryMetrics } from '../utils/executivePresentation';
import { buildClientRealityFinancialSeries } from '../utils/clientRealityMetrics';
import { brl, fileExtension, formatDate, formatFileSize, formatReference, todayIso } from '../utils/format';
import { getGreetingByHour } from '../utils/clientEngagement';
import {
  canClientAccessModule,
  canClientPerformAction,
  CONFERENCE_LABELS,
  sanitizeClientForPortal,
} from '../utils/governancePermissions';
import {
  filterClientBills,
  filterClientCashEntries,
  getClientActionablePendencies,
  summarizeClientBills,
  summarizeClientCashFlow,
} from '../utils/clientPortalWorkspace';
import { TAX_REGIME_LABELS, TAX_REGIME_SHORT_LABELS } from '../utils/regimeObligations';
import { getHrDashboardStats } from '../utils/hr';
import { formatSloganText } from '../utils/brandMedia';
import { downloadDocumentWithRecovery } from '../utils/documentRecovery';
import { BrandCustomizationModal } from './BrandCustomizationModal';
import { BrandLogo } from './BrandLogo';
import { CashFlowLineChart } from './CashFlowLineChart';
import { ClientRadarHub } from './ClientRadarHub';
import { OwnManualSignatureModal } from './OwnManualSignatureModal';
import { useSigningUser } from '../contexts/SigningUserContext';
import { isUserManualSignatureAuthorizedForCompany } from '../utils/userManualSignature';
import { ClientFinancialHubDashboard } from './ClientFinancialHubDashboard';
import { ClientFinancialPortalWorkspace } from './ClientFinancialPortalWorkspace';
import { ClientPlansAndContractsPanel } from './ClientPlansAndContractsPanel';
import { ClientReceivedQuotesSection } from './ClientReceivedQuotesSection';
import {
  DEFAULT_RADAR_CURATION_CATALOG,
  isClientRadarEnabled,
  resolveClientVisibleRadarItems,
} from '../utils/documentTemplates';
import { recordRadarConsumptionEvent } from '../utils/radarNiches';
import {
  CalendarAgendaRow,
  ExecutiveDonutRing,
  ExecutiveTonalKpiCard,
} from './ExecutiveDashboardWidgets';
import { PreviewTarget } from './FilePreviewModal';
import { HrWorkspace } from './HrWorkspace';
import { QuotesWorkspace } from './QuotesWorkspace';
import { ReceiptsHubWorkspace } from './ReceiptsHubWorkspace';
import { StatusLabel } from './StatusBadge';
import { SuppliersWorkspace } from './SuppliersWorkspace';
import { CompanyCustomersWorkspace } from './CompanyCustomersWorkspace';
import { resolveCompanyCustomersForCompany } from '../utils/companyCustomers';
import { ClientHelpCenterWorkspace } from './ClientHelpCenterWorkspace';
import { resolveVisibleClientTutorials } from '../utils/tutorialCatalog';
import { UnifiedReportsCenterPanel } from './UnifiedReportsCenterPanel';

import { resolvePortalSettlementActor } from '../utils/clientSettlementAudit';

interface PortalPreviewProps {
  client: Client;
  state: AppState;
  actorName?: string;
  isPreviewOnly?: boolean;
  onPreviewFile: (target: PreviewTarget) => void;
  onUploadFiles?: (files: FileList, docTypeId: string) => Promise<void>;
  onDeleteUpload?: (uploadId: string) => void;
  onUpdateState?: (updater: (prev: AppState) => AppState, auditAction?: string) => void;
  onNotify: (msg: string, isOk?: boolean) => void;
}

type CentralHubTab = 'guias' | 'docs' | 'envios' | 'parcelas' | 'recibos';

const SIT_MAP = {
  dia: { tone: 'success' as const, label: 'Em dia' },
  atraso: { tone: 'danger' as const, label: 'Em atraso' },
  sem: { tone: 'warning' as const, label: 'Sem cobranças' },
  inativo: { tone: 'neutral' as const, label: 'Inativo' },
};

export function PortalPreview({
  client,
  state,
  actorName,
  isPreviewOnly = false,
  onPreviewFile,
  onUploadFiles,
  onDeleteUpload,
  onUpdateState,
  onNotify,
}: PortalPreviewProps) {
  const today = todayIso();
  const greeting = getGreetingByHour();
  const cInfo = getClientInfo(client, state.l, today);
  const safeClient = useMemo(() => sanitizeClientForPortal(client), [client]);
  const effectivePortalActorName = resolvePortalSettlementActor(actorName, safeClient);
  const snapshot = buildClientPortalSnapshot(client, cInfo.permissions, state, today);
  const portalSummary = useMemo(
    () => buildClientPortalSummaryMetrics(client, state, today),
    [client, state, today],
  );
  const clientReality = useMemo(
    () =>
      buildClientRealityFinancialSeries(
        client.id,
        state.bookkeepingEntries,
        state.clientFinancialBills,
        today,
        6,
      ),
    [client.id, state.bookkeepingEntries, state.clientFinancialBills, today],
  );

  const [portalTab, setPortalTab] = useState<
    | 'geral'
    | 'painel_financeiro'
    | 'pendencias'
    | 'relatorios'
    | 'entradas_saidas'
    | 'contas_pagar'
    | 'contas_receber'
    | 'clientes'
    | 'fornecedores'
    | 'cadastro'
    | 'plano_contrato'
    | 'recibos'
    | 'orcamentos'
    | 'experiencia'
    | 'rh'
    | 'ajuda'
  >('geral');
  const [openNewCustomerSignal, setOpenNewCustomerSignal] = useState(0);
  const [chartSourceOverride, setChartSourceOverride] = useState<'fluxo_caixa' | 'contas' | null>(null);
  const [hubTab, setHubTab] = useState<CentralHubTab>('guias');
  const [hubSearch, setHubSearch] = useState('');
  const [guideStatusFilter, setGuideStatusFilter] = useState<'todas' | 'pendentes' | 'vencidas' | 'pagas'>('todas');
  const [docTypeFilter, setDocTypeFilter] = useState<string>('');
  const [pendencyFilter, setPendencyFilter] = useState<'todas' | 'atraso' | 'prazo'>('todas');
  const [uploadDocType, setUploadDocType] = useState(snapshot.docTypes[0]?.id || 'outros');
  const [dragging, setDragging] = useState(false);
  const { currentUser: signingUser, isInternalOfficeUser } = useSigningUser();
  const [brandModalOpen, setBrandModalOpen] = useState(false);
  const [ownSignatureModalOpen, setOwnSignatureModalOpen] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const centralHubRef = useRef<HTMLElement>(null);

  if (!cInfo.acesso) {
    return (
      <div className="rounded-2xl border border-[#D8E1EE] dark:border-[#1B3050] bg-white dark:bg-[#0D1B33] p-8 text-center text-sm text-[#4A5E7A] dark:text-[#9DB2CE]">
        Acesso ao portal bloqueado{cInfo.ativo ? '' : ' (cadastro inativo)'}. Libere em Permissões.
      </div>
    );
  }

  const guides = snapshot.documents
    .filter((d) => getDocCategory(d) === 'guia')
    .sort((a, b) => (a.venc || '').localeCompare(b.venc || ''));
  const docs = snapshot.documents
    .filter((d) => getDocCategory(d) === 'doc')
    .sort((a, b) => (a.tp || '').localeCompare(b.tp || ''));
  const receipts = snapshot.documents.filter((d) => getDocCategory(d) === 'recibo');
  const missingTypes = snapshot.docTypes.filter(
    (t) => !docs.some((d) => d.tp === t.id),
  );
  const clientUploads = (state.clientUploads || []).filter((u) => u.cli === client.id);

  const typeLabel = (id?: string) =>
    snapshot.docTypes.find((t) => t.id === id)?.nome || 'Outros documentos';

  const handleDownloadDoc = async (doc: DocumentItem | ClientUploadItem) => {
    const name = 'nome' in doc ? doc.nome : doc.n;
    const rawUrl = 'url' in doc ? doc.url : doc.u;
    try {
      const result = await downloadDocumentWithRecovery(state, {
        name,
        url: rawUrl,
        aid: doc.aid,
        docId: doc.id,
        driveWebViewLink: doc.driveWebViewLink,
      });
      if (result.recovered) {
        onNotify(`Arquivo "${result.effectiveName}" restaurado e baixado com sucesso.`, true);
      }
    } catch {
      onNotify('Não foi possível baixar o arquivo.');
    }
  };

  const handleDrop = async (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setDragging(false);
    if (e.dataTransfer.files?.length && onUploadFiles) {
      await onUploadFiles(e.dataTransfer.files, uploadDocType);
    }
  };

  const sit = SIT_MAP[snapshot.sit];
  const canDownloadDocs = canClientPerformAction(client, state.config.padrao, 'baixarDocumentos');
  const canSendDocs =
    snapshot.perm.up && canClientPerformAction(client, state.config.padrao, 'enviarDocumentos', 'documentos');
  const canDeleteUploads = canClientPerformAction(client, state.config.padrao, 'excluir', 'documentos');
  const canViewFinance = snapshot.perm.parc && canClientAccessModule(client, state.config.padrao, 'financeiro');
  const canViewGuides = snapshot.perm.gui && canClientAccessModule(client, state.config.padrao, 'fiscal');
  const canViewDocs = snapshot.perm.doc && canClientAccessModule(client, state.config.padrao, 'documentos');
  const canViewHr = snapshot.perm.rh && canClientAccessModule(client, state.config.padrao, 'pessoal');
  const canViewChecklist = canClientAccessModule(client, state.config.padrao, 'obrigacoes');
  const canViewReports =
    (canClientAccessModule(client, state.config.padrao, 'relatorios') ||
      canClientAccessModule(client, state.config.padrao, 'balancos')) &&
    canClientPerformAction(client, state.config.padrao, 'consultarRelatorios');
  const canViewProfile = canClientAccessModule(client, state.config.padrao, 'cadastro');
  const canEmitRec =
    Boolean(snapshot.perm.emitRec) && canClientAccessModule(client, state.config.padrao, 'emissoes');
  const canEmitOrc =
    Boolean(snapshot.perm.emitOrc) && canClientAccessModule(client, state.config.padrao, 'emissoes');
  const canViewCashFlow =
    Boolean(snapshot.perm.entradaSaida) &&
    canClientAccessModule(client, state.config.padrao, 'entradas_saidas');
  const canViewPayables =
    Boolean(snapshot.perm.contasPagar) &&
    canClientAccessModule(client, state.config.padrao, 'contas_pagar');
  const canViewReceivables =
    Boolean(snapshot.perm.contasReceber) &&
    canClientAccessModule(client, state.config.padrao, 'contas_receber');
  const canViewSuppliers =
    Boolean(snapshot.perm.fornecedores) &&
    canClientAccessModule(client, state.config.padrao, 'fornecedores');
  const canViewCustomers =
    Boolean(snapshot.perm.clientes ?? true) &&
    canClientAccessModule(client, state.config.padrao, 'clientes');

  const canCreateCashFlow = canClientPerformAction(client, state.config.padrao, 'cadastrar', 'entradas_saidas');
  const canEditCashFlow = canClientPerformAction(client, state.config.padrao, 'editar', 'entradas_saidas');
  const canDeleteCashFlow = canClientPerformAction(client, state.config.padrao, 'excluir', 'entradas_saidas');

  const canCreatePayables = canClientPerformAction(client, state.config.padrao, 'cadastrar', 'contas_pagar');
  const canEditPayables = canClientPerformAction(client, state.config.padrao, 'editar', 'contas_pagar');
  const canDeletePayables = canClientPerformAction(client, state.config.padrao, 'excluir', 'contas_pagar');

  const canCreateReceivables = canClientPerformAction(client, state.config.padrao, 'cadastrar', 'contas_receber');
  const canEditReceivables = canClientPerformAction(client, state.config.padrao, 'editar', 'contas_receber');
  const canDeleteReceivables = canClientPerformAction(client, state.config.padrao, 'excluir', 'contas_receber');

  const canCreateCustomers = canClientPerformAction(client, state.config.padrao, 'cadastrar', 'clientes');
  const canEditCustomers = canClientPerformAction(client, state.config.padrao, 'editar', 'clientes');
  const canDeleteCustomers = canClientPerformAction(client, state.config.padrao, 'excluir', 'clientes');
  const companyCustomersCount = resolveCompanyCustomersForCompany(state, client.id).length;

  const canCreateSuppliers = canClientPerformAction(client, state.config.padrao, 'cadastrar', 'fornecedores');
  const canEditSuppliers = canClientPerformAction(client, state.config.padrao, 'editar', 'fornecedores');
  const canDeleteSuppliers = canClientPerformAction(client, state.config.padrao, 'excluir', 'fornecedores');
  const clientSuppliersCount = (state.suppliers || []).filter(
    (s) => s.cli === client.id && s.visivelPortal !== false,
  ).length;

  // Strictly client-actionable pendencies (requested by accountant / awaiting client action)
  const clientPendencies = useMemo(
    () => getClientActionablePendencies(state, client, today),
    [state, client, today],
  );
  const openClientPendenciesCount = clientPendencies.length;

  const releasedReportDocs = docs.filter(
    (d) =>
      d.tp === 'balanco' ||
      /relat|balan|dre|demonstra|apura[cç][aã]o|resumo/i.test(`${d.nome} ${d.desc || ''}`),
  );

  const clientCashSummary = useMemo(
    () => summarizeClientCashFlow(filterClientCashEntries(state.bookkeepingEntries, client.id)),
    [state.bookkeepingEntries, client.id],
  );
  const clientPayablesSummary = useMemo(
    () =>
      summarizeClientBills(
        filterClientBills(state.clientFinancialBills, client.id, 'pagar', 'todos', today),
        today,
      ),
    [state.clientFinancialBills, client.id, today],
  );
  const clientReceivablesSummary = useMemo(
    () =>
      summarizeClientBills(
        filterClientBills(state.clientFinancialBills, client.id, 'receber', 'todos', today),
        today,
      ),
    [state.clientFinancialBills, client.id, today],
  );

  const canViewRadar = isClientRadarEnabled(client);
  const authorizedClientTutorialsCount = useMemo(
    () =>
      resolveVisibleClientTutorials({
        client,
        defaultPerms: state.config.padrao,
      }).tutorials.length,
    [client, state.config.padrao],
  );
  const isManualRadarMode = client.radarConfig?.curationMode === 'manual';
  const radarManualCount = isManualRadarMode
    ? (client.radarConfig?.selectedUrls || []).length ||
      resolveClientVisibleRadarItems(
        client,
        DEFAULT_RADAR_CURATION_CATALOG,
        state.radarNicheTagsByUrl,
        state.config.radarNiches,
      ).length
    : 0;

  const activePortalTab =
    portalTab === 'rh' && !canViewHr
      ? 'geral'
      : portalTab === 'pendencias' && !canViewChecklist
        ? 'geral'
        : portalTab === 'relatorios' && !canViewReports
          ? 'geral'
          : portalTab === 'entradas_saidas' && !canViewCashFlow
            ? 'geral'
            : portalTab === 'contas_pagar' && !canViewPayables
              ? 'geral'
              : portalTab === 'contas_receber' && !canViewReceivables
                ? 'geral'
                : portalTab === 'clientes' && !canViewCustomers
                  ? 'geral'
                  : portalTab === 'fornecedores' && !canViewSuppliers
                    ? 'geral'
                  : portalTab === 'cadastro' && !canViewProfile
                  ? 'geral'
                  : portalTab === 'recibos' && !canEmitRec
                    ? 'geral'
                    : portalTab === 'orcamentos' && !canEmitOrc
                      ? 'geral'
                      : portalTab === 'experiencia' && !canViewRadar
                        ? 'geral'
                        : portalTab;

  const availableHubTabs: Array<{
    id: CentralHubTab;
    label: string;
    count?: number;
    icon: typeof FileCheck2;
  }> = [
    ...(canViewGuides ? [{ id: 'guias' as const, label: 'Guias', count: guides.length, icon: FileCheck2 }] : []),
    ...(canViewDocs ? [{ id: 'docs' as const, label: 'Documentos', count: docs.length, icon: FolderOpen }] : []),
    ...(canSendDocs && !isPreviewOnly && onUploadFiles
      ? [{ id: 'envios' as const, label: 'Enviar Arquivos', count: clientUploads.length, icon: Upload }]
      : []),
    ...(canViewFinance
      ? [{ id: 'parcelas' as const, label: 'Parcelas', count: snapshot.installments.length, icon: Wallet }]
      : []),
    ...(snapshot.perm.rec ? [{ id: 'recibos' as const, label: 'Recibos', count: receipts.length, icon: ReceiptText }] : []),
  ];

  const activeHubTab: CentralHubTab = availableHubTabs.some((t) => t.id === hubTab)
    ? hubTab
    : availableHubTabs[0]?.id || 'guias';

  const jumpToHubTab = (tab: CentralHubTab) => {
    setPortalTab('geral');
    setHubTab(tab);
    setTimeout(() => {
      centralHubRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }, 35);
  };

  const hrStats = getHrDashboardStats(state.hrEmployees || [], state.hrRequests || [], client.id);
  const clientSlogan = formatSloganText(client.brand?.slogan, client.brand?.sloganCase);
  const hasCompanyFinanceModules = canViewCashFlow || canViewPayables || canViewReceivables;
  const effectiveChartSource =
    chartSourceOverride === 'contas' && clientReality.hasBillsActivity
      ? 'contas'
      : chartSourceOverride === 'fluxo_caixa' && clientReality.hasCashActivity
        ? 'fluxo_caixa'
        : clientReality.preferredSource;
  const activeChartSeries =
    effectiveChartSource === 'contas' ? clientReality.billsSeries : clientReality.cashSeries;

  return (
    <div className="space-y-5">
      {/* 1. Compact Executive Client Portal Header */}
      <section
        aria-label="Portal Exclusivo da Empresa"
        data-testid="portal-company-hero"
        className="apex-hero-executive rounded-xl px-4 py-3.5 sm:px-5 sm:py-4 text-slate-900 dark:text-slate-100 space-y-3"
      >
        <div className="relative z-10 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <BrandLogo
              brand={client.brand}
              companyName={snapshot.nome}
              showText={false}
              className="h-10 w-10 shrink-0"
            />
            <div className="min-w-0">
              <div className="text-[11px] font-semibold text-[#475569] dark:text-[#DCE7F7] flex flex-wrap items-center gap-x-2">
                <span className="uppercase tracking-[0.12em] font-extrabold text-[#0F766E] dark:text-[#5EEAD4]">
                  Portal do Cliente
                </span>
                <span aria-hidden="true" className="text-[#94A3B8] dark:text-white/35">·</span>
                <span>{TAX_REGIME_SHORT_LABELS[safeClient.regime || 'simples_nacional']}</span>
                {safeClient.doc && (
                  <>
                    <span aria-hidden="true" className="text-[#94A3B8] dark:text-white/35">·</span>
                    <span className="font-mono-num">{safeClient.doc}</span>
                  </>
                )}
              </div>
              <div className="flex flex-wrap items-baseline gap-x-2.5 mt-0.5">
                <h3 className="font-display text-lg sm:text-xl font-extrabold tracking-tight text-[#0F172A] dark:text-white truncate">
                  {greeting}, {snapshot.nome}
                </h3>
                {clientSlogan && (
                  <span className="text-xs font-bold text-[#0F766E] dark:text-[#F5D67B] truncate">{clientSlogan}</span>
                )}
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <div className="rounded-lg border border-[#CBD5E1] dark:border-white/18 bg-white/90 dark:bg-white/10 px-2.5 py-1 text-xs shadow-xs">
              <span className="text-[#475569] dark:text-[#DCE7F7] mr-1.5">Situação:</span>
              <span
                className={`font-extrabold ${
                  snapshot.sit === 'dia'
                    ? 'text-[#047857] dark:text-[#6EE7B7]'
                    : snapshot.sit === 'atraso'
                      ? 'text-[#B91C1C] dark:text-[#FCA5A5]'
                      : 'text-[#9A5B04] dark:text-[#FDE047]'
                }`}
              >
                {sit.label}
              </span>
            </div>
            {signingUser && (
              <button
                type="button"
                data-testid="portal-own-signature-btn"
                onClick={() => setOwnSignatureModalOpen(true)}
                className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1 text-xs font-bold transition cursor-pointer whitespace-nowrap shadow-xs ${
                  isUserManualSignatureAuthorizedForCompany({
                    company: safeClient,
                    isInternalOfficeUser,
                  })
                    ? signingUser.assinaturaManualUrl
                      ? 'border-[#86EFAC] dark:border-[#34D399]/45 bg-[#ECFDF5] dark:bg-[#0E7A54]/30 text-[#065F46] dark:text-[#86EFAC]'
                      : 'border-[#CBD5E1] dark:border-white/18 bg-white/90 dark:bg-white/10 text-[#0F172A] dark:text-white hover:border-[#0D9488]'
                    : 'border-[#CBD5E1] dark:border-white/18 bg-slate-50 dark:bg-white/5 text-[#64748B] dark:text-slate-400'
                }`}
              >
                <PenTool className="h-3.5 w-3.5" />
                <span>
                  {isUserManualSignatureAuthorizedForCompany({
                    company: safeClient,
                    isInternalOfficeUser,
                  })
                    ? signingUser.assinaturaManualUrl
                      ? 'Minha assinatura'
                      : 'Assinatura manual'
                    : 'Assinatura (Master)'}
                </span>
              </button>
            )}
            {!isPreviewOnly && onUpdateState && (
              <button
                type="button"
                onClick={() => setBrandModalOpen(true)}
                className="inline-flex items-center gap-1.5 rounded-lg border border-[#99F6E4] dark:border-[#E8C15A]/45 bg-[#F0FDFA] dark:bg-[#D4A437]/15 px-2.5 py-1 text-xs font-bold text-[#0F766E] dark:text-[#F5D67B] hover:bg-[#CCFBF1] dark:hover:bg-[#D4A437]/25 transition cursor-pointer whitespace-nowrap shadow-xs"
              >
                <ImageIcon className="h-3.5 w-3.5" />
                Logo e slogan
              </button>
            )}
          </div>
        </div>

        {/* Clean Single-Strip Module Navigation */}
        <div className="relative z-10 pt-2.5 border-t border-[#DCE6EC] dark:border-white/15">
          <div className="inline-flex flex-wrap rounded-xl bg-[#EEF4F7] dark:bg-[#071429]/75 p-1 border border-[#D8E5EB] dark:border-white/12 gap-1">
            <button
              type="button"
              onClick={() => setPortalTab('geral')}
              className={`px-3 py-1.5 rounded-lg text-xs font-extrabold transition cursor-pointer whitespace-nowrap ${
                activePortalTab === 'geral'
                  ? 'apex-nav-active'
                  : 'text-[#334155] dark:text-[#DCE7F7] hover:text-[#0F172A] dark:hover:text-white hover:bg-white/80 dark:hover:bg-white/10'
              }`}
            >
              Visão Geral
            </button>

            {hasCompanyFinanceModules && (
              <button
                type="button"
                data-testid="portal-tab-painel-financeiro"
                onClick={() => setPortalTab('painel_financeiro')}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-extrabold transition cursor-pointer whitespace-nowrap ${
                  activePortalTab === 'painel_financeiro'
                    ? 'apex-nav-active'
                    : 'text-[#334155] dark:text-[#DCE7F7] hover:text-[#0F172A] dark:hover:text-white hover:bg-white/80 dark:hover:bg-white/10'
                }`}
              >
                <Wallet className="h-3.5 w-3.5" />
                <span>Painel Financeiro</span>
              </button>
            )}

            {canViewChecklist && (
              <button
                type="button"
                onClick={() => setPortalTab('pendencias')}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-extrabold transition cursor-pointer whitespace-nowrap ${
                  activePortalTab === 'pendencias'
                    ? 'apex-nav-active'
                    : 'text-[#334155] dark:text-[#DCE7F7] hover:text-[#0F172A] dark:hover:text-white hover:bg-white/80 dark:hover:bg-white/10'
                }`}
              >
                <ClipboardList className="h-3.5 w-3.5" />
                <span>Pendências</span>
                {openClientPendenciesCount > 0 && (
                  <span className="font-mono-num text-[11px] opacity-90">
                    ({openClientPendenciesCount})
                  </span>
                )}
              </button>
            )}

            {canViewReports && (
              <button
                type="button"
                onClick={() => setPortalTab('relatorios')}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-extrabold transition cursor-pointer whitespace-nowrap ${
                  activePortalTab === 'relatorios'
                    ? 'apex-nav-active'
                    : 'text-[#334155] dark:text-[#DCE7F7] hover:text-[#0F172A] dark:hover:text-white hover:bg-white/80 dark:hover:bg-white/10'
                }`}
              >
                <BarChart3 className="h-3.5 w-3.5" />
                <span>Relatórios</span>
              </button>
            )}

            {canViewCashFlow && (
              <button
                type="button"
                onClick={() => setPortalTab('entradas_saidas')}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-extrabold transition cursor-pointer whitespace-nowrap ${
                  activePortalTab === 'entradas_saidas'
                    ? 'apex-nav-active'
                    : 'text-[#334155] dark:text-[#DCE7F7] hover:text-[#0F172A] dark:hover:text-white hover:bg-white/80 dark:hover:bg-white/10'
                }`}
              >
                <ArrowDownUp className="h-3.5 w-3.5" />
                <span>Fluxo de Caixa</span>
              </button>
            )}

            {canViewPayables && (
              <button
                type="button"
                onClick={() => setPortalTab('contas_pagar')}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-extrabold transition cursor-pointer whitespace-nowrap ${
                  activePortalTab === 'contas_pagar'
                    ? 'apex-nav-active'
                    : 'text-[#334155] dark:text-[#DCE7F7] hover:text-[#0F172A] dark:hover:text-white hover:bg-white/80 dark:hover:bg-white/10'
                }`}
              >
                <ArrowDownCircle className="h-3.5 w-3.5" />
                <span>Contas a Pagar</span>
              </button>
            )}

            {canViewReceivables && (
              <button
                type="button"
                onClick={() => setPortalTab('contas_receber')}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-extrabold transition cursor-pointer whitespace-nowrap ${
                  activePortalTab === 'contas_receber'
                    ? 'apex-nav-active'
                    : 'text-[#334155] dark:text-[#DCE7F7] hover:text-[#0F172A] dark:hover:text-white hover:bg-white/80 dark:hover:bg-white/10'
                }`}
              >
                <ArrowUpCircle className="h-3.5 w-3.5" />
                <span>Contas a Receber</span>
              </button>
            )}

            {canViewCustomers && (
              <button
                type="button"
                data-testid="portal-tab-clientes"
                onClick={() => setPortalTab('clientes')}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-extrabold transition cursor-pointer whitespace-nowrap ${
                  activePortalTab === 'clientes'
                    ? 'apex-nav-active'
                    : 'text-[#334155] dark:text-[#DCE7F7] hover:text-[#0F172A] dark:hover:text-white hover:bg-white/80 dark:hover:bg-white/10'
                }`}
              >
                <Users className="h-3.5 w-3.5" />
                <span>Clientes</span>
                <span className="font-mono-num text-[11px] opacity-90">
                  ({companyCustomersCount})
                </span>
              </button>
            )}

            {canViewSuppliers && (
              <button
                type="button"
                data-testid="portal-tab-fornecedores"
                onClick={() => setPortalTab('fornecedores')}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-extrabold transition cursor-pointer whitespace-nowrap ${
                  activePortalTab === 'fornecedores'
                    ? 'apex-nav-active'
                    : 'text-[#334155] dark:text-[#DCE7F7] hover:text-[#0F172A] dark:hover:text-white hover:bg-white/80 dark:hover:bg-white/10'
                }`}
              >
                <Truck className="h-3.5 w-3.5" />
                <span>Fornecedores</span>
                {clientSuppliersCount > 0 && (
                  <span className="font-mono-num text-[11px] opacity-90">
                    ({clientSuppliersCount})
                  </span>
                )}
              </button>
            )}

            {canViewProfile && (
              <button
                type="button"
                onClick={() => setPortalTab('cadastro')}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-extrabold transition cursor-pointer whitespace-nowrap ${
                  activePortalTab === 'cadastro'
                    ? 'apex-nav-active'
                    : 'text-[#334155] dark:text-[#DCE7F7] hover:text-[#0F172A] dark:hover:text-white hover:bg-white/80 dark:hover:bg-white/10'
                }`}
              >
                <Building2 className="h-3.5 w-3.5" />
                <span>Minha Empresa</span>
              </button>
            )}

            <button
              type="button"
              data-testid="portal-tab-plano-contrato"
              onClick={() => setPortalTab('plano_contrato')}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-extrabold transition cursor-pointer whitespace-nowrap ${
                activePortalTab === 'plano_contrato'
                  ? 'apex-nav-active'
                  : 'text-[#334155] dark:text-[#DCE7F7] hover:text-[#0F172A] dark:hover:text-white hover:bg-white/80 dark:hover:bg-white/10'
              }`}
            >
              <FileSignature className="h-3.5 w-3.5" />
              <span>Plano e Contrato</span>
            </button>

            {canEmitRec && (
              <button
                type="button"
                onClick={() => setPortalTab('recibos')}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-extrabold transition cursor-pointer whitespace-nowrap ${
                  activePortalTab === 'recibos'
                    ? 'apex-nav-active'
                    : 'text-[#334155] dark:text-[#DCE7F7] hover:text-[#0F172A] dark:hover:text-white hover:bg-white/80 dark:hover:bg-white/10'
                }`}
              >
                <ReceiptText className="h-3.5 w-3.5" />
                <span>Emitir Recibos</span>
              </button>
            )}

            {canEmitOrc && (
              <button
                type="button"
                onClick={() => setPortalTab('orcamentos')}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-extrabold transition cursor-pointer whitespace-nowrap ${
                  activePortalTab === 'orcamentos'
                    ? 'apex-nav-active'
                    : 'text-[#334155] dark:text-[#DCE7F7] hover:text-[#0F172A] dark:hover:text-white hover:bg-white/80 dark:hover:bg-white/10'
                }`}
              >
                <FileSpreadsheet className="h-3.5 w-3.5" />
                <span>Orçamentos</span>
              </button>
            )}

            {canViewRadar && (
              <button
                type="button"
                data-testid="portal-tab-radar"
                onClick={() => setPortalTab('experiencia')}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-extrabold transition cursor-pointer whitespace-nowrap ${
                  activePortalTab === 'experiencia'
                    ? 'apex-nav-active'
                    : 'text-[#334155] dark:text-[#DCE7F7] hover:text-[#0F172A] dark:hover:text-white hover:bg-white/80 dark:hover:bg-white/10'
                }`}
              >
                <Newspaper className="h-3.5 w-3.5" />
                <span>RADAR</span>
                {isManualRadarMode && radarManualCount > 0 && (
                  <span className="font-mono-num text-[11px] opacity-90">
                    ({radarManualCount})
                  </span>
                )}
              </button>
            )}

            {canViewHr && (
              <button
                type="button"
                onClick={() => setPortalTab('rh')}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-extrabold transition cursor-pointer whitespace-nowrap ${
                  activePortalTab === 'rh'
                    ? 'apex-nav-active'
                    : 'text-[#334155] dark:text-[#DCE7F7] hover:text-[#0F172A] dark:hover:text-white hover:bg-white/80 dark:hover:bg-white/10'
                }`}
              >
                <Briefcase className="h-3.5 w-3.5" />
                <span>Pessoal</span>
                {(hrStats.openRequestsCount > 0 || hrStats.payrollsCount > 0) && (
                  <span className="font-mono-num text-[11px] opacity-90">
                    ({hrStats.openRequestsCount + hrStats.payrollsCount})
                  </span>
                )}
              </button>
            )}

            <button
              type="button"
              data-testid="portal-tab-ajuda"
              onClick={() => setPortalTab('ajuda')}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-extrabold transition cursor-pointer whitespace-nowrap ${
                activePortalTab === 'ajuda'
                  ? 'apex-nav-active'
                  : 'text-[#334155] dark:text-[#DCE7F7] hover:text-[#0F172A] dark:hover:text-white hover:bg-white/80 dark:hover:bg-white/10'
              }`}
            >
              <BookOpen className="h-3.5 w-3.5" />
              <span>Central de Ajuda</span>
              {authorizedClientTutorialsCount > 0 && (
                <span className="font-mono-num text-[11px] opacity-90">
                  ({authorizedClientTutorialsCount})
                </span>
              )}
            </button>
          </div>
        </div>
      </section>

      {activePortalTab === 'ajuda' && (
        <ClientHelpCenterWorkspace
          client={client}
          state={state}
          onNavigatePortalTab={(tab) => setPortalTab(tab)}
        />
      )}

      {activePortalTab === 'plano_contrato' && (
        <ClientPlansAndContractsPanel
          client={client}
          state={state}
          mode="portal"
          onPreviewFile={onPreviewFile}
          onNotify={onNotify}
        />
      )}

      {activePortalTab === 'recibos' && canEmitRec && (
        <ReceiptsHubWorkspace
          state={state}
          issuerClient={client}
          readOnly={isPreviewOnly}
          onUpdateState={onUpdateState}
          onPreviewFile={onPreviewFile}
          onNotify={onNotify}
        />
      )}

      {activePortalTab === 'orcamentos' && canEmitOrc && (
        <QuotesWorkspace
          state={state}
          issuerClient={client}
          readOnly={isPreviewOnly}
          onUpdateState={onUpdateState}
          onPreviewFile={onPreviewFile}
          onNotify={onNotify}
        />
      )}

      {activePortalTab === 'experiencia' && canViewRadar && (
        <ClientRadarHub
          client={client}
          mode="portal"
          radarNiches={state.config.radarNiches}
          radarNicheTagsByUrl={state.radarNicheTagsByUrl}
          readOnly
          onRecordConsumption={(item, itemNiches) => {
            onUpdateState?.((prev) => ({
              ...prev,
              radarConsumptionLogs: recordRadarConsumptionEvent(prev.radarConsumptionLogs, {
                clientId: client.id,
                clientName: client.nome,
                url: item.url,
                title: item.title,
                niches: itemNiches,
                mediaType: item.mediaType,
              }),
            }));
          }}
          onNotify={onNotify}
        />
      )}

      {activePortalTab === 'rh' && canViewHr && (
        <HrWorkspace
          state={state}
          actor="empresa"
          actorName={safeClient.nome}
          scopeClientId={safeClient.id}
          readOnly={isPreviewOnly}
          onUpdateState={onUpdateState}
          onPreviewFile={onPreviewFile}
          onNotify={onNotify}
        />
      )}

      {activePortalTab === 'painel_financeiro' && hasCompanyFinanceModules && (
        <ClientFinancialHubDashboard
          client={client}
          state={state}
          onNavigateTab={(tab) => {
            if (tab === 'contas_pagar' && canViewPayables) setPortalTab('contas_pagar');
            else if (tab === 'contas_receber' && canViewReceivables) setPortalTab('contas_receber');
            else if (tab === 'escrituracao' && canViewCashFlow) setPortalTab('entradas_saidas');
          }}
          onUpdateState={isPreviewOnly ? undefined : onUpdateState}
          onPreviewFile={onPreviewFile}
          onNotify={onNotify}
        />
      )}

      {activePortalTab === 'entradas_saidas' && canViewCashFlow && (
        <ClientFinancialPortalWorkspace
          client={client}
          state={state}
          registeredCompanies={state.c}
          isCompanyRestricted
          actorName={effectivePortalActorName}
          mode="entradas_saidas"
          canCreate={canCreateCashFlow}
          canEdit={canEditCashFlow}
          canDelete={canDeleteCashFlow}
          canSyncCashFlow={canViewCashFlow}
          readOnly={isPreviewOnly}
          onUpdateState={onUpdateState}
          onPreviewFile={onPreviewFile}
          onNotify={onNotify}
        />
      )}

      {activePortalTab === 'contas_pagar' && canViewPayables && (
        <ClientFinancialPortalWorkspace
          client={client}
          state={state}
          registeredCompanies={state.c}
          isCompanyRestricted
          actorName={effectivePortalActorName}
          mode="contas_pagar"
          canCreate={canCreatePayables}
          canEdit={canEditPayables}
          canDelete={canDeletePayables}
          canSyncCashFlow={canViewCashFlow}
          readOnly={isPreviewOnly}
          onUpdateState={onUpdateState}
          onPreviewFile={onPreviewFile}
          onNotify={onNotify}
        />
      )}

      {activePortalTab === 'contas_receber' && canViewReceivables && (
        <ClientFinancialPortalWorkspace
          client={client}
          state={state}
          registeredCompanies={state.c}
          isCompanyRestricted
          actorName={effectivePortalActorName}
          mode="contas_receber"
          canCreate={canCreateReceivables}
          canEdit={canEditReceivables}
          canDelete={canDeleteReceivables}
          canSyncCashFlow={canViewCashFlow}
          readOnly={isPreviewOnly}
          onUpdateState={onUpdateState}
          onPreviewFile={onPreviewFile}
          onNotify={onNotify}
        />
      )}

      {activePortalTab === 'clientes' && canViewCustomers && (
        <CompanyCustomersWorkspace
          state={state}
          client={client}
          mode="portal"
          actorName={safeClient.nome}
          canCreate={canCreateCustomers && Boolean(onUpdateState)}
          canEdit={canEditCustomers && Boolean(onUpdateState)}
          canDelete={canDeleteCustomers && Boolean(onUpdateState)}
          readOnly={isPreviewOnly || !onUpdateState}
          autoOpenCreateSignal={openNewCustomerSignal}
          onUpdateState={onUpdateState || (() => undefined)}
          onPreviewFile={onPreviewFile}
          onNotify={onNotify}
        />
      )}

      {activePortalTab === 'fornecedores' && canViewSuppliers && (
        <SuppliersWorkspace
          state={state}
          mode="portal"
          scopeClientId={client.id}
          actorName={safeClient.nome}
          canCreate={canCreateSuppliers && Boolean(onUpdateState)}
          canEdit={canEditSuppliers && Boolean(onUpdateState)}
          canDelete={canDeleteSuppliers && Boolean(onUpdateState)}
          readOnly={isPreviewOnly || !onUpdateState}
          onUpdateState={onUpdateState || (() => undefined)}
          onPreviewFile={onPreviewFile}
          onNotify={onNotify}
        />
      )}

      {activePortalTab === 'pendencias' && canViewChecklist && (() => {
        const overduePendencies = clientPendencies.filter((p) => p.isOverdue);
        const onTimePendencies = clientPendencies.filter((p) => !p.isOverdue);
        const filteredPendencies =
          pendencyFilter === 'atraso'
            ? overduePendencies
            : pendencyFilter === 'prazo'
              ? onTimePendencies
              : clientPendencies;

        return (
          <section className="rounded-2xl border border-[#D8E1EE] dark:border-[#1B3050] bg-white dark:bg-[#0D1B33] p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-[#E3EAF4] dark:border-[#1B3050]">
              <div>
                <h4 className="font-display text-sm font-extrabold text-[#0A1D3B] dark:text-[#F1F5FB]">
                  Pendências da Empresa
                </h4>
                <p className="text-xs text-[#4A5E7A] dark:text-[#9DB2CE]">
                  Documentos e informações solicitadas pelo contador que aguardam envio da sua empresa.
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-3">
                <div className="text-xs text-[#4A5E7A] dark:text-[#9DB2CE] font-mono-num">
                  <span className="font-bold text-[#0A1D3B] dark:text-[#F1F5FB]">{openClientPendenciesCount}</span>{' '}
                  aberta(s)
                  {overduePendencies.length > 0 && (
                    <>
                      <span aria-hidden="true" className="mx-1.5">·</span>
                      <span className="font-bold text-[#B9382C] dark:text-[#F07B6E]">
                        {overduePendencies.length} em atraso
                      </span>
                    </>
                  )}
                </div>
                {clientPendencies.length > 0 && (
                  <div className="inline-flex rounded-xl border border-[#DCE5F2] dark:border-[#1B3050] bg-[#F2F6FC] dark:bg-[#091529] p-0.5 text-xs">
                    {(
                      [
                        ['todas', `Todas (${clientPendencies.length})`],
                        ['atraso', `Em atraso (${overduePendencies.length})`],
                        ['prazo', `No prazo (${onTimePendencies.length})`],
                      ] as const
                    ).map(([id, label]) => (
                      <button
                        key={id}
                        type="button"
                        onClick={() => setPendencyFilter(id)}
                        className={`px-2.5 py-1 rounded-lg font-bold transition cursor-pointer whitespace-nowrap ${
                          pendencyFilter === id
                            ? 'bg-[#0A1D3D] dark:bg-[#D4A437] text-white dark:text-[#0B1424]'
                            : 'text-[#4A5E7A] dark:text-[#9DB2CE] hover:text-[#0A1D3B] dark:hover:text-white'
                        }`}
                      >
                        {label}
                      </button>
                    ))}
                  </div>
                )}
              </div>
            </div>
            {filteredPendencies.length ? (
              <div className="overflow-x-auto">
                <table className="w-full text-sm border-collapse min-w-[620px]">
                  <thead>
                    <tr className="bg-[#EEF3FA] dark:bg-[#132542] text-left text-xs font-bold uppercase tracking-wider text-[#4A5E7A] dark:text-[#9DB2CE]">
                      <th className="px-4 py-3">Tipo</th>
                      <th className="px-4 py-3">Descrição</th>
                      <th className="px-4 py-3">Prazo</th>
                      <th className="px-4 py-3">Solicitado por</th>
                      <th className="px-4 py-3">Situação</th>
                      {canSendDocs && !isPreviewOnly && onUploadFiles && (
                        <th className="px-4 py-3 text-right">Ação</th>
                      )}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#E3EAF4] dark:divide-[#1B3050]">
                    {filteredPendencies.map((item) => (
                      <tr key={item.id} className="hover:bg-[#F4F7FC] dark:hover:bg-[#132542]/60">
                        <td className="px-4 py-3 text-xs font-bold text-[#14366B] dark:text-[#8BB7F6] whitespace-nowrap">
                          {item.kindLabel}
                        </td>
                        <td className="px-4 py-3">
                          <div className="font-semibold text-[#0A1D3B] dark:text-[#F1F5FB]">
                            {item.titulo}
                          </div>
                          {item.detalhe && (
                            <div className="text-xs text-[#4A5E7A] dark:text-[#9DB2CE] mt-0.5">
                              {item.detalhe}
                            </div>
                          )}
                        </td>
                        <td className="px-4 py-3 font-mono-num text-xs whitespace-nowrap">
                          {item.prazo ? formatDate(item.prazo) : '—'}
                        </td>
                        <td className="px-4 py-3 text-xs text-[#4A5E7A] dark:text-[#9DB2CE]">
                          {item.solicitadoPor}
                        </td>
                        <td className="px-4 py-3 whitespace-nowrap">
                          <StatusLabel
                            tone={item.isOverdue ? 'danger' : 'warning'}
                            label={item.isOverdue ? 'Em atraso' : 'Aguardando envio'}
                          />
                        </td>
                        {canSendDocs && !isPreviewOnly && onUploadFiles && (
                          <td className="px-4 py-3 text-right whitespace-nowrap">
                            {item.docTypeId ? (
                              <button
                                type="button"
                                onClick={() => {
                                  setUploadDocType(item.docTypeId || 'outros');
                                  jumpToHubTab('envios');
                                }}
                                className="inline-flex items-center gap-1 rounded-lg bg-[#0A1D3D] dark:bg-[#D4A437] text-white dark:text-[#0B1424] px-2.5 py-1 text-xs font-bold hover:brightness-110 cursor-pointer"
                              >
                                <Upload className="h-3.5 w-3.5" />
                                Enviar arquivo
                              </button>
                            ) : (
                              <span className="text-xs text-[#4A5E7A] dark:text-[#9DB2CE]">—</span>
                            )}
                          </td>
                        )}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : (
              <div className="py-8 text-center text-xs text-[#4A5E7A] dark:text-[#9DB2CE] flex flex-col items-center gap-2">
                <CheckCircle2 className="h-6 w-6 text-[#0E7A54] dark:text-[#34D399]" />
                <span>
                  {clientPendencies.length > 0
                    ? 'Nenhuma pendência corresponde ao filtro selecionado.'
                    : 'Nenhuma pendência aberta no momento. Todos os documentos solicitados pelo escritório estão em dia.'}
                </span>
              </div>
            )}
          </section>
        );
      })()}

      {activePortalTab === 'relatorios' && canViewReports && (
        <div className="space-y-5">
          <UnifiedReportsCenterPanel
            mode="portal"
            state={state}
            activeClient={safeClient}
            actorName={safeClient.nome}
            canDownload={canDownloadDocs}
            onUpdateState={isPreviewOnly ? undefined : onUpdateState}
            onPreviewFile={onPreviewFile}
            onNotify={onNotify}
          />

          <section className="rounded-2xl border border-[#D8E1EE] dark:border-[#1B3050] bg-white dark:bg-[#0D1B33] p-5 space-y-5">
            <div>
              <h4 className="font-display text-sm font-extrabold text-[#0A1D3B] dark:text-[#F1F5FB]">
                Documentos e Relatórios Liberados pelo Escritório
              </h4>
              <p className="text-xs text-[#4A5E7A] dark:text-[#9DB2CE]">
                Arquivos, balancetes e demonstrativos disponibilizados pela contabilidade para {safeClient.nome}.
              </p>
            </div>

            {(canViewCashFlow || canViewPayables || canViewReceivables) && (
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                {canViewCashFlow && (
                  <button
                    type="button"
                    onClick={() => setPortalTab('entradas_saidas')}
                    className="text-left rounded-xl border border-[#DCE5F2] dark:border-[#1B3050] bg-[#F7FAFE] dark:bg-[#091529] p-3.5 hover:border-[#D4A437] transition cursor-pointer"
                  >
                    <div className="text-[11px] font-bold uppercase text-[#4A5E7A] dark:text-[#9DB2CE]">
                      Saldo do Fluxo de Caixa
                    </div>
                    <div className="mt-1 font-mono-num text-base font-extrabold text-[#0A1D3B] dark:text-[#F1F5FB]">
                      {brl(clientCashSummary.saldo)}
                    </div>
                    <div className="text-[11px] text-[#4A5E7A] dark:text-[#9DB2CE] font-mono-num">
                      +{brl(clientCashSummary.entradas)} / -{brl(clientCashSummary.saidas)}
                    </div>
                  </button>
                )}
                {canViewPayables && (
                  <button
                    type="button"
                    onClick={() => setPortalTab('contas_pagar')}
                    className="text-left rounded-xl border border-[#DCE5F2] dark:border-[#1B3050] bg-[#F7FAFE] dark:bg-[#091529] p-3.5 hover:border-[#D4A437] transition cursor-pointer"
                  >
                    <div className="text-[11px] font-bold uppercase text-[#4A5E7A] dark:text-[#9DB2CE]">
                      Contas a Pagar em Aberto
                    </div>
                    <div className="mt-1 font-mono-num text-base font-extrabold text-[#B9382C] dark:text-[#F07B6E]">
                      {brl(clientPayablesSummary.totalAberto)}
                    </div>
                    <div className="text-[11px] text-[#4A5E7A] dark:text-[#9DB2CE] font-mono-num">
                      {clientPayablesSummary.qtdAberto} em aberto · {clientPayablesSummary.qtdVencido} vencida(s)
                    </div>
                  </button>
                )}
                {canViewReceivables && (
                  <button
                    type="button"
                    onClick={() => setPortalTab('contas_receber')}
                    className="text-left rounded-xl border border-[#DCE5F2] dark:border-[#1B3050] bg-[#F7FAFE] dark:bg-[#091529] p-3.5 hover:border-[#D4A437] transition cursor-pointer"
                  >
                    <div className="text-[11px] font-bold uppercase text-[#4A5E7A] dark:text-[#9DB2CE]">
                      Contas a Receber em Aberto
                    </div>
                    <div className="mt-1 font-mono-num text-base font-extrabold text-[#0E7A54] dark:text-[#34D399]">
                      {brl(clientReceivablesSummary.totalAberto)}
                    </div>
                    <div className="text-[11px] text-[#4A5E7A] dark:text-[#9DB2CE] font-mono-num">
                      {clientReceivablesSummary.qtdAberto} em aberto · {clientReceivablesSummary.qtdQuitado} recebida(s)
                    </div>
                  </button>
                )}
              </div>
            )}

            {releasedReportDocs.length > 0 ? (
              <div className="divide-y divide-[#E3EAF4] dark:divide-[#1B3050] border-t border-[#E3EAF4] dark:border-[#1B3050] pt-2">
                {releasedReportDocs.map((d) => (
                  <div key={d.id} className="py-2.5 flex items-center justify-between gap-2 text-sm">
                    <div>
                      <div className="font-bold text-[#0A1D3B] dark:text-[#F1F5FB]">{d.nome}</div>
                      <div className="text-xs text-[#4A5E7A] dark:text-[#9DB2CE]">
                        {formatDate(d.data)}
                        {d.desc ? ` · ${d.desc}` : ''}
                      </div>
                    </div>
                    <div className="flex items-center gap-3">
                      <button
                        type="button"
                        onClick={() =>
                          onPreviewFile({
                            mode: 'preview',
                            name: d.nome,
                            url: d.url,
                            aid: d.aid,
                            docId: d.id,
                            driveWebViewLink: d.driveWebViewLink,
                            meta: {
                              companyName: safeClient.nome,
                            },
                          })
                        }
                        className="text-xs font-bold text-[#8A6512] dark:text-[#E5BD59] hover:underline cursor-pointer"
                      >
                        Visualizar
                      </button>
                      {canDownloadDocs && (
                        <button
                          type="button"
                          onClick={() => handleDownloadDoc(d)}
                          className="text-xs font-bold text-[#14366B] dark:text-[#8BB7F6] hover:underline cursor-pointer"
                        >
                          Baixar
                        </button>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            ) : (
              <div className="rounded-xl border border-dashed border-[#CBD7E8] dark:border-[#1B3050] p-6 text-center text-xs text-[#4A5E7A] dark:text-[#9DB2CE]">
                Nenhum arquivo adicional liberado pelo escritório no momento. Você pode emitir seus relatórios oficiais diretamente no catálogo acima.
              </div>
            )}
          </section>
        </div>
      )}

      {activePortalTab === 'cadastro' && canViewProfile && (() => {
        const officePhone = state.config.prest.contato || '';
        const officeWaUrl = officePhone
          ? buildWhatsAppUrl(
              officePhone,
              `Olá ${state.config.prest.nome || 'Escritório'}, sou da empresa ${safeClient.nome} e gostaria de falar com o atendimento.`,
            )
          : '';
        return (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
            <section className="lg:col-span-8 rounded-2xl border border-[#D8E1EE] dark:border-[#1B3050] bg-white dark:bg-[#0D1B33] p-5 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-[#E3EAF4] dark:border-[#1B3050]">
                <div>
                  <h4 className="font-display text-sm font-extrabold text-[#0A1D3B] dark:text-[#F1F5FB]">
                    Dados Cadastrais da Sua Empresa
                  </h4>
                  <p className="text-xs text-[#4A5E7A] dark:text-[#9DB2CE]">
                    Acesso exclusivo e isolado aos dados autorizados da sua empresa.
                  </p>
                </div>
                {!isPreviewOnly && onUpdateState && (
                  <button
                    type="button"
                    onClick={() => setBrandModalOpen(true)}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-[#DCE5F2] dark:border-[#243B5E] bg-[#F7FAFE] dark:bg-[#091529] px-3 py-1.5 text-xs font-bold text-[#0A1D3B] dark:text-[#F1F5FB] hover:border-[#D4A437] transition cursor-pointer whitespace-nowrap"
                  >
                    <ImageIcon className="h-3.5 w-3.5 text-[#8A6512] dark:text-[#E5BD59]" />
                    Atualizar logo e slogan
                  </button>
                )}
              </div>
              <dl className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3 text-xs">
                <div className="rounded-xl bg-[#F7FAFE] dark:bg-[#091529] p-3">
                  <dt className="text-[#4A5E7A] dark:text-[#9DB2CE] font-bold uppercase text-[10px]">Razão Social / Nome</dt>
                  <dd className="font-bold text-[#0A1D3B] dark:text-[#F1F5FB] mt-1">{safeClient.nome}</dd>
                </div>
                <div className="rounded-xl bg-[#F7FAFE] dark:bg-[#091529] p-3">
                  <dt className="text-[#4A5E7A] dark:text-[#9DB2CE] font-bold uppercase text-[10px]">CNPJ / CPF</dt>
                  <dd className="font-mono-num font-bold text-[#0A1D3B] dark:text-[#F1F5FB] mt-1">{safeClient.doc || '—'}</dd>
                </div>
                <div className="rounded-xl bg-[#F7FAFE] dark:bg-[#091529] p-3">
                  <dt className="text-[#4A5E7A] dark:text-[#9DB2CE] font-bold uppercase text-[10px]">Regime Tributário</dt>
                  <dd className="font-bold text-[#0A1D3B] dark:text-[#F1F5FB] mt-1">
                    {TAX_REGIME_LABELS[safeClient.regime || 'simples_nacional']}
                  </dd>
                </div>
                <div className="rounded-xl bg-[#F7FAFE] dark:bg-[#091529] p-3">
                  <dt className="text-[#4A5E7A] dark:text-[#9DB2CE] font-bold uppercase text-[10px]">E-mail</dt>
                  <dd className="font-semibold text-[#0A1D3B] dark:text-[#F1F5FB] mt-1">{safeClient.email || '—'}</dd>
                </div>
                <div className="rounded-xl bg-[#F7FAFE] dark:bg-[#091529] p-3">
                  <dt className="text-[#4A5E7A] dark:text-[#9DB2CE] font-bold uppercase text-[10px]">Telefone</dt>
                  <dd className="font-mono-num font-semibold text-[#0A1D3B] dark:text-[#F1F5FB] mt-1">{safeClient.tel || '—'}</dd>
                </div>
                <div className="rounded-xl bg-[#F7FAFE] dark:bg-[#091529] p-3">
                  <dt className="text-[#4A5E7A] dark:text-[#9DB2CE] font-bold uppercase text-[10px]">Endereço</dt>
                  <dd className="font-semibold text-[#0A1D3B] dark:text-[#F1F5FB] mt-1">{safeClient.end || '—'}</dd>
                </div>
              </dl>
            </section>

            <section className="lg:col-span-4 rounded-2xl border border-[#D8E1EE] dark:border-[#1B3050] bg-white dark:bg-[#0D1B33] p-5 flex flex-col justify-between gap-4">
              <div className="space-y-3">
                <div className="pb-3 border-b border-[#E3EAF4] dark:border-[#1B3050]">
                  <h4 className="font-display text-sm font-extrabold text-[#0A1D3B] dark:text-[#F1F5FB]">
                    Escritório e Responsável Técnico
                  </h4>
                  <p className="text-xs text-[#4A5E7A] dark:text-[#9DB2CE]">
                    Canal direto de suporte para dúvidas e alterações cadastrais.
                  </p>
                </div>
                <div className="space-y-2 text-xs">
                  <div>
                    <div className="text-[10px] font-bold uppercase text-[#4A5E7A] dark:text-[#9DB2CE]">Escritório</div>
                    <div className="font-bold text-[#0A1D3B] dark:text-[#F1F5FB]">
                      {state.config.prest.nome || 'Escritório Responsável'}
                    </div>
                  </div>
                  <div>
                    <div className="text-[10px] font-bold uppercase text-[#4A5E7A] dark:text-[#9DB2CE]">Responsável</div>
                    <div className="font-semibold text-[#0A1D3B] dark:text-[#F1F5FB]">
                      {safeClient.responsavelContabil || state.config.prest.contador || 'Equipe Técnica'}
                    </div>
                  </div>
                  {state.config.prest.email && (
                    <div className="flex items-center gap-1.5 text-[#4A5E7A] dark:text-[#9DB2CE]">
                      <Mail className="h-3.5 w-3.5 shrink-0" />
                      <span className="truncate">{state.config.prest.email}</span>
                    </div>
                  )}
                  {officePhone && (
                    <div className="flex items-center gap-1.5 text-[#4A5E7A] dark:text-[#9DB2CE] font-mono-num">
                      <Phone className="h-3.5 w-3.5 shrink-0" />
                      <span>{officePhone}</span>
                    </div>
                  )}
                </div>
              </div>
              {officeWaUrl && (
                <a
                  href={officeWaUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-[#0E7A54] hover:bg-[#0B6646] text-white px-3.5 py-2 text-xs font-extrabold transition"
                >
                  <MessageSquare className="h-3.5 w-3.5" />
                  Falar com o escritório no WhatsApp
                </a>
              )}
            </section>
          </div>
        );
      })()}

      {/* 2. Visão Geral — Real Company Reality (Zero Repetition, Zero Fake Sparkbars) */}
      {activePortalTab === 'geral' && (
        <>
          {/* Quick Actions Strip — 1-click daily routines */}
          <div
            data-testid="portal-quick-actions"
            className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[#DCE5F2] dark:border-[#1B3050] bg-white dark:bg-[#0D1B33] px-3.5 py-2.5"
          >
            <span className="text-xs font-bold text-[#4A5E7A] dark:text-[#9DB2CE] whitespace-nowrap">
              Ações rápidas:
            </span>
            <div className="flex flex-wrap items-center gap-2">
              {canSendDocs && !isPreviewOnly && onUploadFiles && (
                <button
                  type="button"
                  onClick={() => jumpToHubTab('envios')}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-[#0A1D3D] dark:bg-[#D4A437] text-white dark:text-[#0B1424] px-3 py-1.5 text-xs font-bold hover:brightness-110 transition cursor-pointer whitespace-nowrap"
                >
                  <Upload className="h-3.5 w-3.5" />
                  Enviar arquivo
                </button>
              )}
              {canViewGuides && (
                <button
                  type="button"
                  onClick={() => {
                    setGuideStatusFilter(portalSummary.pendingGuidesCount > 0 ? 'pendentes' : 'todas');
                    jumpToHubTab('guias');
                  }}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-[#DCE5F2] dark:border-[#243B5E] bg-[#F7FAFE] dark:bg-[#091529] px-3 py-1.5 text-xs font-bold text-[#0A1D3B] dark:text-[#F1F5FB] hover:border-[#D4A437] transition cursor-pointer whitespace-nowrap"
                >
                  <FileCheck2 className="h-3.5 w-3.5 text-[#8A6512] dark:text-[#E5BD59]" />
                  Guias ({portalSummary.pendingGuidesCount} pend.)
                </button>
              )}
              {canViewCashFlow && (
                <button
                  type="button"
                  onClick={() => setPortalTab('entradas_saidas')}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-[#DCE5F2] dark:border-[#243B5E] bg-[#F7FAFE] dark:bg-[#091529] px-3 py-1.5 text-xs font-bold text-[#0A1D3B] dark:text-[#F1F5FB] hover:border-[#D4A437] transition cursor-pointer whitespace-nowrap"
                >
                  <ArrowDownUp className="h-3.5 w-3.5 text-[#0E7A54] dark:text-[#34D399]" />
                  Fluxo de Caixa
                </button>
              )}
              {canViewCustomers && (
                <button
                  type="button"
                  data-testid="portal-quick-new-customer-btn"
                  onClick={() => {
                    setPortalTab('clientes');
                    if (canCreateCustomers && !isPreviewOnly && onUpdateState) {
                      setOpenNewCustomerSignal((n) => n + 1);
                    }
                  }}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-[#DCE5F2] dark:border-[#243B5E] bg-[#F7FAFE] dark:bg-[#091529] px-3 py-1.5 text-xs font-bold text-[#0A1D3B] dark:text-[#F1F5FB] hover:border-[#D4A437] transition cursor-pointer whitespace-nowrap"
                >
                  <UserPlus className="h-3.5 w-3.5 text-[#0E7A54] dark:text-[#34D399]" />
                  Novo cliente
                </button>
              )}
              {canEmitRec && (
                <button
                  type="button"
                  onClick={() => setPortalTab('recibos')}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-[#DCE5F2] dark:border-[#243B5E] bg-[#F7FAFE] dark:bg-[#091529] px-3 py-1.5 text-xs font-bold text-[#0A1D3B] dark:text-[#F1F5FB] hover:border-[#D4A437] transition cursor-pointer whitespace-nowrap"
                >
                  <ReceiptText className="h-3.5 w-3.5 text-[#14366B] dark:text-[#8BB7F6]" />
                  Emitir recibo
                </button>
              )}
              {canEmitOrc && (
                <button
                  type="button"
                  onClick={() => setPortalTab('orcamentos')}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-[#DCE5F2] dark:border-[#243B5E] bg-[#F7FAFE] dark:bg-[#091529] px-3 py-1.5 text-xs font-bold text-[#0A1D3B] dark:text-[#F1F5FB] hover:border-[#D4A437] transition cursor-pointer whitespace-nowrap"
                >
                  <FileSpreadsheet className="h-3.5 w-3.5 text-[#14366B] dark:text-[#8BB7F6]" />
                  Orçamentos
                </button>
              )}
              {canViewChecklist && openClientPendenciesCount > 0 && (
                <button
                  type="button"
                  onClick={() => setPortalTab('pendencias')}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-[#F0D18A] dark:border-[#624A1D] bg-[#FEF7E6] dark:bg-[#2B2212]/60 px-3 py-1.5 text-xs font-bold text-[#8A5A0A] dark:text-[#FCD34D] hover:brightness-95 transition cursor-pointer whitespace-nowrap"
                >
                  <ClipboardList className="h-3.5 w-3.5" />
                  Pendências ({openClientPendenciesCount})
                </button>
              )}
            </div>
          </div>

          {/* 4 Real Executive KPI Cards */}
          <div
            data-testid="portal-reality-kpis"
            className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4"
          >
            {canViewCashFlow ? (
              <ExecutiveTonalKpiCard
                tone="emerald"
                title="Saldo do Fluxo de Caixa"
                value={brl(clientCashSummary.saldo)}
                subtitle={`Entradas: ${brl(clientCashSummary.entradas)}`}
                secondarySubtitle={`Saídas: ${brl(clientCashSummary.saidas)}`}
                metaRight={clientCashSummary.saldo >= 0 ? 'Positivo' : 'Atenção'}
                icon={TrendingUp}
                sparkBars={clientReality.sparkSaldo}
                onClick={() => setPortalTab('entradas_saidas')}
              />
            ) : (
              <ExecutiveTonalKpiCard
                tone="navy"
                title="Honorários em Aberto"
                value={canViewFinance ? brl(snapshot.aberto) : 'Protegido'}
                subtitle={
                  canViewFinance
                    ? `Próx. venc.: ${formatDate(snapshot.nextDueDate)}`
                    : 'Módulo financeiro não habilitado'
                }
                secondarySubtitle={
                  canViewFinance && snapshot.atraso > 0
                    ? `Em atraso: ${brl(snapshot.atraso)}`
                    : 'Sem pendências vencidas'
                }
                metaRight={sit.label}
                icon={Wallet}
                sparkBars={[]}
                onClick={canViewFinance ? () => jumpToHubTab('parcelas') : undefined}
              />
            )}

            {canViewReceivables || canViewPayables ? (
              <ExecutiveTonalKpiCard
                tone={clientPayablesSummary.qtdVencido > 0 ? 'amber' : 'indigo'}
                title={
                  canViewReceivables && canViewPayables
                    ? 'A Receber vs. A Pagar'
                    : canViewReceivables
                      ? 'Contas a Receber'
                      : 'Contas a Pagar'
                }
                value={
                  canViewReceivables
                    ? brl(clientReceivablesSummary.totalAberto)
                    : brl(clientPayablesSummary.totalAberto)
                }
                subtitle={
                  canViewPayables
                    ? `A pagar em aberto: ${brl(clientPayablesSummary.totalAberto)}`
                    : `${clientReceivablesSummary.qtdAberto} título(s) em aberto`
                }
                secondarySubtitle={
                  clientPayablesSummary.qtdVencido > 0
                    ? `${clientPayablesSummary.qtdVencido} conta(s) a pagar vencida(s)`
                    : `${clientReceivablesSummary.qtdQuitado + clientPayablesSummary.qtdQuitado} quitada(s)`
                }
                metaRight={clientPayablesSummary.qtdVencido > 0 ? 'Vencidas' : 'Em dia'}
                icon={Wallet}
                sparkBars={
                  canViewReceivables ? clientReality.sparkEntradas : clientReality.sparkSaidas
                }
                onClick={() =>
                  setPortalTab(canViewReceivables ? 'contas_receber' : 'contas_pagar')
                }
              />
            ) : (
              <ExecutiveTonalKpiCard
                tone={snapshot.atraso > 0 ? 'amber' : 'emerald'}
                title={snapshot.atraso > 0 ? 'Honorários em Atraso' : 'Regularidade Financeira'}
                value={
                  snapshot.atraso > 0 && canViewFinance
                    ? brl(snapshot.atraso)
                    : snapshot.installments.length > 0
                      ? `${snapshot.installments.filter((p) => p.remainingAmount <= 0 || p.pago).length}/${snapshot.installments.length}`
                      : 'Em dia'
                }
                subtitle={
                  snapshot.atraso > 0
                    ? 'Regularize com o escritório'
                    : snapshot.installments.length > 0
                      ? 'Parcelas quitadas'
                      : 'Nenhuma parcela vencida'
                }
                secondarySubtitle={
                  snapshot.atraso > 0
                    ? 'Pendência financeira ativa'
                    : `${receipts.length} recibo(s) emitido(s)`
                }
                metaRight={snapshot.atraso > 0 ? 'Atraso' : 'Regular'}
                icon={ShieldCheck}
                sparkBars={[]}
                onClick={canViewFinance ? () => jumpToHubTab('parcelas') : undefined}
              />
            )}

            <ExecutiveTonalKpiCard
              tone={portalSummary.overdueGuidesCount > 0 ? 'amber' : 'navy'}
              title="Guias & Obrigações"
              value={`${portalSummary.pendingGuidesCount} pend.`}
              subtitle={`${portalSummary.paidGuidesCount} guia(s) paga(s)`}
              secondarySubtitle={
                portalSummary.overdueGuidesCount > 0
                  ? `${portalSummary.overdueGuidesCount} guia(s) vencida(s)`
                  : 'Nenhuma guia vencida'
              }
              metaRight={portalSummary.pendingGuidesCount === 0 ? 'Em dia' : 'Atenção'}
              icon={CalendarClock}
              sparkBars={[]}
              onClick={canViewGuides ? () => jumpToHubTab('guias') : undefined}
            />

            <ExecutiveTonalKpiCard
              tone={openClientPendenciesCount > 0 ? 'amber' : 'indigo'}
              title="Pendências & Dossiê"
              value={
                openClientPendenciesCount > 0
                  ? `${openClientPendenciesCount} pend.`
                  : `${portalSummary.dossierCompletionPct}%`
              }
              subtitle={`${portalSummary.totalDocsCount} doc(s) · ${portalSummary.dossierCompletionPct}% completo`}
              secondarySubtitle={
                openClientPendenciesCount > 0
                  ? 'Solicitado pelo escritório'
                  : `${portalSummary.clientUploadsCount} envio(s) realizados`
              }
              metaRight={openClientPendenciesCount > 0 ? 'Ação necessária' : 'Organizado'}
              icon={FolderOpen}
              sparkBars={[]}
              onClick={() =>
                openClientPendenciesCount > 0 && canViewChecklist
                  ? setPortalTab('pendencias')
                  : canViewDocs
                    ? jumpToHubTab('docs')
                    : undefined
              }
            />
          </div>

          {/* 2-Column Reality Row: Real Company Financial Chart (7 cols) + Immediate Attention (5 cols) */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-stretch">
            <section
              data-testid="portal-reality-chart"
              className="lg:col-span-7 rounded-2xl border border-[#D8E1EE] dark:border-[#1B3050] bg-white dark:bg-[#0D1B33] p-5 flex flex-col justify-between gap-4 shadow-[0_10px_26px_-22px_rgba(6,17,36,0.45)]"
            >
              {hasCompanyFinanceModules ? (
                <>
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div>
                      <h4 className="font-display text-sm font-extrabold text-[#0A1D3B] dark:text-[#F1F5FB]">
                        Evolução Financeira da Empresa (6 meses)
                      </h4>
                      <p className="text-[11px] text-[#4A5E7A] dark:text-[#9DB2CE]">
                        {effectiveChartSource === 'contas'
                          ? 'Baseado nas contas a receber e a pagar lançadas pela sua empresa'
                          : 'Baseado nos lançamentos reais do seu Fluxo de Caixa'}
                      </p>
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      {clientReality.hasCashActivity && clientReality.hasBillsActivity && (
                        <div className="inline-flex rounded-xl border border-[#DCE5F2] dark:border-[#1B3050] bg-[#F2F6FC] dark:bg-[#091529] p-0.5 text-[11px]">
                          <button
                            type="button"
                            onClick={() => setChartSourceOverride('fluxo_caixa')}
                            className={`px-2 py-1 rounded-lg font-bold transition cursor-pointer ${
                              effectiveChartSource === 'fluxo_caixa'
                                ? 'bg-[#0A1D3D] dark:bg-[#D4A437] text-white dark:text-[#0B1424]'
                                : 'text-[#4A5E7A] dark:text-[#9DB2CE]'
                            }`}
                          >
                            Fluxo de Caixa
                          </button>
                          <button
                            type="button"
                            onClick={() => setChartSourceOverride('contas')}
                            className={`px-2 py-1 rounded-lg font-bold transition cursor-pointer ${
                              effectiveChartSource === 'contas'
                                ? 'bg-[#0A1D3D] dark:bg-[#D4A437] text-white dark:text-[#0B1424]'
                                : 'text-[#4A5E7A] dark:text-[#9DB2CE]'
                            }`}
                          >
                            Contas
                          </button>
                        </div>
                      )}
                      {canViewCashFlow && (
                        <button
                          type="button"
                          onClick={() => setPortalTab('entradas_saidas')}
                          className="inline-flex items-center gap-1 text-xs font-bold text-[#8A6512] dark:text-[#E5BD59] hover:underline cursor-pointer whitespace-nowrap"
                        >
                          Fluxo de Caixa
                          <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                        </button>
                      )}
                    </div>
                  </div>

                  {clientReality.preferredSource !== 'vazio' ? (
                    <CashFlowLineChart
                      data={activeChartSeries}
                      periodTag="6m"
                      summaryLabel="Saldo (6m):"
                      ariaLabel="Evolução financeira da empresa nos últimos 6 meses"
                    />
                  ) : (
                    <div className="py-10 text-center space-y-2">
                      <BarChart3 className="h-7 w-7 mx-auto text-[#8A6512] dark:text-[#E5BD59] opacity-75" />
                      <p className="text-xs font-semibold text-[#0A1D3B] dark:text-[#F1F5FB]">
                        Ainda não há lançamentos financeiros nos últimos 6 meses.
                      </p>
                      <p className="text-[11px] text-[#4A5E7A] dark:text-[#9DB2CE] max-w-sm mx-auto">
                        Registre suas entradas, saídas ou contas a pagar e receber para visualizar a evolução real da empresa aqui.
                      </p>
                      {canViewCashFlow && (
                        <button
                          type="button"
                          onClick={() => setPortalTab('entradas_saidas')}
                          className="mt-1 inline-flex items-center gap-1.5 rounded-lg bg-[#0A1D3D] dark:bg-[#D4A437] text-white dark:text-[#0B1424] px-3 py-1.5 text-xs font-bold cursor-pointer"
                        >
                          <ArrowDownUp className="h-3.5 w-3.5" />
                          Registrar no Fluxo de Caixa
                        </button>
                      )}
                    </div>
                  )}
                </>
              ) : (
                <div className="flex flex-col sm:flex-row items-center gap-5 my-auto py-3">
                  <ExecutiveDonutRing
                    percent={portalSummary.dossierCompletionPct}
                    label="Integridade do Dossiê"
                    sublabel={`${portalSummary.deliveredDocTypesCount}/${portalSummary.totalCoreDocTypesCount} categorias`}
                    size={114}
                    strokeColor="#0E7A54"
                    secondaryColor="#18427D"
                  />
                  <div className="flex-1 min-w-0 space-y-2 text-center sm:text-left">
                    <h4 className="font-display text-sm font-extrabold text-[#0A1D3B] dark:text-[#F1F5FB]">
                      Situação Documental e Fiscal da Empresa
                    </h4>
                    <p className="text-xs text-[#4A5E7A] dark:text-[#9DB2CE]">
                      Acompanhe a regularidade das guias, documentos oficiais e solicitações do escritório em um só lugar.
                    </p>
                    <div className="flex flex-wrap justify-center sm:justify-start gap-x-4 gap-y-1 text-xs font-mono-num text-[#0A1D3B] dark:text-[#F1F5FB] pt-1">
                      <span>
                        Guias pagas: <strong>{portalSummary.paidGuidesCount}</strong>
                      </span>
                      <span>
                        Docs disponíveis: <strong>{portalSummary.totalDocsCount}</strong>
                      </span>
                      <span>
                        Envios feitos: <strong>{portalSummary.clientUploadsCount}</strong>
                      </span>
                    </div>
                  </div>
                </div>
              )}
            </section>

            {/* Right Column: Immediate Attention (Client Pendencies + Upcoming Guides & Installments) */}
            <section className="lg:col-span-5 rounded-2xl border border-[#D8E1EE] dark:border-[#1B3050] bg-white dark:bg-[#0D1B33] p-5 flex flex-col justify-between gap-3 shadow-[0_10px_26px_-22px_rgba(6,17,36,0.45)]">
              <div className="space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <div>
                    <h4 className="font-display text-sm font-extrabold text-[#0A1D3B] dark:text-[#F1F5FB]">
                      Atenção Imediata
                    </h4>
                    <p className="text-[11px] text-[#4A5E7A] dark:text-[#9DB2CE]">
                      Pendências solicitadas pelo contador e próximos vencimentos
                    </p>
                  </div>
                  {canViewChecklist && openClientPendenciesCount > 0 && (
                    <button
                      type="button"
                      onClick={() => setPortalTab('pendencias')}
                      className="inline-flex items-center gap-1 text-xs font-bold text-[#8A6512] dark:text-[#E5BD59] hover:underline cursor-pointer whitespace-nowrap"
                    >
                      Pendências ({openClientPendenciesCount})
                      <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                    </button>
                  )}
                </div>

                {clientPendencies.length > 0 && (
                  <div className="space-y-1.5 pb-2 border-b border-[#E7EEF7] dark:border-[#192C4A]">
                    {clientPendencies.slice(0, 2).map((item) => (
                      <div
                        key={item.id}
                        className="flex items-center justify-between gap-2 rounded-xl border border-[#F0D18A] dark:border-[#624A1D] bg-[#FEF7E6] dark:bg-[#2B2212]/60 px-3 py-2 text-xs"
                      >
                        <div className="min-w-0">
                          <div className="font-bold text-[#0A1D3B] dark:text-[#F1F5FB] truncate">
                            {item.titulo}
                          </div>
                          <div className="text-[11px] text-[#7A540E] dark:text-[#FCD34D] truncate">
                            {item.kindLabel}
                            {item.prazo ? ` · Prazo ${formatDate(item.prazo)}` : ''}
                          </div>
                        </div>
                        {canSendDocs && !isPreviewOnly && onUploadFiles && (
                          <button
                            type="button"
                            onClick={() => {
                              setUploadDocType(item.docTypeId || 'outros');
                              jumpToHubTab('envios');
                            }}
                            className="shrink-0 inline-flex items-center gap-1 rounded-lg bg-[#0A1D3D] dark:bg-[#D4A437] text-white dark:text-[#0B1424] px-2.5 py-1 text-[11px] font-bold cursor-pointer"
                          >
                            <Upload className="h-3 w-3" />
                            Enviar
                          </button>
                        )}
                      </div>
                    ))}
                  </div>
                )}

                {portalSummary.upcomingItems.length > 0 ? (
                  <div className="divide-y divide-[#E7EEF7] dark:divide-[#192C4A]">
                    {portalSummary.upcomingItems.slice(0, 4).map((item) => (
                      <CalendarAgendaRow
                        key={item.id}
                        day={item.day}
                        month={item.month}
                        title={item.title}
                        subtitle={item.subtitle}
                        amountLabel={item.amount ? brl(item.amount) : undefined}
                        countdownLabel={item.countdownLabel}
                        urgency={item.urgency}
                        onClick={() =>
                          jumpToHubTab(item.kind === 'guia' ? 'guias' : 'parcelas')
                        }
                      />
                    ))}
                  </div>
                ) : clientPendencies.length === 0 ? (
                  <div className="py-8 text-center text-xs text-[#4A5E7A] dark:text-[#9DB2CE] flex flex-col items-center gap-2">
                    <CheckCircle2 className="h-6 w-6 text-[#0E7A54] dark:text-[#34D399]" />
                    <span>Nenhum vencimento ou pendência imediata. Tudo em dia!</span>
                  </div>
                ) : null}
              </div>

              <div className="pt-2.5 border-t border-[#E3EAF4] dark:border-[#1B3050] flex items-center justify-between text-xs text-[#4A5E7A] dark:text-[#9DB2CE]">
                <span>
                  Dossiê:{' '}
                  <strong className="font-mono-num text-[#0A1D3B] dark:text-white">
                    {portalSummary.dossierCompletionPct}% completo
                  </strong>
                </span>
                <span className="inline-flex items-center gap-1.5 font-semibold text-[#0E7A54] dark:text-[#34D399]">
                  <MessageSquare className="h-3.5 w-3.5" />
                  Atendimento oficial via WhatsApp / CRM APEX
                </span>
              </div>
            </section>
          </div>

          {/* Received Quotes (only renders if there are quotes) */}
          <ClientReceivedQuotesSection
            client={client}
            state={state}
            allowStatusActions={!isPreviewOnly}
            emptyHidden
            onUpdateState={onUpdateState}
            onPreviewFile={onPreviewFile}
            onNotify={onNotify}
          />

          {/* 3. Unified Company Hub */}
          <section
            ref={centralHubRef}
            data-testid="portal-unified-hub"
            aria-label="Central de Documentos, Guias e Financeiro"
            className="rounded-2xl border border-[#D8E1EE] dark:border-[#1B3050] bg-white dark:bg-[#0D1B33] p-5 space-y-4 shadow-[0_10px_26px_-22px_rgba(6,17,36,0.45)]"
          >
            <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-[#E3EAF4] dark:border-[#1B3050]">
              <div>
                <h4 className="font-display text-sm font-extrabold text-[#0A1D3B] dark:text-[#F1F5FB]">
                  Central de Documentos, Guias e Financeiro
                </h4>
                <p className="text-[11px] text-[#4A5E7A] dark:text-[#9DB2CE]">
                  Guias fiscais, documentos oficiais, parcelas e recibos em um só painel
                </p>
              </div>

              <div
                role="tablist"
                aria-label="Seções da Central da Empresa"
                className="inline-flex flex-wrap items-center gap-1 rounded-xl border border-[#DCE5F2] dark:border-[#1B3050] bg-[#F2F6FC] dark:bg-[#091529] p-1"
              >
                {availableHubTabs.map((tab) => {
                  const Icon = tab.icon;
                  const active = activeHubTab === tab.id;
                  return (
                    <button
                      key={tab.id}
                      type="button"
                      role="tab"
                      aria-selected={active}
                      onClick={() => setHubTab(tab.id)}
                      className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold transition cursor-pointer whitespace-nowrap ${
                        active
                          ? 'bg-[#0A1D3D] dark:bg-[#D4A437] text-white dark:text-[#0B1424] shadow-xs'
                          : 'text-[#4A5E7A] dark:text-[#9DB2CE] hover:text-[#0A1D3B] dark:hover:text-white'
                      }`}
                    >
                      <Icon className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                      <span>{tab.label}</span>
                      {typeof tab.count === 'number' && (
                        <span className="font-mono-num opacity-80">({tab.count})</span>
                      )}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Unified Search & Contextual Filters for Guias / Documentos */}
            {(activeHubTab === 'guias' || activeHubTab === 'docs') && (
              <div className="flex flex-wrap items-center justify-between gap-2.5">
                <div className="relative flex-1 min-w-[220px] max-w-sm">
                  <Search className="h-3.5 w-3.5 text-[#64748B] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    type="text"
                    value={hubSearch}
                    onChange={(e) => setHubSearch(e.target.value)}
                    placeholder={
                      activeHubTab === 'guias'
                        ? 'Buscar guia por tipo, descrição ou competência...'
                        : 'Buscar documento por nome ou categoria...'
                    }
                    aria-label="Buscar na central de documentos e guias"
                    className="w-full rounded-xl border border-[#DCE5F2] dark:border-[#1B3050] bg-[#F8FAFD] dark:bg-[#091529] pl-8 pr-8 py-1.5 text-xs text-[#0A1D3B] dark:text-[#F1F5FB] focus:border-[#D4A437] outline-none"
                  />
                  {hubSearch && (
                    <button
                      type="button"
                      onClick={() => setHubSearch('')}
                      aria-label="Limpar busca"
                      className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[#64748B] hover:text-[#0A1D3B] dark:hover:text-white cursor-pointer"
                    >
                      <X className="h-3.5 w-3.5" />
                    </button>
                  )}
                </div>

                {activeHubTab === 'guias' && (
                  <div className="inline-flex flex-wrap rounded-xl border border-[#DCE5F2] dark:border-[#1B3050] bg-[#F2F6FC] dark:bg-[#091529] p-0.5 text-xs">
                    {(
                      [
                        ['todas', 'Todas'],
                        ['pendentes', 'Pendentes'],
                        ['vencidas', 'Vencidas'],
                        ['pagas', 'Pagas'],
                      ] as const
                    ).map(([id, label]) => (
                      <button
                        key={id}
                        type="button"
                        onClick={() => setGuideStatusFilter(id)}
                        className={`px-2.5 py-1 rounded-lg font-bold transition cursor-pointer whitespace-nowrap ${
                          guideStatusFilter === id
                            ? 'bg-white dark:bg-[#111F36] text-[#0A1D3B] dark:text-[#F1F5FB] shadow-xs'
                            : 'text-[#4A5E7A] dark:text-[#9DB2CE] hover:text-[#0A1D3B] dark:hover:text-white'
                        }`}
                      >
                        {label}
                      </button>
                    ))}
                  </div>
                )}

                {activeHubTab === 'docs' && (
                  <select
                    value={docTypeFilter}
                    onChange={(e) => setDocTypeFilter(e.target.value)}
                    aria-label="Filtrar documentos por tipo"
                    className="rounded-xl border border-[#DCE5F2] dark:border-[#1B3050] bg-[#F8FAFD] dark:bg-[#091529] px-3 py-1.5 text-xs font-semibold text-[#0A1D3B] dark:text-[#F1F5FB]"
                  >
                    <option value="">Todos os tipos</option>
                    {snapshot.docTypes.map((t) => (
                      <option key={t.id} value={t.id}>
                        {t.nome}
                      </option>
                    ))}
                    <option value="outros">Outros documentos</option>
                  </select>
                )}
              </div>
            )}

            {activeHubTab === 'guias' && canViewGuides && (() => {
              const q = hubSearch.trim().toLowerCase();
              const visibleGuides = guides.filter((g) => {
                const isPaid = g.gst === 'g';
                const isOverdue = !isPaid && Boolean(g.venc && g.venc < today);
                if (guideStatusFilter === 'pagas' && !isPaid) return false;
                if (guideStatusFilter === 'vencidas' && !isOverdue) return false;
                if (guideStatusFilter === 'pendentes' && isPaid) return false;
                if (q) {
                  const tpName = state.tp.find((t) => t.id === g.tp)?.nome || 'Guia';
                  const hay = `${tpName} ${g.nome} ${g.desc || ''} ${g.ref || ''}`.toLowerCase();
                  if (!hay.includes(q)) return false;
                }
                return true;
              });
              return (
                <div className="overflow-x-auto">
                  {visibleGuides.length ? (
                    <table className="w-full text-sm border-collapse min-w-[600px]">
                      <thead>
                        <tr className="bg-[#EEF3FA] dark:bg-[#132542] text-left text-xs font-bold uppercase tracking-wider text-[#4A5E7A] dark:text-[#9DB2CE]">
                          <th className="px-4 py-3">Tipo</th>
                          <th className="px-4 py-3">Competência</th>
                          <th className="px-4 py-3">Vencimento</th>
                          <th className="px-4 py-3 text-right">Valor</th>
                          <th className="px-4 py-3">Situação</th>
                          <th className="px-4 py-3 text-right">Ações</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[#E3EAF4] dark:divide-[#1B3050]">
                        {visibleGuides.map((g) => (
                          <tr key={g.id} className="hover:bg-[#F4F7FC] dark:hover:bg-[#132542]/60">
                            <td className="px-4 py-3">
                              <span className="font-bold">
                                {state.tp.find((t) => t.id === g.tp)?.nome || 'Guia'}
                              </span>
                              {g.desc && (
                                <span className="block text-xs text-[#4A5E7A] dark:text-[#9DB2CE]">{g.desc}</span>
                              )}
                            </td>
                            <td className="px-4 py-3">{formatReference(g.ref)}</td>
                            <td className="px-4 py-3 font-mono-num">{formatDate(g.venc)}</td>
                            <td className="px-4 py-3 text-right font-mono-num font-bold">
                              {g.valor ? brl(g.valor) : '—'}
                            </td>
                            <td className="px-4 py-3">
                              {g.gst === 'g' ? (
                                <StatusLabel tone="success" label="Paga" showCheck />
                              ) : g.venc && g.venc < today ? (
                                <StatusLabel tone="danger" label="Vencida" />
                              ) : (
                                <StatusLabel tone="warning" label="Pendente" />
                              )}
                            </td>
                            <td className="px-4 py-3 text-right whitespace-nowrap space-x-3">
                              <button
                                type="button"
                                onClick={() =>
                                  onPreviewFile({
                                    mode: 'preview',
                                    name: g.nome,
                                    url: g.url,
                                    aid: g.aid,
                                    docId: g.id,
                                    driveWebViewLink: g.driveWebViewLink,
                                  })
                                }
                                className="text-xs font-bold text-[#8A6512] dark:text-[#E5BD59] hover:underline cursor-pointer"
                              >
                                Visualizar
                              </button>
                              {canDownloadDocs && (
                                <button
                                  type="button"
                                  onClick={() => handleDownloadDoc(g)}
                                  className="text-xs font-bold text-[#14366B] dark:text-[#8BB7F6] hover:underline cursor-pointer"
                                >
                                  Baixar
                                </button>
                              )}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  ) : (
                    <div className="py-8 text-center text-xs text-[#4A5E7A] dark:text-[#9DB2CE] space-y-2">
                      <p>
                        {guides.length > 0
                          ? 'Nenhuma guia corresponde aos filtros selecionados.'
                          : 'Nenhuma guia de pagamento disponível no momento.'}
                      </p>
                      {(hubSearch || guideStatusFilter !== 'todas') && (
                        <button
                          type="button"
                          onClick={() => {
                            setHubSearch('');
                            setGuideStatusFilter('todas');
                          }}
                          className="text-xs font-bold text-[#8A6512] dark:text-[#E5BD59] hover:underline cursor-pointer"
                        >
                          Limpar filtros
                        </button>
                      )}
                    </div>
                  )}
                </div>
              );
            })()}

            {activeHubTab === 'docs' && canViewDocs && (() => {
              const q = hubSearch.trim().toLowerCase();
              const visibleDocs = docs.filter((d) => {
                if (docTypeFilter && (d.tp || 'outros') !== docTypeFilter) return false;
                if (q) {
                  const hay = `${d.nome} ${typeLabel(d.tp)} ${d.desc || ''}`.toLowerCase();
                  if (!hay.includes(q)) return false;
                }
                return true;
              });
              return (
                <div className="space-y-3">
                  <div className="overflow-x-auto">
                    {visibleDocs.length ? (
                      <table className="w-full text-sm border-collapse min-w-[560px]">
                        <thead>
                          <tr className="bg-[#EEF3FA] dark:bg-[#132542] text-left text-xs font-bold uppercase tracking-wider text-[#4A5E7A] dark:text-[#9DB2CE]">
                            <th className="px-4 py-3">Arquivo</th>
                            <th className="px-4 py-3">Tipo</th>
                            <th className="px-4 py-3">Data</th>
                            <th className="px-4 py-3 text-right">Tamanho</th>
                            <th className="px-4 py-3 text-right">Ações</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-[#E3EAF4] dark:divide-[#1B3050]">
                          {visibleDocs.map((d) => (
                            <tr key={d.id} className="hover:bg-[#F4F7FC] dark:hover:bg-[#132542]/60">
                              <td className="px-4 py-3 font-medium">
                                <span className="inline-block mr-2 rounded-md bg-[#EEF3FA] dark:bg-[#13294B] px-1.5 py-0.5 text-[11px] font-extrabold text-[#8A6512] dark:text-[#E5BD59]">
                                  {fileExtension(d.nome).toUpperCase().slice(0, 4)}
                                </span>
                                {d.nome}
                              </td>
                              <td className="px-4 py-3">{typeLabel(d.tp)}</td>
                              <td className="px-4 py-3 font-mono-num">{formatDate(d.data)}</td>
                              <td className="px-4 py-3 text-right font-mono-num">{formatFileSize(d.tam || 0)}</td>
                              <td className="px-4 py-3 text-right whitespace-nowrap space-x-3">
                                <button
                                  type="button"
                                  onClick={() =>
                                    onPreviewFile({
                                      mode: 'preview',
                                      name: d.nome,
                                      url: d.url,
                                      aid: d.aid,
                                      docId: d.id,
                                      driveWebViewLink: d.driveWebViewLink,
                                    })
                                  }
                                  className="text-xs font-bold text-[#8A6512] dark:text-[#E5BD59] hover:underline cursor-pointer"
                                >
                                  Visualizar
                                </button>
                                {canDownloadDocs && (
                                  <button
                                    type="button"
                                    onClick={() => handleDownloadDoc(d)}
                                    className="text-xs font-bold text-[#14366B] dark:text-[#8BB7F6] hover:underline cursor-pointer"
                                  >
                                    Baixar
                                  </button>
                                )}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    ) : (
                      <div className="py-8 text-center text-xs text-[#4A5E7A] dark:text-[#9DB2CE] space-y-2">
                        <p>
                          {docs.length > 0
                            ? 'Nenhum documento corresponde à busca ou tipo selecionado.'
                            : 'Nenhum documento disponível ainda.'}
                        </p>
                        {(hubSearch || docTypeFilter) && (
                          <button
                            type="button"
                            onClick={() => {
                              setHubSearch('');
                              setDocTypeFilter('');
                            }}
                            className="text-xs font-bold text-[#8A6512] dark:text-[#E5BD59] hover:underline cursor-pointer"
                          >
                            Limpar filtros
                          </button>
                        )}
                      </div>
                    )}
                  </div>
                  {missingTypes.length > 0 && (
                    <p className="text-xs text-[#4A5E7A] dark:text-[#9DB2CE]">
                      Ainda não disponíveis: {missingTypes.map((t) => t.nome).join(', ')}.
                    </p>
                  )}
                </div>
              );
            })()}

            {activeHubTab === 'envios' && canSendDocs && !isPreviewOnly && onUploadFiles && (
              <div className="space-y-4">
                <label className="block max-w-sm text-xs font-bold text-[#4A5E7A] dark:text-[#9DB2CE]">
                  Tipo do documento
                  <select
                    value={uploadDocType}
                    onChange={(e) => setUploadDocType(e.target.value)}
                    className="mt-1 w-full rounded-xl border border-[#DCE5F2] dark:border-[#1B3050] bg-white dark:bg-[#091529] px-3 py-2 text-sm font-normal text-[#0A1D3B] dark:text-[#F1F5FB]"
                  >
                    {snapshot.docTypes.map((t) => (
                      <option key={t.id} value={t.id}>
                        {t.nome}
                      </option>
                    ))}
                    <option value="outros">Outros documentos</option>
                  </select>
                </label>

                <div
                  onDragOver={(e) => {
                    e.preventDefault();
                    setDragging(true);
                  }}
                  onDragLeave={() => setDragging(false)}
                  onDrop={handleDrop}
                  onClick={() => fileInputRef.current?.click()}
                  role="button"
                  tabIndex={0}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      fileInputRef.current?.click();
                    }
                  }}
                  className={`rounded-xl border-2 border-dashed p-5 text-center cursor-pointer transition ${
                    dragging
                      ? 'border-[#D4A437] bg-[#EEF3FA] dark:border-[#E5BD59] dark:bg-[#13294B]'
                      : 'border-[#CBD7E8] dark:border-[#1E3558] bg-[#F8FAFD] dark:bg-[#091529] hover:border-[#D4A437]'
                  }`}
                >
                  <Upload className="h-5 w-5 mx-auto mb-1.5 text-[#8A6512] dark:text-[#E5BD59]" />
                  <p className="text-sm font-bold text-[#0A1D3B] dark:text-[#F1F5FB]">
                    Arraste arquivos aqui ou clique para enviar ao escritório
                  </p>
                  <p className="text-xs text-[#4A5E7A] dark:text-[#9DB2CE] mt-0.5">
                    PDF, imagens, CSV, TXT, JSON e MP4
                  </p>
                </div>
                <input
                  ref={fileInputRef}
                  type="file"
                  multiple
                  accept=".pdf,.png,.jpg,.jpeg,.gif,.webp,.csv,.txt,.md,.json,.mp4"
                  className="hidden"
                  onChange={(e) => {
                    if (e.target.files?.length) {
                      onUploadFiles(e.target.files, uploadDocType);
                      e.target.value = '';
                    }
                  }}
                />

                {clientUploads.length > 0 && (
                  <div className="overflow-x-auto">
                    <table className="w-full text-sm border-collapse min-w-[500px]">
                      <thead>
                        <tr className="bg-[#EEF3FA] dark:bg-[#132542] text-left text-xs font-bold uppercase tracking-wider text-[#4A5E7A] dark:text-[#9DB2CE]">
                          <th className="px-4 py-3">Arquivo enviado</th>
                          <th className="px-4 py-3">Tipo</th>
                          <th className="px-4 py-3">Conferência</th>
                          <th className="px-4 py-3">Data</th>
                          <th className="px-4 py-3 text-right">Ações</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[#E3EAF4] dark:divide-[#1B3050]">
                        {clientUploads.map((up) => (
                          <tr key={up.id} className="hover:bg-[#F4F7FC] dark:hover:bg-[#132542]/60">
                            <td className="px-4 py-3 font-medium">{up.n}</td>
                            <td className="px-4 py-3">{typeLabel(up.tp)}</td>
                            <td className="px-4 py-3 text-xs font-semibold text-[#9A5B04] dark:text-[#FCD34D]">
                              {CONFERENCE_LABELS[up.conferencia || 'pendente_conferencia']}
                            </td>
                            <td className="px-4 py-3 font-mono-num">{formatDate(up.dt)}</td>
                            <td className="px-4 py-3 text-right whitespace-nowrap space-x-3">
                              <button
                                type="button"
                                onClick={() =>
                                  onPreviewFile({
                                    mode: 'preview',
                                    name: up.n,
                                    url: up.u,
                                    aid: up.aid,
                                    docId: up.id,
                                    driveWebViewLink: up.driveWebViewLink,
                                  })
                                }
                                className="text-xs font-bold text-[#8A6512] dark:text-[#E5BD59] hover:underline cursor-pointer"
                              >
                                Visualizar
                              </button>
                              {canDownloadDocs && (
                                <button
                                  type="button"
                                  onClick={() => handleDownloadDoc(up)}
                                  className="text-xs font-bold text-[#14366B] dark:text-[#8BB7F6] hover:underline cursor-pointer"
                                >
                                  Baixar
                                </button>
                              )}
                              {onDeleteUpload && canDeleteUploads && (
                                <button
                                  type="button"
                                  onClick={() => onDeleteUpload(up.id)}
                                  className="text-xs font-bold text-[#B4232C] dark:text-[#F88B94] hover:underline cursor-pointer"
                                >
                                  Excluir
                                </button>
                              )}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            )}

            {activeHubTab === 'parcelas' && canViewFinance && (
              <div className="overflow-x-auto">
                {snapshot.installments.length ? (
                  <table className="w-full text-sm border-collapse min-w-[540px]">
                    <thead>
                      <tr className="bg-[#EEF3FA] dark:bg-[#132542] text-left text-xs font-bold uppercase tracking-wider text-[#4A5E7A] dark:text-[#9DB2CE]">
                        <th className="px-4 py-3">Vencimento</th>
                        <th className="px-4 py-3">Descrição</th>
                        <th className="px-4 py-3 text-right">Valor</th>
                        <th className="px-4 py-3">Situação</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#E3EAF4] dark:divide-[#1B3050]">
                      {snapshot.installments.map((item, idx) => (
                        <tr key={`${item.venc}-${idx}`} className="hover:bg-[#F4F7FC] dark:hover:bg-[#132542]/60">
                          <td className="px-4 py-3 font-mono-num whitespace-nowrap">{formatDate(item.venc)}</td>
                          <td className="px-4 py-3 font-medium">{item.desc}</td>
                          <td className="px-4 py-3 text-right font-mono-num whitespace-nowrap">
                            <div className="font-bold">{brl(item.valor)}</div>
                            {item.paidAmount > 0 && item.remainingAmount > 0 && (
                              <div className="text-[11px] text-[#4A5E7A] dark:text-[#9DB2CE]">
                                Pago: {brl(item.paidAmount)} · Rest.: {brl(item.remainingAmount)}
                              </div>
                            )}
                          </td>
                          <td className="px-4 py-3">
                            {item.remainingAmount <= 0 || item.pago ? (
                              <StatusLabel tone="success" label="Pago" showCheck />
                            ) : item.paidAmount > 0 ? (
                              <StatusLabel
                                tone={item.venc < today ? 'danger' : 'warning'}
                                label={item.venc < today ? 'Parcial (vencido)' : 'Parcial'}
                              />
                            ) : item.venc < today ? (
                              <StatusLabel tone="danger" label="Vencido" />
                            ) : (
                              <StatusLabel tone="warning" label="Em aberto" />
                            )}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                ) : (
                  <div className="py-8 text-center text-xs text-[#4A5E7A] dark:text-[#9DB2CE]">
                    Sem parcelas registradas.
                  </div>
                )}
              </div>
            )}

            {activeHubTab === 'recibos' && snapshot.perm.rec && (
              <div className="overflow-x-auto">
                {receipts.length ? (
                  <table className="w-full text-sm border-collapse min-w-[520px]">
                    <thead>
                      <tr className="bg-[#EEF3FA] dark:bg-[#132542] text-left text-xs font-bold uppercase tracking-wider text-[#4A5E7A] dark:text-[#9DB2CE]">
                        <th className="px-4 py-3">Recibo</th>
                        <th className="px-4 py-3">Data</th>
                        <th className="px-4 py-3 text-right">Tamanho</th>
                        <th className="px-4 py-3 text-right">Ações</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#E3EAF4] dark:divide-[#1B3050]">
                      {receipts.map((r) => (
                        <tr key={r.id} className="hover:bg-[#F4F7FC] dark:hover:bg-[#132542]/60">
                          <td className="px-4 py-3 font-medium">{r.nome}</td>
                          <td className="px-4 py-3 font-mono-num">{formatDate(r.data)}</td>
                          <td className="px-4 py-3 text-right font-mono-num">{formatFileSize(r.tam || 0)}</td>
                          <td className="px-4 py-3 text-right whitespace-nowrap space-x-3">
                            <button
                              type="button"
                              onClick={() =>
                                onPreviewFile({
                                  mode: 'preview',
                                  name: r.nome,
                                  url: r.url,
                                  aid: r.aid,
                                  docId: r.id,
                                  driveWebViewLink: r.driveWebViewLink,
                                })
                              }
                              className="text-xs font-bold text-[#8A6512] dark:text-[#E5BD59] hover:underline cursor-pointer"
                            >
                              Visualizar
                            </button>
                            {canDownloadDocs && (
                              <button
                                type="button"
                                onClick={() => handleDownloadDoc(r)}
                                className="text-xs font-bold text-[#14366B] dark:text-[#8BB7F6] hover:underline cursor-pointer"
                              >
                                Baixar
                              </button>
                            )}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                ) : (
                  <div className="py-8 text-center text-xs text-[#4A5E7A] dark:text-[#9DB2CE]">
                    Nenhum recibo disponível.
                  </div>
                )}
              </div>
            )}

          </section>
        </>
      )}

      {!isPreviewOnly && onUpdateState && (
        <BrandCustomizationModal
          open={brandModalOpen}
          title={`Personalizar logo e slogan — ${client.nome}`}
          entityName={client.nome}
          initialValue={client.brand}
          isClientEntity
          onClose={() => setBrandModalOpen(false)}
          onSave={(nextBrand) => {
            onUpdateState(
              (prev) => ({
                ...prev,
                c: prev.c.map((c) => (c.id === client.id ? { ...c, brand: nextBrand } : c)),
              }),
              `Cliente atualizou logomarca/slogan (${client.nome})`,
            );
            onNotify('Identidade visual da sua empresa salva.', true);
          }}
          onNotify={onNotify}
        />
      )}
      <OwnManualSignatureModal
        open={ownSignatureModalOpen}
        company={safeClient}
        onClose={() => setOwnSignatureModalOpen(false)}
        onNotify={onNotify}
      />
    </div>
  );
}
