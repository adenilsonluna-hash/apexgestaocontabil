import { useEffect, useMemo, useState } from 'react';
import {
  Calculator,
  CalendarDays,
  ChevronDown,
  ChevronUp,
  FileSignature,
  FileSpreadsheet,
  FileText,
  Globe,
  KeyRound,
  PenTool,
  ReceiptText,
  ShieldCheck,
} from 'lucide-react';
import { ApoioSubView, AppState } from '../types/apex';
import { ClientDriveSyncHandler } from '../utils/googleDrive';
import {
  ACCOUNTANT_PORTALS_CATALOG,
  ACCOUNTING_DECLARATION_TEMPLATES,
} from '../utils/solutionsHub';
import { AccountantPortalsWorkspace } from '../components/AccountantPortalsWorkspace';
import { CertidoesApiConfigWorkspace } from '../components/CertidoesApiConfigWorkspace';
import { CertidoesRenewalWorkspace } from '../components/CertidoesRenewalWorkspace';
import { ContractGenerator } from '../components/ContractGenerator';
import { DeclarationsTemplatesWorkspace } from '../components/DeclarationsTemplatesWorkspace';
import { DigitalSigningHubWorkspace } from '../components/DigitalSigningHubWorkspace';
import { PreviewTarget } from '../components/FilePreviewModal';
import { QuickCalculatorsWorkspace } from '../components/QuickCalculatorsWorkspace';
import { QuotesWorkspace } from '../components/QuotesWorkspace';
import { ReceiptsHubWorkspace } from '../components/ReceiptsHubWorkspace';
import { TaxAgendaWorkspace } from '../components/TaxAgendaWorkspace';

interface ApoioViewProps {
  state: AppState;
  activeClientId?: string;
  requestedSubTab?: ApoioSubView;
  canDelete: boolean;
  canConfigure?: boolean;
  canSendToClientArea?: boolean;
  actorName?: string;
  currentUserRole?: string;
  onUpdateState: (updater: (prev: AppState) => AppState, auditAction?: string) => void;
  onPreviewFile: (target: PreviewTarget) => void;
  onNotify: (msg: string, isOk?: boolean) => void;
  onSyncFileToClientDrive?: ClientDriveSyncHandler;
}

type HubGroupId = 'fiscal_portais' | 'documentos' | 'comercial_api';

interface HubTabItem {
  id: ApoioSubView;
  label: string;
  summary: string;
  group: HubGroupId;
  count?: number;
  icon: typeof Globe;
}

interface HubGroupMeta {
  id: HubGroupId;
  title: string;
  accentTextClass: string;
  iconBgClass: string;
}

const HUB_GROUPS: HubGroupMeta[] = [
  {
    id: 'fiscal_portais',
    title: 'Fiscal & Portais',
    accentTextClass: 'text-[#14366B] dark:text-[#7BB0F7]',
    iconBgClass: 'bg-[#E9F0FA] text-[#14366B] dark:bg-[#162947] dark:text-[#7BB0F7]',
  },
  {
    id: 'documentos',
    title: 'Documentos & Assinaturas',
    accentTextClass: 'text-[#0E7A54] dark:text-[#4ADBA4]',
    iconBgClass: 'bg-[#E7F7F0] text-[#0E7A54] dark:bg-[#0F2E27] dark:text-[#4ADBA4]',
  },
  {
    id: 'comercial_api',
    title: 'Comercial & Integrações',
    accentTextClass: 'text-[#8A6310] dark:text-[#F0C85B]',
    iconBgClass: 'bg-[#FBF2DC] text-[#8A6310] dark:bg-[#2F240D] dark:text-[#F0C85B]',
  },
];

export function ApoioView({
  state,
  activeClientId,
  requestedSubTab,
  canDelete,
  canConfigure = true,
  canSendToClientArea = false,
  actorName,
  currentUserRole,
  onUpdateState,
  onPreviewFile,
  onNotify,
  onSyncFileToClientDrive,
}: ApoioViewProps) {
  const [subTab, setSubTab] = useState<ApoioSubView>(requestedSubTab || 'portais');
  const [menuExpanded, setMenuExpanded] = useState(true);

  useEffect(() => {
    if (requestedSubTab) {
      setSubTab(requestedSubTab);
    }
  }, [requestedSubTab]);

  const portalsCount =
    ACCOUNTANT_PORTALS_CATALOG.length + (state.customPortals?.length || 0);
  const officeQuotesCount = (state.quotes || []).filter(
    (q) => !q.issuerClientId && (!activeClientId || q.cli === activeClientId),
  ).length;
  const contractsCount = (state.generatedContracts || []).filter(
    (c) => !activeClientId || c.clientId === activeClientId,
  ).length;
  const certidoesCount = (state.certidoes || []).filter(
    (c) => !activeClientId || c.clientId === activeClientId,
  ).length;
  const receiptsCount = (state.l || []).filter(
    (l) =>
      l.tipo === 'r' &&
      Boolean(l.pago || (l.baixas && l.baixas.length > 0)) &&
      (!activeClientId || l.cli === activeClientId),
  ).length;
  const signedDocsCount = (state.signedDocuments || []).filter(
    (s) => !activeClientId || s.clientId === activeClientId,
  ).length;

  const tabs: HubTabItem[] = useMemo(
    () => [
      // 1. Fiscal & Portais
      {
        id: 'portais',
        label: 'Portais do Contador',
        summary: 'e-CAC, Simples, FGTS Digital, SPED e links do escritório',
        group: 'fiscal_portais',
        count: portalsCount,
        icon: Globe,
      },
      {
        id: 'certidoes',
        label: 'Certidões (CNDs)',
        summary: 'Consulta, emissão oficial e controle de vencimento',
        group: 'fiscal_portais',
        count: certidoesCount,
        icon: ShieldCheck,
      },
      {
        id: 'agenda',
        label: 'Agenda Tributária',
        summary: 'Prazos mensais federais, trabalhistas e contábeis',
        group: 'fiscal_portais',
        icon: CalendarDays,
      },
      {
        id: 'calculadoras',
        label: 'Calculadoras',
        summary: 'Simples Nacional, Fator R, guias em atraso e pró-labore',
        group: 'fiscal_portais',
        icon: Calculator,
      },

      // 2. Documentos & Assinaturas
      {
        id: 'contratos',
        label: 'Contratos',
        summary: 'Minutas padronizadas e geração de contratos em PDF',
        group: 'documentos',
        count: contractsCount,
        icon: FileSignature,
      },
      {
        id: 'modelos',
        label: 'Declarações',
        summary: 'Faturamento, rendimentos, procuração e termos oficiais',
        group: 'documentos',
        count: ACCOUNTING_DECLARATION_TEMPLATES.length,
        icon: FileText,
      },
      {
        id: 'assinatura',
        label: 'Assinatura Digital',
        summary: 'Assinatura com certificado A1 e validação de documentos',
        group: 'documentos',
        count: signedDocsCount,
        icon: PenTool,
      },

      // 3. Comercial & Integrações
      {
        id: 'recibos',
        label: 'Recibos',
        summary: 'Emissão e envio de recibos de honorários recebidos',
        group: 'comercial_api',
        count: receiptsCount,
        icon: ReceiptText,
      },
      {
        id: 'orcamentos',
        label: 'Orçamentos',
        summary: 'Propostas comerciais e simulação de honorários',
        group: 'comercial_api',
        count: officeQuotesCount,
        icon: FileSpreadsheet,
      },
      {
        id: 'integracoes_api',
        label: 'Integrações API',
        summary: 'Configuração SERPRO e Infosimples para CNDs',
        group: 'comercial_api',
        icon: KeyRound,
      },
    ],
    [
      portalsCount,
      certidoesCount,
      contractsCount,
      signedDocsCount,
      receiptsCount,
      officeQuotesCount,
    ],
  );

  const activeTab = tabs.find((t) => t.id === subTab) || tabs[0];
  const activeGroup = HUB_GROUPS.find((g) => g.id === activeTab.group) || HUB_GROUPS[0];
  const ActiveIcon = activeTab.icon;

  return (
    <div className="space-y-5">
      {/* Organized 3-Group Hub Navigation — Single-Elevation, High Visibility */}
      <section
        data-testid="solutions-hub-header"
        className="rounded-2xl border border-[#D8E1EE] dark:border-[#1E354D] bg-white dark:bg-[#0E1E32] overflow-hidden"
      >
        {/* Top Context Strip: Active Module + Expand/Collapse Control */}
        <div className="px-5 py-3.5 flex flex-wrap items-center justify-between gap-3 border-b border-[#E8EDF5] dark:border-[#1B304D]">
          <div className="flex items-center gap-3 min-w-0">
            <span
              className={`h-9 w-9 rounded-xl flex items-center justify-center shrink-0 ${activeGroup.iconBgClass}`}
            >
              <ActiveIcon className="h-4.5 w-4.5" strokeWidth={2} aria-hidden="true" />
            </span>
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-x-2 text-xs text-[#5A6A85] dark:text-[#94A8C7]">
                <span className={`font-bold ${activeGroup.accentTextClass}`}>
                  {activeGroup.title}
                </span>
                <span aria-hidden="true">·</span>
                <span className="truncate">{activeTab.summary}</span>
              </div>
              <h2 className="font-display text-base font-extrabold text-[#0A1D3B] dark:text-[#F4F7FB] tracking-tight truncate">
                {activeTab.label}
              </h2>
            </div>
          </div>

          <button
            type="button"
            data-testid="solutions-hub-toggle-menu"
            onClick={() => setMenuExpanded((v) => !v)}
            aria-expanded={menuExpanded}
            className="inline-flex items-center gap-1.5 rounded-xl border border-[#DCE5F2] dark:border-[#223859] bg-[#F6F8FC] dark:bg-[#132440] px-3 py-1.5 text-xs font-bold text-[#0B1F40] dark:text-[#E2EAF7] hover:border-[#0D9488] transition cursor-pointer whitespace-nowrap shrink-0"
          >
            <span>{menuExpanded ? 'Ocultar menu' : 'Todos os módulos'}</span>
            {menuExpanded ? (
              <ChevronUp className="h-3.5 w-3.5" aria-hidden="true" />
            ) : (
              <ChevronDown className="h-3.5 w-3.5" aria-hidden="true" />
            )}
          </button>
        </div>

        {/* 3-Column Categorized Directory (Zero nested card boxes, zero label truncation) */}
        {menuExpanded && (
          <div
            role="tablist"
            aria-label="Módulos da Central de Soluções"
            className="grid grid-cols-1 lg:grid-cols-3 divide-y lg:divide-y-0 lg:divide-x divide-[#E8EDF5] dark:divide-[#1B304D]"
          >
            {HUB_GROUPS.map((group) => {
              const groupTabs = tabs.filter((t) => t.group === group.id);
              return (
                <div key={group.id} className="p-3.5 space-y-1.5">
                  <div className="px-2.5 pb-1 flex items-center justify-between">
                    <span
                      className={`text-[11px] font-extrabold uppercase tracking-wider ${group.accentTextClass}`}
                    >
                      {group.title}
                    </span>
                    <span className="text-[11px] font-mono-num tabular-nums text-[#64748B] dark:text-[#8FA4C4]">
                      {groupTabs.length}
                    </span>
                  </div>

                  <div className="space-y-1">
                    {groupTabs.map((tab) => {
                      const Icon = tab.icon;
                      const active = subTab === tab.id;
                      return (
                        <button
                          key={tab.id}
                          type="button"
                          role="tab"
                          data-testid={`solutions-hub-tab-${tab.id}`}
                          aria-selected={active}
                          onClick={() => setSubTab(tab.id)}
                          className={`w-full flex items-center gap-2.5 px-2.5 py-2 rounded-xl text-left transition cursor-pointer ${
                            active
                              ? 'bg-[#0B1F40] text-white dark:bg-[#D4A437] dark:text-[#111927] shadow-2xs'
                              : 'text-[#1E293B] dark:text-[#E2EAF7] hover:bg-[#F3F6FB] dark:hover:bg-[#162742]'
                          }`}
                        >
                          <Icon
                            className={`h-4 w-4 shrink-0 ${
                              active
                                ? 'text-[#F5D374] dark:text-[#0B1F40]'
                                : group.accentTextClass
                            }`}
                            strokeWidth={2}
                            aria-hidden="true"
                          />
                          <span className="flex-1 min-w-0 text-[13.5px] font-bold leading-snug whitespace-nowrap truncate">
                            {tab.label}
                          </span>
                          {typeof tab.count === 'number' && (
                            <span
                              className={`font-mono-num tabular-nums text-xs font-bold shrink-0 ${
                                active
                                  ? 'text-[#F5D374] dark:text-[#0B1F40]'
                                  : 'text-[#64748B] dark:text-[#94A8C7]'
                              }`}
                            >
                              {tab.count}
                            </span>
                          )}
                        </button>
                      );
                    })}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>

      {subTab === 'portais' && (
        <AccountantPortalsWorkspace
          state={state}
          activeClientId={activeClientId}
          canDelete={canDelete}
          onUpdateState={onUpdateState}
          onNotify={onNotify}
        />
      )}

      {subTab === 'certidoes' && (
        <CertidoesRenewalWorkspace
          state={state}
          activeClientId={activeClientId}
          canDelete={canDelete}
          canSendToClientArea={canSendToClientArea}
          onUpdateState={onUpdateState}
          onPreviewFile={onPreviewFile}
          onNotify={onNotify}
          onSyncFileToClientDrive={onSyncFileToClientDrive}
          onOpenApiConfig={() => setSubTab('integracoes_api')}
        />
      )}

      {subTab === 'integracoes_api' && (
        <CertidoesApiConfigWorkspace
          actorName={actorName}
          onNotify={onNotify}
          onAudit={(auditAction) => onUpdateState((prev) => prev, auditAction)}
          onOpenCertidoes={() => setSubTab('certidoes')}
        />
      )}

      {subTab === 'contratos' && (
        <ContractGenerator
          state={state}
          canDelete={canDelete}
          onUpdateState={onUpdateState}
          onPreviewFile={onPreviewFile}
          onNotify={onNotify}
          onSyncFileToClientDrive={onSyncFileToClientDrive}
        />
      )}

      {subTab === 'modelos' && (
        <DeclarationsTemplatesWorkspace
          state={state}
          activeClientId={activeClientId}
          onPreviewFile={onPreviewFile}
          onNotify={onNotify}
        />
      )}

      {subTab === 'assinatura' && (
        <DigitalSigningHubWorkspace
          state={state}
          activeClientId={activeClientId}
          canDelete={canDelete}
          canConfigure={canConfigure}
          actorName={actorName}
          actorRole={currentUserRole}
          onUpdateState={onUpdateState}
          onPreviewFile={onPreviewFile}
          onNotify={onNotify}
          onSyncFileToClientDrive={onSyncFileToClientDrive}
        />
      )}

      {subTab === 'recibos' && (
        <ReceiptsHubWorkspace
          state={state}
          activeClientId={activeClientId}
          canDelete={canDelete}
          onUpdateState={onUpdateState}
          onPreviewFile={onPreviewFile}
          onNotify={onNotify}
        />
      )}

      {subTab === 'orcamentos' && (
        <QuotesWorkspace
          state={state}
          activeClientId={activeClientId}
          canSendToClientArea={canSendToClientArea}
          canDelete={canDelete}
          actorName={actorName}
          onUpdateState={onUpdateState}
          onPreviewFile={onPreviewFile}
          onNotify={onNotify}
        />
      )}

      {subTab === 'calculadoras' && <QuickCalculatorsWorkspace />}

      {subTab === 'agenda' && (
        <TaxAgendaWorkspace
          state={state}
          onUpdateState={onUpdateState}
          onOpenPortals={() => setSubTab('portais')}
        />
      )}
    </div>
  );
}
